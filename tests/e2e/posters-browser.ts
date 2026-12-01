// Up to three venue posters (Cas, 2026-12-01) in a real browser against the real server
// process. A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/posters-browser.ts [outDir]
//
// - Venue settings, Holding page: three posters can be uploaded; then "Add another poster"
//   goes away and the card says "3 of 3".
// - The order can be set by dragging a poster, and with the arrow buttons (keyboard).
// - Saving keeps that order in the venue file; Remove takes one out.
// - The display's holding page gives each poster its own turn, in that order (one dot each).
// - At phone width the card fits without sideways scrolling.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/posters-browser");
const PORT = 26000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "friday", title: "Friday Quiz", updatedAt: "2026-12-01T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: "r-po000000", title: "Round 1", questions: [
    { id: "q-po100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
  ] }],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

/** A poster picture: a coloured card with a big word on it, as PNG bytes. */
async function poster(page: Page, word: string, colour: string): Promise<Buffer> {
  await page.setContent(`<body style="margin:0"><div id="p" style="width:600px;height:850px;background:${colour};color:#fff;font:bold 120px sans-serif;display:flex;align-items:center;justify-content:center">${word}</div></body>`);
  return await page.locator("#p").screenshot({ type: "png" });
}

async function main() {
  const dataDir = tempDataDir("lockin-posters-");
  writeQuiz(dataDir, quiz);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  try {
    const maker = await browser.newPage();
    const pics = { A: await poster(maker, "A", "#7a2e2e"), B: await poster(maker, "B", "#2e4f7a"), C: await poster(maker, "C", "#2e7a45") };
    await maker.close();

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [cname, cvalue] = night.cookie.split("=");
    await ctx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const p = await ctx.newPage();
    watch("venue settings", p);
    await p.goto(`${PUBLIC}/host/brand`);
    await p.waitForSelector("[role=tab]", { timeout: 5000 });
    await p.click('[role=tab]:has-text("Holding page")');
    await p.waitForSelector("#poster-file", { state: "attached", timeout: 5000 });

    const thumbs = () => p.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".poster-row img.poster-thumb")].map((i) => i.getAttribute("src") ?? ""));
    const uploaded: Record<string, string> = {};
    for (const [word, buf] of Object.entries(pics)) {
      const n = (await thumbs()).length;
      await p.setInputFiles("#poster-file", { name: `poster-${word}.png`, mimeType: "image/png", buffer: buf });
      await p.waitForFunction((k) => document.querySelectorAll(".poster-row img.poster-thumb").length === k, n + 1, { timeout: 5000 });
      uploaded[word] = (await thumbs())[n]!;
    }
    const addHidden = await p.evaluate(() => (document.querySelector("#poster-file")?.closest("label") as HTMLElement | null)?.hidden === true);
    const count = await p.locator(".poster-row .hint").innerText();
    await p.locator(".poster-row").first().scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(OUT, "01-three-posters.png"), fullPage: true });
    check(addHidden && /3 of 3/.test(count), `three posters: "Add another poster" goes away and the card says "${count}"`);
    check(JSON.stringify(await thumbs()) === JSON.stringify([uploaded.A, uploaded.B, uploaded.C]), "uploaded in order A, B, C");

    // Drag C onto A's place: C, A, B.
    await p.locator(".poster-row.is-draggable").nth(2).dragTo(p.locator(".poster-row.is-draggable").nth(0));
    await p.waitForTimeout(200);
    check(JSON.stringify(await thumbs()) === JSON.stringify([uploaded.C, uploaded.A, uploaded.B]), "dragging the third poster to the top gives C, A, B");
    // Keyboard: focus "Move poster 2 down" and press Enter: C, B, A.
    await p.focus('button[aria-label="Move poster 2 down"]');
    await p.keyboard.press("Enter");
    await p.waitForTimeout(200);
    check(JSON.stringify(await thumbs()) === JSON.stringify([uploaded.C, uploaded.B, uploaded.A]), "Move poster 2 down (keyboard) gives C, B, A");
    await p.screenshot({ path: join(OUT, "02-reordered.png"), fullPage: true });

    await p.click('.tabs > div:not([hidden]) button[type=submit]');
    await p.waitForFunction(() => /Saved/.test(document.body.innerText), null, { timeout: 5000 });
    const get = async () => (await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json()) as { holding: { posters: string[]; panels: string[]; panelSeconds: number } };
    const saved = await get();
    const want = [uploaded.C, uploaded.B, uploaded.A].map((u) => (u ?? "").replace(/^.*\/theme\//, "").replace(/\?.*$/, ""));
    check(JSON.stringify(saved.holding.posters) === JSON.stringify(want), `saved in that order: ${saved.holding.posters.join(", ")}`);

    // The display: posters only, 5 s each, so all three turns come round quickly.
    const put = await fetch(`${PUBLIC}/api/venue`, { method: "PUT", headers: { cookie: night.cookie, origin: PUBLIC, "content-type": "application/json" },
      body: JSON.stringify({ ...saved, holding: { ...saved.holding, panels: ["poster"], panelSeconds: 5 } }) });
    check(put.ok, `venue PUT with the poster panel only: ${put.status} ${put.ok ? "" : await put.text()}`);
    await new Promise((r) => setTimeout(r, 2500));   // the engine keeps the venue for up to 2 s (engine.ts venue())
    await night.cmd("night.open", { quizId: quiz.id, plannedStart: Date.now() + 20 * 60_000 });
    const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const tv = await tvCtx.newPage();
    watch("display", tv);
    await tv.goto(`${PUBLIC}/display`);
    await tv.waitForFunction(() => /^[0-9]{6}$/.test(document.querySelector(".pair-code")?.textContent?.trim() ?? ""), null, { timeout: 5000 });
    const host = await ctx.newPage();
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForSelector(".pair-input", { timeout: 5000 });
    await host.fill(".pair-input", (await tv.textContent(".pair-code"))!.trim());
    await host.click(".pair-card button[type=submit]");
    await tv.waitForSelector(".poster img", { timeout: 10000 }).catch(async (e) => { await tv.screenshot({ path: join(OUT, "fail-display.png") }); throw e; });
    const seen: string[] = [];
    const dots = await tv.evaluate(() => document.querySelectorAll(".holding-panel .slots i").length);
    for (let i = 0; i < 32 && seen.length < 3; i++) {
      const src = await tv.evaluate(() => document.querySelector<HTMLImageElement>(".poster img")?.getAttribute("src") ?? "");
      if (src && seen[seen.length - 1] !== src && !seen.includes(src)) {
        seen.push(src);
        await tv.waitForTimeout(700);
        await tv.screenshot({ path: join(OUT, `0${2 + seen.length}-display-poster-${seen.length}.png`) });
      }
      await tv.waitForTimeout(500);
    }
    check(dots === 3, `the holding page has one dot per poster (${dots})`);
    check(seen.length === 3 && new Set(seen).size === 3, `the display gives each poster its own turn: ${seen.join(", ")}`);
    // The rotation follows the server clock, so it can start at any poster; the order must be C, B, A from there.
    const ring = want.map((w) => "/theme/" + w);
    const start = ring.findIndex((r) => seen[0]?.includes(r));
    check(start >= 0 && seen.every((s, k) => s.includes(ring[(start + k) % 3]!)), "in the saved order");
    await host.close();

    // Remove one.
    await p.reload();
    await p.waitForSelector("[role=tab]", { timeout: 5000 });
    await p.click('[role=tab]:has-text("Holding page")');
    await p.waitForSelector(".poster-row img.poster-thumb", { timeout: 5000 });
    await p.click('button[aria-label="Remove poster 2"]');
    await p.click('.tabs > div:not([hidden]) button[type=submit]');
    await p.waitForFunction(() => /Saved/.test(document.body.innerText), null, { timeout: 5000 });
    const after = await get();
    check(JSON.stringify(after.holding.posters) === JSON.stringify([want[0], want[2]]), `Remove poster 2 leaves two: ${after.holding.posters.join(", ")}`);
    const addBack = await p.evaluate(() => (document.querySelector("#poster-file")?.closest("label") as HTMLElement | null)?.hidden === false);
    check(addBack, "with two, \"Add another poster\" is back");

    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(300);
    const scroll = await p.evaluate(() => document.documentElement.scrollWidth);
    await p.locator(".poster-row").first().scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(OUT, "06-phone.png") });
    check(scroll <= 390, `phone: no sideways scrolling (${scroll})`);
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`posters browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`posters browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
