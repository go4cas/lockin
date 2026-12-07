// A stand-in AI provider for tests (docs/NOTES.md "AI features": no real API calls in CI).
//
//   const ai = new FakeAi();
//   ai.reply({ json: { ok: true }, usage: { inputTokens: 1000, outputTokens: 200 } });
//   const s = await startTestServer({ ai: { provider: ai } });
//   ... ai.calls[0].model, ai.calls[0].prompt

import { AiError, type AiErrorKind, type AiProvider, type AskCall, type AskResult, type AskUsage } from "../../src/server/ai/provider.ts";

type Step =
  | { kind: "ok"; text?: string; json?: unknown; usage?: Partial<AskUsage>; model?: string; delayMs?: number; sources?: string[] }
  | { kind: "error"; error: AiErrorKind; message?: string; usage?: Partial<AskUsage> };

const usageOf = (u: Partial<AskUsage> = {}): AskUsage => ({ inputTokens: u.inputTokens ?? 100, outputTokens: u.outputTokens ?? 20, webSearches: u.webSearches ?? 0 });

export class FakeAi implements AiProvider {
  readonly label = "Fake AI";
  readonly calls: AskCall[] = [];
  private steps: Step[] = [];

  /** Queues the next answer. With nothing queued, the fake answers "OK". */
  reply(r: { text?: string; json?: unknown; usage?: Partial<AskUsage>; model?: string; delayMs?: number; sources?: string[] } = {}): this {
    this.steps.push({ kind: "ok", ...r });
    return this;
  }

  /** Queues a failure. */
  fail(error: AiErrorKind, message = `fake ${error}`, usage?: Partial<AskUsage>): this {
    this.steps.push({ kind: "error", error, message, usage });
    return this;
  }

  async ask(call: AskCall): Promise<AskResult> {
    this.calls.push(call);
    const step = this.steps.shift() ?? { kind: "ok" as const };
    if (step.kind === "error") throw new AiError(step.error, step.message ?? step.error, step.usage ? usageOf(step.usage) : undefined, call.model);
    if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));
    const text = step.text ?? (step.json !== undefined ? JSON.stringify(step.json) : "OK");
    return { text, ...(step.json !== undefined ? { json: step.json } : {}), usage: usageOf(step.usage), model: step.model ?? call.model, ...(step.sources ? { sources: step.sources } : {}) };
  }
}
