// Bouncer (H-33) and Brewmaster (H-32), the quiz builder's AI help. A fake provider stands in
// for Anthropic: no real API calls.
import { describe, expect, test } from "bun:test";
import { BOUNCER_MAX, bouncerPrompt, parseBouncerRequest, saysNothingWrong, searchesFor, smallEdit, toFindings } from "../../src/server/ai/bouncer.ts";
import { brewAsk, brewPrompt, parseBrewRequest, selfFlagged, toQuestion } from "../../src/server/ai/brewmaster.ts";
import { AiJobs } from "../../src/server/ai/jobs.ts";
import { AiError } from "../../src/server/ai/provider.ts";
import type { BouncerResult, BrewResult } from "../../src/shared/ai-api.ts";
import type { DraftQuestion } from "../../src/shared/formats.ts";
import { FakeAi } from "../helpers/fake-ai.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";

const text = (id: string, t: string, accepted: string[]): DraftQuestion => ({ id, text: t, answer: { type: "text", accepted } });
const QS: DraftQuestion[] = [
  text("q-aaaaaaaa", "Which US president was shot in Dallas in 1963?", ["Kennedy"]),
  { id: "q-bbbbbbbb", text: "What is the captial of Australia?", answer: { type: "choice", options: ["Sydney", "Canberra", "Melbourne"], correct: 0 } },
  { id: "q-cccccccc", text: "How many players in a rugby union team?", answer: { type: "number", value: 13 } },
  { id: "q-dddddddd", text: "In which year did man first walk on the moon?", answer: { type: "datetime", precision: "year", value: "1968", scoring: "exact" } },
];

/** One finding as the model writes it, with every field filled. */
const raw = (o: Record<string, unknown>) => ({ questionId: "q-aaaaaaaa", kind: "spelling", message: "Something.", sourceUrl: "", sourceTitle: "", fixText: "", addAccepted: [], correctAnswer: "", correctOption: -1, ...o });

describe("Bouncer: the request", () => {
  test("needs 1 to 30 questions with text, sound and not repeated", () => {
    expect(parseBouncerRequest({ questions: [] })).toMatchObject({ ok: false });
    expect(parseBouncerRequest({ questions: Array.from({ length: BOUNCER_MAX + 1 }, (_, i) => text(`q-${String(i).padStart(8, "0")}`, "Q?", ["A"])) })).toMatchObject({ ok: false });
    expect(parseBouncerRequest({ questions: [text("q-aaaaaaaa", "  ", ["A"])] })).toMatchObject({ ok: false, message: expect.stringContaining("no text") });
    expect(parseBouncerRequest({ questions: [QS[0], QS[0]] })).toMatchObject({ ok: false });
    expect(parseBouncerRequest({ questions: [{ id: "bad", text: "Q", answer: { type: "text", accepted: [] } }] })).toMatchObject({ ok: false });
    const ok = parseBouncerRequest({ quizTitle: " Friday ", roundTitle: "History", questions: QS });
    expect(ok.ok && ok.req).toMatchObject({ quizTitle: "Friday", roundTitle: "History", questions: QS });
  });

  test("the prompt carries today's date, the round, and each question with its answer", () => {
    const { system, prompt } = bouncerPrompt({ quizTitle: "Friday", roundTitle: "History", questions: [...QS, { ...text("q-eeeeeeee", "Who is this?", ["Elvis"]), media: { kind: "image", file: "a.png", alt: "a singer" } }] }, "2026-11-30");
    expect(system).toContain("Never rewrite the quiz master's style");
    expect(prompt).toContain("\"today\": \"2026-11-30\"");
    expect(prompt).toContain("\"round\": \"History\"");
    expect(prompt).toContain("\"1: Canberra\"");
    expect(prompt).toContain("\"correctOption\": 0");
    expect(prompt).toContain("a picture: a singer");
  });

  test("web searches: about one a question, 3 to 20", () => {
    expect(searchesFor(1)).toBe(3);
    expect(searchesFor(10)).toBe(10);
    expect(searchesFor(30)).toBe(20);
  });
});

