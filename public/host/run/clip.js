// @ts-check
// A question's sound or video clip (H-24, H-25; Cas, 2026-11-29). It plays on the display only,
// through the pub's speakers; the host plays, pauses and restarts it here. The console loads only
// the clip's metadata (muted, never played) to show how long it is.
import { html } from "/vendor/arrow/index.mjs";
import { clipPosition, clipTime } from "./logic.js";
import { page, ui } from "./state.js";
import { cmdButton } from "./ui.js";

/** @typedef {import("../../../src/shared/protocol").QuestionHost} QuestionHost */
/** @typedef {import("../../../src/shared/protocol").QuestionPublic} QuestionPublic */

/**
 * The clip panel under the question: what it is, where it is, and Play, Pause and Restart.
 * With `replay`, the panel is on the reveal: the host may play the clip again on the display,
 * beside the answer (Cas, 2026-11-29), though the question is locked.
 * @param {() => QuestionHost | QuestionPublic | null | undefined} q
 * @param {{ replay?: boolean }} [opts]
 */
export function clipBox(q, opts = {}) {
  const replay = !!opts.replay;
  const clip = () => q()?.clip || null;
  const url = () => clip()?.url || "";
  const duration = () => (url() && ui.clipUrl === url() ? ui.clipMs : null);
  const pos = () => { const c = clip(); return c ? clipPosition(c.play, page.now, duration()) : 0; };
  const state = () => {
    const c = clip();
    if (!c) return "stopped";
    const d = duration();
    if (c.play.state === "playing" && d !== null && pos() >= d) return "finished";
    return c.play.state;
  };
  const open = () => replay || q()?.status === "open";
  const qid = () => ({ questionId: q()?.id || "" });
  const status = () => {
    const d = duration();
    const total = d === null ? "" : ` / ${clipTime(d)}`;
    switch (state()) {
      case "playing": return `Playing on the display · ${clipTime(pos())}${total}`;
      case "paused": return `Paused at ${clipTime(pos())}${total}`;
      case "finished": return `Played to the end${total}`;
      default:
        if (replay) return d === null ? "Play it again for the room" : `Play it again for the room · ${clipTime(d)} long`;
        return d === null ? "Not played yet" : `Not played yet · ${clipTime(d)} long`;
    }
  };
  const onMeta = (/** @type {Event} */ e) => {
    const el = /** @type {HTMLMediaElement} */ (e.target);
    const src = el.getAttribute("src") || "";
    if (src && Number.isFinite(el.duration)) { ui.clipMs = Math.round(el.duration * 1000); ui.clipUrl = src; }
  };
  return html`<div class="clip-box" hidden="${() => !clip()}">
    <audio class="clip-meta" preload="metadata" muted src="${url}" @loadedmetadata="${onMeta}"></audio>
    <div class="clip-head"><span class="label-s">${() => (clip()?.kind === "video" ? "Video clip" : "Sound clip")}</span>
      <span class="${() => `clip-state ${state()}`}" role="status">${status}</span></div>
    <div class="clip-btns" hidden="${() => !open()}">
      ${cmdButton("clip.play", () => (state() === "paused" ? "Resume clip" : replay ? "Play again on display" : "Play on display"), { args: qid, show: () => state() === "stopped" || state() === "paused" })}
      ${cmdButton("clip.pause", "Pause clip", { show: () => clip()?.play.state === "playing" })}
      ${cmdButton("clip.restart", () => (state() === "finished" ? "Play again" : "Restart"), { args: qid, show: () => state() !== "stopped", cls: "ghost" })}
    </div>
    <p class="muted s" hidden="${() => !open() || replay}">Plays on the display only, through the pub speakers. If the display asks for it, press OK on the TV remote once.</p>
    <p class="muted s" hidden="${() => !replay}">Plays on the display beside the answer. It stops when you move on.</p>
    <p class="muted s" hidden="${open}">The clip stops when the answers lock.</p>
  </div>`;
}
