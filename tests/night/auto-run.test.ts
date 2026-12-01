// Auto-run (Cas, 2026-12-01): quiz settings autoStartTimer and autoNextSeconds take the host's
// routine clicks off a night. Off by default; the host can pause, lock, hold the next question or
// switch auto-run off tonight; a clip question never starts its own timer; marking stays manual.
import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import type { QuizSettings } from "../../src/shared/formats.ts";
import { validateSettings } from "../../src/shared/formats.ts";
import { hostView } from "../../src/server/night/views.ts";
import { choice, code, host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const MP3 = new Uint8Array([...new TextEncoder().encode("ID3"), 4, 0, 0, 0, 0, 0, 0, ...Array.from({ length: 200 }, (_, i) => i)]);

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(settings: Partial<QuizSettings>, opts: { clipAt?: number } = {}) {
  const r = rig();
  rigs.push(r);
  const qs = [q(choice(0)), q(choice(1)), q(text("Paris"))];
  if (opts.clipAt !== undefined) qs[opts.clipAt] = q(text("Queen"), { media: { kind: "audio", file: "queen.mp3" } });
  writeQuiz(r.dataDir, makeQuiz("auto", [qs, [q(choice(0))]], { timerSeconds: 30, ...settings }), { "queen.mp3": MP3 });
  host(r, "night.open", { quizId: "auto" });
  const team = joinTeam(r, "Quizteama Aguilera");
  host(r, "team.addPaper", { name: "Paper Tigers" });
  host(r, "quiz.start");
  host(r, "round.start");
  return { r, qs, team };
}

const status = (r: Rig, id: string) => r.engine.state.questions[id]?.status;

describe("quiz settings", () => {
  test("both are off by default and checked like the other settings", () => {
    const problems: string[] = [];
    const s = validateSettings({}, (p) => problems.push(p));
    expect(s.autoStartTimer).toBe(false);
    expect(s.autoNextSeconds).toBe(0);
    expect(validateSettings({ autoStartTimer: true, autoNextSeconds: 8 }, () => {})).toMatchObject({ autoStartTimer: true, autoNextSeconds: 8 });
    validateSettings({ autoStartTimer: "yes", autoNextSeconds: 2 }, (p) => problems.push(p));
    validateSettings({ autoNextSeconds: 61 }, (p) => problems.push(p));
    validateSettings({ autoNextSeconds: 4.5 }, (p) => problems.push(p));
    expect(problems).toEqual(["settings.autoStartTimer", "settings.autoNextSeconds", "settings.autoNextSeconds", "settings.autoNextSeconds"]);
  });

  test("off: every step is the host's click, as before, and the host view has no auto block", () => {
    const { r, qs } = setup({});
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    host(r, "lock");
    r.advance(120_000);
    expect(r.engine.state.shown).toBe(1);
    expect(status(r, qs[0]!.id)).toBe("locked");
    expect(hostView(r.engine).auto).toBeUndefined();
  });
});

describe("start timer when the question shows", () => {
  test("the timer runs as soon as the question is up, and the host can still pause, add time or lock", () => {
    const { r, qs } = setup({ autoStartTimer: true });
    host(r, "question.next");
    expect(r.engine.state.timer).toMatchObject({ state: "running", durationMs: 30_000 });
    expect(hostView(r.engine).auto).toEqual({ timer: true, nextSeconds: 0, sdTimer: false, allIn: false, start: false, on: true, nextAt: null, startAt: null, startSkipped: false });
    host(r, "timer.pause");
    r.advance(60_000);
    expect(status(r, qs[0]!.id)).toBe("open");
    host(r, "timer.resume");
    r.advance(30_000);
    expect(status(r, qs[0]!.id)).toBe("locked");
    // No auto-next: the next question waits for the host, and starts its own timer when shown.
    r.advance(60_000);
    expect(r.engine.state.shown).toBe(1);
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("running");
  });

  test("a clip question waits for the host to play the clip and press Start timer", () => {
    const { r } = setup({ autoStartTimer: true }, { clipAt: 0 });
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(hostView(r.engine).can["timer.start"]).toBe(true);
  });

  test("per-round mode: the round timer starts when the last question shows", () => {
    const { r, qs } = setup({ autoStartTimer: true, lockMode: "round", autoNextSeconds: 5 });
    host(r, "question.next");
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    host(r, "question.next");
    expect(r.engine.state.timer).toMatchObject({ state: "running", durationMs: 30_000 });
    // autoNextSeconds does nothing in per-round mode (nothing locks between questions).
    expect(hostView(r.engine).auto).toMatchObject({ timer: true, nextSeconds: 0 });
    r.advance(30_000);
    for (const x of qs) expect(status(r, x.id)).toBe("locked");
    r.advance(60_000);
    expect(r.engine.state.phase).toBe("asking");
    expect(r.engine.state.nextAt).toBeUndefined();
  });
});

describe("show the next question after a lock", () => {
  test("each question follows the last after the pause, and the round stops at its last question", () => {
    const { r, qs } = setup({ autoStartTimer: true, autoNextSeconds: 5 });
    host(r, "question.next");
    r.advance(30_000);                                 // Q1 locks on its timer
    expect(status(r, qs[0]!.id)).toBe("locked");
    expect(hostView(r.engine).auto!.nextAt).toBe(r.clock.now() + 5_000);
    r.advance(4_999);
    expect(r.engine.state.shown).toBe(1);
    r.advance(1);                                      // Q2 shows by itself, its timer running
    expect(r.engine.state.shown).toBe(2);
    expect(status(r, qs[1]!.id)).toBe("open");
    expect(r.engine.state.timer.state).toBe("running");
    host(r, "lock");                                   // a lock by hand counts too
    r.advance(5_000);
    expect(r.engine.state.shown).toBe(3);
    r.advance(30_000);                                 // Q3, the last: locks, and nothing more
    r.advance(60_000);
    expect(status(r, qs[2]!.id)).toBe("locked");
    expect(r.engine.state.phase).toBe("asking");
    expect(r.engine.state.nextAt).toBeUndefined();
    expect(hostView(r.engine).can["round.finish"]).toBe(true);
  });

  test("hold: the next question waits for the host's own Show question", () => {
    const { r, qs } = setup({ autoNextSeconds: 5 });
    expect(code(r.engine.command(r.host, "question.hold", {}))).toBe("wrong_phase");
    host(r, "question.next");
    host(r, "lock");
    expect(hostView(r.engine).can["question.hold"]).toBe(true);
    host(r, "question.hold");
    expect(hostView(r.engine).auto!.nextAt).toBeNull();
    r.advance(60_000);
    expect(r.engine.state.shown).toBe(1);
    host(r, "question.next");                          // the host steps back in
    expect(status(r, qs[1]!.id)).toBe("open");
    host(r, "lock");
    r.advance(5_000);                                  // and auto-next carries on after the next lock
    expect(r.engine.state.shown).toBe(3);
  });

  test("the host's own Show question during the pause cancels the pending one", () => {
    const { r } = setup({ autoNextSeconds: 10 });
    host(r, "question.next");
    host(r, "lock");
    r.advance(2_000);
    host(r, "question.next");
    expect(r.engine.state.shown).toBe(2);
    r.advance(10_000);
    expect(r.engine.state.shown).toBe(2);              // Q2 is still open: nothing skipped it
  });

  test("auto-run off tonight: every click is the host's again; back on for the next lock", () => {
    const { r } = setup({ autoStartTimer: true, autoNextSeconds: 5 });
    host(r, "question.next");
    host(r, "lock");
    host(r, "night.update", { autoRun: false });
    expect(hostView(r.engine).auto).toEqual({ timer: true, nextSeconds: 5, sdTimer: false, allIn: false, start: false, on: false, nextAt: null, startAt: null, startSkipped: false });
    r.advance(60_000);
    expect(r.engine.state.shown).toBe(1);
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(code(r.engine.command(r.host, "night.update", { autoRun: "yes" }))).toBe("bad_args");
    host(r, "night.update", { autoRun: true });
    host(r, "lock");
    r.advance(5_000);
    expect(r.engine.state.shown).toBe(3);
    expect(r.engine.state.timer.state).toBe("running");
  });

  test("paper teams and a clip question: the night runs on, marking stays manual", () => {
    const { r, qs, team } = setup({ autoStartTimer: true, autoNextSeconds: 3 }, { clipAt: 1 });
    host(r, "question.next");
    r.engine.command(team, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 0 } });
    r.advance(30_000);
    r.advance(3_000);
    expect(r.engine.state.shown).toBe(2);              // the clip question shows by itself…
    expect(r.engine.state.timer.state).toBe("idle");   // …but waits for the host's clip and Start timer
    host(r, "clip.play", { questionId: qs[1]!.id });
    host(r, "timer.start");
    r.advance(30_000);
    r.advance(3_000);
    r.advance(30_000);
    expect(r.engine.state.shown).toBe(3);
    const paper = r.engine.teams().find((t) => t.paper)!;
    host(r, "answer.paper", { questionId: qs[0]!.id, teamId: paper.id, value: { type: "choice", index: 0 } });
    host(r, "round.finish");
    expect(r.engine.state.phase).toBe("marking");
  });

  test("a restart keeps the pending next question", () => {
    const { r } = setup({ autoNextSeconds: 5 });
    host(r, "question.next");
    host(r, "lock");
    const r2 = r.restart();
    rigs.push(r2);
    expect(r2.engine.state.nextAt).toBe(r2.clock.now() + 5_000);
    r2.advance(5_000);
    expect(r2.engine.state.shown).toBe(2);
  });
});