describe("Bouncer: findings", () => {
  test("most important first, then in question order; unknown questions and kinds dropped; one per question and kind", () => {
    const f = toFindings({ findings: [
      raw({ questionId: "q-bbbbbbbb", kind: "spelling", message: "Captial is spelt capital.", fixText: "What is the capital of Australia?" }),
      raw({ questionId: "q-dddddddd", kind: "wrong_answer", message: "It was 1969.", correctAnswer: "1969", sourceUrl: "https://www.nasa.gov/apollo11", sourceTitle: "NASA" }),
      raw({ questionId: "q-bbbbbbbb", kind: "wrong_answer", message: "Canberra.", correctOption: 1 }),
      raw({ questionId: "q-nope0000", kind: "wrong_answer", message: "Not sent." }),
      raw({ questionId: "q-aaaaaaaa", kind: "lies", message: "Unknown kind." }),
      raw({ questionId: "q-bbbbbbbb", kind: "spelling", message: "Second spelling finding." }),
      raw({ questionId: "q-aaaaaaaa", kind: "ambiguous", message: "JFK should count.", addAccepted: ["JFK", "kennedy", "John F. Kennedy", ""] }),
      raw({ questionId: "q-aaaaaaaa", kind: "theme", message: "" }),
    ] }, QS);
    expect(f.map((x) => [x.id, x.questionId, x.kind])).toEqual([
      ["f1", "q-bbbbbbbb", "wrong_answer"], ["f2", "q-dddddddd", "wrong_answer"],
      ["f3", "q-aaaaaaaa", "ambiguous"], ["f4", "q-bbbbbbbb", "spelling"],
    ]);
    expect(f[0]!.fix).toEqual({ type: "answer", answer: { type: "choice", options: ["Sydney", "Canberra", "Melbourne"], correct: 1 } });
    expect(f[1]!.fix).toEqual({ type: "answer", answer: { type: "datetime", precision: "year", value: "1969", scoring: "exact" } });
    expect(f[1]!.source).toEqual({ title: "NASA", url: "https://www.nasa.gov/apollo11" });
    // Kennedy is already accepted (any case); blanks go.
    expect(f[2]!.fix).toEqual({ type: "accept", add: ["JFK", "John F. Kennedy"] });
    expect(f[3]!.fix).toEqual({ type: "text", text: "What is the capital of Australia?" });
    expect(toFindings("nonsense", QS)).toEqual([]);
  });

  test("a text fix that rewrites the host's words is dropped; the finding stays without Apply", () => {
    const f = toFindings({ findings: [raw({ kind: "spelling", message: "Reads oddly.", fixText: "In 1963, which American head of state was assassinated while visiting Texas?" })] }, QS);
    expect(f).toHaveLength(1);
    expect(f[0]!.fix).toBeNull();
    expect(smallEdit("What is the captial of Australia?", "What is the capital of Australia?", "spelling")).toBe(true);
    expect(smallEdit("Who won?", "Which team won the 2026 final?", "spelling")).toBe(false);
    expect(smallEdit("Who is the current Wimbledon champion?", "Who was the 2026 Wimbledon champion?", "out_of_date")).toBe(true);
  });

  test("sources must be web pages; a missing title shows the site", () => {
    const f = toFindings({ findings: [
      raw({ kind: "wrong_answer", message: "a", correctAnswer: "Lincoln", sourceUrl: "javascript:alert(1)" }),
      raw({ questionId: "q-cccccccc", kind: "wrong_answer", message: "15 players.", correctAnswer: "15", sourceUrl: "https://example.org/rugby" }),
    ] }, QS);
    expect(f[0]!.source).toBeNull();
    expect(f[1]!.source).toEqual({ title: "example.org", url: "https://example.org/rugby" });
    expect(f[1]!.fix).toEqual({ type: "answer", answer: { type: "number", value: 15 } });
  });

  test("UI-85: a source the searches did not find is dropped (it came from memory); no searches, no sources", () => {
    const two = { findings: [
      raw({ kind: "wrong_answer", message: "a", correctAnswer: "Lincoln", sourceUrl: "https://en.wikipedia.org/wiki/Abraham_Lincoln#Death", sourceTitle: "Lincoln" }),
      raw({ questionId: "q-cccccccc", kind: "wrong_answer", message: "15 players.", correctAnswer: "15", sourceUrl: "https://example.org/made-up" }),
    ] };
    const f = toFindings(two, QS, ["https://en.wikipedia.org/wiki/Abraham_Lincoln/", "https://example.org/rugby"]);
    expect(f[0]!.source).toEqual({ title: "Lincoln", url: "https://en.wikipedia.org/wiki/Abraham_Lincoln#Death" });
    expect(f[1]!.source).toBeNull();
    expect(f[1]!.message).toBe("15 players.");   // the finding itself stays
    expect(toFindings(two, QS, []).map((x) => x.source)).toEqual([null, null]);
  });

  test("UI-85: the prompt has Bouncer search for every fact, and never cite from memory", () => {
    const { system } = bouncerPrompt({ quizTitle: "", roundTitle: "", questions: QS }, "2026-12-07");
    expect(system).toMatch(/Use the web_search tool to check the facts/);
    expect(system).toMatch(/Your own memory is not enough/);
    expect(system).toMatch(/Never give a URL from memory/);
  });

  test("wrong answers: the fix keeps the answer type; a 'wrong answer' that names the given answer is no finding", () => {
    const f = toFindings({ findings: [
      raw({ kind: "wrong_answer", message: "Same answer.", correctAnswer: "kennedy" }),
      raw({ questionId: "q-bbbbbbbb", kind: "wrong_answer", message: "Same option.", correctOption: 0 }),
      raw({ questionId: "q-dddddddd", kind: "wrong_answer", message: "Bad date.", correctAnswer: "July 1969" }),
    ] }, QS);
    expect(f.map((x) => x.questionId)).toEqual(["q-dddddddd"]);
    expect(f[0]!.fix).toBeNull();
    const t = toFindings({ findings: [raw({ kind: "wrong_answer", message: "Lincoln?", correctAnswer: "Abraham Lincoln", addAccepted: ["Lincoln"] })] }, QS);
    expect(t[0]!.fix).toEqual({ type: "answer", answer: { type: "text", accepted: ["Abraham Lincoln", "Lincoln"] } });
  });

  test("UI-74: a wrong fact in the question text gets a text fix; a 'finding' that says nothing is wrong is dropped", () => {
    const astley = text("q-eeeeeeee", "Which Australian singer had a 1987 hit with Never Gonna Give You Up?", ["Rick Astley"]);
    const f = toFindings({ findings: [
      raw({ questionId: "q-eeeeeeee", kind: "wrong_answer", message: "Rick Astley is English, as the note says, not Australian.", fixText: "Which English singer had a 1987 hit with Never Gonna Give You Up?" }),
      raw({ kind: "spelling", message: "The wording is clear. No change is needed." }),
      raw({ questionId: "q-cccccccc", kind: "ambiguous", message: "The answer is correct as given." }),
    ] }, [...QS, astley]);
    expect(f.map((x) => x.questionId)).toEqual(["q-eeeeeeee"]);
    expect(f[0]!.fix).toEqual({ type: "text", text: "Which English singer had a 1987 hit with Never Gonna Give You Up?" });
    for (const m of ["No change is needed.", "No changes are required here.", "The answer looks correct as written.", "No issues found."]) expect(saysNothingWrong(m)).toBe(true);
    for (const m of ["The answer is wrong: it was 1969.", "Spelling: 'captial' should be 'capital'.", "No one knows this, so it may need a hint."]) expect(saysNothingWrong(m)).toBe(false);
  });

  test("UI-74: the prompts ask for the note to agree with the question", () => {
    expect(bouncerPrompt({ quizTitle: "", roundTitle: "", questions: QS }, "2026-12-03").system).toMatch(/hostNote.*disagrees/);
    expect(bouncerPrompt({ quizTitle: "", roundTitle: "", questions: QS }, "2026-12-03").system).toMatch(/never send a finding whose message says it is correct/);
    expect(brewPrompt({ quizTitle: "", roundTitle: "Pop", count: 1, types: ["text"], difficulty: "easy", familyFriendly: true, avoid: [] }).system).toMatch(/question, its answer and its note agree on every fact/);
  });
});

