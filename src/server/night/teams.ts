// Teams (TECH-SPEC 11): names, joining and rejoining with their limits (SA-01, SA-14, D1),
// move codes, renaming and removing. Split from the engine (code review LI-016); every change
// still goes through the engine's one unit of work.

import { randomInt } from "node:crypto";
import type { CommandResult } from "../ws.ts";
import { CODE_ALPHABET, randomCode, randomToken, sha256 } from "../auth.ts";
import type { TeamRec } from "./store.ts";
import { Roster, venueTeamId, type VenueTeam } from "../roster/store.ts";
import { fail, len, OK, type NightReader, type Refusal, type TeamActor, type Work } from "./work.ts";

export const TEAM_COLOURS = 8;
export const ROOM_ALPHABET = "BCDFGHJKMNPQRSTVWXZ";
export const MOVE_CODE_TTL_MS = 10 * 60_000;
const REJOIN_TRIES = 5;
/** Wrong rejoin tries a minute from one client IP, across all its connections, before its wrong codes answer too_many_tries (a right code still works, SA-14). Higher than REJOIN_TRIES because a pub's phones often share one address. */
const REJOIN_TRIES_PER_IP = 10;
/**
 * SA-14: past REJOIN_TRIES_PER_IP an IP's wrong codes are refused but a right rejoin code still
 * works, so one phone guessing on the pub Wi-Fi cannot stop every other phone rejoining. This
 * many wrong codes a minute from one IP stops everything from it, so guessing stays bounded.
 */
const REJOIN_HARD_PER_IP = 60;
const MINUTE = 60_000;
/** Wrong room codes a minute (SA-01): per connection, per client IP, and from everyone together. */
export const JOIN_TRIES = 3;
export const JOIN_TRIES_PER_IP = 10;
export const JOIN_TRIES_TOTAL = 30;
/** How long joins by typed room code stay paused once JOIN_TRIES_TOTAL is reached (SA-01). */
export const JOIN_PAUSE_MS = 60_000;
/** Join key length (D1): 10 characters of the rejoin alphabet, about 50 bits. */
export const JOIN_KEY_LENGTH = 10;

// --- names (SA-15) ---------------------------------------------------------------------------

/** A ZWJ that does not join two emoji (a family, a profession): removed like any other invisible character. */
const LONE_ZWJ = /(?<!\p{Extended_Pictographic}️?)‍|‍(?!\p{Extended_Pictographic})/gu;

/**
 * A team name as stored and shown (audit SA-15): NFKC (so full-width and other compatibility
 * letters become plain ones), with control, zero-width and bidirectional characters removed
 * (except ZWJ inside an emoji) and runs of spaces made one. Length is counted after this.
 */
export function cleanTeamName(v: string): string {
  return v.normalize("NFKC")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "‍" ? c : ""))
    .replace(LONE_ZWJ, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** The key that makes two names the same team (SA-15): the clean name, case-folded, with every invisible joiner gone. */
export function teamNameKey(name: string): string {
  return cleanTeamName(name).replace(/‍/g, "").toUpperCase().toLowerCase();
}

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = cleanTeamName(v);
  return len(name) >= 1 && len(name) <= 30 ? name : null;
}

