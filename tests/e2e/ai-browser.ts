// AI help in Venue settings, in a real browser against the real server process. A Playwright
// check, not a bun test; part of tools/browser/checks.ts. No AI key and no AI calls: this checks
// the tab, its switches, the limit and that saving another tab keeps the AI settings.
//
//   bun tests/e2e/ai-browser.ts [outDir]

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/ai-browser");
const PORT = 28000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const problems: string[] = [];
const results: string[] = [];
const check = (pass: boolean, what: string) => { results.push(`${pass ? "PASS" : "FAIL"} ${what}`); if (!pass) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-ai-");
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const venue = async () => (await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json()) as { ai: { enabled: boolean; features: Record<string, boolean>; monthlyCapUsd: number }; joinApproval: boolean };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    const [cname, cvalue] = night.cookie.split("=");
    await ctx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await ctx.newPage();
    watch("console", host);

    await host.goto(`${PUBLIC}/host/brand#ai`);
    await host.waitForSelector("#ai-enabled", { state: "visible", timeout: 5000 });
    await host.waitForFunction(() => document.querySelector(".ai-status .pill")?.textContent !== "Checking", null, { timeout: 5000 }).catch(() => {});
    const pill = (await host.textContent(".ai-status .pill"))?.trim() ?? "";
    if (!process.env.ANTHROPIC_API_KEY) {
      check(pill === "No key", `with no key on the server the status says "${pill}"`);
      check(await host.isDisabled(".ai-status button"), "Test the key is greyed out without a key");
    }
    check(!(await host.isChecked("#ai-enabled")), "Use AI help is off by default");
    for (const f of ["brewmaster", "bouncer", "ref", "regular"]) {
      check(!(await host.isChecked(`#ai-${f}`)) && (await host.isDisabled(`#ai-${f}`)), `${f} is off, and can't be switched on while AI help is off`);
    }
    const capText = await host.inputValue("#ai-cap");
    check(capText === "5", `the monthly limit starts at $${capText}`);
    const cost = (await host.textContent(".ai-cost")) ?? "";
    check(/Lock-In takes nothing/.test(cost) && /Anthropic Console/.test(cost), "the cost card says the venue pays Anthropic and to set a limit there too");
    await host.screenshot({ path: join(OUT, "01-ai-help-off.png"), fullPage: true });

    await host.check("#ai-enabled");
    check(await host.isEnabled("#ai-ref"), "with AI help on, the feature switches can be used");
    await host.check("#ai-ref");
    await host.fill("#ai-cap", "12");
    await host.click(".ai-tab button[type=submit]");
    await host.waitForSelector(".ai-tab .ok-box:not([hidden])", { timeout: 5000 }).catch(() => {});
    let v = await venue();
    check(v.ai.enabled && v.ai.features.ref === true && v.ai.features.regular === false && v.ai.monthlyCapUsd === 12, `Save writes the AI settings: ${JSON.stringify(v.ai)}`);
    await host.screenshot({ path: join(OUT, "02-ai-help-ref-on.png"), fullPage: true });

    // Another tab's Save keeps them (every tab sends the whole venue file).
    await host.goto(`${PUBLIC}/host/brand#teams`);
    await host.waitForSelector("#join-approval", { state: "visible", timeout: 5000 });
    await host.check("#join-approval");
    await host.click(".joining button[type=submit]");
    await host.waitForSelector(".joining .ok-box:not([hidden])", { timeout: 5000 }).catch(() => {});
    v = await venue();
    check(v.joinApproval && v.ai.enabled && v.ai.features.ref === true && v.ai.monthlyCapUsd === 12, "saving the Teams tab keeps the AI settings");

    // A limit out of range: the browser stops the form (min 1, max 500), and the server refuses it too.
    await host.goto(`${PUBLIC}/host/brand#ai`);
    await host.waitForSelector("#ai-cap", { state: "visible", timeout: 5000 });
    await host.fill("#ai-cap", "0");
    check(!(await host.$eval("#ai-cap", (el: HTMLInputElement) => el.checkValidity())), "a $0 limit is not valid in the form");
    await host.click(".ai-tab button[type=submit]");
    await host.waitForTimeout(500);
    const put = await fetch(`${PUBLIC}/api/venue`, { method: "PUT", headers: { cookie: night.cookie, origin: PUBLIC, "content-type": "application/json" }, body: JSON.stringify({ ...(await venue()), ai: { enabled: true, monthlyCapUsd: 0 } }) });
    const err = put.status === 400 ? ((await put.json()) as { error: { message: string } }).error.message : "";
    check(/monthly AI limit/.test(err), `the server refuses a $0 limit: "${err.slice(0, 80)}"`);
    check((await venue()).ai.monthlyCapUsd === 12, "the saved limit is unchanged");

    await host.setViewportSize({ width: 390, height: 844 });
    await host.click(".ai-tab button.btn.ghost:not(.small)");   // Cancel
    await host.waitForTimeout(300);
    const wide = await host.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!wide, "no sideways scrolling on a phone");
    await host.screenshot({ path: join(OUT, "03-ai-help-phone.png"), fullPage: true });
  } finally {
    await browser.close();
    await night.stop?.();
  }
  console.log(results.join("\n"));
  if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`\nAI help: all ${results.length} checks passed. Screenshots in ${OUT}`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
