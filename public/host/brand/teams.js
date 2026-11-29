// @ts-check
// Venue settings, Teams (S-23): every team that has played here, across nights. The host can
// rename a team, merge a duplicate (a typo one week) into the right team, and retire a team that
// no longer plays, so phones stop offering it and the lobby stops matching it. Wins and nights
// count nights that reached Quiz End, by team, so a rename keeps the record (H-21).
// API: GET /api/teams, POST /api/teams/:id { name } | { retired }, POST /api/teams/merge { from, into }.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { loading, spinner } from "../loading.js";

/** @typedef {import("../../../src/shared/protocol").VenueTeamInfo} VenueTeamInfo */

const st = reactive({
  loading: false,
  loaded: false,
  problem: "",
  busy: false,
  message: "",
  /** @type {VenueTeamInfo[]} */ teams: [],
  /** "active" | "retired" */ show: "active",
  search: "",
  /** The team being changed, or "". */ edit: "",
  /** "rename" | "merge" */ mode: "rename",
  text: "",
  into: "",
});

/** @param {string} url @param {object} [body] */
async function call(url, body) {
  let res;
  try {
    res = await fetch(url, body
      ? { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) }
      : { credentials: "same-origin", headers: { Accept: "application/json" } });
  } catch {
    throw new Error("Lock-In could not be reached. Check the connection and try again.");
  }
  if (res.status === 401) {
    location.href = "/host/login?next=/host/brand%23teams";
    throw new Error("Signed out.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error && data.error.message) || "That didn't work. Try again.");
  return data;
}

export async function loadTeams() {
  if (st.loading) return;
  st.loading = true;
  st.problem = "";
  try {
    const data = await call("/api/teams");
    st.teams = Array.isArray(data && data.teams) ? data.teams : [];
    st.loaded = true;
  } catch (e) {
    st.problem = /** @type {Error} */ (e).message;
  } finally {
    st.loading = false;
  }
}

/** @param {string} url @param {object} body @param {string} done */
async function change(url, body, done) {
  if (st.busy) return;
  st.busy = true;
  st.problem = "";
  st.message = "";
  try {
    const data = await call(url, body);
    st.teams = Array.isArray(data && data.teams) ? data.teams : st.teams;
    st.message = done;
    st.edit = "";
  } catch (e) {
    st.problem = /** @type {Error} */ (e).message;
  } finally {
    st.busy = false;
  }
}

/** @param {string} id */
const byId = (id) => st.teams.find((t) => t.id === id);

/** @param {number | null} t */
function dateText(t) {
  return t === null || t === undefined ? "Not yet" : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

const shown = () => {
  const q = st.search.trim().toLowerCase();
  return st.teams.filter((t) => (st.show === "retired") === t.retired && (!q || t.name.toLowerCase().includes(q)));
};

/** @param {string} id @param {"rename" | "merge"} mode */
function startEdit(id, mode) {
  const t = byId(id);
  if (!t) return;
  st.edit = id;
  st.mode = mode;
  st.text = t.name;
  st.into = "";
  st.message = "";
  st.problem = "";
}

function save() {
  const t = byId(st.edit);
  if (!t) return;
  if (st.mode === "rename") {
    const name = st.text.trim();
    if (!name) { st.problem = "Type a name first."; return; }
    change(`/api/teams/${encodeURIComponent(t.id)}`, { name }, `Renamed to ${name}. Its wins and nights stay with it.`);
  } else {
    const into = byId(st.into);
    if (!into) { st.problem = "Pick the team to merge into."; return; }
    change("/api/teams/merge", { from: t.id, into: into.id }, `${t.name} is now part of ${into.name}. Both teams' nights and phones count as ${into.name}.`);
  }
}

/** @param {VenueTeamInfo} t */
function retire(t) {
  change(`/api/teams/${encodeURIComponent(t.id)}`, { retired: !t.retired },
    t.retired ? `${t.name} is back on the list.` : `${t.name} is retired. Its record stays in the hall of fame.`);
}

/** @param {VenueTeamInfo} t */
function row(t) {
  return html`<tr>
    <td><b>${t.name}</b>${t.tonight ? html` <span class="pill ok"><i></i>Playing tonight</span>` : ""}</td>
    <td class="num">${String(t.nights)}</td><td class="num">${String(t.wins)}</td><td>${dateText(t.lastPlayedAt)}</td>
    <td class="right row-actions">
      <button type="button" class="btn ghost small" @click="${() => startEdit(t.id, "rename")}">Rename</button>
      <button type="button" class="btn ghost small" disabled="${t.tonight}" title="${t.tonight ? "Merge after tonight's night closes" : ""}" @click="${() => startEdit(t.id, "merge")}">Merge</button>
      <button type="button" class="btn ghost small" disabled="${() => st.busy}" @click="${() => retire(t)}">${t.retired ? "Bring back" : "Retire"}</button>
    </td></tr>`.key(`${t.id}:${t.name}:${t.nights}:${t.wins}:${t.retired}:${t.tonight}`);
}

/** The rename or merge form for the team being changed. Always mounted, shown when editing. */
function editor() {
  const t = () => byId(st.edit);
  return html`<section class="card stack team-editor" hidden="${() => !t()}">
    <h3 class="label">${() => (st.mode === "rename" ? `Rename ${t()?.name ?? ""}` : `Merge ${t()?.name ?? ""} into another team`)}</h3>
    <div hidden="${() => st.mode !== "rename"}">
      <label class="l" for="vt-name">New name</label>
      <input id="vt-name" class="input" maxlength="30" autocomplete="off" spellcheck="false" value="${() => st.text}"
        @input="${(/** @type {any} */ e) => { st.text = e.target.value; }}"
        @keydown="${(/** @type {any} */ e) => { if (e.key === "Enter") save(); }}">
      <p class="hint">The team plays under this name next time. Past nights in History keep the name it played under.</p>
    </div>
    <div hidden="${() => st.mode !== "merge"}">
      <label class="l" for="vt-into">Merge into</label>
      <select id="vt-into" class="input" @change="${(/** @type {any} */ e) => { st.into = e.target.value; }}">
        <option value="">Pick the right team</option>
        ${() => st.teams.filter((x) => x.id !== st.edit && !x.tonight).map((x) => html`<option value="${x.id}" selected="${() => st.into === x.id}">${x.name} (${x.nights === 1 ? "1 night" : `${x.nights} nights`})</option>`.key(x.id))}
      </select>
      <p class="hint">For a duplicate, like a typo one week. Its nights and wins move to the team you pick, and its phone joins as that team from now on. This can't be undone.</p>
    </div>
    <div class="row gap">
      <button type="button" class="btn primary" disabled="${() => st.busy}" @click="${save}">${() => (st.busy ? "Saving…" : st.mode === "rename" ? "Save name" : "Merge teams")}</button>
      <button type="button" class="btn ghost" @click="${() => { st.edit = ""; st.problem = ""; }}">Cancel</button>
    </div>
  </section>`;
}

export function teamsTab() {
  return html`<div class="stack">
    <p class="hint tab-intro">Every team that has played here. A team's phone remembers it, so next week it joins as the same team. Wins and nights count nights that reached Quiz End.</p>
    <div class="row between wrap">
      <div class="seg small" role="tablist" aria-label="Which teams">
        <button type="button" role="tab" aria-selected="${() => String(st.show === "active")}" @click="${() => { st.show = "active"; }}">Playing</button>
        <button type="button" role="tab" aria-selected="${() => String(st.show === "retired")}" @click="${() => { st.show = "retired"; }}">Retired</button>
      </div>
      <input class="input search" type="search" placeholder="Find a team" aria-label="Find a team" value="${() => st.search}" @input="${(/** @type {any} */ e) => { st.search = e.target.value; }}">
    </div>
    <div class="error-box" role="alert" hidden="${() => !st.problem}">${() => st.problem}</div>
    <p class="hint" role="status" hidden="${() => !st.message}">${() => st.message}</p>
    <div hidden="${() => !(st.loading && !st.loaded)}">${loading("Loading the teams")}</div>
    <p class="hint busy-line" hidden="${() => !(st.loading && st.loaded)}">${spinner()}Refreshing</p>
    ${editor()}
    <p class="muted" hidden="${() => !st.loaded || shown().length > 0}">${() => (st.show === "retired" ? "No retired teams." : st.search ? "No team by that name." : "No teams yet. Teams appear here once they join a night.")}</p>
    <table class="history teams-list" hidden="${() => shown().length === 0}">
      <thead><tr><th>Team</th><th class="num">Nights</th><th class="num">Wins</th><th>Last played</th><th class="right"><span class="visually-hidden">Change</span></th></tr></thead>
      <tbody>${() => shown().map(row)}</tbody>
    </table>
  </div>`;
}
