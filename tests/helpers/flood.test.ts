import { afterAll, describe, expect, test } from "bun:test";
import { connectClient } from "./client.ts";
import { answersAllowed, waitForCutOff, watchAnswers } from "./flood.ts";

// A stand-in server: sends the phone the answer replies it asks for, or the `bye` it asks
// for after the delay it asks for.
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req, s) => (s.upgrade(req, { data: undefined }) ? undefined : new Response(null, { status: 400 })),
  websocket: {
    message(ws, raw) {
      const { delayMs, reason, replies } = JSON.parse(String(raw)) as { delayMs: number; reason: string; replies?: boolean[] };
      if (replies) {
        replies.forEach((ok, id) => ws.send(JSON.stringify({ t: "ack", id, ok })));
        ws.send(JSON.stringify({ t: "pong", c: 0, s: 0 }));   // marks the end of the replies
        return;
      }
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

describe("watchAnswers", () => {
  /** Has the stand-in send one reply per entry (accepted or refused), and waits for them all. */
  async function reply(c: Awaited<ReturnType<typeof phone>>, replies: boolean[]) {
    c.send({ replies });
    await c.next("pong");
  }

  test("AC5 counts the answers accepted from the start, not earlier or refused ones", async () => {
    const c = await phone();
    await reply(c, [true]);   // such as the reply to joining
    const answers = watchAnswers(c, () => 0);
    await reply(c, [...Array<boolean>(20).fill(true), ...Array<boolean>(30).fill(false)]);
    expect(answers.accepted()).toBe(20);
    expect(answers.overLimit()).toBeNull();
    c.close();
  });

  test("AC5 allows the answers that arrive after a half-second pause", async () => {
    const c = await phone();
    let ms = 0;
    const answers = watchAnswers(c, () => ms);
    await reply(c, Array<boolean>(20).fill(true));
    ms = 500;
    await reply(c, [true, true]);
    expect(answers.accepted()).toBe(22);
    expect(answers.overLimit()).toBeNull();
    c.close();
  });

  test("AC7 40 early answers still fail when the cut-off arrives seconds later", async () => {
    const c = await phone();
    let ms = 0;
    const answers = watchAnswers(c, () => ms);
    ms = 100;
    await reply(c, Array<boolean>(40).fill(true));
    ms = 4100;   // by now 40 would be allowed, had they not all arrived at 100 ms
    c.send({ delayMs: 0, reason: "protocol" });
    await waitForCutOff(c);
    expect(answers.overLimit()).toEqual({ accepted: 21, ms: 100 });
    c.close();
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