export function roomCode(): string {
  let code = "";
  for (let i = 0; i < 4; i++) code += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  return code;
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export function randomId(n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  return s;
}

// --- limits on wrong codes (SA-01, SA-14), kept in memory only --------------------------------

/** Wrong room codes and rejoin codes in the last minute, and the pause on typed joins. */
export class JoinGuard {
  /** Wrong rejoin tries in the last minute, keyed `c:<connId>` and `ip:<address>`. */
  readonly rejoinTries = new Map<string, number[]>();
  /** Wrong room codes in the last minute (SA-01), keyed `c:<connId>`, `ip:<address>` and `all`. */
  readonly joinTries = new Map<string, number[]>();
  /** Joins by typed room code are paused until this server time (SA-01); 0 when not paused. */
  pausedUntil = 0;

  /** Recent tries in a limiter map, dropping ones older than a minute. */
  recent(map: Map<string, number[]>, key: string, now: number): number[] {
    const list = (map.get(key) ?? []).filter((t) => t > now - MINUTE);
    if (list.length) map.set(key, list); else map.delete(key);
    return list;
  }

  /** Adds a try now under each key. */
  record(map: Map<string, number[]>, keys: string[], now: number): void {
    for (const key of keys) map.set(key, [...this.recent(map, key, now), now]);
  }

  /** Drops keys with no try in the last minute once a map grows, so it cannot only grow (REVIEW finding 8). */
  prune(now: number): void {
    for (const map of [this.rejoinTries, this.joinTries]) {
      if (map.size < 1_000) continue;
      for (const [key, list] of map) if (!list.some((t) => t > now - MINUTE)) map.delete(key);
    }
  }

  /** A new night or a new room code: wrong room codes start again (rejoin tries are kept). */
  resetJoins(): void {
    this.joinTries.clear();
    this.pausedUntil = 0;
  }
}

/** Move codes (11.3): short-lived, in memory only, so a restart drops them. */
export type MoveCodes = Map<string, { teamId: string; expires: number }>;

// --- joining (11.1, 11.2a) -------------------------------------------------------------------

/** Tonight's teams plus the ones waiting to be let in (H-37): every team holding a name and a place. */
export function lobbyTeams(r: NightReader): TeamRec[] {
  return [...r.teams(), ...r.waitingTeams()];
}

function rightRoomCode(r: NightReader, a: Record<string, unknown>): boolean {
  return typeof a.roomCode === "string" && a.roomCode.trim().toUpperCase() === r.m!.night.roomCode;
}

/** True if the join carries this night's join key (from the QR code or join link). */
function hasJoinKey(r: NightReader, a: Record<string, unknown>): boolean {
  const key = r.state.joinKey;
  return !!key && typeof a.joinKey === "string" && a.joinKey.trim().toUpperCase() === key;
}

/**
 * Checks on a join that need no change: a clean name (or a known team key, S-23), not already in
 * a team, name free, room left. A team key names a venue team; the team plays under its name.
 */
function joinCheck(r: NightReader, actor: TeamActor, a: Record<string, unknown>): { ok: true; name: string; venue: VenueTeam | null } | Refusal {
  let venue: VenueTeam | null = null;
  let name: string | null;
  if (a.teamKey !== undefined) {
    venue = typeof a.teamKey === "string" ? r.roster.byKey(a.teamKey) : null;
    if (!venue) return fail("unknown_team");
    const id = venue.id;
    const tonight = lobbyTeams(r).find((t) => t.venueTeamId === id);
    if (tonight) return fail("team_has_phone", tonight.paper ? "Your team is playing on paper tonight. Ask the host." : undefined);
    name = cleanName(venue.name);
  } else {
    name = cleanName(a.name);
  }
  if (!name) return fail("bad_args", "Team names are 1 to 30 characters.");
  if (actor.teamId && r.m!.teams.get(actor.teamId)?.removedAt === null) return fail("bad_args", "This phone is already in a team.");
  const nameKey = teamNameKey(name);
  const same = lobbyTeams(r).find((t) => t.nameKey === nameKey);
  if (same) return fail("team_has_phone", same.paper ? "A team with that name is playing on paper tonight. Pick another name, or ask the host." : undefined);
  // Waiting teams count too (H-37), so the host is never asked to let in more teams than fit.
  if (lobbyTeams(r).length >= r.quiz.settings.maxTeams) return fail("night_full");
  return { ok: true, name, venue };
}

/**
 * Room code limits (SA-01), before the unit of work. A join with the night's join key skips them
 * all: that is how phones that scanned the QR code get in while someone is guessing. A typed
 * code is limited per connection, per IP and in total; while any limit applies, every typed join
 * answers too_many_tries, right code or not, so the answer says nothing about the code.
 * `paused` is called when the total is reached (the host is told).
 */
export function joinPrecheck(r: NightReader, guard: JoinGuard, actor: TeamActor, a: Record<string, unknown>, paused: () => void): CommandResult | null {
  if (!hasJoinKey(r, a)) {
    const now = r.now();
    const connKey = `c:${actor.connId}`;
    const ipKey = actor.ip ? `ip:${actor.ip}` : null;
    if (now < guard.pausedUntil) return fail("too_many_tries");
    if (guard.recent(guard.joinTries, connKey, now).length >= JOIN_TRIES) return fail("too_many_tries");
    if (ipKey && guard.recent(guard.joinTries, ipKey, now).length >= JOIN_TRIES_PER_IP) return fail("too_many_tries");
    if (!rightRoomCode(r, a)) {
      guard.prune(now);
      guard.record(guard.joinTries, ipKey ? [connKey, ipKey, "all"] : [connKey, "all"], now);
      if ((guard.joinTries.get("all")?.length ?? 0) >= JOIN_TRIES_TOTAL) {
        guard.pausedUntil = now + JOIN_PAUSE_MS;
        guard.joinTries.delete("all");
        paused();
      }
      return fail("room_code");
    }
  }
  const check = joinCheck(r, actor, a);
  return check.ok ? null : check;
}

function newRejoinCode(w: Work): string {
  const used = new Set([...w.m.teams.values()].map((t) => t.rejoinCode));
  for (;;) { const c = randomCode(6); if (!used.has(c)) return c; }
}

export function teamJoin(w: Work, actor: TeamActor, a: Record<string, unknown>): CommandResult {
  const n = w.m.night;
  if (!hasJoinKey(w.read, a) && !rightRoomCode(w.read, a)) return fail("room_code");
  const check = joinCheck(w.read, actor, a);
  if (!check.ok) return check;
  const name = check.name;
  const nameKey = teamNameKey(name);
  const colour = nextColour(w);
  const token = randomToken();
  // S-23: a new name is a new venue team, and its phone gets a team key for next time.
  let teamKey: string | undefined;
  let vid = check.venue?.id ?? null;
  if (!vid) {
    vid = venueTeamId();
    const key = randomToken();
    teamKey = key;
    const rec = { id: vid, name, nameKey, key, createdAt: w.now() };
    w.dirty.roster.push((db) => Roster.insert(db, rec));
  }
  // H-37: with host approval on, a new team waits until the host lets it in. A team that joins
  // with its phone's team key has played here before: it comes straight in unless the venue
  // turned regularsStraightIn off.
  const v = w.venue().venue;
  const waiting = v.joinApproval && !(check.venue && v.regularsStraightIn);
  const team: TeamRec = {
    id: `t-${randomId(8)}`, name, nameKey, colour, tokenHash: sha256(token), rejoinCode: newRejoinCode(w),
    jokerRound: null, joinedAt: w.now(), removedAt: null, venueTeamId: vid, paper: false, waiting,
  };
  w.m.teams.set(team.id, team);
  w.dirty.teams.add(team.id);
  if (!waiting) letIn(w, team);
  return { ok: true, result: { teamId: team.id, token, nightId: n.id, team: name, ...(teamKey ? { teamKey } : {}), ...(waiting ? { waiting: true as const } : {}) } };
}

/** A team is in tonight: the display says hello and the lobby line counts it. */
function letIn(w: Work, team: TeamRec): void {
  w.s.flash = w.flash("team_joined", team.id, { team: team.name });
  w.setLine("lobby", "lobby", { n: w.read.teams().length });
}

/** A team waiting to be let in (H-37), by id, or null. */
function waitingTeam(r: NightReader, id: unknown): TeamRec | null {
  if (typeof id !== "string") return null;
  const t = r.m!.teams.get(id);
  return t && t.removedAt === null && t.waiting ? t : null;
}

/** H-37: the host lets a waiting team in. It becomes one of tonight's teams. */
export function teamAccept(w: Work, a: Record<string, unknown>): CommandResult {
  const team = waitingTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team isn't waiting any more.");
  if (w.read.teams().length >= w.read.quiz.settings.maxTeams) return fail("night_full", "The quiz is full. Remove a team first.");
  team.waiting = false;
  // Tonight's colours were picked among the teams in; pick again now it is in.
  team.colour = nextColour(w);
  w.dirty.teams.add(team.id);
  letIn(w, team);
  return OK;
}

/** H-37: the host turns a waiting team away. Removed like team.remove; its phone is told it wasn't let in. */
export function teamDecline(w: Work, a: Record<string, unknown>): CommandResult {
  const team = waitingTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team isn't waiting any more.");
  dropTeam(w, team, "declined");
  return OK;
}

/** Quiz Start: teams still waiting are turned away (H-37); the quiz has started without them. */
export function declineWaiting(w: Work): void {
  for (const t of w.read.waitingTeams()) dropTeam(w, t, "declined");
}

/** The least used team colour tonight (the lowest one on a tie). */
function nextColour(w: Work): number {
  const used = new Map<number, number>();
  for (const t of w.read.teams()) used.set(t.colour, (used.get(t.colour) ?? 0) + 1);
  let colour = 1;
  for (let c = 1; c <= TEAM_COLOURS; c++) if ((used.get(c) ?? 0) < (used.get(colour) ?? 0)) colour = c;
  return colour;
}

// --- paper teams (H-29) ----------------------------------------------------------------------

/**
 * H-29: the host adds a team that answers on paper. With `venueTeamId` it is a team that played
 * here before (S-23), so its nights and wins carry on; the team plays under `name` if given,
 * else under that team's name. Without it, a new venue team with no phone key. A paper team has
 * no phone: no token, and its rejoin code is never shown or accepted.
 */
export function teamAddPaper(w: Work, a: Record<string, unknown>): CommandResult {
  const r = w.read;
  let venue: VenueTeam | null = null;
  if (a.venueTeamId !== undefined && a.venueTeamId !== null) {
    venue = typeof a.venueTeamId === "string" ? r.roster.get(a.venueTeamId) : null;
    if (!venue || venue.mergedInto) return fail("not_found", "That earlier team could not be found.");
    const vid = venue.id;
    if (lobbyTeams(r).some((t) => t.venueTeamId === vid)) return fail("bad_args", `${venue.name} is already playing tonight.`);
  }
  const name = cleanName(a.name === undefined || a.name === "" ? venue?.name : a.name);
  if (!name) return fail("bad_args", "Team names are 1 to 30 characters.");
  const nameKey = teamNameKey(name);
  if (lobbyTeams(r).some((t) => t.nameKey === nameKey)) return fail("name_taken");
  if (lobbyTeams(r).length >= r.quiz.settings.maxTeams) return fail("night_full");
  let vid: string;
  if (venue) {
    vid = venue.id;
    const into = vid;
    w.dirty.roster.push((db) => {
      Roster.rename(db, into, name, nameKey);
      db.query("UPDATE venue_teams SET retired_at = NULL WHERE id = ?").run(into);
    });
  } else {
    vid = venueTeamId();
    const rec = { id: vid, name, nameKey, key: null, createdAt: w.now() };
    w.dirty.roster.push((db) => Roster.insert(db, rec));
  }
  const team: TeamRec = {
    id: `t-${randomId(8)}`, name, nameKey, colour: nextColour(w), tokenHash: null, rejoinCode: newRejoinCode(w),
    jokerRound: null, joinedAt: w.now(), removedAt: null, venueTeamId: vid, paper: true, waiting: false,
  };
  w.m.teams.set(team.id, team);
  w.dirty.teams.add(team.id);
  w.s.flash = w.flash("team_joined", team.id, { team: name });
  w.setLine("lobby", "lobby", { n: r.teams().length });
  return { ok: true, result: { teamId: team.id } };
}

// --- rejoining and moving (11.2, 11.3) -------------------------------------------------------

/** The team a rejoin or move code names, or null (no side effects). */
function rejoinTarget(r: NightReader, moveCodes: MoveCodes, a: Record<string, unknown>): { team: TeamRec; code: string; viaMove: boolean } | null {
  const code = typeof a.code === "string" ? a.code.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]+$/.test(code) || [...code].some((c) => !CODE_ALPHABET.includes(c))) return null;
  let team: TeamRec | undefined;
  const move = moveCodes.get(code);
  if (move && move.expires > r.now()) team = r.m!.teams.get(move.teamId);
  const viaMove = !!team;
  if (!team && code.length === 6) team = r.teams().find((t) => t.rejoinCode === code);
  // A paper team has no phone (H-29): its rejoin code is never shown, so it never binds one.
  return team && team.removedAt === null && !team.paper ? { team, code, viaMove } : null;
}

