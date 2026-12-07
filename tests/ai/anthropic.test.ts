// The Anthropic provider over plain HTTPS (docs/NOTES.md "AI features": no SDK). Every test
// uses a stand-in fetch: no real API calls.
import { describe, expect, test } from "bun:test";
import { ANTHROPIC_URL, ANTHROPIC_VERSION, AnthropicProvider, answerText, requestBody, searchedUrls, usageOf } from "../../src/server/ai/anthropic.ts";
import { AiError, type AskCall } from "../../src/server/ai/provider.ts";

const KEY = "sk-ant-test-0123456789abcdef";

const call = (over: Partial<AskCall> = {}): AskCall => ({
  system: "You write pub quiz questions.",
  prompt: "Three questions about space.",
  model: "claude-haiku-5-5",
  effort: "low",
  timeoutMs: 30_000,
  ...over,
});

interface Sent { url: string; headers: Record<string, string>; body: any }

/** A fetch that answers from a list, and records what was sent. */
function fakeFetch(answers: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    const next = answers.shift();
    if (!next) throw new Error("no answer queued");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { fn, sent };
}

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const message = (content: unknown[], stop = "end_turn", usage: Record<string, unknown> = { input_tokens: 120, output_tokens: 30 }, model = "claude-haiku-5-5") =>
  ({ id: "msg_1", type: "message", role: "assistant", model, content, stop_reason: stop, usage });

function provider(answers: (Response | Error)[]) {
  const f = fakeFetch(answers);
  const waits: number[] = [];
  let t = 0;
  const p = new AnthropicProvider({ apiKey: KEY, fetch: f.fn, sleep: async (ms) => { waits.push(ms); t += ms; }, now: () => t });
  return { p, sent: f.sent, waits };
}

async function failure(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AiError);
    return e as AiError;
  }
  throw new Error("expected a failure");
}

describe("the request", () => {
  test("posts to the Messages API with the key, the API version and JSON", async () => {
    const { p, sent } = provider([reply(message([{ type: "text", text: "Hello" }]))]);
    const r = await p.ask(call());
    expect(r.text).toBe("Hello");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(ANTHROPIC_URL);
    expect(sent[0]!.headers["x-api-key"]).toBe(KEY);
    expect(sent[0]!.headers["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(sent[0]!.headers["content-type"]).toBe("application/json");
    expect(sent[0]!.headers["anthropic-beta"]).toBeUndefined();
    expect(sent[0]!.body).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 4000,
      system: "You write pub quiz questions.",
      messages: [{ role: "user", content: "Three questions about space." }],
      output_config: { effort: "low" },
    });
  });

  test("a JSON shape becomes structured output, and the answer is parsed", async () => {
    const shape = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
    const { p, sent } = provider([reply(message([{ type: "text", text: "{\"ok\":true}" }]))]);
    const r = await p.ask(call({ jsonShape: shape, maxTokens: 900 }));
    expect(r.json).toEqual({ ok: true });
    expect(sent[0]!.body.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: shape } });
    expect(sent[0]!.body.max_tokens).toBe(900);
  });

  test("web search adds the search tool (the newer one on Sonnet), with a cap on searches", () => {
    expect(requestBody(call({ model: "claude-sonnet-5-5", webSearch: true }), []).tools).toEqual([{ type: "web_search_20260209", name: "web_search", max_uses: 5 }]);
    expect(requestBody(call({ webSearch: { maxUses: 2 } }), []).tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 2 }]);
    expect(requestBody(call(), []).tools).toBeUndefined();
  });

  test("Sonnet 5.5 asks for a same-price fallback model if it declines", async () => {
    const { p, sent } = provider([reply(message([{ type: "text", text: "x" }], "end_turn", { input_tokens: 1, output_tokens: 1 }, "claude-sonnet-5-5"))]);
    await p.ask(call({ model: "claude-sonnet-5-5" }));
    expect(sent[0]!.body.fallbacks).toEqual([{ model: "claude-sonnet-5" }]);
    expect(sent[0]!.headers["anthropic-beta"]).toBe("server-side-fallback-2026-07-01");
  });
});

