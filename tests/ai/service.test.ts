// AI help: switches, key, spend cap, usage and status (docs/NOTES.md "AI features: agreed plan").
// A fake provider stands in for Anthropic: no real API calls.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../../src/server/db.ts";
import { AiService, monthOf, reserveMicros } from "../../src/server/ai/service.ts";
import { costMicros, DEFAULT_PLANS, plansFromEnv, UNKNOWN_PRICE } from "../../src/server/ai/models.ts";
import { AiError } from "../../src/server/ai/provider.ts";
import { defaultAiSettings, defaultVenue, validateVenue, type AiSettings } from "../../src/shared/formats.ts";
import { FakeAi } from "../helpers/fake-ai.ts";
import { startTestServer } from "../helpers/server.ts";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const NOV = Date.UTC(2026, 10, 30, 20, 0);
const DEC = Date.UTC(2026, 11, 1, 0, 5);

function setup(opts: { settings?: Partial<AiSettings>; provider?: FakeAi | null; env?: Record<string, string> } = {}) {
  const d = mkdtempSync(join(tmpdir(), "lockin-ai-"));
  dirs.push(d);
  const db = openDb(join(d, "lockin.db"));
  const clock = { t: NOV, now() { return this.t; } };
  const settings: AiSettings = { ...defaultAiSettings(), ...opts.settings };
  const logs: string[] = [];
  const fake = opts.provider === undefined ? new FakeAi() : opts.provider;
  const fakeOrNew = fake ?? new FakeAi();   // for tests that pass null: never called
  const ai = new AiService({ db, clock, settings: () => settings, env: opts.env ?? {}, log: (m) => logs.push(m), provider: fake });
  return { ai, fake: fakeOrNew, settings, clock, db, logs };
}

const allOn = (): Partial<AiSettings> => ({ enabled: true, features: { brewmaster: true, bouncer: true, ref: true, regular: true } });

async function failure(p: Promise<unknown>): Promise<AiError> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(AiError); return e as AiError; }
  throw new Error("expected a failure");
}

describe("venue settings: ai", () => {
  test("off by default, and a venue file from before AI reads as all off", () => {
    expect(defaultVenue().ai).toEqual({ enabled: false, features: { brewmaster: false, bouncer: false, ref: false, regular: false }, monthlyCapUsd: 5 });
    const v = validateVenue({ format: "lockin.venue/1" });
    expect(v.ok && v.value.ai).toEqual(defaultAiSettings());
  });

  test("switches and the cap are checked; unknown features are ignored", () => {
    const v = validateVenue({ format: "lockin.venue/1", ai: { enabled: true, features: { ref: true, later: true }, monthlyCapUsd: 20 } });
    expect(v.ok && v.value.ai).toEqual({ enabled: true, features: { brewmaster: false, bouncer: false, ref: true, regular: false }, monthlyCapUsd: 20 });
    for (const bad of [{ enabled: "yes" }, { features: { ref: 1 } }, { features: [] }, { monthlyCapUsd: 0 }, { monthlyCapUsd: 501 }, { monthlyCapUsd: 2.5 }, "on"]) {
      const r = validateVenue({ format: "lockin.venue/1", ai: bad });
      expect(r.ok).toBe(false);
    }
  });
});

