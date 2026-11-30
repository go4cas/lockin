// @ts-check
// Venue settings, AI help (docs/NOTES.md "AI features: agreed plan", Cas 2026-11-30). One main
// switch and one per feature, all off by default; a monthly limit (default $5) with the running
// total; the status of the key, and a Test button. The switches and the limit are venue
// settings (saved with the tab's Save, like every other tab); the status comes from the server.
// API: GET /api/ai, POST /api/ai/test.
import { html, reactive } from "/vendor/arrow/index.mjs";
import { spinner } from "../loading.js";

/** @typedef {"brewmaster" | "bouncer" | "ref" | "regular"} AiFeature */

/**
 * The features, by their role names (Cas 2026-11-30). `built` turns true as each feature's
 * thread lands; until then the switch can be set but nothing uses it.
 * @type {{ id: AiFeature, name: string, where: string, what: string, sends: string, built: boolean }[]}
 */
export const AI_FEATURES = [
  { id: "brewmaster", name: "Brewmaster", where: "Quiz builder", built: true,
    what: "Writes questions for a round. You pick how many, the type and how hard, then keep the ones you like. Bouncer checks them first, as part of the brew (even with Bouncer's own switch off).",
    sends: "the quiz and round titles and the round's questions, so they aren't repeated" },
  { id: "bouncer", name: "Bouncer", where: "Quiz builder", built: true,
    what: "Checks questions before the night: wrong answers, answers that could be read two ways, things out of date, spelling. It searches the web to check facts.",
    sends: "the questions and answers you check" },
  { id: "ref", name: "The Ref", where: "Run night, marking", built: true,
    what: "While you mark, points out typed answers that are likely right (\"misspelling of Kennedy\"). You still decide every mark.",
    sends: "the question, its accepted answers and the typed answers that need a look (not team names)" },
  { id: "regular", name: "The Regular", where: "Display, leaderboard", built: true,
    what: "Writes about half of the leaderboard lines on the display. The rest are Lock-In's own lines, which are also used whenever an AI line is late or doesn't pass Lock-In's checks. You can switch it off for one night in Run night's Night menu.",
    sends: "team names and scores" },
];

/** Rough prices, from Anthropic's list prices (November 2026). Lock-In's own estimates. */
const EXAMPLES = [
  ["Brewmaster", "writing a round of 10 questions, checked by Bouncer", "about $0.20"],
  ["Bouncer", "checking a round of 10 questions, with web searches", "about $0.15"],
  ["The Ref", "marking help for a whole night", "about 1 cent"],
  ["The Regular", "leaderboard lines for a whole night", "under 1 cent"],
];

const MODEL_NAMES = /** @type {Record<string, string>} */ ({
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-opus-5-5": "Claude Opus 5.5",
});
/** @param {string} id */
const modelName = (id) => MODEL_NAMES[id] ?? id;

const USE_NAMES = /** @type {Record<string, string>} */ ({ brewmaster: "Brewmaster", bouncer: "Bouncer", ref: "The Ref", regular: "The Regular", test: "Key tests" });

/** @type {Record<string, { pill: string, label: string }>} */
const STATES = {
  on: { pill: "ok", label: "On" },
  off: { pill: "", label: "Off" },
  no_key: { pill: "warn", label: "No key" },
  over_cap: { pill: "warn", label: "Monthly limit reached" },
  key_not_working: { pill: "bad", label: "Key not working" },
  unreachable: { pill: "bad", label: "Can't reach Anthropic" },
};

const st = reactive({
  loading: false,
  problem: "",
  /** @type {any} the server's AiStatus, or null before it loads */
  status: null,
  testing: false,
  /** @type {{ ok: boolean, text: string } | null} */
  test: null,
});

