import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_QUIZ_SETTINGS, HOLDING_PANELS, MAX_POSTERS, defaultTheme, defaultVenue, validDatetime, validateQuiz, validateTheme, validateVenue,
  type QuizFile,
} from "../../src/shared/formats.ts";

function quiz(): QuizFile {
  return {
    format: "lockin.quiz/1",
    id: "friday-classics",
    title: "Friday classics",
    updatedAt: "2026-11-20T18:00:00.000Z",
    settings: { ...DEFAULT_QUIZ_SETTINGS },
    rounds: [
      {
        id: "r-aaaa0001", title: "General knowledge",
        questions: [
          { id: "q-aaaa0001", text: "Who was the 35th US president?", note: "Accept JFK", answer: { type: "text", accepted: ["John F Kennedy", "JFK"] } },
          { id: "q-aaaa0002", text: "Capital of France?", answer: { type: "choice", options: ["Berlin", "Paris", "Rome"], correct: 1 } },
          { id: "q-aaaa0003", text: "How many sides on a hexagon?", timerSeconds: 30, answer: { type: "number", value: 6 } },
          { id: "q-aaaa0004", text: "Height of Everest in metres?", answer: { type: "closest", value: 8849, range: 100 } },
          { id: "q-aaaa0005", text: "Moon landing date?", answer: { type: "datetime", precision: "date", value: "1969-07-20", scoring: "exact" } },
          { id: "q-aaaa0006", text: "Whose face is this?", media: { kind: "image", file: "q-aaaa0006-9f3a.jpg", alt: "A face" }, answer: { type: "text", accepted: ["Ada Lovelace"] } },
        ],
      },
      {
        id: "r-aaaa0002", title: "",
        questions: [{ id: "q-aaaa0007", text: "Year of the first FA Cup final?", answer: { type: "datetime", precision: "year", value: "1872", scoring: "closest", range: 2 } }],
      },
    ],
    suddenDeath: [{ id: "q-sd000001", text: "How many pints in a gallon?", answer: { type: "closest", value: 8 } }],
  };
}

const messages = (r: { ok: boolean; problems?: { message: string }[] }) => (r.ok ? [] : r.problems!.map((p) => p.message));

