// @ts-check
// Paper teams (H-29): adding one in the lobby (a new team or one that played here before),
// typing in or ticking its answers while marking, and printing answer sheets.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { closeDialog, enabled, getJson, page, send, ui } from "./state.js";
import { dialogFrame, dot, pool } from "./ui.js";

/** @typedef {import("../../../src/shared/protocol").MarkingQuestion} MarkingQuestion */
/** @typedef {import("../../../src/shared/protocol").VenueTeamInfo} VenueTeamInfo */
/** @typedef {import("../../../src/shared/protocol").HistoryDetail} HistoryDetail */
/** @typedef {import("../../../src/shared/formats").AnswerSpec} AnswerSpec */

// ---- Lobby: add a paper team -------------------------------------------------

const add = reactive({
  name: "",
  problem: "",
  /** @type {VenueTeamInfo[]} */ known: [],
});

/** Teams that played here before and could play on paper tonight (for the name suggestions). */
async function loadKnown() {
  try {
    const list = await getJson("/api/teams");
    add.known = (list && list.teams ? list.teams : []).filter((/** @type {VenueTeamInfo} */ t) => !t.retired && !t.tonight && t.nights > 0);
  } catch {
    add.known = [];
  }
}

/** Each time the console comes to the lobby. */
export function paperEnter() {
  add.name = "";
  add.problem = "";
  loadKnown();
}

/** @param {string} s */
const keyOf = (s) => s.trim().toLowerCase();

/** The earlier team the typed name is, if it is exactly one of the suggestions. */
function knownMatch() {
  const k = keyOf(add.name);
  return k ? add.known.find((t) => keyOf(t.name) === k) : undefined;
}

async function addPaper(/** @type {Event} */ e) {
  e.preventDefault();
  const name = add.name.trim();
  if (!name) { add.problem = "Type the team's name."; return; }
  if ([...name].length > 30) { add.problem = "Keep it to 30 characters."; return; }
  const known = knownMatch();
  const res = await send("team.addPaper", known ? { venueTeamId: known.id, name } : { name });
  if (res.ok) {
    add.name = "";
    add.problem = "";
    if (known) add.known = add.known.filter((t) => t.id !== known.id);
  }
}

/** The lobby's "Playing on paper" row: a name box with the teams that played here before. */
export function paperAddForm() {
  return html`<form class="paper-add" @submit="${addPaper}">
    <label class="label-s" for="paper-name">Playing on paper? Add the team here</label>
    <div class="row">
      <input id="paper-name" class="input" maxlength="30" autocomplete="off" spellcheck="false" list="paper-known"
        placeholder="Team name" value="${() => add.name}"
        @input="${(/** @type {Event} */ e) => { add.name = /** @type {HTMLInputElement} */ (e.target).value; add.problem = ""; }}">
      <datalist id="paper-known">${pool(() => add.known, (t) => html`<option value="${() => t()?.name || ""}"></option>`)}</datalist>
      <button type="submit" class="btn" disabled="${() => !enabled("team.addPaper")}">Add paper team</button>
      <button type="button" class="btn ghost" @click="${openSheets}">Print answer sheets</button>
    </div>
    <p class="s muted" hidden="${() => !knownMatch()}">${() => { const k = knownMatch(); return k ? `Played here before: ${k.nights === 1 ? "1 night" : `${k.nights} nights`}${k.wins ? `, ${k.wins === 1 ? "1 win" : `${k.wins} wins`}` : ""}. Their record carries on.` : ""; }}</p>
    <p class="form-error" role="alert" hidden="${() => !add.problem}">${() => add.problem}</p>
    <p class="s muted">Paper teams write their answers on a sheet. You tick or type them in while marking; they score like everyone else.</p>
  </form>`;
}

// ---- Marking: paper teams' answers --------------------------------------------

/** True for questions marked by closeness: the host types the number or date the team wrote. @param {AnswerSpec | undefined} spec */
export function needsValue(spec) {
  return !!spec && (spec.type === "closest" || (spec.type === "datetime" && spec.scoring === "closest"));
}

/** The input for a closest question's value. @param {AnswerSpec | undefined} spec */
function inputType(spec) {
  if (spec && spec.type === "datetime") return spec.precision === "date" ? "date" : spec.precision === "time" ? "time" : "number";
  return "number";
}

/**
 * The AnswerValue for what the host typed, or null when it doesn't fit.
 * @param {AnswerSpec} spec @param {string} raw
 * @returns {import("../../../src/shared/rules-api").AnswerValue | null}
 */
