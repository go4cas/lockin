// B3 browser helpers that have no DOM: readiness labels, problem grouping, image sizing.
import { describe, expect, test } from "bun:test";
import { ApiError, groupProblems, isOffline, lastRunLabel, localDate, plannedLabel, readinessLabel, whenGroup } from "../../public/host/build/api.js";
import { fitSize } from "../../public/host/build/image.js";

describe("readinessLabel", () => {
  test("ready, question problems, other problems", () => {
    expect(readinessLabel(true, [])).toBe("Ready");
    const q = (path: string) => ({ path, message: "x" });
    expect(readinessLabel(false, [q("rounds.0.questions.0.text"), q("rounds.0.questions.0.answer"), q("suddenDeath.1.answer")])).toBe("2 questions need work");
    expect(readinessLabel(false, [q("rounds.0.questions.3.answer")])).toBe("1 question needs work");
    expect(readinessLabel(false, [q("format")])).toBe("1 thing to fix");
    expect(readinessLabel(false, [q("rounds.2.questions"), q("rounds.0.questions.0.text")])).toBe("2 things to fix");
  });
});

describe("groupProblems", () => {
  test("a question with no text and no answer becomes one 'still empty' line", () => {
    expect(groupProblems([
      { path: "rounds.0.questions.0.text", message: "Round 1, question 1 has no question text." },
      { path: "rounds.0.questions.0.answer", message: "Round 1, question 1 has no answer." },
      { path: "rounds.0.questions.1.answer", message: "Round 1, question 2 has no answer." },
      { path: "rounds.0.questions.2.text", message: "Round 1, question 3 has no question text." },
    ])).toEqual([
      { path: "rounds.0.questions.0.text", message: "Round 1, question 1 is still empty." },
      { path: "rounds.0.questions.1.answer", message: "Round 1, question 2 has no answer." },
      { path: "rounds.0.questions.2.text", message: "Round 1, question 3 has no question text." },
    ]);
  });
});

describe("fitSize (H-03: at most 1920 x 1080, never upscaled)", () => {
  test("sizes", () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 1440, h: 1080 });
    expect(fitSize(3840, 1080)).toEqual({ w: 1920, h: 540 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
    expect(fitSize(1080, 1920)).toEqual({ w: 608, h: 1080 });
  });
});

describe("isOffline (autosave retry, code review LI-019)", () => {
  test("the retry follows the error code, not the English message", () => {
    expect(isOffline(new ApiError(0, "offline", "Can't reach the server."))).toBe(true);
    expect(isOffline(new ApiError(0, "offline", "Any other wording at all"))).toBe(true);
    expect(isOffline(new ApiError(500, "server_error", "Can't reach the server."))).toBe(false);
    expect(isOffline(new Error("Can't reach the server."))).toBe(false);
  });
});

describe("quiz dates in the library (Cas, 2026-11-29)", () => {
  const now = new Date(2026, 10, 29, 21, 30);   // Sun 29 Nov 2026, local time

  test("localDate is the local calendar day", () => {
    expect(localDate(now)).toBe("2026-11-29");
    expect(localDate(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
  });

  test("Upcoming is today or later; Past is a gone date, or no date but run before", () => {
    const today = "2026-11-29";
    expect(whenGroup({ date: "2026-11-29", lastRun: null }, today)).toBe("upcoming");
    expect(whenGroup({ date: "2026-12-05", lastRun: 1 }, today)).toBe("upcoming");
    expect(whenGroup({ date: "2026-11-28", lastRun: null }, today)).toBe("past");
    expect(whenGroup({ date: null, lastRun: 1 }, today)).toBe("past");
    expect(whenGroup({ date: null, lastRun: null }, today)).toBeNull();
  });

  test("labels", () => {
    expect(plannedLabel("2026-11-29", now)).toBe("Today");
    expect(plannedLabel("2026-11-30", now)).toBe("Tomorrow");
    expect(plannedLabel("2026-12-04", now)).toContain("4");
    expect(plannedLabel("2027-01-08", now)).toContain("2027");
    expect(lastRunLabel(new Date(2026, 10, 29, 20).getTime(), now)).toBe("Today");
    expect(lastRunLabel(new Date(2026, 10, 28, 20).getTime(), now)).toBe("Yesterday");
    expect(lastRunLabel(new Date(2025, 10, 20, 20).getTime(), now)).toContain("2025");
  });
});
