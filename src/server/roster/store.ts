// Venue teams (S-23) and the hall of fame (H-21): one team across nights, in SQLite next to the
// nights and results it links to (migration 002, Cas 2026-11-29). The night engine writes new
// venue teams inside its own unit of work (Dirty.roster); the Teams tab in Venue settings
// renames, retires and merges them through this store. Reads are cached until the next change.

import type { Database } from "bun:sqlite";
import { randomInt } from "node:crypto";
import type { FameBoard, FameRow, FameSummary, VenueTeamInfo } from "../../shared/protocol.ts";
import { sha256 } from "../auth.ts";

export interface VenueTeam {
  id: string;
  name: string;
  nameKey: string;
  createdAt: number;
  retiredAt: number | null;
  mergedInto: string | null;
}

interface Row { id: string; name: string; name_key: string; key_hash: string | null; created_at: number; retired_at: number | null; merged_into: string | null }

const fromRow = (r: Row): VenueTeam => ({
  id: r.id, name: r.name, nameKey: r.name_key, createdAt: r.created_at, retiredAt: r.retired_at, mergedInto: r.merged_into,
});

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export function venueTeamId(): string {
  let s = "v-";
  for (let i = 0; i < 10; i++) s += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  return s;
}

/** How many rows each hall of fame list holds on the console, and on the holding panel. */
export const FAME_ROWS = 10;
export const FAME_PANEL_ROWS = 5;
export const FAME_PANEL_RECENT = 3;

/** What a team has played: nights that reached Quiz End and how many it won, per venue team. */
interface Played { nights: number; wins: number; lastPlayedAt: number | null; lastWonAt: number | null }

export type RosterRefusal = { ok: false; code: "not_found" | "bad_args" | "playing_tonight" | "same_night"; message: string };
export type RosterResult = { ok: true } | RosterRefusal;

export class Roster {
  /** Goes up on every change, so views and caches built from it can tell they are stale. */
  version = 0;
  private playedCache: { version: number; map: Map<string, Played> } | null = null;
  private fameCache: { version: number; board: FameBoard } | null = null;

  constructor(private db: Database) {}

  /** Call after any write that changed venue teams, teams' links or results. */
  changed(): void {
    this.version++;
  }

  get(id: string): VenueTeam | null {
    const r = this.db.query<Row, [string]>("SELECT * FROM venue_teams WHERE id = ?").get(id);
    return r ? fromRow(r) : null;
  }

  /** The team a merged id now is (merged_into is kept one step deep, see merge()). */
  resolve(id: string): VenueTeam | null {
    const t = this.get(id);
    if (!t) return null;
    return t.mergedInto ? this.get(t.mergedInto) : t;
  }

  /** The active team a phone's team key belongs to, or null (unknown, or retired). */
  byKey(key: string): VenueTeam | null {
    if (typeof key !== "string" || key.length < 20 || key.length > 100) return null;
    const r = this.db.query<Row, [string]>("SELECT * FROM venue_teams WHERE key_hash = ?").get(sha256(key));
    if (!r) return null;
    const t = r.merged_into ? this.get(r.merged_into) : fromRow(r);
    return t && t.retiredAt === null && t.mergedInto === null ? t : null;
  }

  /** Nights played and won, per venue team, counting nights that reached Quiz End. */
  played(): Map<string, Played> {
    if (this.playedCache?.version === this.version) return this.playedCache.map;
    const rows = this.db.query<{ vid: string; nights: number; wins: number; last_played: number | null; last_won: number | null }, []>(`
      SELECT t.venue_team_id AS vid, COUNT(DISTINCT r.night_id) AS nights,
        COUNT(DISTINCT CASE WHEN r.position = 1 THEN r.night_id END) AS wins,
        MAX(n.opened_at) AS last_played, MAX(CASE WHEN r.position = 1 THEN n.opened_at END) AS last_won
      FROM results r JOIN teams t ON t.id = r.team_id JOIN nights n ON n.id = r.night_id
      WHERE t.venue_team_id IS NOT NULL GROUP BY t.venue_team_id`).all();
    const map = new Map(rows.map((r) => [r.vid, { nights: r.nights, wins: r.wins, lastPlayedAt: r.last_played, lastWonAt: r.last_won }]));
    this.playedCache = { version: this.version, map };
    return map;
  }

