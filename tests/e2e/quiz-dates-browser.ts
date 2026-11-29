// Quiz dates and "Last run" in the Quizzes library (Cas, 2026-11-29), in a real browser against
// the real server process. A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/quiz-dates-browser.ts [outDir]
//
// - The builder's Settings tab sets and clears a quiz's planned date, and it is saved.
// - The library shows each quiz's date and when it was last run (a night that reached Quiz Start).
// - The Any date / Upcoming / Past filter: Upcoming is today or later, soonest first; Past is a
//   gone date, or no date but run before, most recent first. It works with the ready filter.
// - At phone width the date and last run sit under the title instead of in their own columns.
// - Run night, Open a night: today's quiz is picked first and each quiz shows its date; picking
//   a quiz planned for another day says so.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/quiz-dates-browser");
const PORT = 24000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

/** A local date `days` from today, "YYYY-MM-DD". */
const dayFrom = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const quiz = (id: string, title: string, date?: string): QuizFile => ({
  format: QUIZ_FORMAT, id, title, ...(date ? { date } : {}), updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: `r-${id.replace(/-/g, "").slice(0, 8).padEnd(8, "0")}`, title: "Round 1", questions: [
    { id: `q-${id.replace(/-/g, "").slice(0, 8).padEnd(8, "0")}`, text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
  ] }],
  suddenDeath: [],
});

