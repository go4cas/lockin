// The Anthropic provider: the Messages API over plain HTTPS with fetch (Cas 2026-11-30: no SDK,
// so Lock-In keeps its no-runtime-dependencies rule). It turns one AskCall into one POST to
// /v1/messages, retries what is worth retrying, carries on a paused web search, and reports
// the token counts every reply carries. It never logs or returns the key.

import { AiError, type AiProvider, type AskCall, type AskResult, type AskUsage } from "./provider.ts";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2026-10-21";
/** Server-side fallback when a model declines (beta). */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Same price as the model it stands in for, so the spend estimate holds. */
const FALLBACK_MODELS: Record<string, string> = { "claude-sonnet-5-5": "claude-sonnet-5" };

/** Retries after a busy, rate-limited or dropped call: 2, at most 10 s apart, inside the call's time. */
const RETRIES = 2;
const MAX_RETRY_WAIT_MS = 10_000;
/** A web search can pause the reply (pause_turn); it is resumed at most this many times. */
const MAX_CONTINUATIONS = 3;

export interface AnthropicOptions {
  apiKey: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

type Json = Record<string, unknown>;
type Block = { type: string; text?: string; content?: unknown };

const zero = (): AskUsage => ({ inputTokens: 0, outputTokens: 0, webSearches: 0 });
const add = (a: AskUsage, b: AskUsage): AskUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  webSearches: a.webSearches + b.webSearches,
});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** The token counts one reply reports. Cache reads are counted at the full input price: an over-estimate, never an under-estimate. */
export function usageOf(body: Json): AskUsage {
  const u = (body.usage ?? {}) as Json;
  const server = (u.server_tool_use ?? {}) as Json;
  return {
    inputTokens: num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens),
    outputTokens: num(u.output_tokens),
    webSearches: num(server.web_search_requests),
  };
}

/**
 * The URLs of the pages the reply's web searches found (UI-85). Searches made from code
 * (dynamic filtering) come back as the same result blocks, as long as response_inclusion is
 * left at "full".
 */
export function searchedUrls(content: Block[]): string[] {
  const out: string[] = [];
  for (const b of content) {
    if (b.type !== "web_search_tool_result" || !Array.isArray(b.content)) continue;
    for (const r of b.content as Json[]) if (r && r.type === "web_search_result" && typeof r.url === "string") out.push(r.url);
  }
  return out;
}

/** The request body for one call (exported for tests). */
export function requestBody(call: AskCall, messages: Json[]): Json {
  const outputConfig: Json = { effort: call.effort };
  if (call.jsonShape) outputConfig.format = { type: "json_schema", schema: call.jsonShape };
  const body: Json = {
    model: call.model,
    max_tokens: call.maxTokens ?? 4_000,
    system: call.system,
    messages,
    output_config: outputConfig,
  };
  if (call.webSearch) {
    const maxUses = typeof call.webSearch === "object" && call.webSearch.maxUses ? call.webSearch.maxUses : 5;
    // The newer search tool needs Sonnet, Opus or Fable; Haiku keeps the basic one.
    const type = call.model.startsWith("claude-haiku") ? "web_search_20250305" : "web_search_20260209";
    body.tools = [{ type, name: "web_search", max_uses: maxUses }];
  }
  const fallback = FALLBACK_MODELS[call.model];
  if (fallback) body.fallbacks = [{ model: fallback }];
  return body;
}

/**
 * The answer's text. With a web search the reply is search calls, results and text; the
 * answer is the text after the last search result.
 */
export function answerText(content: Block[]): string {
  let start = 0;
  content.forEach((b, i) => { if (b.type !== "text") start = i + 1; });
  const tail = content.slice(start).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  if (tail.trim() !== "") return tail;
  return content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
}

/** The provider's own error message, short and on one line (it never holds the key). */
function providerMessage(body: unknown): string {
  const m = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof m === "string" ? m.replace(/\s+/g, " ").slice(0, 200) : "";
}

export class AnthropicProvider implements AiProvider {
  readonly label = "Anthropic";
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(private readonly opts: AnthropicOptions) {
    this.fetch = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
  }

