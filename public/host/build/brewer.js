// @ts-check
// Brewmaster (H-32): "Brew questions" in a round (Cas, 2026-11-30). The host picks how many,
// the answer types (one, several or a mix), the difficulty and "family friendly"; the round's
// title is the topic. Bouncer checks every brewed question first, so each comes back with ✓ or
// ⚠ and the reason. The ✓ ones start ticked (UI-86); the host changes any tick, brews again to replace the rest, or writes their
// own. "Suggest a question" is the same brew with a count of 1.
//
// The review list is the Open Trivia DB import's (review-list.js), so both work the same way.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { spinner } from "../loading.js";
import { ApiError } from "./api.js";
import { aiHelp, loadAiHelp, runJob } from "./ai-help.js";
import { createReviewList, passedCheck, reviewMemory } from "./review-list.js";

/** @typedef {import("../../../src/shared/formats").DraftQuestion} DraftQuestion */
/** @typedef {import("../../../src/shared/ai-api").BrewType} BrewType */
/** @typedef {import("../../../src/shared/ai-api").BrewResult} BrewResult */

/** As BREW_MAX in src/shared/ai-api.ts. */
export const BREW_MAX = 10;
/** @type {[BrewType, string][]} */
const TYPES = [["text", "Text"], ["choice", "Choice"], ["number", "Number"], ["closest", "Closest"], ["datetime", "Date or time"]];
const TYPE_NAMES = /** @type {Record<string, string>} */ ({ text: "Typed answer", choice: "Multiple choice", number: "Number", closest: "Closest number wins", datetime: "Date or time" });
const DIFFICULTIES = /** @type {const} */ ([["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"], ["mixed", "Varied"]]);

/**
 * Each round's panel as plain data, by round id: the round's editor is rebuilt whenever the host
 * opens a question, and brewed questions (paid for) must still be there on the way back.
 * @typedef {{ open: boolean, count: number, types: string, difficulty: string, familyFriendly: boolean,
 *   note: string, error: string, list: import("./review-list.js").ReviewMemory, brewed: string[], running: Promise<unknown> | null }} BrewMemory
 */
/** @type {Map<string, BrewMemory>} */
const memories = new Map();

/** @param {Event} e */
const val = (e) => /** @type {HTMLInputElement} */ (e.target).value;

/**
 * `key`: the round's id; `room`: how many more questions the round can take; `add`: puts
 * questions in the round and returns how many went in; `texts`: the round's question texts now
 * (not to be repeated).
 * @param {{ key: string, room: () => number, add: (questions: DraftQuestion[]) => number, roundName: () => string,
 *   roundTitle: () => string, quizTitle: () => string, texts: () => string[] }} ctx
 */
