// AI help: the provider interface (docs/NOTES.md "AI features: agreed plan", Cas 2026-11-30).
// Features never talk to a provider's API. They call AiService.ask(), which checks the venue's
// switches and spend cap and then calls one AiProvider. For 1.0 there is one provider, Anthropic
// (anthropic.ts), over plain HTTPS with fetch, so there are no runtime dependencies. Another
// provider is one more file that implements this interface.

/** One request: a system prompt, one user prompt, and how the answer should come back. */
export interface AskRequest {
  /** The model's instructions: who it is and what it must do. */
  system: string;
  /** The material for this call: the round, the questions, the answers. */
  prompt: string;
  /**
   * A JSON Schema the answer must follow. When given, the answer is parsed and returned as
   * `json`. Every object in it needs `additionalProperties: false` and a `required` list.
   */
  jsonShape?: Record<string, unknown>;
  /** Let the model search the web (Bouncer's fact checks). Searches are billed per search. */
  webSearch?: boolean | { maxUses?: number };
  /** The most the answer may be, in tokens, thinking included. */
  maxTokens?: number;
}

/** What the provider is told besides the request: chosen by AiService, not by the feature. */
export interface AskCall extends AskRequest {
  model: string;
  /** How hard the model thinks: Lock-In picks it per feature (models.ts). */
  effort: "low" | "medium" | "high";
  /** Give up after this long, retries included. */
  timeoutMs: number;
}

export interface AskUsage {
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
}

export interface AskResult {
  /** The answer's text (for a jsonShape request, the JSON as text). */
  text: string;
  /** The parsed answer, when the request had a jsonShape. */
  json?: unknown;
  usage: AskUsage;
  /** The model that answered (a fallback model when the first one declined). */
  model: string;
  /**
   * The pages the call's web searches found (UI-85). Set by a provider that can search, even
   * when empty; left out by one that can't tell. A source the AI names that is not in it did
   * not come from a search.
   */
  sources?: string[];
}

/**
 * Why a call failed, in words the console can show. `billed` is true when the provider charged
 * for the call anyway (it answered, but the answer was cut short or unusable).
 */
export type AiErrorKind =
  | "off"           // AI help, or this feature, is switched off in Venue settings
  | "no_key"        // no API key on the server
  | "over_cap"      // this month's spend reached the venue's cap
  | "bad_key"       // the provider refused the key (401, 403)
  | "rate_limited"  // too many calls, or the provider's own spend limit (429)
  | "overloaded"    // the provider is busy or down (5xx, 529)
  | "timeout"       // no answer in time
  | "unreachable"   // no connection: network rules, DNS, or no internet
  | "declined"      // the model declined to answer
  | "bad_reply";    // an answer that could not be used (cut short, not the JSON asked for)

export class AiError extends Error {
  constructor(readonly kind: AiErrorKind, message: string, readonly usage?: AskUsage, readonly model?: string) {
    super(message);
    this.name = "AiError";
  }
}

export interface AiProvider {
  /** Shown in the console ("Anthropic"). */
  readonly label: string;
  /** Sends one request. Throws AiError; never throws anything else. */
  ask(call: AskCall): Promise<AskResult>;
}