describe("validateQuiz", () => {
  test("accepts a valid quiz with every answer type", () => {
    const r = validateQuiz(quiz(), { folderId: "friday-classics", mediaExists: () => true });
    expect(messages(r)).toEqual([]);
    expect(r.ok && r.quiz.rounds[0]!.questions.length).toBe(6);
  });

  test("fills missing settings with their defaults", () => {
    const q = quiz() as unknown as Record<string, unknown>;
    delete q.settings;
    const r = validateQuiz(q);
    expect(r.ok && r.quiz.settings).toEqual(DEFAULT_QUIZ_SETTINGS);
    const partial = { ...quiz(), settings: { joker: true } };
    const r2 = validateQuiz(partial);
    expect(r2.ok && r2.quiz.settings).toEqual({ ...DEFAULT_QUIZ_SETTINGS, joker: true });
  });

  test("defaults are the spec's", () => {
    expect(DEFAULT_QUIZ_SETTINGS).toEqual({
      lockMode: "question", timerSeconds: 60, noTimer: false, halftimeAfterRound: "auto", joker: false,
      maxTeams: 30, suddenDeathScope: "first", suddenDeathMax: 3, closestScoring: "closest", autoStartTimer: false, autoNextSeconds: 0, suddenDeathAutoTimer: false, lockWhenAllAnswered: false, autoStartAtPlanned: false,
    });
  });

  test("reports a question with no answer in plain English", () => {
    const q = quiz();
    (q.rounds[1]!.questions[0] as unknown as Record<string, unknown>).answer = undefined;
    q.rounds[0]!.questions[3]!.answer = { type: "text", accepted: [] };
    const r = validateQuiz(q);
    expect(r.ok).toBe(false);
    expect(messages(r)).toContain("Round 2, question 1 has no answer.");
    expect(messages(r)).toContain("Round 1, question 4 has no answer.");
    expect(!r.ok && r.problems.find((p) => p.message.startsWith("Round 2"))!.path).toBe("rounds.1.questions.0.answer");
  });

  test("reports empty text, empty rounds and no rounds", () => {
    const q = quiz();
    q.rounds[0]!.questions[1]!.text = "  ";
    q.rounds[1]!.questions = [];
    expect(messages(validateQuiz(q))).toEqual(expect.arrayContaining([
      "Round 1, question 2 has no question text.",
      "Round 2 has no questions.",
    ]));
    expect(messages(validateQuiz({ ...quiz(), rounds: [] }))).toContain("The quiz has no rounds.");
  });

  test("names an unknown answer type or media kind instead of crashing (forward compatibility)", () => {
    const q = quiz() as unknown as { rounds: { questions: Record<string, unknown>[] }[] };
    q.rounds[0]!.questions[0]!.answer = { type: "ranking", order: [] };
    q.rounds[0]!.questions[1]!.media = { kind: "smell", file: "a.smell" };
    const m = messages(validateQuiz(q));
    expect(m).toContain('Round 1, question 1 uses answer type "ranking", which this version of Lock-In cannot mark.');
    expect(m).toContain('Round 1, question 2 uses media of kind "smell", which this version of Lock-In cannot show.');
  });

  test("checks the format line, id, title and folder", () => {
    expect(messages(validateQuiz({ ...quiz(), format: "lockin.quiz/2" }))[0]).toContain('"lockin.quiz/2"');
    expect(messages(validateQuiz({ ...quiz(), id: "Bad Id" }))[0]).toContain("quiz id");
    expect(messages(validateQuiz({ ...quiz(), title: "" }))).toContain("The quiz has no title.");
    expect(messages(validateQuiz({ ...quiz(), title: "x".repeat(81) }))).toContain("The quiz title is longer than 80 characters.");
    expect(messages(validateQuiz(quiz(), { folderId: "other" }))[0]).toContain('does not match its folder "other"');
    expect(messages(validateQuiz("nope"))).toEqual(["The quiz file is not a JSON object."]);
  });

  test("checks settings ranges", () => {
    const bad = { ...quiz(), settings: { lockMode: "team", timerSeconds: 5, halftimeAfterRound: 0, joker: "yes", maxTeams: 31, suddenDeathScope: "some", suddenDeathMax: 11, closestScoring: "near" } };
    const r = validateQuiz(bad);
    expect(!r.ok && r.problems.map((p) => p.path).sort()).toEqual([
      "settings.closestScoring", "settings.halftimeAfterRound", "settings.joker", "settings.lockMode",
      "settings.maxTeams", "settings.suddenDeathMax", "settings.suddenDeathScope", "settings.timerSeconds",
    ]);
    expect(messages(validateQuiz({ ...quiz(), settings: { halftimeAfterRound: 3 } }))).toContain("Halftime is set after round 3, but the quiz has only 2 rounds.");
  });

  test("checks ids are well formed and unique", () => {
    const q = quiz();
    q.rounds[0]!.questions[1]!.id = "q-aaaa0001";
    q.rounds[1]!.id = "round2";
    const m = messages(validateQuiz(q));
    expect(m).toContain("Round 1, question 2 has the same id as another question.");
    expect(m).toContain("Round 2 has a missing or malformed id.");
  });

  test("checks answer details", () => {
    const q = quiz();
    q.rounds[0]!.questions[1]!.answer = { type: "choice", options: ["Only one"], correct: 0 };
    q.rounds[0]!.questions[2]!.answer = { type: "choice", options: ["A", "B"], correct: 2 };
    q.rounds[0]!.questions[3]!.answer = { type: "closest", value: 10, range: -1 };
    q.rounds[0]!.questions[4]!.answer = { type: "datetime", precision: "date", value: "1969-02-30", scoring: "exact" };
    const m = messages(validateQuiz(q));
    expect(m).toContain("Round 1, question 2 needs 2 to 6 options.");
    expect(m).toContain("Round 1, question 3 has no correct option picked.");
    expect(m).toContain("Round 1, question 4's range must be a number of 0 or more.");
    expect(m).toContain("Round 1, question 5's answer must be a date like 1969-07-20.");
  });

  test("sudden death allows only text, choice and closest", () => {
    const q = quiz();
    q.suddenDeath[0]!.answer = { type: "number", value: 8 };
    expect(messages(validateQuiz(q))).toContain("Sudden-death question 1 must be a typed answer, multiple choice or closest number.");
  });

  test("a missing image makes the quiz not ready; unsafe file names are refused", () => {
    expect(messages(validateQuiz(quiz(), { mediaExists: () => false }))).toContain('Round 1, question 6\'s picture "q-aaaa0006-9f3a.jpg" is missing from the quiz\'s media folder.');
    const q = quiz();
    q.rounds[0]!.questions[5]!.media = { kind: "image", file: "../../etc/passwd" };
    expect(messages(validateQuiz(q))).toContain("Round 1, question 6's picture file name is missing or not allowed.");
  });

  test("validDatetime by precision", () => {
    expect(validDatetime("year", "1969")).toBe(true);
    expect(validDatetime("year", "69a")).toBe(false);
    expect(validDatetime("date", "2024-02-29")).toBe(true);
    expect(validDatetime("date", "2023-02-29")).toBe(false);
    expect(validDatetime("time", "20:17")).toBe(true);
    expect(validDatetime("time", "24:00")).toBe(false);
  });
});