/** @param {string} url @param {RequestInit} [init] */
async function call(url, init) {
  let res;
  try {
    res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" }, ...init });
  } catch {
    throw new Error("Lock-In could not be reached. Check the connection and try again.");
  }
  if (res.status === 401) {
    location.href = "/host/login?next=/host/brand%23ai";
    throw new Error("Signed out.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error && data.error.message) || "That didn't work. Try again.");
  return data;
}

/** Reads the status and this month's spend. Also after a save, so the state follows the switches. */
export async function loadAi() {
  if (st.loading) return;
  st.loading = true;
  st.problem = "";
  try {
    st.status = await call("/api/ai");
  } catch (e) {
    st.problem = /** @type {Error} */ (e).message;
  } finally {
    st.loading = false;
  }
}

async function testKey() {
  st.testing = true;
  st.test = null;
  try {
    const data = await call("/api/ai/test", { method: "POST" });
    st.status = data.status;
    st.test = data.result.ok
      ? { ok: true, text: `The key works. ${modelName(data.result.model)} answered.` }
      : { ok: false, text: data.result.message };
  } catch (e) {
    st.test = { ok: false, text: /** @type {Error} */ (e).message };
  } finally {
    st.testing = false;
  }
}

/** @param {number} usd */
const money = (usd) => (usd < 0.01 && usd > 0 ? "under 1 cent" : "$" + usd.toFixed(2));

/**
 * @param {{
 *   draft: { aiEnabled: boolean, aiFeatures: Record<AiFeature, boolean>, aiCap: string },
 *   save: () => void,
 *   message: () => any,
 *   actions: () => any,
 * }} o
 */
export function aiTab(o) {
  const d = o.draft;
  const state = () => STATES[st.status?.state ?? "off"] ?? { pill: "", label: "Off" };
  const spend = () => st.status?.spend;
  const capUsd = () => spend()?.capUsd ?? 5;
  const share = () => Math.min(100, Math.round(((spend()?.totalUsd ?? 0) / capUsd()) * 100));

  return html`
  <form class="ai-tab" @submit="${(/** @type {Event} */ e) => { e.preventDefault(); o.save(); }}">
    <p class="hint tab-intro">AI help stays off unless you turn it on here. Lock-In never changes a quiz, a mark or a score on its own: it suggests, and you decide.</p>

    <section class="card ai-status">
      <h2>Status</h2>
      <div class="ai-status-row">
        <span class="${() => "pill " + state().pill}" role="status"><i></i>${() => (st.status ? state().label : "Checking")}</span>
        <span class="ai-status-text">${() => st.problem || (st.status?.message ?? "")}</span>
        <button type="button" class="btn ghost small" disabled="${() => st.testing || !st.status?.keySet}" @click="${testKey}">${() => (st.testing ? html`${spinner()}Testing` : "Test the key")}</button>
      </div>
      <p class="${() => (st.test?.ok ? "hint ai-test ok" : "hint ai-test bad")}" role="status" hidden="${() => !st.test || (!st.test.ok && st.test.text === st.status?.message)}">${() => st.test?.text ?? ""}</p>
      <p class="hint" hidden="${() => st.status?.keySet !== false}">AI help needs an Anthropic API key on the server, set by whoever runs it (RELEASE.md, "AI help"). The key is never shown here. Adding one turns nothing on by itself.</p>
      <p class="hint" hidden="${() => !st.status?.keySet}">${() => (st.status ? `Provider: ${st.status.provider}. A test costs a tiny fraction of a cent.` : "")}</p>
    </section>

    <section class="card">
      <h2>What AI help may do</h2>
      <div class="panel-row">
        <input type="checkbox" class="switch" id="ai-enabled" checked="${() => d.aiEnabled}" @change="${(/** @type {Event} */ e) => { d.aiEnabled = /** @type {HTMLInputElement} */ (e.target).checked; }}">
        <label class="name" for="ai-enabled"><b>Use AI help</b></label>
      </div>
      ${AI_FEATURES.map((f) => html`
        <div class="${() => (d.aiEnabled ? "panel-row ai-feature" : "panel-row ai-feature is-off")}">
          <input type="checkbox" class="switch" id="${"ai-" + f.id}" checked="${() => d.aiFeatures[f.id]}" disabled="${() => !d.aiEnabled}"
            @change="${(/** @type {Event} */ e) => { d.aiFeatures = { ...d.aiFeatures, [f.id]: /** @type {HTMLInputElement} */ (e.target).checked }; }}">
          <label class="name" for="${"ai-" + f.id}">
            <b>${f.name}</b> <span class="muted">· ${f.where}</span>${f.built ? "" : html` <span class="pill">Coming soon</span>`}
            <span class="ai-what">${f.what}</span>
            <span class="ai-sends">Sends ${f.sends} to Anthropic${() => (st.status?.models ? `, using ${modelName(st.status.models[f.id])}` : "")}.</span>
          </label>
        </div>`)}
      <p class="hint" style="margin-top:8px">A feature runs only when AI help and its own switch are both on. If the AI is slow, off or over the limit, everything works as it does without it.</p>
    </section>

    <section class="card ai-cost">
      <h2>What it costs</h2>
      <p class="ai-copy">Lock-In takes nothing for AI help. It runs on your venue's own Anthropic account and key, and Anthropic bills you directly for what you use. Rough prices:</p>
      <table class="ai-prices">
        <tbody>${EXAMPLES.map(([who, what, cost]) => html`<tr><th scope="row">${who}</th><td>${what}</td><td class="num">${cost}</td></tr>`)}</tbody>
      </table>
      <p class="hint">Estimates from Anthropic's list prices in November 2026. At these prices the default $5 a month covers about 25 rounds from Brewmaster.</p>

      <div class="field ai-cap">
        <label class="l" for="ai-cap">Monthly limit</label>
        <div class="ctl"><div class="unit"><span>$</span><input id="ai-cap" class="input short" type="number" min="1" max="500" step="1" inputmode="numeric"
          value="${() => d.aiCap}" @input="${(/** @type {Event} */ e) => { d.aiCap = /** @type {HTMLInputElement} */ (e.target).value; }}"><span>a month</span></div>
        <p class="hint">1 to 500 dollars. Lock-In adds up its own estimate from what each answer reports, and pauses AI help for the rest of the month (UTC) when it gets there. It is an estimate, so also set a hard monthly spend limit in the Anthropic Console: that one Anthropic enforces.</p></div>
      </div>

      <div class="ai-spend" hidden="${() => !spend()}">
        <div class="ai-spend-head"><b>${() => (spend() ? `This month (${spend().month}): ${money(spend().totalUsd)} of $${capUsd()}` : "")}</b></div>
        <div class="ai-meter" role="img" aria-label="${() => `${share()}% of this month's limit used`}"><i style="${() => `width: ${share()}%`}"></i></div>
        <table class="ai-usage" hidden="${() => !spend() || spend().byUse.length === 0}">
          <thead><tr><th scope="col">Feature</th><th scope="col" class="num">Calls</th><th scope="col" class="num">Searches</th><th scope="col" class="num">Cost</th></tr></thead>
          <tbody>${() => (spend()?.byUse ?? []).map((/** @type {any} */ r) => html`<tr><th scope="row">${USE_NAMES[r.use] ?? r.use}</th><td class="num">${String(r.calls)}</td><td class="num">${String(r.webSearches)}</td><td class="num">${money(r.usd)}</td></tr>`.key(r.use))}</tbody>
        </table>
        <p class="hint" hidden="${() => !spend() || spend().byUse.length > 0}">Nothing used yet this month.</p>
      </div>
    </section>
    ${o.message()}
    ${o.actions()}
  </form>`;
}
