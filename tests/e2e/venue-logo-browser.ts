// The venue logo on the display (UI-69, Cas 2026-12-01: "way too small on the holding page").
// A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/venue-logo-browser.ts [outDir]
//
// With a square logo and a wide one, on a paired display at 1920x1080 and 1280x720:
// - lobby and holding page: a taller header with the logo at least 10% of the screen height,
//   and nothing pushed off the screen (the room code and the panels end above the footer);
// - question screens: the logo is a modest 6% of the screen height, so the question leads;
// - team phones: the logo leads the join screen (instead of the Lock-In mark) and tops the lobby.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/venue-logo-browser");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const problems: string[] = [];
const results: string[] = [];
const check = (good: boolean, what: string) => { results.push(`${good ? "PASS" : "FAIL"} ${what}`); if (!good) problems.push(what); };

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "logo-quiz", title: "Logo Quiz", updatedAt: "2026-12-01T10:00:00.000Z", settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: "r-lg000000", title: "Music", questions: [{ id: "q-lg000000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } }] }],
  suddenDeath: [],
};

const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
const LOGOS = {
  square: svg(512, 512, '<rect width="512" height="512" rx="96" fill="#1d3b2a"/><circle cx="256" cy="256" r="150" fill="#f79b28"/>'),
  wide: svg(1200, 300, '<rect width="1200" height="300" rx="40" fill="#1d3b2a"/><circle cx="150" cy="150" r="100" fill="#f79b28"/><rect x="300" y="110" width="820" height="80" rx="20" fill="#f4ecd8"/>'),
};

const themeFile = (kind: keyof typeof LOGOS) => JSON.stringify({
  format: "lockin.theme-export/1", exportedBy: "venue-logo check",
  theme: { format: "lockin.theme/1", label: `Logo ${kind}`, name: "The Test Arms", logo: `assets/logo-${kind}00000001.svg`, colours: { accent: "#f79b28" }, countdown: "ring", displayBackground: null, copy: {} },
  assets: { [`logo-${kind}00000001.svg`]: Buffer.from(LOGOS[kind]).toString("base64") },
});

/** Logo height as a share of the screen height, and whether the screen's content ends above the footer. */
const measure = (p: Page) => p.evaluate(() => {
  const img = document.querySelector<HTMLImageElement>(".display-head img.venue-logo");
  const foot = document.querySelector<HTMLElement>(".display-foot")!.getBoundingClientRect().top;
  const main = document.querySelector<HTMLElement>(".display-main")!;
  let bottom = 0, right = 0;
  for (const el of main.querySelectorAll<HTMLElement>("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
    bottom = Math.max(bottom, r.bottom); right = Math.max(right, r.right);
  }
  return {
    logo: img ? img.getBoundingClientRect().height / innerHeight : 0,
    fits: bottom <= foot + 1 && right <= innerWidth - 1 && document.documentElement.scrollHeight <= innerHeight,
    over: `bottom ${Math.round(bottom)} / foot ${Math.round(foot)}, right ${Math.round(right)} / ${innerWidth}`,
  };
});

async function run(kind: keyof typeof LOGOS, size: [number, number], screen: "lobby" | "holding") {
  const port = 26000 + Math.floor(Math.random() * 2000);
  const pub = `http://127.0.0.1:${port}`;
  const dir = tempDataDir("lockin-logo-");
  writeQuiz(dir, quiz);
  const night = new Night(dir, { port, publicUrl: pub });
  await night.start();
  const browser = await chromium.launch();
  try {
    const h = { cookie: night.cookie, origin: pub, "content-type": "application/json" };
    const imp = await fetch(`${pub}/api/themes/import?name=logo.json`, { method: "POST", headers: h, body: themeFile(kind) });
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

    const label = `${kind} logo, ${size[0]}x${size[1]}`;
    await ok(night.host, "night.open", { quizId: quiz.id, plannedStart: screen === "holding" ? Date.now() + 10 * 60_000 : null });
    for (let i = 0; i < 4; i++) await night.join(night.hostView().night!.roomCode, `Team ${i + 1}`);
    await d.waitForSelector(`.display-screen.welcome`, { timeout: 5000 });
    // The holding page takes turns through its panels: check each one it shows in 4 turns.
    const seen = new Set<string>();
    for (let turn = 0; turn < (screen === "holding" ? 4 : 1); turn++) {
      await d.waitForTimeout(turn === 0 ? 1200 : 0);
      const panel = await d.evaluate(() => document.querySelector(".panel-title, .overline, .lobby-count")?.textContent?.trim() ?? "");
      if (!seen.has(panel)) {
        seen.add(panel);
        const m = await measure(d);
        await d.screenshot({ path: join(OUT, `${kind}-${size[0]}-${screen}-${seen.size}.png`) });
        check(m.logo >= 0.1 && m.fits, `${label}, ${screen} (${panel || "first panel"}): logo ${(m.logo * 100).toFixed(1)}% of the height, fits ${m.fits} (${m.over})`);
      }
      if (screen === "holding") await d.waitForFunction((p) => (document.querySelector(".panel-title, .overline, .lobby-count")?.textContent?.trim() ?? "") !== p, panel, { timeout: 15000 }).catch(() => {});
    }
    if (screen === "lobby" && size[0] === 1920) {
      // Phones (UI-69, Cas chose "Yes, on join and lobby"): the logo leads the join screen and tops the lobby.
      const ph = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
      ph.on("pageerror", (e) => problems.push(`phone: page error: ${e.message}`));
      await ph.goto(`${pub}${new URL(night.hostView().night!.joinUrl).pathname}`);
      const logoOn = (sel: string) => ph.waitForFunction((s) => {
        const i = document.querySelector<HTMLImageElement>(s);
        return !!i && i.complete && i.naturalWidth > 0 ? Math.round(i.getBoundingClientRect().height) : 0;
      }, sel, { timeout: 5000 }).then((h) => h.jsonValue(), () => 0);
      const joinH = await logoOn(".join-logo");
      const markHidden = await ph.evaluate(() => (document.querySelector(".brand > span") as HTMLElement | null)?.hidden ?? true);
      await ph.screenshot({ path: join(OUT, `${kind}-phone-join.png`) });
      await ph.fill("#team-name", "Logo Team");
      await ph.click(".ph-foot .btn.primary");
      await ph.waitForSelector(".ph-top .team", { timeout: 5000 });
      const lobbyH = await logoOn(".lobby-logo");
      const scroll = await ph.evaluate(() => document.documentElement.scrollWidth);
      await ph.screenshot({ path: join(OUT, `${kind}-phone-lobby.png`) });
      check(joinH >= 80 && markHidden && lobbyH >= 80 && scroll <= 390, `${kind} logo, phone: join logo ${joinH} px (Lock-In mark hidden ${markHidden}), lobby logo ${lobbyH} px, width ${scroll}`);
    }
    if (screen === "lobby") {
      await ok(night.host, "quiz.start");
      await ok(night.host, "round.start");
      await ok(night.host, "question.next");
      await d.waitForSelector(".question-main", { timeout: 5000 });
      await d.waitForTimeout(800);
      const q = await measure(d);
      await d.screenshot({ path: join(OUT, `${kind}-${size[0]}-question.png`) });
      check(q.logo > 0.05 && q.logo < 0.07 && q.fits, `${label}, question: logo ${(q.logo * 100).toFixed(1)}% of the height (modest), fits ${q.fits}`);
    }
  } finally {
    await browser.close();
    await night.stop();
  }
}

async function main() {
  for (const kind of ["square", "wide"] as const) {
    for (const size of [[1920, 1080], [1280, 720]] as [number, number][]) {
      await run(kind, size, "lobby");
      await run(kind, size, "holding");
    }
  }
  console.log(results.join("\n"));
  if (problems.length > 0) throw new Error(`venue logo browser check failed:\n  ${problems.join("\n  ")}`);
  console.log(`venue logo browser check passed; screenshots in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
