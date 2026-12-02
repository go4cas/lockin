// No timer (Cas, 2026-12-02): quiz setting noTimer runs a quiz with no countdown at all. Answers
// stay open until the host locks (or, with lockWhenAllAnswered, until every phone has answered).
// Off by default, so a quiz without the setting runs exactly as before.
import { afterEach, describe, expect, test } from "bun:test";
import type { QuizSettings } from "../../src/shared/formats.ts";
import { validateSettings } from "../../src/shared/formats.ts";
import { displayView, hostView, teamView } from "../../src/server/night/views.ts";
import { choice, code, host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(settings: Partial<QuizSettings>, sd = false) {
  const r = rig();
  rigs.push(r);
  const qs = [q(choice(0)), q(text("Paris"), { timerSeconds: 20 })];
  const sdq = [q(text("Bern"))];
  writeQuiz(r.dataDir, makeQuiz("untimed", [qs], { timerSeconds: 30, ...settings }, sd ? sdq : []));
  host(r, "night.open", { quizId: "untimed" });
  const a = joinTeam(r, "Alpha");
  const b = joinTeam(r, "Bravo");
  host(r, "quiz.start");
  host(r, "round.start");
  return { r, qs, a, b, sdq };
}

const status = (r: Rig, id: string) => r.engine.state.questions[id]?.status;

describe("quiz setting", () => {
  test("off by default, checked like the other on/off settings", () => {
    const problems: string[] = [];
    expect(validateSettings({}, () => {}).noTimer).toBe(false);
    expect(validateSettings({ noTimer: true }, () => {}).noTimer).toBe(true);
    validateSettings({ noTimer: "yes" }, (p) => problems.push(p));
    expect(problems).toEqual(["settings.noTimer"]);
  });

  test("off: the timer shows its full time and can be started, as before", () => {
    const { r } = setup({});
    host(r, "question.next");
    const cur = hostView(r.engine).current!;
    expect(cur.timer).toMatchObject({ state: "idle", durationMs: 30_000 });
    expect(hostView(r.engine).night!.noTimer).toBe(false);
    expect(code(r.engine.command(r.host, "timer.start", {}))).toBe("ok");
  });
});

describe("a quiz with no timer", () => {
  test("every screen gets a timer that is off; the host can't start one and the question stays open", () => {
    const { r, qs, a } = setup({ noTimer: true });
    host(r, "question.next");
    const hv = hostView(r.engine);
    expect(hv.night!.noTimer).toBe(true);
    expect(hv.current!.timer).toEqual({ state: "off", durationMs: 0, locksAt: null, remainingMs: null });
    expect(hv.can["timer.start"]).toBe(false);
    expect(displayView(r.engine).question!.timer.state).toBe("off");
    expect(teamView(r.engine, a.teamId).questions[0]!.timer.state).toBe("off");
    for (const c of ["timer.start", "timer.pause", "timer.resume"] as const) expect(code(r.engine.command(r.host, c, {}))).toBe("wrong_phase");
    expect(code(r.engine.command(r.host, "timer.add", { seconds: 15 }))).toBe("wrong_phase");
    r.advance(10 * 60_000);
    expect(status(r, qs[0]!.id)).toBe("open");
    host(r, "lock");
    expect(status(r, qs[0]!.id)).toBe("locked");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(hostView(r.engine).current!.timer.state).toBe("off");
  });

  test("a question's own timer is ignored too", () => {
    const { r, qs } = setup({ noTimer: true });
    host(r, "question.next");
    host(r, "lock");
    host(r, "question.next");
    expect(hostView(r.engine).current!.id).toBe(qs[1]!.id);
    expect(hostView(r.engine).current!.timer.state).toBe("off");
    expect(code(r.engine.command(r.host, "timer.start", {}))).toBe("wrong_phase");
  });

  test("auto-run: the timer never starts by itself, but lock-when-all-answered and auto-next still work", () => {
    const { r, qs, a, b } = setup({ noTimer: true, autoStartTimer: true, autoNextSeconds: 3, lockWhenAllAnswered: true });
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(hostView(r.engine).auto).toMatchObject({ timer: false, nextSeconds: 3, allIn: true });
    r.engine.command(a, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 0 } });
    expect(status(r, qs[0]!.id)).toBe("open");
    r.engine.command(b, "answer.submit", { questionId: qs[0]!.id, value: { type: "choice", index: 1 } });
    expect(status(r, qs[0]!.id)).toBe("locked");
    r.advance(3_000);
    expect(r.engine.state.shown).toBe(2);
    expect(r.engine.state.timer.state).toBe("idle");
  });

  test("per-round lock mode: the round stays open until the host locks it", () => {
    const { r, qs } = setup({ noTimer: true, lockMode: "round", autoStartTimer: true });
    host(r, "question.next");
    host(r, "question.next");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(hostView(r.engine).current!.timer.state).toBe("off");
    r.advance(10 * 60_000);
    expect(qs.map((x) => status(r, x.id))).toEqual(["open", "open"]);
    host(r, "lock");
    expect(qs.map((x) => status(r, x.id))).toEqual(["locked", "locked"]);
  });

  test("sudden death has no timer either, even with the sudden-death timer setting on", () => {
    const { r, qs, a, b, sdq } = setup({ noTimer: true, suddenDeathAutoTimer: true }, true);
    for (const x of qs) {
      host(r, "question.next");
      r.engine.command(a, "answer.submit", { questionId: x.id, value: x === qs[0] ? { type: "choice", index: 0 } : { type: "text", text: "Paris" } });
      r.engine.command(b, "answer.submit", { questionId: x.id, value: x === qs[0] ? { type: "choice", index: 0 } : { type: "text", text: "Paris" } });
      host(r, "lock");
    }
    host(r, "round.finish");
    host(r, "leaderboard.show");
    host(r, "sd.start");
    host(r, "sd.ask");
    expect(r.engine.state.timer.state).toBe("idle");
    expect(displayView(r.engine).suddenDeath!.question!.timer.state).toBe("off");
    expect(code(r.engine.command(r.host, "timer.start", {}))).toBe("wrong_phase");
    r.advance(10 * 60_000);
    expect(r.engine.state.sd!.current!.status).toBe("open");
    host(r, "lock");
    expect(r.engine.state.sd!.current!.status).toBe("locked");
    expect(sdq.length).toBe(1);
  });
});
