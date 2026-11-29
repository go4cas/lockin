// Paper teams (H-29) in a real browser against the real server process. A Playwright check,
// not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/paper-browser.ts [outDir]
//
// A phone team joins; the host adds a paper team in the lobby and prints answer sheets. In the
// round the host ticks the paper team's text answer right and types in its number for a
// closest question, which takes the point from the phone. Then the leaderboard.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/paper-browser");
const PORT = 24000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "friday", title: "Friday Quiz", updatedAt: "2026-11-29T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, joker: true },
  rounds: [
    { id: "r-pp000000", title: "Music", questions: [
      { id: "q-pp100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
      { id: "q-pp200000", text: "How many keys on a piano?", answer: { type: "closest", value: 88 } },
    ] },
    { id: "r-pp100000", title: "Sport", questions: [
      { id: "q-pp300000", text: "Where were the 1952 Winter Olympics?", answer: { type: "text", accepted: ["Oslo"] } },
    ] },
  ],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-paper-");
  writeQuiz(dataDir, quiz);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const text = (p: Page, sel: string) => p.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.offsetParent !== null).map((e) => e.textContent?.trim() ?? "").join(" | "), sel);
  try {
    await night.cmd("night.open", { quizId: quiz.id });
    const phone = await night.join(night.hostView().night!.roomCode, "Phones");

    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    const [cname, cvalue] = night.cookie.split("=");
    await hostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await hostCtx.newPage();
    watch("console", host);
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector("#paper-name", { state: "visible", timeout: 5000 });
    await host.fill("#paper-name", "The Inkwells");
    await host.click(".paper-add button[type=submit]");
    await host.waitForFunction(() => [...document.querySelectorAll(".team-table tbody tr")].some((r) => r.textContent?.includes("The Inkwells")), null, { timeout: 5000 });
    const pill = await text(host, ".team-table tbody tr .tstatus.paper");
    check(pill === "Paper", `the lobby shows the paper team with "${pill}"`);
    check((await host.inputValue("#paper-name")) === "", "the name box is empty again after adding");
    const inkwells = night.hostView().teams.find((t) => t.name === "The Inkwells");
    check(!!inkwells && inkwells.paper && !inkwells.connected, "the host view has the team as paper");
    check(!(await host.isVisible(".pill.warn.as-btn")), "a paper team doesn't count as an offline team");
    await host.screenshot({ path: join(OUT, "01-console-lobby-paper-team.png"), fullPage: true });

    // Team tools: no "Move to a new phone"; the host plays the joker.
    await host.click(".team-table tbody tr:nth-child(2) .more");
    await host.waitForSelector(".dialog", { state: "visible" });
    const tools = await text(host, ".dialog .stack .btn");
    check(!/Move to a new phone/.test(tools) && /Play their joker on round 1/.test(tools), `team tools: "${tools}"`);
    await host.screenshot({ path: join(OUT, "02-console-paper-team-tools.png") });
    await host.locator(".dialog .btn", { hasText: "Play their joker" }).click();
    await host.waitForFunction(() => /Joker played on round 1/.test(document.querySelector(".dialog")?.textContent ?? ""), null, { timeout: 5000 });
    check(night.hostView().teams.find((t) => t.name === "The Inkwells")?.jokerRound === 0, "the joker is on round 1");
    await host.keyboard.press("Escape");

    // Printable sheets: the print dialog is stubbed; the print layout is captured.
    await host.evaluate(() => { window.print = () => {}; });
    await host.click(".paper-add .btn.ghost");
    await host.waitForSelector("#sheets-blank", { state: "visible" });
    await host.fill("#sheets-blank", "1");
    await host.screenshot({ path: join(OUT, "03-console-print-dialog.png") });
    await host.click(".dialog .btn.primary");
    await host.waitForSelector("#print-sheets", { state: "attached", timeout: 5000 });
    const sheets = await host.evaluate(() => [...document.querySelectorAll("#print-sheets .sheet")].map((s) => ({
      name: s.querySelector(".sheet-name")?.textContent ?? "", rounds: [...s.querySelectorAll(".sheet-round h2")].map((h) => h.textContent), lines: s.querySelectorAll(".sheet-lines li").length,
      joker: !!s.querySelector(".sheet-joker"),
    })));
    check(sheets.length === 2 && sheets[0]!.name === "The Inkwells" && sheets[1]!.name === "", `two sheets, one named and one blank: ${JSON.stringify(sheets.map((s) => s.name))}`);
    check(JSON.stringify(sheets[0]!.rounds) === JSON.stringify(["Round 1: Music", "Round 2: Sport", "Tie breaker (only if the host asks)"]) && sheets[0]!.lines === 6 && sheets[0]!.joker,
      `the sheet lists the rounds, a line per question and the joker: ${JSON.stringify(sheets[0])}`);
    await host.emulateMedia({ media: "print" });
    await host.screenshot({ path: join(OUT, "04-printed-sheet.png"), fullPage: true });
    await host.emulateMedia({ media: "screen" });
    await host.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    check(!(await host.$("#print-sheets")), "the sheets are gone after printing");

    // The round: the phone answers both; the paper team is marked in the console.
    await night.cmd("quiz.start");
    await night.cmd("round.start");
    await night.cmd("question.next");
    await ok(phone.c, "answer.submit", { questionId: "q-pp100000", value: { type: "text", text: "Fleetwood Mac" } });
    await night.cmd("lock");
    await night.cmd("question.next");
    await ok(phone.c, "answer.submit", { questionId: "q-pp200000", value: { type: "number", value: 80 } });
    await night.cmd("lock");
    await night.cmd("round.finish");
    const V = (sel: string) => host.locator(`${sel} >> visible=true`).first();
    await V(".marking .paper-marks").waitFor({ timeout: 5000 });
    await V(".marking .q-tab:nth-child(1)").click();
    const row = await V(".marking .paper-marks .group.paper .who").textContent();
    check(row?.trim() === "Tick what's on their sheet", `a text question asks for a tick: "${row}"`);
    await host.screenshot({ path: join(OUT, "05-console-marking-paper.png"), fullPage: true });
    await V(".marking .paper-marks .group.paper .btn.ok").click();
    await host.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".marking .paper-marks .group.paper")].some((e) => e.offsetParent !== null && e.classList.contains("correct")), null, { timeout: 5000 });
    check(true, "✓ Right marks the paper team right");

    await V(".marking .q-tab:nth-child(2)").click();
    await V(".marking .paper-value input").waitFor({ timeout: 5000 });
    await V(".marking .paper-value input").fill("87");
    await V(".marking .paper-value button[type=submit]").click();
    await host.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".marking .paper-marks .group.paper .who")].some((e) => e.offsetParent !== null && /Wrote: 87/.test(e.textContent ?? "")), null, { timeout: 5000 });
    const marks = night.hostView().marking!.questions[1]!;
    check(marks.paper[0]?.mark === "correct" && marks.groups.find((g) => g.teamIds.includes(phone.teamId))?.mark === "wrong",
      "the typed 87 is nearest: the paper team gets the point and the phone's 80 loses it");
    check(night.hostView().marking!.pendingTotal === 0, "nothing left to mark");
    await host.screenshot({ path: join(OUT, "06-console-marking-closest.png"), fullPage: true });

    await night.cmd("leaderboard.show");
    const rows = night.hostView().standings!.rows.map((r) => [r.name, r.total]);
    check(JSON.stringify(rows) === JSON.stringify([["The Inkwells", 4], ["Phones", 1]]), `the leaderboard, joker doubled: ${JSON.stringify(rows)}`);
    await host.waitForTimeout(400);
    await host.screenshot({ path: join(OUT, "07-console-leaderboard.png"), fullPage: true });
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