/** Rejoin limits and code lookup, before the unit of work (SA-04): a refusal here never copies the night. */
export function rejoinPrecheck(r: NightReader, guard: JoinGuard, moveCodes: MoveCodes, actor: TeamActor, a: Record<string, unknown>): CommandResult | null {
  const now = r.now();
  const connKey = `c:${actor.connId}`;
  const ipKey = actor.ip ? `ip:${actor.ip}` : null;
  if (guard.recent(guard.rejoinTries, connKey, now).length >= REJOIN_TRIES) return fail("too_many_tries");
  const ipTries = ipKey ? guard.recent(guard.rejoinTries, ipKey, now).length : 0;
  const target = rejoinTarget(r, moveCodes, a);
  // Move codes (8 characters, made by the host for one team) skip the IP limits (SA-14).
  if (!target?.viaMove && ipTries >= REJOIN_HARD_PER_IP) return fail("too_many_tries");
  if (target) return null;
  guard.prune(now);
  guard.record(guard.rejoinTries, ipKey ? [connKey, ipKey] : [connKey], now);
  return fail(ipTries >= REJOIN_TRIES_PER_IP ? "too_many_tries" : "bad_code");
}

export function teamRejoin(w: Work, actor: TeamActor, a: Record<string, unknown>): CommandResult {
  const target = rejoinTarget(w.read, w.moveCodes, a);
  if (!target) return fail("bad_code");   // the pre-check found it; kept for direct callers
  const { team, code } = target;
  if (target.viaMove) w.moveCodes.delete(code);
  const token = randomToken();
  team.tokenHash = sha256(token);
  team.rejoinCode = newRejoinCode(w);
  w.dirty.teams.add(team.id);
  w.bye({ teamId: team.id, reason: "moved", keepConn: actor.connId });
  return { ok: true, result: { teamId: team.id, token, nightId: w.m.night.id } };
}