describe("Brewmaster: the request and the questions", () => {
  const ok = { roundTitle: "80s music", count: 5, types: ["text", "choice"], difficulty: "medium", familyFriendly: true, avoid: ["Who sang Thriller?", "", 3] };

  test("the round's title is the topic; count 1 to 10; known types and difficulty", () => {
    expect(parseBrewRequest({ ...ok, roundTitle: " " })).toMatchObject({ ok: false, message: expect.stringContaining("title") });
    expect(parseBrewRequest({ ...ok, count: 0 })).toMatchObject({ ok: false });
    expect(parseBrewRequest({ ...ok, count: 11 })).toMatchObject({ ok: false });
    expect(parseBrewRequest({ ...ok, types: [] })).toMatchObject({ ok: false });
    expect(parseBrewRequest({ ...ok, types: ["picture"] })).toMatchObject({ ok: false });
    expect(parseBrewRequest({ ...ok, difficulty: "silly" })).toMatchObject({ ok: false });
    expect(parseBrewRequest({ ...ok, familyFriendly: "yes" })).toMatchObject({ ok: false });
    const p = parseBrewRequest({ ...ok, types: ["choice", "text"] });
    expect(p.ok && p.req).toMatchObject({ roundTitle: "80s music", types: ["text", "choice"], avoid: ["Who sang Thriller?"] });
  });

  test("the prompt: one type, several, or a mix; difficulty; family friendly; what not to repeat", () => {
    const one = brewPrompt({ ...ok, types: ["closest"], avoid: [] } as never);
    expect(one.system).toContain("Every question uses this answer type");
    expect(one.system).toContain("closest:");
    expect(one.system).not.toContain("choice:");
    const mix = brewPrompt({ ...ok, types: ["text", "choice", "number", "closest", "datetime"], avoid: ["Who sang Thriller?"] } as never);
    expect(mix.system).toContain("Use a mix");
    expect(mix.prompt).toContain("Who sang Thriller?");
    expect(mix.prompt).toContain("suitable for children");
    expect(mix.prompt).toContain("a fair challenge");
  });

  test("each type becomes a draft question; anything off Lock-In's rules is dropped", () => {
    const base = { accepted: [], options: [], correctOption: -1, value: "", precision: "", note: "" };
    const all = ["text", "choice", "number", "closest", "datetime"] as const;
    let n = 0;
    const id = () => `q-test${String(++n).padStart(4, "0")}`;
    expect(toQuestion({ ...base, text: "Who sang Thriller?", type: "text", accepted: ["Michael Jackson", "Jackson", "michael jackson!", ""], note: "1982" }, all, id))
      .toEqual({ id: "q-test0001", text: "Who sang Thriller?", note: "1982", answer: { type: "text", accepted: ["Michael Jackson", "Jackson"] } });
    expect(toQuestion({ ...base, text: "Which band?", type: "choice", options: ["Duran Duran", "Wham!", "ABC"], correctOption: 1 }, all, id)?.answer)
      .toEqual({ type: "choice", options: ["Duran Duran", "Wham!", "ABC"], correct: 1 });
    expect(toQuestion({ ...base, text: "How many?", type: "number", value: "1,000" }, all, id)?.answer).toEqual({ type: "number", value: 1000 });
    expect(toQuestion({ ...base, text: "How tall?", type: "closest", value: "8848.86" }, all, id)?.answer).toEqual({ type: "closest", value: 8848.86 });
    expect(toQuestion({ ...base, text: "When?", type: "datetime", value: "1985-07-13", precision: "date" }, all, id)?.answer)
      .toEqual({ type: "datetime", precision: "date", value: "1985-07-13", scoring: "exact" });
    // Not asked for, too long, repeated options, a bad index, no number, a wrong date form.
    expect(toQuestion({ ...base, text: "Q?", type: "number", value: "3" }, ["text"], id)).toBeNull();
    expect(toQuestion({ ...base, text: "x".repeat(301), type: "text", accepted: ["a"] }, all, id)).toBeNull();
    expect(toQuestion({ ...base, text: "Q?", type: "choice", options: ["A", "a"], correctOption: 0 }, all, id)).toBeNull();
    expect(toQuestion({ ...base, text: "Q?", type: "choice", options: ["A", "B"], correctOption: 2 }, all, id)).toBeNull();
    expect(toQuestion({ ...base, text: "Q?", type: "number", value: "lots" }, all, id)).toBeNull();
    expect(toQuestion({ ...base, text: "Q?", type: "datetime", value: "13 July 1985", precision: "date" }, all, id)).toBeNull();
    expect(toQuestion({ ...base, text: "Q?", type: "text", accepted: [] }, all, id)).toBeNull();
  });
});

