// Real-device UI bugs (docs/UI-BUGS.md), each checked in a real browser against the real server
// process. A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/ui-bugs-browser.ts [outDir]
//
// UI-01: Run night, Open a night: a quiz that is not ready shows its problem text, never
//        "[object Object]", and "1 round", not "1 rounds".
// UI-16: leaving a page with unsaved changes through a link asks in the design system's dialog.
// UI-18: Branding, going from Holding page to Prizes shows the Prizes tab (it was blank).
// UI-20: Holding page, a panel that is switched off stays in the list (it disappeared).
// UI-23: Holding page, how long each panel shows is a venue setting (it was a fixed 12 s).
// UI-22: Holding page, a Poster panel shows the venue's uploaded picture.
// UI-24: Run night on a phone (390 px): nothing is cut off and the Night menu is in reach.
// UI-25: Venue settings, the prizes tab says "Default prizes".
// UI-26: Venue settings, a Displays tab lists the paired TVs and can pair or unpair them.
// UI-27: the quiz builder uses Venue settings' page head (title, tabs) and settings cards.
// UI-28: the server's version shows after the credit on the host console, the display and the phone.
// UI-29: the builder's "Add a picture" button has its text in the middle.
// UI-30: the host console's header stays at the top when the page scrolls.
// UI-31: the builder's Settings tab lines its labels and controls up in two columns.
// UI-32: the host home page shows the Lock-In lockup and Cas's animated "Last orders" artwork.
// UI-33: Venue settings has Quiz defaults; a new quiz starts with them.
// UI-34: the Quizzes list has a title search and an All / Ready / Needs work filter.
// UI-35: the console shows a loader (the mark's ring turning) instead of "Loading…" text.
// UI-36: every console page lines up with the nav's left edge.
// UI-37: selects are styled like the other fields, not the browser's own.
// UI-38: console pages are a centred column (at most 1200 px, at least 48 px each side on a laptop).
// UI-39: page loaders are centred.
// UI-40: the open select list is styled where the browser allows it (customizable select).
// UI-41: the builder's delete buttons ask with the console's own dialog, not the browser's confirm().
// UI-42: Quiz Settings sits in two columns of cards on a laptop, so it needs little scrolling.
// UI-43: a quiz that isn't ready lists what needs fixing in a popover under the header's pill
//        (each line goes to the problem); the Settings tab no longer carries the whole list.
// UI-44: the home page's text and artwork sit together in the middle, without a wide gap.
// UI-45: deleting a question keeps the builder working (no Arrow error).
// UI-46: Quiz defaults' Halftime names Halfway's round and can be set to a round.
// UI-47: a prize can have a picture: uploaded in Default prizes or Prizes tonight, shown on the display and phones.
// UI-48..UI-56: the consistency review: section titles, History's head, dialog titles, nav size.
// UI-57: the builder's left nav lists rounds only, with their titles; a question has a back link to its round.
// UI-84: a new round or question puts the cursor in its first field.
// UI-58: deleting a round keeps the builder working (no Arrow error), and the next round is selected.
// UI-59: "What needs fixing" closes on a click outside it and on Escape.
// UI-60: options that wrap in a settings card each fill their line, with the card's padding round them.
// UI-61: the team cap is called "Team limit".
// UI-62: a sudden-death question can have a picture (builder; display and phones show it).
// UI-67: an untitled round takes the category name of questions imported from Open Trivia DB.
// UI-87: "Remove question" on a Bouncer finding deletes that question after a confirm (AI mocked).
// UI-65: Run night shows the credit footer, under the console when a night is open.
// UI-70: an empty lobby shows Start the quiz greyed out with a hint, not a bare "Waiting…".
// UI-64: the outline column grows with the page gutter, so wide screens keep the round titles.
// UI-63: in-page "#" links (the builder outline, back links) never ask "Leave without saving?".
// UI-02: a phone that has joined does not show the lobby pool ("Name your team...") on its
//        lobby screen; that pool is for the join page and the display (copy-review.md).

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night, ok } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/ui-bugs-browser");
const PORT = 20000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// One round, two questions, the second with no answer yet: not ready.
const notReady = {
  format: QUIZ_FORMAT, id: "not-ready", title: "Test Quiz", updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [{ id: "r-ui000000", title: "Round 1", questions: [
    { id: "q-ui100000", text: "Who made Rumours?", answer: { type: "text", accepted: ["Fleetwood Mac"] } },
    { id: "q-ui200000", text: "Who made Abbey Road?", answer: { type: "text", accepted: [""] } },
  ] }],
  suddenDeath: [],
} as unknown as QuizFile;

const ready: QuizFile = {
  format: QUIZ_FORMAT, id: "ready", title: "Ready Quiz", updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, timerSeconds: 60 },
  rounds: [{ id: "r-ui100000", title: "Round 1", questions: [
    { id: "q-ui300000", text: "What is the capital of England?", answer: { type: "text", accepted: ["London"] } },
    { id: "q-ui400000", text: "What is the capital of France?", answer: { type: "text", accepted: ["Paris"] } },
  ] }],
  suddenDeath: [],
};

// Three rounds, for deleting one (UI-58).
const threeRounds: QuizFile = {
  format: QUIZ_FORMAT, id: "three-rounds", title: "Three Rounds", updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: ["Music", "Film", "Sport"].map((title, i) => ({ id: `r-ui90000${i}`, title, questions: [
    { id: `q-ui90000${i}`, text: `${title} question`, answer: { type: "text", accepted: ["x"] } },
  ] })),
  suddenDeath: [],
};

