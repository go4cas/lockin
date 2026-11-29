// Paper teams (H-29): the host adds them in the lobby, types in or ticks their answers after the
// lock, and they score, rank and join the hall of fame like phone teams.
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { displayView, hostView } from "../../src/server/night/views.ts";
import { choice, code, host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(settings: Record<string, unknown> = {}) {
  const r = rig();
  rigs.push(r);
  writeQuiz(r.dataDir, makeQuiz("friday", [
    [q(text("Fleetwood Mac")), q(choice(0)), q({ type: "closest", value: 100 })],
    [q(text("Oslo"))],
  ], settings));
  host(r, "night.open", { quizId: "friday" });
  return r;
}

const addPaper = (r: Rig, args: Record<string, unknown>) => (host(r, "team.addPaper", args) as { teamId: string }).teamId;
const qid = (r: Rig, round: number, i: number) => r.engine.quiz.rounds[round]!.questions[i]!.id;

/** Starts round 1 and shows and locks every question (per-question mode). */
function playRound1(r: Rig) {
  host(r, "quiz.start");
  host(r, "round.start");
  for (let i = 0; i < 3; i++) { host(r, "question.next"); host(r, "lock"); }
}

describe("paper teams (H-29)", () => {
  test("the host adds a paper team in the lobby; it has no phone and is listed as paper", () => {
    const r = setup();
    const phone = joinTeam(r, "Phones");
    const paper = addPaper(r, { name: "  The Inkwells " });
    const t = r.engine.m!.teams.get(paper)!;
    expect(t).toMatchObject({ name: "The Inkwells", paper: true, tokenHash: null });
    expect(t.venueTeamId).toMatch(/^v-/);
    const hv = hostView(r.engine);
    expect(hv.teams.map((x) => [x.name, x.paper])).toEqual([["Phones", false], ["The Inkwells", true]]);
    expect(displayView(r.engine).teams.map((x) => x.name)).toEqual(["Phones", "The Inkwells"]);
    // Names are shared with phone teams, and the team limit counts both.
    expect(code(r.engine.command(r.host, "team.addPaper", { name: "phones" }))).toBe("name_taken");
    expect(code(r.engine.command(r.host, "team.addPaper", { name: "" }))).toBe("bad_args");
    // No phone can take a paper team: its rejoin code is refused, and there is nothing to move.
    const res = r.engine.command({ role: "team", teamId: null, connId: 999 }, "team.rejoin", { code: t.rejoinCode });
    expect(code(res)).toBe("bad_code");
    expect(code(r.engine.command(r.host, "team.moveCode", { teamId: paper }))).toBe("bad_args");
    expect(phone.teamId).toBeTruthy();
  });

  test("paper teams can only be added in the lobby, and are written with paper = 1", () => {
    const r = setup();
    joinTeam(r, "Phones");
    addPaper(r, { name: "Inkwells" });
    playRound1(r);
    expect(code(r.engine.command(r.host, "team.addPaper", { name: "Late" }))).toBe("wrong_phase");
    const db = new Database(join(r.dataDir, "lockin.db"), { readonly: true });
    const rows = db.query<{ name: string; paper: number; token_hash: string | null }, []>("SELECT name, paper, token_hash FROM teams ORDER BY joined_at").all();
    db.close();
    expect(rows.map((x) => [x.name, x.paper, x.token_hash === null])).toEqual([["Phones", 0, false], ["Inkwells", 1, true]]);
  });

  test("at the lock a paper team waits for the host: reveal is blocked until it is marked", () => {
    const r = setup();
    const phone = joinTeam(r, "Phones");
    const paper = addPaper(r, { name: "Inkwells" });
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    // The display's "answered" count and ticks leave paper teams out.
    expect(displayView(r.engine).question!.of).toBe(1);
    r.engine.command(phone, "answer.submit", { questionId: qid(r, 0, 0), value: { type: "text", text: "Fleetwood Mac" } });
    host(r, "lock");
    // Everyone with a phone answered, so the "all in" line is used.
    expect(displayView(r.engine).lockedMoment!.all).toBe(true);
    const mq = hostView(r.engine).marking!.questions[0]!;
    expect(mq.noAnswer).toEqual([]);
    expect(mq.paper).toEqual([{ teamId: paper, value: null, display: null, mark: "pending" }]);
    expect(mq.pending).toBe(1);
    for (let i = 1; i < 3; i++) { host(r, "question.next"); host(r, "lock"); }
    host(r, "round.finish");
    expect(code(r.engine.command(r.host, "reveal.start", {}))).toBe("marks_pending");
    for (let i = 0; i < 3; i++) host(r, "mark.team", { questionId: qid(r, 0, i), teamId: paper, mark: i === 2 ? "wrong" : "correct" });
    host(r, "reveal.start");
    const rows = hostView(r.engine).standings!.rows;
    expect(rows.find((x) => x.teamId === paper)!.total).toBe(2);
    expect(rows.find((x) => x.teamId === phone.teamId)!.total).toBe(1);
  });

  test("typed-in answers are marked like a phone's; closest is marked again for everyone", () => {
    const r = setup();
    const phone = joinTeam(r, "Phones");
    const paper = addPaper(r, { name: "Inkwells" });
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    host(r, "lock");
    host(r, "question.next");
    host(r, "lock");
    host(r, "question.next");
    r.engine.command(phone, "answer.submit", { questionId: qid(r, 0, 2), value: { type: "number", value: 90 } });
    host(r, "lock");
    const mark = (teamId: string, i: number) => r.engine.answer(teamId, qid(r, 0, i))!.mark;
    expect(mark(phone.teamId, 2)).toBe("correct");
    // Text: an exact match is right; a near miss waits in the groups with the phones' answers.
    host(r, "answer.paper", { questionId: qid(r, 0, 0), teamId: paper, value: { type: "text", text: "fleetwood mac" } });
    expect(mark(paper, 0)).toBe("correct");
    host(r, "answer.paper", { questionId: qid(r, 0, 0), teamId: paper, value: { type: "text", text: "Fleetwod" } });
    expect(mark(paper, 0)).toBe("pending");
    // Paper teams have their own rows, never a place in the answer groups.
    expect(hostView(r.engine).marking!.questions[0]!.groups.some((g) => g.teamIds.includes(paper))).toBe(false);
    expect(hostView(r.engine).marking!.questions[0]!.paper[0]).toMatchObject({ display: "Fleetwod", mark: "pending" });
    // Choice: right or wrong at once.
    host(r, "answer.paper", { questionId: qid(r, 0, 1), teamId: paper, value: { type: "choice", index: 2 } });
    expect(mark(paper, 1)).toBe("wrong");
    // Closest: the paper team was nearer, so the phone loses it.
    host(r, "answer.paper", { questionId: qid(r, 0, 2), teamId: paper, value: { type: "number", value: 99 } });
    expect(mark(paper, 2)).toBe("correct");
    expect(mark(phone.teamId, 2)).toBe("wrong");
    expect(hostView(r.engine).marking!.questions[2]!.paper[0]).toMatchObject({ display: "99", mark: "correct" });
    // Cleared: back to waiting for the host; the phone is nearest again.
    host(r, "answer.paper", { questionId: qid(r, 0, 2), teamId: paper, value: null });
    expect(mark(paper, 2)).toBe("pending");
    expect(mark(phone.teamId, 2)).toBe("correct");
    // Refusals: a phone team, a wrong value, an open question.
    expect(code(r.engine.command(r.host, "answer.paper", { questionId: qid(r, 0, 2), teamId: phone.teamId, value: { type: "number", value: 1 } }))).toBe("not_found");
    expect(code(r.engine.command(r.host, "answer.paper", { questionId: qid(r, 0, 2), teamId: paper, value: { type: "text", text: "x" } }))).toBe("bad_args");
    expect(code(r.engine.command(r.host, "answer.paper", { questionId: qid(r, 1, 0), teamId: paper, value: { type: "text", text: "Oslo" } }))).toBe("not_found");
  });

  test("the host plays a paper team's joker; phone teams play their own", () => {
    const r = setup({ joker: true });
    const phone = joinTeam(r, "Phones");
    const paper = addPaper(r, { name: "Inkwells" });
    expect(code(r.engine.command(r.host, "team.joker", { teamId: phone.teamId, round: 0 }))).toBe("not_allowed");
    expect(code(r.engine.command(r.host, "team.joker", { teamId: paper, round: 1 }))).toBe("joker_wrong_round");
    host(r, "team.joker", { teamId: paper, round: 0 });
    expect(r.engine.m!.teams.get(paper)!.jokerRound).toBe(0);
    expect(code(r.engine.command(r.host, "team.joker", { teamId: paper, round: 0 }))).toBe("joker_used");
  });

  test("a returning team plays on paper: linked by venueTeamId, nights and wins carry on", () => {
    const r = setup();
    const ph = joinTeam(r, "Quizzards");
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    host(r, "lock");
    host(r, "mark.team", { questionId: qid(r, 0, 0), teamId: ph.teamId, mark: "correct" });
    host(r, "quiz.end", { early: true });
    const vid = r.engine.m!.teams.get(ph.teamId)!.venueTeamId!;
    host(r, "night.close");

    host(r, "night.open", { quizId: "friday" });
    const paper = addPaper(r, { venueTeamId: vid });
    expect(r.engine.m!.teams.get(paper)).toMatchObject({ name: "Quizzards", venueTeamId: vid, paper: true });
    expect(hostView(r.engine).teams[0]!.regular).toEqual({ nights: 1, wins: 1 });
    // The same team can't be added twice, and an unknown id is refused.
    expect(code(r.engine.command(r.host, "team.addPaper", { venueTeamId: vid, name: "Again" }))).toBe("bad_args");
    expect(code(r.engine.command(r.host, "team.addPaper", { venueTeamId: "v-nope" }))).toBe("not_found");
    // Its phone key (or name) now says the team is on paper tonight.
    const key = r.engine.command({ role: "team", teamId: null, connId: 998 }, "team.join", { roomCode: r.engine.m!.night.roomCode, name: "Quizzards" });
    expect(key.ok ? "" : key.error.message).toContain("on paper");
  });

  test("a paper team typed by name gets the lobby's Same team hint like a phone team", () => {
    const r = setup();
    const ph = joinTeam(r, "Brains");
    host(r, "quiz.start");
    host(r, "quiz.end", { early: true });
    const vid = r.engine.m!.teams.get(ph.teamId)!.venueTeamId!;
    host(r, "night.close");
    host(r, "night.open", { quizId: "friday" });
    const paper = addPaper(r, { name: "brains" });
    expect(hostView(r.engine).teams[0]!.likely).toMatchObject({ venueTeamId: vid });
    host(r, "team.link", { teamId: paper, venueTeamId: vid });
    expect(r.engine.m!.teams.get(paper)!.venueTeamId).toBe(vid);
  });

  test("an all-paper night runs: start, lock, mark, reveal, end", () => {
    const r = setup();
    const a = addPaper(r, { name: "Inkwells" });
    const b = addPaper(r, { name: "Quills" });
    playRound1(r);
    expect(displayView(r.engine).lockedMoment!.all).toBe(false);
    for (let i = 0; i < 3; i++) {
      host(r, "mark.team", { questionId: qid(r, 0, i), teamId: a, mark: "correct" });
      host(r, "mark.team", { questionId: qid(r, 0, i), teamId: b, mark: i ? "correct" : "wrong" });
    }
    host(r, "round.finish");
    host(r, "leaderboard.show");
    expect(displayView(r.engine).standings!.rows.map((x) => [x.name, x.total])).toEqual([["Inkwells", 3], ["Quills", 2]]);
  });
});