export function paperValue(spec, raw) {
  const v = raw.trim();
  if (!v) return null;
  if (spec.type === "datetime") return { type: "datetime", value: v };
  const n = Number(v);
  return Number.isFinite(n) ? { type: "number", value: n } : null;
}

/** What the host is typing, keyed `${questionId}:${teamId}` (plain: only read on Save). @type {Map<string, string>} */
const drafts = new Map();

/**
 * The paper teams of one question: ✓ / ✕ for each, or a box for what they wrote on a closest question.
 * @param {() => MarkingQuestion | null | undefined} get
 */
export function paperMarks(get) {
  return html`<div class="paper-marks" hidden="${() => !get()?.paper.length}">
    <p class="label">On paper</p>
    <ul class="groups">${pool(() => get()?.paper || [], (p) => paperRow(get, p))}</ul>
  </div>`;
}

/**
 * @param {() => MarkingQuestion | null | undefined} get
 * @param {() => MarkingQuestion["paper"][number] | undefined} p
 */
function paperRow(get, p) {
  const team = () => { const x = p(); return x && page.view ? page.view.teams.find((t) => t.id === x.teamId) : undefined; };
  const key = () => `${get()?.question.id || ""}:${p()?.teamId || ""}`;
  const closest = () => needsValue(get()?.question.answer);
  const mark = (/** @type {"correct" | "wrong"} */ m) => {
    const q = get(); const x = p();
    if (q && x) send("mark.team", { questionId: q.question.id, teamId: x.teamId, mark: m });
  };
  const save = async (/** @type {Event} */ e) => {
    e.preventDefault();
    const q = get(); const x = p();
    if (!q || !x) return;
    const raw = drafts.get(key()) ?? "";
    const value = paperValue(q.question.answer, raw);
    if (raw.trim() && !value) { ui.error = "Type the number they wrote."; return; }
    if ((await send("answer.paper", { questionId: q.question.id, teamId: x.teamId, value })).ok) drafts.delete(key());
  };
  return html`<li class="${() => `group paper ${p()?.mark || ""}`}" hidden="${() => !p()}">
    <div>
      <p class="a"><span class="tname">${dot(() => team()?.colour || 1, () => team()?.name || "")}<b>${() => team()?.name || ""}</b></span></p>
      <p class="who">${() => { const x = p(); return x && x.display ? `Wrote: ${x.display}` : closest() ? "Type in what they wrote" : "Tick what's on their sheet"; }}</p>
    </div>
    <div class="row">
      <span class="pill ok" hidden="${() => p()?.mark !== "correct"}"><i></i>Right</span><span class="pill" hidden="${() => p()?.mark !== "wrong"}">Wrong</span>
      <form class="row paper-value" hidden="${() => !closest()}" @submit="${save}">
        <input class="input" aria-label="${() => `What ${team()?.name || "the team"} wrote`}" type="${() => inputType(get()?.question.answer)}" step="any"
          value="${() => { const v = /** @type {any} */ (p()?.value); return v && "value" in v ? String(v.value) : ""; }}"
          @input="${(/** @type {Event} */ e) => { drafts.set(key(), /** @type {HTMLInputElement} */ (e.target).value); }}">
        <button type="submit" class="btn" disabled="${() => !enabled("answer.paper")}">Save</button>
      </form>
      <button type="button" class="${() => `btn ${p()?.mark === "wrong" ? "ghost" : "ok"}`}" aria-pressed="${() => (p()?.mark === "correct" ? "true" : "false")}"
        disabled="${() => !enabled("mark.team")}" @click="${() => mark("correct")}">✓ Right</button>
      <button type="button" class="${() => `btn ${p()?.mark === "wrong" ? "on-wrong" : "ghost"}`}" aria-pressed="${() => (p()?.mark === "wrong" ? "true" : "false")}"
        disabled="${() => !enabled("mark.team")}" @click="${() => mark("wrong")}">✕ Wrong</button>
    </div>
  </li>`;
}

// ---- Team tools: the joker -------------------------------------------------------

/** The round a paper team's joker can go on now, or null. @param {string} id */
export function paperJokerRound(id) {
  const v = page.view;
  if (!v || !v.night || !v.night.joker) return null;
  const t = v.teams.find((x) => x.id === id);
  if (!t || !t.paper || t.jokerRound !== null || !enabled("team.joker")) return null;
  if (v.phase === "lobby") return 0;
  if (v.phase === "round_intro") return v.night.round ? v.night.round.index : null;
  if (v.phase === "leaderboard" || v.phase === "halftime") return v.night.round && !v.night.round.isLast ? v.night.round.index + 1 : null;
  return null;
}

