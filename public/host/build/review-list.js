// @ts-check
// A review list of candidate questions (Cas, 2026-11-30): the quiz master ticks the ones to
// keep, asks for more to replace the rest, then adds the kept ones to the round. Open Trivia
// DB import and Brewmaster (the AI question writer) both use it, so it knows nothing about
// where the candidates came from. A candidate may carry a check (Brewmaster's: Bouncer's ✓ or
// ⚠ and the reason).
//
// Arrow 1.0.6 (pitfalls in docs/NOTES.md): rows hold plain values only, and a row's key
// carries a generation, so a changed list always gets fresh rows. Which rows are ticked is
// kept outside the reactive state, so ticking one never redraws the list.
import { html, reactive } from "/vendor/arrow/index.mjs";

/** @typedef {import("../../../src/shared/formats").DraftQuestion} DraftQuestion */
/** @typedef {import("../../../src/shared/ai-api").BrewCheck} Check */
/** @typedef {{ key: string, question: DraftQuestion, meta: string, check?: Check }} Candidate */

/** @type {Record<string, string>} */
const CHECK_MARK = { ok: "✓ Checked by Bouncer", warn: "⚠", unchecked: "" };

/** "B. Paris" style letter for option i. @param {number} i */
const letter = (i) => String.fromCharCode(65 + i);

/**
 * The answer as one line for the preview.
 * @param {DraftQuestion} q
 */
export function answerLine(q) {
  const a = /** @type {any} */ (q.answer);
  switch (a.type) {
    case "text": return `Answer: ${a.accepted[0] ?? ""}`;
    case "choice": return a.correct >= 0 ? `Answer: ${letter(a.correct)}. ${a.options[a.correct] ?? ""}` : "No answer picked";
    case "number": case "closest": return `Answer: ${a.value ?? ""}`;
    case "datetime": return `Answer: ${a.value}`;
    default: return "";
  }
}

/**
 * What a list holds, as plain data: pass the same object to a new list (after the round's
 * editor was rebuilt) and it shows the same candidates with the same ticks.
 * @typedef {{ items: Candidate[], kept: Set<string> }} ReviewMemory
 */

/** @returns {ReviewMemory} */
export const reviewMemory = () => ({ items: [], kept: new Set() });

/**
 * Brewed questions that start ticked (UI-86, Cas 2026-12-07): the ones Bouncer passed (✓).
 * A ⚠ or "Not checked" one starts unticked, so it is never added by mistake.
 * @param {Candidate} c
 */
export const passedCheck = (c) => !!c.check && c.check.state === "ok";

/**
 * Makes a review list. `view()` is its template; mount it once and keep it mounted.
 * @param {{ label: string, memory?: ReviewMemory }} opts label for screen readers, e.g. "Questions from Open Trivia DB"
 */
export function createReviewList(opts) {
  const mem = opts.memory ?? reviewMemory();
  const state = reactive({
    items: /** @type {Candidate[]} */ (mem.items),
    gen: 0,
    /** how many are ticked; kept in step with `kept` */
    count: mem.items.filter((c) => mem.kept.has(c.key)).length,
  });
  /** @type {Set<string>} keys of ticked candidates */
  const kept = mem.kept;

  const current = () => /** @type {Candidate[]} */ (state.items);
  const sync = () => { state.count = current().filter((c) => kept.has(c.key)).length; };

  /** @param {Candidate[]} items */
  function show(items) {
    mem.items = items;
    state.items = items;
    state.gen++;
    sync();
  }

  /** @param {Candidate} c @param {number} i @param {number} gen */
  const row = (c, i, gen) => {
    const q = c.question;
    const a = /** @type {any} */ (q.answer);
    const opts = a.type === "choice" ? /** @type {string[]} */ (a.options) : [];
    return html`<li class="rv-row">
      <label class="rv-pick">
        <input type="checkbox" checked="${kept.has(c.key)}" @change="${(/** @type {Event} */ e) => {
          if (/** @type {HTMLInputElement} */ (e.target).checked) kept.add(c.key); else kept.delete(c.key);
          sync();
        }}">
        <span class="rv-n">${String(i + 1)}</span>
        <span class="rv-q">${q.text}</span>
      </label>
      <div class="rv-detail">
        <ol class="rv-opts" hidden="${opts.length === 0}">${opts.map((o, k) => html`<li class="${k === a.correct ? "rv-right" : ""}"><b>${letter(k)}</b> ${o}</li>`)}</ol>
        <p class="rv-a">${answerLine(q)}</p>
        <p class="rv-meta">${c.meta}</p>
        <p class="${`rv-check ${c.check ? c.check.state : ""}`}" hidden="${!c.check}">${c.check ? [CHECK_MARK[c.check.state], c.check.message].filter(Boolean).join(" ") : ""}
          <a href="${c.check && c.check.source ? c.check.source.url : "#"}" target="_blank" rel="noopener noreferrer" hidden="${!(c.check && c.check.source)}">${c.check && c.check.source ? `Source: ${c.check.source.title}` : ""}</a></p>
      </div>
    </li>`.key(`${gen}:${c.key}`);
  };

  return {
    state,
    /**
     * Shows a new set of candidates. Only those `tick` picks start ticked (by default none).
     * @param {Candidate[]} items @param {(c: Candidate) => boolean} [tick]
     */
    set(items, tick) {
      kept.clear();
      if (tick) for (const c of items) if (tick(c)) kept.add(c.key);
      show(items);
    },
    /** Shows the memory again (another list with the same memory changed it). */
    reload() { show(mem.items); },
    /** Empties the list. */
    clear() { kept.clear(); show([]); },
    /** The ticked candidates, in list order. */
    kept: () => current().filter((c) => kept.has(c.key)),
    /** How many are not ticked. */
    unkept: () => current().filter((c) => !kept.has(c.key)).length,
    /**
     * Swaps the unticked candidates for new ones, in their places; ticked ones stay.
     * Leftover unticked places with no new candidate go. New ones that `tick` picks start ticked.
     * @param {Candidate[]} fresh @param {(c: Candidate) => boolean} [tick]
     */
    replaceUnkept(fresh, tick) {
      if (tick) for (const c of fresh) if (tick(c)) kept.add(c.key);
      const queue = fresh.slice();
      /** @type {Candidate[]} */
      const out = [];
      for (const c of current()) {
        if (kept.has(c.key)) out.push(c);
        else { const n = queue.shift(); if (n) out.push(n); }
      }
      show(out.concat(queue));
    },
    /** Ticks or unticks every candidate. @param {boolean} on */
    tickAll(on) {
      kept.clear();
      if (on) for (const c of current()) kept.add(c.key);
      show(current().slice());
    },
    view: () => html`<ol class="rv-list" aria-label="${opts.label}">${() => { const g = state.gen; return current().map((c, i) => row(c, i, g)); }}</ol>`,
  };
}
