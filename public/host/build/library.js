// @ts-check
// Quiz library (H-01): list, create, open, duplicate, rename and delete quizzes.
import { html, nextTick, reactive } from "/vendor/arrow/index.mjs";
import { loading } from "../loading.js";
import { ApiError, DEMO_QUIZZES, addDemoQuizzes, createQuiz, deleteQuiz, duplicateQuiz, getQuiz, groupProblems, lastRunLabel, listQuizzes, localDate, plannedLabel, readinessLabel, saveQuiz, whenEdited, whenGroup } from "./api.js";

/** @typedef {import("./api.js").QuizSummary} QuizSummary */

/**
 * The open dialog, if any: what it does, the quiz it acts on and its text field.
 * `picked` is the demo quizzes ticked in the "demos" dialog.
 * @typedef {{ kind: "new" | "rename" | "duplicate" | "delete" | "demos", quiz: QuizSummary | null, title: string, busy: boolean, error: string, picked: string[] }} Dialog
 */

/** @param {HTMLElement} root */
export function mountLibrary(root) {
  const page = reactive({
    quizzes: /** @type {QuizSummary[] | null} */ (null),
    error: "",
    /** id of the row whose ⋯ menu is open */
    menu: /** @type {string | null} */ (null),
  });
  // Local UI state, apart from the server's list (TECH-SPEC 3.4).
  const ui = reactive({
    dialog: /** @type {Dialog | null} */ (null),
    /** search text and the ready filter (UI-34) */
    search: "",
    /** @type {"all" | "ready" | "work"} */ filter: "all",
    /** planned date: Upcoming (today or later) or Past (gone, or run without a date) */
    /** @type {"any" | "upcoming" | "past"} */ when: "any",
    /** today's local date, read once per load so the groups don't shift while the page is open */
    today: localDate(),
  });

  /** Lower case without accents, so "quizerables" finds "Les Quizérables". @param {string} t */
  const fold = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  /** Whether a quiz passes the search and the filter. @param {QuizSummary} q */
  const shown = (q) => (ui.filter === "all" || (ui.filter === "ready") === q.ready)
    && (ui.when === "any" || whenGroup(q, ui.today) === ui.when)
    && (ui.search.trim() === "" || fold(q.title).includes(fold(ui.search.trim())));
  const shownCount = () => (page.quizzes || []).filter(shown).length;
  /** @param {"all" | "ready" | "work"} f */
  const countOf = (f) => (page.quizzes || []).filter((q) => f === "all" || (f === "ready") === q.ready).length;
  /** @param {"any" | "upcoming" | "past"} w */
  const countWhen = (w) => (page.quizzes || []).filter((q) => w === "any" || whenGroup(q, ui.today) === w).length;

  /**
   * The rows in the order the When filter wants: Upcoming soonest first, Past most recent first
   * (planned date, else last run), otherwise the server's order (newest edit first).
   * @param {QuizSummary[]} list
   */
  const ordered = (list) => {
    if (ui.when === "any") return list;
    const at = (/** @type {QuizSummary} */ q) => q.date ?? (q.lastRun !== null ? localDate(new Date(q.lastRun)) : "");
    const dir = ui.when === "upcoming" ? 1 : -1;
    return [...list].sort((a, b) => (at(a) < at(b) ? -dir : at(a) > at(b) ? dir : 0));
  };

  async function load() {
    try {
      const list = await listQuizzes();
      // A fresh table, so no row's chunk is reused for another quiz (see builder.js select()).
      page.quizzes = null;
      await nextTick();
      ui.today = localDate();
      page.quizzes = list;
      page.error = "";
    } catch (e) {
      page.error = e instanceof Error ? e.message : String(e);
    }
  }

  /** @param {Dialog["kind"]} kind @param {QuizSummary | null} quiz */
  function openDialog(kind, quiz) {
    page.menu = null;
    const title = kind === "rename" && quiz ? quiz.title : kind === "duplicate" && quiz ? `${quiz.title.slice(0, 73)} (copy)` : "";
    ui.dialog = { kind, quiz, title, busy: false, error: "", picked: DEMO_QUIZZES.map((x) => x.id) };
    requestAnimationFrame(() => {
      const d = /** @type {HTMLDialogElement | null} */ (root.querySelector("dialog"));
      if (d && !d.open) d.showModal();
      const input = /** @type {HTMLInputElement | null} */ (root.querySelector("dialog input:not([type=checkbox])"));
      if (input) { input.focus(); input.select(); }
    });
  }

  function closeDialog() {
    const d = /** @type {HTMLDialogElement | null} */ (root.querySelector("dialog"));
    if (d && d.open) d.close();
    ui.dialog = null;
  }

  /** @param {Event} e */
  async function submitDialog(e) {
    e.preventDefault();
    const d = ui.dialog;
    if (!d || d.busy) return;
    const title = d.title.trim();
    if (d.kind !== "delete" && d.kind !== "demos" && title === "") { d.error = "Give the quiz a title."; return; }
    if (d.kind === "demos" && d.picked.length === 0) { d.error = "Tick at least one demo quiz."; return; }
    d.busy = true;
    d.error = "";
    try {
      if (d.kind === "new") {
        const quiz = await createQuiz(title);
        location.href = `/host/build?quiz=${encodeURIComponent(quiz.id)}`;
        return;
      }
      if (d.kind === "demos") {
        await addDemoQuizzes(DEMO_QUIZZES.map((x) => x.id).filter((id) => d.picked.includes(id)));
        closeDialog();
        await load();
        return;
      }
      const q = /** @type {QuizSummary} */ (d.quiz);
      if (d.kind === "duplicate") await duplicateQuiz(q.id, title);
      if (d.kind === "delete") await deleteQuiz(q.id);
      if (d.kind === "rename") {
        const { quiz } = await getQuiz(q.id);
        quiz.title = title;
        await saveQuiz(quiz, quiz.updatedAt);
      }
      closeDialog();
      await load();
    } catch (err) {
      d.busy = false;
      d.error = err instanceof ApiError || err instanceof Error ? err.message : String(err);
    }
  }

  /** @param {QuizSummary} q */
  const roundsLabel = (q) => {
    if (q.rounds === 0) return "No rounds";
    // The question count follows in the row, so an uneven quiz names only its rounds here (UI-73).
    return q.questions % q.rounds === 0 ? `${q.rounds} × ${q.questions / q.rounds}` : `${q.rounds} ${q.rounds === 1 ? "round" : "rounds"}`;
  };

  /** The Date and Last run columns in one line, for narrow screens. @param {QuizSummary} q */
  const runText = (q) => {
    if (q.inUse) return "Running now";
    if (q.lastRun === null) return "Never run";
    const when = lastRunLabel(q.lastRun);
    return `Last run ${when === "Today" || when === "Yesterday" ? when.toLowerCase() : when}`;
  };

  /** UI-72: the quiz tonight's night is running, if any (one night at a time). */
  const runningQuiz = () => (page.quizzes || []).find((x) => x.inUse) || null;

  /**
   * @param {QuizSummary} q
   * @param {QuizSummary | null} live the quiz a night is running now, if any
   */
  const openCell = (q, live) => (q.inUse
    ? html`<a class="go" href="/host/run">Go to tonight's night →</a>`
    : live
      ? html`<span class="go off" title="${`Only one night runs at a time. End or close “${live.title}” first.`}">Open night</span>`
      : html`<a class="go" href="${`/host/run?quiz=${encodeURIComponent(q.id)}`}">Open night →</a>`);

  /**
   * @param {QuizSummary} q
   * @param {QuizSummary | null} live
   */
  const row = (q, live) => html`
    <tr class="${q.ready ? "ready" : "not-ready"}" hidden="${() => !shown(q)}">
      <td class="lib-title">
        <span class="${q.ready ? "sdot ok" : "sdot warn"}" aria-hidden="true"></span>
        <span class="lib-name"><a href="${`/host/build?quiz=${encodeURIComponent(q.id)}`}">${q.title}</a>
          <span class="lib-meta">${roundsLabel(q)} · ${q.questions} ${q.questions === 1 ? "question" : "questions"}</span>
          <span class="lib-meta lib-small">${q.date ? `${plannedLabel(q.date)} · ` : ""}${runText(q)}</span></span>
      </td>
      <td class="lib-date">${q.date
        ? html`<span class="${q.date < ui.today ? "lib-when past" : "lib-when"}">${plannedLabel(q.date)}</span>`
        : html`<span class="lib-when none">No date</span>`}</td>
      <td class="lib-last">${q.inUse ? html`<span class="pill active"><i></i>Running now</span>`
        : q.lastRun !== null ? html`<span>${lastRunLabel(q.lastRun)}${q.runs > 1 ? html` <span class="lib-runs">· ${String(q.runs)} nights</span>` : ""}</span>`
        : html`<span class="lib-when none">Never</span>`}</td>
      <td class="lib-edited">${whenEdited(q.updatedAt)}</td>
      <td class="lib-status">${q.ready || q.inUse
        ? openCell(q, live)
        : html`<details class="problems">
            <summary>${readinessLabel(q.ready, q.problems)} ▾</summary>
            <div class="menu popover" role="dialog" aria-label="What needs fixing">
              <p class="pop-title">What needs fixing</p>
              <ul>${groupProblems(q.problems).slice(0, 8).map((p) => html`<li>${p.message}</li>`)}</ul>
              ${groupProblems(q.problems).length > 8 ? html`<p class="muted s">And ${groupProblems(q.problems).length - 8} more. Open the quiz to see them all.</p>` : ""}
              <a class="go" href="${`/host/build?quiz=${encodeURIComponent(q.id)}`}">Open the quiz to fix them →</a>
            </div>
          </details>`}</td>
      <td class="lib-actions">
        <a class="btn small" href="${`/host/build?quiz=${encodeURIComponent(q.id)}`}">Edit</a>
        <span class="menu-wrap">
          <button type="button" class="btn more" aria-haspopup="menu" aria-label="${`More for ${q.title}`}"
            aria-expanded="${() => (page.menu === q.id ? "true" : "false")}"
            @click="${() => { page.menu = page.menu === q.id ? null : q.id; }}">⋯</button>
          <span class="menu" role="menu" hidden="${() => page.menu !== q.id}">
            <button type="button" role="menuitem" @click="${() => openDialog("duplicate", q)}">Duplicate</button>
            <button type="button" role="menuitem" @click="${() => openDialog("rename", q)}">Rename</button>
            <hr>
            <button type="button" role="menuitem" class="danger-text" @click="${() => openDialog("delete", q)}">Delete…</button>
          </span>
        </span>
      </td>
    </tr>`.key(`${q.id}@${q.updatedAt}@${live ? live.id : ""}`);

  /** The demo quizzes to tick (Cas, 2026-11-30). @param {string} id @param {boolean} on */
  const pickDemo = (id, on) => {
    const d = ui.dialog;
    if (!d) return;
    d.picked = on ? [...d.picked.filter((x) => x !== id), id] : d.picked.filter((x) => x !== id);
  };
  const demoChoices = () => html`
    <p>Sample quizzes to try Lock-In with. Each one is added to your quizzes as a normal quiz, so you can play it, change it or delete it.</p>
    <div class="demo-picks">
      ${DEMO_QUIZZES.map((x) => html`
        <label class="demo-pick">
          <input type="checkbox" checked="${() => !!(ui.dialog && ui.dialog.picked.includes(x.id))}"
            @change="${(/** @type {Event} */ e) => pickDemo(x.id, /** @type {HTMLInputElement} */ (e.target).checked)}">
          <span><b>${x.title}</b><span class="muted s">${x.summary}</span></span>
        </label>`)}
    </div>
    <p class="muted s">Adding one again makes another copy. Prizes come from Venue settings, Default prizes.</p>`;

  const dialogBody = () => {
    const d = ui.dialog;
    if (!d) return "";
    const heading = { new: "New quiz", rename: "Rename quiz", duplicate: "Duplicate quiz", delete: "Delete this quiz?", demos: "Add demo quizzes" }[d.kind];
    const action = { new: "Create", rename: "Rename", duplicate: "Duplicate", delete: "Delete", demos: "Add" }[d.kind];
    return html`
      <form method="dialog" @submit="${submitDialog}">
        <h2>${heading}</h2>
        ${d.kind === "demos" ? demoChoices()
          : d.kind === "delete"
          ? html`<p>“${d.quiz ? d.quiz.title : ""}” moves to the data folder's trash (<code>quizzes/.trash/</code>), so whoever runs the server can still get it back.</p>`
          : html`<label class="l" for="dlg-title">Title</label>
              <input id="dlg-title" class="input" maxlength="80" spellcheck="true" autocomplete="off"
                value="${() => (ui.dialog ? ui.dialog.title : "")}"
                @input="${(/** @type {Event} */ e) => { if (ui.dialog) ui.dialog.title = /** @type {HTMLInputElement} */ (e.target).value; }}">
              ${d.kind === "new" ? html`<p class="muted s">It starts with the rounds, questions and settings in Venue settings, Quiz defaults. You can change them in the quiz.</p>` : ""}`}
        <p class="form-error" role="alert" hidden="${() => !(ui.dialog && ui.dialog.error)}">${() => (ui.dialog ? ui.dialog.error : "")}</p>
        <div class="row end">
          <button type="button" class="btn ghost" @click="${closeDialog}">Cancel</button>
          <button type="submit" class="${d.kind === "delete" ? "btn danger" : "btn primary"}" disabled="${() => !!(ui.dialog && ui.dialog.busy)}">${action}</button>
        </div>
      </form>`;
  };

  html`
    <div class="lib-head">
      <h1>Quizzes <span class="count-dim">${() => (page.quizzes ? String(page.quizzes.length) : "")}</span></h1>
      <div class="row">
        <button type="button" class="btn ghost" @click="${() => openDialog("demos", null)}">Add demo quizzes</button>
        <button type="button" class="btn primary" @click="${() => openDialog("new", null)}">New quiz</button>
      </div>
    </div>
    <p class="form-error" role="alert" hidden="${() => !page.error}">${() => page.error}</p>
    ${() => (page.quizzes === null ? loading("Loading quizzes")
      : page.quizzes.length === 0 ? html`<div class="empty"><p>No quizzes yet.</p><p class="muted">Make one with “New quiz”, try Lock-In with “Add demo quizzes”, or copy a quiz folder into the data folder's <code>quizzes/</code> folder.</p></div>`
      // UI-82: one root element. A branch that starts with its own reactive slot (the banner) left
      // its old copy behind when Arrow swapped it after a duplicate or delete, so the list showed twice.
      : html`<div class="lib-body">${() => { const live = runningQuiz(); return live
          ? html`<div class="banner running-night" role="status"><span><span class="pill active"><i></i>Running now</span> <b>${live.title}</b>. Only one night runs at a time, so the other quizzes can open a night once it ends.</span>
              <a class="go" href="/host/run">Go to tonight's night →</a></div>`
          : ""; }}
        <div class="lib-tools">
          <input id="lib-search" class="input" type="search" placeholder="Search by title" aria-label="Search quizzes by title" autocomplete="off" spellcheck="false"
            value="${() => ui.search}" @input="${(/** @type {Event} */ e) => { ui.search = /** @type {HTMLInputElement} */ (e.target).value; }}">
          <div class="lib-filters">
            <div class="seg" role="radiogroup" aria-label="Date">
              ${/** @type {["any" | "upcoming" | "past", string][]} */ ([["any", "Any date"], ["upcoming", "Upcoming"], ["past", "Past"]]).map(([w, label]) => html`
                <button type="button" role="radio" aria-checked="${() => String(ui.when === w)}" @click="${() => { ui.when = w; }}">${label} <span class="seg-n">${() => String(countWhen(w))}</span></button>`)}
            </div>
            <div class="seg" role="radiogroup" aria-label="Show">
              ${/** @type {["all" | "ready" | "work", string][]} */ ([["all", "All"], ["ready", "Ready"], ["work", "Needs work"]]).map(([f, label]) => html`
                <button type="button" role="radio" aria-checked="${() => String(ui.filter === f)}" @click="${() => { ui.filter = f; }}">${label} <span class="seg-n">${() => String(countOf(f))}</span></button>`)}
            </div>
          </div>
        </div>
        <table class="lib">
          <thead><tr><th>Quiz</th><th class="lib-date">Date</th><th class="lib-last">Last run</th><th class="lib-edited">Edited</th><th>Status</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>${() => { const live = runningQuiz(); return ordered(page.quizzes || []).map((q) => row(q, live)); }}</tbody>
        </table>
        <p class="muted lib-none" hidden="${() => shownCount() > 0}">No quizzes match.
          <button type="button" class="link" @click="${() => { ui.search = ""; ui.filter = "all"; ui.when = "any"; }}">Show all</button></p></div>`)}
    <p class="muted s">A quiz that is not ready can't open a night. Duplicate, rename and delete are under ⋯. Delete asks first.</p>
    <dialog class="dlg" @close="${() => { ui.dialog = null; }}">${() => dialogBody()}</dialog>
  `(root);

  document.addEventListener("click", (e) => {
    if (page.menu && !(e.target instanceof Element && e.target.closest(".menu-wrap"))) page.menu = null;
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") page.menu = null; });
  load();
}
