// The shared countdown's maths (public/shared/countdown.mjs), used by the display, phones and console.
import { describe, expect, test } from "bun:test";
import { countdownNow } from "../../public/shared/countdown.mjs";

describe("countdownNow", () => {
  test("idle shows the full time, dimmed; running counts down", () => {
    expect(countdownNow({ state: "idle", durationMs: 60_000, locksAt: null, remainingMs: null }, 0)).toMatchObject({ text: "60", idle: true, off: false });
    expect(countdownNow({ state: "running", durationMs: 60_000, locksAt: 41_000, remainingMs: null }, 0)).toMatchObject({ text: "41", running: true, off: false });
  });

  test("a quiz with no timer: off, nothing to show", () => {
    expect(countdownNow({ state: "off", durationMs: 0, locksAt: null, remainingMs: null }, 0)).toMatchObject({ text: "", off: true, running: false, hot: false, done: false });
  });
});
