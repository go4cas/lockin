// Sound and video clips in a real browser (H-24, H-25; Cas, 2026-11-29), against the real server
// process. A Playwright check, not a bun test; part of tools/browser/checks.ts.
//
//   bun tests/e2e/clips-browser.ts [outDir]
//
// The display's page gets the strictest autoplay rule (no sound until a key is pressed on the
// page), as a Google TV browser may have: play() is refused with NotAllowedError until then.
// Headless Chromium ignores --autoplay-policy, so the rule is put in the page. Checked:
//  - the lobby asks for one press of OK when the quiz has clips;
//  - the console's Play starts the video on the display only; the display asks for OK when the
//    browser refuses, and OK (Enter) starts it; the phone shows a clip line, never the clip;
//  - Pause holds it, Restart starts it again, the lock takes it off the screen;
//  - a sound clip plays without asking again (the press lasts for the page), with its bars;
//  - the console shows the clip's length;
//  - the builder previews a clip, and a video picked in "Add a video clip" is uploaded and shown;
//  - H-28: a 3-point question shows its bonus on the display, the phone and in the builder;
//  - clip replay at reveal: Play again on the console plays the clip beside the answer.

import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "../../tools/browser/playwright.mjs";
import { DEFAULT_QUIZ_SETTINGS, QUIZ_FORMAT, type QuizFile } from "../../src/shared/formats.ts";
import { writeQuiz } from "../night/fakes.ts";
import { tempDataDir } from "../helpers/process.ts";
import { Night } from "./driver.ts";

const OUT = process.argv[2] ?? join(import.meta.dir, "../../dist/clips-browser");
const PORT = 22000 + Math.floor(Math.random() * 2000);
const PUBLIC = `http://127.0.0.1:${PORT}`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const quiz: QuizFile = {
  format: QUIZ_FORMAT, id: "clips", title: "Clip Quiz", updatedAt: "2026-11-29T10:00:00.000Z",
  settings: { ...DEFAULT_QUIZ_SETTINGS, timerSeconds: 120 },
  rounds: [{ id: "r-clip0000", title: "Sights and sounds", questions: [
    { id: "q-clipvid0", text: "What is this test pattern called?", points: 3, media: { kind: "video", file: "q-clipvid0-aaaa.webm" }, answer: { type: "text", accepted: ["Test card"] } },
    { id: "q-clipaud0", text: "What note is this?", media: { kind: "audio", file: "q-clipaud0-bbbb.mp3", alt: "A single tone" }, answer: { type: "text", accepted: ["E"] } },
  ] }],
  suddenDeath: [],
};

const problems: string[] = [];
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) problems.push(what); };

