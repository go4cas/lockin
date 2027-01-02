// What an answer flood test holds the server to (SA-04): the most answers its own limits
// allow in the time taken, and a bounded wait for the flooding phone to be cut off.

import { ANSWERS_PER_SECOND, ANSWER_BURST } from "../../src/server/ws.ts";
import type { TestClient } from "./client.ts";

/**
 * The most answers a team can have accepted in `ms` milliseconds: the burst, plus what has
 * refilled since. Time the flood from before its first send, so it is never less than the
 * server's own.
 */
export function answersAllowed(ms: number): number {
  return Math.floor(ANSWER_BURST + (ANSWERS_PER_SECOND * ms) / 1000);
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
