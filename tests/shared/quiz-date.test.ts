import { describe, expect, test } from "bun:test";
import { isQuizDate } from "../../src/shared/formats.ts";

describe("isQuizDate", () => {
  test("accepts a real date", () => {
    expect(isQuizDate("2026-12-05")).toBe(true);
    expect(isQuizDate("2028-02-29")).toBe(true);
  });
  test("rejects dates that don't exist", () => {
    expect(isQuizDate("2026-02-29")).toBe(false);
    expect(isQuizDate("2026-13-01")).toBe(false);
    expect(isQuizDate("2026-04-31")).toBe(false);
  });
  test("rejects other shapes and years before 2000", () => {
    expect(isQuizDate("2026-12-5")).toBe(false);
    expect(isQuizDate("05/12/2026")).toBe(false);
    expect(isQuizDate("1999-12-31")).toBe(false);
    expect(isQuizDate(20261205)).toBe(false);
  });
});