// Two rounds of 2 and 1 questions, for the Quizzes row's count (UI-73).
const uneven: QuizFile = {
  format: QUIZ_FORMAT, id: "uneven", title: "Uneven Rounds", updatedAt: "2026-11-24T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS },
  rounds: [["Maps", 2], ["Pubs", 1]].map(([title, n], i) => ({ id: `r-ui95000${i}`, title: title as string, questions: Array.from({ length: n as number }, (_, k) => (
    { id: `q-ui95${i}${k}00`, text: `${title} question ${k + 1}`, answer: { type: "text" as const, accepted: ["x"] } })) })),
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-ui-bugs-");
  writeQuiz(dataDir, notReady);
  writeQuiz(dataDir, ready);
  writeQuiz(dataDir, threeRounds);
  writeQuiz(dataDir, uneven);
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch();
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message} (after ${results.length} checks)`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  try {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const [cname, cvalue] = night.cookie.split("=");
    await hostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const host = await hostCtx.newPage();
    watch("console", host);

    // UI-01
    await host.goto(`${PUBLIC}/host/run`);
    await host.waitForFunction(() => !!document.querySelector(".quiz-pick .q-title")?.textContent, null, { timeout: 5000 });
    const row = await host.evaluate(() => {
      const li = document.querySelector(".quiz-pick li:not([hidden])")!;
      return { counts: li.querySelector(".muted.s")?.textContent ?? "", problems: li.querySelector(".problems")?.textContent ?? "" };
    });
    await host.screenshot({ path: join(OUT, "ui-01-open-night.png") });
    check(!row.problems.includes("[object Object]") && row.problems.trim().length > 0, `UI-01 not-ready reason is text: "${row.problems}"`);
    check(row.counts === "1 round · 2 questions", `UI-01 counts read "${row.counts}"`);

    // UI-65: Run night shows the console's credit footer like every other console page
    const creditShown = () => host.evaluate(() => {
      const c = document.querySelector<HTMLElement>(".host-credit");
      return !!c && c.offsetParent !== null && c.getBoundingClientRect().height > 0;
    });
    const creditBefore = await creditShown();
    check(creditBefore, `UI-65 Run night (no night open) shows the credit footer: ${creditBefore}`);

    // a paired display (the TV)
    const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    watch("display", tv);
    await tv.goto(`${PUBLIC}/display`);
    await tv.waitForFunction(() => /^[0-9]{6}$/.test(document.querySelector(".pair-code")?.textContent?.trim() ?? ""), null, { timeout: 5000 });
    await host.fill(".pair-input", (await tv.textContent(".pair-code"))!.trim());
    await host.click(".pair-card button[type=submit]");
    await tv.waitForFunction(() => !document.querySelector(".pair-code"), null, { timeout: 5000 });
    const footer = () => tv.evaluate(() => document.querySelector(".display-voice")?.textContent ?? "");

    // UI-02
    const { roomCode } = await night.cmd("night.open", { quizId: ready.id }) as { roomCode: string };
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    watch("phone", phone);
    await phone.goto(`${PUBLIC}${new URL(night.hostView().night!.joinUrl).pathname}`);
    const joinLine = await phone.waitForSelector(".voice", { timeout: 5000 }).then(() => true, () => false);
    check(joinLine, `UI-02 the join page shows a lobby line (room ${roomCode})`);

    await host.waitForSelector("body.night-open", { timeout: 5000 });
    await host.waitForTimeout(300);
    const creditLive = await creditShown();
    const creditTop = await host.evaluate(() => Math.round(document.querySelector(".host-credit")!.getBoundingClientRect().top + scrollY));
    await host.screenshot({ path: join(OUT, "ui-65-run-night-footer.png"), fullPage: true });
    check(creditLive && creditTop >= 900, `UI-65 Run night with a night open shows the credit under the console (top ${creditTop} px): ${creditLive}`);

    // UI-70: with no teams yet the next-step button says Start the quiz (greyed out) with a hint, not "Waiting…"
    const nextNoTeams = await host.evaluate(() => {
      const b = document.querySelector<HTMLButtonElement>(".run-foot .btn.next");
      return { label: b?.textContent?.trim() ?? "", disabled: !!b?.disabled, hint: document.querySelector(".run-foot .next-hint")?.textContent?.trim() ?? "" };
    });
    check(nextNoTeams.label === "Start the quiz" && nextNoTeams.disabled && /first team joins/.test(nextNoTeams.hint),
      `UI-70 lobby with no teams: button "${nextNoTeams.label}" (disabled ${nextNoTeams.disabled}), hint "${nextNoTeams.hint}"`);

    // UI-72: while a night runs, its quiz says "Go to tonight's night", the other ready quizzes show a
    // greyed Open night, and a banner names the running night. UI-73: an uneven quiz's row says its
    // question count once.
    const lib72 = await hostCtx.newPage();
    watch("library during a night", lib72);
    await lib72.goto(`${PUBLIC}/host/build`);
    await lib72.waitForSelector("#lib-search", { timeout: 5000 });
    const rows72 = await lib72.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>(".lib tbody tr")].map((r) => [
      r.querySelector(".lib-name a")?.textContent?.trim() ?? "",
      { status: r.querySelector(".lib-status")?.textContent?.trim() ?? "", link: r.querySelector<HTMLAnchorElement>(".lib-status a.go")?.getAttribute("href") ?? "", off: !!r.querySelector(".lib-status .go.off"), meta: r.querySelector(".lib-meta")?.textContent?.trim() ?? "" },
    ])));
    const banner72 = await lib72.evaluate(() => ({ text: document.querySelector(".banner.running-night")?.textContent?.replace(/\s+/g, " ").trim() ?? "", link: document.querySelector<HTMLAnchorElement>(".banner.running-night a")?.getAttribute("href") ?? "" }));
    await lib72.screenshot({ path: join(OUT, "ui-72-quizzes-while-a-night-runs.png"), fullPage: true });
    check(rows72["Ready Quiz"]?.status === "Go to tonight's night →" && rows72["Ready Quiz"]?.link === "/host/run", `UI-72 the running quiz: "${rows72["Ready Quiz"]?.status}" -> ${rows72["Ready Quiz"]?.link}`);
    check(!!rows72["Three Rounds"]?.off && rows72["Three Rounds"]?.status === "Open night" && rows72["Three Rounds"]?.link === "", `UI-72 another ready quiz: greyed "${rows72["Three Rounds"]?.status}", no link`);
    check(/Running now.*Ready Quiz/.test(banner72.text) && banner72.link === "/host/run", `UI-72 banner: "${banner72.text}" -> ${banner72.link}`);
    check(rows72["Uneven Rounds"]?.meta === "2 rounds · 3 questions", `UI-73 uneven quiz row: "${rows72["Uneven Rounds"]?.meta}"`);
    // UI-82: after a duplicate (and a delete) the list shows once, not twice, while a night runs
    const copies82 = () => lib72.evaluate(() => ({ tools: document.querySelectorAll(".lib-tools").length, banners: document.querySelectorAll(".banner.running-night").length, tables: document.querySelectorAll("table.lib").length }));
    const row82 = (t: string) => lib72.locator(".lib tbody tr", { has: lib72.locator(".lib-name a", { hasText: new RegExp(`^${t}$`) }) }).first();
    await row82("Three Rounds").locator("button.more").click();
    await lib72.locator('.menu:not([hidden]) [role=menuitem]', { hasText: "Duplicate" }).click();
    await lib72.locator("dialog.dlg input").fill("Copy of Three Rounds");
    await lib72.locator('dialog.dlg button[type=submit]').click();
    await lib72.waitForSelector('.lib-name a:text-is("Copy of Three Rounds")', { timeout: 5000 });
    await lib72.waitForTimeout(400);
    const afterCopy = await copies82();
    await row82("Copy of Three Rounds").locator("button.more").click();
    await lib72.locator('.menu:not([hidden]) [role=menuitem]', { hasText: "Delete" }).first().click();
    await lib72.locator('dialog.dlg button[type=submit]').click();
    await lib72.waitForFunction(() => ![...document.querySelectorAll(".lib-name a")].some((a) => a.textContent?.trim() === "Copy of Three Rounds"), null, { timeout: 5000 });
    await lib72.waitForTimeout(400);
    const afterDelete = await copies82();
    await lib72.screenshot({ path: join(OUT, "ui-82-quizzes-after-delete.png"), fullPage: true });
    check(afterCopy.tools === 1 && afterCopy.banners === 1 && afterCopy.tables === 1 && afterDelete.tools === 1 && afterDelete.banners === 1 && afterDelete.tables === 1,
      `UI-82 the Quizzes list shows once after a duplicate ${JSON.stringify(afterCopy)} and a delete ${JSON.stringify(afterDelete)}`);
    await lib72.close();

    // UI-28: the version shows after the credit on the phone and the display
    const version = (await (await fetch(`${PUBLIC}/api/ping`)).json() as { version: string }).version;
    const shownOn = (p: Page, sel: string) => p.waitForFunction((s) => document.querySelector(s)?.textContent ?? "", sel, { timeout: 5000 }).then((h) => h.jsonValue(), () => "");
    const phoneVersion = await shownOn(phone, ".credit .app-version");
    const tvVersion = await shownOn(tv, ".display-credit .app-version");
    check(phoneVersion === `v${version}` && tvVersion === `v${version}`, `UI-28 phone shows "${phoneVersion}", display shows "${tvVersion}" (server ${version})`);
    await phone.fill("#team-name", "Test Team");
    await phone.click(".ph-foot .btn.primary");
    await phone.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "Test Team", null, { timeout: 5000 });
    await phone.waitForTimeout(300);
    await phone.screenshot({ path: join(OUT, "ui-02-phone-lobby.png") });
    const lobbyLine = await phone.evaluate(() => [...document.querySelectorAll<HTMLElement>(".voice")].filter((e) => e.offsetParent !== null).map((e) => e.textContent).join(" | "));
    check(lobbyLine === "", `UI-02 the joined phone's lobby shows no join line: "${lobbyLine}"`);

    // UI-08: the team_joined line leaves the display's footer after FLASH_MS (6 s), lobby and holding page
    const joinedNow = await footer();
    await night.cmd("night.update", { plannedStart: Date.now() + 20 * 60_000 });
    await tv.waitForTimeout(7500);
    const joinedLater = await footer();
    await tv.screenshot({ path: join(OUT, "ui-08-holding-footer.png") });
    check(/Test Team/.test(joinedNow), `UI-08 the display says the team joined: "${joinedNow}"`);
    check(!/Test Team/.test(joinedLater), `UI-08 7.5 s later the join line has gone: "${joinedLater}"`);

    // UI-13: reveal tally dots match "N of M teams got it", also on the second reveal
    const t2 = await night.join(roomCode, "Second");
    const t3 = await night.join(roomCode, "Third");
    await night.cmd("night.update", { plannedStart: null });
    await night.cmd("quiz.start");
    await night.cmd("round.start");
    const answerAll = async (qid: string, right: string, rightTeams: number) => {
      await night.cmd("question.next");
      await phone.waitForSelector("input.input:not(#team-name)", { timeout: 5000 }).catch(() => {});
      for (const [i, t] of [t2, t3].entries()) {
        await ok(t.c, "answer.submit", { questionId: qid, value: { type: "text", text: i < rightTeams ? right : "Nope" } });
      }
      await night.cmd("lock");
    };
    await answerAll("q-ui300000", "London", 2);
    await answerAll("q-ui400000", "Paris", 1);
    await night.cmd("round.finish");
    await Bun.sleep(300);

    // UI-71: answers already right show Accept and Reject by default; with the venue's
    // checkAutoMarked off they show a Right badge and Change, and Change brings the buttons back.
    const putVenue = async (patch: Record<string, unknown>) => {
      const v = await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json() as Record<string, unknown>;
      const r = await fetch(`${PUBLIC}/api/venue`, { method: "PUT", headers: { cookie: night.cookie, origin: PUBLIC, "Content-Type": "application/json" }, body: JSON.stringify({ ...v, ...patch }) });
      if (!r.ok) throw new Error(`PUT /api/venue ${r.status}`);
    };
    const parisRow = () => host.evaluate(() => {
      const li = [...document.querySelectorAll<HTMLElement>(".mark-q .group")].find((x) => x.offsetParent !== null && x.querySelector(".a")?.textContent?.trim() === "Paris");
      const shown = (sel: string) => { const b = li?.querySelector<HTMLElement>(sel); return !!b && !b.hidden && b.offsetParent !== null; };
      const btn = (t: string) => [...(li?.querySelectorAll<HTMLButtonElement>("button.btn") ?? [])].find((b) => b.textContent?.includes(t));
      return { found: !!li, accept: !!btn("Accept") && !btn("Accept")!.hidden, reject: !!btn("Reject") && !btn("Reject")!.hidden, change: shown(".change-mark"), right: shown(".pill.ok") };
    });
    await host.locator(".q-tab:visible", { hasText: "Q2" }).first().click();
    await host.waitForTimeout(300);
    const before71 = await parisRow();
    check(before71.found && before71.accept && before71.reject && !before71.change, `UI-71 default: Paris (already right) shows Accept and Reject, no Change: ${JSON.stringify(before71)}`);
    await putVenue({ checkAutoMarked: false });
    await Bun.sleep(2100); // the engine reads the venue file at most every 2 s
    await night.cmd("night.update", { plannedStart: null }); // any change sends the host a fresh view
    await host.waitForTimeout(500);
    const off71 = await parisRow();
    await host.screenshot({ path: join(OUT, "ui-71-marking-just-right.png"), fullPage: true });
    check(off71.found && !off71.accept && !off71.reject && off71.change && off71.right, `UI-71 "Just mark them right": Paris shows Right and Change, no buttons: ${JSON.stringify(off71)}`);
    const nopeButtons = await host.evaluate(() => {
      const li = [...document.querySelectorAll<HTMLElement>(".mark-q .group")].find((x) => x.offsetParent !== null && x.querySelector(".a")?.textContent?.trim() === "Nope");
      return [...(li?.querySelectorAll<HTMLButtonElement>("button.btn") ?? [])].filter((b) => !b.hidden).length;
    });
    check(nopeButtons === 2, `UI-71 a pending answer still has Accept and Reject: ${nopeButtons} buttons`);
    // UI-80: rejecting the pending answer settles it the same way: Wrong badge and Change, no buttons
    await host.locator(".mark-q .group:visible", { hasText: "Nope" }).locator("button.btn", { hasText: "Reject" }).click();
    await host.waitForTimeout(500);
    const nope80 = await host.evaluate(() => {
      const li = [...document.querySelectorAll<HTMLElement>(".mark-q .group")].find((x) => x.offsetParent !== null && x.querySelector(".a")?.textContent?.trim() === "Nope");
      const vis = (el: Element | null | undefined) => !!el && (el as HTMLElement).offsetParent !== null;
      return { buttons: [...(li?.querySelectorAll<HTMLButtonElement>("button.btn") ?? [])].filter(vis).length, change: vis(li?.querySelector(".change-mark")), wrong: [...(li?.querySelectorAll(".pill") ?? [])].some((p) => vis(p) && p.textContent?.trim() === "Wrong") };
    });
    check(nope80.buttons === 0 && nope80.change && nope80.wrong, `UI-80 a rejected answer shows Wrong and Change, no buttons: ${JSON.stringify(nope80)}`);
    await host.locator(".mark-q .group:visible", { hasText: "Paris" }).locator(".change-mark").click();
    await host.waitForTimeout(200);
    const opened71 = await parisRow();
    check(opened71.accept && opened71.reject && !opened71.change, `UI-71 Change brings Accept and Reject back for that answer: ${JSON.stringify(opened71)}`);
    await putVenue({ checkAutoMarked: true });

    // UI-77: on a short window the sticky "On the display now" footer covers rows while they scroll
    // by, but at the bottom of the page every answer row sits clear of it, and the footer has a top edge.
    await host.setViewportSize({ width: 1280, height: 560 });
    await host.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await host.waitForTimeout(300);
    const clear77 = await host.evaluate(() => {
      const foot = document.querySelector<HTMLElement>(".run-foot")!.getBoundingClientRect();
      const rows = [...document.querySelectorAll<HTMLElement>(".mark-q .group")].filter((x) => x.offsetParent !== null);
      const last = rows[rows.length - 1]!.getBoundingClientRect();
      const edge = getComputedStyle(document.querySelector<HTMLElement>(".run-foot")!).boxShadow !== "none" || getComputedStyle(document.querySelector<HTMLElement>(".run-foot")!).borderTopStyle !== "none";
      return { lastBottom: Math.round(last.bottom), footTop: Math.round(foot.top), edge };
    });
    await host.screenshot({ path: join(OUT, "ui-77-marking-short-window.png") });
    await host.setViewportSize({ width: 1280, height: 900 });
    check(clear77.lastBottom <= clear77.footTop && clear77.edge, `UI-77 scrolled to the bottom, the last answer row (bottom ${clear77.lastBottom}) is above the footer (top ${clear77.footTop}); footer has a top edge: ${clear77.edge}`);

    for (const m of night.hostView().marking!.questions) for (const g of m.groups.filter((x) => x.mark === "pending")) {
      await ok(night.host, "mark.group", { questionId: m.question.id, key: g.key, mark: "wrong" });
    }
    const dots = () => tv.evaluate(() => {
      const tally = document.querySelector(".tally");
      return { filled: tally?.querySelectorAll("i.ok").length ?? -1, text: tally?.textContent?.trim() ?? "" };
    });
    await night.cmd("reveal.start");
    await tv.waitForTimeout(1800);
    const first = await dots();
    await night.cmd("reveal.next");
    await tv.waitForTimeout(1800);
    const second = await dots();
    await tv.screenshot({ path: join(OUT, "ui-13-reveal-q2.png") });
    check(first.filled === 2 && /2 of 3/.test(first.text), `UI-13 first reveal: ${first.filled} dots, "${first.text}"`);
    check(second.filled === 1 && /1 of 3/.test(second.text), `UI-13 second reveal: ${second.filled} dots, "${second.text}"`);

    // UI-24: Run night on a phone, mid-reveal
    const phoneHostCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phoneHostCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
    const phoneHost = await phoneHostCtx.newPage();
    watch("console-phone", phoneHost);
    await phoneHost.goto(`${PUBLIC}/host/run`);
    await phoneHost.waitForSelector(".menu-btn", { timeout: 5000 });
    await phoneHost.waitForTimeout(300);
    await phoneHost.screenshot({ path: join(OUT, "ui-23-run-phone.png"), fullPage: true });
    const fit = await phoneHost.evaluate(() => {
      const r = document.querySelector(".menu-btn")!.getBoundingClientRect();
      return { pageWidth: document.documentElement.scrollWidth, menuRight: Math.round(r.right) };
    });
    check(fit.pageWidth <= 390 && fit.menuRight <= 390, `UI-24 the phone page is ${fit.pageWidth} px wide, the Night menu ends at ${fit.menuRight} px`);
    await phoneHostCtx.close();

    // UI-18: tabs on the Branding page
    const brand = await hostCtx.newPage();
    watch("branding", brand);
    await brand.goto(`${PUBLIC}/host/brand`);
    await brand.waitForSelector("#venue-name", { timeout: 5000 });
    const shown = () => brand.evaluate(() => [...document.querySelectorAll<HTMLElement>(".tabs > div")].map((d) => (d.hidden ? "" : d.innerText.toLowerCase())).join("|"));
    for (const t of ["Holding page", "Prizes", "Branding", "Prizes"]) await brand.click(`[role=tab]:has-text("${t}")`);
    check(/default prizes/.test(await shown()), "UI-18 Prizes shows after Holding page and Branding");

    // UI-20
    await brand.click('[role=tab]:has-text("Holding page")');
    const rows = () => brand.evaluate(() => [...document.querySelectorAll<HTMLElement>(".panel-row")].filter((r) => r.offsetParent !== null && r.querySelector('input[id^="panel-"]')).length);
    const before = await rows();
    await brand.click(".panel-row input.switch >> nth=0");
    const after = await rows();
    check(before === 7 && after === 7, `UI-20 switching a panel off keeps its row (${before} rows, then ${after})`);
    await brand.click(".panel-row input.switch >> nth=0");

    // UI-23, UI-22: panel seconds and a poster, saved
    await brand.fill("#panel-seconds", "20");
    await brand.check("#panels-halftime", { force: true });   // H-17 halftime: shown with the panels at halftime
    await brand.setInputFiles("#poster-file", join(import.meta.dir, "pub-picture.jpg"));
    await brand.waitForSelector("img.poster-thumb", { timeout: 5000 });
    await brand.click('.tabs > div:not([hidden]) button[type=submit]');
    await brand.waitForFunction(() => /Saved/.test(document.body.innerText), null, { timeout: 5000 });
    const saved = await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json() as { holding: { panelSeconds: number; posters: string[]; atHalftime: boolean } };
    check(saved.holding.panelSeconds === 20, `UI-23 panel seconds saved: ${saved.holding.panelSeconds}`);
    check(saved.holding.atHalftime === true, `H-17 halftime: "Also show the panels at halftime" saved: ${saved.holding.atHalftime}`);
    const posterRes = saved.holding.posters[0] ? await fetch(`${PUBLIC}/theme/${saved.holding.posters[0]}`) : null;
    check(!!posterRes && posterRes.ok && /image\/jpeg/.test(posterRes.headers.get("content-type") ?? ""), `UI-22 poster saved and served: ${saved.holding.posters.join(", ")}`);
    await brand.screenshot({ path: join(OUT, "ui-21-22-holding-tab.png"), fullPage: true });

    // UI-25, UI-26
    const tabs = await brand.evaluate(() => [...document.querySelectorAll("[role=tab]")].map((t) => t.textContent?.trim()));
    check(tabs.includes("Default prizes") && tabs.includes("Displays"), `UI-25/26 tabs: ${tabs.join(", ")}`);
    await brand.click('[role=tab]:has-text("Displays")');
    const listed = await brand.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".paired-list li")].some((li) => !li.hidden && /Display 1/.test(li.textContent ?? "")), null, { timeout: 5000 }).then(() => true, () => false);
    await brand.screenshot({ path: join(OUT, "ui-26-displays-tab.png"), fullPage: true });
    check(listed, "UI-26 the Displays tab lists the paired TV");

    // UI-27: builder tabs and settings cards
    const build = await hostCtx.newPage();
    watch("builder", build);
    await build.goto(`${PUBLIC}/host/build?quiz=${ready.id}`);
    await build.waitForSelector("#round-title", { timeout: 5000 });
    const buildTabs = await build.evaluate(() => [...document.querySelectorAll(".b-head [role=tab]")].map((t) => t.textContent?.trim()).join(", "));
    await build.click('[role=tab]:has-text("Settings")');
    await build.waitForSelector("#quiz-title", { timeout: 5000 });
    const settings = await build.evaluate(() => ({
      cards: document.querySelectorAll(".b-settings .form-card").length,
      side: (document.querySelector(".b-side") as HTMLElement | null)?.offsetParent !== null,
    }));
    await build.screenshot({ path: join(OUT, "ui-27-builder-settings.png"), fullPage: true });
    check(buildTabs === "Rounds, Sudden death, Settings" && settings.cards === 4 && !settings.side, `UI-27 builder tabs "${buildTabs}", ${settings.cards} settings cards, outline shown: ${settings.side}`);

    // UI-31: every settings field puts its label in the same left column, as in Venue settings
    const columns = await build.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>(".b-settings .form-card .field")];
      const lefts = new Set(rows.map((r) => Math.round((r.querySelector(".l") as HTMLElement).getBoundingClientRect().left)));
      const controls = new Set(rows.map((r) => {
        const c = r.querySelector(".ctl") as HTMLElement | null;
        return c ? Math.round(c.getBoundingClientRect().left) : -1;
      }));
      return { rows: rows.length, lefts: [...lefts], controls: [...controls] };
    });
    // Two columns of cards on a laptop (UI-42): one label column and one control column per card column.
    check(columns.rows >= 8 && columns.lefts.length <= 2 && columns.controls.length === columns.lefts.length, `UI-31 settings: ${columns.rows} fields, label columns ${columns.lefts.join("/")}, control columns ${columns.controls.join("/")}`);

    // UI-29: "Add a picture" text sits in the middle of its button
    await build.click('[role=tab]:has-text("Rounds")');
    await build.click(".q-list a:visible >> nth=0");
    await build.waitForSelector(".file-btn", { timeout: 5000 });
    const off = await build.evaluate(() => {
      const label = document.querySelector(".file-btn") as HTMLElement;
      const text = [...label.childNodes].find((n) => n.nodeType === 3 && n.textContent!.trim()) as Text;
      const range = document.createRange();
      range.selectNodeContents(text);
      const t = range.getBoundingClientRect(), b = label.getBoundingClientRect();
      return Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2);
    });
    await build.locator(".file-btn").first().screenshot({ path: join(OUT, "ui-29-add-picture.png") });
    check(off <= 2, `UI-29 "Add a picture" text is ${off.toFixed(1)} px off the button's middle`);

    // UI-30: the host header stays at the top when the page scrolls
    await build.evaluate(() => window.scrollTo(0, 400));
    const navTop = await build.evaluate(() => Math.round(document.getElementById("host-nav")!.getBoundingClientRect().top));
    check(navTop === 0, `UI-30 host header top after scrolling: ${navTop}px`);

    // UI-28: the version shows after the credit (host here; display and phone below)
    const want = (await (await fetch(`${PUBLIC}/api/ping`)).json() as { version: string }).version;
    const hostVersion = await build.waitForFunction(() => document.querySelector(".host-credit .app-version")?.textContent ?? "", null, { timeout: 5000 }).then((h) => h.jsonValue(), () => "");
    check(hostVersion === `· v${want}`, `UI-28 host console shows "${hostVersion}" (server ${want})`);
    await build.close();

    // UI-41, UI-43: a quiz that isn't ready
    const fix = await hostCtx.newPage();
    watch("builder-not-ready", fix);
    let browserDialog = false;
    fix.on("dialog", (d) => { browserDialog = true; void d.dismiss(); });
    await fix.goto(`${PUBLIC}/host/build?quiz=${notReady.id}`);
    await fix.waitForSelector(".fix-pop summary", { timeout: 5000 });
    await fix.click(".fix-pop summary");
    const pop = await fix.evaluate(() => [...document.querySelectorAll(".fix-pop[open] li a")].map((a) => a.textContent?.trim()));
    await fix.screenshot({ path: join(OUT, "ui-43-what-needs-fixing.png") });
    await fix.click(".fix-pop li a >> nth=0");
    const went = await fix.waitForSelector("#q-text", { timeout: 5000 }).then(() => true, () => false);
    const closed = await fix.evaluate(() => !document.querySelector(".fix-pop[open]"));
    check(pop.length >= 1 && went && closed, `UI-43 "What needs fixing": ${pop.length} line(s) "${pop[0]}", goes to the question ${went}, closes ${closed}`);
    await fix.click('[role=tab]:has-text("Settings")');
    await fix.waitForSelector("#quiz-title", { timeout: 5000 });
    const settingsList = await fix.evaluate(() => document.querySelectorAll(".b-settings .problem-list, .b-settings li").length);
    await fix.click('.readiness button:has-text("See what needs fixing")');
    const reopened = await fix.evaluate(() => !!document.querySelector(".fix-pop[open]"));
    check(settingsList === 0 && reopened, `UI-43 Settings tab: ${settingsList} list lines, "See what needs fixing" opens the popover ${reopened}`);
    await fix.keyboard.press("Escape");
    await fix.evaluate(() => document.querySelector(".fix-pop")?.removeAttribute("open"));
    await fix.click('[role=tab]:has-text("Rounds")');
    await fix.click(".q-list a:visible >> nth=0");
    await fix.waitForSelector("#q-text", { timeout: 5000 });
    await fix.click('button.btn.danger:has-text("Delete")');
    const own = await fix.waitForSelector("dialog.dlg[open]", { timeout: 3000 }).then(() => true, () => false);
    await fix.screenshot({ path: join(OUT, "ui-41-delete-dialog.png") });
    const count = () => fix.evaluate(() => Number(document.querySelector(".b-side .b-round .b-c")?.textContent));
    const qsBefore = await count();
    await fix.click('dialog.dlg[open] button:has-text("Keep it")');
    const kept = await count();
    await fix.click('button.btn.danger:has-text("Delete")');
    await fix.click('dialog.dlg[open] button:has-text("Delete question")');
    await fix.waitForFunction((n) => Number(document.querySelector(".b-side .b-round .b-c")?.textContent) === n - 1, qsBefore, { timeout: 5000 });
    check(own && !browserDialog && kept === qsBefore, `UI-41 delete asks in the console's dialog ${own}, browser dialog ${browserDialog}, "Keep it" keeps ${kept}/${qsBefore}, "Delete question" deletes`);
    await fix.close();

    // UI-59: "What needs fixing" closes on a click outside it and on Escape
    const pop2 = await hostCtx.newPage();
    watch("builder-popover", pop2);
    await pop2.goto(`${PUBLIC}/host/build?quiz=${notReady.id}`);
    await pop2.waitForSelector(".fix-pop summary", { timeout: 5000 });
    const isOpen = () => pop2.evaluate(() => !!document.querySelector(".fix-pop[open]"));
    await pop2.click(".fix-pop summary");
    const opened = await isOpen();
    await pop2.mouse.click(700, 600);
    const outside = !(await isOpen());
    await pop2.click(".fix-pop summary");
    await pop2.keyboard.press("Escape");
    const esc = !(await isOpen());
    await pop2.click('[role=tab]:has-text("Settings")');
    await pop2.click('.readiness button:has-text("See what needs fixing")');
    const fromSettings = await isOpen();
    await pop2.mouse.click(700, 600);
    const outside2 = !(await isOpen());
    check(opened && outside && esc && fromSettings && outside2, `UI-59 "What needs fixing" opens ${opened}, closes on a click outside ${outside}, on Escape ${esc}; from Settings opens ${fromSettings}, closes ${outside2}`);

    // UI-61: "Team limit", in Quiz Settings
    const teamLabel = await pop2.evaluate(() => document.querySelector('label[for="set-teams"]')?.textContent?.trim());
    check(teamLabel === "Team limit", `UI-61 Quiz Settings team cap label: "${teamLabel}"`);

    // UI-60: wrapped options fill their lines inside the card
    await pop2.setViewportSize({ width: 1100, height: 900 });
    const seg = await pop2.evaluate(() => {
      const bad: string[] = [];
      for (const g of document.querySelectorAll<HTMLElement>(".b-settings .form-card .seg")) {
        const box = g.getBoundingClientRect();
        const card = (g.closest(".form-card") as HTMLElement).getBoundingClientRect();
        if (box.right > card.right - 8) bad.push("over the card's edge");
        const buttons = [...g.querySelectorAll<HTMLElement>("button")].map((b) => b.getBoundingClientRect());
        const lines = new Map<number, number>();
        for (const r of buttons) lines.set(Math.round(r.top), (lines.get(Math.round(r.top)) ?? 0) + r.width);
        if (lines.size > 1) for (const w of lines.values()) if (box.width - 6 - w > 8 * buttons.length) bad.push(`a wrapped line ${Math.round(w)} of ${Math.round(box.width)} px`);
      }
      return bad;
    });
    await pop2.screenshot({ path: join(OUT, "ui-60-settings-1100.png"), fullPage: true });
    check(seg.length === 0, `UI-60 wrapped options at 1,100 px: ${seg.length === 0 ? "each line filled" : seg.join(", ")}`);
    await pop2.close();

    // UI-57, UI-58: the outline lists rounds with titles; deleting a round works
    const rnd = await hostCtx.newPage();
    watch("builder-rounds", rnd);
    await rnd.goto(`${PUBLIC}/host/build?quiz=${threeRounds.id}`);
    await rnd.waitForSelector("#round-title", { timeout: 5000 });
    const outline = await rnd.evaluate(() => ({
      titles: [...document.querySelectorAll(".b-side .b-round .b-t")].map((t) => t.textContent?.trim()),
      questions: document.querySelectorAll(".b-side .b-q, .b-side .b-qs").length,
    }));
    await rnd.click(".q-list a:visible >> nth=0");
    await rnd.waitForSelector("#q-text", { timeout: 5000 });
    const back = await rnd.evaluate(() => document.querySelector(".b-pane .b-back")?.textContent?.trim());
    const heading = await rnd.evaluate(() => document.querySelector(".b-pane h1")?.textContent?.trim());
    await rnd.click(".b-pane .b-back");
    const backWent = await rnd.waitForSelector("#round-title", { timeout: 5000 }).then(() => true, () => false);
    await rnd.screenshot({ path: join(OUT, "ui-57-outline.png") });
    check(outline.titles.join("/") === "Music/Film/Sport" && outline.questions === 0 && back === "← Music" && heading === "Round 1 · Question 1" && backWent,
      `UI-57 outline ${outline.titles.join("/")}, question links in it ${outline.questions}; question page "${heading}", back link "${back}" goes back ${backWent}`);
    // UI-64: on a wide screen the outline keeps room for round titles, and the editor ends where the head does
    const wideBad: string[] = [];
    for (const w of [1280, 1600, 1920, 2560]) {
      await rnd.setViewportSize({ width: w, height: 900 });
      const m = await rnd.evaluate(() => ({
        title: Math.min(...[...document.querySelectorAll<HTMLElement>(".b-side .b-round .b-t")].map((t) => t.getBoundingClientRect().width)),
        editorRight: Math.round((document.querySelector("#round-title") as HTMLElement).getBoundingClientRect().right),
        headRight: Math.round((document.querySelector(".b-head [role=tablist], .b-head .seg") as HTMLElement).getBoundingClientRect().right),
      }));
      if (w === 1600) await rnd.screenshot({ path: join(OUT, "ui-64-builder-1600.png") });
      if (m.title < 140 || Math.abs(m.editorRight - m.headRight) > 2) wideBad.push(`${w}px: titles ${Math.round(m.title)} px, editor ends ${m.editorRight}, head ${m.headRight}`);
    }
    await rnd.setViewportSize({ width: 1280, height: 900 });
    check(wideBad.length === 0, `UI-64 builder outline on wide screens: ${wideBad.length === 0 ? "titles at least 140 px, editor ends with the head at 1280/1600/1920/2560" : wideBad.join("; ")}`);
    await rnd.click('.b-side .b-round:has-text("Film")');
    await rnd.waitForFunction(() => (document.getElementById("round-title") as HTMLInputElement | null)?.value === "Film", null, { timeout: 5000 });
    const errsBefore = problems.length;
    await rnd.click('.b-pane button.btn.danger:has-text("Delete round")');
    await rnd.click('dialog.dlg[open] button.danger');
    await rnd.waitForFunction(() => document.querySelectorAll(".b-side .b-round").length === 2, null, { timeout: 5000 });
    await rnd.waitForTimeout(300);
    const left = await rnd.evaluate(() => ({
      titles: [...document.querySelectorAll(".b-side .b-round .b-t")].map((t) => t.textContent?.trim()),
      nums: [...document.querySelectorAll(".b-side .b-round .b-n")].map((t) => t.textContent?.trim()),
      current: document.querySelector('.b-side .b-round[aria-current="true"] .b-t')?.textContent?.trim(),
      editing: (document.getElementById("round-title") as HTMLInputElement | null)?.value,
    }));
    await rnd.click('.b-side .b-round:has-text("Music")');
    const stillWorks = await rnd.waitForFunction(() => (document.getElementById("round-title") as HTMLInputElement | null)?.value === "Music", null, { timeout: 5000 }).then(() => true, () => false);
    check(problems.length === errsBefore && left.titles.join("/") === "Music/Sport" && left.nums.join("/") === "1/2" && left.current === "Sport" && left.editing === "Sport" && stillWorks,
      `UI-58 delete "Film": errors ${problems.length - errsBefore}, outline ${left.titles.join("/")} numbered ${left.nums.join("/")}, now on "${left.current}" (${left.editing}), builder still works ${stillWorks}`);
    // UI-63: clicking an outline round while a change is still unsaved does not ask "Leave without saving?"
    await rnd.fill("#round-title", "Music!");
    await rnd.click('.b-side .b-round:has-text("Sport")');
    await rnd.waitForTimeout(200);
    const leaveAsked = await rnd.evaluate(() => !!document.querySelector("dialog.leave-dlg[open]"));
    check(!leaveAsked, `UI-63 outline click with an unsaved change asks "Leave without saving?": ${leaveAsked}`);
    // UI-84: a new round puts the cursor in its title, a new question in its text
    await rnd.click('.b-side a.b-add:has-text("Add round")');
    const roundFocus = await rnd.waitForFunction(() => document.activeElement?.id === "round-title" && (document.activeElement as HTMLInputElement).value === "", null, { timeout: 3000 }).then(() => true, () => false);
    await rnd.keyboard.type("Typed straight in");
    const typedRound = await rnd.evaluate(() => [...document.querySelectorAll(".b-side .b-round .b-t")].map((t) => t.textContent?.trim()).includes("Typed straight in"));
    await rnd.click('.b-pane button.btn:has-text("+ Add question")');
    const questionFocus = await rnd.waitForFunction(() => document.activeElement?.id === "q-text" && (document.activeElement as HTMLTextAreaElement).value === "", null, { timeout: 3000 }).then(() => true, () => false);
    check(roundFocus && typedRound && questionFocus, `UI-84 new round focuses its title ${roundFocus} (typing lands there ${typedRound}); new question focuses its text ${questionFocus}`);
    await rnd.click('.b-side .b-round:has-text("Typed straight in")');   // and take the round away again
    await rnd.waitForFunction(() => (document.getElementById("round-title") as HTMLInputElement | null)?.value === "Typed straight in", null, { timeout: 5000 });
    await rnd.click('.b-pane button:has-text("Delete round")');
    await rnd.click("dialog.dlg[open] button.danger");
    await rnd.waitForFunction(() => document.querySelectorAll(".b-side .b-round").length === 2, null, { timeout: 5000 });
    // UI-67: questions imported from one Open Trivia DB category name an untitled round (Open Trivia DB mocked)
    await rnd.route("https://opentdb.com/**", (route) => {
      const u = new URL(route.request().url());
      const enc = (x: string) => encodeURIComponent(x);
      const q = (text: string, a: string) => ({ type: "multiple", difficulty: "easy", category: enc("Geography"), question: enc(text), correct_answer: enc(a), incorrect_answers: ["Oslo", "Rome", "Lima"].map(enc) });
      const body = u.pathname.endsWith("api_category.php") ? { trivia_categories: [{ id: 22, name: "Geography" }, { id: 15, name: "Entertainment: Video Games" }] }
        : u.pathname.endsWith("api_token.php") ? { response_code: 0, token: "test-token" }
        : { response_code: 0, results: [q("What is the capital of Kenya?", "Nairobi"), q("What is the capital of Peru?", "Bogota")] };
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    });
    await rnd.click('[role=tab]:has-text("Rounds")');
    await rnd.click(".b-side >> text=+ Add round");
    await rnd.waitForFunction(() => (document.getElementById("round-title") as HTMLInputElement | null)?.value === "", null, { timeout: 5000 });
    await rnd.click('.b-pane button:has-text("Import from Open Trivia DB")');
    await rnd.waitForFunction(() => document.querySelectorAll("#imp-cat option").length > 1, null, { timeout: 5000 });
    await rnd.selectOption("#imp-cat", "22");
    await rnd.fill("#imp-n", "2");
    await rnd.click('section[aria-label="Import from Open Trivia DB"] button:has-text("Fetch questions")');
    await rnd.waitForSelector('section[aria-label="Import from Open Trivia DB"] .imp-review:not([hidden])', { timeout: 20000 });
    await rnd.click('section[aria-label="Import from Open Trivia DB"] button:has-text("Tick all")');
    await rnd.waitForSelector('section[aria-label="Import from Open Trivia DB"] .imp-actions button.primary:not([disabled])', { timeout: 5000 }).catch(async (e) => {
      await rnd.screenshot({ path: join(OUT, "ui-67-import.png"), fullPage: true });
      throw new Error(`UI-67 import: ${await rnd.evaluate(() => [...document.querySelectorAll(".imp .form-error, .imp .imp-note")].map((x) => x.textContent).join(" | "))} (${String(e).slice(0, 80)})`);
    });
    await rnd.click('section[aria-label="Import from Open Trivia DB"] .imp-actions button.primary');
    const named = await rnd.waitForFunction(() => (document.getElementById("round-title") as HTMLInputElement | null)?.value === "Geography", null, { timeout: 5000 }).then(() => true, () => false);
    const navTitle = await rnd.evaluate(() => [...document.querySelectorAll(".b-side .b-round .b-t")].map((t) => t.textContent?.trim()).pop());
    check(named && navTitle === "Geography", `UI-67 import from one category into an untitled round names it: title "${await rnd.inputValue("#round-title")}", nav "${navTitle}"`);
    // UI-87: "Remove question" on a Bouncer finding deletes that question after a confirm and stays on the round (AI mocked)
    let bouncerIds: string[] = [];
    await rnd.route("**/api/ai/builder", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ bouncer: { ok: true, why: "" }, brewmaster: { ok: true, why: "" } }) }));
    await rnd.route("**/api/ai/bouncer", (route) => {
      bouncerIds = (route.request().postDataJSON() as { questions: { id: string }[] }).questions.map((q) => q.id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job: "j87" }) });
    });
    await rnd.route("**/api/ai/jobs/j87", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ state: "done", result: { checked: 2, findings: [
      { id: "f1", questionId: bouncerIds[0], kind: "wrong_answer", message: "Garbled: this can't be fixed with a small change.", source: null, fix: null },
      { id: "f2", questionId: bouncerIds[1], kind: "wrong_answer", message: "Bogota is in Colombia; Lima is Peru's capital.", source: null, fix: null },
    ] } }) }));
    // The builder asked once at load (AI off here): ask again through the page's own module.
    await rnd.evaluate(async () => {
      const url = performance.getEntriesByType("resource").map((e) => e.name).find((u) => /\/ai-help\.js(\?|$)/.test(u));
      if (!url) throw new Error("ai-help.js not loaded");
      await ((await import(url)) as { loadAiHelp: () => Promise<void> }).loadAiHelp();
    });
    await rnd.click('.b-pane button:has-text("Check questions")');
    const bc = 'section[aria-label="Check questions with Bouncer"]';
    await rnd.click(`${bc} button:has-text("Tick all")`);
    await rnd.click(`${bc} button.primary:has-text("Check 2 questions")`);
    await rnd.waitForSelector(".bc-list .bc-row", { timeout: 10000 });
    const errs87 = problems.length;
    const removeButtons = await rnd.locator(".bc-list .bc-row button:has-text(\"Remove question\")").count();
    await rnd.locator(".bc-list .bc-row").first().locator('button:has-text("Remove question")').click();
    const asked87 = await rnd.waitForSelector("dialog.dlg[open]", { timeout: 3000 }).then(async (d) => (await d.textContent()) ?? "", () => "");
    await rnd.click("dialog.dlg[open] button.danger");
    await rnd.waitForFunction(() => document.querySelectorAll(".b-pane .q-list li").length === 1, null, { timeout: 5000 }).catch(() => undefined);
    await rnd.waitForTimeout(300);
    const after87 = await rnd.evaluate(() => ({
      qs: [...document.querySelectorAll(".b-pane .q-list li a")].map((a) => a.textContent?.trim()),
      picks: [...document.querySelectorAll('section[aria-label="Check questions with Bouncer"] .bc-pick .rv-row')].map((r) => r.textContent?.replace(/\s+/g, " ").trim()),
      findings: [...document.querySelectorAll(".bc-list .bc-row .bc-head a")].map((a) => a.textContent?.trim()),
      note: document.querySelector('section[aria-label="Check questions with Bouncer"] .imp-note')?.textContent?.trim(),
      title: (document.getElementById("round-title") as HTMLInputElement | null)?.value,
    }));
    await rnd.screenshot({ path: join(OUT, "ui-87-remove-question.png") });
    check(removeButtons === 2 && /Remove this question\?/.test(asked87) && after87.qs.join("/") === "What is the capital of Peru?" && after87.findings.join("/") === "Question 1" && after87.picks.join("/").replace(/\s+/g, "") === "1Whatisthecapitalof Peru?".replace(/\s+/g, "") && after87.note === "Removed question 1." && after87.title === "Geography" && problems.length === errs87,
      `UI-87 Remove question: ${removeButtons} buttons, dialog "${asked87.slice(0, 40)}", round now ${after87.qs.join("/")}, findings ${after87.findings.join("/")}, pick list ${after87.picks.join("/")}, note "${after87.note}", still on "${after87.title}", errors ${problems.length - errs87}`);
    await rnd.click('.b-pane button:has-text("Check questions")');   // close the panel
    await rnd.click('.b-pane button:has-text("Delete round")');   // leave the quiz ready for UI-34
    await rnd.click("dialog.dlg[open] button.danger");
    await rnd.waitForFunction(() => document.querySelectorAll(".b-side .b-round").length === 2, null, { timeout: 5000 });
    await rnd.waitForSelector('.pill:has-text("Saved")', { timeout: 5000 });
    // UI-62: a sudden-death question can have a picture
    await rnd.click('[role=tab]:has-text("Sudden death")');
    await rnd.click('text=+ Add sudden-death question');
    await rnd.waitForSelector("#q-text", { timeout: 5000 });
    const sdPicture = await rnd.evaluate(() => [...document.querySelectorAll(".b-pane .field .l")].some((l) => l.textContent?.trim() === "Picture or clip"));
    const sdBack = await rnd.evaluate(() => document.querySelector(".b-pane .b-back")?.textContent?.trim());
    check(sdPicture && sdBack === "← Sudden death", `UI-62 sudden-death question has a Picture field ${sdPicture}, back link "${sdBack}"`);
    await rnd.close();

    // UI-42: Quiz Settings on a laptop: cards two by two, page about a screen and a half
    const set = await hostCtx.newPage();
    await set.setViewportSize({ width: 1440, height: 900 });
    await set.goto(`${PUBLIC}/host/build?quiz=${ready.id}`);
    await set.waitForSelector("#round-title", { timeout: 5000 });
    await set.click('[role=tab]:has-text("Settings")');
    await set.waitForSelector("#quiz-title", { timeout: 5000 });
    const lay = await set.evaluate(() => ({
      tops: new Set([...document.querySelectorAll<HTMLElement>(".b-settings .form-card")].map((c) => Math.round(c.getBoundingClientRect().top))).size,
      height: document.documentElement.scrollHeight,
    }));
    await set.screenshot({ path: join(OUT, "ui-42-quiz-settings.png"), fullPage: true });
    check(lay.tops <= 2 && lay.height <= 1500, `UI-42 Quiz Settings at 1440x900: cards in ${lay.tops} rows, page ${lay.height}px tall`);
    await set.close();

    // UI-32: the home page shows the lockup and the "Last orders" artwork, in the venue's colour,
    // still with reduced motion
    for (const motion of ["no-preference", "reduce"] as const) {
      const homeCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: motion });
      await homeCtx.addCookies([{ name: cname!, value: cvalue!, url: PUBLIC }]);
      const home = await homeCtx.newPage();
      watch("home", home);
      await home.goto(`${PUBLIC}/host`);
      const art = await home.evaluate(() => {
        const svg = document.querySelector(".home-art svg") as SVGSVGElement | null;
        return {
          shown: !!svg && svg.getBoundingClientRect().width > 300,
          lockup: document.querySelector(".home-copy .lockup")?.getAttribute("aria-label") ?? "",
          inlineStyles: document.querySelectorAll(".home-art [style]").length,
          venue: getComputedStyle(document.querySelector(".li-art")!).getPropertyValue("--li-venue").trim(),
          moving: getComputedStyle(document.querySelector(".li-liq")!).animationName !== "none",
        };
      });
      if (motion === "no-preference") await home.screenshot({ path: join(OUT, "ui-32-home.png") });
      if (motion === "no-preference") {
        const gap = await home.evaluate(() => {
          const copy = document.querySelector(".home-copy")!.getBoundingClientRect(), artBox = document.querySelector(".home-art")!.getBoundingClientRect();
          return { gap: Math.round(artBox.left - copy.right), left: Math.round(copy.left), right: Math.round(window.innerWidth - artBox.right) };
        });
        check(gap.gap <= 40 && Math.abs(gap.left - gap.right) <= 80, `UI-44 home: ${gap.gap}px between text and artwork, margins ${gap.left}/${gap.right}px`);
      }
      check(art.shown && art.lockup === "Lock-In" && art.inlineStyles === 0 && art.venue !== "" && art.moving === (motion === "no-preference"),
        `UI-32 home (${motion}): artwork shown ${art.shown}, lockup "${art.lockup}", ${art.inlineStyles} style attributes, venue colour "${art.venue}", animated ${art.moving}`);
      await homeCtx.close();
    }

    // UI-34: the Quizzes list has a title search and an All / Ready / Needs work filter
    const lib = await hostCtx.newPage();
    watch("library", lib);
    await lib.goto(`${PUBLIC}/host/build`);
    await lib.waitForSelector("#lib-search", { timeout: 5000 });
    const visibleTitles = () => lib.evaluate(() => [...document.querySelectorAll<HTMLElement>(".lib tbody tr")].filter((r) => !r.hidden).map((r) => r.querySelector(".lib-name a")?.textContent?.trim()).join(", "));
    const all = await visibleTitles();
    await lib.click('.lib-tools [role=radio]:has-text("Needs work")');
    const work = await visibleTitles();
    await lib.click('.lib-tools [role=radio]:has-text("All")');
    await lib.fill("#lib-search", "ready q");
    const searched = await visibleTitles();
    await lib.fill("#lib-search", "nothing like this");
    const none = await lib.evaluate(() => !(document.querySelector(".lib-none") as HTMLElement).hidden);
    await lib.fill("#lib-search", "");
    await lib.screenshot({ path: join(OUT, "ui-34-quizzes-search.png") });
    check(all.split(", ").sort().join(", ") === "Ready Quiz, Test Quiz, Three Rounds, Uneven Rounds", `UI-34 all quizzes: ${all}`);
    check(work === "Test Quiz" && searched === "Ready Quiz" && none, `UI-34 Needs work: "${work}", search "ready q": "${searched}", no match says so: ${none}`);
    await lib.close();

    // UI-35: a loader, not "Loading…" text, while the quiz list loads
    const slow = await hostCtx.newPage();
    watch("slow library", slow);
    let letGo!: () => void;
    const gate = new Promise<void>((r) => { letGo = r; });
    await slow.route("**/api/quizzes", async (route) => { await gate; await route.continue(); });
    await slow.goto(`${PUBLIC}/host/build`);
    const loader = await slow.waitForSelector("#host-main .loading[role=status] .spin", { timeout: 5000 }).then(() => true, () => false);
    const loadingText = await slow.evaluate(() => {
      const main = document.getElementById("host-main")!.cloneNode(true) as HTMLElement;
      main.querySelectorAll(".visually-hidden").forEach((e) => e.remove());   // read out, not shown
      return /Loading/.test(main.textContent ?? "");
    });
    const label = await slow.evaluate(() => document.querySelector("#host-main .loading .visually-hidden")?.textContent ?? "");
    // UI-39: the page loader sits in the middle of the page column
    const offCentre = await slow.evaluate(() => {
      const spin = document.querySelector("#host-main .loading .spin")!.getBoundingClientRect();
      const nav = document.querySelector(".host-brand")!.getBoundingClientRect();
      const signOut = document.querySelector(".host-signout")!.getBoundingClientRect();
      return Math.abs((spin.left + spin.right) / 2 - (nav.left + signOut.right) / 2);
    });
    await slow.screenshot({ path: join(OUT, "ui-35-loading.png") });
    letGo();
    await slow.waitForSelector("#lib-search", { timeout: 5000 });
    check(loader && !loadingText && label === "Loading quizzes", `UI-35 the quiz list shows a loader (${loader}), no visible loading text (${!loadingText}), read out as "${label}"`);
    check(offCentre <= 2, `UI-39 the page loader is ${offCentre.toFixed(1)} px off the middle of the page column`);

    // UI-36: every console page starts at the nav's left edge, with the same top
    const edges: string[] = [];
    for (const path of ["/host/build", `/host/build?quiz=${ready.id}`, "/host/brand", "/host/history"]) {
      await slow.goto(`${PUBLIC}${path}`);
      await slow.waitForFunction(() => !!document.querySelector("#host-main h1"), null, { timeout: 5000 });
      edges.push(await slow.evaluate(() => {
        const nav = Math.round(document.querySelector(".host-brand")!.getBoundingClientRect().left);
        const h1 = Math.round(document.querySelector("#host-main h1")!.getBoundingClientRect().left);
        return `${location.pathname}${location.search} nav ${nav} title ${h1}`;
      }));
    }
    check(edges.every((e) => / nav (\d+) title \1$/.test(e)), `UI-36 ${edges.join("; ")}`);

    // UI-38: on a wide screen the pages are a centred 1200 px column; on a laptop at least 48 px each side
    const column = async (width: number) => {
      await slow.setViewportSize({ width, height: 900 });
      return slow.evaluate(() => {
        const nav = document.querySelector(".host-brand")!.getBoundingClientRect();
        const out = document.querySelector(".host-signout")!.getBoundingClientRect();
        const w = document.documentElement.clientWidth;
        return { left: Math.round(nav.left), right: Math.round(w - out.right) };
      });
    };
    const wide = await column(1600);
    const laptop = await column(1280);
    await slow.setViewportSize({ width: 1280, height: 900 });
    check(Math.abs(wide.left - wide.right) <= 16 && wide.left >= 190 && laptop.left >= 48,
      `UI-38 1600 px: ${wide.left} px left, ${wide.right} px right; 1280 px: ${laptop.left} px left`);

    // UI-37: selects are styled like the other fields
    await slow.goto(`${PUBLIC}/host/build?quiz=${ready.id}`);
    await slow.click('[role=tab]:has-text("Settings")');
    const sel = await slow.waitForSelector("#set-half", { timeout: 5000 }).then(() => slow.evaluate(() => {
      const cs = getComputedStyle(document.getElementById("set-half")!);
      // Where the browser can style the open list (customizable select), the chevron is its picker icon.
      const icon = cs.appearance === "base-select" ? getComputedStyle(document.getElementById("set-half")!, "::picker-icon").backgroundImage : cs.backgroundImage;
      return { appearance: cs.appearance, chevron: icon.includes("svg"), radius: cs.borderRadius };
    }));
    // UI-40: the open list is the design system's menu where the browser allows it
    let list = "native";
    if (sel.appearance === "base-select") {
      await slow.click("#set-half");
      list = await slow.evaluate(() => {
        const o = document.querySelector("#set-half option")!;
        const r = o.getBoundingClientRect();
        return `${getComputedStyle(o).backgroundColor} ${Math.round(r.height)}px`;
      });
      await slow.screenshot({ path: join(OUT, "ui-40-select-open.png") });
      await slow.keyboard.press("Escape");
    }
    await slow.locator("#set-half").screenshot({ path: join(OUT, "ui-37-select.png") });
    check((sel.appearance === "none" || sel.appearance === "base-select") && sel.chevron && sel.radius === "10px", `UI-37 select: appearance ${sel.appearance}, chevron ${sel.chevron}, radius ${sel.radius}`);
    check(list === "native" || / 44px$/.test(list), `UI-40 open list: ${list}`);
    await slow.close();

    // UI-33: Venue settings, Quiz defaults: a new quiz starts with the venue's rounds, questions and settings
    await brand.click('[role=tab]:has-text("Quiz defaults")');
    await brand.fill("#qd-rounds", "3");
    await brand.fill("#qd-questions", "2");
    // UI-46: Halftime in Quiz defaults says which round Halfway is and offers the rounds before the last
    const half = await brand.evaluate(() => [...document.querySelectorAll<HTMLOptionElement>("#qd-half option")].filter((o) => !o.hidden).map((o) => o.textContent?.trim()).join(" | "));
    check(half === "Halfway (after round 2) | No halftime | After round 1 | After round 2", `UI-46 Quiz defaults halftime for 3 rounds: ${half}`);
    await brand.fill("#qd-timer", "45");
    await brand.click('[aria-label="Joker"] [role=radio]:has-text("On")');
    await brand.click('form:visible button[type=submit]');
    await brand.waitForFunction(() => /saved/i.test(document.querySelector(".ok-box:not([hidden])")?.textContent ?? ""), null, { timeout: 5000 });
    await brand.screenshot({ path: join(OUT, "ui-33-quiz-defaults.png"), fullPage: true });
    const made = await brand.evaluate(async () => {
      const res = await fetch("/api/quizzes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Defaults Quiz" }) });
      const body = await res.json() as { quiz: { rounds: { questions: unknown[] }[]; settings: { timerSeconds: number; joker: boolean } } };
      return { rounds: body.quiz.rounds.length, questions: body.quiz.rounds.map((r) => r.questions.length).join("/"), timer: body.quiz.settings.timerSeconds, joker: body.quiz.settings.joker };
    });
    check(made.rounds === 3 && made.questions === "2/2/2" && made.timer === 45 && made.joker, `UI-33 a new quiz: ${made.rounds} rounds of ${made.questions} questions, timer ${made.timer} s, joker ${made.joker}`);

    // UI-16: unsaved changes, then a nav link
    await brand.click('[role=tab]:has-text("Branding")');
    await brand.fill("#venue-name", "The Unsaved Arms");
    await brand.click('#host-nav a[href="/host/build"]');
    const asked = await brand.waitForSelector("dialog.leave-dlg[open]", { timeout: 3000 }).then(() => true, () => false);
    await brand.screenshot({ path: join(OUT, "ui-16-leave-dialog.png") });
    check(asked, "UI-16 leaving with unsaved changes opens the Leave dialog");
    await brand.click('dialog.leave-dlg button:has-text("Stay")');
    check(new URL(brand.url()).pathname === "/host/brand" && (await brand.inputValue("#venue-name")) === "The Unsaved Arms", "UI-16 Stay keeps the page and the typing");
    await brand.click('#host-nav a[href="/host/build"]');
    await brand.click('dialog.leave-dlg button:has-text("Leave")');
    await brand.waitForURL(/\/host\/build/, { timeout: 5000 });
    check(true, "UI-16 Leave goes to the link");

    // UI-47: a prize with a picture: Default prizes uploads and saves it; the night carries it to the
    // host's Prizes tonight, the phone and the display (holding page's Playing for panel).
    const pz = await hostCtx.newPage();
    watch("prizes", pz);
    await pz.goto(`${PUBLIC}/host/brand`);
    await pz.waitForSelector("#venue-name", { timeout: 5000 });
    await pz.click('[role=tab]:has-text("Default prizes")');
    await pz.click('button:has-text("Add a prize")');
    await pz.fill('.prize-row input[aria-label^="Prize for place"] >> nth=-1', "A whole cake");
    await pz.setInputFiles('.prize-row input[type=file] >> nth=-1', join(import.meta.dir, "pub-picture.jpg"));
    await pz.waitForSelector(".prize-row img.prize-thumb:not([hidden])", { timeout: 5000 });
    await pz.click('.tabs > div:not([hidden]) button[type=submit]');
    await pz.waitForFunction(() => /Saved/.test(document.body.innerText), null, { timeout: 5000 });
    await pz.screenshot({ path: join(OUT, "ui-47-default-prizes.png"), fullPage: true });
    const venueNow = await (await fetch(`${PUBLIC}/api/venue`, { headers: { cookie: night.cookie } })).json() as { prizes: { place: number; text: string; image?: string }[]; holding: object };
    const cake = venueNow.prizes.find((p) => p.text === "A whole cake");
    check(!!cake && /^assets\/prize-[0-9a-f]+\.jpg$/.test(cake.image ?? ""), `UI-47 Default prizes saved the picture: ${cake?.image}`);
    // The prize panel alone on the holding page, so the display shows it.
    const put = await fetch(`${PUBLIC}/api/venue`, { method: "PUT", headers: { cookie: night.cookie, origin: PUBLIC, "Content-Type": "application/json" }, body: JSON.stringify({ ...venueNow, holding: { ...venueNow.holding, panels: ["prizes"] } }) });
    if (!put.ok) problems.push(`UI-47 venue PUT: ${put.status} ${await put.text()}`);
    await new Promise((r) => setTimeout(r, 2_100));   // the night engine reads venue settings at most every 2 s
    await ok(night.host, "quiz.end", { early: true });
    await ok(night.host, "night.close");
    night.phones.length = 0;   // the last night's phones were sent away
    const night2 = await ok(night.host, "night.open", { quizId: ready.id, plannedStart: Date.now() + 10 * 60_000 }) as { roomCode: string };
    await night.synced();
    const shownPrizes = night.hostView().night!.prizes;
    check(shownPrizes.some((p) => p.text === "A whole cake" && p.imageUrl === `/theme/${cake?.image}`), `UI-47 the new night has the picture: ${JSON.stringify(shownPrizes.map((p) => p.imageUrl))}`);
    await pz.goto(`${PUBLIC}/host/run`);
    await pz.waitForSelector('button:has-text("Edit prizes")', { timeout: 5000 });
    await pz.click('button:has-text("Edit prizes")');
    const hostThumb = await pz.waitForSelector(".prize-rows img.prize-thumb:not([hidden])", { timeout: 5000 }).then(() => true, () => false);
    await pz.screenshot({ path: join(OUT, "ui-47-prizes-tonight.png") });
    check(hostThumb, "UI-47 Prizes tonight shows the picture");
    await pz.close();
    const ph2 = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    watch("phone-prizes", ph2);
    await ph2.goto(`${PUBLIC}${new URL(night.hostView().night!.joinUrl).pathname}`);
    await ph2.fill("#team-name", "Cake Team");
    await ph2.click(".ph-foot .btn.primary");
    const phonePic = await ph2.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>(".prize img.prize-pic:not([hidden])"); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).then(() => true, () => false);
    await ph2.screenshot({ path: join(OUT, "ui-47-phone-prizes.png"), fullPage: true });
    check(phonePic, `UI-47 the phone shows the prize picture (room ${night2.roomCode})`);
    const tvPic = await tv.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>(".prizes.big img.prize-pic"); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 }).then(() => true, () => false);
    await tv.screenshot({ path: join(OUT, "ui-47-display-prizes.png") });
    check(tvPic, "UI-47 the display's Playing for panel shows the prize picture");

    // UI-48..UI-54: consistency with the design system's type (one look per role)
    const cs = await hostCtx.newPage();
    watch("consistency", cs);
    await cs.goto(`${PUBLIC}/host/run`);
    await cs.waitForSelector('button:has-text("Edit prizes")', { timeout: 5000 });
    const runType = await cs.evaluate(() => ({
      labels: [...new Set([...document.querySelectorAll<HTMLElement>(".stage .label")].filter((e) => e.offsetParent && !e.closest(".side-teams")).map((e) => getComputedStyle(e).fontSize))].join("/"),
      menu: getComputedStyle(document.querySelector(".menu-btn")!).fontSize,
    }));
    check(runType.labels === "12px" && runType.menu === "15px", `UI-48/54 Run night section titles ${runType.labels}, Night menu ${runType.menu}`);
    await cs.click('button:has-text("Edit prizes")');
    const dlgTitle = await cs.evaluate(() => { const h = document.querySelector(".dialog-head h2")!; const s = getComputedStyle(h); return `${s.fontSize} ${s.fontWeight} ${s.fontFamily.split(",")[0]}`; });
    check(dlgTitle === '26px 500 "Funnel Display"', `UI-52 dialog title: ${dlgTitle}`);
    await cs.goto(`${PUBLIC}/host/history`);
    await cs.waitForSelector('button:has-text("Refresh")', { timeout: 5000 });
    const hist = await cs.evaluate(() => ({
      refresh: Math.round(document.querySelector<HTMLElement>('.stage button')!.getBoundingClientRect().right),
      page: Math.round(document.querySelector<HTMLElement>(".host-main")!.getBoundingClientRect().right - parseFloat(getComputedStyle(document.querySelector(".host-main")!).paddingRight)),
      nav14: getComputedStyle(document.querySelector("#host-nav a[href='/host/build']")!).fontSize,
    }));
    check(hist.refresh === hist.page && hist.nav14 === "15px", `UI-49/54 History's Refresh ends at ${hist.refresh}px, the page column at ${hist.page}px; nav links ${hist.nav14}`);
    await cs.close();
  } finally {
    await browser.close();
    await night.stop();
  }
}

await main().catch((e) => { problems.push(`crashed: ${e?.stack ?? e}`); });
for (const r of results) console.log(r);
if (problems.length) { console.log("\nProblems:"); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log("UI bug checks passed.");