// --- host team commands (H-06, 11.3, D1) ------------------------------------------------------

/** One of tonight's teams (not removed, not waiting to be let in) by id, or null. */
export function activeTeam(r: NightReader, id: unknown): TeamRec | null {
  if (typeof id !== "string") return null;
  const t = r.m!.teams.get(id);
  return t && t.removedAt === null && !t.waiting ? t : null;
}

/** A team in the lobby by id, waiting to be let in (H-37) or not, or null: rename and remove work on both. */
function lobbyTeam(r: NightReader, id: unknown): TeamRec | null {
  if (typeof id !== "string") return null;
  const t = r.m!.teams.get(id);
  return t && t.removedAt === null ? t : null;
}

export function teamRename(w: Work, a: Record<string, unknown>): CommandResult {
  const team = lobbyTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team could not be found.");
  const name = cleanName(a.name);
  if (!name) return fail("bad_args", "Team names are 1 to 30 characters.");
  const key = teamNameKey(name);
  if (lobbyTeams(w.read).some((t) => t.id !== team.id && t.nameKey === key)) return fail("name_taken");
  team.name = name;
  team.nameKey = key;
  w.dirty.teams.add(team.id);
  // A venue team's name is the name it last played under (S-23).
  const vid = team.venueTeamId;
  if (vid) w.dirty.roster.push((db) => Roster.rename(db, vid, name, key));
  return OK;
}

