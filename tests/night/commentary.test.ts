// T-23 leaderboard commentary from rules: which moment a leaderboard gets.
import { describe, expect, test } from "bun:test";
import type { StandingRow } from "../../src/shared/rules-api.ts";
import { leaderboardMoment, leaderboardMoments, type CommentaryInput } from "../../src/server/night/commentary.ts";

/** Rows from [teamId, total, roundScore] in standings order; equal totals share a position. */
function rows(spec: [string, number, number?][], decidedBy: StandingRow["decidedBy"] = "points"): StandingRow[] {
  let pos = 0;
  return spec.map(([teamId, total, roundScore], i) => {
    if (i === 0 || spec[i - 1]![1] !== total) pos = i + 1;
    const shared = spec.filter((s) => s[1] === total).length > 1;
    return { teamId, position: pos, shared, total, roundScores: Array(6).fill(roundScore ?? total), roundWins: 0, decidedBy };
  });
}
const input = (over: Partial<CommentaryInput>): CommentaryInput => ({ before: null, after: [], round: 0, roundCount: 6, previous: null, ...over });
const keys = (i: CommentaryInput) => leaderboardMoments(i).map((m) => m.key);

describe("leaderboard moments (T-23)", () => {
  test("empty leaderboard: nothing", () => {
    expect(leaderboardMoment(input({}))).toBeNull();
  });

  test("tie breaker decided first place comes first", () => {
    const after = rows([["a", 6], ["b", 6]]).map((r, i) => ({ ...r, position: i + 1, decidedBy: "tie_breaker" as const }));
    expect(leaderboardMoment(input({ after }))).toEqual({ key: "tie_breaker", teamIds: ["a"] });
  });

  test("lead change names the new leader; joint new leaders use lead_change_shared", () => {
    const before = rows([["a", 5], ["b", 3], ["c", 1]]);
    expect(leaderboardMoment(input({ before, after: rows([["b", 9], ["a", 5], ["c", 1]]), round: 1 }))).toEqual({ key: "lead_change", teamIds: ["b"] });
    expect(leaderboardMoment(input({ before, after: rows([["a", 7], ["b", 7], ["c", 1]]), round: 1 }))?.key).toBe("lead_change_shared");
  });

  test("runaway leader: 5 or more points clear and a quarter of their total", () => {
    expect(leaderboardMoment(input({ after: rows([["a", 12], ["b", 6]]) }))).toEqual({ key: "runaway_leader", teamIds: ["a"], n: 6 });
    expect(keys(input({ after: rows([["a", 30], ["b", 25]]) }))).not.toContain("runaway_leader"); // 5 of 30 is under a quarter
    expect(keys(input({ after: rows([["a", 8], ["b", 4]]) }))).not.toContain("runaway_leader");
  });

  test("close race: top two within a point, once the leader has scored", () => {
    expect(leaderboardMoment(input({ after: rows([["a", 6], ["b", 5]]) }))).toEqual({ key: "close_race", teamIds: ["a", "b"] });
    expect(leaderboardMoment(input({ after: rows([["a", 0], ["b", 0]]) }))).toBeNull();
  });

  test("three-way fight beats a close race", () => {
    expect(keys(input({ after: rows([["a", 7], ["b", 6], ["c", 5], ["d", 1]]) })).slice(0, 2)).toEqual(["three_way", "close_race"]);
  });

  test("UI-79: four or more teams within 2 points is no three-way fight; the close race line stands", () => {
    expect(keys(input({ after: rows([["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 0]]) }))).not.toContain("three_way");
    expect(keys(input({ after: rows([["a", 7], ["b", 6], ["c", 5], ["d", 5]]) }))[0]).toBe("close_race");
  });

  test("next round is the last: the leader has it to lose", () => {
    const m = leaderboardMoment(input({ before: rows([["a", 3], ["b", 1]]), after: rows([["a", 6], ["b", 2]]), round: 4, roundCount: 6 }));
    expect(m).toEqual({ key: "final_round", teamIds: ["a"], n: 4 });
  });

  test("big climb and big drop: 3 or more places since the last leaderboard", () => {
    const before = rows([["a", 9], ["b", 8], ["c", 7], ["d", 6], ["e", 1]]);
    const after = rows([["a", 20, 11], ["d", 19, 13], ["b", 12, 4], ["c", 11, 4], ["e", 2, 1]]);
    // d rose 4th -> 2nd (2 places): no climb
    expect(keys(input({ before, after, round: 1 }))).not.toContain("big_climb");
    const after2 = rows([["e", 30, 29], ["a", 20, 11], ["b", 12, 4], ["c", 11, 4], ["d", 7, 1]]);
    const ks = keys(input({ before, after: after2, round: 1 }));
    expect(ks[0]).toBe("lead_change");
    const climb = leaderboardMoments(input({ before, after: after2, round: 1 })).find((m) => m.key === "big_climb");
    expect(climb).toEqual({ key: "big_climb", teamIds: ["e"], n: 4 });
  });

  test("a big drop that is also the wooden spoon is said once, as the spoon", () => {
    const before = rows([["a", 9], ["b", 8], ["c", 7], ["d", 6], ["e", 1]]);
    const after = rows([["b", 9, 1], ["c", 9, 2], ["d", 9, 3], ["e", 8, 7], ["a", 2, 0]]);
    const ks = keys(input({ before, after, round: 1 }));
    expect(ks).toContain("wooden_spoon");
    expect(ks).not.toContain("big_drop");
  });

  test("round best: one team top scorer this round and not the leader, with 3 or more teams", () => {
    const m = leaderboardMoments(input({ after: rows([["a", 20, 2], ["b", 15, 9], ["c", 4, 4]]) })).find((x) => x.key === "round_best");
    expect(m).toEqual({ key: "round_best", teamIds: ["b"], n: 9 });
    expect(keys(input({ after: rows([["a", 20, 9], ["b", 15, 2], ["c", 4, 4]]) }))).not.toContain("round_best");
  });

  test("wooden spoon: 4 or more teams, last alone, not the first or last leaderboard", () => {
    const before = rows([["a", 3], ["b", 2], ["c", 1], ["d", 0]]);
    const after = rows([["a", 20], ["b", 18], ["c", 10], ["d", 2]]);
    expect(keys(input({ before, after, round: 1 }))).toContain("wooden_spoon");
    expect(keys(input({ after, round: 0 }))).not.toContain("wooden_spoon");
    expect(keys(input({ before, after, round: 5, roundCount: 6 }))).not.toContain("wooden_spoon");
    expect(keys(input({ before, after: rows([["a", 20], ["b", 18], ["c", 2], ["d", 2]]), round: 1 }))).not.toContain("wooden_spoon");
    expect(keys(input({ before: before.slice(0, 3), after: after.slice(0, 3), round: 1 }))).not.toContain("wooden_spoon");
  });

  test("the previous leaderboard's kind goes to the back, unless it is news", () => {
    const after = rows([["a", 12, 1], ["b", 6, 6], ["c", 3, 0]]);
    const before = rows([["a", 11], ["b", 0], ["c", 3]]);
    expect(keys(input({ before, after, round: 1 }))[0]).toBe("runaway_leader");
    expect(keys(input({ before, after, round: 1, previous: "runaway_leader" }))).toEqual(["round_best", "runaway_leader"]);
    // only one moment: it still shows
    expect(leaderboardMoment(input({ after: rows([["a", 12], ["b", 6]]), previous: "runaway_leader" }))?.key).toBe("runaway_leader");
    // news is never pushed back
    const lb = input({ before: rows([["a", 5], ["b", 3]]), after: rows([["b", 9], ["a", 5]]), round: 1, previous: "lead_change" });
    expect(keys(lb)[0]).toBe("lead_change");
  });
});
