// The display's standings (UI-78, Cas 2026-12-03: "We need vertical margins on the leaderboard lines").
// A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/leaderboard-browser.ts [outDir]
//
// With 2, 8, 14 and 20 teams on a paired display at 1920x1080 and 1280x720: the leaderboard rows
// have a visible gap between them (at least 0.6% of the screen height), and every row ends above
// the footer with nothing pushed off the screen.
// UI-81: a 120-character footer line (the Regular's longest) steps down and wraps to two lines,
// shown in full; a short line stays on one line at full size.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/leaderboard-browser");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const problems: string[] = [];
const results: string[] = [];
const check = (good: boolean, what: string) => { results.push(`${good ? "PASS" : "FAIL"} ${what}`); if (!good) problems.push(what); };

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "board-quiz", title: "Board Quiz", updatedAt: "2026-12-03T10:00:00.000Z", settings: { ...DEFAULT_QUIZ_SETTINGS, maxTeams: 30 },
  rounds: [{ id: "r-lb000000", title: "General", questions: [{ id: "q-lb000000", text: "Capital of France?", answer: { type: "text", accepted: ["Paris"] } }] },
    { id: "r-lb000001", title: "More", questions: [{ id: "q-lb000001", text: "Capital of Spain?", answer: { type: "text", accepted: ["Madrid"] } }] }],
  suddenDeath: [],
};

async function run(teams: number, size: [number, number]) {
  const port = 28000 + Math.floor(Math.random() * 2000);
  const pub = `http://127.0.0.1:${port}`;
  const dir = tempDataDir("lockin-board-");
  writeQuiz(dir, quiz);
  const night = new Night(dir, { port, publicUrl: pub });
  await night.start();
  const browser = await chromium.launch();
  try {
    const hc = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [n, v] = night.cookie.split("=");
    await hc.addCookies([{ name: n!, value: v!, url: pub }]);
    const d = await (await browser.newContext({ viewport: { width: size[0], height: size[1] } })).newPage();
    d.on("pageerror", (e) => problems.push(`display: page error: ${e.message}`));
    await d.goto(`${pub}/display`);
    await d.waitForSelector(".pair-code", { timeout: 5000 });
    const con = await hc.newPage();
    await con.goto(`${pub}/host/run`);
    await con.waitForSelector(".pair-input", { timeout: 5000 });
    await con.fill(".pair-input", (await d.textContent(".pair-code"))!.trim());
    await con.click(".pair-card button[type=submit]");
    await d.waitForFunction(() => !document.querySelector(".pair-code"), null, { timeout: 5000 });

    await ok(night.host, "night.open", { quizId: quiz.id, plannedStart: null });
    const phones = [];
    for (let i = 0; i < teams; i++) phones.push(await night.join(night.hostView().night!.roomCode, `Team number ${i + 1}`));
    await ok(night.host, "quiz.start");
    await ok(night.host, "round.start");
    await ok(night.host, "question.next");
    for (const [i, p] of phones.entries()) await ok(p.c, "answer.submit", { questionId: "q-lb000000", value: { type: "text", text: i % 2 ? "Paris" : "Lyon" } });
    await ok(night.host, "lock");
    await ok(night.host, "round.finish");
    for (const m of night.hostView().marking!.questions) for (const g of m.groups.filter((x) => x.mark === "pending")) {
      await ok(night.host, "mark.group", { questionId: m.question.id, key: g.key, mark: "wrong" });
    }
    await ok(night.host, "leaderboard.show");
    await d.waitForSelector(".lb-row[data-key]", { timeout: 5000 });
    await d.waitForTimeout(7000);   // rows animate in, bottom first
    const m = await d.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>(".lb-row[data-key]")].map((r) => r.getBoundingClientRect()).filter((r) => r.height > 0);
      const foot = document.querySelector<HTMLElement>(".display-foot")!.getBoundingClientRect().top;
      let gap = Infinity;
      for (let i = 1; i < rows.length; i++) {
        const above = rows.filter((r) => Math.abs(r.left - rows[i]!.left) < 2 && r.top < rows[i]!.top).pop();
        if (above) gap = Math.min(gap, rows[i]!.top - above.bottom);
      }
      return { n: rows.length, gap: gap === Infinity ? 0 : gap / innerHeight, bottom: Math.max(...rows.map((r) => r.bottom)), foot, scroll: document.documentElement.scrollHeight <= innerHeight };
    });
    await d.screenshot({ path: join(OUT, `${teams}-teams-${size[0]}.png`) });
    check(m.n === teams && m.gap >= 0.006 && m.bottom <= m.foot + 1 && m.scroll,
      `${teams} teams at ${size[0]}x${size[1]}: ${m.n} rows, smallest gap ${(m.gap * 100).toFixed(2)}% of the height, last row ends ${Math.round(m.bottom)} / footer ${Math.round(m.foot)}`);
  } finally {
    await browser.close();
    await night.stop();
  }
}

