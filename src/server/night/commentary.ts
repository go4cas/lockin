// T-23 leaderboard commentary from rules (no AI, works offline). Pure: spots the moments on a
// leaderboard; the engine turns the first one that has a line into `lines.leaderboard` with the
// copy picker. The moment (key, teams, number) is kept in the night state so T-24 can later ask
// an AI for a fresh line about the same moment and fall back to these pools.
//
// Rules and thresholds: docs/COPY.md ("Leaderboard commentary") and TECH-SPEC 5.5.

import type { StandingRow } from "../../shared/rules-api.ts";

export type MomentKey =
  | "tie_breaker" | "lead_change" | "lead_change_shared" | "final_round" | "three_way" | "close_race"
  | "runaway_leader" | "big_climb" | "round_best" | "big_drop" | "wooden_spoon";

/** One thing worth saying about a leaderboard. `teamIds` are the teams the line names ({team}). */
export interface Moment {
  key: MomentKey;
  teamIds: string[];
  /** The number the line can use ({n}): places climbed or dropped, points ahead, round score. */
  n?: number;
}

export interface CommentaryInput {
  /** The leaderboard after the previous round; null for the first leaderboard of the night. */
  before: StandingRow[] | null;
  after: StandingRow[];
  /** 0-based round that just finished, and how many rounds the quiz has. */
  round: number;
  roundCount: number;
  /** The moment shown on the previous leaderboard, so the same kind of line doesn't come round every time. */
  previous: MomentKey | null;
}

/** A climb or drop of this many places is worth a line. */
export const BIG_MOVE = 3;
/** A runaway leader is at least this many points clear, and at least RUNAWAY_SHARE of their own total. */
export const RUNAWAY_POINTS = 5;
export const RUNAWAY_SHARE = 0.25;
/** The top three within this many points is a three-way fight. */
export const THREE_WAY_POINTS = 2;
/** Moments that are news: they show even when the previous leaderboard had the same kind. */
const NEWS: ReadonlySet<MomentKey> = new Set(["tie_breaker", "lead_change", "lead_change_shared", "final_round"]);

/**
 * Every moment on this leaderboard, best first. Order: tie_breaker, lead_change (or
 * lead_change_shared), final_round, three_way, close_race, runaway_leader, big_climb, round_best,
 * big_drop, wooden_spoon. A kind that was on the previous leaderboard moves to the end of the list
 * unless it is news, so a runaway leader or a close race doesn't get the same kind of line every round.
 */
export function leaderboardMoments(i: CommentaryInput): Moment[] {
  const rows = [...i.after].sort((a, b) => a.position - b.position);
  const out: Moment[] = [];
  if (rows.length === 0) return out;
  const leaders = rows.filter((r) => r.position === 1);
  const top = rows[0]!;
  const second = rows[1];
  const ids = (rs: StandingRow[]) => rs.map((r) => r.teamId);

  if (leaders.some((r) => r.decidedBy === "tie_breaker")) out.push({ key: "tie_breaker", teamIds: ids(leaders) });

  if (i.before) {
    const was = new Set(i.before.filter((r) => r.position === 1).map((r) => r.teamId));
    if (leaders.some((r) => !was.has(r.teamId))) {
      out.push({ key: leaders.length > 1 ? "lead_change_shared" : "lead_change", teamIds: ids(leaders) });
    }
  }

  // The next round is the last one: say who has it to lose.
  if (i.roundCount >= 2 && i.round === i.roundCount - 2 && leaders.length === 1 && second && top.total > 0) {
    out.push({ key: "final_round", teamIds: [top.teamId], n: top.total - second.total });
  }

  const third = rows[2];
  const fourth = rows[3];
  // UI-79: exactly three in it; with a fourth team as close, "three-way" would be wrong.
  if (third && top.total > 0 && top.total - third.total <= THREE_WAY_POINTS && !(fourth && top.total - fourth.total <= THREE_WAY_POINTS)) {
    out.push({ key: "three_way", teamIds: ids(rows.slice(0, 3)), n: 3 });
  }

  if (second && top.total > 0 && top.total - second.total <= 1) {
    out.push({ key: "close_race", teamIds: [top.teamId, second.teamId] });
  }

  if (second && leaders.length === 1) {
    const gap = top.total - second.total;
    if (gap >= RUNAWAY_POINTS && gap >= top.total * RUNAWAY_SHARE) out.push({ key: "runaway_leader", teamIds: [top.teamId], n: gap });
  }

  if (i.before) {
    const was = new Map(i.before.map((r) => [r.teamId, r.position]));
    const moves = rows
      .map((r) => ({ r, by: (was.get(r.teamId) ?? r.position) - r.position }))
      .filter((m) => was.has(m.r.teamId));
    const climb = best(moves, (m) => m.by);
    if (climb && climb.by >= BIG_MOVE) out.push({ key: "big_climb", teamIds: [climb.r.teamId], n: climb.by });
    const drop = best(moves, (m) => -m.by);
    if (drop && -drop.by >= BIG_MOVE) out.push({ key: "big_drop", teamIds: [drop.r.teamId], n: -drop.by });
  }

  // The team that won the round on its own, when that isn't simply the leader.
  if (rows.length >= 3) {
    const scoreOf = (r: StandingRow) => r.roundScores[i.round] ?? 0;
    const high = Math.max(...rows.map(scoreOf));
    const winners = rows.filter((r) => scoreOf(r) === high);
    if (high > 0 && winners.length === 1 && winners[0]!.position !== 1) {
      out.push({ key: "round_best", teamIds: [winners[0]!.teamId], n: high });
    }
  }

  // Last place, on its own. Only with 4 or more teams (so it isn't half the room), not on the first
  // leaderboard (too early to tease) and not after the last round (final standings has last_place).
  if (rows.length >= 4 && i.before && i.round < i.roundCount - 1) {
    const last = rows[rows.length - 1]!;
    const lastPos = last.position;
    const atLast = rows.filter((r) => r.position === lastPos);
    if (atLast.length === 1 && lastPos > 1) out.push({ key: "wooden_spoon", teamIds: [last.teamId] });
  }

  // Remove a big_drop that names the same team as the wooden spoon (one dig per team is plenty).
  const spoon = out.find((m) => m.key === "wooden_spoon")?.teamIds[0];
  const list = out.filter((m) => !(m.key === "big_drop" && m.teamIds[0] === spoon));

  if (!i.previous || NEWS.has(i.previous)) return list;
  return [...list.filter((m) => m.key !== i.previous), ...list.filter((m) => m.key === i.previous)];
}

/** The moment to show, or null when nothing on this leaderboard is worth a line. */
export function leaderboardMoment(i: CommentaryInput): Moment | null {
  return leaderboardMoments(i)[0] ?? null;
}

/** The largest by `f`, first in standings order on a tie; null for an empty list. */
function best<T>(xs: T[], f: (x: T) => number): T | null {
  let out: T | null = null;
  for (const x of xs) if (out === null || f(x) > f(out)) out = x;
  return out;
}
