// Demo quizzes (Cas, 2026-11-30): the shipped files, what the Full tour covers, and the
// library's "Add demo quizzes" route. The engine plays both in tests/night/demos.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkDraft } from "../../src/server/quizzes/draft.ts";
import { DEMOS, DEMO_DIR, readDemo } from "../../src/server/quizzes/demos.ts";
import { mediaExtension } from "../../src/server/quizzes/store.ts";
import { diskSource, REPO_ROOT } from "../../src/server/static.ts";
import { MEDIA_RULES, validateQuiz, type QuizFile } from "../../src/shared/formats.ts";
import { embeddedPaths } from "../../scripts/build.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";

const shipped = (id: string) => JSON.parse(readFileSync(join(REPO_ROOT, DEMO_DIR, id, "quiz.json"), "utf8"));
const questionsOf = (q: QuizFile) => [...q.rounds.flatMap((r) => r.questions), ...q.suddenDeath];

describe("the shipped demo files", () => {
  test("each demo is a ready quiz in the current format, with every media file present, of the right type and small", async () => {
    for (const id of DEMOS) {
      const raw = shipped(id);
      const v = validateQuiz(raw, { folderId: id, mediaExists: (f) => existsSync(join(REPO_ROOT, DEMO_DIR, id, "media", f)) });
      if (!v.ok) throw new Error(`${id}: ${JSON.stringify(v.problems)}`);
      expect(checkDraft(raw).ok).toBe(true);
      const { media } = await readDemo(diskSource(), id);
      for (const q of questionsOf(v.quiz)) {
        if (!q.media) continue;
        const bytes = media.get(q.media.file)!;
        expect(mediaExtension(q.media.kind, bytes)).toBe(q.media.file.split(".").pop()!);
        expect(bytes.length).toBeLessThan(Math.min(MEDIA_RULES[q.media.kind].maxBytes, 200 * 1024));
        expect(q.media.alt).toBeTruthy();
      }
    }
  });

  test("the compiled binary carries every demo file", () => {
    const embedded = new Set(embeddedPaths());
    for (const id of DEMOS) {
      expect(embedded.has(`${DEMO_DIR}/${id}/quiz.json`)).toBe(true);
      for (const q of questionsOf(shipped(id))) if (q.media) expect(embedded.has(`${DEMO_DIR}/${id}/media/${q.media.file}`)).toBe(true);
    }
  });

  test("the Quick demo stays quick: 2 rounds, basic answer types, no media", () => {
    const q: QuizFile = shipped("quick-demo");
    expect(q.rounds.length).toBe(2);
    const types = new Set(q.rounds.flatMap((r) => r.questions.map((x) => x.answer.type)));
    expect([...types].sort()).toEqual(["choice", "number", "text"]);
    expect(questionsOf(q).some((x) => x.media)).toBe(false);
  });

  test("the Full tour uses every feature a quiz file can hold", () => {
    const q: QuizFile = shipped("full-tour");
    const qs = q.rounds.flatMap((r) => r.questions);
    const answers = qs.map((x) => x.answer);
    for (const t of ["text", "choice", "number", "closest", "datetime"]) expect(answers.some((a) => a.type === t)).toBe(true);
    for (const p of ["year", "date", "time"]) expect(answers.some((a) => a.type === "datetime" && a.precision === p)).toBe(true);
    for (const sc of ["exact", "closest"]) expect(answers.some((a) => a.type === "datetime" && a.scoring === sc)).toBe(true);
    expect(answers.some((a) => a.type === "choice" && a.options.length === 2)).toBe(true);
    expect(answers.some((a) => a.type === "choice" && a.options.length === 6)).toBe(true);
    expect(answers.some((a) => a.type === "text" && a.accepted.length > 1)).toBe(true);
    for (const k of ["image", "audio", "video"]) expect(qs.some((x) => x.media?.kind === k)).toBe(true);
    expect(qs.some((x) => (x.points ?? 1) > 1)).toBe(true);
    expect(qs.some((x) => x.timerSeconds !== undefined)).toBe(true);
    expect(qs.some((x) => x.note)).toBe(true);
    expect(q.settings.joker).toBe(true);
    expect(typeof q.settings.halftimeAfterRound).toBe("number");
    expect(q.date).toBeDefined();
    expect(q.suddenDeath.length).toBeGreaterThanOrEqual(2);
    expect(q.suddenDeath.some((x) => x.media?.kind === "image")).toBe(true);
    expect(new Set(q.suddenDeath.map((x) => x.answer.type)).size).toBeGreaterThanOrEqual(2);
  });
});

describe("Add demo quizzes (POST /api/quizzes/demos)", () => {
  let s: TestServer;
  let cookie: string;
  beforeAll(async () => {
    s = await startTestServer();
    cookie = await s.signIn();
  });
  afterAll(async () => { await s.stop(); });
  const add = (body: unknown, withCookie = true) => s.fetch("/api/quizzes/demos", {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, cookie: withCookie ? cookie : undefined,
  });

  test("needs a host session", async () => {
    expect((await add({ demos: ["quick-demo"] }, false)).status).toBe(401);
  });

  test("only known demos", async () => {
    for (const body of [{}, { demos: [] }, { demos: ["nope"] }, { demos: ["../quick-demo"] }, { demos: "quick-demo" }]) {
      expect((await add(body)).status).toBe(400);
    }
  });

  test("adds both demos as ready, editable quizzes with their media; the Full tour is dated the QM's today", async () => {
    const res = await add({ demos: ["quick-demo", "full-tour"], today: "2026-12-01" });
    expect(res.status).toBe(200);
    const { quizzes } = await res.json();
    expect(quizzes.map((x: QuizFile) => [x.id, x.title, x.date])).toEqual([
      ["quick-demo", "Quick demo", undefined], ["full-tour-of-lock-in", "Full tour of Lock-In", "2026-12-01"],
    ]);
    const list = await (await s.fetch("/api/quizzes", { cookie })).json();
    for (const id of ["quick-demo", "full-tour-of-lock-in"]) expect(list.quizzes.find((x: { id: string }) => x.id === id).ready).toBe(true);
    // The media is served to the builder like any upload, and the quiz opens in the builder.
    const pic = await s.fetch("/media/quiz/full-tour-of-lock-in/flag.png", { cookie });
    expect(pic.status).toBe(200);
    expect(pic.headers.get("content-type")).toBe("image/png");
    const opened = await (await s.fetch("/api/quizzes/full-tour-of-lock-in", { cookie })).json();
    expect(opened.ready).toBe(true);
    // A builder save keeps the demo's media (they are not builder-made names, so never swept).
    const saved = await s.fetch("/api/quizzes/full-tour-of-lock-in", {
      method: "PUT", cookie, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quiz: { ...opened.quiz, title: "My tour" }, baseUpdatedAt: opened.quiz.updatedAt }),
    });
    expect(saved.status).toBe(200);
    expect((await saved.json()).ready).toBe(true);
    expect(statSync(join(s.dataDir, "quizzes", "full-tour-of-lock-in", "media", "shapes.mp4")).size).toBeGreaterThan(0);
  });

  test("adding again makes another copy; without a good today the date is dropped", async () => {
    const res = await add({ demos: ["full-tour"], today: "not a date" });
    const { quizzes } = await res.json();
    expect(quizzes[0].id).toBe("full-tour-of-lock-in-2");
    expect(quizzes[0].date).toBeUndefined();
  });
});
