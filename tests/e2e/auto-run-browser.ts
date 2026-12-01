// Auto-run (Cas, 2026-12-01) in a real browser against the real server process. A Playwright
// check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/auto-run-browser.ts [outDir]
//
// Venue settings > Quiz defaults and a quiz's Settings tab show the auto-run fields (Answers card, and the sudden-death timer under Ties) and
// save both settings. On Run night the timer starts when a question shows, the console counts
// down to the next question after a lock with a Hold button, and the night menu's "Auto-run
// tonight" switches it off.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/auto-run-browser");
const PORT = 28000 + Math.floor(Math.random() * 1500);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "auto", title: "Auto-run Quiz", updatedAt: "2026-12-01T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, timerSeconds: 30, autoStartTimer: true, autoNextSeconds: 4, autoStartAtPlanned: true },
  rounds: [{ id: "r-au000000", title: "Music", questions: [
    { id: "q-au100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
    { id: "q-au200000", text: "Who sang Purple Rain?", answer: { type: "text", accepted: ["Prince"] } },
    { id: "q-au300000", text: "Which city do the Beatles come from?", answer: { type: "text", accepted: ["Liverpool"] } },
  ] }],
  suddenDeath: [],
};
const plain: QuizFile = { ...quiz, id: "plain", title: "Plain Quiz", settings: { ...DEFAULT_QUIZ_SETTINGS } };

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-auto-run-");
  writeQuiz(dataDir, quiz);
  writeQuiz(dataDir, plain);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const visible = (p: Page, sel: string) => p.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.offsetParent !== null).map((e) => e.textContent?.trim() ?? "").join(" | "), sel);
  const api = async (path: string) => (await fetch(`${PUBLIC}${path}`, { headers: { cookie: night.cookie } })).json() as Promise<any>;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    const [cname, cvalue] = night.cookie.split("=");
    await ctx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await ctx.newPage();
    watch("console", host);

    // Venue settings > Quiz defaults: off by default; turn both on and save.
    await host.goto(`${PUBLIC}/host/brand#quizzes`);
    await host.waitForSelector('[aria-label="Start the timer"]', { state: "visible", timeout: 5000 });
    check(!(await host.isVisible("#qd-autonext")), "Quiz defaults: the pause box is hidden while Next question is off");
    await host.click('[aria-label="Start the timer"] >> text=When the question shows');
    await host.click('[aria-label="Next question"] >> text=By itself after a lock');
    await host.fill("#qd-autonext", "7");
    await host.click('[aria-label="Lock early"] >> text=Once every team has answered');
    await host.click('[aria-label="Sudden-death timer"] >> text=When the question is asked');
    await host.click('[aria-label="Start the quiz"] >> text=At the planned start');
    await host.screenshot({ path: join(OUT, "01-quiz-defaults-running-the-night.png"), fullPage: true });
    await host.click('form:visible button[type=submit]');
    await host.waitForFunction(() => !/Not saved yet/.test(document.body.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    const venue = await api("/api/venue");
    check(venue.quizDefaults.settings.lockWhenAllAnswered === true && venue.quizDefaults.settings.suddenDeathAutoTimer === true,
      "the venue file's quiz defaults have Lock early and the sudden-death timer on");
    check(venue.quizDefaults.settings.autoStartAtPlanned === true, "the venue file's quiz defaults start the quiz at the planned start");
    check(venue.quizDefaults.settings.autoStartTimer === true && venue.quizDefaults.settings.autoNextSeconds === 7,
      `the venue file's quiz defaults have both on (${JSON.stringify([venue.quizDefaults.settings.autoStartTimer, venue.quizDefaults.settings.autoNextSeconds])})`);

    // A quiz's Settings tab: switch auto-next on for the plain quiz; it autosaves.
    await host.goto(`${PUBLIC}/host/build?quiz=${plain.id}`);
    await host.click('[role=tab]:has-text("Settings")');
    await host.waitForSelector('[aria-label="Next question"]', { state: "visible", timeout: 5000 });
    await host.click('[aria-label="Start the timer"] >> text=When the question shows');
    await host.click('[aria-label="Next question"] >> text=By itself after a lock');
    await host.waitForSelector("#set-autonext", { state: "visible", timeout: 5000 });
    await host.locator("#set-autonext").scrollIntoViewIfNeeded();
    await host.screenshot({ path: join(OUT, "02-quiz-settings-running-the-night.png") });
    let saved: any = null;
    for (let i = 0; i < 30 && !(saved?.quiz?.settings?.autoNextSeconds > 0); i++) { await Bun.sleep(300); saved = await api(`/api/quizzes/${plain.id}`); }
    check(saved?.quiz?.settings?.autoStartTimer === true && saved?.quiz?.settings?.autoNextSeconds === 5,
      `the quiz file saves both (${JSON.stringify([saved?.quiz?.settings?.autoStartTimer, saved?.quiz?.settings?.autoNextSeconds])})`);

    // Run night with the auto-run quiz.
    await night.cmd("night.open", { quizId: quiz.id, plannedStart: Date.now() + 3_600_000 });
    const code = night.hostView().night!.roomCode;
    await night.join(code, "Quizzards");
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".auto-start:not([hidden])", { timeout: 5000 }).catch(() => {});
    const startNote = await visible(host, ".auto-start");
    check(/starts by itself at \d\d:\d\d, and joining closes then/.test(startNote), `the lobby says "${startNote}"`);
    await host.screenshot({ path: join(OUT, "00-lobby-starts-by-itself.png") });
    await night.cmd("quiz.start");
    await night.cmd("round.start");
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".stage:visible", { timeout: 5000 });
    await host.click('.btn:has-text("Show question 1")');
    await host.waitForFunction(() => /seconds left/.test(document.querySelector(".timer-box")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    check(night.hostView().current?.timer.state === "running", "Show question 1: the timer starts by itself");
    check(/seconds left/.test(await visible(host, ".timer-box")), "the console's countdown runs without Start timer");
    await host.screenshot({ path: join(OUT, "03-run-timer-started.png") });

    await host.click('.timer-btns .btn:has-text("Lock now")');
    await host.waitForSelector(".auto-next:not([hidden])", { timeout: 5000 }).catch(() => {});
    const strip = await visible(host, ".timer-box .auto-next");
    check(/Question 2 shows by itself in \d s/.test(strip), `after Lock now the console says "${strip}"`);
    await host.screenshot({ path: join(OUT, "04-run-next-countdown.png") });
    await host.click('.auto-next .btn:has-text("Hold")');
    await host.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".timer-box .auto-next")].every((e) => e.offsetParent === null), null, { timeout: 5000 }).catch(() => {});
    await Bun.sleep(5_000);
    check(night.hostView().round?.shown === 1, "Hold: question 2 waits for the host");

    await host.click('.btn:has-text("Show question 2")');
    await host.waitForFunction(() => /seconds left/.test(document.querySelector(".timer-box")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    await host.click('.timer-btns .btn:has-text("Lock now")');
    await host.waitForFunction(() => /Question 3/.test(document.querySelector(".question")?.textContent ?? "") || /Liverpool/.test(document.querySelector(".question")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
    check(night.hostView().round?.shown === 3, "after the pause question 3 shows by itself");
    check(night.hostView().current?.timer.state === "running", "and its timer runs");
    await host.screenshot({ path: join(OUT, "05-run-question-3-by-itself.png") });

    // The night menu's switch.
    await host.click(".menu-btn");
    await host.waitForSelector('.night-menu [role=menuitemcheckbox]:has-text("Auto-run tonight")', { state: "visible", timeout: 5000 });
    await host.screenshot({ path: join(OUT, "06-night-menu-auto-run.png") });
    await host.click('.night-menu [role=menuitemcheckbox]:has-text("Auto-run tonight")');
    await host.waitForFunction(() => document.querySelector('.night-menu [role=menuitemcheckbox][aria-checked="false"]') !== null, null, { timeout: 5000 }).catch(() => {});
    await Bun.sleep(300);
    check(night.hostView().auto?.on === false, "Auto-run tonight switches it off");
  } finally {
    await browser.close();
    await night.stop?.();
  }
  console.log(results.join("\n"));
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length} checks passed. Screenshots in ${OUT}`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
