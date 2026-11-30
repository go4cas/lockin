// Which model each AI feature uses, and what the calls cost (Cas 2026-11-30: models are not a
// venue setting; Lock-In picks one per feature, and the server can override it, for when a
// model is retired). The prices are the provider's list prices per million tokens; Lock-In uses
// them only to estimate the monthly spend against the venue's cap.

import type { AiFeature } from "../../shared/formats.ts";
import type { AskCall, AskUsage } from "./provider.ts";

/** A feature, or the key test from Venue settings. */
export type AiUse = AiFeature | "test";
export const AI_USES: readonly AiUse[] = ["brewmaster", "bouncer", "ref", "regular", "test"];

export interface UsePlan {
  model: string;
  effort: AskCall["effort"];
  timeoutMs: number;
  maxTokens: number;
}

/**
 * Brewmaster and Bouncer run in the builder, where the host waits a little for good questions:
 * Sonnet. The Ref and the Regular run during a night, where only speed matters: Haiku.
 */
export const DEFAULT_PLANS: Record<AiUse, UsePlan> = {
  brewmaster: { model: "claude-sonnet-5-5", effort: "medium", timeoutMs: 120_000, maxTokens: 16_000 },
  bouncer: { model: "claude-sonnet-5-5", effort: "medium", timeoutMs: 180_000, maxTokens: 16_000 },
  ref: { model: "claude-haiku-5-5", effort: "low", timeoutMs: 15_000, maxTokens: 2_000 },
  regular: { model: "claude-haiku-5-5", effort: "low", timeoutMs: 10_000, maxTokens: 1_000 },
  test: { model: "claude-haiku-5-5", effort: "low", timeoutMs: 20_000, maxTokens: 300 },
};

/** The server setting that replaces a use's model, e.g. LOCKIN_AI_MODEL_BOUNCER=claude-sonnet-5. */
export function modelEnvName(use: AiUse): string {
  return `LOCKIN_AI_MODEL_${use.toUpperCase()}`;
}

const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,80}$/;

/** Each use's plan, with the server's model overrides applied (bad names are ignored and logged). */
export function plansFromEnv(env: Record<string, string | undefined>, log: (m: string) => void): Record<AiUse, UsePlan> {
  const plans = { ...DEFAULT_PLANS };
  for (const use of AI_USES) {
    const name = modelEnvName(use);
    const v = env[name]?.trim();
    if (!v) continue;
    if (MODEL_ID.test(v)) plans[use] = { ...plans[use], model: v };
    else log(`${name} is not a model name, so ${plans[use].model} is used.`);
  }
  return plans;
}

/** US dollars per million tokens. */
export interface Price { input: number; output: number }

/** List prices (Anthropic, November 2026). */
export const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.10, output: 0.50 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
};
/**
 * A model Lock-In has no price for (a server override): counted at a high price on purpose,
 * so the cap stops spending early rather than late.
 */
export const UNKNOWN_PRICE: Price = { input: 10, output: 50 };
/** Web search: $10 per 1,000 searches. */
export const WEB_SEARCH_USD = 0.01;
/** Haiku 5.5's price for prompts over 100K tokens. Lock-In's prompts are far smaller; kept so a big one is not under-counted. */
const HAIKU_LONG: Price = { input: 0.50, output: 2.50 };

export function priceOf(model: string, inputTokens = 0): Price {
  if (model === "claude-haiku-5-5" && inputTokens > 100_000) return HAIKU_LONG;
  return PRICES[model] ?? UNKNOWN_PRICE;
}

/** The estimated cost of one reply, in millionths of a dollar (whole numbers, so sums are exact). */
export function costMicros(model: string, usage: AskUsage): number {
  const p = priceOf(model, usage.inputTokens);
  // $ per million tokens is exactly micro-dollars per token.
  return Math.ceil(usage.inputTokens * p.input + usage.outputTokens * p.output + usage.webSearches * WEB_SEARCH_USD * 1_000_000);
}
