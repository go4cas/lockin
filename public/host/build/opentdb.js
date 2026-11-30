// @ts-check
// Open Trivia DB import (Cas, 2026-11-30): the builder asks opentdb.com for questions and
// turns them into draft questions. The quiz master's browser calls Open Trivia DB itself
// (the builder page's CSP allows https://opentdb.com), so the Lock-In server needs no
// outbound network for it. Open Trivia DB's questions are CC BY-SA 4.0: every imported
// question carries OPENTDB_SOURCE, which the builder, the display and phones credit.
//
// API (https://opentdb.com/api_config.php): api_category.php lists categories;
// api_token.php gives a session token so later calls skip questions already sent;
// api.php?amount=..&category=..&difficulty=..&type=..&encode=url3986&token=.. gives up to
// 50 questions. One call per IP every 5 seconds; codes: 0 ok, 1 not enough questions,
// 2 bad arguments, 3 token not found, 4 token used up, 5 too many calls.

/** @typedef {import("../../../src/shared/formats").DraftQuestion} DraftQuestion */
/** @typedef {import("../../../src/shared/formats").QuestionSource} QuestionSource */
/**
 * One question as api.php sends it, after url3986 decoding.
 * @typedef {{ type: string, difficulty: string, category: string, question: string, correct_answer: string, incorrect_answers: string[] }} OtdbQuestion
 */
/** @typedef {{ id: number, name: string }} OtdbCategory */
/**
 * What the quiz master picked. `answerAs` decides how a multiple-choice question is asked:
 * "choice" keeps the options, "text" makes teams type the answer. True or false is always a choice.
 * @typedef {{ amount: number, category: number | null, difficulty: "" | "easy" | "medium" | "hard", type: "" | "multiple" | "boolean", answerAs: "choice" | "text" }} ImportOptions
 */

export const OTDB = "https://opentdb.com";
/** The same values as OPENTDB_SOURCE in src/shared/formats.ts (a test keeps them equal). */
/** @type {QuestionSource} */
export const OPENTDB_SOURCE = { name: "Open Trivia DB", licence: "CC BY-SA 4.0", url: "https://opentdb.com" };
/** Open Trivia DB allows one call every 5 seconds from an address; a little more, to be safe. */
export const GAP_MS = 5200;
/** Most questions one call returns. */
export const MAX_AMOUNT = 50;
const TOKEN_KEY = "lockin.host.opentdbToken";

/** Limits of a Lock-In question (QUIZ_LIMITS in formats.ts). */
const TEXT_CHARS = 300;
const ANSWER_CHARS = 100;

export class OtdbError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * Decodes one url3986 value. Bad encoding gives "" (the question is then skipped).
 * Control characters go and whitespace is tidied.
 * @param {unknown} s
 */
export function decode(s) {
  if (typeof s !== "string") return "";
  let out;
  try { out = decodeURIComponent(s); } catch { return ""; }
  return out.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

/** @param {any} raw @returns {OtdbQuestion | null} */
export function decodeQuestion(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.incorrect_answers)) return null;
  return {
    type: decode(raw.type), difficulty: decode(raw.difficulty), category: decode(raw.category),
    question: decode(raw.question), correct_answer: decode(raw.correct_answer),
    incorrect_answers: raw.incorrect_answers.map(decode),
  };
}

/** "Entertainment: Video Games" -> "Video Games"; for the category list and the preview. @param {string} name */
export const shortCategory = (name) => name.replace(/^(Entertainment|Science): /, "");

/** Random whole number below n. @param {number} n */
const randomBelow = (n) => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % n;

/**
 * Turns an Open Trivia DB question into a draft question, or null when it does not fit
 * Lock-In's limits (text over 300 characters, an answer over 100, repeated or empty options).
 * @param {OtdbQuestion} o
 * @param {ImportOptions["answerAs"]} answerAs
 * @param {() => string} newId a fresh "q-" id
 * @param {(n: number) => number} [rand] random whole number below n (tests pass their own)
 * @returns {DraftQuestion | null}
 */
export function toDraft(o, answerAs, newId, rand = randomBelow) {
  const text = o.question;
  const right = o.correct_answer;
  if (!text || [...text].length > TEXT_CHARS || !right || [...right].length > ANSWER_CHARS) return null;
  const source = { ...OPENTDB_SOURCE };
  if (o.type === "boolean") {
    const r = right.toLowerCase();
    if (r !== "true" && r !== "false") return null;
    return { id: newId(), text, source, answer: { type: "choice", options: ["True", "False"], correct: r === "true" ? 0 : 1 } };
  }
  if (o.type !== "multiple") return null;
  if (answerAs === "text") return { id: newId(), text, source, answer: { type: "text", accepted: [right] } };
  const wrong = o.incorrect_answers;
  const all = [right, ...wrong];
  if (all.length < 2 || all.length > 6 || all.some((a) => !a || [...a].length > ANSWER_CHARS)) return null;
  if (new Set(all.map((a) => a.toLowerCase())).size !== all.length) return null;
  // Shuffle (Fisher-Yates), so the right answer is not always in the same place.
  const options = all.slice();
  for (let i = options.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    const t = /** @type {string} */ (options[i]); options[i] = /** @type {string} */ (options[j]); options[j] = t;
  }
  return { id: newId(), text, source, answer: { type: "choice", options, correct: options.indexOf(right) } };
}

