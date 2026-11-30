// Demo quizzes (Cas, 2026-11-30): both shipped demos play through the real engine and rules from
// the lobby to Quiz End, as the device review will play them (docs/REVIEW-SCRIPT.md). The Full
// tour also goes through halftime, jokers, bonus points, a clip, and a tie settled by sudden death.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { rules } from "../../src/server/rules/index.ts";
import { QuizStore } from "../../src/server/quizzes/store.ts";
import { readDemo, type DemoId } from "../../src/server/quizzes/demos.ts";
import { diskSource } from "../../src/server/static.ts";
import { displayView, hostView, teamView } from "../../src/server/night/views.ts";
import type { AnswerSpec, QuizFile } from "../../src/shared/formats.ts";
import { host, joinTeam, rig, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

/** A rig whose library holds one demo, added the way the library's "Add demo quizzes" adds it. */
async function setup(id: DemoId): Promise<{ r: Rig; quiz: QuizFile }> {
  const r = rig({ rules });
  rigs.push(r);
  const store = new QuizStore({ dir: join(r.dataDir, "quizzes"), now: () => r.clock.now(), inUse: () => false });
  const demo = await readDemo(diskSource(), id);
  const added = store.addDemo(demo.quiz, demo.media, "2026-12-01");
  expect(store.list().find((x) => x.id === added.id)!.ready).toBe(true);
  for (const f of demo.media.keys()) expect(existsSync(join(r.dataDir, "quizzes", added.id, "media", f))).toBe(true);
  host(r, "night.open", { quizId: added.id });
  return { r, quiz: r.engine.quiz };
}

/** The value a phone sends for a right answer, and for a wrong one. */
function right(a: AnswerSpec): object {
  switch (a.type) {
    case "text": return { type: "text", text: a.accepted[0]! };
    case "choice": return { type: "choice", index: a.correct };
    case "number": case "closest": return { type: "number", value: a.value };
    case "datetime": return { type: "datetime", value: a.value };
  }
}
function wrong(a: AnswerSpec): object {
  switch (a.type) {
    case "text": return { type: "text", text: "Not a chance" };
    case "choice": return { type: "choice", index: (a.correct + 1) % a.options.length };
    case "number": case "closest": return { type: "number", value: a.value + 1000 };
    case "datetime": return { type: "datetime", value: a.precision === "year" ? "1900" : a.precision === "date" ? "1900-01-01" : "03:33" };
  }
}

type Team = ReturnType<typeof joinTeam>;

/**
 * Plays every round: each team answers right or wrong as `plan` says, the host marks whatever is
 * still pending as wrong, reveals every answer and moves on (through halftime when it comes).
 */
function playRounds(r: Rig, quiz: QuizFile, plan: (team: number, round: number, q: number) => boolean, teams: Team[], atHalftime = () => {}) {
  const seenPhases = new Set<string>();
  quiz.rounds.forEach((round, ri) => {
    expect(r.engine.state.phase).toBe("round_intro");
    host(r, "round.start");
    round.questions.forEach((qq, qi) => {
      host(r, "question.next");
      expect(displayView(r.engine).question!.id).toBe(qq.id);
      if (qq.media && qq.media.kind !== "image") {
        // A clip plays on the display only; phones get no address.
        host(r, "clip.play", { questionId: qq.id });
        expect(JSON.stringify(teamView(r.engine, teams[0]!.teamId))).not.toContain(qq.media.file);
      }
      teams.forEach((t, ti) => {
        const res = r.engine.command(t, "answer.submit", { questionId: qq.id, value: plan(ti, ri, qi) ? right(qq.answer) : wrong(qq.answer) });
        expect(res.ok).toBe(true);
      });
      host(r, "lock");
    });
    host(r, "round.finish");
    expect(r.engine.state.phase).toBe("marking");
    const ids = new Set(round.questions.map((x) => x.id));
    // The host marks what the rules left open (typed answers that match nothing) as wrong.
    for (const mq of hostView(r.engine).marking!.questions.filter((x) => ids.has(x.question.id))) {
      for (const g of mq.groups) if (g.mark === "pending") host(r, "mark.group", { questionId: mq.question.id, key: g.key, mark: "wrong" });
    }
    expect(hostView(r.engine).marking!.pendingTotal).toBe(0);
    host(r, "reveal.start");
    let guard = 0;
    while (r.engine.state.phase === "reveal" && guard++ < 50) host(r, "reveal.next");
    if (r.engine.state.phase !== "leaderboard") host(r, "leaderboard.show");
    expect(r.engine.state.phase).toBe("leaderboard");
    if (ri < quiz.rounds.length - 1) {
      host(r, "round.next");
      seenPhases.add(r.engine.state.phase);
      if (r.engine.state.phase === "halftime") { atHalftime(); host(r, "round.next"); }
    }
  });
  return seenPhases;
}

const pointsOf = (quiz: QuizFile, round: number) => quiz.rounds[round]!.questions.reduce((n, x) => n + (x.points ?? 1), 0);

describe("Quick demo", () => {
  test("plays from the lobby to Quiz End with no halftime and no tie", async () => {
    const { r, quiz } = await setup("quick-demo");
    const teams = [joinTeam(r, "Quizteama Aguilera"), joinTeam(r, "Universally Challenged"), joinTeam(r, "Les Quizerables")];
    host(r, "quiz.start");
    // Team 1 gets everything right, team 2 only the first round, team 3 nothing.
    const phases = playRounds(r, quiz, (t, round) => t === 0 || (t === 1 && round === 0), teams);
    expect(phases.has("halftime")).toBe(false);
    const rows = hostView(r.engine).standings!.rows;
    expect(rows.map((x) => x.total)).toEqual([8, 4, 0]);
    expect(hostView(r.engine).suddenDeathNeeded).toBeNull();
    host(r, "quiz.end");
    expect(r.engine.state.phase).toBe("ended");
    expect(displayView(r.engine).final!.winners.map((w) => w.name)).toEqual(["Quizteama Aguilera"]);
  });
});

describe("Full tour", () => {
  test("every round, halftime after round 2, jokers, bonus points, clips, then a tie settled by sudden death", async () => {
    const { r, quiz } = await setup("full-tour");
    const a = joinTeam(r, "Agatha Quiztie");
    const b = joinTeam(r, "Quiz Khalifa");
    const c = joinTeam(r, "The Mighty Ducks");
    host(r, "quiz.start");
    // Teams 1 and 2 answer everything right (level on points and round wins); team 3 never does.
    // At halftime both leaders play their joker on the next round, the clips round.
    const phases = playRounds(r, quiz, (t) => t < 2, [a, b, c], () => {
      expect(r.engine.command(a, "joker.play", { round: 2 }).ok).toBe(true);
      expect(r.engine.command(b, "joker.play", { round: 2 }).ok).toBe(true);
    });
    expect(phases.has("halftime")).toBe(true);

    const perRound = quiz.rounds.map((_, i) => pointsOf(quiz, i));
    const expected = perRound.reduce((n, p, i) => n + (i === 2 ? p * 2 : p), 0);
    const rows = hostView(r.engine).standings!.rows;
    const of = (id: string) => rows.find((x) => x.teamId === id)!;
    expect(of(a.teamId).total).toBe(expected);
    expect(of(b.teamId).total).toBe(expected);
    expect(of(c.teamId).total).toBe(0);
    expect(perRound[1]).toBeGreaterThan(quiz.rounds[1]!.questions.length);   // bonus points counted

    // Level at the top: the tie-breaker decides it. The first is a closest-number picture question.
    expect(hostView(r.engine).suddenDeathNeeded).toEqual({ position: 1, teamIds: [a.teamId, b.teamId] });
    host(r, "sd.start");
    host(r, "sd.ask");
    const sd = quiz.suddenDeath[0]!;
    expect(sd.media?.kind).toBe("image");
    expect(r.engine.command(a, "answer.submit", { questionId: sd.id, value: { type: "number", value: 30 } }).ok).toBe(true);
    expect(r.engine.command(b, "answer.submit", { questionId: sd.id, value: { type: "number", value: 22 } }).ok).toBe(true);
    host(r, "lock");
    host(r, "sd.reveal");
    expect(displayView(r.engine).suddenDeath!.outcome).toEqual({ position: 1, teamIds: [b.teamId], result: "won" });

    host(r, "quiz.end");
    expect(r.engine.state.phase).toBe("ended");
    expect(displayView(r.engine).final!.winners.map((w) => w.name)).toEqual(["Quiz Khalifa"]);
  });
});
