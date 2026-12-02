// @ts-check
// Round intro and asking (H-08, H-09): the host's script, the question on screen with its
// answer and note, timer controls and the answered count.
import { html } from "/vendor/arrow/index.mjs";
import { countdown, countdownNow } from "/static/shared/countdown.mjs";
import { acceptedList, plural, pointsNote, steps } from "./logic.js";
import { clipBox } from "./clip.js";
import { markingPanel } from "./marking.js";
import { page, toggleHideAnswers, ui } from "./state.js";
import { cmdButton, dot, pool } from "./ui.js";

/** @typedef {import("../../../src/shared/protocol").QuestionHost} QuestionHost */
/** @typedef {import("../../../src/shared/protocol").TimerView} TimerView */

/** Hover text on a blurred answer. */
const secretTitle = () => (ui.hideAnswers ? "Hidden on this screen. Tap to see it for a few seconds." : "");

/** The step pills: Q1 locked, Q2 timer running, …, Mark, Reveal, Leaderboard. */
export function stepsLine() {
  return html`<div class="steps-line" aria-label="Where the round is">${pool(() => (page.view ? steps(page.view) : []), (s) =>
    html`<span class="${() => s()?.state || ""}" hidden="${() => !s()}">${() => s()?.label || ""}</span>`)}</div>`;
}

/**
 * The question text, picture, answer and host note: the question, then the answer (venue
 * colour) and the host note between hairlines (Last Call, "Running a question").
 * @param {() => QuestionHost | null | undefined} q
 */
export function questionBlock(q) {
  const alts = () => { const x = q(); return x ? acceptedList(x).slice(1) : []; };
  return html`<div class="question">
    <div class="q-meta">
      <span class="muted">${() => questionWhere(q())}</span>
      <label class="hide-toggle"><input type="checkbox" class="switch" checked="${() => ui.hideAnswers}" @change="${toggleHideAnswers}">Hide answers on this screen</label>
    </div>
    <img class="q-img" hidden="${() => !q()?.image}" src="${() => q()?.image || ""}" alt="The question's picture">
    ${clipBox(q)}
    <p class="qbig">${() => q()?.text || ""}</p>
    <div class="ans-grid">
      <div class="ans"><span class="label-s">Answer</span><b class="secret ans-text" title="${secretTitle}">${() => q()?.answerText || ""}</b>
        <span class="muted s secret" hidden="${() => alts().length === 0}">${() => `Also accepted: ${alts().join(", ")}`}</span></div>
      <div class="note"><span class="label-s">Host note</span><span class="secret fog">${() => q()?.note || "None for this question."}</span></div>
    </div>
  </div>`;
}

/** "Round 3 — Space · 04 / 08" for the question on show. @param {QuestionHost | null | undefined} q */
function questionWhere(q) {
  const r = page.view?.night?.round;
  if (!r || !q) return "";
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `Round ${r.index + 1} — ${r.title} · ${pad(q.number)} / ${pad(r.questionCount)}${pointsNote(q.points)}`;
}

/** Auto-run: whole seconds until the next question shows by itself, or null when none is pending. */
export function nextIn() {
  const at = page.view?.auto?.nextAt;
  return typeof at === "number" ? Math.max(0, Math.round((at - page.now) / 1000)) : null;
}

/** Auto-run starts timers, but not this one: a clip question waits for the host. @param {QuestionHost | null | undefined} q */
function clipWaits(q) {
  const a = page.view?.auto;
  const v = page.view;
  const last = v?.night?.lockMode !== "round" || (!!v?.round && v.round.shown === v.round.questions.length);
  return !!(a && a.on && a.timer && last && q && q.status === "open" && q.timer?.state === "idle" && q.clip);
}

/**
 * The timer row: the countdown in the venue's style (phone size), start, pause or resume,
 * +15 s, lock now, and the answered count.
 * @param {() => QuestionHost | null | undefined} q
 * @param {() => boolean} [perRound]
 */
