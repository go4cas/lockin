// Open Trivia DB import (Cas, 2026-11-30): decoding, mapping into Lock-In questions, the
// client's 5-second gap and session token, the question source in the quiz file, the
// display and phone credits, and the builder page's CSP.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  GAP_MS, OPENTDB_SOURCE as CLIENT_SOURCE, OtdbError, createClient, decode, decodeQuestion, questionsUrl, shortCategory, toDraft,
  type ImportOptions,
} from "../../public/host/build/opentdb.js";
import { checkDraft, newQuiz } from "../../src/server/quizzes/draft.ts";
import { OPENTDB_SOURCE, checkSource, sourceCredit, validateQuiz } from "../../src/shared/formats.ts";
import { BUILDER_CSP, PAGE_CSP } from "../../src/server/http.ts";
import { rules } from "../../src/server/rules/index.ts";
import { displayView, teamView } from "../../src/server/night/views.ts";
import { host, joinTeam, makeQuiz, q, rig, text, writeQuiz, type Rig } from "../night/fakes.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";

const enc = (s: string) => encodeURIComponent(s);
let n = 0;
const id = () => `q-imp${String(++n).padStart(5, "0")}`;
const opts = (over: Partial<ImportOptions> = {}): ImportOptions => ({ amount: 10, category: null, difficulty: "", type: "", answerAs: "choice", ...over });

describe("decoding", () => {
  test("url3986 values decode to plain text; control characters and bad encoding go", () => {
    expect(decode(enc("Who wrote \"Hamlet\" & <Macbeth>?"))).toBe("Who wrote \"Hamlet\" & <Macbeth>?");
    expect(decode(enc("a\n\tb   c "))).toBe("a b c");
    expect(decode("%E0%A4%A")).toBe("");
    expect(decode(42)).toBe("");
  });
  test("a whole question decodes, and junk is null", () => {
    const raw = { type: "multiple", difficulty: "easy", category: enc("Entertainment: Music"), question: enc("Q?"), correct_answer: enc("Yes"), incorrect_answers: [enc("No"), enc("Maybe")] };
    expect(decodeQuestion(raw)).toEqual({ type: "multiple", difficulty: "easy", category: "Entertainment: Music", question: "Q?", correct_answer: "Yes", incorrect_answers: ["No", "Maybe"] });
    expect(decodeQuestion(null)).toBeNull();
    expect(decodeQuestion({ question: "x" })).toBeNull();
    expect(shortCategory("Entertainment: Video Games")).toBe("Video Games");
    expect(shortCategory("Science: Computers")).toBe("Computers");
    expect(shortCategory("Geography")).toBe("Geography");
  });
});

describe("mapping into Lock-In questions", () => {
  const mc = { type: "multiple", difficulty: "medium", category: "Geography", question: "Capital of Norway?", correct_answer: "Oslo", incorrect_answers: ["Bergen", "Trondheim", "Stavanger"] };

  test("multiple choice becomes a choice question with the right option marked, shuffled", () => {
    const qd = toDraft(mc, "choice", id, () => 0)!;
    expect(qd.answer.type).toBe("choice");
    const a = qd.answer as { options: string[]; correct: number };
    expect(a.options.slice().sort()).toEqual(["Bergen", "Oslo", "Stavanger", "Trondheim"]);
    expect(a.options[a.correct]).toBe("Oslo");
    expect(a.options[0]).not.toBe("Oslo");   // rand() = 0 moves the first option away
    expect(qd.source).toEqual(OPENTDB_SOURCE);
    expect(qd.text).toBe("Capital of Norway?");
  });

  test("multiple choice can be asked as a typed answer", () => {
    const qd = toDraft(mc, "text", id)!;
    expect(qd.answer).toEqual({ type: "text", accepted: ["Oslo"] });
  });

  test("true or false is always a True/False choice", () => {
    const t = toDraft({ ...mc, type: "boolean", correct_answer: "False", incorrect_answers: ["True"] }, "text", id)!;
    expect(t.answer).toEqual({ type: "choice", options: ["True", "False"], correct: 1 });
    const u = toDraft({ ...mc, type: "boolean", correct_answer: "True", incorrect_answers: ["False"] }, "choice", id)!;
    expect(u.answer).toEqual({ type: "choice", options: ["True", "False"], correct: 0 });
  });

  test("questions that do not fit Lock-In's limits are left out", () => {
    expect(toDraft({ ...mc, question: "x".repeat(301) }, "choice", id)).toBeNull();
    expect(toDraft({ ...mc, correct_answer: "y".repeat(101) }, "choice", id)).toBeNull();
    expect(toDraft({ ...mc, incorrect_answers: ["oslo", "Bergen", "Molde"] }, "choice", id)).toBeNull();
    expect(toDraft({ ...mc, question: "" }, "choice", id)).toBeNull();
    expect(toDraft({ ...mc, type: "essay" }, "choice", id)).toBeNull();
  });

  test("every mapped question passes the builder's draft check and readiness, source kept", () => {
    const quiz = newQuiz("otdb", "OTDB", "2026-11-30T00:00:00.000Z");
    quiz.rounds[0]!.questions = [toDraft(mc, "choice", id)!, toDraft(mc, "text", id)!, toDraft({ ...mc, type: "boolean", correct_answer: "True", incorrect_answers: ["False"] }, "choice", id)!];
    quiz.rounds = [quiz.rounds[0]!];
    const draft = checkDraft(quiz);
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.quiz.rounds[0]!.questions.every((x) => x.source?.name === "Open Trivia DB")).toBe(true);
    // Field order: source sits between media and answer.
    expect(Object.keys(draft.quiz.rounds[0]!.questions[0]!)).toEqual(["id", "text", "source", "answer"]);
    const ready = validateQuiz({ ...draft.quiz, id: "otdb", updatedAt: "2026-11-30T00:00:00.000Z" });
    expect(ready.ok).toBe(true);
    if (ready.ok) expect(ready.quiz.rounds[0]!.questions[2]!.source).toEqual(OPENTDB_SOURCE);
  });

  test("the browser's source is the same as the server's", () => {
    expect(CLIENT_SOURCE).toEqual(OPENTDB_SOURCE);
    expect(sourceCredit(OPENTDB_SOURCE)).toBe("Open Trivia DB (CC BY-SA 4.0)");
  });
});

