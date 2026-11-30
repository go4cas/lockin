// @ts-check
// Venue settings, Themes (H-22, Cas 2026-11-29): keep more than one look (say "Regular" and
// "Christmas"), switch between them, and move a theme to another Lock-In as one file.
// Branding edits the theme in use; its saved copy follows every save, so switching never
// loses a change. Anyone with the console login can do all of this (Cas, 2026-11-29).
// API: GET /api/themes, POST /api/themes { label } (copy the theme in use),
// POST /api/theme/name { label } (name the theme in use), PUT /api/themes/:slug/name { label },
// POST /api/themes/:slug/use, DELETE /api/themes/:slug, GET /api/themes/:slug/export,
// GET /api/theme/export, POST /api/themes/import?name=<file name> (the file as the body),
// POST /api/themes/samples { samples: [id] } (add shipped sample themes, Cas 2026-11-30).
import { html, reactive } from "/vendor/arrow/index.mjs";
import { loading, spinner } from "../loading.js";
import { assetUrl } from "./derive.js";
import { mark } from "/static/shared/mark.mjs";

/**
 * @typedef {{ slug: string, label: string, name: string | null, accent: string | null, logo: string | null,
 *   countdown: string | null, picture: boolean, inUse: boolean, problem?: string }} ThemeSummary
 * @typedef {{ inUse: { label: string | null, slug: string | null, isDefault: boolean }, themes: ThemeSummary[] }} ThemeList
 */

const MINT = "#7df0c3";

const st = reactive({
  loading: false,
  loaded: false,
  busy: false,
  problem: "",
  message: "",
  /** @type {ThemeList["inUse"]} */ inUse: { label: null, slug: null, isDefault: true },
  /** @type {ThemeSummary[]} */ themes: [],
  /** What the editor is doing: "" (closed), "name" (the theme in use), "copy", or "rename:<slug>". */
  edit: "",
  text: "",
  /** The sample themes ticked in the "Add sample themes" card, or null while it is closed. @type {string[] | null} */
  samples: null,
});

/**
 * The sample themes the server ships (src/server/branding/samples.ts SAMPLE_THEMES; Cas, 2026-11-30):
 * two made-up pubs to try a venue look with, or to start your own from.
 */
export const SAMPLE_THEMES = [
  { id: "magpie-and-lantern", label: "The Magpie & Lantern", accent: "#e3b563",
    summary: "A traditional old English pub: brass and cream pub sign, a back bar of bottles under lamplight, flip countdown." },
  { id: "glitch-and-tonic", label: "Glitch & Tonic", accent: "#ff4fa0",
    summary: "A modern bar for a younger crowd: hot pink, neon on bare concrete, bar countdown." },
];

/** Set by brand.js: whether Branding has unsaved changes, and what to do after the theme in use changed. */
const hooks = {
  brandingDirty: () => false,
  /** @type {() => void | Promise<void>} */ themeChanged: () => {},
};

/**
 * @param {string} url
 * @param {{ method?: string, body?: unknown, raw?: string }} [o]
 */
