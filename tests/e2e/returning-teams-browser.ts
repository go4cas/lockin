// Returning teams (S-23) and the hall of fame (H-21) in a real browser against the real server
// process. A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/returning-teams-browser.ts [outDir]
//
// Night 1: a phone joins as "Quizzards" and wins; "Brains" plays too. Night 2: the same phone
// is offered "Playing as Quizzards again?" and joins with one tap; a new phone types "brains",
// the console's lobby asks "Same team as Brains?" and the host confirms. Then the holding
// page's hall of fame panel, Venue settings' Teams tab and History's Hall of fame.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/returning-teams-browser");
const PORT = 22000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "friday", title: "Friday Quiz", updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: "r-rt000000", title: "Round 1", questions: [
    { id: "q-rt100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
  ] }],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-returning-");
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
    const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
    const phoneCtx = await browser.newContext(mobile);
    const phone = await phoneCtx.newPage();
    watch("phone", phone);

    // --- night 1 ---
    await night.cmd("night.open", { quizId: quiz.id });
    await phone.goto(`${PUBLIC}${new URL(night.hostView().night!.joinUrl).pathname}`);
    await phone.waitForSelector("#team-name", { state: "visible", timeout: 5000 });
    check(!(await text(phone, ".card.returning")), "a phone that never played here gets the name form, no welcome back");
    await phone.fill("#team-name", "Quizzards");
    await phone.click(".ph-foot .btn.primary");
    await phone.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "Quizzards", null, { timeout: 5000 });
    const saved = await phone.evaluate(() => localStorage.getItem("lockin.regular"));
    check(!!saved && JSON.parse(saved).name === "Quizzards" && JSON.parse(saved).key.length > 40, `the phone keeps a team key: ${saved?.slice(0, 40)}…`);
    const brains = await night.join(night.hostView().night!.roomCode, "Brains");
    await night.cmd("quiz.start");
    await night.cmd("round.start");
    await night.cmd("question.next");
    await night.cmd("lock");
    const qz = night.hostView().teams.find((t) => t.name === "Quizzards")!;
    await ok(night.host, "mark.team", { questionId: "q-rt100000", teamId: qz.id, mark: "correct" });
    await ok(night.host, "mark.team", { questionId: "q-rt100000", teamId: brains.teamId, mark: "wrong" });
    await night.cmd("quiz.end", { early: true });
    await night.cmd("night.close");
    night.phones = [];   // the WS phone stays on the closed night; the browser phones play night 2

    // The holding page shows only the hall of fame (and how to join), so the screenshot is quick.
    const venue = await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json() as { holding: object };
    const put = await fetch(`${PUBLIC}/api/venue`, { method: "PUT", headers: { cookie: night.cookie, origin: PUBLIC, "Content-Type": "application/json" },
      body: JSON.stringify({ ...venue, holding: { ...venue.holding, panels: ["fame"] } }) });
    check(put.ok, `venue PUT with the fame panel: ${put.status} ${JSON.stringify(((await put.json()) as { holding: unknown }).holding)}`);

    await Bun.sleep(2_500);   // the engine reads venue settings at most every 2 s
    // --- night 2 ---
    await night.cmd("night.open", { quizId: quiz.id, plannedStart: Date.now() + 20 * 60_000 });
    const joinPath = new URL(night.hostView().night!.joinUrl).pathname;
    await phone.goto(`${PUBLIC}${joinPath}`);
    await phone.waitForSelector(".card.returning:not([hidden])", { timeout: 5000 }).catch(() => {});
    const offer = await text(phone, ".card.returning .qtext");
    check(offer === "Playing as Quizzards again?", `the phone asks "${offer}"`);
    check(!(await phone.isVisible("#team-name")), "the name box is hidden while the phone offers its team");
    await phone.screenshot({ path: join(OUT, "01-phone-playing-again.png") });
    await phone.click(".ph-foot .btn.primary");
    await phone.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "Quizzards", null, { timeout: 5000 });
    check(true, "Yes, that's us joins as Quizzards");

    const phone2 = await (await browser.newContext(mobile)).newPage();
    watch("phone 2", phone2);
    await phone2.goto(`${PUBLIC}${joinPath}`);
    await phone2.waitForSelector("#team-name", { state: "visible", timeout: 5000 });
    await phone2.fill("#team-name", "brains");
    await phone2.click(".ph-foot .btn.primary");
    await phone2.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "brains", null, { timeout: 5000 });

    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    const [cname, cvalue] = night.cookie.split("=");
    await hostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await hostCtx.newPage();
    watch("console", host);
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".team-hint.likely:not([hidden])", { timeout: 5000 }).catch(() => {});
    const likely = await text(host, ".team-hint.likely span");
    const regular = await text(host, ".team-hint:not(.likely)");
    check(/^Same team as Brains\? Played 1 night/.test(likely), `the lobby asks "${likely}"`);
    check(regular === "Back again: 1 night, 1 win", `Quizzards shows "${regular}"`);
    await host.screenshot({ path: join(OUT, "02-console-lobby-same-team.png"), fullPage: true });
    await host.locator(".team-hint.likely:not([hidden]) button").click();
    await host.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".team-hint:not(.likely)")].filter((e) => e.offsetParent !== null).length === 2, null, { timeout: 5000 }).catch(() => {});
    const after = await text(host, ".team-hint:not(.likely)");
    check(after === "Back again: 1 night, 1 win | Back again: 1 night", `after Same team: "${after}"`);
    await host.screenshot({ path: join(OUT, "03-console-lobby-linked.png"), fullPage: true });

    // The display's holding page: hall of fame panel.
    const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    watch("display", tv);
    await tv.goto(`${PUBLIC}/display`);
    await tv.waitForFunction(() => /^[0-9]{6}$/.test(document.querySelector(".pair-code")?.textContent?.trim() ?? ""), null, { timeout: 5000 });
    await host.fill(".pair-input", (await tv.textContent(".pair-code"))!.trim());
    await host.click(".pair-card button[type=submit]");
    await tv.waitForSelector(".fame .fame-list li", { timeout: 8000 }).catch(() => {});
    await tv.waitForTimeout(600);
    const fameTv = await text(tv, ".fame .fame-list li");
    check(/Quizzards/.test(fameTv) && /Brains|Quizzards/.test(fameTv), `the holding page's hall of fame: "${fameTv}"`);
    await tv.screenshot({ path: join(OUT, "04-display-hall-of-fame.png") });

    // Venue settings, Teams.
    await host.goto(`${PUBLIC}/host/brand#teams`);
    await host.waitForSelector(".teams-list tbody tr", { timeout: 5000 }).catch(() => {});
    const rows = await text(host, ".teams-list tbody tr td:first-child");
    check(/Quizzards/.test(rows) && /brains/.test(rows), `the Teams tab lists "${rows}"`);
    await host.screenshot({ path: join(OUT, "05-venue-settings-teams.png"), fullPage: true });
    await host.click(".teams-list tbody tr:first-child .row-actions .btn:first-child");
    await host.waitForSelector("#vt-name", { state: "visible", timeout: 3000 });
    await host.screenshot({ path: join(OUT, "06-venue-settings-rename.png"), fullPage: true });

    // History, Hall of fame.
    await host.goto(`${PUBLIC}/host/history#fame`);
    await host.waitForSelector(".fame-grid:not([hidden]) td", { timeout: 5000 }).catch(() => {});
    const top = await text(host, ".fame-grid section:first-child tbody tr");
    check(/Quizzards/.test(top), `History's most wins: "${top}"`);
    await host.screenshot({ path: join(OUT, "07-history-hall-of-fame.png"), fullPage: true });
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
