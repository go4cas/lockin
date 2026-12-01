// @ts-check
// "Import from Open Trivia DB" in a round (Cas, 2026-11-30): pick a category, difficulty,
// type and how many; tick the questions to keep in a preview, fetch more to replace the
// rest, then add the kept ones to the round as normal questions the QM can edit. It works
// with AI help off. Every imported question keeps its Open Trivia DB source (CC BY-SA 4.0).
import { html, reactive } from "/vendor/arrow/index.mjs";
import { spinner } from "../loading.js";
import { MAX_AMOUNT, OtdbError, createClient, shortCategory, toDraft } from "./opentdb.js";
import { createReviewList } from "./review-list.js";

/** @typedef {import("../../../src/shared/formats").DraftQuestion} DraftQuestion */
/** @typedef {import("./opentdb.js").ImportOptions} ImportOptions */
/** @typedef {import("./opentdb.js").OtdbCategory} OtdbCategory */

/** One client for the page, so the 5-second gap holds across rounds. */
/** @type {ReturnType<typeof createClient> | null} */
let client = null;
/** @type {Promise<OtdbCategory[]> | null} */
let categories = null;

/** @param {ReturnType<typeof reactive>} st */
const getClient = (st) => (client ??= createClient({ onWait: (ms) => { st.wait = Math.ceil(ms / 1000); } }));

/** @param {Event} e */
const val = (e) => /** @type {HTMLInputElement} */ (e.target).value;

const DIFFICULTIES = /** @type {const} */ ([["", "Any"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]]);
const TYPES = /** @type {const} */ ([["", "Any"], ["multiple", "Multiple choice"], ["boolean", "True or false"]]);
const ANSWER_AS = /** @type {const} */ ([["choice", "Pick from the options"], ["text", "Type the answer"]]);

/**
 * `room`: how many more questions the round can take; `add`: puts questions in the round and
 * returns how many went in; `newId`: a fresh question id; `roundName`: for "Added 5 to ...";
 * `nameIfUntitled`: gives a round with no title one (the questions' category, UI-67).
 * @param {{ room: () => number, add: (questions: DraftQuestion[]) => number, newId: () => string, roundName: () => string, nameIfUntitled: (title: string) => void }} ctx
 */
