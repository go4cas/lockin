// Sample themes (Cas, 2026-11-30) in a real browser against the real server process. A
// Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/sample-themes-browser.ts [outDir]
//
// - Venue settings, Themes offers "Add sample themes"; the card lists both pubs, ticked,
//   and refuses to add none.
// - Adding them lists both with their logos; Lock-In default stays in use.
// - Using The Magpie & Lantern restyles the console in its brass, and the display shows its
//   venue name, logo and TV picture.
// - Opening the card again ticks nothing (both are in the list already).
// - At phone width the tab and the card fit without sideways scrolling.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/sample-themes-browser");
const PORT = 28000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const night = new Night(tempDataDir("lockin-samples-"), { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
    page.on("requestfailed", (r) => { if (!/\/ws\b/.test(r.url())) problems.push(`${name}: request failed: ${r.url()}`); });
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [cname, cvalue] = night.cookie.split("=");
    await ctx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);

    const p = await ctx.newPage();
    watch("themes", p);
    await p.goto(`${PUBLIC}/host/brand#themes`);
    await p.waitForSelector('[role=tab]', { timeout: 5000 });
    await p.click('[role=tab]:has-text("Themes")');
    await p.waitForSelector('button:has-text("Add sample themes")', { timeout: 5000 });
    await p.click('button:has-text("Add sample themes")');
    await p.waitForSelector(".theme-samples:not([hidden]) .sample-pick", { timeout: 5000 });
    const picks = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".sample-pick")].map((l) => ({
      name: l.querySelector("b")?.textContent ?? "", on: (l.querySelector("input") as HTMLInputElement).checked,
    })));
    await p.screenshot({ path: join(OUT, "01-add-card.png") });
    check(JSON.stringify(picks) === JSON.stringify([{ name: "The Magpie & Lantern", on: true }, { name: "Glitch & Tonic", on: true }]), `the card lists both pubs, ticked: ${JSON.stringify(picks)}`);

    for (const box of await p.locator(".sample-pick input").all()) await box.uncheck();
    await p.click('.theme-samples button:has-text("Add")');
    const err = await p.locator(".themes-tab .error-box").innerText();
    check(/at least one/.test(err), `adding none is refused: "${err}"`);
    for (const box of await p.locator(".sample-pick input").all()) await box.check();

    await p.click('.theme-samples button:has-text("Add")');
    await p.waitForFunction(() => document.querySelectorAll(".theme-list .theme-row").length === 3, null, { timeout: 8000 });
    await p.waitForTimeout(400);
    const rows = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".theme-list .theme-row")].map((r) => ({
      name: r.querySelector(".theme-name b")?.textContent?.trim(),
      logo: !!(r.querySelector(".theme-thumb img") as HTMLImageElement | null)?.naturalWidth,
      inUse: !!r.querySelector(".pill.ok:not([hidden])"),
    })));
    const msg = await p.locator(".themes-tab .ok-box").innerText();
    await p.screenshot({ path: join(OUT, "02-added.png") });
    check(rows.length === 3 && rows[0]!.name === "Lock-In default" && rows[0]!.inUse, `Lock-In default is first and still in use: ${JSON.stringify(rows)}`);
    check(rows.slice(1).every((r) => r.logo && !r.inUse), `both pubs are listed with their logos: ${JSON.stringify(rows)}`);
    check(/Added .*Magpie.*Glitch|Added .*Glitch.*Magpie/.test(msg), `the message names both: "${msg}"`);

    // Display, paired, to see the theme land.
    const dctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const d = await dctx.newPage();
    watch("display", d);
    await d.goto(`${PUBLIC}/display`);
    await d.waitForSelector(".pair-code", { timeout: 5000 });
    const code = (await d.textContent(".pair-code"))!.trim();
    const run = await ctx.newPage();
    await run.goto(`${PUBLIC}/host/run`);
    await run.waitForSelector(".pair-input", { timeout: 5000 });
    await run.fill(".pair-input", code);
    await run.click(".pair-card button[type=submit]");
    await d.waitForFunction(() => !document.querySelector(".pair-code"), null, { timeout: 5000 });
    await run.close();

    await p.click('.theme-row:has-text("The Magpie & Lantern") button:has-text("Use")');
    await p.click('.dlg button:has-text("Use The Magpie & Lantern")');
    await p.waitForFunction(() => /is the theme in use/.test(document.querySelector(".themes-tab .ok-box")?.textContent ?? ""), null, { timeout: 8000 });
    // The console picks up /theme.css on its next page load, like after a Branding save.
    await p.reload();
    await p.waitForSelector(".theme-list .theme-row", { timeout: 5000 });
    await p.waitForTimeout(600);
    const venue = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--venue").trim().toLowerCase());
    await p.screenshot({ path: join(OUT, "03-magpie-in-use.png") });
    check(venue === "#e3b563", `using The Magpie & Lantern turns the console brass (${venue})`);

    await d.waitForFunction(() => document.body.textContent?.includes("The Magpie & Lantern") && !!document.querySelector("img.venue-logo"), null, { timeout: 10000 });
    await d.waitForTimeout(800);
    const bg = await d.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--display-bg-image"));
    await d.screenshot({ path: join(OUT, "04-display-magpie.png") });
    check(/url\(/.test(bg), `the display shows the venue name, logo and TV picture (${bg.trim().slice(0, 60)})`);

    await p.click('button:has-text("Add sample themes")');
    await p.waitForSelector(".theme-samples:not([hidden])", { timeout: 5000 });
    const ticked = await p.evaluate(() => [...document.querySelectorAll<HTMLInputElement>(".sample-pick input")].filter((i) => i.checked).length);
    check(ticked === 0, `opening the card again ticks nothing (${ticked})`);

    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(300);
    const scroll = await p.evaluate(() => document.documentElement.scrollWidth);
    await p.screenshot({ path: join(OUT, "05-phone.png"), fullPage: true });
    check(scroll <= 390, `phone: no sideways scrolling (${scroll})`);
    await p.close();
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`sample themes browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`sample themes browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
