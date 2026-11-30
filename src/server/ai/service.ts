// AI help: the one door every AI feature goes through (docs/NOTES.md "AI features: agreed
// plan", Cas 2026-11-30). ask() runs a call only when the venue's main "AI help" switch and the
// feature's own switch are on, the server has a key, and this month's estimated spend is under
// the venue's cap. Every reply's token counts are added to ai_usage. A failed call is reported
// to the feature as an AiError, and the feature carries on as if AI were off: a night never
// waits on AI.

import type { Database } from "bun:sqlite";
import { AI_FEATURES, type AiFeature, type AiSettings } from "../../shared/formats.ts";
import type { Clock } from "../auth.ts";
import { AnthropicProvider } from "./anthropic.ts";
import { AI_USES, costMicros, plansFromEnv, type AiUse, type UsePlan } from "./models.ts";
import { AiError, type AiErrorKind, type AiProvider, type AskRequest, type AskResult, type AskUsage } from "./provider.ts";

/** What Venue settings shows at the top of the AI help tab. */
export type AiState = "off" | "no_key" | "on" | "over_cap" | "key_not_working" | "unreachable";

export interface AiStatus {
  state: AiState;
  /** One line for the host. */
  message: string;
  provider: string;
  keySet: boolean;
  /** The last call's problem, if the last call failed; cleared by the next call that works. */
  lastError: { kind: AiErrorKind; message: string; at: number } | null;
  /** When a call last worked (epoch ms), or null. */
  lastOkAt: number | null;
  spend: AiSpend;
  /** The model each feature uses on this server. */
  models: Record<AiUse, string>;
}

export interface AiSpend {
  month: string;              // "2026-11" (UTC)
  capUsd: number;
  totalUsd: number;           // estimated, rounded to the cent
  byUse: { use: AiUse; calls: number; inputTokens: number; outputTokens: number; webSearches: number; usd: number }[];
}

export interface AiServiceDeps {
  db: Database;
  clock: Clock;
  /** The venue's AI settings, read at every call so a change applies straight away. */
  settings: () => AiSettings;
  /** The server's environment: ANTHROPIC_API_KEY and the LOCKIN_AI_MODEL_* overrides. */
  env: Record<string, string | undefined>;
  log: (m: string) => void;
  /** Tests pass a fake; otherwise the Anthropic provider is built when there is a key. */
  provider?: AiProvider | null;
  /** The Anthropic provider's fetch, for tests of the real adapter. */
  fetch?: typeof fetch;
}

/** The month a time falls in, UTC: the provider bills by calendar month. */
export function monthOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

const TEST_PROMPT: AskRequest = {
  system: "You are checking that an API key works. Answer with the single word OK.",
  prompt: "Say OK.",
};

export class AiService {
  readonly provider: AiProvider | null;
  readonly plans: Record<AiUse, UsePlan>;
  private lastError: AiStatus["lastError"] = null;
  private lastOkAt: number | null = null;
  private readonly addUsage;
  private readonly monthRows;

  constructor(private readonly deps: AiServiceDeps) {
    const key = deps.env.ANTHROPIC_API_KEY?.trim() ?? "";
    this.provider = deps.provider !== undefined
      ? deps.provider
      : key !== "" ? new AnthropicProvider({ apiKey: key, fetch: deps.fetch }) : null;
    this.plans = plansFromEnv(deps.env, deps.log);
    this.addUsage = deps.db.query<never, [string, string, number, number, number, number]>(
      `INSERT INTO ai_usage (month, feature, calls, input_tokens, output_tokens, web_searches, cost_micros)
       VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
       ON CONFLICT(month, feature) DO UPDATE SET
         calls = calls + 1, input_tokens = input_tokens + ?3, output_tokens = output_tokens + ?4,
         web_searches = web_searches + ?5, cost_micros = cost_micros + ?6`);
    this.monthRows = deps.db.query<{ feature: string; calls: number; input_tokens: number; output_tokens: number; web_searches: number; cost_micros: number }, [string]>(
      "SELECT feature, calls, input_tokens, output_tokens, web_searches, cost_micros FROM ai_usage WHERE month = ? ORDER BY feature");
  }

  get keySet(): boolean { return this.provider !== null; }

  /** True when a feature may run now: both switches on, a key, and spend under the cap. */
  canUse(feature: AiFeature): boolean {
    const s = this.deps.settings();
    return s.enabled && s.features[feature] && this.keySet && !this.overCap(s);
  }