async function main() {
  const dataDir = tempDataDir("lockin-clips-");
  writeQuiz(dataDir, quiz, {
    "q-clipvid0-aaaa.webm": readFileSync(join(import.meta.dir, "clip-video.webm")),
    "q-clipaud0-bbbb.mp3": readFileSync(join(import.meta.dir, "clip-audio.mp3")),
  });
  const night = new Night(dataDir, { port: PORT, publicUrl: PUBLIC });
  await night.start();
  const browser = await chromium.launch(process.env.LOCKIN_CHROMIUM ? { executablePath: process.env.LOCKIN_CHROMIUM } : {});
  const watch = (name: string, page: Page) => {
    page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket/.test(m.text())) problems.push(`${name}: console error: ${m.text()}`); });
  };
  const [cname, cvalue] = night.cookie.split("=");
  const cookie = { name: cname!, value: cvalue!, url: PUBLIC };
  try {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await hostCtx.addCookies([cookie]);
    const host = await hostCtx.newPage();
    watch("console", host);
    // The TV, paired by the console's session (D5).
    const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await tvCtx.addCookies([cookie]);
    await tvCtx.addInitScript(() => {
      let pressed = false;
      addEventListener("keydown", () => { pressed = true; }, true);
      addEventListener("pointerdown", () => { pressed = true; }, true);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (!pressed && !this.muted) return Promise.reject(new DOMException("play() needs a press first", "NotAllowedError"));
        return play.call(this);
      };
    });
    const tv = await tvCtx.newPage();
    watch("display", tv);

    const { roomCode } = await night.cmd("night.open", { quizId: quiz.id }) as { roomCode: string };
    await tv.goto(`${PUBLIC}/display`);
    await host.goto(`${PUBLIC}/host/run`);
    const hint = await tv.waitForSelector(".sound-hint:not([hidden])", { timeout: 5000 }).then(() => true, () => false);
    await tv.screenshot({ path: join(OUT, "01-lobby-sound-hint.png") });
    check(hint, "the lobby asks for one press of OK because the quiz has clips");

    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    watch("phone", phone);
    await phone.goto(`${PUBLIC}${new URL(night.hostView().night!.joinUrl).pathname}`);
    await phone.fill("#team-name", "Clip Joint");
    await phone.click(".ph-foot .btn.primary");
    await phone.waitForFunction(() => document.querySelector(".ph-top .team")?.textContent === "Clip Joint", null, { timeout: 5000 });
    void roomCode;

    await night.cmd("quiz.start");
    await night.cmd("round.start");
    await night.cmd("question.next");
    await tv.waitForSelector(".q-clip:not([hidden]) video", { timeout: 5000 });
    await host.waitForSelector(".clip-box:not([hidden]) [data-cmd='clip.play']:not([hidden])", { timeout: 5000 });
    const lengthShown = await host.waitForFunction(() => /0:10/.test(document.querySelector(".clip-box:not([hidden]) .clip-state")?.textContent ?? ""), null, { timeout: 5000 }).then(() => true, () => false);
    check(lengthShown, `the console shows the clip's length: "${await host.textContent(".clip-box:not([hidden]) .clip-state")}"`);
    // H-28: the bonus shows on the display and the phone.
    const tvBonus = (await tv.textContent(".q-points:not([hidden])").catch(() => ""))?.trim() ?? "";
    check(tvBonus === "Bonus · 3 points", `the display shows the bonus: "${tvBonus}"`);
    const phoneBonus = await phone.waitForSelector(".qpoints", { timeout: 5000 }).then((e) => e.textContent(), () => "");
    check(phoneBonus === "Bonus: 3 points", `the phone shows the bonus: "${phoneBonus}"`);
    await phone.waitForSelector(".qclip.video", { timeout: 5000 });
    const phoneLine = (await phone.textContent(".qclip.video"))?.trim() ?? "";
    const phoneMedia = await phone.evaluate(() => document.querySelectorAll("video, audio").length);
    await phone.screenshot({ path: join(OUT, "02-phone-video-line.png") });
    check(phoneLine.length > 0 && phoneMedia === 0, `the phone shows a clip line and no clip: "${phoneLine}"`);
    await host.screenshot({ path: join(OUT, "03-console-clip.png") });

    // Play: the strict autoplay rule refuses sound before a press, so the display asks for OK.
    await host.click(".clip-box:not([hidden]) [data-cmd='clip.play']");
    const asked = await tv.waitForSelector(".clip-unblock:not([hidden])", { timeout: 5000 }).then(() => true, () => false);
    await tv.screenshot({ path: join(OUT, "04-display-press-ok.png") });
    check(asked, "the display asks for OK when the browser refuses to start the sound");
    const focused = await tv.evaluate(() => document.activeElement?.className ?? "");
    check(focused === "clip-unblock", `the Press OK button has the focus (${focused})`);
    await tv.keyboard.press("Enter");
    const time = () => tv.evaluate(() => (document.querySelector(".q-clip video") as HTMLVideoElement | null)?.currentTime ?? -1);
    const paused = () => tv.evaluate(() => (document.querySelector(".q-clip video") as HTMLVideoElement | null)?.paused ?? true);
    await tv.waitForTimeout(1500);
    const t1 = await time();
    await tv.screenshot({ path: join(OUT, "05-display-video-playing.png") });
    check(t1 > 0.5 && !(await paused()), `after OK the video plays on the display (at ${t1.toFixed(2)} s)`);
    check(await tv.evaluate(() => document.querySelector(".clip-unblock")?.hasAttribute("hidden") ?? false), "the Press OK button has gone");
    await host.waitForFunction(() => /Playing on the display/.test(document.querySelector(".clip-box:not([hidden]) .clip-state")?.textContent ?? ""), null, { timeout: 3000 })
      .then(() => check(true, "the console says the clip is playing"), () => check(false, "the console says the clip is playing"));

    // Pause holds it.
    await host.click(".clip-box:not([hidden]) [data-cmd='clip.pause']");
    await tv.waitForTimeout(600);
    const p1 = await time();
    await tv.waitForTimeout(800);
    const p2 = await time();
    check((await paused()) && Math.abs(p2 - p1) < 0.05, `Pause holds the video (${p1.toFixed(2)} s, then ${p2.toFixed(2)} s)`);

    // Restart starts it again from the beginning.
    await host.click(".clip-box:not([hidden]) [data-cmd='clip.restart']");
    await tv.waitForTimeout(700);
    const r1 = await time();
    check(r1 < p2 && r1 < 1.2 && !(await paused()), `Restart plays it from the start (at ${r1.toFixed(2)} s, was ${p2.toFixed(2)} s)`);

    // The lock takes it off the screen.
    await night.cmd("lock");
    await tv.waitForTimeout(400);
    check(await tv.evaluate(() => document.querySelectorAll("video").length === 0), "the lock takes the video off the display");

    // A sound clip: the earlier press still counts, so it plays without asking again.
    await night.cmd("question.next");
    await tv.waitForSelector(".q-clip:not([hidden]) .clip-audio", { timeout: 5000 });
    await host.waitForSelector(".clip-box:not([hidden]) [data-cmd='clip.play']:not([hidden])", { timeout: 5000 });
    await host.click(".clip-box:not([hidden]) [data-cmd='clip.play']");
    await tv.waitForTimeout(1500);
    const a = await tv.evaluate(() => { const el = document.querySelector(".q-clip audio") as HTMLAudioElement | null; return el ? { t: el.currentTime, paused: el.paused } : null; });
    const bars = await tv.evaluate(() => document.querySelector(".clip-stage")?.classList.contains("playing") ?? false);
    const askedAgain = await tv.evaluate(() => !(document.querySelector(".clip-unblock")?.hasAttribute("hidden") ?? true));
    await tv.screenshot({ path: join(OUT, "06-display-audio-playing.png") });
    check(!!a && a.t > 0.5 && !a.paused && bars && !askedAgain, `the sound clip plays with its bars, without asking again (${JSON.stringify(a)})`);
    await phone.waitForSelector(".qclip.audio", { timeout: 5000 });
    await phone.screenshot({ path: join(OUT, "07-phone-audio-line.png") });
    check(((await phone.textContent(".qclip.audio")) ?? "").trim().length > 0, "the phone shows a sound clip line");
    await host.screenshot({ path: join(OUT, "08-console-audio-playing.png") });
    await night.cmd("lock");
    await night.cmd("round.finish");

    // Clip replay at reveal (Cas, 2026-11-29): the answer first, then Play again puts the clip beside it.
    await night.cmd("reveal.start");
    await tv.waitForSelector(".reveal-main", { timeout: 5000 });
    check(await tv.evaluate(() => document.querySelector(".reveal-clip")?.hasAttribute("hidden") ?? false), "the reveal starts with no clip on the display");
    const again = await host.waitForSelector(".clip-box:not([hidden]) [data-cmd='clip.play']:not([hidden])", { timeout: 5000 }).then(() => true, () => false);
    check(again && /Play again/.test((await host.textContent(".clip-box:not([hidden]) [data-cmd='clip.play']")) ?? ""), "the console offers Play again on the reveal");
    await host.screenshot({ path: join(OUT, "11-console-reveal-replay.png") });
    await host.click(".clip-box:not([hidden]) [data-cmd='clip.play']");
    await tv.waitForTimeout(1500);
    const rv = await tv.evaluate(() => { const el = document.querySelector(".reveal-clip:not([hidden]) video") as HTMLVideoElement | null; return el ? { t: el.currentTime, paused: el.paused } : null; });
    const answerShown = await tv.evaluate(() => (document.querySelector(".reveal-main .answer-text")?.textContent ?? "").trim());
    await tv.screenshot({ path: join(OUT, "12-display-reveal-replay.png") });
    check(!!rv && rv.t > 0.5 && !rv.paused && answerShown === "Test card", `the clip plays again beside the answer (${JSON.stringify(rv)}, "${answerShown}")`);
    await night.cmd("reveal.next");
    await tv.waitForTimeout(400);
    check(await tv.evaluate(() => document.querySelectorAll("video").length === 0), "the next reveal takes the video off the display");
    await night.cmd("quiz.end", { early: true });
    await night.cmd("night.close");

    // The builder: a clip question shows a player; another question gets a clip by upload.
    const build = await hostCtx.newPage();
    watch("builder", build);
    await build.goto(`${PUBLIC}/host/build?quiz=${quiz.id}`);
    await build.click('[role=tab]:has-text("Rounds")');
    await build.click(".q-list a:visible >> nth=0");
    const preview = await build.waitForSelector(".picture.clip video", { timeout: 5000 }).then(() => true, () => false);
    await build.screenshot({ path: join(OUT, "09-builder-video-clip.png") });
    check(preview, "the builder shows the video clip with a player");
    const pts = await build.inputValue("#q-points").catch(() => "");
    check(pts === "3", `the builder shows the question's points (${pts})`);
    await build.click('text=Remove video');
    await build.waitForSelector("text=Add a video clip", { timeout: 5000 });
    await build.screenshot({ path: join(OUT, "10-builder-add-media.png") });
    const input = await build.$('label:has-text("Add a video clip") input[type=file]');
    await input!.setInputFiles(join(import.meta.dir, "clip-video.webm"));
    const uploaded = await build.waitForSelector(".picture.clip video", { timeout: 10000 }).then(() => true, () => false);
    const src = await build.evaluate(() => document.querySelector(".picture.clip video")?.getAttribute("src") ?? "");
    check(uploaded && /q-clipvid0-[0-9a-f]{16}\.webm$/.test(src), `a picked video clip is uploaded and shown (${src})`);
  } finally {
    await browser.close();
    await night.stop();
  }
  console.log(results.join("\n"));
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`\nAll clip checks passed. Screenshots in ${OUT}`);
}

await main();