describe("validateTheme", () => {
  test("an empty theme means every default", () => {
    const r = validateTheme({ format: "lockin.theme/1" });
    expect(r.ok && r.value).toEqual(defaultTheme());
  });

  test("accepts a full theme", () => {
    const theme = {
      format: "lockin.theme/1",
      name: "The Example Arms",
      logo: "assets/logo-1a2b.svg",
      colours: { accent: "#FF7A5C" },
      countdown: "bar",
      displayBackground: { image: "assets/display-1.webp" },
      copy: { winner: { mode: "add", lines: ["{team} take the crown at {pub}!"] } },
    };
    const r = validateTheme(theme);
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.colours).toEqual({ accent: "#ff7a5c" });
    expect(r.ok && r.value.countdown).toBe("bar");
    expect(r.ok && r.value.copy.winner!.lines).toHaveLength(1);
  });

  test("an older theme still loads: its extra colours, fonts and background colour are ignored", () => {
    const r = validateTheme({
      format: "lockin.theme/1",
      colours: { background: "#101820", text: "#F2F2F2", accent: "#ff7a5c", accent2: null },
      fonts: { display: { bundled: "bebas-neue" }, body: { file: "assets/body-9c.woff2" } },
      displayBackground: { colour: "#223344" },
    });
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.colours).toEqual({ accent: "#ff7a5c" });
    expect(r.ok && r.value.displayBackground).toBeNull();
    expect(r.ok && "fonts" in r.value).toBe(false);
  });

  test("reports bad fields in plain English", () => {
    const r = validateTheme({
      format: "lockin.theme/1",
      name: "",
      logo: "../logo.png",
      colours: { accent: "red" },
      countdown: "sundial",
      displayBackground: { image: "assets/x.gif" },
      copy: { winner: { mode: "swap", lines: [] }, "Bad Key": { mode: "add", lines: ["x"] } },
    });
    expect(messages(r).sort()).toEqual([
      '"Bad Key" is not a copy pool name.',
      'The "winner" lines must say whether they replace or add to the default lines.',
      "The countdown style must be number, ring, bar, dashed or flip.",
      "The display background picture must be a JPEG, PNG or WebP file in the theme's assets folder.",
      "The logo must be a PNG, SVG or JPEG file in the theme's assets folder.",
      "The main colour must be a colour code like #1a2b3c.",
      "The venue name must be 1 to 60 characters.",
    ].sort());
  });

  test("rejects a wrong format or non-object", () => {
    expect(validateTheme({ format: "other" }).ok).toBe(false);
    expect(validateTheme([]).ok).toBe(false);
  });
});