async function call(url, o = {}) {
  /** @type {RequestInit} */
  const init = { method: o.method ?? (o.body !== undefined || o.raw !== undefined ? "POST" : "GET"), credentials: "same-origin", headers: { Accept: "application/json" } };
  if (o.body !== undefined) {
    init.headers = { Accept: "application/json", "Content-Type": "application/json" };
    init.body = JSON.stringify(o.body);
  } else if (o.raw !== undefined) {
    init.headers = { Accept: "application/json", "Content-Type": "application/json" };
    init.body = o.raw;
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("Lock-In could not be reached. Check the connection and try again.");
  }
  if (res.status === 401) {
    location.href = "/host/login?next=/host/brand%23themes";
    throw new Error("Signed out.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error && data.error.message) || "That didn't work. Try again.");
  return data;
}

/** @param {any} data */
function apply(data) {
  if (data && data.inUse && Array.isArray(data.themes)) {
    st.inUse = data.inUse;
    st.themes = data.themes;
  }
}

export async function loadThemes() {
  if (st.loading) return;
  st.loading = true;
  st.problem = "";
  try {
    apply(await call("/api/themes"));
    st.loaded = true;
  } catch (e) {
    st.problem = /** @type {Error} */ (e).message;
  } finally {
    st.loading = false;
  }
}

/**
 * Runs one change, then shows `done`.
 * @param {() => Promise<any>} run
 * @param {string} done
 * @param {boolean} touchesInUse true when the theme in use changes, so Branding reloads it
 */
async function change(run, done, touchesInUse) {
  if (st.busy) return;
  st.busy = true;
  st.problem = "";
  st.message = "";
  try {
    const data = await run();
    if (data && data.inUse) apply(data);
    else await loadThemes();
    if (touchesInUse) await hooks.themeChanged();
    st.message = done;
    st.edit = "";
  } catch (e) {
    st.problem = /** @type {Error} */ (e).message;
  } finally {
    st.busy = false;
  }
}

/** @param {string} slug */
const bySlug = (slug) => st.themes.find((t) => t.slug === slug);
const nameOf = (/** @type {string} */ slug) => bySlug(slug)?.label ?? slug;
const path = (/** @type {string} */ slug) => "/api/themes/" + encodeURIComponent(slug);

/** @param {string} edit @param {string} text */
function startEdit(edit, text) {
  st.samples = null;
  st.edit = edit;
  st.text = text;
  st.problem = "";
  st.message = "";
}

function save() {
  const label = st.text.trim();
  if (!label) { st.problem = "Type a name first."; return; }
  if (st.edit === "name") {
    change(() => call("/api/theme/name", { body: { label } }), `The theme in use is now called ${label}.`, true);
  } else if (st.edit === "copy") {
    change(() => call("/api/themes", { body: { label } }), `Saved a copy called ${label}. Press Use on it to switch to it, then change it in Branding.`, false);
  } else if (st.edit.startsWith("rename:")) {
    const slug = st.edit.slice("rename:".length);
    const inUse = bySlug(slug)?.inUse ?? false;
    change(() => call(path(slug) + "/name", { method: "PUT", body: { label } }), `Renamed to ${label}.`, inUse);
  }
}

/** The built-in theme: Lock-In's own look, always listed, never renamed, exported or deleted (Cas, 2026-11-29). */
const DEFAULT_LABEL = "Lock-In default";

/** @param {ThemeSummary | null} t a saved theme, or null for Lock-In's own look */
async function use(t) {
  const label = t ? t.label : DEFAULT_LABEL;
  if (hooks.brandingDirty()) {
    st.problem = "Branding has changes that are not saved yet. Save or cancel them first, then switch.";
    st.message = "";
    return;
  }
  if (!st.inUse.label && !st.inUse.isDefault) {
    startEdit("name", "");
    st.problem = "Give the theme in use a name first, so it is kept when you switch.";
    return;
  }
  const ok = await /** @type {any} */ (window).LockIn.nav.ask({
    title: `Use ${label}?`,
    text: t
      ? "The display, the phones and this console switch to it from the next screen they show. You can switch back at any time."
      : "Lock-In's own look, with no venue name or logo. The display, the phones and this console switch to it from the next screen they show. Your saved themes stay in the list.",
    ok: `Use ${label}`, cancel: "Not now",
  });
  if (!ok) return;
  if (t) change(() => call(path(t.slug) + "/use", { body: {} }), `${label} is the theme in use. Branding now changes ${label}.`, true);
  else change(() => call("/api/theme/default/use", { body: {} }), `${label} is in use. If you change Branding now, name the result here to keep it as a theme.`, true);
}

/** @param {ThemeSummary} t */
async function remove(t) {
  const ok = await /** @type {any} */ (window).LockIn.nav.ask({
    title: `Delete ${t.label}?`,
    text: "The theme is removed from this list. Export it first if you may want it again.",
    ok: "Delete theme", cancel: "Keep it", danger: true,
  });
  if (ok) change(() => call(path(t.slug), { method: "DELETE" }), `Deleted ${t.label}.`, false);
}

/** @param {Event} e */
async function importFile(e) {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) { st.problem = "That theme file is too big. A theme file is at most 12 MB."; st.message = ""; return; }
  const text = await file.text();
  change(async () => {
    await call("/api/themes/import?name=" + encodeURIComponent(file.name), { raw: text });
    return call("/api/themes");
  }, "Added the theme. Press Use on it to switch to it.", false);
}

function openSamples() {
  st.edit = "";
  st.problem = "";
  st.message = "";
  st.samples = SAMPLE_THEMES.filter((x) => !st.themes.some((t) => t.label === x.label)).map((x) => x.id);
}

/** @param {string} id @param {boolean} on */
function pickSample(id, on) {
  const picked = (st.samples ?? []).filter((x) => x !== id);
  st.samples = on ? [...picked, id] : picked;
}

function addSamples() {
  const ids = SAMPLE_THEMES.map((x) => x.id).filter((id) => (st.samples ?? []).includes(id));
  if (ids.length === 0) { st.problem = "Tick at least one sample theme."; return; }
  /** @type {{ added: ThemeSummary[], skipped: string[] }} */
  let res = { added: [], skipped: [] };
  const names = (/** @type {string[]} */ l) => l.length === 1 ? l[0] : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
  change(async () => {
    res = await call("/api/themes/samples", { body: { samples: ids } });
    return call("/api/themes");
  }, "", false).then(() => {
    if (st.problem) return;
    st.samples = null;
    const added = res.added.map((t) => t.label);
    st.message = [
      added.length ? `Added ${names(added)}. Press Use on ${added.length === 1 ? "it" : "one"} to switch to it, then make it your own in Branding.` : "",
      res.skipped.length ? `${names(res.skipped)} ${res.skipped.length === 1 ? "is" : "are"} in your list already, so ${res.skipped.length === 1 ? "it was" : "they were"} left as ${res.skipped.length === 1 ? "it is" : "they are"}.` : "",
    ].filter(Boolean).join(" ");
  });
}

/** The "Add sample themes" card. Always mounted, shown while picking. */
function samplesCard() {
  return html`<section class="card stack theme-samples" hidden="${() => st.samples === null}">
    <h3 class="label">Add sample themes</h3>
    <p class="hint">Two made-up pubs to try Lock-In's look with. They're added to your themes, nothing changes until you press Use, and you can change or delete them like any other theme.</p>
    <div class="sample-picks">
      ${SAMPLE_THEMES.map((x) => html`
        <label class="sample-pick">
          <input type="checkbox" checked="${() => (st.samples ?? []).includes(x.id)}"
            @change="${(/** @type {Event} */ e) => pickSample(x.id, /** @type {HTMLInputElement} */ (e.target).checked)}">
          <span class="theme-thumb" style="${"--thumb: " + x.accent}" aria-hidden="true"></span>
          <span><b>${x.label}</b><span class="hint">${x.summary}</span></span>
        </label>`)}
    </div>
    <div class="row gap">
      <button type="button" class="btn primary" disabled="${() => st.busy}" @click="${addSamples}">${() => (st.busy ? html`${spinner()}Adding` : "Add")}</button>
      <button type="button" class="btn ghost" @click="${() => { st.samples = null; st.problem = ""; }}">Cancel</button>
    </div>
  </section>`;
}

/** A small picture of a theme: its logo on its colour, or the Lock-In mark. @param {ThemeSummary} t */
function thumb(t) {
  return html`<span class="theme-thumb" style="${"--thumb: " + (t.accent || MINT)}" aria-hidden="true">${t.logo
    ? html`<img src="${assetUrl(t.logo)}" alt="">`
    : html`<span class="logo-mark">${mark(html)}</span>`}</span>`;
}

/** @param {ThemeSummary} t */
function details(t) {
  if (t.problem) return t.problem;
  const parts = [t.name || "No venue name", t.picture ? "TV picture" : "Black TV background"];
  return parts.join(" · ");
}

/** @param {ThemeSummary} t */
function row(t) {
  return html`<div class="theme-row">
    ${thumb(t)}
    <div class="theme-name"><b>${t.label}</b>${t.inUse ? html` <span class="pill ok"><i></i>In use</span>` : ""}
      <span class="hint">${details(t)}</span></div>
    <div class="row-actions">
      ${t.inUse || t.problem ? "" : html`<button type="button" class="btn small" disabled="${() => st.busy}" @click="${() => use(t)}">Use</button>`}
      ${t.problem ? "" : html`<button type="button" class="btn ghost small" @click="${() => startEdit("rename:" + t.slug, t.label)}">Rename</button>`}
      ${t.problem ? "" : html`<a class="btn ghost small" href="${path(t.slug) + "/export"}" download>Export</a>`}
      ${t.inUse ? "" : html`<button type="button" class="btn ghost small" disabled="${() => st.busy}" @click="${() => remove(t)}">Delete</button>`}
    </div>
  </div>`.key(`${t.slug}:${t.label}:${t.inUse}:${t.accent}:${t.logo}:${t.name}:${t.picture}:${t.problem ?? ""}`);
}

/** The built-in row, always first. */
function defaultRow() {
  return html`<div class="theme-row">
    <span class="theme-thumb" style="${"--thumb: " + MINT}" aria-hidden="true"><span class="logo-mark">${mark(html)}</span></span>
    <div class="theme-name"><b>${DEFAULT_LABEL}</b> <span class="pill">Built in</span>
      ${() => (st.inUse.isDefault ? html`<span class="pill ok"><i></i>In use</span>` : "")}
      <span class="hint">Lock-In's own look: no venue name or logo. It can't be changed or deleted.</span></div>
    <div class="row-actions">
      <button type="button" class="btn small" hidden="${() => st.inUse.isDefault}" disabled="${() => st.busy}" @click="${() => use(null)}">Use</button>
    </div>
  </div>`;
}

/** The name form. Always mounted, shown while naming, copying or renaming. */
function editor() {
  const title = () => st.edit === "name" ? "Name the theme in use"
    : st.edit === "copy" ? `Save a copy of ${st.inUse.label ?? "the theme in use"}`
      : st.edit.startsWith("rename:") ? `Rename ${nameOf(st.edit.slice("rename:".length))}` : "";
  const hint = () => st.edit === "name" ? "Naming it keeps it in the list below, so you can switch to another theme and come back."
    : st.edit === "copy" ? "The copy starts with everything the theme in use has. Use it, then change it in Branding."
      : "Only the theme's name changes. The venue name is set in Branding.";
  return html`<section class="card stack theme-editor" hidden="${() => !st.edit}">
    <h3 class="label">${title}</h3>
    <label class="l" for="theme-label">Theme name</label>
    <input id="theme-label" class="input" maxlength="40" autocomplete="off" spellcheck="true" placeholder="For example: Christmas" value="${() => st.text}"
      @input="${(/** @type {any} */ e) => { st.text = e.target.value; }}"
      @keydown="${(/** @type {any} */ e) => { if (e.key === "Enter") save(); }}">
    <p class="hint">${hint}</p>
    <div class="row gap">
      <button type="button" class="btn primary" disabled="${() => st.busy}" @click="${save}">${() => (st.busy ? html`${spinner()}Saving` : st.edit === "copy" ? "Save copy" : "Save name")}</button>
      <button type="button" class="btn ghost" @click="${() => { st.edit = ""; st.problem = ""; }}">Cancel</button>
    </div>
  </section>`;
}

/** The theme in use, when it has no name yet (an install from before themes, or Lock-In's own look). */
function unnamed() {
  return html`<section class="card stack" hidden="${() => !st.loaded || st.inUse.label !== null || st.inUse.isDefault}">
    <h3 class="label">Theme in use</h3>
    <p>Your Branding settings. This theme has no name yet.</p>
    <p class="hint">Give it a name to keep it, for example "Regular", before you switch to another theme.</p>
    <div class="row gap">
      <button type="button" class="btn small" @click="${() => startEdit("name", "")}">Name this theme</button>
      <a class="btn ghost small" href="/api/theme/export" download>Export</a>
    </div>
  </section>`;
}

/**
 * @param {{ brandingDirty: () => boolean, themeChanged: () => void | Promise<void> }} o
 */
export function themesTab(o) {
  hooks.brandingDirty = o.brandingDirty;
  hooks.themeChanged = o.themeChanged;
  return html`<div class="stack themes-tab">
    <p class="hint tab-intro">Keep more than one look, like a Christmas one, and switch between them. Branding changes the theme in use. Export a theme to keep it safe or to use it on another Lock-In.</p>
    <div class="error-box" role="alert" hidden="${() => !st.problem}">${() => st.problem}</div>
    <div class="ok-box" role="status" hidden="${() => !st.message}">${() => st.message}</div>
    <div hidden="${() => !(st.loading && !st.loaded)}">${loading("Loading the themes")}</div>
    ${unnamed()}
    ${editor()}
    ${samplesCard()}
    <section class="card stack" hidden="${() => !st.loaded}">
      <div class="row between wrap">
        <h3 class="label">Themes</h3>
        <div class="row gap">
          <button type="button" class="btn ghost small" hidden="${() => !st.inUse.label}" @click="${() => startEdit("copy", "")}">Save a copy</button>
          <button type="button" class="btn ghost small" @click="${openSamples}">Add sample themes</button>
          <label class="btn ghost small file-btn">${() => (st.busy ? html`${spinner()}Working` : "Import a theme")}
            <input type="file" accept=".json,application/json" @change="${importFile}">
          </label>
        </div>
      </div>
      <div class="theme-list">${defaultRow()}${() => st.themes.map(row)}</div>
      <p class="muted" hidden="${() => st.themes.length > 0}">No saved themes yet. Name the theme in use to start, import one, or add the sample themes.</p>
      <p class="hint">An export is one file with the theme and its pictures. It holds no password, quizzes, teams or other settings.</p>
    </section>
  </div>`;
}
