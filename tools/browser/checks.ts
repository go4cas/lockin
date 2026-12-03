// All of Lock-In's real-browser checks in one command (code review LI-018), as CI runs them:
//
//   bun install --cwd tools/browser --frozen-lockfile
//   bun run --cwd tools/browser install-browser      (Chromium for the pinned Playwright)
//   bun run --cwd tools/browser checks [outDir]      (default dist/browser-checks)
//
// 1. tests/e2e/browser-night.ts, lock per question, then per round: login page, display
//    pairing, phones join from the QR link and answer through their UI, kill -9 mid-question
//    and reconnect, marking, reveal, sudden death, winner, history, close.
// 2. tests/e2e/review-fixes-browser.ts: a silent network, a picture changed between two
//    nights, a phone draft across nights, a branding save race.
// 3. tests/e2e/audit-batch2-browser.ts: the display's QR token stays out of URLs (SA-11), a
//    console-opened display is paired by the session (D5), unpair one display.
// 4. tests/e2e/clips-browser.ts: sound and video clips play on the display only, from the
//    console's Play, Pause and Restart; the display asks for OK when autoplay is refused.
// 5. tests/e2e/returning-teams-browser.ts: "Playing as … again?", the lobby's "Same team",
//    the hall of fame panel, Venue settings Teams and History's Hall of fame (S-23, H-21).
// 6. tests/e2e/paper-browser.ts: paper teams (H-29): add one in the lobby, play its joker, print
//    answer sheets, tick and type in its answers while marking.
// 6a. tests/e2e/approval-browser.ts: host approval (H-37): the Venue settings switch, a phone that
//    waits (and still waits after a reload), Let in, Turn away, and a team still waiting at Quiz Start.
// 6b. tests/e2e/auto-run-browser.ts: auto-run (2026-12-01): the auto-run fields in Quiz
//    defaults and a quiz's Settings, the timer starting by itself, the next-question countdown
//    with Hold, and the night menu's "Auto-run tonight".
// 6c. tests/e2e/no-timer-browser.ts: no timer (2026-12-02): the Timer choice in Quiz defaults and
//    a quiz's Settings, and a night with no countdown on the console, display and phone.
// 7. tests/e2e/console-controls-browser.ts: the Run night "display connected" pill, the
//    Displays dialog mid-quiz, and changing the host password from the console.
// 8. tests/e2e/quiz-dates-browser.ts: a quiz's planned date in the builder, and the Quizzes
//    list's Date and Last run columns and its Any date / Upcoming / Past filter.
// 8a. tests/e2e/ai-browser.ts: Venue settings, AI help: off by default, the switches, the monthly
//    limit, and saving another tab keeps the AI settings (no key, no AI calls).
// 8b. tests/e2e/demos-browser.ts: Quizzes, "Add demo quizzes": the dialog, both demos Ready, the
//    Full tour dated today with its picture and clips in the builder, Open a night picks it.
// 8c. tests/e2e/sample-themes-browser.ts: Venue settings, Themes, "Add sample themes": both pubs
// 8e. tests/e2e/leaderboard-browser.ts: the display's standings rows have a gap between them and
//     still fit with 2, 8, 14 and 20 teams at 1920x1080 and 1280x720 (UI-78).
// 8d. tests/e2e/venue-logo-browser.ts: the venue logo is big on the lobby and holding page
//     (square and wide logos, 1920 and 1280 wide) without pushing anything off the screen,
//     and modest on question screens (UI-69).
//    added with their logos, using one restyles the console and dresses the display.
// 9. tests/display/stress.cjs on the fixture server: 400 random phase changes per seed.
// Each fails on page errors, console errors, failed requests or a stuck screen. Screenshots
// go to outDir. These are integration checks; physical phone and TV sign-off stays a
// separate release task, and the screenshot harnesses (tests/phone/tools/render.cjs,
// tests/display/screenshots.cjs) mock the server and only show presentation.