describe("models and prices", () => {
  test("Sonnet for the builder, Haiku for the night", () => {
    expect(DEFAULT_PLANS.brewmaster.model).toBe("claude-sonnet-5-5");
    expect(DEFAULT_PLANS.bouncer.model).toBe("claude-sonnet-5-5");
    expect(DEFAULT_PLANS.ref.model).toBe("claude-haiku-5-5");
    expect(DEFAULT_PLANS.regular.model).toBe("claude-haiku-5-5");
  });

  test("the server can replace a feature's model; a bad name is ignored and logged", () => {
    const logs: string[] = [];
    const plans = plansFromEnv({ LOCKIN_AI_MODEL_BOUNCER: "claude-sonnet-5", LOCKIN_AI_MODEL_REF: "not a model!" }, (m) => logs.push(m));
    expect(plans.bouncer.model).toBe("claude-sonnet-5");
    expect(plans.ref.model).toBe("claude-haiku-5-5");
    expect(logs.join("\n")).toContain("LOCKIN_AI_MODEL_REF");
  });

  test("cost in millionths of a dollar: tokens at list price, $10 per 1,000 searches", () => {
    // Sonnet 5.5: $2 in, $10 out per million.
    expect(costMicros("claude-sonnet-5-5", { inputTokens: 10_000, outputTokens: 2_000, cachedTokens: 0, webSearches: 3 })).toBe(20_000 + 20_000 + 30_000);
    // Haiku 5.5: $0.10 in, $0.50 out.
    expect(costMicros("claude-haiku-5-5", { inputTokens: 1_000, outputTokens: 200, cachedTokens: 0, webSearches: 0 })).toBe(200);
    // An unknown model counts high, so the cap stops early rather than late.
    expect(costMicros("claude-future-9", { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0, webSearches: 0 })).toBe(UNKNOWN_PRICE.input * 1_000_000);
  });
});