describe("Brewmaster: drafts it flags itself (UI-83, Cas's one-hit wonders brew)", () => {
  const t = (text: string, accepted: string[], note = ""): DraftQuestion => ({ id: "q-x", text, ...(note ? { note } : {}), answer: { type: "text", accepted } });
  const c = (text: string, options: string[], note = ""): DraftQuestion => ({ id: "q-x", text, ...(note ? { note } : {}), answer: { type: "choice", options, correct: 0 } });
  test("dropped: skip notes, false starts and the answer in the question", () => {
    expect(selfFlagged(c("Which Dutch-born singer is known for the 1984 hit 'Karma Chameleon'?", ["Boy George", "Limahl"], "Trick question: Boy George is English, not Dutch. Skip this."))).toBe("its note says to skip it");
    expect(selfFlagged(c("'Mambo No. 5' was a 1999 hit for which US singer?", ["Lou Bega", "Ricky Martin"], "Lou Bega is German; the question's wording is flawed. Skip."))).toBe("its note says to skip it");
    expect(selfFlagged(t("Which Icelandic-born… no: which Swedish group sang 'Ace of Base'-style hit 'The Sign'?", ["Ace of Base"], "Skip: weak question."))).not.toBe("");
    expect(selfFlagged(t("Which Icelandic-born… no: which Swedish group sang 'The Sign'?", ["Ace of Base"]))).toBe("a false start in the question");
    expect(selfFlagged(t("Which Canadian-born Dutch… 'Tubthumping' by Chumbawamba says: 'I get knocked down, but I get up…' what?", ["again"]))).toBe("a false start in the question");
    expect(selfFlagged(t("Which 1982 song by Toto's rival group Men Without Hats told you that 'We Can Dance'... what is the name of their 1982 hit?", ["The Safety Dance"]))).toBe("a false start in the question");
    expect(selfFlagged(t("Which colourful 1979 song by The Buggles said that video killed the radio star?", ["Video Killed the Radio Star"]))).toBe("the answer is in the question");
  });
  test("kept: good questions, a lyric trailing off inside quotes, an apostrophe, a short answer word", () => {
    expect(selfFlagged(t("Which one-hit wonder by Los del Río, released in 1993, started a worldwide dance craze?", ["Macarena"], "The Bayside Boys remix topped the US Billboard Hot 100 in 1996 for 14 weeks."))).toBe("");
    expect(selfFlagged(t("Which 2006 song by Gnarls Barkley, with a title about being mad, topped the UK chart on downloads alone?", ["Crazy"]))).toBe("");
    expect(selfFlagged(t("Chumbawamba sang 'I get knocked down, but I get up…' what?", ["again"]))).toBe("");
    expect(selfFlagged(t("Which of Toto's hits is about a continent?", ["Africa"]))).toBe("");
    expect(selfFlagged(t("Which band sang Rio?", ["Rio", "Duran Duran"]))).toBe("");   // "Rio" is under 4 letters: a title word, not a give-away
    expect(selfFlagged(c("Which 1990s band's one big hit was 'Blue (Da Ba Dee)'?", ["Aqua", "Eiffel 65"], "Eiffel 65 are Italian; the song came out in 1998."))).toBe("");
  });
  test("the prompt asks for spares, the theme read strictly, the answer kept out and a self-check", () => {
    expect(brewAsk(10)).toBe(13);
    expect(brewAsk(1)).toBe(2);
    const p = brewPrompt({ quizTitle: "", roundTitle: "One-hit wonders", count: 10, types: ["text", "choice"], difficulty: "mixed", familyFriendly: true, avoid: [] }, brewAsk(10));
    expect(p.prompt).toContain("Write 13 questions");
    expect(p.system).toMatch(/topic, read strictly/);
    expect(p.system).toMatch(/must not appear in the question/);
    expect(p.system).toMatch(/no false starts/);
    expect(p.system).toMatch(/never advice about the question/);
    expect(bouncerPrompt({ quizTitle: "", roundTitle: "One-hit wonders", questions: QS }, "2026-12-07").system).toMatch(/Off topic: <why/);
  });
});

