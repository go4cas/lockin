// Console password and display controls in a real browser (Cas, 2026-11-29). A Playwright
// check, not a bun test, like audit-batch2-browser.ts; part of tools/browser/checks.ts.
//
//   bun tests/e2e/console-controls-browser.ts [outDir]
//
// 1. Run night shows a "display connected" pill on every screen while a night is open, with
//    the number of displays, and warns when none is connected.
// 2. The pill opens a Displays dialog (pair, check, unpair) mid-quiz, not only in the lobby.
// 3. Change password: the console page changes it, this browser stays signed in, another
//    signed-in browser is sent to the login page, and the old password stops working.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { TEST_PASSWORD } from "../helpers/server.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/console-controls-browser");
const PORT = 22000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
const NEW_PASSWORD = "last orders at the bar";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "controls", title: "Controls", updatedAt: "2026-11-29T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, timerSeconds: 30 },
  rounds: [{ id: "r-c1000000", title: "Music", questions: [{ id: "q-c1a00000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } }] }],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-controls-");
  writeQuiz(dataDir, quiz);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket|401|403/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
    page.on("requestfailed", async (r) => {
      if (r.url().includes("/ws")) return;
      const error = r.failure()?.errorText;
      const res = error === "net::ERR_ABORTED" ? await r.response().catch(() => null) : null;
      if (res && res.status() < 400) return;
      problems.push(`${name}: request failed: ${r.url()} ${error}`);
    });
  };
  const pill = (page: Page) => page.locator(".display-pill");
  const pillIs = (page: Page, text: string, tone: string) => page.waitForFunction(([t, c]) => {
    const el = document.querySelector(".display-pill") as HTMLElement | null;
    return !!el && !el.hidden && el.textContent?.trim() === t && el.classList.contains(c!);
  }, [text, tone], { timeout: 5000 });

  try {
    const { roomCode } = await night.cmd("night.open", { quizId: quiz.id }) as { roomCode: string };
    await night.join(roomCode, "Quiz Team Aguilera");

    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const [cname, cvalue] = night.cookie.split("=");
    await hostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const consolePage = await hostCtx.newPage();
    watch("console", consolePage);
    await consolePage.goto(`${PUBLIC}/host/run`);

    // 1. The driver's display is connected (paired by the session).
    await pillIs(consolePage, "Display connected", "ok");
    check(true, "lobby: the pill says Display connected");

    // A TV paired by code from the lobby card: two now.
    const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    watch("tv", tv);
    await tv.goto(`${PUBLIC}/display`);
    await tv.waitForFunction(() => /^[0-9]{6}$/.test(document.querySelector(".pair-code")?.textContent?.trim() ?? ""), null, { timeout: 5000 });
    await consolePage.fill("main .pair-input", (await tv.textContent(".pair-code"))!.trim());
    await consolePage.click("main .pair-card button[type=submit]");
    await pillIs(consolePage, "2 displays connected", "ok");
    check(true, "after pairing the TV the pill says 2 displays connected");

    // Mid-quiz the pill stays.
    await ok(night.host, "quiz.start");
    await consolePage.waitForFunction(() => document.body.innerText.includes("Music"), null, { timeout: 5000 });
    await pillIs(consolePage, "2 displays connected", "ok");
    check(true, "round intro: the pill is still there");
    await consolePage.locator(".topbar").screenshot({ path: join(OUT, "01-topbar-connected.png") });

    // Both displays drop off: the pill warns.
    await tv.close();
    night.display.close();
    await pillIs(consolePage, "No display connected", "warn");
    check(true, "with no display open the pill warns: No display connected");
    await consolePage.screenshot({ path: join(OUT, "02-run-no-display.png") });

    // 2. The pill opens the Displays dialog, with the list and Unpair.
    await pill(consolePage).click();
    await consolePage.waitForSelector(".dialog .pair-card", { state: "visible", timeout: 5000 });
    const dialogText = await consolePage.locator(".dialog").innerText();
    check(/No display is connected/.test(dialogText), "the dialog says no display is connected");
    check(/Display 1 · last seen/.test(dialogText), "the dialog lists the paired TV as last seen");
    await consolePage.locator(".dialog").screenshot({ path: join(OUT, "03-displays-dialog.png") });
    await consolePage.click(".dialog .paired-list button.link");
    await consolePage.click(".dialog .paired-list button.btn.danger");
    await consolePage.waitForFunction(() => /Display 1 is unpaired/.test(document.querySelector(".dialog")?.textContent ?? ""), null, { timeout: 5000 });
    check(true, "Unpair from the dialog mid-quiz");
    await consolePage.keyboard.press("Escape");

    // 3. Change password. Another browser signs in first.
    const otherCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const other = await otherCtx.newPage();
    watch("other console", other);
    await other.goto(`${PUBLIC}/host/login?next=/host/run`);
    await other.fill("#password", TEST_PASSWORD);
    await other.click("#login-form button");
    await other.waitForURL(`${PUBLIC}/host/run`, { timeout: 5000 });
    await other.waitForSelector(".display-pill", { state: "visible", timeout: 5000 });

    const pw = await hostCtx.newPage();
    watch("password page", pw);
    await pw.goto(`${PUBLIC}/host/run`);
    await pw.click(".host-password").catch(async () => { await pw.goto(`${PUBLIC}/host/password`); });   // the run page hides the nav during a night
    await pw.waitForURL(`${PUBLIC}/host/password`, { timeout: 5000 });
    await pw.waitForFunction(() => /Last set/.test(document.body.innerText), null, { timeout: 5000 });
    await pw.fill("#pw-current", "wrong password here");
    await pw.fill("#pw-new", NEW_PASSWORD);
    await pw.fill("#pw-new2", NEW_PASSWORD);
    await pw.click("#password-form button[type=submit]");
    await pw.waitForFunction(() => /current password is not right/.test(document.getElementById("form-error")?.textContent ?? ""), null, { timeout: 5000 });
    check(true, "a wrong current password is refused");
    await pw.fill("#pw-current", TEST_PASSWORD);
    await pw.fill("#pw-new", NEW_PASSWORD);
    await pw.fill("#pw-new2", NEW_PASSWORD);
    await pw.click("#password-form button[type=submit]");
    await pw.waitForFunction(() => /Password changed\. 1 other browser was signed out\./.test(document.getElementById("pw-done")?.textContent ?? ""), null, { timeout: 5000 });
    check(true, "password changed, 1 other browser signed out");
    await pw.waitForFunction(() => !(document.querySelector("#password-form button[type=submit]") as HTMLButtonElement).disabled, null, { timeout: 5000 });
    await pw.screenshot({ path: join(OUT, "04-password-changed.png") });

    await other.waitForURL(/\/host\/login/, { timeout: 5000 });
    check(true, "the other browser is sent to the login page");
    // This browser stays signed in, and its console keeps running.
    await consolePage.reload();
    await consolePage.waitForSelector(".display-pill", { state: "visible", timeout: 5000 });
    check(consolePage.url() === `${PUBLIC}/host/run`, "this browser stays signed in");
    await other.fill("#password", TEST_PASSWORD);
    await other.click("#login-form button");
    await other.waitForFunction(() => /not right/.test(document.getElementById("form-error")?.textContent ?? ""), null, { timeout: 5000 });
    check(true, "the old password no longer signs in");
    await other.fill("#password", NEW_PASSWORD);
    await other.click("#login-form button");
    await other.waitForURL(`${PUBLIC}/host/run`, { timeout: 5000 });
    check(true, "the new password signs in");
  } catch (e) {
    problems.push(`stopped: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`\nAll checks passed. Screenshots in ${OUT}`);
}

await main();