export function teamRemove(w: Work, a: Record<string, unknown>): CommandResult {
  const team = lobbyTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team could not be found.");
  dropTeam(w, team, "removed");
  return OK;
}

function dropTeam(w: Work, team: TeamRec, reason: "removed" | "declined"): void {
  const wasIn = !team.waiting;
  team.removedAt = w.now();
  team.tokenHash = null;
  // Free the name for a new team: name_key is unique per night (6.2), so a removed team's key gets its id appended.
  team.nameKey = `${team.nameKey}#${team.id}`;
  // A venue team made by this join is forgotten; one that played before keeps its other nights (S-23).
  const vid = team.venueTeamId;
  if (vid && !w.read.roster.playedBefore(vid, w.m.night.id)) {
    team.venueTeamId = null;
    const nightId = w.m.night.id;
    w.dirty.roster.push((db) => Roster.dropIfNew(db, vid, nightId));
  }
  w.dirty.teams.add(team.id);
  w.bye({ teamId: team.id, reason });
  if (wasIn) w.setLine("lobby", "lobby", { n: w.read.teams().length });
}

/**
 * S-23, the lobby's "Same team": a team that joined under a new name is the earlier venue team
 * `venueTeamId`. Its new venue team is merged into that one, so its phone's key finds the earlier
 * team next time, and the earlier team takes tonight's name.
 */
