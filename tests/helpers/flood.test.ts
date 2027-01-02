import { afterAll, describe, expect, test } from "bun:test";
import { connectClient } from "./client.ts";
import { answersAllowed, waitForCutOff } from "./flood.ts";

// A stand-in server: sends the phone the `bye` it asks for, after the delay it asks for.
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req, s) => (s.upgrade(req, { data: undefined }) ? undefined : new Response(null, { status: 400 })),
  websocket: {
    message(ws, raw) {
      const { delayMs, reason } = JSON.parse(String(raw)) as { delayMs: number; reason: string };
      setTimeout(() => ws.send(JSON.stringify({ t: "bye", reason })), delayMs);
    },
  },
});
afterAll(() => server.stop(true));

const phone = () => connectClient({ wsUrl: `ws://127.0.0.1:${server.port}/` });

describe("answersAllowed", () => {
  test.each([
    [0, 20],
    [199, 20],
    [200, 21],
    [500, 22],
    [600, 23],
    [2000, 30],
  ])("AC5 a flood of %d ms is allowed %d answers", (ms, answers) => {
    expect(answersAllowed(ms)).toBe(answers);
  });

  test("AC7 40 answers in a tenth of a second are more than allowed", () => {
    expect(answersAllowed(100)).toBeLessThan(40);
  });
});

describe("waitForCutOff", () => {
  test("AC6 waits for a cut-off that is still on its way, and says when it arrived", async () => {
    const c = await phone();
    const sent = performance.now();
    c.send({ delayMs: 300, reason: "protocol" });
    const at = await waitForCutOff(c);
    expect(at - sent).toBeGreaterThanOrEqual(290);
    expect(at).toBeLessThanOrEqual(performance.now());
    c.close();
  });

  test("AC6 fails after 5 seconds when the phone is never cut off", async () => {
    const c = await phone();
    const from = performance.now();
    await expect(waitForCutOff(c)).rejects.toThrow('timed out waiting for "bye"');
    expect(performance.now() - from).toBeGreaterThanOrEqual(4990);
    expect(performance.now() - from).toBeLessThan(6000);
    c.close();
  }, 10_000);

  test("AC6 fails when the phone is closed for something other than flooding", async () => {
    const c = await phone();
    c.send({ delayMs: 0, reason: "signed_out" });
    await expect(waitForCutOff(c)).rejects.toThrow('closed for "signed_out"');
    c.close();
  });
});