describe("ask(): the switches, the key and the cap", () => {
  test("with AI help off, nothing is sent", async () => {
    const { ai, fake } = setup();
    expect((await failure(ai.ask("ref", { system: "s", prompt: "p" }))).kind).toBe("off");
    expect(fake.calls).toHaveLength(0);
    expect(ai.canUse("ref")).toBe(false);
  });

  test("the main switch on but the feature off: nothing is sent", async () => {
    const { ai, fake } = setup({ settings: { enabled: true, features: { brewmaster: true, bouncer: false, ref: false, regular: false } } });
    expect((await failure(ai.ask("bouncer", { system: "s", prompt: "p" }))).kind).toBe("off");
    expect(fake.calls).toHaveLength(0);
    expect(ai.canUse("brewmaster")).toBe(true);
  });

  test("a feature off but the main switch off: nothing is sent either", async () => {
    const { ai } = setup({ settings: { enabled: false, features: { brewmaster: true, bouncer: true, ref: true, regular: true } } });
    expect((await failure(ai.ask("brewmaster", { system: "s", prompt: "p" }))).kind).toBe("off");
  });

  test("no key: 'no_key', and a key on its own turns nothing on", async () => {
    const none = setup({ settings: allOn(), provider: null });
    expect((await failure(none.ai.ask("ref", { system: "s", prompt: "p" }))).kind).toBe("no_key");
    expect(none.ai.status().state).toBe("no_key");
    const keyed = setup({ provider: new FakeAi() });
    expect(keyed.ai.status().state).toBe("off");
    expect(keyed.ai.canUse("ref")).toBe(false);
  });

  test("the call gets the feature's model, effort, time and token limit", async () => {
    const { ai, fake } = setup({ settings: allOn() });
    await ai.ask("bouncer", { system: "Check these.", prompt: "Q1", webSearch: true });
    expect(fake.calls[0]).toMatchObject({ system: "Check these.", prompt: "Q1", webSearch: true, model: "claude-sonnet-5-5", effort: "medium", timeoutMs: DEFAULT_PLANS.bouncer.timeoutMs, maxTokens: DEFAULT_PLANS.bouncer.maxTokens });
  });

  test("every reply's tokens are added to this month's row for the feature", async () => {
    const { ai, fake, db } = setup({ settings: allOn() });
    fake.reply({ usage: { inputTokens: 10_000, outputTokens: 2_000, cachedTokens: 4_000, webSearches: 3 } }).reply({ usage: { inputTokens: 1_000, outputTokens: 100 } });
    await ai.ask("bouncer", { system: "s", prompt: "p" });
    await ai.ask("bouncer", { system: "s", prompt: "p" });
    const row = db.query("SELECT * FROM ai_usage").get() as Record<string, unknown>;
    expect(row).toEqual({ month: "2026-11", feature: "bouncer", calls: 2, input_tokens: 11_000, output_tokens: 2_100, cached_tokens: 4_000, web_searches: 3, cost_micros: 70_000 + 3_000 });
    expect(ai.spend()).toMatchObject({ month: "2026-11", capUsd: 5, totalUsd: 0.07 });
  });

  test("a failure that was billed is counted; one that was not is not", async () => {
    const { ai, fake } = setup({ settings: allOn() });
    fake.fail("bad_reply", "cut short", { inputTokens: 1_000_000, outputTokens: 0 }).fail("overloaded");
    await failure(ai.ask("brewmaster", { system: "s", prompt: "p" }));
    await failure(ai.ask("brewmaster", { system: "s", prompt: "p" }));
    expect(ai.spend().byUse).toEqual([{ use: "brewmaster", calls: 1, inputTokens: 1_000_000, outputTokens: 0, webSearches: 0, usd: 2 }]);
  });

  test("at the cap, calls stop until the next month (UTC)", async () => {
    const { ai, fake, clock, settings } = setup({ settings: { ...allOn(), monthlyCapUsd: 1 } });
    fake.reply({ usage: { inputTokens: 500_000, outputTokens: 0 } });   // $1.00 on Sonnet
    await ai.ask("brewmaster", { system: "s", prompt: "p" });
    expect(ai.canUse("ref")).toBe(false);
    expect((await failure(ai.ask("ref", { system: "s", prompt: "p" }))).kind).toBe("over_cap");
    expect(ai.status().state).toBe("over_cap");
    expect(fake.calls).toHaveLength(1);
    settings.monthlyCapUsd = 2;   // raising the cap lets calls through again
    expect(ai.canUse("ref")).toBe(true);
    settings.monthlyCapUsd = 1;
    clock.t = DEC;
    expect(monthOf(clock.t)).toBe("2026-12");
    expect(ai.canUse("ref")).toBe(true);
    expect(ai.spend().totalUsd).toBe(0);
  });

  test("LI-SEC-07: a call reserves its worst case first, so two features at once can't pass the cap together", async () => {
    const { ai, fake, db } = setup({ settings: { ...allOn(), monthlyCapUsd: 1 } });
    // $0.75 already spent this month
    db.query("INSERT INTO ai_usage (month, feature, calls, cost_micros) VALUES ('2026-11', 'bouncer', 1, 750000)").run();
    const brew = reserveMicros("claude-sonnet-5-5", { system: "s", prompt: "p" }, DEFAULT_PLANS.brewmaster.maxTokens);
    expect(brew).toBeGreaterThan(160_000);   // 16,000 output tokens on Sonnet ($10/M)
    fake.reply({ usage: { inputTokens: 100, outputTokens: 100 }, delayMs: 50 }).reply({ usage: { inputTokens: 100, outputTokens: 100 } });
    const first = ai.ask("brewmaster", { system: "s", prompt: "p" });   // reserves about $0.16: fits ($0.91)
    const second = await failure(ai.ask("bouncer", { system: "s", prompt: "p" }));   // the same again would not fit beside it
    expect(second.kind).toBe("over_cap");
    expect(fake.calls).toHaveLength(1);   // the refused call never reached the provider
    await first;
    // the reservation is gone; only the real (tiny) cost counts now
    expect(ai.spend().totalUsd).toBeLessThan(0.76);
    await ai.ask("bouncer", { system: "s", prompt: "p" });
    expect(fake.calls).toHaveLength(2);
  });

  test("LI-SEC-07: a failed call releases its reservation; web searches reserve their results too", async () => {
    const { ai, fake } = setup({ settings: { ...allOn(), monthlyCapUsd: 1 } });
    fake.fail("overloaded");
    await failure(ai.ask("ref", { system: "s", prompt: "p" }));
    expect(ai.spend().totalUsd).toBe(0);
    expect(ai.canUse("ref")).toBe(true);
    const plain = reserveMicros("claude-sonnet-5-5", { system: "s", prompt: "p" }, 1000);
    const searching = reserveMicros("claude-sonnet-5-5", { system: "s", prompt: "p", webSearch: { maxUses: 5 } }, 1000);
    expect(searching - plain).toBe(5 * (10_000 * 2 + 10_000));   // 5 x (10,000 input tokens at $2/M + $0.01)
  });

  test("R03: usage the database refuses still counts towards the cap, and is saved once later, in its own month", async () => {
    const { ai, fake, clock, db, logs } = setup({ settings: { ...allOn(), monthlyCapUsd: 1 } });
    fake.reply({ usage: { inputTokens: 1_000_000, outputTokens: 0 } })   // $2.00 on Sonnet
      .reply({ usage: { inputTokens: 1_000, outputTokens: 0 } });
    db.exec("CREATE TRIGGER no_usage BEFORE INSERT ON ai_usage BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    const r = await ai.ask("brewmaster", { system: "s", prompt: "p" });
    expect(r).toBeDefined();   // the answer is not lost
    expect(logs.some((m) => m.includes("could not be saved"))).toBe(true);
    expect(db.query("SELECT COUNT(*) AS n FROM ai_usage").get()).toEqual({ n: 0 });
    expect(ai.spend()).toMatchObject({ month: "2026-11", totalUsd: 2 });
    expect(ai.canUse("ref")).toBe(false);
    expect((await failure(ai.ask("ref", { system: "s", prompt: "p" }))).kind).toBe("over_cap");
    clock.t = DEC;   // a new month: November's unsaved usage stays November's
    expect(ai.spend().totalUsd).toBe(0);
    expect(ai.canUse("ref")).toBe(true);
    db.exec("DROP TRIGGER no_usage");
    await ai.ask("ref", { system: "s", prompt: "p" });   // saving works again: both rows go in, once each
    const rows = db.query("SELECT month, feature, calls, cost_micros FROM ai_usage ORDER BY month").all();
    expect(rows).toEqual([
      { month: "2026-11", feature: "brewmaster", calls: 1, cost_micros: 2_000_000 },
      { month: "2026-12", feature: "ref", calls: 1, cost_micros: expect.any(Number) },
    ]);
    clock.t = NOV;
    expect(ai.spend().totalUsd).toBe(2);   // not counted twice
  });
});

describe("status and the key test", () => {
  test("on, off, key not working and unreachable", async () => {
    const { ai, fake, settings } = setup();
    expect(ai.status()).toMatchObject({ state: "off", keySet: true, provider: "Fake AI", lastError: null });
    settings.enabled = true;
    expect(ai.status().message).toBe("AI help is on, but every feature is off.");
    settings.features.ref = true;
    expect(ai.status().state).toBe("on");
    fake.fail("bad_key", "Anthropic did not accept the API key.");
    await failure(ai.ask("ref", { system: "s", prompt: "p" }));
    expect(ai.status()).toMatchObject({ state: "key_not_working", lastError: { kind: "bad_key" } });
    fake.fail("unreachable", "Lock-In could not reach Anthropic.");
    expect(await ai.test()).toEqual({ ok: false, kind: "unreachable", message: "Lock-In could not reach Anthropic." });
    expect(ai.status().state).toBe("unreachable");
    expect(await ai.test()).toEqual({ ok: true, model: "claude-haiku-5-5" });
    expect(ai.status().state).toBe("on");
    expect(ai.status().lastOkAt).toBe(NOV);
  });

  test("the test works while AI help is off, and is counted as 'test'", async () => {
    const { ai, fake } = setup();
    expect((await ai.test()).ok).toBe(true);
    expect(fake.calls[0]!.model).toBe("claude-haiku-5-5");
    expect(ai.spend().byUse.map((r) => r.use)).toEqual(["test"]);
  });

  test("the status lists each feature's model", () => {
    const { ai } = setup({ env: { LOCKIN_AI_MODEL_REGULAR: "claude-haiku-4-5" } });
    expect(ai.status().models).toEqual({ brewmaster: "claude-sonnet-5-5", bouncer: "claude-sonnet-5-5", ref: "claude-haiku-5-5", regular: "claude-haiku-4-5", test: "claude-haiku-5-5" });
  });
});

describe("the server: key from the environment, routes", () => {
  test("no environment, no key: nothing can run", async () => {
    const s = await startTestServer();
    try {
      expect(s.app.services.ai.keySet).toBe(false);
      expect(s.logs.join("\n")).toContain("AI help: no API key is set");
    } finally { await s.stop(); }
  });

  test("ANTHROPIC_API_KEY in the environment makes the Anthropic provider, and the key is never logged or sent to the console", async () => {
    const key = "sk-ant-api03-secret-value-for-tests";
    const s = await startTestServer({ ai: { env: { ANTHROPIC_API_KEY: key } } });
    try {
      expect(s.app.services.ai.keySet).toBe(true);
      expect(s.app.services.ai.provider?.label).toBe("Anthropic");
      const cookie = await s.signIn();
      const status = await (await s.fetch("/api/ai", { cookie })).text();
      expect(status).not.toContain(key);
      expect(JSON.parse(status)).toMatchObject({ state: "off", keySet: true, provider: "Anthropic" });
      expect(s.logs.join("\n")).not.toContain(key);
    } finally { await s.stop(); }
  });

  test("GET /api/ai and POST /api/ai/test need a session", async () => {
    const s = await startTestServer({ ai: { provider: new FakeAi() } });
    try {
      expect((await s.fetch("/api/ai")).status).toBe(401);
      expect((await s.fetch("/api/ai/test", { method: "POST" })).status).toBe(401);
    } finally { await s.stop(); }
  });

  test("the Test button calls once, reports the result, and refuses a second press within 5 s", async () => {
    const fake = new FakeAi();
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      const res = await s.fetch("/api/ai/test", { method: "POST", cookie });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.result).toEqual({ ok: true, model: "claude-haiku-5-5" });
      expect(body.status.spend.byUse[0].use).toBe("test");
      expect((await s.fetch("/api/ai/test", { method: "POST", cookie })).status).toBe(429);
      expect(fake.calls).toHaveLength(1);
    } finally { await s.stop(); }
  });

  test("the switches are venue settings: saved with PUT /api/venue, read by the service at once", async () => {
    const fake = new FakeAi();
    const s = await startTestServer({ ai: { provider: fake } });
    try {
      const cookie = await s.signIn();
      const venue = await (await s.fetch("/api/venue", { cookie })).json();
      expect(venue.ai).toEqual(defaultAiSettings());
      venue.ai = { enabled: true, features: { brewmaster: false, bouncer: false, ref: true, regular: false }, monthlyCapUsd: 12 };
      const put = await s.fetch("/api/venue", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify(venue) });
      expect(put.status).toBe(200);
      expect(s.app.services.ai.canUse("ref")).toBe(true);
      expect(s.app.services.ai.canUse("regular")).toBe(false);
      const status = await (await s.fetch("/api/ai", { cookie })).json();
      expect(status).toMatchObject({ state: "on", spend: { capUsd: 12, totalUsd: 0 } });
      const bad = await s.fetch("/api/venue", { method: "PUT", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...venue, ai: { monthlyCapUsd: 1000 } }) });
      expect(bad.status).toBe(400);
    } finally { await s.stop(); }
  });

  test("a hand-edited venue.json with AI on is read without a restart", async () => {
    const s = await startTestServer({ ai: { provider: new FakeAi() } });
    try {
      writeFileSync(join(s.dataDir, "venue.json"), JSON.stringify({ format: "lockin.venue/1", ai: { enabled: true, features: { regular: true } } }));
      expect(s.app.services.ai.canUse("regular")).toBe(true);
    } finally { await s.stop(); }
  });
});