import { join, resolve } from "node:path";
import { startFixtureServer } from "../../scripts/fixture-server.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = resolve(ROOT, process.argv[2] ?? "dist/browser-checks");   // relative to the repository root

async function step(name: string, cmd: string[]): Promise<boolean> {
  const t0 = Date.now();
  console.log(`\n=== ${name}: ${cmd.join(" ")}`);
  const p = Bun.spawn(cmd, { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
  const code = await p.exited;
  console.log(`=== ${name}: ${code === 0 ? "passed" : `FAILED (exit ${code})`} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return code === 0;
}

const results: [string, boolean][] = [];
results.push(["night, lock per question", await step("night, lock per question", ["bun", "tests/e2e/browser-night.ts", join(OUT, "night-question"), "question"])]);
results.push(["night, lock per round", await step("night, lock per round", ["bun", "tests/e2e/browser-night.ts", join(OUT, "night-round"), "round"])]);
results.push(["review fixes", await step("review fixes", ["bun", "tests/e2e/review-fixes-browser.ts", join(OUT, "review-fixes")])]);
results.push(["audit batch 2", await step("audit batch 2", ["bun", "tests/e2e/audit-batch2-browser.ts", join(OUT, "audit-batch2")])]);
results.push(["ui bugs", await step("ui bugs", ["bun", "tests/e2e/ui-bugs-browser.ts", join(OUT, "ui-bugs")])]);
results.push(["clips", await step("clips", ["bun", "tests/e2e/clips-browser.ts", join(OUT, "clips")])]);
results.push(["returning teams", await step("returning teams", ["bun", "tests/e2e/returning-teams-browser.ts", join(OUT, "returning-teams")])]);
results.push(["paper teams", await step("paper teams", ["bun", "tests/e2e/paper-browser.ts", join(OUT, "paper")])]);
results.push(["host approval", await step("host approval", ["bun", "tests/e2e/approval-browser.ts", join(OUT, "approval")])]);
results.push(["auto-run", await step("auto-run", ["bun", "tests/e2e/auto-run-browser.ts", join(OUT, "auto-run")])]);
results.push(["no timer", await step("no timer", ["bun", "tests/e2e/no-timer-browser.ts", join(OUT, "no-timer")])]);
results.push(["console controls", await step("console controls", ["bun", "tests/e2e/console-controls-browser.ts", join(OUT, "console-controls")])]);
results.push(["quiz dates", await step("quiz dates", ["bun", "tests/e2e/quiz-dates-browser.ts", join(OUT, "quiz-dates")])]);
results.push(["AI help", await step("AI help", ["bun", "tests/e2e/ai-browser.ts", join(OUT, "ai")])]);
results.push(["demo quizzes", await step("demo quizzes", ["bun", "tests/e2e/demos-browser.ts", join(OUT, "demos")])]);
results.push(["sample themes", await step("sample themes", ["bun", "tests/e2e/sample-themes-browser.ts", join(OUT, "sample-themes")])]);
results.push(["venue logo", await step("venue logo", ["bun", "tests/e2e/venue-logo-browser.ts", join(OUT, "venue-logo")])]);
results.push(["leaderboard", await step("leaderboard", ["bun", "tests/e2e/leaderboard-browser.ts", join(OUT, "leaderboard")])]);
results.push(["posters", await step("posters", ["bun", "tests/e2e/posters-browser.ts", join(OUT, "posters")])]);

const port = 18500 + Math.floor(Math.random() * 1000);
const fixtures = await startFixtureServer(port, () => {});
try {
  results.push(["display stress", await step("display stress", ["node", "tests/display/stress.cjs", `http://127.0.0.1:${port}`, "1,2,3"])]);
} finally {
  fixtures.stop(true);
}

console.log("\nBrowser checks:");
for (const [name, ok] of results) console.log(`  ${ok ? "pass" : "FAIL"}  ${name}`);
console.log(`Screenshots in ${OUT}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
