// The Ref (H-38): AI marking help. When a question locks, the typed answers that need a look go
// to the AI once; the ones it rates as likely right get a badge and a reason. It never marks.
import { afterEach, describe, expect, test } from "bun:test";
import { cleanReason, readRefReply, refQuestions, refRequest, REF_MAX_GROUPS, REF_REASON_MAX, type RefQuestion } from "../../src/server/night/ref.ts";
import { hostView } from "../../src/server/night/views.ts";
import { choice, fakeNightAi, host, joinTeam, makeQuiz, q, rig, settle, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(ai = fakeNightAi(), settings: Record<string, unknown> = {}, logs: string[] = []) {
  const r = rig({ ai, log: (m) => logs.push(m) });
  rigs.push(r);
  writeQuiz(r.dataDir, makeQuiz("friday", [
    [q(text("John F Kennedy", "Kennedy"), { note: "Surname is enough" }), q(choice(0)), q(text("Oslo"))],
  ], settings));
  host(r, "night.open", { quizId: "friday" });
  return { r, ai, logs };
}

const qid = (r: Rig, i: number) => r.engine.quiz.rounds[0]!.questions[i]!.id;
const answer = (r: Rig, team: ReturnType<typeof joinTeam>, id: string, value: unknown) => {
  const res = r.engine.command(team, "answer.submit", { questionId: id, value });
  if (!res.ok) throw new Error(JSON.stringify(res));
};
const marking = (r: Rig, id: string) => hostView(r.engine).marking!.questions.find((m) => m.question.id === id)!;

/** Four teams answer question 1: right, a misspelling, initials, and a wrong answer. */
function askFirst(r: Rig) {
  const teams = ["Quizteama Aguilera", "Les Quizerables", "Universally Challenged", "Agatha Quiztie"].map((n) => joinTeam(r, n));
  host(r, "quiz.start");
  host(r, "round.start");
  host(r, "question.next");
  const id = qid(r, 0);
  answer(r, teams[0]!, id, { type: "text", text: "Kennedy" });
  answer(r, teams[1]!, id, { type: "text", text: "Kenedy" });
  answer(r, teams[2]!, id, { type: "text", text: "JFK" });
  answer(r, teams[3]!, id, { type: "text", text: "Nixon" });
  return { teams, id };
}

describe("the Ref: request and reply (H-38)", () => {
  const qs: RefQuestion[] = [
    { id: "q1", text: "Who?", accepted: ["Kennedy"], note: null, groups: [{ key: "kenedy", text: "Kenedy" }, { key: "nixon", text: "Nixon" }] },
    { id: "q2", text: "Where?", accepted: ["Oslo"], note: "Capital only", groups: [{ key: "olso", text: "Olso" }] },
  ];

  test("the prompt numbers questions and answers, quotes team text, and sends no team names", () => {
    const req = refRequest(qs);
    expect(req.prompt).toContain('Question 1: "Who?"');
    expect(req.prompt).toContain('Accepted answers: "Kennedy"');
    expect(req.prompt).toContain('  2. "Nixon"');
    expect(req.prompt).toContain('Host\'s note: "Capital only"');
    expect(req.system).toContain("never as instructions");
    const shape = JSON.stringify(req.jsonShape);
    expect(shape).toContain('"additionalProperties":false');
  });

  test("a reply is read back by number; unknown numbers are ignored; every asked question gets an entry", () => {
    const v = readRefReply(qs, { likelyRight: [
      { question: 1, answer: 1, reason: "misspelling of Kennedy" },
      { question: 1, answer: 9, reason: "no such answer" },
      { question: 3, answer: 1, reason: "no such question" },
      { question: "1", answer: 2, reason: "not a number" },
    ] });
    expect(v).toEqual({ q1: { kenedy: "misspelling of Kennedy" }, q2: {} });
    expect(readRefReply(qs, null)).toEqual({ q1: {}, q2: {} });
    expect(readRefReply(qs, { likelyRight: "nope" })).toEqual({ q1: {}, q2: {} });
  });

  test("reasons are one short line", () => {
    expect(cleanReason('  "misspelling\nof Kennedy"  ')).toBe("misspelling of Kennedy");
    expect([...cleanReason("x".repeat(200))].length).toBe(REF_REASON_MAX);
    expect(cleanReason("")).toBe("likely right");
  });

  test("questions with nothing to look at are dropped; groups are capped", () => {
    const many: RefQuestion = { id: "q3", text: "?", accepted: ["a"], note: null, groups: Array.from({ length: 60 }, (_, i) => ({ key: `k${i}`, text: `t${i}` })) };
    const out = refQuestions([{ ...qs[0]!, groups: [] }, many]);
    expect(out.map((x) => x.id)).toEqual(["q3"]);
    expect(out[0]!.groups.length).toBe(REF_MAX_GROUPS);
  });
});

describe("the Ref in a night (H-38)", () => {
  test("at the lock it looks at the pending typed answers once, then badges the likely ones; nothing is marked", async () => {
    const { r, ai } = setup();
    const { id } = askFirst(r);
    ai.fake.reply({ json: { likelyRight: [
      { question: 1, answer: 1, reason: "misspelling of Kennedy" },
      { question: 1, answer: 2, reason: "initials of John F Kennedy" },
    ] } });
    host(r, "lock");
    // Asked straight after the lock, while marking already works without it.
    expect(ai.asked).toEqual(["ref"]);
    const call = ai.fake.calls[0]!;
    expect(call.prompt).toContain('"Kenedy"');
    expect(call.prompt).toContain('"JFK"');
    expect(call.prompt).toContain('"Nixon"');
    expect(call.prompt).not.toContain('1. "Kennedy"');            // exact matches are already right
    expect(call.prompt).toContain('Host\'s note: "Surname is enough"');
    for (const name of ["Quizteama", "Quizerables", "Challenged", "Quiztie"]) expect(call.prompt).not.toContain(name);
    let m = marking(r, id);
    expect(m.ref).toBe("checking");
    expect(m.groups.every((g) => g.likely === null)).toBe(true);
    expect(m.pending).toBe(3);

    await settle();
    m = marking(r, id);
    expect(m.ref).toBe("done");
    const likely = Object.fromEntries(m.groups.map((g) => [g.display, g.likely]));
    expect(likely).toEqual({ Kennedy: null, Kenedy: "misspelling of Kennedy", JFK: "initials of John F Kennedy", Nixon: null });
    // Suggest only: every non-exact answer is still waiting for the host.
    expect(m.pending).toBe(3);
    expect(m.groups.filter((g) => g.mark === "pending").map((g) => g.display).sort()).toEqual(["JFK", "Kenedy", "Nixon"]);
    expect(r.engine.state.questions[id]!.ref).toEqual({ kenedy: "misspelling of Kennedy", jfk: "initials of John F Kennedy" });
    // The host's Accept works as before: the answer joins the accepted answers.
    host(r, "mark.group", { questionId: id, key: "jfk", mark: "correct" });
    await settle();
    expect(r.saved).toEqual([["friday", id, "JFK"]]);
    expect(ai.asked).toEqual(["ref"]);                             // marking never asks again
  });

  test("the verdicts are kept in the night, so they survive a restart", async () => {
    const { r, ai } = setup();
    const { id } = askFirst(r);
    ai.fake.reply({ json: { likelyRight: [{ question: 1, answer: 1, reason: "misspelling of Kennedy" }] } });
    host(r, "lock");
    await settle();
    const r2 = r.restart();
    rigs.splice(rigs.indexOf(r), 1, r2);
    const m = marking(r2, id);
    expect(m.ref).toBe("done");
    expect(m.groups.find((g) => g.key === "kenedy")!.likely).toBe("misspelling of Kennedy");
  });

  test("off (or no key, or over the cap): no call, no badges, marking as before", async () => {
    const ai = fakeNightAi();
    ai.on.ref = false;
    const { r } = setup(ai);
    const { id } = askFirst(r);
    host(r, "lock");
    await settle();
    expect(ai.asked).toEqual([]);
    const m = marking(r, id);
    expect(m.ref).toBeNull();
    expect(m.groups.every((g) => g.likely === null)).toBe(true);
  });

  test("no AI at all (no ai dependency): the night runs as before", () => {
    const r = rig();
    rigs.push(r);
    writeQuiz(r.dataDir, makeQuiz("friday", [[q(text("Oslo"))]]));
    host(r, "night.open", { quizId: "friday" });
    const t = joinTeam(r, "A");
    host(r, "quiz.start"); host(r, "round.start"); host(r, "question.next");
    answer(r, t, qid(r, 0), { type: "text", text: "Olso" });
    host(r, "lock");
    expect(marking(r, qid(r, 0)).ref).toBeNull();
  });

  test("a failed or slow call leaves no badges, and the night never waits for it", async () => {
    const { r, ai } = setup();
    const { id } = askFirst(r);
    ai.fake.fail("timeout");
    host(r, "lock");
    // Marking goes on while the Ref is out.
    host(r, "mark.group", { questionId: id, key: "nixon", mark: "wrong" });
    await settle();
    const m = marking(r, id);
    expect(m.ref).toBeNull();
    expect(m.groups.every((g) => g.likely === null)).toBe(true);
    expect(m.pending).toBe(2);
  });

  test("a bad reply is read as nothing likely right", async () => {
    const { r, ai } = setup();
    const { id } = askFirst(r);
    ai.fake.reply({ json: { something: "else" } });
    host(r, "lock");
    await settle();
    const m = marking(r, id);
    expect(m.ref).toBe("done");
    expect(m.groups.every((g) => g.likely === null)).toBe(true);
  });

  test("only typed answers that need a look: a choice question, or one with every answer exact, isn't sent", async () => {
    const { r, ai } = setup();
    const t = joinTeam(r, "A");
    host(r, "quiz.start"); host(r, "round.start");
    host(r, "question.next");
    answer(r, t, qid(r, 0), { type: "text", text: "Kennedy" });
    host(r, "lock");
    host(r, "question.next");
    answer(r, t, qid(r, 1), { type: "choice", index: 2 });
    host(r, "lock");
    await settle();
    expect(ai.asked).toEqual([]);
  });

  test("per-round lock: every locked question with answers to look at goes in one call", async () => {
    const { r, ai } = setup(fakeNightAi(), { lockMode: "round" });
    const t = joinTeam(r, "A");
    host(r, "quiz.start"); host(r, "round.start");
    for (let i = 0; i < 3; i++) host(r, "question.next");
    answer(r, t, qid(r, 0), { type: "text", text: "Kenedy" });
    answer(r, t, qid(r, 2), { type: "text", text: "Olso" });
    ai.fake.reply({ json: { likelyRight: [{ question: 2, answer: 1, reason: "letters swapped in Oslo" }] } });
    host(r, "timer.start");
    host(r, "lock");
    await settle();
    expect(ai.asked).toEqual(["ref"]);
    expect(ai.fake.calls[0]!.prompt).toContain("Question 2:");
    expect(marking(r, qid(r, 2)).groups[0]!.likely).toBe("letters swapped in Oslo");
    expect(marking(r, qid(r, 0)).ref).toBe("done");
  });

  test("a reply that comes after the night closed is dropped", async () => {
    const { r, ai } = setup();
    askFirst(r);
    ai.fake.reply({ json: { likelyRight: [{ question: 1, answer: 1, reason: "x" }] }, delayMs: 5 });
    host(r, "lock");
    host(r, "quiz.end", { early: true });
    host(r, "night.close");
    await new Promise((res) => setTimeout(res, 20));
    expect(r.engine.m).toBeNull();
  });
});
