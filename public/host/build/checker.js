// @ts-check
// Bouncer (H-33): "Check questions" in a round or in Sudden death (Cas, 2026-11-30). The host
// ticks the questions to check (all, by default) and presses Check. Findings come back most
// important first: wrong answer (with a source), could be read two ways (with extra accepted
// answers), out of date, spelling and clarity, theme. Each has Apply (when Bouncer has a fix)
// or Dismiss, and Remove question (UI-87) for one that is better gone. Nothing changes until the host taps Apply, and Apply refuses when the question
// was edited since the check.
//
// Arrow 1.0.6 (pitfalls in docs/NOTES.md): rows hold plain values and their keys carry a
// generation, so a changed list always gets fresh rows; ticks live outside the reactive state.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { spinner } from "../loading.js";
import { ApiError } from "./api.js";
import { aiHelp, loadAiHelp, runJob } from "./ai-help.js";
import { answerLine } from "./review-list.js";

/** @typedef {import("../../../src/shared/formats").DraftQuestion} Question */
/** @typedef {import("../../../src/shared/ai-api").BouncerFinding} Finding */
/** @typedef {import("../../../src/shared/ai-api").BouncerResult} BouncerResult */

/** @type {Record<string, { label: string, pill: string }>} */
export const KINDS = {
  wrong_answer: { label: "Wrong answer", pill: "bad" },
  ambiguous: { label: "Could be read two ways", pill: "warn" },
  out_of_date: { label: "Out of date", pill: "warn" },
  spelling: { label: "Spelling and clarity", pill: "" },
  theme: { label: "Doesn't fit the round", pill: "" },
};

/**
 * Each list's panel as plain data, by round id (or "sd"): the editor is rebuilt whenever the
 * host opens a question (for example from a finding), and the findings must still be there on
 * the way back.
 * @typedef {{ open: boolean, note: string, error: string, picked: string[] | null, findings: Finding[],
 *   stale: Map<string, string>, snaps: Map<string, { text: string, answer: string }>, running: Promise<unknown> | null }} CheckMemory
 */
/** @type {Map<string, CheckMemory>} */
const memories = new Map();

/** @param {string} s @param {number} n */
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * What Apply would do, in one line.
 * @param {Finding} f
 */
export function fixLine(f) {
  const x = f.fix;
  if (!x) return "";
  if (x.type === "text") return `Change the question to: “${x.text}”`;
  if (x.type === "accept") return `Also accept: ${x.add.join(", ")}`;
  return `Change the ${answerLine(/** @type {Question} */ ({ id: "", text: "", answer: x.answer })).replace(/^Answer: /, "answer to: ")}`;
}

/**
 * Applies a finding's fix to its question, unless the part it changes was edited since the
 * check. Returns "" when applied, else why not.
 * @param {Question} q @param {Finding} f @param {{ text: string, answer: string }} snap the question at the check
 */
export function applyFix(q, f, snap) {
  const x = f.fix;
  if (!x) return "There's nothing to apply.";
  if (x.type === "text") {
    if (q.text !== snap.text) return "This question was edited since the check, so the fix wasn't applied. Check it again.";
    q.text = x.text;
    return "";
  }
  if (x.type === "accept") {
    const a = /** @type {any} */ (q.answer);
    if (a.type !== "text") return "This question no longer has a typed answer. Check it again.";
    const have = /** @type {string[]} */ (a.accepted).filter((s) => s.trim() !== "");
    const keys = new Set(have.map((s) => s.trim().toLowerCase()));
    for (const s of x.add) if (!keys.has(s.trim().toLowerCase()) && have.length < 50) { have.push(s); keys.add(s.trim().toLowerCase()); }
    a.accepted = have.length > 0 ? have : [""];
    return "";
  }
  if (JSON.stringify(q.answer) !== snap.answer) return "This question's answer was edited since the check, so the fix wasn't applied. Check it again.";
  q.answer = /** @type {any} */ (structuredClone(x.answer));
  return "";
}

/**
 * `key`: the round's id, or "sd"; `questions`: the list being checked (a round's, or Sudden death's), live; `find`: a question
 * and its number by id, or null once deleted; `open`: shows a question in the editor; `remove`:
 * deletes a question after the host confirms, true when it went.
 * @param {{ key: string, questions: () => Question[], roundTitle: () => string, quizTitle: () => string,
 *   find: (id: string) => { q: Question, n: number } | null, open: (id: string) => void,
 *   remove: (id: string) => Promise<boolean> }} ctx
 */
