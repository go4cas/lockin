// H-28 bonus points (Cas, 2026-11-29): a question can be worth more than 1 point. The joker
// keeps doubling everything a team scores in its joker round, bonus points included, so a right
// 3-point question in the joker round scores 6. Closest, paper teams, round wins and the history
// all use the same points. Uses the real rules (not the fakes) so the engine and rules agree.
import { afterEach, describe, expect, test } from "bun:test";
import { rules } from "../../src/server/rules/index.ts";
import { displayView, hostView, teamView } from "../../src/server/night/views.ts";
import { choice, host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup() {
  const r = rig({ rules });
  rigs.push(r);
  writeQuiz(r.dataDir, makeQuiz("bonus", [
    [q(text("Fleetwood Mac"), { points: 3 }), q(choice(0)), q({ type: "closest", value: 100 }, { points: 2 })],
    [q(text("Oslo"))],
  ], { joker: true }));
  host(r, "night.open", { quizId: "bonus" });
  return r;
}
const qid = (r: Rig, round: number, i: number) => r.engine.quiz.rounds[round]!.questions[i]!.id;

describe("bonus points (H-28)", () => {
  test("bonus points score per right answer, the joker doubles them, paper teams and closest included", () => {
    const r = setup();
    const a = joinTeam(r, "Aces");
    const b = joinTeam(r, "Bees");
    const paper = (host(r, "team.addPaper", { name: "Inkwells" }) as { teamId: string }).teamId;
    expect(r.engine.command(a, "joker.play", { round: 0 }).ok).toBe(true);
    host(r, "quiz.start");
    host(r, "round.start");

    host(r, "question.next");
    // Every screen gets the question's points; the phone with the joker on works out its own line.
    expect(displayView(r.engine).question!.points).toBe(3);
    expect(hostView(r.engine).current!.points).toBe(3);
    expect(teamView(r.engine, a.teamId).questions[0]!.points).toBe(3);
    r.engine.command(a, "answer.submit", { questionId: qid(r, 0, 0), value: { type: "text", text: "Fleetwood Mac" } });
    r.engine.command(b, "answer.submit", { questionId: qid(r, 0, 0), value: { type: "text", text: "Abba" } });
    host(r, "lock");

    host(r, "question.next");
    expect(displayView(r.engine).question!.points).toBe(1);
    r.engine.command(a, "answer.submit", { questionId: qid(r, 0, 1), value: { type: "choice", index: 1 } });
    r.engine.command(b, "answer.submit", { questionId: qid(r, 0, 1), value: { type: "choice", index: 0 } });
    host(r, "lock");

    host(r, "question.next");
    r.engine.command(a, "answer.submit", { questionId: qid(r, 0, 2), value: { type: "number", value: 90 } });
    r.engine.command(b, "answer.submit", { questionId: qid(r, 0, 2), value: { type: "number", value: 120 } });
    host(r, "lock");
    host(r, "round.finish");

    // The host marks "Abba" wrong; the paper team wrote the right band and was nearest on closest.
    const g = hostView(r.engine).marking!.questions[0]!.groups.find((x) => x.mark === "pending");
    if (g) host(r, "mark.group", { questionId: qid(r, 0, 0), key: g.key, mark: "wrong" });
    host(r, "answer.paper", { questionId: qid(r, 0, 0), teamId: paper, value: { type: "text", text: "fleetwood mac" } });
    host(r, "answer.paper", { questionId: qid(r, 0, 1), teamId: paper, value: { type: "choice", index: 3 } });
    host(r, "answer.paper", { questionId: qid(r, 0, 2), teamId: paper, value: { type: "number", value: 99 } });
    host(r, "reveal.start");
    expect(displayView(r.engine).reveal!.question.points).toBe(3);

    const rows = hostView(r.engine).standings!.rows;
    const of = (id: string) => rows.find((x) => x.teamId === id)!;
    // Aces: 3 (bonus, right) x 2 for the joker = 6. Bees: 1 (choice). Inkwells: 3 + 2 (closest bonus) = 5.
    expect(of(a.teamId).total).toBe(6);
    expect(of(b.teamId).total).toBe(1);
    expect(of(paper).total).toBe(5);
    expect(of(a.teamId).roundWins).toBe(1);
    expect(rows.map((x) => x.teamId)).toEqual([a.teamId, paper, b.teamId]);
  });

  test("the night keeps each question's points from its quiz snapshot (no points = 1)", () => {
    const r = setup();
    joinTeam(r, "Aces");
    host(r, "quiz.start");
    host(r, "round.start");
    const rounds = r.engine.quiz.rounds.map((x) => x.questions.map((y) => y.points ?? 1));
    expect(rounds).toEqual([[3, 1, 2], [1]]);
  });
});