/** Waits until the builder's autosave has written `want` as the quiz's date. */
async function savedDate(ctx: { request: { get(url: string): Promise<{ json(): Promise<any> }> } }, id: string, want: string | undefined) {
  const until = Date.now() + 8000;
  for (;;) {
    const got = (await (await ctx.request.get(`${PUBLIC}/api/quizzes/${id}`)).json()).quiz.date;
    if (got === want) return;
    if (Date.now() > until) throw new Error(`quiz ${id}: date is ${got}, expected ${want}`);
    await Bun.sleep(250);
  }
}

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-quiz-dates-");
  writeQuiz(dataDir, quiz("next-week", "Next Week", dayFrom(7)));
  writeQuiz(dataDir, quiz("tonight", "Tonight", dayFrom(0)));
  writeQuiz(dataDir, quiz("last-month", "Last Month", dayFrom(-30)));
  writeQuiz(dataDir, quiz("run-before", "Run Before"));
  writeQuiz(dataDir, quiz("fresh", "Fresh"));
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  // Two nights that reached Quiz Start with "Run Before", one that never started (does not count).
  const db = new Database(join(dataDir, "lockin.db"));
  const add = (id: string, quizId: string, startedAt: number | null) => db.run(
    "INSERT INTO nights (id, quiz_id, quiz_title, quiz_snapshot, room_code, status, opened_at, started_at, state) VALUES (?, ?, 'T', '{}', 'BCDF', 'ended', 0, ?, '{}')",
    [id, quizId, startedAt]);
  add("n-dates-1", "run-before", Date.now() - 20 * 86400000);
  add("n-dates-2", "run-before", Date.now() - 3 * 86400000);
  add("n-dates-3", "fresh", null);
  db.close();

  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [cname, cvalue] = night.cookie.split("=");
    await ctx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);

    // The builder: set a date on "Fresh", then clear it again on "Tonight".
    const b = await ctx.newPage();
    watch("builder", b);
    await b.goto(`${PUBLIC}/host/build?quiz=fresh`);
    await b.waitForSelector("[role=tab]", { timeout: 5000 });
    await b.click('[role=tab]:has-text("Settings")');
    await b.waitForSelector("#quiz-date", { timeout: 5000 });
    const clearHiddenBefore = await b.locator('button:has-text("Clear date")').isHidden();
    await b.fill("#quiz-date", dayFrom(14));
    await savedDate(ctx, "fresh", dayFrom(14));
    const clearShown = await b.locator('button:has-text("Clear date")').isVisible();
    await b.screenshot({ path: join(OUT, "01-builder-date.png") });
    check(clearHiddenBefore && clearShown, `builder saves a typed date; "Clear date" shows only with a date (${clearHiddenBefore}, ${clearShown})`);

    await b.goto(`${PUBLIC}/host/build?quiz=tonight`);
    await b.waitForSelector("[role=tab]", { timeout: 5000 });
    await b.click('[role=tab]:has-text("Settings")');
    await b.waitForSelector("#quiz-date", { timeout: 5000 });
    await b.click('button:has-text("Clear date")');
    await savedDate(ctx, "tonight", undefined);
    check(await b.inputValue("#quiz-date") === "", "Clear date removes the date from the quiz file");
    // put it back for the library checks
    await b.fill("#quiz-date", dayFrom(0));
    await savedDate(ctx, "tonight", dayFrom(0));
    await b.close();

    // The library
    const lib = await ctx.newPage();
    watch("library", lib);
    await lib.goto(`${PUBLIC}/host/build`);
    await lib.waitForSelector("#lib-search", { timeout: 5000 });
    const rows = () => lib.evaluate(() => [...document.querySelectorAll<HTMLElement>(".lib tbody tr")].filter((r) => !r.hidden).map((r) => ({
      title: r.querySelector(".lib-name a")?.textContent?.trim() ?? "",
      date: r.querySelector("td.lib-date")?.textContent?.trim() ?? "",
      last: r.querySelector("td.lib-last")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
    })));
    const byTitle = Object.fromEntries((await rows()).map((r) => [r.title, r]));
    check(byTitle["Tonight"]?.date === "Today", `Tonight's date reads "${byTitle["Tonight"]?.date}"`);
    check(byTitle["Run Before"]?.date === "No date" && /· 2 nights$/.test(byTitle["Run Before"]?.last ?? ""), `Run Before: "${byTitle["Run Before"]?.date}", last run "${byTitle["Run Before"]?.last}"`);
    check(byTitle["Fresh"]?.last === "Never", `a night that never started is not a run: "${byTitle["Fresh"]?.last}"`);
    await lib.screenshot({ path: join(OUT, "02-library-any-date.png") });

    await lib.click('.lib-tools [role=radio]:has-text("Upcoming")');
    const upcoming = (await rows()).map((r) => r.title).join(", ");
    await lib.screenshot({ path: join(OUT, "03-library-upcoming.png") });
    await lib.click('.lib-tools [role=radio]:has-text("Past")');
    const past = (await rows()).map((r) => r.title).join(", ");
    await lib.screenshot({ path: join(OUT, "04-library-past.png") });
    check(upcoming === "Tonight, Next Week, Fresh", `Upcoming, soonest first: ${upcoming}`);
    check(past === "Run Before, Last Month", `Past, most recent first: ${past}`);

    await lib.click('.lib-tools [role=radio]:has-text("Needs work")');
    await lib.waitForFunction(() => !(document.querySelector(".lib-none") as HTMLElement).hidden, null, { timeout: 3000 }).catch(() => {});
    const none = await lib.evaluate(() => !(document.querySelector(".lib-none") as HTMLElement).hidden);
    await lib.click('.lib-none button');
    const all = (await rows()).length;
    check(none && all === 5, `Past + Needs work shows "No quizzes match" (${none}); Show all brings back all 5 (${all})`);

    // Run night, Open a night
    const run = await ctx.newPage();
    watch("run night", run);
    await run.goto(`${PUBLIC}/host/run`);
    await run.waitForFunction(() => !!document.querySelector(".quiz-pick .q-title")?.textContent, null, { timeout: 5000 });
    const picked = await run.evaluate(() => document.querySelector(".quiz-opt.on .q-title")?.textContent?.trim() ?? "");
    const tonightLine = await run.evaluate(() => [...document.querySelectorAll(".quiz-opt")].find((l) => l.querySelector(".q-title")?.textContent?.trim() === "Tonight")?.querySelector(".muted.s")?.textContent ?? "");
    const noteBefore = await run.locator(".date-note").isHidden();
    await run.click('.quiz-opt:has-text("Next Week")');
    const note = await run.locator(".date-note").textContent();
    await run.screenshot({ path: join(OUT, "06-open-night.png") });
    check(picked === "Tonight" && /· Today$/.test(tonightLine) && noteBefore, `Open a night picks today's quiz ("${picked}", "${tonightLine}", no note: ${noteBefore})`);
    check(/planned for .+, not today/.test(note ?? ""), `picking another day's quiz says so: "${note}"`);
    await run.close();

    // Phone width: the columns fold into the line under the title.
    await lib.setViewportSize({ width: 390, height: 844 });
    const small = await lib.evaluate(() => {
      const r = [...document.querySelectorAll<HTMLElement>(".lib tbody tr")].find((x) => x.querySelector(".lib-name a")?.textContent?.trim() === "Run Before")!;
      return { col: getComputedStyle(r.querySelector("td.lib-date")!).display, line: (r.querySelector(".lib-small") as HTMLElement).innerText, scroll: document.documentElement.scrollWidth };
    });
    await lib.screenshot({ path: join(OUT, "05-library-phone.png") });
    check(small.col === "none" && /^Last run /.test(small.line), `phone: date column hidden (${small.col}), line under the title "${small.line}"`);
    await lib.close();
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`quiz dates browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`quiz dates browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
