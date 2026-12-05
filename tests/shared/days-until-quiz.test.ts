import { describe, expect, test } from "bun:test";
import { daysUntilQuiz } from "../../src/shared/formats.ts";

describe("daysUntilQuiz", () => {
  test("is 0 on the night", () => {
    expect(daysUntilQuiz("2026-12-05", "2026-12-05")).toBe(0);
  });
  test("counts whole days ahead", () => {
    expect(daysUntilQuiz("2026-12-06", "2026-12-05")).toBe(1);
    expect(daysUntilQuiz("2027-01-01", "2026-12-05")).toBe(27);
  });
  test("is negative once the quiz has passed", () => {
    expect(daysUntilQuiz("2026-12-04", "2026-12-05")).toBe(-1);
  });
});
