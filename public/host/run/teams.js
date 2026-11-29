// @ts-check
// Team tools (H-06): the lobby table, the side list during the night, and the rename,
// move-to-a-new-phone and remove dialogs.
import { html } from "/vendor/arrow/index.mjs";
import { spinner } from "../loading.js";
import { closeDialog, enabled, openDialog, page, send, ui } from "./state.js";
import { dialogFrame, dot, phonePill, pool } from "./ui.js";
import { paperAddForm, paperJokerRound } from "./paper.js";

/** @typedef {import("../../../src/shared/protocol").HostTeam} HostTeam */

/** @param {string} id */
export function teamById(id) {
  const v = page.view;
  return v ? v.teams.find((t) => t.id === id) : undefined;
}

/** @param {string} id */
function teamName(id) {
  const t = teamById(id);
  return t ? t.name : (ui.d.name || "This team");
}

/**
 * The ⋯ button and its small menu for one team.
 * @param {() => string} id
 */
export function teamMenuButton(id) {
  return html`<button type="button" class="btn ghost more" aria-label="${() => `Team tools for ${teamName(id())}`}" data-team-menu="${id}"
    @click="${() => { const x = id(); if (x) openDialog("team", { id: x, name: teamName(x) }); }}">⋯</button>`;
}

/** @returns {HostTeam[]} */
const allTeams = () => (page.view ? page.view.teams : []);

/** @returns {HostTeam[]} H-37: teams waiting for the host to let them in. */
const waitingTeams = () => (page.view && page.view.waiting ? page.view.waiting : []);
const approvalOn = () => !!(page.view && page.view.joinApproval);

/**
 * H-37: teams that joined while the venue asks the host first. Let in or turn away, one by one.
 * Shown while the setting is on, or while a team still waits after it was turned off.
 */
export function waitingCard() {
  return html`<section class="${() => `card waiting-card${waitingTeams().length ? " has-waiting" : ""}`}" aria-live="polite" hidden="${() => !approvalOn() && waitingTeams().length === 0}">
    <div class="row between"><h3 class="label">${() => `Waiting to join (${waitingTeams().length})`}</h3>
      <a class="link s" href="/host/brand#teams">${() => (approvalOn() ? "You let each new team in" : "Letting teams in is off")}</a></div>
    <p class="muted empty" hidden="${() => waitingTeams().length > 0}">No one waiting. A new team's phone waits here until you let it in. Paper teams come straight in.</p>
    <table class="team-table" hidden="${() => waitingTeams().length === 0}">
      <thead><tr><th>Team</th><th>Phone</th><th class="right"><span class="visually-hidden">Let in or turn away</span></th></tr></thead>
      <tbody>${pool(waitingTeams, waitingRow)}</tbody>
    </table>
    <p class="muted s" hidden="${() => waitingTeams().length === 0}">Teams still waiting when you start the quiz are turned away.</p>
  </section>`;
}

/** @param {() => HostTeam | undefined} team */
function waitingRow(team) {
  const id = () => team()?.id || "";
  return html`<tr class="${() => (team() && !team()?.connected ? "offline" : "")}" hidden="${() => !team()}">
    <td><span class="tname">${dot(() => team()?.colour || 1, () => team()?.name || "")}<b>${() => team()?.name || ""}</b></span>
      <div class="s muted team-hint" hidden="${() => !team()?.regular}">${() => regularText(team())}</div>
      <div class="s muted team-hint" hidden="${() => !team()?.likely}">${() => likelyText(team())}</div></td>
    <td>${phonePill(team)}</td>
    <td class="right"><span class="row end">
      <button type="button" class="btn ghost small" aria-label="${() => `Turn ${team()?.name || "this team"} away`}" disabled="${() => !enabled("team.decline")}"
        @click="${() => send("team.decline", { teamId: id() })}">Turn away</button>
      <button type="button" class="btn primary small" aria-label="${() => `Let ${team()?.name || "this team"} in`}" disabled="${() => !enabled("team.accept")}"
        @click="${() => send("team.accept", { teamId: id() })}">Let in</button>
    </span></td>
  </tr>`;
}

/** The lobby's team table: name, colour, phone status and tools. */
export function lobbyTeams() {
  return html`<section class="card teams-card">
    <div class="row between"><h3 class="label">${() => `Teams (${page.view ? page.view.teams.length : 0})`}</h3>
      <span class="muted s">Rename, move to a new phone or remove from the ⋯ menu</span></div>
    <p class="muted empty" hidden="${() => !(page.view && page.view.teams.length === 0)}">No teams yet. They join by scanning the QR code or typing the room code, or you add teams playing on paper below.</p>
    <table class="team-table">
      <thead><tr><th>Team</th><th>Phone</th><th class="right"><span class="visually-hidden">Tools</span></th></tr></thead>
      <tbody>${pool(allTeams, teamRow)}</tbody>
    </table>
    ${paperAddForm()}
  </section>`;
}