  /**
   * The earlier team a new name most likely is (S-23, lobby hint): same name key, not retired or
   * merged, has played at least one night, not `except`. The one that played last wins a tie.
   */
  likely(nameKey: string, except: ReadonlySet<string>): VenueTeam | null {
    const played = this.played();
    const rows = this.db.query<Row, [string]>("SELECT * FROM venue_teams WHERE name_key = ? AND retired_at IS NULL AND merged_into IS NULL").all(nameKey);
    let best: VenueTeam | null = null;
    let bestAt = -1;
    for (const r of rows) {
      if (except.has(r.id)) continue;
      const p = played.get(r.id);
      if (!p) continue;
      if ((p.lastPlayedAt ?? 0) > bestAt) { best = fromRow(r); bestAt = p.lastPlayedAt ?? 0; }
    }
    return best;
  }

  /** True if the venue team has a night other than `nightId` (it is not new tonight). */
  playedBefore(id: string, nightId: string): boolean {
    return this.db.query("SELECT 1 FROM teams WHERE venue_team_id = ? AND night_id != ? LIMIT 1").get(id, nightId) !== null;
  }

  // --- writes inside the engine's transaction (Dirty.roster) -----------------------------------

  /** A new venue team for a team that joined with a new name. `key`: the team key its phone keeps (null: none, for teams from before keys). */
  static insert(db: Database, t: { id: string; name: string; nameKey: string; key: string | null; createdAt: number }): void {
    db.query("INSERT INTO venue_teams (id, name, name_key, key_hash, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(t.id, t.name, t.nameKey, t.key === null ? null : sha256(t.key), t.createdAt);
  }

  static rename(db: Database, id: string, name: string, nameKey: string): void {
    db.query("UPDATE venue_teams SET name = ?, name_key = ? WHERE id = ?").run(name, nameKey, id);
  }

  /**
   * Merges `from` into `into`: every night of `from` becomes a night of `into`, and `from` stays
   * as an alias so its phone key still finds the team. Aliases of `from` move to `into` too, so
   * merged_into is never more than one step deep.
   */
  static merge(db: Database, from: string, into: string): void {
    db.query("UPDATE teams SET venue_team_id = ? WHERE venue_team_id = ?").run(into, from);
    db.query("UPDATE venue_teams SET merged_into = ? WHERE merged_into = ?").run(into, from);
    db.query("UPDATE venue_teams SET merged_into = ?, retired_at = NULL WHERE id = ?").run(into, from);
  }

  /** Deletes a venue team made tonight that never played (a team removed in the lobby). */
  static dropIfNew(db: Database, id: string, nightId: string): void {
    const other = db.query("SELECT 1 FROM teams WHERE venue_team_id = ? AND night_id != ? LIMIT 1").get(id, nightId);
    if (other) return;
    db.query("UPDATE teams SET venue_team_id = NULL WHERE venue_team_id = ?").run(id);
    db.query("DELETE FROM venue_teams WHERE merged_into = ?").run(id);
    db.query("DELETE FROM venue_teams WHERE id = ?").run(id);
  }

  /** A night closed in the lobby: its teams that never played anywhere are forgotten. */
  static dropUnplayed(db: Database, nightId: string): void {
    const ids = db.query<{ vid: string }, [string]>("SELECT DISTINCT venue_team_id AS vid FROM teams WHERE night_id = ? AND venue_team_id IS NOT NULL").all(nightId);
    for (const { vid } of ids) {
      const results = db.query("SELECT 1 FROM results r JOIN teams t ON t.id = r.team_id WHERE t.venue_team_id = ? LIMIT 1").get(vid);
      if (!results) Roster.dropIfNew(db, vid, nightId);
    }
  }

  // --- the Teams tab in Venue settings ---------------------------------------------------------

  /** Every team that is not merged away, most recently played first. `tonight`: venue team ids in the open night. */
  list(tonight: ReadonlySet<string>): VenueTeamInfo[] {
    const played = this.played();
    const rows = this.db.query<Row, []>("SELECT * FROM venue_teams WHERE merged_into IS NULL").all();
    return rows.map((r) => {
      const p = played.get(r.id);
      return {
        id: r.id, name: r.name, nights: p?.nights ?? 0, wins: p?.wins ?? 0, firstSeenAt: r.created_at,
        lastPlayedAt: p?.lastPlayedAt ?? null, retired: r.retired_at !== null, tonight: tonight.has(r.id),
      };
    }).sort((a, b) => (b.lastPlayedAt ?? b.firstSeenAt) - (a.lastPlayedAt ?? a.firstSeenAt) || a.name.localeCompare(b.name));
  }

  renameTeam(id: string, name: string, nameKey: string): RosterResult {
    const t = this.get(id);
    if (!t || t.mergedInto) return { ok: false, code: "not_found", message: "That team could not be found." };
    Roster.rename(this.db, id, name, nameKey);
    this.changed();
    return { ok: true };
  }

  retire(id: string, retired: boolean, now: number): RosterResult {
    const t = this.get(id);
    if (!t || t.mergedInto) return { ok: false, code: "not_found", message: "That team could not be found." };
    this.db.query("UPDATE venue_teams SET retired_at = ? WHERE id = ?").run(retired ? t.retiredAt ?? now : null, id);
    this.changed();
    return { ok: true };
  }

  /** Merges a duplicate (Teams tab). Refused for a team playing tonight, or two teams that played the same night. */
  mergeTeams(from: string, into: string, tonight: ReadonlySet<string>): RosterResult {
    const a = this.get(from);
    const b = this.get(into);
    if (!a || !b || a.mergedInto || b.mergedInto) return { ok: false, code: "not_found", message: "That team could not be found." };
    if (a.id === b.id) return { ok: false, code: "bad_args", message: "Pick two different teams to merge." };
    if (tonight.has(a.id) || tonight.has(b.id)) {
      return { ok: false, code: "playing_tonight", message: `${tonight.has(a.id) ? a.name : b.name} is playing tonight. Merge them after the night closes, or use "Same team" in the lobby.` };
    }
    const both = this.db.query(`SELECT 1 FROM teams x JOIN teams y ON x.night_id = y.night_id
      WHERE x.venue_team_id = ? AND y.venue_team_id = ? AND x.removed_at IS NULL AND y.removed_at IS NULL LIMIT 1`).get(a.id, b.id);
    if (both) return { ok: false, code: "same_night", message: `${a.name} and ${b.name} played on the same night, so they can't be the same team.` };
    this.db.transaction(() => Roster.merge(this.db, a.id, b.id))();
    this.changed();
    return { ok: true };
  }

  // --- the hall of fame (H-21) -----------------------------------------------------------------

  /**
   * Most wins, most nights played and recent winners, counting nights that reached Quiz End.
   * A shared first place is a win for each team in it. Ranking is fixed (Cas, 2026-11-29): most
   * wins, then fewer nights played, then the latest win; most nights, then most wins.
   */
  fame(): FameBoard {
    if (this.fameCache?.version === this.version) return this.fameCache.board;
    const played = this.played();
    const names = new Map(this.db.query<{ id: string; name: string }, []>("SELECT id, name FROM venue_teams WHERE merged_into IS NULL").all().map((r) => [r.id, r.name]));
    const rows: FameRow[] = [];
    for (const [id, p] of played) {
      const name = names.get(id);
      if (name === undefined) continue;
      rows.push({ teamId: id, name, wins: p.wins, nights: p.nights, lastPlayedAt: p.lastPlayedAt, lastWonAt: p.lastWonAt });
    }
    const mostWins = rows.filter((r) => r.wins > 0)
      .sort((a, b) => b.wins - a.wins || a.nights - b.nights || (b.lastWonAt ?? 0) - (a.lastWonAt ?? 0) || a.name.localeCompare(b.name))
      .slice(0, FAME_ROWS);
    const mostNights = rows.slice()
      .sort((a, b) => b.nights - a.nights || b.wins - a.wins || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || a.name.localeCompare(b.name))
      .slice(0, FAME_ROWS);
    const nightRows = this.db.query<{ id: string; quiz_title: string; opened_at: number }, [number]>(`
      SELECT id, quiz_title, opened_at FROM nights n WHERE EXISTS (SELECT 1 FROM results r WHERE r.night_id = n.id)
      ORDER BY opened_at DESC LIMIT ?`).all(FAME_ROWS);
    const winnersOf = this.db.query<{ name: string; vid: string | null }, [string]>(`
      SELECT t.name AS name, t.venue_team_id AS vid FROM results r JOIN teams t ON t.id = r.team_id
      WHERE r.night_id = ? AND r.position = 1 ORDER BY t.name`);
    const recent = nightRows.map((n) => ({
      nightId: n.id, date: n.opened_at, quizTitle: n.quiz_title,
      // Today's name for a team that has one, so a rename shows everywhere (H-21).
      winners: winnersOf.all(n.id).map((w) => (w.vid ? names.get(w.vid) : undefined) ?? w.name),
    }));
    const total = this.db.query<{ n: number }, []>("SELECT COUNT(DISTINCT night_id) AS n FROM results").get()!.n;
    const board: FameBoard = { nights: total, mostWins, mostNights, recent };
    this.fameCache = { version: this.version, board };
    return board;
  }

  /** The short version for the holding page panel, or null before any night reached Quiz End. */
  fameSummary(): FameSummary | null {
    const b = this.fame();
    if (b.nights === 0) return null;
    return {
      mostWins: b.mostWins.slice(0, FAME_PANEL_ROWS).map((r) => ({ name: r.name, wins: r.wins })),
      recent: b.recent.slice(0, FAME_PANEL_RECENT).map((r) => ({ date: r.date, winners: r.winners })),
    };
  }
}
