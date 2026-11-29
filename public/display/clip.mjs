// @ts-check
// The display's clip player (H-24, H-25; Cas, 2026-11-29). A question's sound or video clip
// plays here only, through the pub's speakers, when the host presses Play on the console. The
// server says where the clip should be (ClipPlay: playing from positionMs at server time `at`,
// or paused); this keeps one media element in step with it.
//
// Not built with Arrow: a media element must outlive view updates, or it would start again
// on every state. The player lives in one box that is moved into the screen's clip slot
// (`[data-clip-slot]`) whenever that slot is (re)built.
//
// Autoplay: a browser may refuse to start sound until someone has pressed something on the page
// (Chrome's autoplay rule; Android TV browsers often go further). A press of OK on the remote
// counts, and lasts until the page reloads. When play() is refused, the box shows a big
// "Press OK to play" button, focused so OK presses it; the lobby asks for one press up front.

/** @typedef {import("../../src/shared/protocol").ClipPublic} ClipPublic */

/** Seek when the clip is this far from where the server says it should be. */
export const DRIFT_MS = 1200;

/**
 * Where a clip should be now, in ms.
 * @param {ClipPublic["play"]} play
 * @param {number} now server time
 */
export function wantedPosition(play, now) {
  if (play.state === "playing" && play.at !== null) return play.positionMs + Math.max(0, now - play.at);
  return play.positionMs;
}

/**
 * @param {Document} doc
 * @param {{ onBlocked?: (blocked: boolean) => void }} [opts]
 */
export function createClipPlayer(doc, opts = {}) {
  const box = doc.createElement("div");
  box.className = "clip-stage";
  /** @type {HTMLVideoElement | HTMLAudioElement | null} */ let el = null;
  let kind = "";
  let url = "";
  let blocked = false;
  /** The play() call on its way, so a tick does not start another one. */
  let starting = false;
  /**
   * How far the display is behind the server's clock for this clip, in ms: the time it waited
   * for a press of OK. The clip then plays from where it was, not from wherever the server's
   * clock has got to. Kept across pause and resume; cleared when the clip starts from 0.
   */
  let lagMs = 0;
  /** Server time the browser refused to play, or 0. */
  let blockedSince = 0;

  const visual = doc.createElement("div");
  visual.className = "clip-audio";
  const bars = doc.createElement("div");
  bars.className = "clip-bars";
  bars.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 7; i++) bars.appendChild(doc.createElement("i"));
  const label = doc.createElement("div");
  label.className = "clip-label";
  label.textContent = "Listen";
  visual.appendChild(bars);
  visual.appendChild(label);

  const button = doc.createElement("button");
  button.type = "button";
  button.className = "clip-unblock";
  button.textContent = "Press OK to play the clip";
  button.hidden = true;
  /** The play the button retries: set by sync(). */
  /** @type {(() => void) | null} */ let retry = null;
  button.addEventListener("click", function () { if (retry) retry(); });

  function setBlocked(/** @type {boolean} */ b, /** @type {number} */ at) {
    if (blocked === b) return;
    blocked = b;
    if (b) blockedSince = at;
    else if (blockedSince) { lagMs += Math.max(0, at - blockedSince); blockedSince = 0; }
    button.hidden = !b;
    box.classList.toggle("blocked", b);
    if (b) { try { button.focus({ preventScroll: true }); } catch (e) { /* old browser */ } }
    if (opts.onBlocked) opts.onBlocked(b);
  }

  function clear() {
    if (el) { try { el.pause(); el.removeAttribute("src"); el.load(); } catch (e) { /* gone */ } el.remove(); }
    el = null; kind = ""; url = ""; starting = false;
    box.classList.remove("video", "audio", "playing");
    setBlocked(false, 0);
    lagMs = 0; blockedSince = 0;
  }

  /** @param {ClipPublic} clip */
  function ensure(clip) {
    if (el && url === clip.url && kind === clip.kind) return el;
    clear();
    kind = clip.kind;
    url = clip.url || "";
    el = /** @type {HTMLVideoElement | HTMLAudioElement} */ (doc.createElement(kind === "video" ? "video" : "audio"));
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    el.controls = false;
    el.src = url;
    box.classList.add(kind);
    while (box.firstChild) box.removeChild(box.firstChild);
    if (kind === "audio") box.appendChild(visual);
    box.appendChild(el);
    box.appendChild(button);
    return el;
  }

  /** Moves the box into the screen's slot if the slot was rebuilt. */
  function place() {
    const slot = doc.querySelector("[data-clip-slot]");
    if (slot && box.parentNode !== slot) slot.appendChild(box);
    return !!slot;
  }

  /**
   * Keeps the clip in step with the server.
   * @param {ClipPublic | null} clip the clip of the question on screen, or null
   * @param {number} now server time
   */
  function sync(clip, now) {
    if (!clip || !clip.url) { if (el) clear(); return; }
    const media = ensure(clip);
    const onScreen = place();
    const play = clip.play;
    lastNow = now;
    if (play.state === "stopped" || !onScreen) {
      if (!media.paused) media.pause();
      if (play.state === "stopped" && media.currentTime > 0 && media.readyState > 0) media.currentTime = 0;
      box.classList.remove("playing");
      setBlocked(false, now);
      if (play.state === "stopped") lagMs = 0;
      return;
    }
    if (play.positionMs === 0 && play.at !== startedAt) lagMs = 0;   // (re)started from the beginning
    startedAt = play.at;
    // While waiting for OK the clip stays where it was.
    const want = Math.max(0, wantedPosition(play, blocked ? blockedSince : now) - lagMs) / 1000;
    const dur = Number.isFinite(media.duration) ? media.duration : null;
    const ended = dur !== null && want >= dur;
    if (media.readyState > 0 && Math.abs(media.currentTime - Math.min(want, dur ?? want)) * 1000 > DRIFT_MS) {
      try { media.currentTime = Math.min(want, dur ?? want); } catch (e) { /* not seekable yet */ }
    }
    if (play.state === "paused" || ended) {
      if (!media.paused) media.pause();
      box.classList.remove("playing");
      setBlocked(false, now);
      return;
    }
    box.classList.add("playing");
    if (media.paused && !starting) start(media);
  }

  /** Server time of the last sync, and the play the clip is on (its `at`). */
  let lastNow = 0;
  /** @type {number | null} */ let startedAt = null;

  /** @param {HTMLMediaElement} media */
  function start(media) {
    starting = true;
    retry = function () { setBlocked(false, lastNow); start(media); };
    let p;
    try { p = media.play(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(function () { starting = false; setBlocked(false, lastNow); }, function (/** @type {any} */ err) {
      starting = false;
      // NotAllowedError: the browser wants a press first. Anything else (still loading,
      // a format it can't play) is tried again on the next tick.
      if (err && err.name === "NotAllowedError") setBlocked(true, lastNow);
    });
  }

  return {
    sync,
    get blocked() { return blocked; },
    dispose: clear,
  };
}

/**
 * Has anyone pressed anything on this page yet? Browsers allow sound after a press.
 * @param {Window} w
 */
export function soundAllowed(w) {
  const ua = /** @type {any} */ (w.navigator).userActivation;
  return !!(ua && ua.hasBeenActive);
}
