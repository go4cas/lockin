// No timer (Cas, 2026-12-02) in a real browser against the real server process. A Playwright
// check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/no-timer-browser.ts [outDir]
//
// Venue settings > Quiz defaults and a quiz's Settings tab have "Timer: Count down / No timer";
// No timer hides the timer fields and saves. On Run night the console has no timer buttons,
// only Lock now; the display and the phone show no countdown, and the question stays open.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/no-timer-browser");
const PORT = 28000 + Math.floor(Math.random() * 1500);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "untimed", title: "Untimed Quiz", updatedAt: "2026-12-02T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, noTimer: true },
  rounds: [{ id: "r-nt000000", title: "General knowledge", questions: [
    { id: "q-nt100000", text: "Which planet is known as the Red Planet?", answer: { type: "choice", options: ["Venus", "Mars", "Jupiter", "Saturn"], correct: 1 } },
    { id: "q-nt200000", text: "What is the capital of Australia?", timerSeconds: 20, answer: { type: "text", accepted: ["Canberra"] } },
  ] }],
  suddenDeath: [],
};
const plain: QuizFile = { ...quiz, id: "plain", title: "Plain Quiz", settings: { ...DEFAULT_QUIZ_SETTINGS } };

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-no-timer-");
  writeQuiz(dataDir, quiz);
  writeQuiz(dataDir, plain);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch(process.env.LOCKIN_CHROMIUM ? { executablePath: process.env.LOCKIN_CHROMIUM } : {});
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const shown = (p: Page, sel: string) => p.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.offsetParent !== null).map((e) => e.textContent?.trim() ?? "").join(" | "), sel);
  const api = async (path: string) => (await fetch(`${PUBLIC}${path}`, { headers: { cookie: night.cookie } })).json() as Promise<any>;
  const [cname, cvalue] = night.cookie.split("=");
  const cookie = { name: cname!, value: cvalue!, url: PUBLIC };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    await ctx.addCookies([cookie]);
    const host = await ctx.newPage();
    watch("console", host);

    // Run night first (the test clients have no pings, so they must not sit idle): display, phone, console.
    await night.cmd("night.open", { quizId: quiz.id });
    const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await tvCtx.addCookies([cookie]);
    const tv = await tvCtx.newPage();
    watch("display", tv);
    await tv.goto(`${PUBLIC}/display`);
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })).newPage();
    watch("phone", phone);
    await phone.goto(`${PUBLIC}${new URL(night.hostView().night!.joinUrl).pathname}`);
    await phone.fill("#team-name", "Clockless Wonders");
    await phone.click(".ph-foot .btn.primary");
    await phone.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "Clockless Wonders", null, { timeout: 5000 });
    await night.cmd("quiz.start");
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".stage:visible", { timeout: 5000 });
    const intro = await shown(host, ".stage > p.muted");
    check(/each stays open until you lock it/.test(intro), `the round intro says "${intro}"`);
    await night.cmd("round.start");
    await host.click('.btn:has-text("Show question 1")');
    await host.waitForSelector(".timer-off:not([hidden])", { timeout: 5000 }).catch(() => {});
    const box = await shown(host, ".timer-box");
    check(/No timer: the question stays open until you lock it/.test(box), `the console says "${box.slice(0, 80)}"`);
    const btns = await shown(host, ".timer-btns .btn");
    check(btns === "Lock now", `the console's only timer-row button is Lock now ("${btns}")`);
    await host.screenshot({ path: join(OUT, "03-run-no-timer.png") });

    await tv.waitForSelector(".question-main", { timeout: 5000 });
    await Bun.sleep(500);
    check(!(await tv.isVisible(".q-cd")), "the display shows no countdown");
    await tv.screenshot({ path: join(OUT, "04-display-no-timer.png") });
    await phone.waitForSelector(".no-timer:not([hidden])", { timeout: 5000 }).catch(() => {});
    check(/No timer\. Answers lock when the quizmaster says so\./.test(await shown(phone, ".no-timer")), "the phone says there is no timer");
    check(await phone.evaluate(() => [...document.querySelectorAll<HTMLElement>(".cd")].every((e) => e.offsetParent === null)), "the phone shows no countdown");
    await phone.screenshot({ path: join(OUT, "05-phone-no-timer.png") });

    await Bun.sleep(1_500);
    check(night.hostView().current?.status === "open", "the question is still open");
    await host.click('.timer-btns .btn:has-text("Lock now")');
    await host.waitForFunction(() => /Locked/.test(document.querySelector(".timer-box")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    check(night.hostView().current?.status === "locked", "Lock now locks it");
    await host.screenshot({ path: join(OUT, "06-run-locked.png") });

    // Venue settings > Quiz defaults.
    await host.goto(`${PUBLIC}/host/brand#quizzes`);
    await host.waitForSelector('[aria-label="Timer"]', { state: "visible", timeout: 5000 });
    check(await host.isVisible("#qd-timer"), "Quiz defaults: the timer length shows while the timer counts down");
    await host.click('[aria-label="Timer"] >> text=No timer');
    check(!(await host.isVisible("#qd-timer")) && !(await host.isVisible('[aria-label="Start the timer"]')) && !(await host.isVisible('[aria-label="Sudden-death timer"]')),
      "Quiz defaults: No timer hides the timer length, Start the timer and the sudden-death timer");
    check(/When the host locks/.test(await shown(host, '[aria-label="Lock early"]')), "Quiz defaults: Lock early's off choice reads When the host locks");
    await host.locator('[aria-label="Timer"]').scrollIntoViewIfNeeded();
    await host.screenshot({ path: join(OUT, "01-quiz-defaults-no-timer.png") });
    await host.click('form:visible button[type=submit]');
    let venue: any = null;
    for (let i = 0; i < 20 && venue?.quizDefaults?.settings?.noTimer !== true; i++) { await Bun.sleep(250); venue = await api("/api/venue"); }
    check(venue?.quizDefaults?.settings?.noTimer === true, "the venue file's quiz defaults save No timer");

    // A quiz's Settings tab (autosaves).
    await host.goto(`${PUBLIC}/host/build?quiz=${plain.id}`);
    await host.click('[role=tab]:has-text("Settings")');
    await host.waitForSelector('[aria-label="Timer"]', { state: "visible", timeout: 5000 });
    await host.click('[aria-label="Timer"] >> text=No timer');
    check(!(await host.isVisible("#set-timer")) && !(await host.isVisible('[aria-label="Start the timer"]')), "quiz Settings: No timer hides the timer length and Start the timer");
    await host.locator('[aria-label="Timer"]').scrollIntoViewIfNeeded();
    await host.screenshot({ path: join(OUT, "02-quiz-settings-no-timer.png") });
    let saved: any = null;
    for (let i = 0; i < 30 && saved?.quiz?.settings?.noTimer !== true; i++) { await Bun.sleep(300); saved = await api(`/api/quizzes/${plain.id}`); }
    check(saved?.quiz?.settings?.noTimer === true, "the quiz file saves No timer");
    // The question editor has no Timer field.
    await host.click('[role=tab]:has-text("Rounds")');
    await host.click(".q-list a:visible >> nth=0");
    await host.waitForSelector("#q-text", { timeout: 5000 });
    const qTimer = await host.evaluate(() => [...document.querySelectorAll<HTMLElement>('[aria-label="Timer"]')].filter((e) => e.offsetParent !== null).length);
    await host.screenshot({ path: join(OUT, "07-question-no-timer-field.png") });
    check(qTimer === 0, "a question's own Timer field is hidden");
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