// ---- Printable answer sheets ----------------------------------------------------

/** @type {{ blank: number, problem: string, busy: boolean }} */
const sheets = reactive({ blank: 2, problem: "", busy: false });

function openSheets() {
  sheets.problem = "";
  ui.dialog = "sheets";
  ui.d = {};
}

function paperNames() {
  return page.view ? page.view.teams.filter((t) => t.paper).map((t) => t.name) : [];
}

export function sheetsDialog() {
  const print = async () => {
    const v = page.view;
    if (!v || !v.night) return;
    sheets.busy = true;
    sheets.problem = "";
    try {
      /** @type {HistoryDetail} */
      const detail = await getJson(`/api/history/${encodeURIComponent(v.night.id)}`);
      const blank = Math.max(0, Math.min(50, Math.floor(Number(sheets.blank) || 0)));
      const names = [...paperNames(), ...Array.from({ length: blank }, () => "")];
      if (names.length === 0) { sheets.problem = "Add a paper team or ask for a blank sheet first."; return; }
      closeDialog();
      printSheets(v.venue.name, v.night.quizTitle, v.night.joker, detail.rounds.filter((r) => r.index >= 0), names);
    } catch (e) {
      sheets.problem = e instanceof Error ? e.message : String(e);
    } finally {
      sheets.busy = false;
    }
  };
  return dialogFrame("Print answer sheets", html`
    <p>${() => { const n = paperNames(); return n.length ? `One sheet for each paper team (${n.join(", ")}), with its name filled in.` : "No paper teams yet, so only blank sheets."; }}</p>
    <label class="label-s" for="sheets-blank">Blank sheets as well</label>
    <input id="sheets-blank" class="input" type="number" min="0" max="50" value="${() => String(sheets.blank)}"
      @input="${(/** @type {Event} */ e) => { sheets.blank = Number(/** @type {HTMLInputElement} */ (e.target).value); }}">
    <p class="muted s">Each sheet lists the rounds with a numbered line per question; the questions stay on the display. It has room for the joker if the quiz has one.</p>
    <p class="form-error" role="alert" hidden="${() => !sheets.problem}">${() => sheets.problem}</p>`,
  html`<button type="button" class="btn ghost" @click="${closeDialog}">Cancel</button>
    <button type="button" class="btn primary" disabled="${() => sheets.busy}" @click="${print}">Print</button>`);
}

/**
 * Builds the sheets in a print-only block (plain DOM, text only) and opens the browser's print dialog.
 * @param {string} venue @param {string} quiz @param {boolean} joker
 * @param {HistoryDetail["rounds"]} rounds @param {string[]} names
 */
export function printSheets(venue, quiz, joker, rounds, names) {
  document.getElementById("print-sheets")?.remove();
  const root = el("div", "print-sheets");
  root.id = "print-sheets";
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  for (const name of names) {
    const sheet = el("section", "sheet");
    const head = el("header", "sheet-head");
    head.append(el("p", "sheet-venue", venue), el("p", "sheet-quiz", `${quiz} · ${date}`));
    const team = el("p", "sheet-team");
    team.append(el("span", "sheet-label", "Team"), el("span", "sheet-name", name));
    sheet.append(head, team);
    if (joker) {
      const j = el("p", "sheet-joker");
      j.append(el("span", "sheet-label", "Joker on round"), el("span", "sheet-box", ""));
      sheet.append(j);
    }
    const body = el("div", "sheet-rounds");
    for (const r of rounds) {
      const block = el("div", "sheet-round");
      block.append(el("h2", "", `Round ${r.index + 1}${r.title ? `: ${r.title}` : ""}`));
      const list = el("ol", "sheet-lines");
      for (const q of r.questions) {
        const li = el("li", "");
        li.append(el("span", "n", String(q.number)), el("span", "line", ""));
        if (q.points > 1) li.append(el("span", "pts", `${q.points} pts`));   // H-28: bonus questions
        list.append(li);
      }
      block.append(list);
      body.append(block);
    }
    const tie = el("div", "sheet-round sheet-tie");
    tie.append(el("h2", "", "Tie breaker (only if the host asks)"));
    const tl = el("ol", "sheet-lines");
    for (let i = 1; i <= 3; i++) { const li = el("li", ""); li.append(el("span", "n", String(i)), el("span", "line", "")); tl.append(li); }
    tie.append(tl);
    body.append(tie);
    sheet.append(body);
    root.append(sheet);
  }
  document.body.append(root);
  document.body.classList.add("printing-sheets");
  const done = () => { document.body.classList.remove("printing-sheets"); root.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