  async ask(call: AskCall): Promise<AskResult> {
    const deadline = this.now() + call.timeoutMs;
    const messages: Json[] = [{ role: "user", content: call.prompt }];
    let usage = zero();
    /** The reply so far, across paused turns. */
    let content: Block[] = [];
    for (let turn = 0; ; turn++) {
      let body: Json;
      try {
        body = await this.post(requestBody(call, messages), deadline);
      } catch (e) {
        // A resumed search that fails still cost the turns before it.
        if (e instanceof AiError && turn > 0 && !e.usage) throw new AiError(e.kind, e.message, usage, call.model);
        throw e;
      }
      usage = add(usage, usageOf(body));
      const model = typeof body.model === "string" ? body.model : call.model;
      content = [...content, ...(Array.isArray(body.content) ? (body.content as Block[]) : [])];
      const stop = body.stop_reason;
      if (stop === "pause_turn") {
        if (turn >= MAX_CONTINUATIONS) throw new AiError("bad_reply", "The web search took too many steps, so it was stopped.", usage, model);
        // Send the paused reply back as it is, with no new user message; the API carries on where it stopped.
        messages.splice(1, 1, { role: "assistant", content });
        continue;
      }
      if (stop === "refusal") throw new AiError("declined", "The AI declined to answer that.", usage, model);
      if (stop === "max_tokens") throw new AiError("bad_reply", "The AI's answer was too long and was cut short.", usage, model);
      const text = answerText(content);
      const sources = call.webSearch ? { sources: searchedUrls(content) } : {};
      if (!call.jsonShape) return { text, usage, model, ...sources };
      try {
        return { text, json: JSON.parse(text), usage, model, ...sources };
      } catch {
        throw new AiError("bad_reply", "The AI's answer was not in the shape Lock-In asked for.", usage, model);
      }
    }
  }

  /** One POST, with retries. Returns the reply's JSON or throws AiError. */
  private async post(payload: Json, deadline: number): Promise<Json> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-api-key": this.opts.apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
    };
    if (payload.fallbacks) headers["anthropic-beta"] = FALLBACK_BETA;
    const body = JSON.stringify(payload);

    let last: AiError | null = null;
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      const left = deadline - this.now();
      if (left <= 0) break;
      let res: Response;
      try {
        res = await this.fetch(ANTHROPIC_URL, { method: "POST", headers, body, signal: AbortSignal.timeout(left) });
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        if (name === "TimeoutError" || name === "AbortError") throw new AiError("timeout", "The AI did not answer in time.");
        last = new AiError("unreachable", "Lock-In could not reach Anthropic. On a server, check the network rules in RELEASE.md (DNS and the allowed addresses).");
        if (!(await this.wait(attempt, null, deadline))) break;
        continue;
      }
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      if (res.ok) {
        if (json && typeof json === "object") return json as Json;
        throw new AiError("bad_reply", "Anthropic sent an answer Lock-In could not read.");
      }
      const said = providerMessage(json);
      if (res.status === 401 || res.status === 403) {
        throw new AiError("bad_key", "Anthropic did not accept the API key. Check the key on the server, and that it is not disabled in the Anthropic console.");
      }
      if (res.status === 429) {
        last = new AiError("rate_limited", `Anthropic says there are too many requests${said ? `: ${said}` : "."}`);
      } else if (res.status >= 500) {
        last = new AiError("overloaded", "Anthropic is busy or down. Try again in a minute.");
      } else {
        // 400 (for example no credit left), 404 (a model that is gone), 413: retrying won't help.
        throw new AiError("bad_reply", `Anthropic refused the request${said ? `: ${said}` : ` (${res.status}).`}`);
      }
      if (!(await this.wait(attempt, res.headers.get("retry-after"), deadline))) break;
    }
    throw last ?? new AiError("timeout", "The AI did not answer in time.");
  }

  /** Waits before the next try; false when there is no try left or no time for it. */
  private async wait(attempt: number, retryAfter: string | null, deadline: number): Promise<boolean> {
    if (attempt >= RETRIES) return false;
    const asked = retryAfter !== null && /^\d+(\.\d+)?$/.test(retryAfter.trim()) ? Number(retryAfter) * 1000 : null;
    const ms = Math.min(MAX_RETRY_WAIT_MS, asked ?? 1000 * 2 ** attempt);
    if (this.now() + ms >= deadline) return false;
    await this.sleep(ms);
    return true;
  }
}
