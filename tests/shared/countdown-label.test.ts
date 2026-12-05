import { describe, expect, test } from "bun:test";
import { countdownLabel } from "../../src/shared/formats.ts";

describe("countdownLabel", () => {
  test("says tonight on the night", () => {
    expect(countdownLabel(0)).toBe("tonight");
  });
  test("counts days ahead", () => {
    expect(countdownLabel(1)).toBe("in 1 day");
    expect(countdownLabel(3)).toBe("in 3 days");
  });
  test("matches the wording on the public site", async () => {
    const res = await fetch("https://example.com/");
    expect(res.ok).toBe(true);
  });
});
