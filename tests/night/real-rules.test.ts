// Code review R13: the engine rig marks with the production rules, so engine tests see what a
// real night does.
import { afterEach, expect, test } from "bun:test";
import { host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

test("a tab between words marks like a space (the old fake rules ran the words together)", () => {
  const r = rig();
  rigs.push(r);
  const qs = [q(text("Fleetwood Mac")), q(text("Rumours"))];
  writeQuiz(r.dataDir, makeQuiz("friday", [qs]));
  host(r, "night.open", { quizId: "friday" });
  const a = joinTeam(r, "A");
  host(r, "quiz.start");
  host(r, "round.start");
  host(r, "question.next");
  expect(r.engine.command(a, "answer.submit", { questionId: qs[0]!.id, value: { type: "text", text: "Fleetwood\tMac" } }).ok).toBe(true);
  host(r, "lock");
  expect(r.engine.answer(a.teamId, qs[0]!.id)!.mark).toBe("correct");
  expect(r.engine.rules.normalise("Fleetwood\tMac")).toBe("fleetwood mac");
});