  /**
   * Asks the AI for one feature. Throws AiError ("off", "no_key", "over_cap", or the provider's
   * failure). The feature then does what it does without AI.
   */
  async ask(feature: AiFeature, req: AskRequest): Promise<AskResult> {
    const s = this.deps.settings();
    if (!s.enabled || !s.features[feature]) throw new AiError("off", "AI help is switched off for this in Venue settings.");
    return this.run(feature, req);
  }

  /** The Test button in Venue settings: one tiny call, allowed while AI help is off (it costs a fraction of a cent). */
  async test(): Promise<{ ok: true; model: string } | { ok: false; kind: AiErrorKind; message: string }> {
    try {
      const r = await this.run("test", TEST_PROMPT);
      return { ok: true, model: r.model };
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError("bad_reply", "The test failed.");
      return { ok: false, kind: err.kind, message: err.message };
    }
  }

  private async run(use: AiUse, req: AskRequest): Promise<AskResult> {
    if (!this.provider) throw new AiError("no_key", "There is no AI key on the server. See RELEASE.md, \"AI help\".");
    if (this.overCap(this.deps.settings())) throw new AiError("over_cap", "This month's AI limit is reached, so AI help is paused until next month. You can raise the limit in Venue settings.");
    const plan = this.plans[use];
    try {
      const result = await this.provider.ask({ ...req, maxTokens: req.maxTokens ?? plan.maxTokens, model: plan.model, effort: plan.effort, timeoutMs: plan.timeoutMs });
      this.record(use, result.model, result.usage);
      this.lastError = null;
      this.lastOkAt = this.deps.clock.now();
      return result;
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError("bad_reply", `The AI call failed: ${e instanceof Error ? e.message : String(e)}`);
      if (err.usage) this.record(use, err.model ?? plan.model, err.usage);
      this.lastError = { kind: err.kind, message: err.message, at: this.deps.clock.now() };
      this.deps.log(`AI (${use}) failed: ${err.kind}: ${err.message}`);
      throw err;
    }
  }

  private record(use: AiUse, model: string, usage: AskUsage): void {
    const month = monthOf(this.deps.clock.now());
    try {
      this.addUsage.run(month, use, usage.inputTokens, usage.outputTokens, usage.webSearches, costMicros(model, usage));
    } catch (e) {
      // A busy database must not lose the AI's answer; the total is a little low until the next call.
      this.deps.log(`AI usage could not be saved: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private spentMicros(month = monthOf(this.deps.clock.now())): number {
    return this.monthRows.all(month).reduce((n, r) => n + r.cost_micros, 0);
  }

  private overCap(s: AiSettings): boolean {
    return this.spentMicros() >= s.monthlyCapUsd * 1_000_000;
  }

  spend(): AiSpend {
    const month = monthOf(this.deps.clock.now());
    const rows = this.monthRows.all(month);
    const usd = (micros: number) => Math.round(micros / 10_000) / 100;
    return {
      month,
      capUsd: this.deps.settings().monthlyCapUsd,
      totalUsd: usd(rows.reduce((n, r) => n + r.cost_micros, 0)),
      byUse: rows
        .filter((r) => (AI_USES as readonly string[]).includes(r.feature))
        .map((r) => ({ use: r.feature as AiUse, calls: r.calls, inputTokens: r.input_tokens, outputTokens: r.output_tokens, webSearches: r.web_searches, usd: usd(r.cost_micros) })),
    };
  }

  status(): AiStatus {
    const s = this.deps.settings();
    const spend = this.spend();
    const base = {
      provider: this.provider?.label ?? "Anthropic",
      keySet: this.keySet,
      lastError: this.lastError,
      lastOkAt: this.lastOkAt,
      spend,
      models: Object.fromEntries(AI_USES.map((u) => [u, this.plans[u].model])) as Record<AiUse, string>,
    };
    const anyFeature = AI_FEATURES.some((f) => s.features[f]);
    let state: AiState;
    let message: string;
    if (!this.keySet) {
      state = "no_key";
      message = "There is no AI key on the server, so AI help can't run. Adding one turns nothing on by itself.";
    } else if (this.lastError?.kind === "bad_key") {
      state = "key_not_working";
      message = this.lastError.message;
    } else if (this.lastError?.kind === "unreachable") {
      state = "unreachable";
      message = this.lastError.message;
    } else if (!s.enabled || !anyFeature) {
      state = "off";
      message = s.enabled ? "AI help is on, but every feature is off." : "AI help is off. Nothing is sent to the AI.";
    } else if (this.overCap(s)) {
      state = "over_cap";
      message = `This month's AI limit of $${s.monthlyCapUsd} is reached, so AI help is paused until next month.`;
    } else {
      state = "on";
      message = "AI help is on.";
    }
    return { state, message, ...base };
  }
}
