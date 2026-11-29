// @ts-check
// History (S-08): past nights with their final standings, from GET /api/history and
// GET /api/history/:nightId (TECH-SPEC 9.2), and the hall of fame (H-21) from
// GET /api/hall-of-fame. League screens (H-20) are Launch, not here.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { loading } from "../loading.js";
import { ordinal, plural } from "../run/logic.js";

/** @typedef {import("../../../src/shared/protocol").HistoryListItem} HistoryListItem */
/** @typedef {import("../../../src/shared/protocol").HistoryDetail} HistoryDetail */
/** @typedef {import("../../../src/shared/protocol").FameBoard} FameBoard */

const state = reactive({
  loading: true,
  problem: "",
  /** @type {HistoryListItem[]} */ nights: [],
  /** The night whose standings are open, or "". */
  open: "",
  /** nightId -> detail, loading flag or problem. */
  /** @type {Record<string, { loading: boolean, problem: string, detail: HistoryDetail | null }>} */
  details: {},
  /** "nights" | "fame" */
  tab: location.hash === "#fame" ? "fame" : "nights",
  /** @type {FameBoard | null} */ fame: null,
  fameLoading: false,
  fameProblem: "",
});

async function loadFame() {
  state.fameLoading = true;
  state.fameProblem = "";
  try {
    state.fame = await getJson("/api/hall-of-fame");
  } catch (e) {
    state.fameProblem = /** @type {Error} */ (e).message;
  } finally {
    state.fameLoading = false;
  }
}

/** @param {"nights" | "fame"} tab */
function showTab(tab) {
  state.tab = tab;
  history.replaceState(null, "", tab === "fame" ? "#fame" : location.pathname);
  if (tab === "fame") loadFame();
}

/** @param {number} n @param {string} one */
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One ranked list of the hall of fame. @param {string} title @param {() => import("../../../src/shared/protocol").FameRow[]} rows @param {"wins" | "nights"} by */
function fameList(title, rows, by) {
  return html`<section class="card stack">
    <h2>${title}</h2>
    <p class="muted" hidden="${() => rows().length > 0}">${by === "wins" ? "No winners yet." : "No teams yet."}</p>
    <table hidden="${() => rows().length === 0}">
      <thead><tr><th class="pos">#</th><th>Team</th><th class="num">${by === "wins" ? "Wins" : "Nights"}</th><th class="num">${by === "wins" ? "Nights" : "Wins"}</th></tr></thead>
      <tbody>${() => rows().map((r, i) => html`<tr><td class="pos">${String(i + 1)}</td><td><b>${r.name}</b></td>
        <td class="num">${String(by === "wins" ? r.wins : r.nights)}</td><td class="num muted">${String(by === "wins" ? r.nights : r.wins)}</td></tr>`.key(`${r.teamId}:${r.name}:${r.wins}:${r.nights}:${i}`))}</tbody>
    </table>
  </section>`;
}

function fameTab() {
  return html`<div class="stack">
    <p class="muted">Counted by team, from every night that reached Quiz End. A shared first place is a win for each team in it. Rename or merge teams in <a class="link" href="/host/brand#teams">Venue settings, Teams</a>.</p>
    ${() => (state.fameLoading && !state.fame ? loading("Loading the hall of fame") : "")}
    ${() => (state.fameProblem ? html`<p class="form-error">${() => state.fameProblem}</p>` : "")}
    <p class="muted" hidden="${() => !state.fame || state.fame.nights > 0}">No nights have reached Quiz End yet. The hall of fame fills up from the first one.</p>
    <div class="fame-grid" hidden="${() => !state.fame || state.fame.nights === 0}">
      ${fameList("Most wins", () => state.fame?.mostWins ?? [], "wins")}
      ${fameList("Most nights played", () => state.fame?.mostNights ?? [], "nights")}
    </div>
    <section class="card stack" hidden="${() => !state.fame || state.fame.nights === 0}">
      <h2>Recent winners</h2>
      <table><thead><tr><th>Date</th><th>Quiz</th><th>Winner</th></tr></thead>
        <tbody>${() => (state.fame?.recent ?? []).map((n) => html`<tr><td>${dateText(n.date)}</td><td>${n.quizTitle}</td>
          <td><b>${n.winners.join(" and ")}</b>${n.winners.length > 1 ? " (shared)" : ""}</td></tr>`.key(`${n.nightId}:${n.winners.join("|")}`))}</tbody>
      </table>
      <p class="muted s">${() => (state.fame ? `${count(state.fame.nights, "night")} so far.` : "")}</p>
    </section>
  </div>`;
}