describe("validateVenue", () => {
  test("checkAutoMarked (UI-71): on by default, a boolean, anything else is a problem", () => {
    const def = validateVenue({ format: "lockin.venue/1" });
    expect(def.ok && def.value.checkAutoMarked).toBe(true);
    const off = validateVenue({ format: "lockin.venue/1", checkAutoMarked: false });
    expect(off.ok && off.value.checkAutoMarked).toBe(false);
    const bad = validateVenue({ format: "lockin.venue/1", checkAutoMarked: "no" });
    expect(!bad.ok && bad.problems.map((p) => p.path)).toContain("checkAutoMarked");
  });

  test("an empty venue file means every default", () => {
    const r = validateVenue({ format: "lockin.venue/1" });
    expect(r.ok && r.value).toEqual(defaultVenue());
    expect(defaultVenue().holding).toEqual({ minutesBefore: 30, panels: [...HOLDING_PANELS], panelSeconds: 12, posters: [], atHalftime: false });
  });

  test("accepts prizes and panels; unknown and repeated panels are dropped", () => {
    const r = validateVenue({
      format: "lockin.venue/1",
      prizes: [{ place: 1, text: "A round of drinks" }, { place: 2, text: "Bar snacks" }],
      holding: { minutesBefore: 45, panels: ["join", "laser-show", "countdown", "join"] },
    });
    expect(r.ok && r.value.prizes).toHaveLength(2);
    expect(r.ok && r.value.holding).toEqual({ minutesBefore: 45, panels: ["join", "countdown"], panelSeconds: 12, posters: [], atHalftime: false });
  });

  test("up to three posters, in order; a list wins over an old single poster", () => {
    expect(MAX_POSTERS).toBe(3);
    // Venue settings in the console keeps its own copy of the limit.
    const brand = readFileSync(join(import.meta.dir, "../../public/host/brand/brand.js"), "utf8");
    expect(/export const MAX_POSTERS = (\d+);/.exec(brand)?.[1]).toBe(String(MAX_POSTERS));
    const three = ["assets/poster-a.jpg", "assets/poster-b.png", "assets/poster-c.webp"];
    const r = validateVenue({ format: "lockin.venue/1", holding: { posters: three, poster: "assets/poster-old.jpg" } });
    expect(r.ok && r.value.holding.posters).toEqual(three);
    // A repeat is dropped rather than refused.
    expect(validateVenue({ format: "lockin.venue/1", holding: { posters: ["assets/poster-a.jpg", "assets/poster-a.jpg"] } })).toMatchObject({ ok: true, value: { holding: { posters: ["assets/poster-a.jpg"] } } });
    expect(messages(validateVenue({ format: "lockin.venue/1", holding: { posters: [...three, "assets/poster-d.jpg"] } }))).toEqual(["A venue can have up to 3 posters."]);
    expect(messages(validateVenue({ format: "lockin.venue/1", holding: { posters: "assets/poster-a.jpg" } }))).toEqual(["The posters must be a list."]);
    expect(messages(validateVenue({ format: "lockin.venue/1", holding: { posters: ["assets/poster-a.jpg", "../x.gif"] } }))).toEqual(["A poster must be a JPEG, PNG or WebP picture in the theme's assets folder."]);
  });

  test("old venue files keep their animation panel as the poster panel (UI-22)", () => {
    const r = validateVenue({ format: "lockin.venue/1", holding: { panels: ["animation", "join"] } });
    expect(r.ok && r.value.holding.panels).toEqual(["poster", "join"]);
  });

  test("panel seconds and an old single poster, read as a list of one (UI-23, UI-22)", () => {
    const r = validateVenue({ format: "lockin.venue/1", holding: { panelSeconds: 20, poster: "assets/poster-abc.jpg" } });
    expect(r.ok && r.value.holding.panelSeconds).toBe(20);
    expect(r.ok && r.value.holding.posters).toEqual(["assets/poster-abc.jpg"]);
    expect(r.ok && "poster" in r.value.holding).toBe(false);
    expect(validateVenue({ format: "lockin.venue/1", holding: { poster: null } })).toMatchObject({ ok: true, value: { holding: { posters: [] } } });
    expect(messages(validateVenue({ format: "lockin.venue/1", holding: { panelSeconds: 3, poster: "../x.gif" } }))).toEqual([
      "Each holding page panel must show for 5 to 60 seconds.",
      "The poster must be a JPEG, PNG or WebP picture in the theme's assets folder.",
    ]);
  });

  test("panels at halftime: off unless set, on or off only (H-17 halftime)", () => {
    const off = validateVenue({ format: "lockin.venue/1", holding: {} });
    expect(off.ok && off.value.holding.atHalftime).toBe(false);
    const on = validateVenue({ format: "lockin.venue/1", holding: { atHalftime: true } });
    expect(on.ok && on.value.holding.atHalftime).toBe(true);
    expect(messages(validateVenue({ format: "lockin.venue/1", holding: { atHalftime: "yes" } }))).toEqual(['"Show the panels at halftime" must be on or off.']);
  });

  test("reports bad prizes and minutes", () => {
    const r = validateVenue({ format: "lockin.venue/1", prizes: [{ place: 0, text: "x" }, { place: 2, text: "" }], holding: { minutesBefore: 500 } });
    expect(messages(r)).toEqual([
      "Prize 1 needs a place of 1 or more.",
      "The prize for place 2 must be 1 to 80 characters.",
      "The holding page must start 0 to 120 minutes before the quiz.",
    ]);
  });

  test("a prize can name an uploaded prize picture (UI-47)", () => {
    const ok = validateVenue({ format: "lockin.venue/1", prizes: [{ place: 1, text: "A cake", image: "assets/prize-0123456789.webp" }, { place: 2, text: "Chips", image: null }] });
    expect(ok.ok && ok.value.prizes).toEqual([{ place: 1, text: "A cake", image: "assets/prize-0123456789.webp" }, { place: 2, text: "Chips" }]);
    for (const image of ["assets/poster-0123456789.jpg", "assets/prize-0123456789.gif", "../prize-0123456789.png", 3]) {
      expect(messages(validateVenue({ format: "lockin.venue/1", prizes: [{ place: 1, text: "A cake", image }] }))).toEqual(["The picture for place 1 is not an uploaded prize picture."]);
    }
  });

  test("afterWinner: timer 15 s by default; host mode and 5..120 seconds", () => {
    expect(defaultVenue().afterWinner).toEqual({ mode: "timer", seconds: 15 });
    const ok = validateVenue({ format: "lockin.venue/1", afterWinner: { mode: "host", seconds: 30 } });
    expect(ok.ok && ok.value.afterWinner).toEqual({ mode: "host", seconds: 30 });
    expect(messages(validateVenue({ format: "lockin.venue/1", afterWinner: { mode: "later", seconds: 4 } }))).toEqual([
      "After the winner, the standings show on a timer or when the host presses Next.",
      "The winner screen must show for 5 to 120 seconds.",
    ]);
  });

  test("quizDefaults (UI-33): 6 rounds of 5 and the quiz defaults; checked like a quiz's settings", () => {
    expect(defaultVenue().quizDefaults).toEqual({ rounds: 6, questionsPerRound: 5, settings: DEFAULT_QUIZ_SETTINGS });
    const ok = validateVenue({ format: "lockin.venue/1", quizDefaults: { rounds: 8, questionsPerRound: 10, settings: { timerSeconds: 45, joker: true } } });
    expect(ok.ok && ok.value.quizDefaults).toEqual({ rounds: 8, questionsPerRound: 10, settings: { ...DEFAULT_QUIZ_SETTINGS, timerSeconds: 45, joker: true } });
    const bad = validateVenue({ format: "lockin.venue/1", quizDefaults: { rounds: 0, questionsPerRound: 31, settings: { timerSeconds: 5 } } });
    expect(bad.ok ? [] : bad.problems.map((p) => p.path)).toEqual(["quizDefaults.rounds", "quizDefaults.questionsPerRound", "quizDefaults.settings.timerSeconds"]);
    expect(messages(validateVenue({ format: "lockin.venue/1", quizDefaults: { rounds: 4, settings: { halftimeAfterRound: 4 } } }))).toEqual([
      "Halftime is set after round 4, but a new quiz starts with 4 rounds.",
    ]);
  });
});