describe("question source in the quiz file", () => {
  test("a source needs a name; licence and an https address are optional", () => {
    expect(checkSource({ name: "Pub book" })).toEqual({ ok: true, source: { name: "Pub book" } });
    expect(checkSource(OPENTDB_SOURCE).ok).toBe(true);
    for (const bad of [null, "Open Trivia DB", {}, { name: "" }, { name: "x".repeat(61) }, { name: "A", licence: "" },
      { name: "A", url: "http://opentdb.com" }, { name: "A", url: "javascript:alert(1)" }, { name: "A\nB" }]) {
      expect(checkSource(bad).ok).toBe(false);
    }
  });
  test("a bad source stops a draft being saved, with a plain message", () => {
    const quiz = newQuiz("bad", "Bad", "2026-11-30T00:00:00.000Z");
    (quiz.rounds[0]!.questions[0] as unknown as Record<string, unknown>).source = { name: "A", url: "ftp://x" };
    const res = checkDraft(quiz);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.problems[0]!.path).toBe("rounds.0.questions.0.source");
  });
});

describe("Open Trivia DB client", () => {
  /** A fake opentdb.com: answers in order, records every URL and when it was asked. */
  function fake(answers: unknown[]) {
    let t = 1_000_000;
    const calls: { url: string; at: number }[] = [];
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } } as unknown as Storage;
    const client = createClient({
      now: () => t,
      sleep: async (ms) => { t += ms; },
      fetchJson: async (url) => { calls.push({ url, at: t }); t += 50; const a = answers.shift(); if (a instanceof Error) throw a; return a; },
      storage,
    });
    return { client, calls, store };
  }
  const result = (k: number) => ({ type: "multiple", difficulty: "easy", category: enc("Geography"), question: enc(`Q${k}?`), correct_answer: enc("A"), incorrect_answers: [enc("B"), enc("C"), enc("D")] });

  test("asks for a token first, keeps it, and waits 5 seconds between calls", async () => {
    const f = fake([{ response_code: 0, token: "abc123" }, { response_code: 0, results: [result(1), result(2)] }, { response_code: 0, results: [result(3)] }]);
    const first = await f.client.questions(opts({ amount: 2, category: 22, difficulty: "easy", type: "multiple" }));
    expect(first.questions.map((x) => x.question)).toEqual(["Q1?", "Q2?"]);
    expect(f.calls[0]!.url).toBe("https://opentdb.com/api_token.php?command=request");
    expect(f.calls[1]!.url).toBe("https://opentdb.com/api.php?amount=2&category=22&difficulty=easy&type=multiple&encode=url3986&token=abc123");
    await f.client.questions(opts({ amount: 1 }));
    expect(f.calls[2]!.url).toContain("token=abc123");
    for (let i = 1; i < f.calls.length; i++) expect(f.calls[i]!.at - f.calls[i - 1]!.at).toBeGreaterThanOrEqual(GAP_MS);
    expect([...f.store.values()]).toEqual(["abc123"]);
  });

  test("a lost token is replaced, a used-up one is reset once, a busy answer is retried", async () => {
    const f = fake([
      { response_code: 0, token: "t1" }, { response_code: 3 },                     // token not found
      { response_code: 0, token: "t2" }, { response_code: 5 },                     // too many calls
      { response_code: 4 }, { response_code: 0, token: "t2" },                     // used up: reset
      { response_code: 0, results: [result(9)] },
    ]);
    const res = await f.client.questions(opts());
    expect(res.restarted).toBe(true);
    expect(res.questions).toHaveLength(1);
    expect(f.calls.map((c) => c.url.replace(/^https:\/\/opentdb\.com\//, "").split("?")[0])).toEqual(
      ["api_token.php", "api.php", "api_token.php", "api.php", "api.php", "api_token.php", "api.php"]);
    expect(f.calls[5]!.url).toBe("https://opentdb.com/api_token.php?command=reset&token=t2");
  });

  test("too few questions, bad answers and no network give plain errors", async () => {
    const few = fake([{ response_code: 0, token: "t" }, { response_code: 1 }]);
    await expect(few.client.questions(opts({ amount: 50 }))).rejects.toThrow("hasn't got that many questions");
    const off = fake([new OtdbError("offline", "Can't reach Open Trivia DB.")]);
    await expect(off.client.questions(opts())).rejects.toThrow("Can't reach Open Trivia DB");
    const odd = fake([{ response_code: 0, token: "t" }, { nope: true }]);
    await expect(odd.client.questions(opts())).rejects.toThrow("unexpected");
  });

  test("warming up and an import at the same time ask for one token only", async () => {
    const f = fake([{ response_code: 0, token: "only1" }, { response_code: 0, results: [result(1)] }]);
    f.client.warm();
    await f.client.questions(opts({ amount: 1 }));
    expect(f.calls.filter((c) => c.url.includes("api_token.php"))).toHaveLength(1);
  });

  test("categories come sorted by their short name", async () => {
    const f = fake([{ trivia_categories: [{ id: 15, name: "Entertainment: Video Games" }, { id: 22, name: "Geography" }, { id: "x", name: 1 }, { id: 9, name: "General Knowledge" }] }]);
    expect((await f.client.categories()).map((c) => c.id)).toEqual([9, 22, 15]);
  });

  test("the amount is kept to 1..50", () => {
    expect(questionsUrl(opts({ amount: 500 }), "")).toBe("https://opentdb.com/api.php?amount=50&encode=url3986");
    expect(questionsUrl(opts({ amount: 0 }), "")).toContain("amount=1&");
  });
});