/** @param {string} url */
async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
  } catch {
    throw new Error("Lock-In could not be reached. Check the connection and try again.");
  }
  if (res.status === 401) {
    location.href = "/host/login?next=/host/history";
    throw new Error("Signed out.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && body.error && body.error.message) || "That could not be loaded. Try again.");
  return body;
}

async function loadList() {
  state.loading = true;
  state.problem = "";
  try {
    const body = await getJson("/api/history");
    state.nights = (body && Array.isArray(body.nights) ? body.nights : []).slice().sort((/** @type {HistoryListItem} */ a, /** @type {HistoryListItem} */ b) => b.openedAt - a.openedAt);
  } catch (e) {
    state.problem = /** @type {Error} */ (e).message;
  } finally {
    state.loading = false;
  }
}

/** @param {string} id */
async function toggle(id) {
  if (state.open === id) { state.open = ""; return; }
  state.open = id;
  if (state.details[id] && state.details[id].detail) return;
  state.details[id] = { loading: true, problem: "", detail: null };
  try {
    const d = await getJson(`/api/history/${encodeURIComponent(id)}`);
    state.details[id] = { loading: false, problem: "", detail: d };
  } catch (e) {
    state.details[id] = { loading: false, problem: /** @type {Error} */ (e).message, detail: null };
  }
}

/** @param {number | null} t */
function dateText(t) {
  if (t === null || t === undefined) return "";
  return new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** @param {HistoryListItem} n */
function winnersText(n) {
  if (n.endedAt === null) return "Still open";
  if (n.winners.length === 0) return "Ended before a winner";
  return n.winners.join(" and ") + (n.winners.length > 1 ? " (shared)" : "");
}

/** @param {string} id */
function standings(id) {
  return html`<div class="card history-detail">
    ${() => (state.details[id]?.loading ? loading("Loading the standings") : "")}
    ${() => (state.details[id]?.problem ? html`<p class="form-error">${() => state.details[id]?.problem || ""}</p>` : "")}
    ${() => {
      const d = state.details[id]?.detail;
      if (!d) return "";
      if (d.standings.length === 0) return html`<p class="muted">This night ended before Quiz Start, so it has no standings.</p>`;
      return html`<table>
        <thead><tr><th class="pos">#</th><th>Team</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${() => (state.details[id]?.detail?.standings || []).map((r) => html`<tr>
          <td class="pos">${`${ordinal(r.position)}${r.shared ? "=" : ""}`}</td><td><b>${r.name}</b></td>
          <td class="num">${String(r.total)}</td>
          <td class="muted s">${r.decidedBy === "tie_breaker" ? "tie breaker: round wins" : r.decidedBy === "sudden_death" ? "Deadlock" : r.decidedBy === "shared" ? "shared" : ""}</td></tr>`.key(r.teamId))}</tbody>
      </table>`;
    }}
  </div>`;
}

html`<div class="stage wide">
  <div class="row between"><h1>History</h1><button type="button" class="btn ghost" @click="${() => (state.tab === "fame" ? loadFame() : loadList())}">Refresh</button></div>
  <div class="seg history-tabs" role="tablist" aria-label="History">
    <button type="button" role="tab" aria-selected="${() => String(state.tab === "nights")}" @click="${() => showTab("nights")}">Past nights</button>
    <button type="button" role="tab" aria-selected="${() => String(state.tab === "fame")}" @click="${() => showTab("fame")}">Hall of fame</button>
  </div>
  <div hidden="${() => state.tab !== "fame"}">${fameTab()}</div>
  <div class="stack" hidden="${() => state.tab !== "nights"}">
  <p class="muted">Every night is saved when it ends. Open one to see its final standings.</p>
  ${() => (state.loading ? loading("Loading past nights") : "")}
  ${() => (state.problem ? html`<p class="form-error">${() => state.problem}</p>` : "")}
  ${() => (!state.loading && !state.problem && state.nights.length === 0 ? html`<p class="muted">No nights yet. They appear here after the first Quiz End.</p>` : "")}
  ${() => (state.nights.length ? html`<table class="history">
    <thead><tr><th>Date</th><th>Quiz</th><th class="num">Teams</th><th>Winner</th><th class="right"><span class="visually-hidden">Standings</span></th></tr></thead>
    <tbody>${() => state.nights.map((n) => html`<tr class="${() => `history-row${state.open === n.id ? " open" : ""}`}">
        <td>${dateText(n.openedAt)}</td><td><b>${n.quizTitle}</b></td><td class="num">${String(n.teams)}</td><td>${winnersText(n)}</td>
        <td class="right"><button type="button" class="btn ghost small" aria-expanded="${() => (state.open === n.id ? "true" : "false")}"
          @click="${() => toggle(n.id)}">${() => (state.open === n.id ? "Hide standings" : "Standings")}</button></td></tr>`.key(n.id))}</tbody>
  </table>` : "")}
  ${() => (state.open ? [html`<section class="stack"><h2>${() => { const n = state.nights.find((x) => x.id === state.open); return n ? `${n.quizTitle}, ${dateText(n.openedAt)}: ${plural(n.teams, "team")}` : ""; }}</h2>${standings(state.open)}</section>`.key(state.open)] : "")}
  </div>
</div>`(/** @type {HTMLElement} */ (document.getElementById("host-main")));

loadList();
if (state.tab === "fame") loadFame();