export function brewPanel(ctx) {
  /** @type {BrewMemory} */
  const mem = memories.get(ctx.key) ?? { open: false, count: 5, types: "text,choice", difficulty: "medium", familyFriendly: true, note: "", error: "", list: reviewMemory(), brewed: [], running: null };
  memories.set(ctx.key, mem);
  const st = reactive({
    open: mem.open,
    count: mem.count,
    /** the ticked types, as a string so a change redraws the buttons: "text,choice" */
    types: mem.types,
    difficulty: mem.difficulty,
    familyFriendly: mem.familyFriendly,
    busy: mem.running !== null,
    secs: 0,
    error: mem.error,
    note: mem.note,
  });
  const list = createReviewList({ label: "Questions from Brewmaster", memory: mem.list });
  /** Every question text brewed for this round, so a brew again doesn't bring one back. */
  const brewed = mem.brewed;
  let seq = 0;
  /** Keeps the memory in step with what shows. */
  const remember = () => Object.assign(mem, { open: st.open, count: st.count, types: st.types, difficulty: st.difficulty, familyFriendly: st.familyFriendly, note: st.note, error: st.error });
  // A brew started before the editor was rebuilt: show its result when it lands.
  if (mem.running) mem.running.finally(() => { st.busy = false; st.note = mem.note; st.error = mem.error; list.reload(); });

  const types = () => /** @type {BrewType[]} */ (st.types.split(",").filter(Boolean));
  const allTypes = () => types().length === TYPES.length;
  /** @param {BrewType} t */
  function toggleType(t) {
    const now = new Set(types());
    if (now.has(t)) { if (now.size > 1) now.delete(t); } else now.add(t);
    st.types = TYPES.map(([v]) => v).filter((v) => now.has(v)).join(",");
  }

  const most = () => Math.max(1, Math.min(BREW_MAX, ctx.room()));

  function open() {
    st.open = true;
    st.note = "";
    st.count = Math.max(1, Math.min(st.count, most()));
    remember();
    void loadAiHelp();
  }

  /** @param {number} count @param {(out: any[]) => void} show */
  async function brew(count, show) {
    remember();
    const p = brewOnce(count).then((out) => { if (out) show(out); remember(); });
    mem.running = p;
    try { await p; } finally { if (mem.running === p) mem.running = null; }
  }

  /** @param {number} count */
  async function brewOnce(count) {
    st.busy = true;
    st.error = "";
    st.note = "";
    st.secs = 0;
    try {
      /** @type {BrewResult} */
      const res = await runJob("/api/ai/brewmaster", {
        quizTitle: ctx.quizTitle(), roundTitle: ctx.roundTitle(), count, types: types(),
        difficulty: st.difficulty, familyFriendly: st.familyFriendly,
        avoid: [...ctx.texts(), ...brewed].filter((s) => s.trim() !== "").slice(-100),
      }, (s) => { st.secs = s; });
      for (const c of res.candidates) brewed.push(c.question.text);
      const warn = res.candidates.filter((c) => c.check.state === "warn").length;
      const notes = [];
      if (warn > 0) notes.push(`Bouncer has doubts about ${warn}, so ${warn === 1 ? "it starts" : "they start"} unticked: read why before you keep ${warn === 1 ? "it" : "them"}.`);
      if (res.candidates.length < count) notes.push(`Brewmaster wrote ${res.candidates.length} of ${count}${res.dropped > 0 ? ": some didn't fit Lock-In's rules" : ""}. Brew again for more.`);
      st.note = notes.join(" ");
      return res.candidates.map((c) => ({
        key: `b${Date.now().toString(36)}${++seq}`,
        question: c.question,
        meta: [TYPE_NAMES[c.question.answer.type] ?? c.question.answer.type, c.question.note ? `Note: ${c.question.note}` : ""].filter(Boolean).join(" · "),
        check: c.check,
      }));
    } catch (e) {
      st.error = e instanceof ApiError || e instanceof Error ? e.message : String(e);
      return null;
    } finally {
      st.busy = false;
    }
  }

  async function brewFirst() {
    await brew(Math.max(1, Math.min(Math.floor(st.count) || 1, most())), (out) => list.set(out, passedCheck));
  }

  async function brewAgain() {
    const n = list.unkept();
    if (n === 0) return;
    await brew(Math.min(n, BREW_MAX), (out) => list.replaceUnkept(out, passedCheck));
  }

  /** "Suggest a question": one question with the panel's settings, straight away. */
  async function suggest() {
    open();
    st.count = 1;
    if (!aiHelp.brewmaster.ok || ctx.room() === 0 || ctx.roundTitle().trim() === "") {
      if (ctx.roundTitle().trim() === "") st.error = "Give the round a title first: Brewmaster uses it as the topic.";
      return;
    }
    await brewFirst();
  }

  function addKept() {
    const kept = list.kept();
    if (kept.length === 0) return;
    const n = ctx.add(kept.map((c) => c.question));
    list.clear();
    st.note = n === kept.length
      ? `Added ${n} ${n === 1 ? "question" : "questions"} to ${ctx.roundName()}. Each one is a normal question now: open it to edit.`
      : `Added ${n} of ${kept.length}: a round holds at most 30 questions.`;
    remember();
  }

  /**
   * @param {string} label @param {readonly (readonly [string, string])[]} opts
   * @param {() => string} get @param {(v: string) => void} set
   */
  const seg = (label, opts, get, set) => html`<div class="seg" role="radiogroup" aria-label="${label}">
    ${opts.map(([v, text]) => html`<button type="button" role="radio" aria-checked="${() => (get() === v ? "true" : "false")}" @click="${() => set(v)}">${text}</button>`)}
  </div>`;

  const busyLine = () => `Brewmaster is writing, then Bouncer checks${st.secs > 0 ? ` (${st.secs} s)` : ""}. This can take a minute or two.`;
  const noTitle = () => ctx.roundTitle().trim() === "";

  const panel = html`<section class="card imp bw" hidden="${() => !st.open}" aria-label="Brew questions with Brewmaster">
    <div class="row between"><h2>Brew questions</h2>
      <button type="button" class="btn ghost small" @click="${() => { st.open = false; remember(); }}">Close</button></div>
    <p class="muted s">Brewmaster writes questions on the round's title, then Bouncer checks each one: ✓ if it found nothing, ⚠ with the reason if it has doubts.
      Tick the ones to keep. AI can be wrong, so read each question before the night.</p>
    <p class="form-error s" hidden="${() => !noTitle()}">Give the round a title first: Brewmaster uses it as the topic (for example "80s music").</p>
    <div class="imp-grid">
      <div class="field"><label class="l" for="bw-n">How many</label>
        <div class="unit"><input id="bw-n" class="input short" type="number" min="1" max="${() => String(most())}" step="1" inputmode="numeric"
          value="${() => st.count}" @input="${(/** @type {Event} */ e) => { const n = Number(val(e)); if (Number.isFinite(n) && n > 0) st.count = n; }}"><span>${() => `of up to ${most()}`}</span></div></div>
      <div class="field"><span class="l">Difficulty</span>${seg("Difficulty", DIFFICULTIES, () => st.difficulty, (v) => { st.difficulty = v; })}</div>
      <div class="field bw-types"><span class="l">Question types</span>
        <div class="seg" role="group" aria-label="Question types">
          <button type="button" aria-pressed="${() => (allTypes() ? "true" : "false")}" @click="${() => { st.types = TYPES.map(([v]) => v).join(","); }}">Mix</button>
          ${TYPES.map(([v, text]) => html`<button type="button" aria-pressed="${() => (types().includes(v) ? "true" : "false")}" @click="${() => toggleType(v)}">${text}</button>`)}
        </div>
        <p class="muted s">Mix for all five, or pick one or several. No pictures or clips.</p></div>
      <div class="field bw-family"><label class="l" for="bw-family">Family friendly</label>
        <div class="row"><input type="checkbox" class="switch" id="bw-family" checked="${() => st.familyFriendly}" @change="${(/** @type {Event} */ e) => { st.familyFriendly = /** @type {HTMLInputElement} */ (e.target).checked; }}">
          <span class="muted s">No swearing, sex, drugs or gore.</span></div></div>
    </div>
    <div class="row">
      <button type="button" class="btn primary" disabled="${() => st.busy || ctx.room() === 0 || noTitle() || !aiHelp.brewmaster.ok}" @click="${brewFirst}">Brew questions</button>
      <span class="muted s busy-line" hidden="${() => !st.busy}">${spinner()}${() => busyLine()}</span>
      <span class="muted s" hidden="${() => ctx.room() > 0}">This round is full (30 questions).</span>
    </div>
    <p class="muted s" hidden="${() => aiHelp.brewmaster.ok}">${() => aiHelp.brewmaster.why}</p>
    <p class="form-error" role="alert" hidden="${() => !st.error}">${() => st.error}</p>
    <p class="muted s imp-note" role="status" hidden="${() => !st.note}">${() => st.note}</p>
    <div class="imp-review" hidden="${() => list.state.items.length === 0}">
      <div class="row between imp-review-head">
        <p class="s"><b>${() => String(list.state.count)}</b>${() => ` of ${list.state.items.length} ticked to keep`}</p>
        <div class="row"><button type="button" class="btn ghost small" @click="${() => list.tickAll(true)}">Tick all</button>
          <button type="button" class="btn ghost small" @click="${() => list.tickAll(false)}">Untick all</button></div>
      </div>
      ${list.view()}
      <div class="row imp-actions">
        <button type="button" class="btn primary" disabled="${() => list.state.count === 0}" @click="${addKept}">${() => `Add ${list.state.count || ""} to the round`.replace("  ", " ")}</button>
        <button type="button" class="btn ghost" disabled="${() => st.busy || list.state.items.length === list.state.count || !aiHelp.brewmaster.ok}" @click="${brewAgain}">Brew again to replace the rest</button>
      </div>
    </div>
  </section>`;

  return {
    /** "Brew questions" for the round's button row. */
    button: () => html`<button type="button" class="btn ghost" aria-expanded="${() => String(st.open)}" disabled="${() => !aiHelp.brewmaster.ok && !st.open}"
      @click="${() => { if (st.open) { st.open = false; remember(); } else open(); }}">Brew questions</button>`,
    /** "Suggest a question": a brew of one. */
    suggest: () => html`<button type="button" class="btn ghost" disabled="${() => !aiHelp.brewmaster.ok || st.busy || ctx.room() === 0}" @click="${suggest}">Suggest a question</button>`,
    panel: () => panel,
  };
}