export function teamLink(w: Work, a: Record<string, unknown>): CommandResult {
  const team = activeTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team could not be found.");
  const target = typeof a.venueTeamId === "string" ? w.read.roster.get(a.venueTeamId) : null;
  if (!target || target.mergedInto) return fail("not_found", "That earlier team could not be found.");
  if (team.venueTeamId === target.id) return OK;
  if (lobbyTeams(w.read).some((t) => t.venueTeamId === target.id)) return fail("bad_args", `${target.name} is already playing tonight.`);
  const from = team.venueTeamId;
  const nightId = w.m.night.id;
  if (from && w.read.roster.playedBefore(from, nightId)) {
    return fail("bad_args", "This team has played here before. Merge the two teams in Venue settings, Teams, after tonight.");
  }
  const into = target.id;
  const name = team.name;
  const key = team.nameKey;
  w.dirty.roster.push((db) => {
    if (from) Roster.merge(db, from, into);
    Roster.rename(db, into, name, key);
    db.query("UPDATE venue_teams SET retired_at = NULL WHERE id = ?").run(into);
  });
  team.venueTeamId = into;
  w.dirty.teams.add(team.id);
  return OK;
}

/** Quiz End: a team without a venue team (it joined before migration 002) gets one, with no key (S-23). */
export function linkUnlinked(w: Work): void {
  for (const t of w.read.teams()) {
    if (t.venueTeamId) continue;
    const rec = { id: venueTeamId(), name: t.name, nameKey: t.nameKey, key: null, createdAt: t.joinedAt };
    t.venueTeamId = rec.id;
    w.dirty.teams.add(t.id);
    w.dirty.roster.push((db) => Roster.insert(db, rec));
  }
}

export function teamMoveCode(w: Work, a: Record<string, unknown>): CommandResult {
  const team = activeTeam(w.read, a.teamId);
  if (!team) return fail("not_found", "That team could not be found.");
  if (team.paper) return fail("bad_args", "This team plays on paper, so it has no phone to move.");
  const now = w.now();
  for (const [c, v] of w.moveCodes) if (v.expires <= now || v.teamId === team.id) w.moveCodes.delete(c);
  let code: string;
  do code = randomCode(8); while (w.moveCodes.has(code));
  w.moveCodes.set(code, { teamId: team.id, expires: now + MOVE_CODE_TTL_MS });
  return { ok: true, result: { code, url: `${w.publicUrl}/m/${code}` } };
}

/** New room code and join key for the open night, keeping the teams (D1): for a code that has leaked. */
export function newRoomCode(w: Work): CommandResult {
  const n = w.m.night;
  let code = n.roomCode;
  while (code === n.roomCode) code = roomCode();
  n.roomCode = code;
  w.s.joinKey = randomCode(JOIN_KEY_LENGTH);
  w.dirty.night = true;
  w.after(() => w.guard.resetJoins());
  return { ok: true, result: { roomCode: code } };
}