describe("sudden death timer and lock when everyone has answered (Cas, 2026-12-01)", () => {
  /** Two phone teams tie on a one-question round; returns the rig at the last leaderboard. */
  function tied(settings: Partial<QuizSettings>, sdClip = false) {
    const r = rig();
    rigs.push(r);
    const q1 = q(choice(0));
    const sd = [sdClip ? q(text("Queen"), { media: { kind: "audio", file: "queen.mp3" } }) : q(text("Bern")), q(text("Oslo"))];
    writeQuiz(r.dataDir, makeQuiz("tie", [[q1]], { timerSeconds: 30, ...settings }, sd), { "queen.mp3": MP3 });
    host(r, "night.open", { quizId: "tie" });
    const a = joinTeam(r, "Alpha");
    const b = joinTeam(r, "Bravo");
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    r.engine.command(a, "answer.submit", { questionId: q1.id, value: { type: "choice", index: 0 } });
    r.engine.command(b, "answer.submit", { questionId: q1.id, value: { type: "choice", index: 0 } });
    host(r, "lock");
    host(r, "round.finish");
    host(r, "leaderboard.show");
    host(r, "sd.start");
    return { r, a, b, sd };
  }

  test("suddenDeathAutoTimer: the timer starts as the sudden-death question is asked; off: it waits", () => {
    const on = tied({ suddenDeathAutoTimer: true });
    host(on.r, "sd.ask");
    expect(on.r.engine.state.timer).toMatchObject({ state: "running", durationMs: 30_000 });
    on.r.advance(30_000);
    expect(on.r.engine.state.sd!.current!.status).toBe("locked");
    const off = tied({});
    host(off.r, "sd.ask");
    expect(off.r.engine.state.timer.state).toBe("idle");
  });

  test("suddenDeathAutoTimer: a clip question waits for the host; switched off tonight: it waits too", () => {
    const clip = tied({ suddenDeathAutoTimer: true }, true);
    host(clip.r, "sd.ask");
    expect(clip.r.engine.state.timer.state).toBe("idle");
    const night = tied({ suddenDeathAutoTimer: true });
    host(night.r, "night.update", { autoRun: false });
    host(night.r, "sd.ask");
    expect(night.r.engine.state.timer.state).toBe("idle");
  });

  test("lockWhenAllAnswered in sudden death: it locks when the last tied team answers", () => {
    const { r, a, b, sd } = tied({ lockWhenAllAnswered: true });
    host(r, "sd.ask");
    r.engine.command(a, "answer.submit", { questionId: sd[0]!.id, value: { type: "text", text: "Bern" } });
    expect(r.engine.state.sd!.current!.status).toBe("open");
    r.engine.command(b, "answer.submit", { questionId: sd[0]!.id, value: { type: "text", text: "Zurich" } });
    expect(r.engine.state.sd!.current!.status).toBe("locked");
  });

  test("lockWhenAllAnswered per question: the last phone answer locks it and the timer stops; auto-next follows", () => {
    const r = rig();
    rigs.push(r);
    const qs = [q(choice(0)), q(choice(1))];
    writeQuiz(r.dataDir, makeQuiz("allin", [qs], { autoStartTimer: true, autoNextSeconds: 3, lockWhenAllAnswered: true }));
    host(r, "night.open", { quizId: "allin" });
    const a = joinTeam(r, "Alpha");
    const b = joinTeam(r, "Bravo");
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    r.engine.command(a, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 0 } });
    expect(status(r, qs[0]!.id)).toBe("open");
    r.engine.command(b, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 2 } });
    expect(status(r, qs[0]!.id)).toBe("locked");
    expect(r.engine.state.timer.state).toBe("done");
    expect(code(r.engine.command(a, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 1 } }))).toBe("too_late");
    r.advance(3_000);
    expect(status(r, qs[1]!.id)).toBe("open");
  });

  test("lockWhenAllAnswered per round: only once the last question is shown and every phone has answered all", () => {
    const r = rig();
    rigs.push(r);
    const qs = [q(choice(0)), q(choice(1))];
    writeQuiz(r.dataDir, makeQuiz("allin-round", [qs], { lockMode: "round", lockWhenAllAnswered: true }));
    host(r, "night.open", { quizId: "allin-round" });
    const a = joinTeam(r, "Alpha");
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    r.engine.command(a, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 0 } });
    expect(status(r, qs[0]!.id)).toBe("open");        // question 2 not shown yet
    host(r, "question.next");
    expect(status(r, qs[0]!.id)).toBe("open");
    r.engine.command(a, "answer.submit", { questionId: qs[1]!.id, value: { type: "choice", index: 1 } });
    expect(status(r, qs[0]!.id)).toBe("locked");
    expect(status(r, qs[1]!.id)).toBe("locked");
  });

  test("lockWhenAllAnswered never locks early while a paper team plays", () => {
    const { r, qs, team } = setup({ lockWhenAllAnswered: true });   // setup() adds a paper team
    host(r, "question.next");
    r.engine.command(team, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 0 } });
    expect(status(r, qs[0]!.id)).toBe("open");
  });
});