export function checkPanel(ctx) {
  /** @type {CheckMemory} */
  const mem = memories.get(ctx.key) ?? { open: false, note: "", error: "", picked: null, findings: [], stale: new Map(), snaps: new Map(), running: null };
  memories.set(ctx.key, mem);
  const st = reactive({
    open: mem.open,
    busy: mem.running !== null,
    secs: 0,
    error: mem.error,
    note: mem.note,
    /** bumps when the pick list is rebuilt */
    pickGen: 0,
    picked: 0,
    /** questions in the pick list */
    total: 0,
    /** bumps when the findings change */
    gen: 0,
    shown: mem.findings.length,
  });
  /** ids of ticked questions */
  const picked = new Set();
  const stale = mem.stale;
  const snaps = mem.snaps;
  /** @type {Question[]} the questions in the pick list */
  let rows = [];
  const remember = () => Object.assign(mem, { open: st.open, note: st.note, error: st.error, picked: [...picked] });

  const checkable = () => ctx.questions().filter((q) => q.text.trim() !== "");

  /** Fills the pick list: the questions ticked last time, or all of them. @param {string[] | null} ids */
  function fillPicks(ids) {
    rows = checkable();
    picked.clear();
    for (const q of rows) if (!ids || ids.includes(q.id)) picked.add(q.id);
    st.picked = picked.size;
    st.total = rows.length;
    st.pickGen++;
  }

  function open() {
    st.open = true;
    st.note = "";
    void loadAiHelp();
    fillPicks(null);
    remember();
  }

  function showFindings() {
    st.shown = mem.findings.length;
    st.gen++;
  }

  async function check() {
    const qs = checkable().filter((q) => picked.has(q.id));
    if (qs.length === 0) return;
    remember();
    const p = checkOnce(qs);
    mem.running = p;
    try { await p; } finally { if (mem.running === p) mem.running = null; remember(); }
  }

  /** @param {Question[]} qs */
  async function checkOnce(qs) {
    st.busy = true;
    st.error = "";
    st.note = "";
    st.secs = 0;
    try {
      /** @type {BouncerResult} */
      const res = await runJob("/api/ai/bouncer", {
        quizTitle: ctx.quizTitle(), roundTitle: ctx.roundTitle(), questions: JSON.parse(JSON.stringify(qs)),
      }, (s) => { st.secs = s; });
      snaps.clear();
      for (const q of qs) snaps.set(q.id, { text: q.text, answer: JSON.stringify(q.answer) });
      mem.findings = res.findings;
      stale.clear();
      st.note = res.findings.length === 0
        ? `Bouncer checked ${res.checked} ${res.checked === 1 ? "question" : "questions"} and found nothing to fix.`
        : `Bouncer checked ${res.checked} ${res.checked === 1 ? "question" : "questions"}: ${res.findings.length} ${res.findings.length === 1 ? "thing" : "things"} to look at, most important first.`;
      showFindings();
    } catch (e) {
      st.error = e instanceof ApiError || e instanceof Error ? e.message : String(e);
    } finally {
      st.busy = false;
    }
  }

  /** @param {Finding} f */
  function apply(f) {
    const at = ctx.find(f.questionId);
    const snap = snaps.get(f.questionId);
    if (!at || !snap) { stale.set(f.id, "This question is gone."); showFindings(); return; }
    const why = applyFix(at.q, f, snap);
    if (why) { stale.set(f.id, why); showFindings(); return; }
    // The change is now the question as checked, for any other finding on the same part.
    if (f.fix?.type === "text") snap.text = at.q.text;
    mem.findings = mem.findings.filter((x) => x.id !== f.id);
    st.note = `Applied to question ${at.n}.`;
    showFindings();
    remember();
  }

  /** Removes the finding's question from the quiz, and every finding about it. @param {Finding} f */
  async function remove(f) {
    const at = ctx.find(f.questionId);
    if (!at) { stale.set(f.id, "This question is gone."); showFindings(); return; }
    const n = at.n;
    if (!(await ctx.remove(f.questionId))) return;
    mem.findings = mem.findings.filter((x) => x.questionId !== f.questionId);
    snaps.delete(f.questionId);
    fillPicks([...picked]);   // the pick list loses it too, and renumbers
    st.note = `Removed question ${n}.`;
    showFindings();
    remember();
  }

  /** @param {Finding} f */
  function dismiss(f) {
    mem.findings = mem.findings.filter((x) => x.id !== f.id);
    showFindings();
    remember();
  }

  /** @param {Question} q @param {number} gen */
  const pickRow = (q, gen) => {
    const at = ctx.find(q.id);
    return html`<li class="rv-row"><label class="rv-pick">
      <input type="checkbox" checked="${picked.has(q.id)}" @change="${(/** @type {Event} */ e) => {
        if (/** @type {HTMLInputElement} */ (e.target).checked) picked.add(q.id); else picked.delete(q.id);
        st.picked = picked.size;
        mem.picked = [...picked];
      }}">
      <span class="rv-n">${String(at ? at.n : "")}</span><span class="rv-q">${short(q.text, 140)}</span></label></li>`.key(`${gen}:${q.id}`);
  };

  /** @param {Finding} f @param {number} gen */
  const findingRow = (f, gen) => {
    const at = ctx.find(f.questionId);
    const k = KINDS[f.kind] ?? { label: f.kind, pill: "" };
    const why = stale.get(f.id) ?? "";
    return html`<li class="bc-row">
      <div class="row bc-head"><span class="${`pill ${k.pill}`}"><i></i>${k.label}</span>
        <a href="#" @click="${(/** @type {Event} */ e) => { e.preventDefault(); ctx.open(f.questionId); }}">${at ? `Question ${at.n}` : "A deleted question"}</a></div>
      <p class="bc-q muted s">${at ? short(at.q.text, 160) : ""}</p>
      <p class="bc-msg">${f.message}</p>
      <p class="s bc-src" hidden="${!f.source}"><a href="${f.source ? f.source.url : "#"}" target="_blank" rel="noopener noreferrer">${f.source ? `Source: ${f.source.title}` : ""}</a></p>
      <p class="s bc-fix" hidden="${!f.fix}">${fixLine(f)}</p>
      <p class="form-error s" role="alert" hidden="${why === ""}">${why}</p>
      <div class="row">
        <button type="button" class="btn primary small" hidden="${!f.fix || why !== ""}" @click="${() => apply(f)}">Apply</button>
        <button type="button" class="btn ghost small" @click="${() => dismiss(f)}">Dismiss</button>
        <button type="button" class="btn danger small bc-remove" hidden="${!at}" @click="${() => remove(f)}">Remove question</button>
      </div>
    </li>`.key(`${gen}:${f.id}`);
  };

  const busyLine = () => `Bouncer is checking${st.secs > 0 ? ` (${st.secs} s)` : ""}. With web searches this can take a minute or two.`;

  const panel = html`<section class="card imp bc" hidden="${() => !st.open}" aria-label="Check questions with Bouncer">
    <div class="row between"><h2>Check questions</h2>
      <button type="button" class="btn ghost small" @click="${() => { st.open = false; remember(); }}">Close</button></div>
    <p class="muted s">Bouncer looks for wrong answers, answers that could be read two ways, things out of date, spelling, and questions that don't fit the round.
      It searches the web to check facts. Nothing changes until you tap Apply. AI can be wrong too, so check its sources.</p>
    <div class="row between"><p class="s"><b>${() => String(st.picked)}</b>${() => ` of ${st.total} ticked`}</p>
      <div class="row"><button type="button" class="btn ghost small" @click="${() => { for (const q of rows) picked.add(q.id); st.picked = picked.size; st.pickGen++; }}">Tick all</button>
        <button type="button" class="btn ghost small" @click="${() => { picked.clear(); st.picked = 0; st.pickGen++; }}">Untick all</button></div></div>
    <ol class="rv-list bc-pick" aria-label="Questions to check">${() => { const g = st.pickGen; return rows.map((q) => pickRow(q, g)); }}</ol>
    <p class="muted s" hidden="${() => st.total > 0}">Write some questions first: there's nothing to check yet.</p>
    <div class="row">
      <button type="button" class="btn primary" disabled="${() => st.busy || st.picked === 0 || !aiHelp.bouncer.ok}" @click="${check}">${() => `Check ${st.picked === 1 ? "1 question" : `${st.picked} questions`}`}</button>
      <span class="muted s busy-line" hidden="${() => !st.busy}">${spinner()}${() => busyLine()}</span>
    </div>
    <p class="muted s" hidden="${() => aiHelp.bouncer.ok}">${() => aiHelp.bouncer.why}</p>
    <p class="form-error" role="alert" hidden="${() => !st.error}">${() => st.error}</p>
    <p class="muted s imp-note" role="status" hidden="${() => !st.note}">${() => st.note}</p>
    <ol class="bc-list" aria-label="What Bouncer found" hidden="${() => st.shown === 0}">${() => { const g = st.gen; return mem.findings.map((f) => findingRow(f, g)); }}</ol>
  </section>`;

  // Back from a question: the same picks, findings and a check still running.
  if (mem.open) fillPicks(mem.picked);
  if (mem.running) mem.running.finally(() => { st.busy = false; st.note = mem.note; st.error = mem.error; showFindings(); });

  return {
    /** The "Check questions" button for the round's button row. */
    button: () => html`<button type="button" class="btn ghost" aria-expanded="${() => String(st.open)}" disabled="${() => !aiHelp.bouncer.ok && !st.open}"
      @click="${() => { if (st.open) { st.open = false; remember(); } else open(); }}">Check questions</button>`,
    panel: () => panel,
  };
}
