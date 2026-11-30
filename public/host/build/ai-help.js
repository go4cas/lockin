// @ts-check
// The builder's AI help (Bouncer and Brewmaster): which of them may run, and running a job.
// A check or a brew can take a minute or two, so the server answers a POST with a job id at
// once and the builder asks for it every 2 seconds (src/server/ai/jobs.ts).
import { html, reactive } from "/vendor/arrow/index.mjs";
import { ApiError, call } from "./api.js";

/** @typedef {import("../../../src/shared/ai-api").BuilderAiStatus} BuilderAiStatus */

const POLL_MS = 2000;
/** Longer than the server's own limits (a brew and its check), so the server always answers first. */
const GIVE_UP_MS = 7 * 60_000;

/** Whether Bouncer and Brewmaster may run, and if not, why. Shared by every round's panels. */
export const aiHelp = reactive({
  loaded: false,
  bouncer: { ok: false, why: "" },
  brewmaster: { ok: false, why: "" },
});

/** Reads which builder features may run now. Never throws: a failure leaves them off. */
export async function loadAiHelp() {
  try {
    /** @type {BuilderAiStatus} */
    const s = await call("GET", "/api/ai/builder");
    aiHelp.bouncer = s.bouncer;
    aiHelp.brewmaster = s.brewmaster;
  } catch (e) {
    const why = e instanceof ApiError ? e.message : "Couldn't ask the server about AI help.";
    aiHelp.bouncer = { ok: false, why };
    aiHelp.brewmaster = { ok: false, why };
  }
  aiHelp.loaded = true;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Starts a job and waits for its result. `onTick` gets the seconds so far. Throws ApiError
 * with the server's message (switch off, limit reached, the AI failed).
 * @template T
 * @param {string} url @param {unknown} body @param {(seconds: number) => void} [onTick]
 * @returns {Promise<T>}
 */
export async function runJob(url, body, onTick) {
  const t0 = Date.now();
  /** @type {{ job: string }} */
  const started = await call("POST", url, body);
  for (;;) {
    await sleep(POLL_MS);
    const secs = Math.round((Date.now() - t0) / 1000);
    onTick?.(secs);
    /** @type {import("../../../src/shared/ai-api").AiJob<T>} */
    let job;
    try {
      job = await call("GET", `/api/ai/jobs/${encodeURIComponent(started.job)}`);
    } catch (e) {
      // A blip in the connection: keep asking until the time is up.
      if (e instanceof ApiError && e.code === "offline" && Date.now() - t0 < GIVE_UP_MS) continue;
      throw e;
    }
    if (job.state === "done") return job.result;
    if (job.state === "failed") {
      // The server can say more about a key or limit problem now: read it again.
      void loadAiHelp();
      throw new ApiError(502, job.error.kind, job.error.message);
    }
    if (Date.now() - t0 > GIVE_UP_MS) throw new ApiError(504, "timeout", "No answer from the AI in time. Try again.");
  }
}

/** The reasons Bouncer and Brewmaster can't run, once each ("AI help is off" covers both). */
const whyText = () => [...new Set([aiHelp.brewmaster, aiHelp.bouncer].filter((f) => !f.ok).map((f) => f.why))].join(" ");

/** One line under the builder's AI buttons while one of them is greyed out, with a link to the settings. */
export const aiWhy = () => html`<p class="muted s ai-why" hidden="${() => !aiHelp.loaded || (aiHelp.bouncer.ok && aiHelp.brewmaster.ok)}">${() => whyText()} <a href="/host/brand#ai">AI help settings</a></p>`;