const LONG = "The Quizzly Bears are one point up with the final round to come, and the Wise Quackers are right behind them, wings out!";

async function voice(size: [number, number]) {
  const port = 28000 + Math.floor(Math.random() * 2000);
  const pub = `http://127.0.0.1:${port}`;
  const dir = tempDataDir("lockin-voice-");
  writeQuiz(dir, quiz);
  const night = new Night(dir, { port, publicUrl: pub });
  await night.start();
  const browser = await chromium.launch();
  try {
    const h = { cookie: night.cookie, origin: pub, "content-type": "application/json" };
    const themeFile = JSON.stringify({ format: "lockin.theme-export/1", exportedBy: "voice check", assets: {},
      theme: { format: "lockin.theme/1", label: "Voice", name: "The Test Arms", logo: null, colours: { accent: "#f79b28" }, countdown: "ring", displayBackground: null, copy: { lobby: { mode: "replace", lines: [LONG] } } } });
    const imp = await fetch(`${pub}/api/themes/import?name=voice.json`, { method: "POST", headers: h, body: themeFile });
    const slug = ((await imp.json()) as { slug: string }).slug;
    const use = await fetch(`${pub}/api/themes/${slug}/use`, { method: "POST", headers: h });
    if (!imp.ok || !use.ok) throw new Error(`theme import ${imp.status}, use ${use.status}`);
    const hc = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [n, v] = night.cookie.split("=");
    await hc.addCookies([{ name: n!, value: v!, url: pub }]);
    const d = await (await browser.newContext({ viewport: { width: size[0], height: size[1] } })).newPage();
    d.on("pageerror", (e) => problems.push(`display: page error: ${e.message}`));
    await d.goto(`${pub}/display`);
    await d.waitForSelector(".pair-code", { timeout: 5000 });
    const con = await hc.newPage();
    await con.goto(`${pub}/host/run`);
    await con.waitForSelector(".pair-input", { timeout: 5000 });
    await con.fill(".pair-input", (await d.textContent(".pair-code"))!.trim());
    await con.click(".pair-card button[type=submit]");
    await d.waitForFunction(() => !document.querySelector(".pair-code"), null, { timeout: 5000 });
    await ok(night.host, "night.open", { quizId: quiz.id, plannedStart: null });
    await d.waitForFunction((t) => document.querySelector(".display-voice")?.textContent?.trim() === t, LONG, { timeout: 5000 });
    await d.waitForTimeout(400);
    const m = await d.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".display-voice")!;
      const foot = document.querySelector<HTMLElement>(".display-foot")!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { two: el.classList.contains("two"), shown: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1, inFoot: r.top >= foot.top - 1 && r.bottom <= foot.bottom + 1, lines: Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight)) };
    });
    await d.screenshot({ path: join(OUT, `long-line-${size[0]}.png`) });
    check(m.two && m.shown && m.inFoot && m.lines === 2, `UI-81 ${LONG.length}-character footer line at ${size[0]}x${size[1]}: two lines ${m.two} (${m.lines}), shown in full ${m.shown}, inside the footer ${m.inFoot}`);
    // A short line stays on one line at full size.
    await night.join(night.hostView().night!.roomCode, "Short Team");
    await ok(night.host, "quiz.start");
    await d.waitForFunction(() => (document.querySelector(".display-voice")?.textContent?.trim() ?? "") !== "" && !document.querySelector(".display-voice")!.textContent!.includes("Quizzly"), null, { timeout: 5000 }).catch(() => {});
    await d.waitForTimeout(400);
    const short = await d.evaluate(() => { const el = document.querySelector<HTMLElement>(".display-voice")!; return { text: el.textContent?.trim() ?? "", two: el.classList.contains("two") }; });
    check(short.text === "" || !short.two, `UI-81 a short line stays one line: "${short.text}" two ${short.two}`);
  } finally {
    await browser.close();
    await night.stop();
  }
}

async function main() {
  for (const size of [[1920, 1080], [1280, 720]] as [number, number][]) await voice(size);
  for (const teams of [2, 8, 14, 20]) {
    for (const size of [[1920, 1080], [1280, 720]] as [number, number][]) await run(teams, size);
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`leaderboard browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`leaderboard browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