/**
 * The api.php address for these options.
 * @param {ImportOptions} opts @param {string} token
 */
export function questionsUrl(opts, token) {
  const p = new URLSearchParams();
  p.set("amount", String(Math.max(1, Math.min(MAX_AMOUNT, Math.floor(opts.amount)))));
  if (opts.category !== null) p.set("category", String(opts.category));
  if (opts.difficulty) p.set("difficulty", opts.difficulty);
  if (opts.type) p.set("type", opts.type);
  p.set("encode", "url3986");
  if (token) p.set("token", token);
  return `${OTDB}/api.php?${p}`;
}

/**
 * A client that keeps to Open Trivia DB's one call every 5 seconds and holds the session
 * token (in localStorage, so a reload does not bring back questions already seen).
 * `fetchJson` and `sleep` are replaceable for tests.
 * @param {{ fetchJson?: (url: string) => Promise<any>, sleep?: (ms: number) => Promise<void>, now?: () => number, storage?: Storage | null, onWait?: (ms: number) => void }} [deps]
 */
export function createClient(deps = {}) {
  const fetchJson = deps.fetchJson ?? (async (url) => {
    let res;
    try { res = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }); }
    catch { throw new OtdbError("offline", "Can't reach Open Trivia DB. Check this device's internet connection and try again."); }
    if (res.status === 429) return { response_code: 5 };
    if (!res.ok) throw new OtdbError("http", `Open Trivia DB answered with an error (${res.status}). Try again in a minute.`);
    return res.json();
  });
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const storage = deps.storage === undefined ? safeStorage() : deps.storage;
  let last = 0;
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  let token = read(storage);

  /** One call, in turn, at least GAP_MS after the one before. @param {string} url */
  function call(url) {
    const run = async () => {
      const wait = last + GAP_MS - now();
      if (wait > 0) { deps.onWait?.(wait); await sleep(wait); }
      try { return await fetchJson(url); } finally { last = now(); }
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  /** @type {Promise<string> | null} one token request at a time (warm() and an import can both ask) */
  let pending = null;
  function newToken() {
    pending ??= call(`${OTDB}/api_token.php?command=request`).then((body) => {
      if (!body || body.response_code !== 0 || typeof body.token !== "string") throw new OtdbError("token", "Open Trivia DB didn't give a session. Try again in a minute.");
      token = body.token;
      write(storage, token);
      return token;
    }).finally(() => { pending = null; });
    return pending;
  }

  return {
    /** @returns {Promise<OtdbCategory[]>} sorted by name */
    async categories() {
      const body = await call(`${OTDB}/api_category.php`);
      const list = Array.isArray(body?.trivia_categories) ? body.trivia_categories : [];
      return list
        .filter((/** @type {any} */ c) => Number.isInteger(c?.id) && typeof c?.name === "string")
        .map((/** @type {any} */ c) => ({ id: c.id, name: String(c.name).slice(0, 80) }))
        .sort((/** @type {OtdbCategory} */ a, /** @type {OtdbCategory} */ b) => shortCategory(a.name).localeCompare(shortCategory(b.name)));
    },

    /** Gets a token now, so the first import does not wait for one. Errors are ignored. */
    warm() { if (!token) newToken().catch(() => {}); },

    /**
     * Questions for these options, decoded. `restarted` is true when Open Trivia DB had sent
     * every question for these choices and the token was reset (repeats can come back).
     * @param {ImportOptions} opts
     * @returns {Promise<{ questions: OtdbQuestion[], restarted: boolean }>}
     */
    async questions(opts) {
      let restarted = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!token) await newToken();
        const body = await call(questionsUrl(opts, token));
        const code = body?.response_code;
        if (code === 0) {
          const questions = (Array.isArray(body.results) ? body.results : []).map(decodeQuestion).filter(Boolean);
          return { questions: /** @type {OtdbQuestion[]} */ (questions), restarted };
        }
        if (code === 1) throw new OtdbError("too_few", "Open Trivia DB hasn't got that many questions for these choices. Ask for fewer, or pick another difficulty or category.");
        if (code === 2) throw new OtdbError("bad_args", "Open Trivia DB didn't understand the request. Pick the options again.");
        if (code === 3) { token = ""; write(storage, ""); continue; }
        if (code === 4) {
          // Every question for these choices was sent with this token: start again.
          if (restarted) throw new OtdbError("used_up", "You've seen every Open Trivia DB question for these choices. Pick another category or difficulty.");
          await call(`${OTDB}/api_token.php?command=reset&token=${encodeURIComponent(token)}`);
          restarted = true;
          continue;
        }
        if (code === 5) continue;   // too many calls: the next call waits its turn
        throw new OtdbError("bad_answer", "Open Trivia DB sent something unexpected. Try again in a minute.");
      }
      throw new OtdbError("busy", "Open Trivia DB is busy. Try again in a minute.");
    },
  };
}

/** @returns {Storage | null} */
function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}
/** @param {Storage | null} s */
function read(s) {
  try { const t = s?.getItem(TOKEN_KEY) ?? ""; return /^[A-Za-z0-9]{1,128}$/.test(t) ? t : ""; } catch { return ""; }
}
/** @param {Storage | null} s @param {string} t */
function write(s, t) {
  try { if (t) s?.setItem(TOKEN_KEY, t); else s?.removeItem(TOKEN_KEY); } catch { /* a private window: the token lives for this page only */ }
}
