// Returning teams (S-23) and the hall of fame (H-21) through the night engine.
import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import { hostView, displayView } from "../../src/server/night/views.ts";
import { choice, code, host, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup() {
  const r = rig();
  rigs.push(r);
  writeQuiz(r.dataDir, makeQuiz("friday", [[q(text("Fleetwood Mac")), q(choice(0))]]));
  return r;
}

let conn = 5000;
type Joined = { teamId: string; token: string; teamKey?: string; team: string; actor: { role: "team"; teamId: string; connId: number } };
function join(r: Rig, args: Record<string, unknown>): Joined {
  const actor = { role: "team" as const, teamId: null, connId: conn++ };
  const res = r.engine.command(actor, "team.join", { roomCode: r.engine.m!.night.roomCode, ...args });
  if (!res.ok) throw new Error(`join failed: ${JSON.stringify(res.error)}`);
  const out = res.result as Omit<Joined, "actor">;
  return { ...out, actor: { role: "team", teamId: out.teamId, connId: actor.connId } };
}
const tryJoin = (r: Rig, args: Record<string, unknown>) =>
  r.engine.command({ role: "team", teamId: null, connId: conn++ }, "team.join", { roomCode: r.engine.m!.night.roomCode, ...args });

/** Opens, starts and ends a night early (so it has results), then closes it. `winner` answers right. */
function playNight(r: Rig, joins: () => Joined[], winner?: (teams: Joined[]) => Joined) {
  host(r, "night.open", { quizId: "friday" });
  const teams = joins();
  host(r, "quiz.start");
  host(r, "round.start");
  host(r, "question.next");
  host(r, "lock");
  if (winner) host(r, "mark.team", { questionId: r.engine.quiz.rounds[0]!.questions[0]!.id, teamId: winner(teams).teamId, mark: "correct" });
  host(r, "quiz.end", { early: true });
  host(r, "night.close");
  return teams;
}

const venueId = (r: Rig, teamId: string) => r.engine.m!.teams.get(teamId)!.venueTeamId;

describe("returning teams (S-23)", () => {
  test("a new team gets a team key; next night the key joins it as the same team, under its name", () => {
    const r = setup();
    const [first] = playNight(r, () => [join(r, { name: "Quizzards" }), join(r, { name: "Brains" })]);
    expect(first!.teamKey).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(first!.team).toBe("Quizzards");

    host(r, "night.open", { quizId: "friday" });
    const back = join(r, { teamKey: first!.teamKey });
    expect(back.team).toBe("Quizzards");
    expect(back.teamKey).toBeUndefined();
    const before = r.engine.roster.played();
    expect([...before.values()].length).toBe(2);
    expect(hostView(r.engine).teams[0]!.regular).toEqual({ nights: 1, wins: expect.any(Number) });
    // The same key again (a second phone of the team) is the "already has a phone" answer.
    expect(code(tryJoin(r, { teamKey: first!.teamKey }))).toBe("team_has_phone");
    // A key nobody knows, or not a string.
    expect(code(tryJoin(r, { teamKey: "x".repeat(43) }))).toBe("unknown_team");
    expect(code(tryJoin(r, { teamKey: 42 }))).toBe("unknown_team");
  });

  test("a new name that matches an earlier team is flagged, and Same team links it", () => {
    const r = setup();
    playNight(r, () => [join(r, { name: "Quizzards" }), join(r, { name: "Brains" })]);
    const brainsBefore = [...r.engine.roster.list(new Set())].find((t) => t.name === "Brains")!;

    host(r, "night.open", { quizId: "friday" });
    const typed = join(r, { name: "brains" });
    const t = hostView(r.engine).teams[0]!;
    expect(t.regular).toBeNull();
    expect(t.likely).toMatchObject({ venueTeamId: brainsBefore.id, name: "Brains", nights: 1 });
    const fresh = venueId(r, typed.teamId)!;
    expect(fresh).not.toBe(brainsBefore.id);

    host(r, "team.link", { teamId: typed.teamId, venueTeamId: brainsBefore.id });
    expect(venueId(r, typed.teamId)).toBe(brainsBefore.id);
    const after = hostView(r.engine).teams[0]!;
    expect(after.likely).toBeNull();
    expect(after.regular).toEqual({ nights: 1, wins: expect.any(Number) });
    // The earlier team takes tonight's spelling, and the phone's new key now finds it.
    expect(r.engine.roster.get(brainsBefore.id)!.name).toBe("brains");
    expect(r.engine.roster.byKey(typed.teamKey!)!.id).toBe(brainsBefore.id);
    // Linking twice is a no-op; another team can't take the same earlier team.
    host(r, "team.link", { teamId: typed.teamId, venueTeamId: brainsBefore.id });
    const other = join(r, { name: "Someone" });
    expect(code(r.engine.command(r.host, "team.link", { teamId: other.teamId, venueTeamId: brainsBefore.id }))).toBe("bad_args");
    expect(code(r.engine.command(r.host, "team.link", { teamId: other.teamId, venueTeamId: "v-nope" }))).toBe("not_found");
  });

  test("renaming tonight renames the team across nights", () => {
    const r = setup();
    host(r, "night.open", { quizId: "friday" });
    const a = join(r, { name: "Quizards" });
    host(r, "team.rename", { teamId: a.teamId, name: "Quizzards" });
    expect(r.engine.roster.get(venueId(r, a.teamId)!)!.name).toBe("Quizzards");
  });

  test("a team removed in the lobby, and the teams of a night closed in the lobby, are forgotten", () => {
    const r = setup();
    host(r, "night.open", { quizId: "friday" });
    const gone = join(r, { name: "Rude name" });
    const vid = venueId(r, gone.teamId)!;
    host(r, "team.remove", { teamId: gone.teamId });
    expect(r.engine.roster.get(vid)).toBeNull();
    expect(r.engine.roster.byKey(gone.teamKey!)).toBeNull();
    const stays = join(r, { name: "Early birds" });
    const vid2 = venueId(r, stays.teamId)!;
    host(r, "night.close");
    expect(r.engine.roster.get(vid2)).toBeNull();
    expect(r.engine.roster.list(new Set())).toEqual([]);
  });

  test("retired teams are not offered to phones or matched; merging is refused for teams of one night", () => {
    const r = setup();
    const [a, b] = playNight(r, () => [join(r, { name: "Quizzards" }), join(r, { name: "Brains" })]);
    const list = r.engine.roster.list(new Set());
    const qz = list.find((t) => t.name === "Quizzards")!;
    const br = list.find((t) => t.name === "Brains")!;
    expect(r.engine.roster.mergeTeams(qz.id, br.id, new Set())).toMatchObject({ ok: false, code: "same_night" });
    r.engine.roster.retire(qz.id, true, r.clock.now());
    r.engine.rosterChanged();
    host(r, "night.open", { quizId: "friday" });
    expect(code(tryJoin(r, { teamKey: a!.teamKey }))).toBe("unknown_team");
    join(r, { name: "Quizzards" });
    expect(hostView(r.engine).teams[0]!.likely).toBeNull();
    void b;
  });

  test("merging a duplicate keeps both phone keys and both nights", () => {
    const r = setup();
    const [a] = playNight(r, () => [join(r, { name: "Quizzards" })]);
    r.clock.advance(7 * 86_400_000);
    const [b] = playNight(r, () => [join(r, { name: "Quizards" })]);
    const list = r.engine.roster.list(new Set());
    const keep = list.find((t) => t.name === "Quizzards")!;
    const dup = list.find((t) => t.name === "Quizards")!;
    expect(r.engine.roster.mergeTeams(dup.id, keep.id, new Set([keep.id]))).toMatchObject({ ok: false, code: "playing_tonight" });
    expect(r.engine.roster.mergeTeams(dup.id, keep.id, new Set())).toEqual({ ok: true });
    const merged = r.engine.roster.list(new Set());
    expect(merged.map((t) => [t.name, t.nights])).toEqual([["Quizzards", 2]]);
    expect(r.engine.roster.byKey(a!.teamKey!)!.id).toBe(keep.id);
    expect(r.engine.roster.byKey(b!.teamKey!)!.id).toBe(keep.id);
  });
});

describe("hall of fame (H-21)", () => {
  test("counts wins and nights by team, so a rename keeps the record; the holding panel gets a summary", () => {
    const r = setup();
    expect(r.engine.roster.fameSummary()).toBeNull();
    const [qz, br] = playNight(r, () => [join(r, { name: "Quizzards" }), join(r, { name: "Brains" })], (t) => t[0]!);
    r.clock.advance(7 * 86_400_000);
    playNight(r, () => [join(r, { teamKey: qz!.teamKey }), join(r, { teamKey: br!.teamKey })], (t) => t[0]!);
    r.clock.advance(7 * 86_400_000);
    playNight(r, () => [join(r, { teamKey: qz!.teamKey }), join(r, { name: "Newbies" })], (t) => t[1]!);
    const vid = r.engine.roster.byKey(qz!.teamKey!)!.id;
    r.engine.roster.renameTeam(vid, "The Quizzards", "the quizzards");

    const board = r.engine.roster.fame();
    expect(board.nights).toBe(3);
    expect(board.mostWins.map((x) => [x.name, x.wins, x.nights])).toEqual([["The Quizzards", 2, 3], ["Newbies", 1, 1]]);
    expect(board.mostNights.map((x) => [x.name, x.nights])).toEqual([["The Quizzards", 3], ["Brains", 2], ["Newbies", 1]]);
    expect(board.recent.map((x) => x.winners)).toEqual([["Newbies"], ["The Quizzards"], ["The Quizzards"]]);

    host(r, "night.open", { quizId: "friday" });
    const n = displayView(r.engine).night!;
    expect(n.holdingPanels).toContain("fame");
    expect(n.fame).toEqual({
      mostWins: [{ name: "The Quizzards", wins: 2 }, { name: "Newbies", wins: 1 }],
      recent: board.recent.slice(0, 3).map((x) => ({ date: x.date, winners: x.winners })),
    });
  });

  test("halftime gets the hall of fame only with the venue's panels-at-halftime setting on (H-17 halftime)", () => {
    const r = setup();
    writeQuiz(r.dataDir, makeQuiz("two", [[q(text("Fleetwood Mac"))], [q(text("Oslo"))]], { halftimeAfterRound: 1 }));
    playNight(r, () => [join(r, { name: "Quizzards" })], (t) => t[0]!);
    const toHalftime = () => {
      host(r, "night.open", { quizId: "two" });
      join(r, { name: "Brains" });
      host(r, "quiz.start");
      host(r, "round.start");
      host(r, "question.next");
      host(r, "lock");
      host(r, "round.finish");
      host(r, "reveal.start");
      host(r, "leaderboard.show");
      host(r, "round.next");
      expect(r.engine.state.phase).toBe("halftime");
      return displayView(r.engine).night!;
    };
    const off = toHalftime();
    expect(off.halftimePanels).toBe(false);
    expect(off.fame).toBeNull();
    host(r, "quiz.end", { early: true });
    host(r, "night.close");

    writeFileSync(pathJoin(r.dataDir, "venue.json"), JSON.stringify({ format: "lockin.venue/1", holding: { atHalftime: true } }));
    r.clock.advance(3_000);   // the engine keeps the venue for 2 seconds
    const on = toHalftime();
    expect(on.halftimePanels).toBe(true);
    expect(on.fame?.mostWins.map((x) => x.name)).toContain("Quizzards");
  });
});
