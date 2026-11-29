// Host approval (H-37) in a real browser against the real server process. A Playwright check,
// not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/approval-browser.ts [outDir]
//
// The host turns on "Ask me before a new team joins" in Venue settings, Teams. A phone joins and
// waits; a reload keeps it waiting. The host lets it in from the lobby's Waiting to join card, and
// turns a second phone away. A third phone still waiting at Quiz Start is turned away too.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/approval-browser");
const PORT = 26000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "friday", title: "Friday Quiz", updatedAt: "2026-11-29T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: "r-ap000000", title: "Music", questions: [
    { id: "q-ap100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
  ] }],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-approval-");
  writeQuiz(dataDir, quiz);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const text = (p: Page, sel: string) => p.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.offsetParent !== null).map((e) => e.textContent?.trim() ?? "").join(" | "), sel);
  const title = (p: Page) => text(p, "h1.title");
  try {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    const [cname, cvalue] = night.cookie.split("=");
    await hostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await hostCtx.newPage();
    watch("console", host);

    // Venue settings, Teams: turn it on and save.
    await host.goto(`${PUBLIC}/host/brand#teams`);
    await host.waitForSelector("#join-approval", { state: "visible", timeout: 5000 });
    check(!(await host.isChecked("#join-approval")), "Ask me before a new team joins is off by default");
    await host.check("#join-approval");
    await host.click(".joining button[type=submit]");
    await host.waitForSelector(".joining .ok-box:not([hidden])", { timeout: 5000 }).catch(() => {});
    const saved = await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json() as { joinApproval: boolean };
    check(saved.joinApproval === true, "the venue file has joinApproval on after Save");
    await host.screenshot({ path: join(OUT, "01-venue-settings-letting-teams-in.png"), fullPage: true });
    await Bun.sleep(2_500);   // the engine reads venue settings at most every 2 s

    await night.cmd("night.open", { quizId: quiz.id });
    const joinPath = new URL(night.hostView().night!.joinUrl).pathname;
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".waiting-card:not([hidden])", { timeout: 5000 });
    const empty = await text(host, ".waiting-card .empty");
    check(/No one waiting/.test(empty), `the lobby's Waiting to join card shows "${empty.slice(0, 40)}…"`);

    const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
    const joinAs = async (name: string) => {
      const p = await (await browser.newContext(mobile)).newPage();
      watch(`phone ${name}`, p);
      await p.goto(`${PUBLIC}${joinPath}`);
      await p.waitForSelector("#team-name", { state: "visible", timeout: 5000 });
      await p.fill("#team-name", name);
      await p.click(".ph-foot .btn.primary");
      return p;
    };

    const phone = await joinAs("Quizzards");
    await phone.waitForFunction(() => /Waiting for the host/.test(document.querySelector("h1.title:not([hidden])")?.textContent ?? "") && document.querySelector(".ph-top .team")?.textContent === "Quizzards", null, { timeout: 5000 }).catch(() => {});
    check(/Waiting for the host to let you in/.test(await title(phone)), `the phone says "${await title(phone)}"`);
    await phone.screenshot({ path: join(OUT, "02-phone-waiting.png") });
    await phone.reload();
    await phone.waitForTimeout(1_000);
    check(/Waiting for the host to let you in/.test(await title(phone)), `after a reload the phone still says "${await title(phone)}"`);
    check(night.hostView().waiting!.length === 1 && night.hostView().teams.length === 0, "the team waits: not one of tonight's teams yet");

    await host.waitForSelector(".waiting-card.has-waiting tbody tr:not([hidden])", { timeout: 5000 });
    const row = await text(host, ".waiting-card tbody tr");
    check(/Quizzards/.test(row) && /Let in/.test(row) && /Turn away/.test(row), `the lobby lists "${row}"`);
    await host.screenshot({ path: join(OUT, "03-console-lobby-waiting.png"), fullPage: true });

    await host.click(".waiting-card tbody tr:first-child .btn.primary");
    await phone.waitForFunction(() => /You're in/.test(document.body.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    check(/You're in/.test((await text(phone, ".card.center .title")) ?? ""), "after Let in the phone is in the lobby");
    await host.waitForFunction(() => [...document.querySelectorAll(".teams-card .team-table tbody tr")].some((r) => (r as HTMLElement).offsetParent !== null && r.textContent?.includes("Quizzards")), null, { timeout: 5000 }).catch(() => {});
    check(/Quizzards/.test(await text(host, ".teams-card .team-table tbody tr")), "the console moves Quizzards to Teams");
    await phone.screenshot({ path: join(OUT, "04-phone-let-in.png") });

    const rude = await joinAs("Rude Name");
    await host.waitForFunction(() => [...document.querySelectorAll(".waiting-card tbody tr")].some((r) => (r as HTMLElement).offsetParent !== null && r.textContent?.includes("Rude Name")), null, { timeout: 5000 }).catch(() => {});
    await host.locator(".waiting-card tbody tr:not([hidden])", { hasText: "Rude Name" }).locator(".btn.ghost").click();
    await rude.waitForFunction(() => /didn't let your team in/.test(document.querySelector("h1.title")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    check(/The host didn't let your team in/.test(await title(rude)), `after Turn away the phone says "${await title(rude)}"`);
    check(await rude.evaluate(() => localStorage.getItem("lockin.team") === null && localStorage.getItem("lockin.regular") === null), "the turned-away phone forgets its team and team key");
    await rude.screenshot({ path: join(OUT, "05-phone-turned-away.png") });

    const late = await joinAs("Latecomers");
    await late.waitForFunction(() => /Waiting for the host/.test(document.querySelector("h1.title")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    await night.cmd("quiz.start");
    await late.waitForFunction(() => /didn't let your team in/.test(document.querySelector("h1.title")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    check(/The host didn't let your team in/.test(await title(late)), `a phone still waiting at Quiz Start says "${await title(late)}"`);
    check(night.hostView().teams.map((t) => t.name).join() === "Quizzards", "only the team let in plays");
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