describe("credits on the screens", () => {
  const rigs: Rig[] = [];
  afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

  test("the display gets the question's credit, phones get the night's list of sources", () => {
    const r = rig({ rules });
    rigs.push(r);
    writeQuiz(r.dataDir, makeQuiz("credits", [[q(text("Oslo"), { source: OPENTDB_SOURCE }), q(text("Paris"))]]));
    host(r, "night.open", { quizId: "credits" });
    const a = joinTeam(r, "Aces");
    expect(displayView(r.engine).night!.credits).toEqual(["Open Trivia DB (CC BY-SA 4.0)"]);
    expect(teamView(r.engine, a.teamId).night!.credits).toEqual(["Open Trivia DB (CC BY-SA 4.0)"]);
    host(r, "quiz.start");
    host(r, "round.start");
    host(r, "question.next");
    expect(displayView(r.engine).question!.credit).toBe("Open Trivia DB (CC BY-SA 4.0)");
    host(r, "lock");
    host(r, "question.next");
    expect(displayView(r.engine).question!.credit).toBeNull();
  });

  test("a night with no imported questions has no credits", () => {
    const r = rig({ rules });
    rigs.push(r);
    writeQuiz(r.dataDir, makeQuiz("plain", [[q(text("Oslo"))]]));
    host(r, "night.open", { quizId: "plain" });
    expect(displayView(r.engine).night!.credits).toEqual([]);
  });
});

describe("builder page CSP", () => {
  test("only the connect-src of the builder page adds opentdb.com", () => {
    expect(BUILDER_CSP).toBe(PAGE_CSP.replace("connect-src 'self'", "connect-src 'self' https://opentdb.com"));
    expect(BUILDER_CSP).toContain("script-src 'self';");
    expect(PAGE_CSP).not.toContain("opentdb");
  });

  let s: TestServer;
  beforeAll(async () => { s = await startTestServer(); });
  afterAll(async () => { await s.stop(); });
  test("/host/build is served with it; other console pages are not", async () => {
    const cookie = await s.signIn();
    const build = await s.fetch("/host/build", { cookie });
    expect(build.status).toBe(200);
    expect(build.headers.get("content-security-policy")).toBe(BUILDER_CSP);
    const run = await s.fetch("/host/run", { cookie });
    expect(run.headers.get("content-security-policy")).toBe(PAGE_CSP);
  });
});