describe("jobs", () => {
  test("one running job per feature; finished jobs are kept, failures carry the AI's message", async () => {
    let t = 0;
    const jobs = new AiJobs(() => t, () => {});
    let release!: () => void;
    const id = jobs.start("bouncer", () => new Promise<string>((r) => { release = () => r("done"); }))!;
    expect(jobs.busy("bouncer")).toBe(true);
    expect(jobs.busy("brewmaster")).toBe(false);
    expect(jobs.get(id)).toEqual({ id, state: "running" });
    release();
    await Bun.sleep(0);
    expect(jobs.get(id)).toEqual({ id, state: "done", result: "done" });
    const bad = jobs.start("bouncer", async () => { throw new AiError("over_cap", "Limit reached."); })!;
    await Bun.sleep(0);
    expect(jobs.get(bad)).toEqual({ id: bad, state: "failed", error: { kind: "over_cap", message: "Limit reached." } });
    t = 16 * 60_000;
    jobs.start("bouncer", async () => 1);
    expect(jobs.get(id)).toBeNull();
    expect(jobs.get("nope")).toBeNull();
  });

  test("R02: start refuses a second job for a busy feature itself; a run that throws at once fails its job", async () => {
    const jobs = new AiJobs(() => 0, () => {});
    const first = jobs.start("brewmaster", () => new Promise(() => {}));
    expect(first).not.toBeNull();
    expect(jobs.start("brewmaster", async () => 1)).toBeNull();
    expect(jobs.start("bouncer", async () => 1)).not.toBeNull();   // another feature may run
    const logged: string[] = [];
    const j2 = new AiJobs(() => 0, (m) => logged.push(m));
    const bad = j2.start("bouncer", () => { throw new Error("boom"); });
    await Bun.sleep(0);
    expect(j2.get(bad!)).toMatchObject({ state: "failed", error: { kind: "server_error" } });
    expect(j2.busy("bouncer")).toBe(false);
    expect(logged[0]).toContain("boom");
  });

  test("R06: a finished job expires after 15 minutes even if no other job starts", async () => {
    let t = 0;
    const jobs = new AiJobs(() => t, () => {});
    const done = jobs.start("bouncer", async () => "ok")!;
    const failed = jobs.start("brewmaster", async () => { throw new AiError("over_cap", "x"); })!;
    await Bun.sleep(0);
    t = 15 * 60_000;
    expect(jobs.get(done)).toMatchObject({ state: "done" });   // exactly at the limit: still kept
    expect(jobs.get(failed)).toMatchObject({ state: "failed" });
    t = 15 * 60_000 + 1;
    expect(jobs.get(done)).toBeNull();
    expect(jobs.get(failed)).toBeNull();
    const live = jobs.start("bouncer", () => new Promise(() => {}))!;
    t += 60 * 60_000;
    expect(jobs.get(live)).toEqual({ id: live, state: "running" });   // running jobs never expire
  });
});

// ---------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------

async function aiOn(s: TestServer, cookie: string, features: { bouncer?: boolean; brewmaster?: boolean } = { bouncer: true, brewmaster: true }) {
  const venue = await (await s.fetch("/api/venue", { cookie })).json();
  venue.ai = { enabled: true, features: { brewmaster: !!features.brewmaster, bouncer: !!features.bouncer, ref: false, regular: false }, monthlyCapUsd: 5 };
  const res = await s.fetch("/api/venue", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify(venue) });
  expect(res.status).toBe(200);
}

