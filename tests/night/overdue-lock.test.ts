// Code review R01 (2026-12-02): a timer that has run out locks before any host command can move
// it, even when its scheduled lock job has not run yet. Fake time; the scheduler is not run.
import { afterEach, describe, expect, test } from "bun:test";
import { code, host, joinTeam, makeQuiz, number, q, rig, text, choice, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(settings: Parameters<typeof makeQuiz>[2] = {}) {
  const r = rig();
  rigs.push(r);
  const rounds = [[q(text("Fleetwood Mac")), q(choice(0)), q(number(4))]];
  writeQuiz(r.dataDir, makeQuiz("friday", rounds, { timerSeconds: 10, ...settings }));
  host(r, "night.open", { quizId: "friday" });
  const team = joinTeam(r, "A");
  host(r, "quiz.start");
  host(r, "round.start");
  return { r, team, qs: rounds[0]! };
}

const answer = (r: Rig, team: ReturnType<typeof joinTeam>, questionId: string) =>
  r.engine.command(team, "answer.submit", { questionId, value: { type: "text", text: "Fleetwood Mac" } });

describe("R01: an expired timer cannot be reopened by Pause or Add time", () => {
  for (const cmd of ["timer.pause", "timer.add"] as const) {
    test(`${cmd} after locksAt, before the lock job runs: the question is locked at locksAt`, () => {
      const { r, team, qs } = setup();
      host(r, "question.next");
      host(r, "timer.start");
      const locksAt = r.engine.state.timer.locksAt!;
      r.clock.t = locksAt + 1;   // the scheduler is deliberately not run
      expect(code(answer(r, team, qs[0]!.id))).toBe("too_late");
      const res = r.engine.command(r.host, cmd, cmd === "timer.add" ? { seconds: 15 } : {});
      expect(code(res)).toBe("wrong_phase");   // the timer is done, so there is nothing to pause or extend
      expect(r.engine.state.questions[qs[0]!.id]).toMatchObject({ status: "locked", lockedAt: locksAt });
      expect(r.engine.state.timer).toMatchObject({ state: "done", locksAt });
      expect(code(answer(r, team, qs[0]!.id))).toBe("too_late");
      expect(r.engine.answer(team.teamId, qs[0]!.id)).toMatchObject({ value: null, mark: "wrong" });
      r.scheduler.runDue();   // the old job finds nothing to do
      expect(r.engine.state.questions[qs[0]!.id]!.lockedAt).toBe(locksAt);
    });
  }

  test("exactly at locksAt counts as run out; just before it, Pause still works", () => {
    const { r, team, qs } = setup();
    host(r, "question.next");
    host(r, "timer.start");
    const locksAt = r.engine.state.timer.locksAt!;
    r.clock.t = locksAt - 1;
    host(r, "timer.pause");
    expect(r.engine.state.timer).toMatchObject({ state: "paused", remainingMs: 1 });
    r.clock.t = locksAt + 60_000;   // paused: nothing runs out
    expect(code(answer(r, team, qs[0]!.id))).toBe("ok");
    host(r, "timer.resume");
    const at = r.engine.state.timer.locksAt!;
    r.clock.t = at;
    expect(code(r.engine.command(r.host, "timer.add", { seconds: 15 }))).toBe("wrong_phase");
    expect(r.engine.state.questions[qs[0]!.id]).toMatchObject({ status: "locked", lockedAt: at });
    expect(r.engine.answer(team.teamId, qs[0]!.id)!.mark).toBe("correct");
  });

  test("per-round mode: the round timer locks every open question first", () => {
    const { r, team, qs } = setup({ lockMode: "round" });
    for (let i = 0; i < qs.length; i++) host(r, "question.next");
    host(r, "timer.start");
    const locksAt = r.engine.state.timer.locksAt!;
    r.clock.t = locksAt + 500;
    expect(code(r.engine.command(r.host, "timer.pause", {}))).toBe("wrong_phase");
    for (const x of qs) expect(r.engine.state.questions[x.id]).toMatchObject({ status: "locked", lockedAt: locksAt });
    expect(code(answer(r, team, qs[0]!.id))).toBe("too_late");
  });

  test("if the lock cannot be saved, the command fails, answers stay refused, and the lock is saved later", () => {
    const { r, team, qs } = setup();
    host(r, "question.next");
    host(r, "timer.start");
    const locksAt = r.engine.state.timer.locksAt!;
    const db = r.engine["d"].db;
    db.exec("CREATE TRIGGER no_lock BEFORE UPDATE ON nights BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    r.clock.t = locksAt + 1;
    expect(() => r.engine.command(r.host, "timer.pause", {})).toThrow("disk full");
    expect(r.engine.state.timer).toMatchObject({ state: "running", locksAt });   // memory went back
    expect(code(answer(r, team, qs[0]!.id))).toBe("too_late");
    db.exec("DROP TRIGGER no_lock");
    expect(code(r.engine.command(r.host, "timer.add", { seconds: 15 }))).toBe("wrong_phase");
    expect(r.engine.state.questions[qs[0]!.id]).toMatchObject({ status: "locked", lockedAt: locksAt });
  });

  test("after a restart, an overdue timer is still locked at locksAt", () => {
    const { r, qs } = setup();
    host(r, "question.next");
    host(r, "timer.start");
    const locksAt = r.engine.state.timer.locksAt!;
    r.clock.t = locksAt + 5_000;
    const r2 = r.restart();
    rigs.splice(rigs.indexOf(r), 1, r2);
    expect(code(r2.engine.command(r2.host, "timer.pause", {}))).toBe("wrong_phase");
    expect(r2.engine.state.questions[qs[0]!.id]).toMatchObject({ status: "locked", lockedAt: locksAt });
  });
});