export function importPanel(ctx) {
  /** Each fetched question's category, by its key in the review list. @type {Map<string, string>} */
  const categoryOf = new Map();
  const st = reactive({
    open: false,
    cats: /** @type {OtdbCategory[]} */ ([]),
    catsState: /** @type {"idle" | "loading" | "ready" | "error"} */ ("idle"),
    category: "",
    difficulty: /** @type {ImportOptions["difficulty"]} */ (""),
    type: /** @type {ImportOptions["type"]} */ (""),
    answerAs: /** @type {ImportOptions["answerAs"]} */ ("choice"),
    amount: 10,
    busy: false,
    wait: 0,
    error: "",
    note: "",
  });
  const list = createReviewList({ label: "Questions from Open Trivia DB" });
  let seq = 0;

  function open() {
    st.open = true;
    st.note = "";
    st.amount = Math.max(1, Math.min(st.amount, ctx.room() || 1));
    if (st.catsState === "idle" || st.catsState === "error") loadCategories();
  }

  function loadCategories() {
    st.catsState = "loading";
    const c = getClient(st);
    categories ??= c.categories();
    categories.then((cats) => {
      st.cats = cats;
      st.catsState = "ready";
      c.warm();
    }, (e) => {
      categories = null;
      st.catsState = "error";
      st.error = e instanceof Error ? e.message : String(e);
    });
  }

  /** @param {number} amount @returns {ImportOptions} */
  const options = (amount) => ({
    amount, category: st.category === "" ? null : Number(st.category),
    difficulty: st.difficulty, type: st.type, answerAs: st.answerAs,
  });

  /**
   * Asks Open Trivia DB and turns the answers into candidates.
   * @param {number} amount
   */
  async function ask(amount) {
    st.busy = true;
    st.error = "";
    st.note = "";
    st.wait = 0;
    try {
      const res = await getClient(st).questions(options(amount));
      const out = [];
      for (const o of res.questions) {
        const q = toDraft(o, st.answerAs, ctx.newId);
        if (!q) continue;
        const key = `c${++seq}`;
        categoryOf.set(key, shortCategory(o.category));
        out.push({ key, question: q, meta: `${shortCategory(o.category)} · ${o.difficulty}` });
      }
      const skipped = res.questions.length - out.length;
      const notes = [];
      if (res.restarted) notes.push("You'd seen every question for these choices, so Open Trivia DB started again: some may repeat.");
      if (skipped > 0) notes.push(`${skipped} ${skipped === 1 ? "question was" : "questions were"} too long for Lock-In and left out.`);
      st.note = notes.join(" ");
      return out;
    } catch (e) {
      st.error = e instanceof OtdbError || e instanceof Error ? e.message : String(e);
      return null;
    } finally {
      st.busy = false;
      st.wait = 0;
    }
  }

  async function fetchFirst() {
    const n = clampAmount(st.amount);
    const out = await ask(n);
    if (out) list.set(out);
  }

  async function fetchMore() {
    const n = list.unkept();
    if (n === 0) return;
    const out = await ask(n);
    if (out) list.replaceUnkept(out);
  }

  function addKept() {
    const kept = list.kept();
    if (kept.length === 0) return;
    // All from one category and the round has no title yet: the category names it (UI-67).
    const cats = new Set(kept.map((c) => categoryOf.get(c.key) ?? ""));
    const only = cats.size === 1 ? [...cats][0] ?? "" : "";
    const n = ctx.add(kept.map((c) => c.question));
    if (n > 0 && only) ctx.nameIfUntitled(only);
    categoryOf.clear();
    list.clear();
    st.note = n === kept.length
      ? `Added ${n} ${n === 1 ? "question" : "questions"} to ${ctx.roundName()}. Each one is a normal question now: open it to edit.`
      : `Added ${n} of ${kept.length}: a round holds at most 30 questions.`;
  }

  /** @param {number} n */
  const clampAmount = (n) => Math.max(1, Math.min(MAX_AMOUNT, ctx.room(), Math.floor(n) || 1));

  /**
   * @param {string} label @param {readonly (readonly [string, string])[]} opts
   * @param {() => string} get @param {(v: string) => void} set
   */
  const seg = (label, opts, get, set) => html`<div class="seg" role="radiogroup" aria-label="${label}">
    ${opts.map(([v, text]) => html`<button type="button" role="radio" aria-checked="${() => (get() === v ? "true" : "false")}" @click="${() => set(v)}">${text}</button>`)}
  </div>`;

  const busyLine = () => (st.wait > 1 ? `Waiting ${st.wait} s: Open Trivia DB takes one request every 5 seconds.` : "Asking Open Trivia DB");

  const panel = html`<section class="card imp" hidden="${() => !st.open}" aria-label="Import from Open Trivia DB">
    <div class="row between"><h2>Import from Open Trivia DB</h2>
      <button type="button" class="btn ghost small" @click="${() => { st.open = false; }}">Close</button></div>
    <p class="muted s">Free questions from <a href="https://opentdb.com" target="_blank" rel="noopener noreferrer">opentdb.com</a>, shared under
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.
      Lock-In credits them for you: a source tag here, a small line under the question on the display, and a line in the phones' credits.
      They lean American and some are about games and anime, so check each one. Questions you edit stay under the same licence.</p>
    <div class="imp-grid">
      <div class="field"><label class="l" for="imp-cat">Category</label>
        <select id="imp-cat" class="input" disabled="${() => st.catsState !== "ready"}" @change="${(/** @type {Event} */ e) => { st.category = val(e); }}">
          <option value="">${() => (st.catsState === "loading" ? "Loading categories…" : st.catsState === "error" ? "Couldn't load categories" : "Any category")}</option>
          ${() => st.cats.map((c) => html`<option value="${String(c.id)}">${shortCategory(c.name)}</option>`.key(c.id))}
        </select>
        <button type="button" class="link s" hidden="${() => st.catsState !== "error"}" @click="${loadCategories}">Try again</button></div>
      <div class="field"><label class="l" for="imp-n">How many</label>
        <div class="unit"><input id="imp-n" class="input short" type="number" min="1" max="${() => String(Math.min(MAX_AMOUNT, ctx.room()))}" step="1" inputmode="numeric"
          value="${() => st.amount}" @input="${(/** @type {Event} */ e) => { const n = Number(val(e)); if (Number.isFinite(n) && n > 0) st.amount = n; }}"><span>${() => `of up to ${Math.min(MAX_AMOUNT, ctx.room())}`}</span></div></div>
      <div class="field"><span class="l">Difficulty</span>${seg("Difficulty", DIFFICULTIES, () => st.difficulty, (v) => { st.difficulty = /** @type {any} */ (v); })}</div>
      <div class="field"><span class="l">Type</span>${seg("Type", TYPES, () => st.type, (v) => { st.type = /** @type {any} */ (v); })}</div>
      <div class="field" hidden="${() => st.type === "boolean"}"><span class="l">Multiple choice questions: teams</span>${seg("Teams answer by", ANSWER_AS, () => st.answerAs, (v) => { st.answerAs = /** @type {any} */ (v); })}
        <p class="muted s">Typing makes it harder; a few questions only work with their options, so check them in the preview.</p></div>
    </div>
    <div class="row">
      <button type="button" class="btn primary" disabled="${() => st.busy || ctx.room() === 0}" @click="${fetchFirst}">Fetch questions</button>
      <span class="muted s busy-line" hidden="${() => !st.busy}">${spinner()}${() => busyLine()}</span>
      <span class="muted s" hidden="${() => ctx.room() > 0}">This round is full (30 questions).</span>
    </div>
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
        <button type="button" class="btn ghost" disabled="${() => st.busy || list.state.items.length === list.state.count}" @click="${fetchMore}">Fetch more to replace the rest</button>
      </div>
    </div>
  </section>`;

  return {
    /** The "Import" button for beside "+ Add question". */
    button: () => html`<button type="button" class="btn ghost" aria-expanded="${() => String(st.open)}" @click="${() => (st.open ? (st.open = false) : open())}">Import from Open Trivia DB</button>`,
    panel: () => panel,
  };
}