describe("the reply", () => {
  test("token counts: input includes cache writes and reads, searches are counted", () => {
    expect(usageOf({ usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 7, output_tokens: 3, server_tool_use: { web_search_requests: 2 } } }))
      .toEqual({ inputTokens: 22, outputTokens: 3, webSearches: 2 });
    expect(usageOf({})).toEqual({ inputTokens: 0, outputTokens: 0, webSearches: 0 });
  });

  test("with web search, the answer is the text after the last search result", () => {
    expect(answerText([
      { type: "text", text: "Let me check." },
      { type: "server_tool_use" },
      { type: "web_search_tool_result" },
      { type: "text", text: "{\"a\":" },
      { type: "text", text: "1}" },
    ])).toBe("{\"a\":1}");
    expect(answerText([{ type: "text", text: "Only text" }])).toBe("Only text");
  });

  test("a paused web search is sent back as it is and carries on; usage adds up", async () => {
    const first = message([{ type: "server_tool_use", id: "s1" }], "pause_turn", { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } }, "claude-sonnet-5-5");
    const second = message([{ type: "web_search_tool_result" }, { type: "text", text: "Done" }], "end_turn", { input_tokens: 300, output_tokens: 40, server_tool_use: { web_search_requests: 1 } }, "claude-sonnet-5-5");
    const { p, sent } = provider([reply(first), reply(second)]);
    const r = await p.ask(call({ model: "claude-sonnet-5-5", webSearch: true }));
    expect(r.text).toBe("Done");
    expect(r.usage).toEqual({ inputTokens: 400, outputTokens: 50, webSearches: 2 });
    expect(sent[1]!.body.messages).toEqual([
      { role: "user", content: "Three questions about space." },
      { role: "assistant", content: [{ type: "server_tool_use", id: "s1" }] },
    ]);
  });

  test("UI-85: the pages the searches found come back as sources, across paused turns", async () => {
    const hit = (url: string) => ({ type: "web_search_result", url, title: "t", encrypted_content: "x" });
    const first = message([{ type: "server_tool_use", id: "s1" }, { type: "web_search_tool_result", tool_use_id: "s1", content: [hit("https://en.wikipedia.org/wiki/Macarena")] }], "pause_turn", { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } }, "claude-sonnet-5-5");
    const second = message([{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }, { type: "web_search_tool_result", content: [hit("https://www.officialcharts.com/a")] }, { type: "text", text: "Done" }], "end_turn", { input_tokens: 300, output_tokens: 40 }, "claude-sonnet-5-5");
    const { p } = provider([reply(first), reply(second)]);
    const r = await p.ask(call({ model: "claude-sonnet-5-5", webSearch: true }));
    expect(r.sources).toEqual(["https://en.wikipedia.org/wiki/Macarena", "https://www.officialcharts.com/a"]);
    expect(searchedUrls([{ type: "text", text: "x" }])).toEqual([]);
    // A call without web search reports no sources at all (it can't tell).
    const plain = await provider([reply(message([{ type: "text", text: "Hi" }]))]).p.ask(call());
    expect(plain.sources).toBeUndefined();
  });

  test("a refusal, a cut-short answer and bad JSON are failures that still report what was billed", async () => {
    const shape = { type: "object", properties: {}, required: [], additionalProperties: false };
    const declined = await failure(provider([reply(message([], "refusal"))]).p.ask(call()));
    expect(declined.kind).toBe("declined");
    expect(declined.usage).toEqual({ inputTokens: 120, outputTokens: 30, webSearches: 0 });
    const cut = await failure(provider([reply(message([{ type: "text", text: "{" }], "max_tokens"))]).p.ask(call({ jsonShape: shape })));
    expect(cut.kind).toBe("bad_reply");
    expect(cut.usage?.outputTokens).toBe(30);
    const notJson = await failure(provider([reply(message([{ type: "text", text: "not json" }]))]).p.ask(call({ jsonShape: shape })));
    expect(notJson.kind).toBe("bad_reply");
    expect(notJson.usage?.inputTokens).toBe(120);
  });
});

describe("errors and retries", () => {
  test("a refused key fails at once, and the message never holds the key", async () => {
    const { p, sent } = provider([reply({ type: "error", error: { type: "authentication_error", message: `invalid x-api-key ${KEY}` } }, 401)]);
    const e = await failure(p.ask(call()));
    expect(e.kind).toBe("bad_key");
    expect(e.message).not.toContain(KEY);
    expect(sent).toHaveLength(1);
  });

  test("busy and rate-limited answers are tried again, waiting as asked (at most 10 s)", async () => {
    const { p, sent, waits } = provider([
      reply({ error: { message: "Overloaded" } }, 529),
      reply({ error: { message: "Rate limited" } }, 429, { "retry-after": "60" }),
      reply(message([{ type: "text", text: "OK" }])),
    ]);
    expect((await p.ask(call())).text).toBe("OK");
    expect(sent).toHaveLength(3);
    expect(waits).toEqual([1000, 10_000]);
  });

  test("after the retries it reports the last problem", async () => {
    const { p, sent } = provider([reply({}, 500), reply({}, 503), reply({ error: { message: "slow down" } }, 429)]);
    const e = await failure(p.ask(call()));
    expect(e.kind).toBe("rate_limited");
    expect(e.message).toContain("slow down");
    expect(sent).toHaveLength(3);
  });

  test("no retry wait runs past the call's time", async () => {
    const { p, sent } = provider([reply({}, 500), reply(message([{ type: "text", text: "late" }]))]);
    const e = await failure(p.ask(call({ timeoutMs: 500 })));
    expect(e.kind).toBe("overloaded");
    expect(sent).toHaveLength(1);
  });

  test("a 400 (for example no credit left) is not retried and says what Anthropic said", async () => {
    const { p, sent } = provider([reply({ error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }, 400)]);
    const e = await failure(p.ask(call()));
    expect(e.kind).toBe("bad_reply");
    expect(e.message).toContain("credit balance is too low");
    expect(sent).toHaveLength(1);
  });

  test("no connection is 'unreachable' (network rules or DNS), tried again", async () => {
    const { p, sent } = provider([new TypeError("fetch failed"), new TypeError("fetch failed"), new TypeError("fetch failed")]);
    const e = await failure(p.ask(call()));
    expect(e.kind).toBe("unreachable");
    expect(e.message).toContain("RELEASE.md");
    expect(sent).toHaveLength(3);
  });

  test("a timeout is not retried", async () => {
    const timeout = new Error("The operation timed out.");
    timeout.name = "TimeoutError";
    const { p, sent } = provider([timeout]);
    expect((await failure(p.ask(call()))).kind).toBe("timeout");
    expect(sent).toHaveLength(1);
  });
});