export function timerBox(q, perRound = () => false) {
  const t = () => /** @type {TimerView | undefined} */ (q()?.timer);
  const open = () => q()?.status !== "locked";
  const off = () => t()?.state === "off";   // the quiz has no timer (settings.noTimer)
  return html`<div class="timer-box">
    <p class="timer-off muted" hidden="${() => !off()}">${() => (q()?.status === "locked" ? "Locked." : perRound() ? "No timer: the round stays open until you lock it." : "No timer: the question stays open until you lock it.")}</p>
    <div class="timer-cd" hidden="${off}">${countdown(html, {
      size: "small",
      style: () => page.view?.venue.countdown,
      timer: () => (q()?.status === "locked" ? { state: "done", durationMs: 1, locksAt: null, remainingMs: null } : t()),
      now: () => page.now,
      label: () => {
        if (q()?.status === "locked") return "Locked";
        const c = countdownNow(t(), page.now);
        return c.idle ? "Not started" : c.paused ? "Paused" : "seconds left";
      },
    })}</div>
    <div class="timer-btns">
      ${cmdButton("timer.start", () => (perRound() ? "Start round timer" : "Start timer"), { show: () => t()?.state === "idle" && q()?.status !== "locked" })}
      ${cmdButton("timer.resume", "Resume", { show: () => t()?.state === "paused" })}
      ${cmdButton("timer.pause", "Pause", { show: () => t()?.state !== "paused" && open() && !off() })}
      ${cmdButton("timer.add", "+15 s", { args: { seconds: 15 }, show: () => open() && !off() })}
      ${cmdButton("lock", () => (perRound() ? "Lock the round" : "Lock now"), { cls: "danger", show: () => open() || perRound() })}
    </div>
    <p class="auto-next" role="status" hidden="${() => nextIn() === null}"><span>${() => `Question ${(page.view?.round?.shown ?? 0) + 1} shows by itself in ${nextIn() ?? 0} s.`}</span>
      ${cmdButton("question.hold", "Hold", { cls: "ghost small" })}</p>
    <p class="auto-next muted s" hidden="${() => !clipWaits(q())}">This question has a clip, so its timer waits for you: play the clip, then press Start timer.</p>
    <p class="answered"><b>${() => String(q()?.answered ?? 0)}</b> of ${() => String(q()?.of ?? 0)} in
      <span class="pill ok" hidden="${() => !(q() && q()?.of && q()?.answered === q()?.of && q()?.status !== "locked")}"><i></i>Everyone has answered</span></p>
  </div>`;
}

/** How the round's answers lock, for the round intro. */
function roundLockWords() {
  const n = page.view?.night;
  if (n?.lockMode === "round") return n.noTimer ? ", answers lock together when you lock the round" : ", answers lock together at the end of the round";
  return n?.noTimer ? ", each stays open until you lock it" : ", each locks on its own timer";
}

export function roundIntroScreen() {
  const jokers = () => (page.view ? page.view.teams.filter((t) => t.jokerThisRound) : []);
  return html`<div class="stage">
    ${stepsLine()}
    <h1>${() => { const r = page.view?.night?.round; return r ? `Round ${r.index + 1}: ${r.title}` : "Next round"; }}</h1>
    <p class="muted">${() => { const r = page.view?.night?.round; return r ? `${plural(r.questionCount, "question")}${roundLockWords()}.` : ""; }}</p>
    <section class="card">
      <h3 class="label">Jokers on this round</h3>
      <p class="muted" hidden="${() => jokers().length > 0}">${() => (page.view?.night?.joker ? "No team has played its joker on this round yet. Teams can still play it until you start the round." : "This quiz has no joker.")}</p>
      <ul class="chips" hidden="${() => jokers().length === 0}">${pool(jokers, (t) => html`<li hidden="${() => !t()}">${dot(() => t()?.colour || 1, () => t()?.name || "")}${() => t()?.name || ""}</li>`)}</ul>
    </section>
    ${scriptList()}
  </div>`;
}

/** The round's questions and answers, for the host to read ahead. */
function scriptList() {
  return html`<section class="card script">
    <h3 class="label">This round</h3>
    <ol class="script-list">${pool(() => (page.view?.round ? page.view.round.questions : []), (q) => html`<li class="${() => (q()?.status === "locked" ? "done" : "")}" hidden="${() => !q()}">
      <span class="q">${() => q()?.text || ""}</span> <span class="a secret">${() => q()?.answerText || ""}</span></li>`)}</ol>
  </section>`;
}

export function askingScreen() {
  const perRound = () => page.view?.night?.lockMode === "round";
  const current = () => page.view?.current;
  const hasMarking = () => !!(page.view?.marking && page.view.marking.questions.length);
  return html`<div class="stage">
    ${stepsLine()}
    <div class="stack" hidden="${() => !current()}">${questionBlock(current)}${timerBox(current, perRound)}</div>
    <div class="card waiting" hidden="${() => !!current()}"><p class="qbig">${() => page.view?.lines.question || "The round has started."}</p>
      <p class="muted">No question on the display yet. Press Show question 1 when the room is ready.</p></div>
    <div hidden="${() => !perRound()}">${openSoFar()}</div>
    <section class="mark-now" hidden="${() => !hasMarking()}"><h2>Mark while you wait</h2>
      <p class="muted s">Locked questions can be marked now, or all together at the end of the round.</p>
      ${markingPanel()}</section>
    <p class="muted s" hidden="${hasMarking}">${() => (perRound() ? "Every question shown so far stays open on the phones until the round locks." : "You can mark a question as soon as it locks, or mark the whole round at the end.")}</p>
  </div>`;
}

/** Per-round mode: every question shown so far, still open. */
function openSoFar() {
  return html`<section class="card script">
    <h3 class="label">Shown so far</h3>
    <ol class="script-list">${pool(() => (page.view?.round ? page.view.round.questions.slice(0, page.view.round.shown) : []), (q) => html`<li hidden="${() => !q()}">
      <span class="q">${() => q()?.text || ""}</span> <span class="a secret">${() => q()?.answerText || ""}</span> <span class="muted s">${() => `${q()?.answered ?? 0} of ${q()?.of ?? 0}`}</span></li>`)}</ol>
  </section>`;
}