const post = (s: TestServer, cookie: string, url: string, body: unknown) =>
  s.fetch(url, { method: "POST", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function result<T>(s: TestServer, cookie: string, res: Response): Promise<{ state: string; result?: T; error?: { kind: string; message: string } }> {
  expect(res.status).toBe(200);
  const { job } = await res.json();
  for (let i = 0; i < 200; i++) {
    const j = await (await s.fetch(`/api/ai/jobs/${job}`, { cookie })).json();
    if (j.state !== "running") return j;
    await Bun.sleep(5);
  }
  throw new Error("the job never finished");
}

const BREW = { quizTitle: "Friday", roundTitle: "80s music", count: 3, types: ["text", "choice"], difficulty: "medium", familyFriendly: true, avoid: ["Who sang Thriller?"] };
const brewed = (o: Record<string, unknown>) => ({ accepted: [], options: [], correctOption: -1, value: "", precision: "", note: "", ...o });

describe("routes", () => {
  test("host only", async () => {
    const s = await startTestServer({ ai: { provider: new FakeAi() } });
    try {
      expect((await s.fetch("/api/ai/builder")).status).toBe(401);
      expect((await s.fetch("/api/ai/bouncer", { method: "POST", body: "{}" })).status).toBe(401);
      expect((await s.fetch("/api/ai/brewmaster", { method: "POST", body: "{}" })).status).toBe(401);
      expect((await s.fetch("/api/ai/jobs/x")).status).toBe(401);
    } finally { await s.stop(); }
  });

  test("greyed out with one line saying why: no key, AI off, the feature off; nothing is sent", async () => {
    const none = await startTestServer();
    try {
      const cookie = await none.signIn();
      const st = await (await none.fetch("/api/ai/builder", { cookie })).json();
      expect(st.bouncer).toEqual({ ok: false, why: expect.stringContaining("needs a key") });
      const res = await post(none, cookie, "/api/ai/bouncer", { questions: QS });
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("ai_off");
    } finally { await none.stop(); }

    const fake = new FakeAi();
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      expect((await (await s.fetch("/api/ai/builder", { cookie })).json()).brewmaster.why).toContain("AI help is off");
      await aiOn(s, cookie, { bouncer: true });
      const st = await (await s.fetch("/api/ai/builder", { cookie })).json();
      expect(st).toEqual({ bouncer: { ok: true, why: "" }, brewmaster: { ok: false, why: "Brewmaster is off. Turn it on in Venue settings, AI help." } });
      expect((await post(s, cookie, "/api/ai/brewmaster", BREW)).status).toBe(409);
      expect(fake.calls).toHaveLength(0);
      expect((await s.fetch("/api/ai/jobs/nope", { cookie })).status).toBe(404);
    } finally { await s.stop(); }
  });

  test("Bouncer: a check with web search and structured findings, counted under Bouncer", async () => {
    const fake = new FakeAi().reply({ json: { findings: [raw({ questionId: "q-bbbbbbbb", kind: "wrong_answer", message: "It's Canberra.", correctOption: 1, sourceUrl: "https://example.org/canberra", sourceTitle: "Canberra" })] }, usage: { inputTokens: 2000, outputTokens: 500, webSearches: 2 }, sources: ["https://example.org/canberra/", "https://example.org/sydney"] });
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      await aiOn(s, cookie);
      expect((await post(s, cookie, "/api/ai/bouncer", { questions: [] })).status).toBe(400);
      const job = await result<BouncerResult>(s, cookie, await post(s, cookie, "/api/ai/bouncer", { quizTitle: "Friday", roundTitle: "Geography", questions: QS }));
      expect(job.state).toBe("done");
      expect(job.result!.checked).toBe(4);
      expect(job.result!.findings).toEqual([{ id: "f1", questionId: "q-bbbbbbbb", kind: "wrong_answer", message: "It's Canberra.", source: { title: "Canberra", url: "https://example.org/canberra" },
        fix: { type: "answer", answer: { type: "choice", options: ["Sydney", "Canberra", "Melbourne"], correct: 1 } } }]);
      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]!.model).toBe("claude-sonnet-5-5");
      expect(fake.calls[0]!.webSearch).toEqual({ maxUses: 4 });
      expect(fake.calls[0]!.jsonShape).toBeDefined();
      const spend = (await (await s.fetch("/api/ai", { cookie })).json()).spend;
      expect(spend.byUse.map((u: { use: string }) => u.use)).toEqual(["bouncer"]);
    } finally { await s.stop(); }
  });

  test("Bouncer: one check at a time; a failed call says why", async () => {
    const fake = new FakeAi().reply({ json: { findings: [] }, delayMs: 100 }).fail("over_cap", "This month's AI limit is reached.");
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      await aiOn(s, cookie);
      const first = await post(s, cookie, "/api/ai/bouncer", { questions: QS });
      const second = await post(s, cookie, "/api/ai/bouncer", { questions: QS });
      expect(second.status).toBe(429);
      expect((await result<BouncerResult>(s, cookie, first)).result).toEqual({ checked: 4, findings: [] });
      const failed = await result(s, cookie, await post(s, cookie, "/api/ai/bouncer", { questions: QS }));
      expect(failed).toMatchObject({ state: "failed", error: { kind: "over_cap", message: "This month's AI limit is reached." } });
    } finally { await s.stop(); }
  });

  test("R02: two requests whose bodies arrive together start one job, not two", async () => {
    const fake = new FakeAi().reply({ json: { findings: [] }, delayMs: 300 }).reply({ json: { findings: [] } });
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      await aiOn(s, cookie);
      const gates: (() => void)[] = [];
      const slow = () => {
        const bytes = new TextEncoder().encode(JSON.stringify({ questions: QS }));
        let sent = false;
        return new ReadableStream<Uint8Array>({
          async pull(c) {
            if (sent) { c.close(); return; }
            await new Promise<void>((r) => gates.push(r));   // both handlers are waiting on their bodies
            c.enqueue(bytes);
            sent = true;
          },
        });
      };
      const send = () => s.fetch("/api/ai/bouncer", { method: "POST", cookie, headers: { "Content-Type": "application/json" }, body: slow(), duplex: "half" } as RequestInit);
      const a = send();
      const b = send();
      for (let i = 0; i < 100 && gates.length < 2; i++) await Bun.sleep(10);
      expect(gates.length).toBe(2);
      for (const g of gates) g();
      const statuses = (await Promise.all([a, b])).map((r) => r.status).sort();
      expect(statuses).toEqual([200, 429]);
      await Bun.sleep(20);
      expect(fake.calls).toHaveLength(1);
    } finally { await s.stop(); }
  });

  test("Brewmaster: writes, drops repeats and broken questions, then Bouncer checks them, all under Brewmaster", async () => {
    const fake = new FakeAi()
      .reply({ json: { questions: [
        brewed({ text: "Who sang Thriller?", type: "text", accepted: ["Michael Jackson"] }),                 // in avoid
        brewed({ text: "Which band sang Rio?", type: "text", accepted: ["Duran Duran"] }),
        brewed({ text: "Which year was Live Aid?", type: "number", value: "1985" }),                        // not a type asked for
        brewed({ text: "Who had a hit with Wake Me Up Before You Go-Go?", type: "choice", options: ["Wham!", "ABC", "a-ha"], correctOption: 0 }),
        brewed({ text: "Which band sang Rio?", type: "text", accepted: ["Duran Duran"] }),                 // repeated
      ] } })
      .reply({ json: { questions: [] } })   // UI-83: still short, so one more brew (this one finds nothing new)
      .reply({ json: { findings: [] } });
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      await aiOn(s, cookie, { brewmaster: true });   // Bouncer's own switch off: the check still runs, as part of the brew
      const job = await result<BrewResult>(s, cookie, await post(s, cookie, "/api/ai/brewmaster", BREW));
      expect(job.state).toBe("done");
      const r = job.result!;
      expect(r.dropped).toBe(3);
      expect(r.candidates.map((c) => c.question.text)).toEqual(["Which band sang Rio?", "Who had a hit with Wake Me Up Before You Go-Go?"]);
      expect(r.candidates.every((c) => /^q-[a-z0-9]{8}$/.test(c.question.id))).toBe(true);
      expect(r.candidates.map((c) => c.check.state)).toEqual(["ok", "ok"]);
      expect(fake.calls).toHaveLength(3);
      expect(fake.calls[0]!.webSearch).toBeUndefined();
      expect(fake.calls[0]!.prompt).toContain("Who sang Thriller?");
      expect(fake.calls[0]!.prompt).toContain(`Write ${brewAsk(3)} questions`);
      expect(fake.calls[1]!.prompt).toContain("Write 2 questions");   // the one missing, plus a spare
      expect(fake.calls[1]!.prompt).toContain("Which band sang Rio?");   // kept ones are not repeated
      expect(fake.calls[2]!.webSearch).toBeDefined();
      expect(fake.calls[2]!.prompt).toContain("Which band sang Rio?");
      const spend = (await (await s.fetch("/api/ai", { cookie })).json()).spend;
      expect(spend.byUse).toEqual([expect.objectContaining({ use: "brewmaster", calls: 3 })]);
    } finally { await s.stop(); }
  });

  test("Brewmaster: ⚠ with Bouncer's reason; a failed check still returns the questions, marked not checked", async () => {
    const q = brewed({ text: "Who is the current Wimbledon champion?", type: "text", accepted: ["Someone"] });
    const fake = new FakeAi().reply({ json: { questions: [q] } });
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      await aiOn(s, cookie);
      // The check's question id is made by the server, so answer the check from the call it gets.
      const realAsk = fake.ask.bind(fake);
      fake.ask = async (call) => {
        if (call.webSearch) {
          const id = /"id": "(q-[a-z0-9]{8})"/.exec(call.prompt)![1];
          return { text: "", json: { findings: [raw({ questionId: id, kind: "out_of_date", message: "Changes every July.", sourceUrl: "https://example.org/w" })] }, usage: { inputTokens: 1, outputTokens: 1, webSearches: 1 }, model: call.model };
        }
        return realAsk(call);
      };
      const one = await result<BrewResult>(s, cookie, await post(s, cookie, "/api/ai/brewmaster", { ...BREW, count: 1 }));
      expect(one.result!.candidates[0]!.check).toEqual({ state: "warn", message: "Changes every July.", source: { title: "example.org", url: "https://example.org/w" } });

      fake.ask = realAsk;
      fake.reply({ json: { questions: [q] } }).fail("timeout", "No answer in time.");
      const unchecked = await result<BrewResult>(s, cookie, await post(s, cookie, "/api/ai/brewmaster", { ...BREW, count: 1 }));
      expect(unchecked.result!.candidates[0]!.check).toEqual({ state: "unchecked", message: "Not checked: No answer in time.", source: null });

      fake.reply({ json: { questions: [brewed({ text: "Q?", type: "number", value: "1" })] } });
      const none = await result(s, cookie, await post(s, cookie, "/api/ai/brewmaster", { ...BREW, count: 1 }));
      expect(none).toMatchObject({ state: "failed", error: { kind: "bad_reply" } });
    } finally { await s.stop(); }
  });
});