describe("Quiz Start at the planned start (Cas, 2026-12-01)", () => {
  const HOUR = 3_600_000;
  function night(settings: Partial<QuizSettings>, opts: { approval?: boolean; planned?: number | null } = {}) {
    const r = rig();
    rigs.push(r);
    writeQuiz(r.dataDir, makeQuiz("planned", [[q(choice(0))]], settings));
    if (opts.approval) writeFileSync(pathJoin(r.dataDir, "venue.json"), JSON.stringify({ format: "lockin.venue/1", joinApproval: true }));
    const planned = opts.planned === undefined ? r.clock.now() + HOUR : opts.planned;
    host(r, "night.open", { quizId: "planned", plannedStart: planned });
    return { r, planned };
  }

  test("on: the quiz starts by itself at the planned start; joining closes as with the host's Start", () => {
    const { r, planned } = night({ autoStartAtPlanned: true });
    joinTeam(r, "Alpha");
    expect(hostView(r.engine).auto).toMatchObject({ start: true, startAt: planned, startSkipped: false });
    r.advance(HOUR - 1);
    expect(r.engine.state.phase).toBe("lobby");
    r.advance(1);
    expect(r.engine.state.phase).toBe("round_intro");
    expect(r.engine.m!.night.startedAt).toBe(planned);
    expect(code(r.engine.command({ role: "team", teamId: null, connId: 1 }, "team.join", { roomCode: r.engine.m!.night.roomCode, name: "Late" }))).toBe("joining_closed");
    expect(r.engine.state.phase).toBe("round_intro");   // round 1 still waits for the host
  });

  test("off (the default): the planned start only drives the countdown", () => {
    const { r } = night({});
    joinTeam(r, "Alpha");
    r.advance(2 * HOUR);
    expect(r.engine.state.phase).toBe("lobby");
    expect(hostView(r.engine).auto).toBeUndefined();
  });

  test("no team in at the planned start: it doesn't start, and the host is told; a later team doesn't start it either", () => {
    const { r } = night({ autoStartAtPlanned: true });
    r.advance(HOUR);
    expect(r.engine.state.phase).toBe("lobby");
    expect(hostView(r.engine).auto).toMatchObject({ startAt: null, startSkipped: true });
    joinTeam(r, "Alpha");
    r.advance(HOUR);
    expect(r.engine.state.phase).toBe("lobby");
    host(r, "quiz.start");                              // the host starts by hand as usual
    expect(r.engine.state.phase).toBe("round_intro");
  });

  test("teams waiting to be let in hold it until the host lets them in or turns them away", () => {
    const { r } = night({ autoStartAtPlanned: true }, { approval: true });
    const a = r.engine.command({ role: "team", teamId: null, connId: 7001 }, "team.join", { roomCode: r.engine.m!.night.roomCode, name: "Alpha" });
    const b = r.engine.command({ role: "team", teamId: null, connId: 7002 }, "team.join", { roomCode: r.engine.m!.night.roomCode, name: "Bravo" });
    const ida = (a as { result: { teamId: string } }).result.teamId;
    const idb = (b as { result: { teamId: string } }).result.teamId;
    host(r, "team.accept", { teamId: ida });
    r.advance(HOUR + 60_000);
    expect(r.engine.state.phase).toBe("lobby");          // Bravo still waits: Quiz Start would turn it away
    host(r, "team.accept", { teamId: idb });
    r.advance(0);
    expect(r.engine.state.phase).toBe("round_intro");
    expect(r.engine.teams().map((t) => t.name)).toEqual(["Alpha", "Bravo"]);
  });

  test("a planned start already past, or none, never starts it; a new planned start re-arms it", () => {
    const { r } = night({ autoStartAtPlanned: true }, { planned: null });
    joinTeam(r, "Alpha");
    expect(hostView(r.engine).auto!.startAt).toBeNull();
    host(r, "night.update", { plannedStart: r.clock.now() - 60_000 });
    r.advance(1_000);
    expect(r.engine.state.phase).toBe("lobby");
    host(r, "night.update", { plannedStart: r.clock.now() + 10_000 });
    expect(hostView(r.engine).auto!.startAt).toBe(r.clock.now() + 10_000);
    r.advance(10_000);
    expect(r.engine.state.phase).toBe("round_intro");
  });

  test("Auto-run tonight off disarms it; back on before the time re-arms it", () => {
    const { r } = night({ autoStartAtPlanned: true });
    joinTeam(r, "Alpha");
    host(r, "night.update", { autoRun: false });
    expect(hostView(r.engine).auto!.startAt).toBeNull();
    r.advance(HOUR);
    expect(r.engine.state.phase).toBe("lobby");
    host(r, "night.update", { plannedStart: r.clock.now() + 5_000 });
    expect(hostView(r.engine).auto!.startAt).toBeNull();   // still off tonight
    host(r, "night.update", { autoRun: true });
    r.advance(5_000);
    expect(r.engine.state.phase).toBe("round_intro");
  });

  test("the host can start earlier by hand, and a restart keeps the armed start", () => {
    const early = night({ autoStartAtPlanned: true });
    joinTeam(early.r, "Alpha");
    host(early.r, "quiz.start");
    expect(early.r.engine.state.autoStartAt).toBeUndefined();
    const { r, planned } = night({ autoStartAtPlanned: true });
    joinTeam(r, "Alpha");
    const r2 = r.restart();
    rigs.push(r2);
    expect(r2.engine.state.autoStartAt).toBe(planned);
    r2.advance(HOUR);
    expect(r2.engine.state.phase).toBe("round_intro");
  });
});
