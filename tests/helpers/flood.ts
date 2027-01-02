// What an answer flood test holds the server to (SA-04): the most answers its own limits
// allow in the time taken, and a bounded wait for the flooding phone to be cut off.

import { ANSWERS_PER_SECOND, ANSWER_BURST } from "../../src/server/ws.ts";
import type { ServerMsg } from "../../src/shared/protocol.ts";
import type { TestClient } from "./client.ts";

/**
 * The most answers a team can have accepted in `ms` milliseconds: the burst, plus what has
 * refilled since.
 */
export function answersAllowed(ms: number): number {
  return Math.floor(ANSWER_BURST + (ANSWERS_PER_SECOND * ms) / 1000);
}

/**
 * Counts the answers a phone gets accepted from now on, and holds each one to what the
 * limits allow by the time its reply arrived, so a late cut-off earns the flood nothing.
 * Call it before the first send: the time measured is then never less than the server's own.
 */
export function watchAnswers(phone: Pick<TestClient, "ws">, now = () => performance.now()) {
  const from = now();
  let accepted = 0;
  let overLimit: { accepted: number; ms: number } | null = null;
  phone.ws.addEventListener("message", (e) => {
    const msg = JSON.parse(String(e.data)) as ServerMsg;
    if (msg.t !== "ack" || !msg.ok) return;
    accepted++;
    const ms = now() - from;
    if (accepted > answersAllowed(ms)) overLimit ??= { accepted, ms };
  });
  return {
    /** Answers accepted so far. */
    accepted: () => accepted,
    /** The first accepted answer that was more than the limits allowed at that moment, or null. */
    overLimit: () => overLimit,
  };
}

/**
 * Waits for the server to cut a flooding phone off, and returns when that arrived
 * (`performance.now()`). Rejects if it hasn't within `timeoutMs`, or if the phone was
 * closed for another reason.
 */
export async function waitForCutOff(phone: Pick<TestClient, "next">, timeoutMs = 5000): Promise<number> {
  const { reason } = await phone.next("bye", timeoutMs);
  if (reason !== "protocol") throw new Error(`the phone was closed for "${reason}", not for flooding`);
  return performance.now();
}
