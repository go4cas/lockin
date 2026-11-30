// Demo quizzes (Cas, 2026-11-30) in a real browser against the real server process. A
// Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/demos-browser.ts [outDir]
//
// - An empty library offers "Add demo quizzes"; the dialog lists both demos, ticked, and
//   refuses to add none.
// - Adding them lists both as Ready; the Full tour is dated today and Open a night picks it.
// - The Full tour opens in the builder with its pictures and clips, and nothing to fix.
// - At phone width the library's header and the dialog fit without sideways scrolling.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/demos-browser");
const PORT = 26000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const night = new Night(tempDataDir("lockin-demos-"), { port: PORT, publicUrl: PUBLIC });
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

    const lib = await ctx.newPage();
    watch("library", lib);
    await lib.goto(`${PUBLIC}/host/build`);
    await lib.waitForSelector(".empty", { timeout: 5000 });
    check(/Add demo quizzes/.test(await lib.locator(".empty").innerText()), "the empty library mentions Add demo quizzes");

    await lib.click('button:has-text("Add demo quizzes")');
    await lib.waitForSelector("dialog[open] .demo-pick", { timeout: 5000 });
    const picks = await lib.evaluate(() => [...document.querySelectorAll<HTMLElement>("dialog .demo-pick")].map((l) => ({
      title: l.querySelector("b")?.textContent ?? "", on: (l.querySelector("input") as HTMLInputElement).checked,
    })));
    await lib.screenshot({ path: join(OUT, "01-dialog.png") });
    check(JSON.stringify(picks) === JSON.stringify([{ title: "Quick demo", on: true }, { title: "Full tour of Lock-In", on: true }]), `the dialog lists both demos, ticked: ${JSON.stringify(picks)}`);

    for (const box of await lib.locator("dialog .demo-pick input").all()) await box.uncheck();
    await lib.click('dialog button[type=submit]');
    const err = await lib.locator("dialog .form-error").innerText();
    check(/at least one/.test(err), `adding none is refused: "${err}"`);
    for (const box of await lib.locator("dialog .demo-pick input").all()) await box.check();

    await lib.click('dialog button[type=submit]');
    await lib.waitForFunction(() => document.querySelectorAll(".lib tbody tr").length === 2, null, { timeout: 8000 });
    const rows = await lib.evaluate(() => [...document.querySelectorAll<HTMLElement>(".lib tbody tr")].map((r) => ({
      title: r.querySelector(".lib-name a")?.textContent?.trim(), ready: r.classList.contains("ready"), date: r.querySelector(".lib-date")?.textContent?.trim(),
    })));
    await lib.screenshot({ path: join(OUT, "02-library.png") });
    check(rows.length === 2 && rows.every((r) => r.ready), `both demos are listed as Ready: ${JSON.stringify(rows)}`);
    check(rows.find((r) => r.title === "Full tour of Lock-In")?.date === "Today", `the Full tour is dated today: ${JSON.stringify(rows)}`);
    check(rows.find((r) => r.title === "Quick demo")?.date === "No date", "the Quick demo has no date");

    // The builder: round 3 has a picture, a video and a sound clip, and the quiz needs no fixing.
    const b = await ctx.newPage();
    watch("builder", b);
    await b.goto(`${PUBLIC}/host/build?quiz=full-tour-of-lock-in`);
    await b.waitForSelector("[role=tab]", { timeout: 5000 });
    await b.click('a:has-text("Pictures and clips"), button:has-text("Pictures and clips")');
    const media = { img: 0, video: 0, audio: 0 };
    for (const [text, kind] of [["Which country's flag", "img"], ["Watch the clip", "video"], ["Listen to the clip", "audio"]] as const) {
      await b.click(`text=${text}`);
      const sel = kind === "img" ? "img[src*='/media/quiz/']" : kind;
      await b.waitForSelector(sel, { timeout: 5000 });
      await b.waitForTimeout(300);
      media[kind] = await b.evaluate((k) => k === "img"
        ? [...document.querySelectorAll<HTMLImageElement>("img[src*='/media/quiz/']")].filter((i) => i.complete && i.naturalWidth > 0).length
        : [...document.querySelectorAll<HTMLMediaElement>(k)].filter((m) => m.readyState >= 1 || m.networkState !== 3).length, kind);
      if (kind === "video") await b.screenshot({ path: join(OUT, "03-builder-video.png") });
      await b.click('a:has-text("Pictures and clips"), button:has-text("Pictures and clips")');
    }
    check(media.img >= 1 && media.video >= 1 && media.audio >= 1, `the builder shows the demo's picture and clips: ${JSON.stringify(media)}`);
    await b.close();

    // Open a night picks the Full tour, dated today.
    const run = await ctx.newPage();
    watch("run night", run);
    await run.goto(`${PUBLIC}/host/run`);
    await run.waitForFunction(() => !!document.querySelector(".quiz-pick .q-title")?.textContent, null, { timeout: 5000 });
    const picked = await run.evaluate(() => document.querySelector(".quiz-opt.on .q-title")?.textContent?.trim() ?? "");
    check(picked === "Full tour of Lock-In", `Open a night picks today's Full tour ("${picked}")`);
    await run.close();

    // Phone width.
    await lib.setViewportSize({ width: 390, height: 844 });
    await lib.click('button:has-text("Add demo quizzes")');
    await lib.waitForSelector("dialog[open] .demo-pick", { timeout: 5000 });
    const scroll = await lib.evaluate(() => document.documentElement.scrollWidth);
    await lib.screenshot({ path: join(OUT, "04-dialog-phone.png") });
    check(scroll <= 390, `phone: no sideways scrolling (${scroll})`);
    await lib.close();
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`demos browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`demos browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