// ---------------------------------------------------------------------------
// The builder's side (no DOM needed)
// ---------------------------------------------------------------------------

describe("builder: Apply and the review list", async () => {
  const { applyFix, fixLine } = await import("../../public/host/build/checker.js");
  const { createReviewList, passedCheck, reviewMemory } = await import("../../public/host/build/review-list.js");
  const snapOf = (q: DraftQuestion) => ({ text: q.text, answer: JSON.stringify(q.answer) });
  const finding = (fix: unknown) => ({ id: "f1", questionId: "q-aaaaaaaa", kind: "spelling" as const, message: "m", source: null, fix: fix as never });

  test("Apply changes only what the fix names, and refuses when that part was edited since the check", () => {
    const q = structuredClone(QS[1]!);
    const snap = snapOf(q);
    expect(applyFix(q, finding({ type: "text", text: "What is the capital of Australia?" }), snap)).toBe("");
    expect(q.text).toBe("What is the capital of Australia?");
    expect(q.answer).toEqual(QS[1]!.answer);
    // The text changed since the check: a second text fix is refused.
    expect(applyFix(q, finding({ type: "text", text: "Other" }), snap)).toContain("edited since the check");
    expect(applyFix(q, finding({ type: "answer", answer: { type: "choice", options: ["Sydney", "Canberra", "Melbourne"], correct: 1 } }), snap)).toBe("");
    expect(q.answer).toEqual({ type: "choice", options: ["Sydney", "Canberra", "Melbourne"], correct: 1 });
    (q.answer as { correct: number }).correct = 2;
    expect(applyFix(q, finding({ type: "answer", answer: { type: "choice", options: ["a", "b"], correct: 0 } }), snap)).toContain("edited since the check");
  });

  test("Apply adds accepted answers once, and keeps the host's", () => {
    const q = text("q-aaaaaaaa", "Q?", ["Kennedy", ""]);
    expect(applyFix(q, finding({ type: "accept", add: ["JFK", "kennedy"] }), snapOf(q))).toBe("");
    expect(q.answer).toEqual({ type: "text", accepted: ["Kennedy", "JFK"] });
    const c = structuredClone(QS[1]!);
    expect(applyFix(c, finding({ type: "accept", add: ["JFK"] }), snapOf(c))).toContain("no longer has a typed answer");
  });

  test("what Apply would do, in one line", () => {
    expect(fixLine(finding({ type: "text", text: "Fixed?" }))).toBe("Change the question to: “Fixed?”");
    expect(fixLine(finding({ type: "accept", add: ["JFK", "Jack"] }))).toBe("Also accept: JFK, Jack");
    expect(fixLine(finding({ type: "answer", answer: { type: "choice", options: ["Sydney", "Canberra"], correct: 1 } }))).toBe("Change the answer to: B. Canberra");
    expect(fixLine(finding({ type: "answer", answer: { type: "number", value: 15 } }))).toBe("Change the answer to: 15");
    expect(fixLine(finding(null))).toBe("");
  });

  test("a review list with a memory shows the same candidates and ticks after the editor is rebuilt", () => {
    const mem = reviewMemory();
    const one = createReviewList({ label: "x", memory: mem });
    const c = (key: string) => ({ key, question: text(`q-${key.padEnd(8, "0")}`, key, ["a"]), meta: "", check: { state: "ok" as const, message: "", source: null } });
    one.set([c("a"), c("b"), c("c")]);
    one.tickAll(true);
    const two = createReviewList({ label: "x", memory: mem });
    expect(two.state.items.map((x: { key: string }) => x.key)).toEqual(["a", "b", "c"]);
    expect(two.state.count).toBe(3);
    expect(two.kept().map((x: { key: string }) => x.key)).toEqual(["a", "b", "c"]);
    one.replaceUnkept([c("d")]);   // nothing unticked: d is added at the end
    two.reload();
    expect(two.state.items.map((x: { key: string }) => x.key)).toEqual(["a", "b", "c", "d"]);
  });

  test("UI-86: brewed questions Bouncer passed start ticked; ⚠ and not checked start unticked; the host can change any", () => {
    const c = (key: string, state: "ok" | "warn" | "unchecked") => ({ key, question: text(`q-${key.padEnd(8, "0")}`, key, ["a"]), meta: "", check: { state, message: "", source: null } });
    const list = createReviewList({ label: "x" });
    list.set([c("a", "ok"), c("b", "warn"), c("c", "ok"), c("d", "unchecked")], passedCheck);
    expect(list.state.count).toBe(2);
    expect(list.kept().map((x: { key: string }) => x.key)).toEqual(["a", "c"]);
    // Brew again replaces the unticked ones; new ✓ ones start ticked, the ticked ones stay.
    list.replaceUnkept([c("e", "ok"), c("f", "warn")], passedCheck);
    expect(list.state.items.map((x: { key: string }) => x.key)).toEqual(["a", "e", "c", "f"]);
    expect(list.kept().map((x: { key: string }) => x.key)).toEqual(["a", "e", "c"]);
    list.tickAll(false);
    expect(list.state.count).toBe(0);
    // Open Trivia DB's import keeps starting with nothing ticked.
    list.set([c("g", "ok")]);
    expect(list.state.count).toBe(0);
  });
});