/** S-23: "Back again: 12 nights, 4 wins". @param {HostTeam | undefined} t */
function regularText(t) {
  const r = t && t.regular;
  if (!r) return "";
  const nights = r.nights === 1 ? "1 night" : `${r.nights} nights`;
  return `Back again: ${nights}${r.wins ? `, ${r.wins === 1 ? "1 win" : `${r.wins} wins`}` : ""}`;
}

/** S-23: a new name that an earlier team played under. @param {HostTeam | undefined} t */
function likelyText(t) {
  const l = t && t.likely;
  if (!l) return "";
  const last = l.lastPlayedAt ? `, last on ${new Date(l.lastPlayedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "";
  return `Same team as ${l.name}? Played ${l.nights === 1 ? "1 night" : `${l.nights} nights`}${last}.`;
}

/** S-23: the host confirms a likely returning team, so its record carries on. @param {HostTeam | undefined} t */
function linkTeam(t) {
  if (t && t.likely) send("team.link", { teamId: t.id, venueTeamId: t.likely.venueTeamId });
}

/** @param {() => HostTeam | undefined} team */
function teamRow(team) {
  return html`<tr class="${() => (team() && !team()?.paper && !team()?.connected ? "offline" : "")}" hidden="${() => !team()}">
    <td><span class="tname">${dot(() => team()?.colour || 1, () => team()?.name || "")}<b>${() => team()?.name || ""}</b></span>
      <div class="s muted team-hint" hidden="${() => !team()?.regular}">${() => regularText(team())}</div>
      <div class="s team-hint likely" hidden="${() => !team()?.likely}">
        <span>${() => likelyText(team())}</span>
        <button type="button" class="btn ghost small" disabled="${() => !enabled("team.link")}" @click="${() => linkTeam(team())}">Same team</button>
      </div></td>
    <td>${phonePill(team)}</td>
    <td class="right">${teamMenuButton(() => team()?.id || "")}</td>
  </tr>`;
}

/**
 * One team in a side or dialog list.
 * @param {() => HostTeam | undefined} t
 * @param {() => boolean} [showAnswered]
 */
function teamItem(t, showAnswered) {
  return html`<li class="${() => `tm${t()?.connected === false && !t()?.paper ? " offline" : ""}`}" hidden="${() => !t()}">
      ${dot(() => t()?.colour || 1, () => t()?.name || "")}<span class="n">${() => t()?.name || ""}</span>
      <span class="pill joker" title="Joker on this round" hidden="${() => !(showAnswered && t()?.jokerThisRound)}">Joker</span>
      <span hidden="${() => !!(showAnswered && showAnswered())}">${phonePill(t)}</span>
      <span hidden="${() => !(showAnswered && showAnswered())}">${phonePill(t, true)}</span>
      ${teamMenuButton(() => t()?.id || "")}
    </li>`;
}

/**
 * The side list of teams: answered / not yet while a question is open, offline always.
 * @param {() => boolean} showAnswered
 */
export function sideTeams(showAnswered) {
  return html`<div class="sec side-teams">
    <div class="row between"><h3 class="label">Teams</h3>
      <button type="button" class="link" @click="${() => openDialog("teams")}">Manage</button></div>
    <ul class="tm-list">${pool(allTeams, (t) => teamItem(t, showAnswered))}</ul>
  </div>`;
}

/** Offline teams count for the top bar. */
export function offlineCount() {
  return page.view ? page.view.teams.filter((t) => !t.connected && !t.paper).length : 0;
}

// ---- Dialogs ---------------------------------------------------------------

/** The tools for one team. */
export function teamDialog() {
  const id = () => /** @type {string} */ (ui.d.id || "");
  return dialogFrame("Team tools", html`
    <p class="team-head">${dot(() => teamById(id())?.colour || 1, () => teamName(id()))}<b>${() => teamName(id())}</b> ${phonePill(() => teamById(id()))}</p>
    <p class="muted s" hidden="${() => !teamById(id())?.paper}">This team plays on paper. Tick or type in their answers while marking.</p>
    <p class="muted s" hidden="${() => !(teamById(id()) && !teamById(id())?.paper && !teamById(id())?.connected)}">Their phone is offline. If it died, move the team to a new phone: they keep their name, answers and score.</p>
    <div class="stack">
      <button type="button" class="btn" disabled="${() => !enabled("team.rename")}" @click="${() => openDialog("rename", { id: id(), name: teamName(id()), text: teamName(id()) })}">Rename</button>
      <button type="button" class="btn" hidden="${() => !!teamById(id())?.paper}" disabled="${() => !enabled("team.moveCode")}" @click="${() => moveTeam(id())}">Move to a new phone</button>
      <button type="button" class="btn" hidden="${() => paperJokerRound(id()) === null}"
        @click="${() => { const r = paperJokerRound(id()); if (r !== null) send("team.joker", { teamId: id(), round: r }); }}">${() => `Play their joker on round ${(paperJokerRound(id()) ?? 0) + 1}`}</button>
      <p class="muted s" hidden="${() => !(teamById(id())?.paper && teamById(id())?.jokerRound !== null && teamById(id())?.jokerRound !== undefined)}">${() => `Joker played on round ${(teamById(id())?.jokerRound ?? 0) + 1}.`}</p>
      <button type="button" class="btn danger" hidden="${() => page.view?.phase !== "lobby"}" disabled="${() => !enabled("team.remove")}" @click="${() => openDialog("remove", { id: id(), name: teamName(id()) })}">Remove team</button>
      <p class="muted s" hidden="${() => page.view?.phase === "lobby"}">Teams can only be removed before the quiz starts.</p>
      <button type="button" class="btn" hidden="${() => !(page.view && page.view.standings && enabled("mark.team"))}" @click="${() => openDialog("dispute", { teamId: id(), name: teamName(id()) })}">Change a mark</button>
    </div>`);
}

/** Every team, for the night menu. */
export function teamsDialog() {
  return dialogFrame("Teams", html`<ul class="tm-list">${pool(allTeams, (t) => teamItem(t))}</ul>`);
}

export function renameDialog() {
  const save = async (/** @type {Event} */ e) => {
    e.preventDefault();
    const name = String(ui.d.text || "").trim();
    if (!name) { ui.d.problem = "Type a name."; return; }
    if (name.length > 30) { ui.d.problem = "Keep it to 30 characters."; return; }
    if ((await send("team.rename", { teamId: ui.d.id, name })).ok) closeDialog();
  };
  return dialogFrame(() => `Rename ${ui.d.name || ""}`, html`<form class="stack" @submit="${save}">
      <label class="l" for="rename-input">New name</label>
      <input id="rename-input" class="input" maxlength="30" autocomplete="off" spellcheck="false" value="${() => ui.d.text || ""}"
        @input="${(/** @type {Event} */ e) => { ui.d.text = /** @type {HTMLInputElement} */ (e.target).value; ui.d.problem = ""; }}">
      <p class="form-error">${() => ui.d.problem || ""}</p>
      <p class="muted s">The new name shows on the display and on the team's phone straight away.</p>
      <div class="dialog-actions"><button type="button" class="btn ghost" @click="${closeDialog}">Cancel</button>
        <button type="submit" class="btn primary" disabled="${() => !enabled("team.rename")}">Save name</button></div>
    </form>`);
}

export function removeDialog() {
  return dialogFrame(() => `Remove ${ui.d.name || ""}?`, html`<p>The team disappears from the lobby and their phone goes back to the join page. They can join again with a new name before the quiz starts.</p>`,
    html`<button type="button" class="btn ghost" @click="${closeDialog}">Keep the team</button>
      <button type="button" class="btn danger-fill" disabled="${() => !enabled("team.remove")}"
        @click="${async () => { await send("team.remove", { teamId: ui.d.id }); closeDialog(); }}">Remove the team</button>`);
}

/** @param {string} id */
async function moveTeam(id) {
  const name = teamName(id);
  openDialog("move", { id, name, code: "", url: "", loading: true });
  const res = await send("team.moveCode", { teamId: id });
  if (ui.dialog !== "move" || ui.d.id !== id) return;
  if (!res.ok || !res.result) { closeDialog(); if (res.ok) ui.error = "No move code came back. Try again."; return; }
  ui.d.code = res.result.code;
  ui.d.url = res.result.url;
  ui.d.loading = false;
}

export function moveDialog() {
  return dialogFrame(() => `Move ${ui.d.name || ""} to a new phone`, html`
    <p class="muted busy-line" hidden="${() => !ui.d.loading}">${spinner()}Making a move code</p>
    <div class="move" hidden="${() => !!ui.d.loading}">
          <img class="qr" alt="${() => `QR code for ${ui.d.url}`}" src="${() => (ui.d.code ? `/qr/move/${encodeURIComponent(ui.d.code)}.svg` : "")}" width="180" height="180">
          <div>
            <p>On the new phone, scan the QR code or open:</p>
            <p class="big-url">${() => ui.d.url || ""}</p>
            <p>Move code <b class="code">${() => ui.d.code || ""}</b></p>
            <p class="muted s">The code works once, for 10 minutes. The team keeps its name, answers and score, and the old phone is signed out.</p>
          </div>
        </div>`,
    html`<button type="button" class="btn primary" @click="${closeDialog}">Done</button>`);
}
