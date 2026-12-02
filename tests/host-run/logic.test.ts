// B5: the Run night console's pure helpers, checked against every host view fixture (TECH-SPEC 13.2).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  acceptedList, autoStartNote, agoText, answerValueText, can, displayStatus, pairedDisplayLine, cleanPrizes, clockText, displayNow, endAction, ordinal, pickMarkingQuestion,
  HIDE_ANSWERS_KEY, moveMark, plannedFromInput, pointsNote, primaryAction, refNote, sortGroups, steps, timerLeft, topTitle, pickOpenQuiz,
} from "../../public/host/run/logic.js";
import { COMMAND_NAMES, PHASES, type CommandName, type HostView } from "../../src/shared/protocol.ts";
import { NOW, marking, textGroups, timer } from "../fixtures/views/_data.ts";
import { loadFixtures } from "../fixtures/views/index.ts";

const fixtures = await loadFixtures();
const host = [...fixtures].filter(([name]) => name.startsWith("host/")) as [string, HostView][];
const view = (name: string) => structuredClone(fixtures.get(`host/${name}`)) as HostView;

describe("every host fixture", () => {
  test("there is a host fixture for every phase", () => {
    expect(new Set(host.map(([, v]) => v.phase))).toEqual(new Set(PHASES));
  });

  for (const [name, v] of host) {
    test(`${name}: title, display line and steps render without throwing`, () => {
      expect(topTitle(v).title.length).toBeGreaterThan(0);
      expect(typeof displayNow(v)).toBe("string");
      expect(Array.isArray(steps(v))).toBe(true);
    });

    test(`${name}: the next-step button only offers a command the server allows`, () => {
      const a = primaryAction(v);
      if (a) {
        expect(COMMAND_NAMES).toContain(a.name);
        const shownBlocked = (v.phase === "marking" && a.name === "reveal.start") || (v.phase === "lobby" && v.teams.length === 0);
        if (!shownBlocked) expect(v.can[a.name]).toBe(true);
        expect(a.label.length).toBeGreaterThan(0);
      }
    });
  }
});

describe("primaryAction picks the obvious next step", () => {
  const expected: Record<string, CommandName | null> = {
    idle: null, lobby: "quiz.start", round_intro: "round.start", asking: "lock", "asking-round": "lock",
    reveal: "reveal.next", leaderboard: "round.next", "leaderboard-30": "round.next", "leaderboard-last": "sd.start",
    halftime: "round.next", sudden_death: "sd.reveal", ended: "final.show",
  };
  for (const [name, cmd] of Object.entries(expected)) {
    test(`${name} -> ${cmd}`, () => expect(primaryAction(view(name))?.name ?? null).toBe(cmd));
  }

  test("lobby with no teams shows Start the quiz, blocked, with a hint (UI-70)", () => {
    const v = { ...view("lobby"), teams: [], can: { ...view("lobby").can, "quiz.start": false } };
    expect(primaryAction(v)).toMatchObject({ name: "quiz.start", label: "Start the quiz", hint: "You can start once the first team joins." });
  });

  test("marking with answers left shows Reveal, blocked, with the count", () => {
    const a = primaryAction(view("marking"));
    expect(a?.name).toBe("reveal.start");
    expect(a?.hint).toBe("2 answers left to mark before the reveal.");
    expect(can(view("marking"), "reveal.start")).toBe(false);
  });

  test("per-question: a locked question with more to come offers the next question", () => {
    const v = view("asking");
    v.can = { "question.next": true, "mark.group": true };
    expect(primaryAction(v)).toMatchObject({ name: "question.next", label: "Show question 3" });
  });

  test("per-round: after the last question, the round timer comes before lock", () => {
    const v = view("asking-round");
    v.can = { "timer.start": true, lock: true };
    expect(primaryAction(v)).toMatchObject({ name: "timer.start", label: "Start the round timer" });
  });

  test("every question locked: Finish the round wins", () => {
    const v = view("asking");
    v.can = { "round.finish": true, "question.next": false };
    expect(primaryAction(v)?.name).toBe("round.finish");
  });

  test("reveal of the last answer leads to the leaderboard", () => {
    const v = view("reveal");
    v.reveal!.question.number = 5;
    expect(primaryAction(v)?.label).toBe("Show the leaderboard");
  });

  test("leaderboard after the halftime round offers halftime", () => {
    expect(primaryAction(view("leaderboard"))?.label).toBe("Go to halftime");
  });

  test("nothing allowed: no button", () => {
    const v = view("lobby");
    v.can = {};
    expect(primaryAction(v)).toBeNull();
  });
});

describe("after the winner (venue setting, B6)", () => {
  test("timer mode: the button skips the wait and says when the display moves on", () => {
    const v = view("ended");
    v.finalStandingsAt = NOW + 12_000;
    v.can = { ...v.can, "final.show": true };
    expect(primaryAction(v, NOW)).toMatchObject({ name: "final.show", label: "Show the final standings", hint: "The display moves on by itself in 12 s." });
    expect(displayNow(v)).not.toBe("The final standings.");
  });

  test("host mode: no countdown, the host moves on", () => {
    const v = view("ended");
    v.finalStandingsAt = null;
    v.can = { ...v.can, "final.show": true };
    expect(primaryAction(v, NOW)?.hint).toBe("The winner is on the display. Move on when the room is ready.");
  });

  test("once the standings show, the next step is closing the night", () => {
    const v = view("ended");
    v.can = { ...v.can, "final.show": false };
    expect(primaryAction(v, NOW)?.name).toBe("night.close");
    expect(displayNow(v)).toBe("The final standings.");
  });
});

describe("standings movement", () => {
  test("up, down, same, and nothing after the first round", () => {
    expect(moveMark({ position: 1, prevPosition: 3 })).toEqual({ text: "▲2", cls: "up", label: "Up 2 places" });
    expect(moveMark({ position: 4, prevPosition: 3 })).toEqual({ text: "▼1", cls: "down", label: "Down 1 place" });
    expect(moveMark({ position: 2, prevPosition: 2 }).text).toBe("–");
    expect(moveMark({ position: 2, prevPosition: null }).text).toBe("");
    expect(moveMark(undefined).text).toBe("");
  });
});

describe("ending the quiz", () => {
  test("early from the middle of the night, with confirmation", () => {
    expect(endAction(view("halftime"))).toMatchObject({ name: "quiz.end", args: { early: true }, confirm: true });
  });
  test("normal after the last round's leaderboard", () => {
    const v = view("leaderboard-last");
    v.can["quiz.end"] = true;
    expect(endAction(v)).toMatchObject({ args: {}, label: "End the quiz" });
  });
  test("not offered when the server does not allow it", () => {
    expect(endAction(view("leaderboard-last"))).toBeNull();
    expect(endAction(view("lobby"))).toBeNull();
  });
});

describe("marking helpers", () => {
  test("pending groups first, the Ref's likely-right ones first (H-38), then nearest match first", () => {
    expect(sortGroups(textGroups()).map((g) => g.key)).toEqual(["mac", "fleetwod mac", "fleetwood mac"]);
    const noRef = textGroups().map((g) => ({ ...g, likely: null }));
    expect(sortGroups(noRef).map((g) => g.key)).toEqual(["fleetwod mac", "mac", "fleetwood mac"]);
    // A likely-right badge on a group that is already marked doesn't lift it above pending ones.
    const marked = textGroups().map((g) => (g.key === "mac" ? { ...g, mark: "wrong" as const } : g));
    expect(sortGroups(marked).map((g) => g.key)).toEqual(["fleetwod mac", "fleetwood mac", "mac"]);
  });
  test("the Ref's line under the marking hint (H-38)", () => {
    const [m] = marking(6, 1, "checking");
    expect(refNote(m)).toBe("The Ref is looking at these answers…");
    expect(refNote(marking(6, 1, "done")[0])).toBe("The Ref thinks 1 answer is likely right. You decide.");
    expect(refNote(marking(6, 1, null)[0])).toBe("");
    const none = { ...marking(6, 1, "done")[0]!, groups: textGroups().map((g) => ({ ...g, likely: null })) };
    expect(refNote(none)).toBe("The Ref found nothing likely right here.");
    const allMarked = { ...m!, ref: "done" as const, groups: textGroups().map((g) => ({ ...g, mark: "correct" as const })) };
    expect(refNote(allMarked)).toBe("");
  });
  test("the first question with pending answers opens first, and the host's pick sticks", () => {
    const qs = view("marking").marking!.questions;
    expect(pickMarkingQuestion(qs, null)).toBe(qs[0]!.question.id);
    expect(pickMarkingQuestion(qs, qs[3]!.question.id)).toBe(qs[3]!.question.id);
    expect(pickMarkingQuestion(qs, "gone")).toBe(qs[0]!.question.id);
    expect(pickMarkingQuestion([], null)).toBeNull();
  });
  test("accepted answers list for text, the answer text otherwise", () => {
    const q = view("asking").current!;
    expect(acceptedList(q)).toEqual(["A. Aretha Franklin"]);
    expect(acceptedList(view("marking").marking!.questions[0]!.question)).toEqual(["Fleetwood Mac"]);
  });
});

describe("steps line", () => {
  test("per-question asking", () => {
    expect(steps(view("asking")).map((s) => `${s.label}:${s.state}`)).toEqual([
      "Q1 locked:done", "Q2 timer running:now", "Q3:todo", "Q4:todo", "Q5:todo", "Mark:todo", "Reveal:todo", "Leaderboard:todo", "Halftime:todo",
    ]);
  });
  test("reveal marks the answer on screen", () => {
    expect(steps(view("reveal")).slice(0, 3).map((s) => `${s.label}:${s.state}`)).toEqual(["Q1:done", "Q2 answer:now", "Q3:todo"]);
  });
});

describe("timer and time helpers", () => {
  test("running, paused, idle and done", () => {
    expect(timerLeft(timer.running(60, 42), NOW)).toBe(42_000);
    expect(timerLeft(timer.paused(300, 140), NOW)).toBe(140_000);
    expect(timerLeft(timer.idle(60), NOW)).toBe(60_000);
    expect(timerLeft(timer.done(), NOW)).toBe(0);
    expect(timerLeft(timer.running(60, 1), NOW + 5000)).toBe(0);
  });
  test("clock text", () => {
    expect(clockText(42_000)).toBe("0:42");
    expect(clockText(140_000)).toBe("2:20");
    expect(clockText(400)).toBe("0:01");
    expect(clockText(0)).toBe("0:00");
  });
  test("planned start from a time input", () => {
    const now = new Date(2026, 10, 20, 18, 0).getTime();
    expect(plannedFromInput("19:30", now)).toBe(new Date(2026, 10, 20, 19, 30).getTime());
    expect(plannedFromInput("17:30", now)).toBe(new Date(2026, 10, 20, 17, 30).getTime());   // just past: still tonight
    expect(plannedFromInput("09:00", now)).toBe(new Date(2026, 10, 21, 9, 0).getTime());     // long past: tomorrow
    expect(plannedFromInput("25:00", now)).toBeNull();
    expect(plannedFromInput("soon", now)).toBeNull();
  });
  test("ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  });
});

describe("prizes and answers", () => {
  test("blank prize rows drop out and places renumber", () => {
    expect(cleanPrizes([{ text: " Bar tab " }, { text: "" }, { text: "Chips" }])).toEqual([{ place: 1, text: "Bar tab" }, { place: 2, text: "Chips" }]);
    expect(cleanPrizes([{ text: "x".repeat(100) }])[0]!.text.length).toBe(80);
    // A picture stays with its prize (UI-47); a blank prize drops its picture too.
    expect(cleanPrizes([{ text: "", image: "assets/prize-aaaaaa.png" }, { text: "Cake", image: "assets/prize-bbbbbb.jpg" }, { text: "Chips", image: null }]))
      .toEqual([{ place: 1, text: "Cake", image: "assets/prize-bbbbbb.jpg" }, { place: 2, text: "Chips" }]);
  });
  test("answer text from the history API", () => {
    expect(answerValueText(null)).toBe("no answer");
    expect(answerValueText("Paris")).toBe("Paris");
    expect(answerValueText({ display: "B. Paris" })).toBe("B. Paris");
  });
});

describe("console code", () => {
  const dir = join(import.meta.dir, "../../public/host/run");
  const files = ["app.js", "asking.js", "clip.js", "deadlock.js", "lobby.js", "logic.js", "marking.js", "pairing.js", "results.js", "state.js", "teams.js", "ui.js", "paper.js"];
  const code = files.map((f) => readFileSync(join(dir, f), "utf8")).join("\n");

  test("every command it sends is a real command", () => {
    const used = new Set([...code.matchAll(/(?:send|cmdButton|enabled|can)\(\s*(?:[a-z]+,\s*)?"([a-z]+\.?[a-zA-Z]*)"/g)].map((m) => m[1]!));
    for (const m of code.matchAll(/name: "([a-z]+\.?[a-zA-Z]*)"/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(20);
    for (const name of used) expect(COMMAND_NAMES).toContain(name as never);
  });

  test("every host command in TECH-SPEC 7.2 has a control", () => {
    const hostCommands = COMMAND_NAMES.filter((c) => !["team.join", "team.rejoin", "joker.play", "answer.submit"].includes(c));
    for (const c of hostCommands) expect(code).toContain(`"${c}"`);
  });

  test("hide answers: every place the console shows an answer before the reveal can blur", () => {
    const asking = readFileSync(join(dir, "asking.js"), "utf8");
    expect(asking).toContain(`<span class="label-s">Answer</span><b class="secret ans-text"`);
    expect(asking.match(/class="a secret"/g)?.length).toBe(2);   // the round script and "shown so far"
    expect(asking).toContain(`<span class="secret fog">\${() => q()?.note`);
    expect(readFileSync(join(dir, "marking.js"), "utf8")).toContain(`class="accepted secret"`);
    const css = readFileSync(join(dir, "run.css"), "utf8");
    expect(css).toContain(".hide-answers .secret:not([data-peek])");
    expect(HIDE_ANSWERS_KEY).toBe("lockin.host.hideAnswers");
  });

  test("hide answers is remembered on the device and survives storage being blocked", () => {
    const state = readFileSync(join(dir, "state.js"), "utf8");
    expect(state).toMatch(/try \{\s*return localStorage\.getItem\(HIDE_ANSWERS_KEY\) === "1";/);
    expect(state).toMatch(/try \{\s*localStorage\.setItem\(HIDE_ANSWERS_KEY/);
  });

  test("no list or conditional removes live templates (Arrow 1.0.6 safety)", () => {
    // Lists go through pool(); conditional templates are toggled with hidden instead.
    expect(code).not.toMatch(/\.map\([^)]*\) => html`[\s\S]{0,400}?`\.key\(/);
    expect(code).not.toMatch(/\? html`/);
  });

  test("Arrow comes from the vendored path only", () => {
    const imports = [...code.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!);
    for (const i of imports) expect(i === "/vendor/arrow/index.mjs" || /^\/static\/shared\/(parts|countdown|mark)\.mjs$/.test(i) || i === "../loading.js" || i.startsWith("./")).toBe(true);   // the console's loader (UI-35)
  });
});

describe("paired display list (SA-11)", () => {
  test("agoText", () => {
    expect([0, 59_999, 60_000, 5 * 60_000, 60 * 60_000, 3 * 3_600_000, 24 * 3_600_000, 3 * 86_400_000].map(agoText))
      .toEqual(["just now", "just now", "1 minute ago", "5 minutes ago", "1 hour ago", "3 hours ago", "1 day ago", "3 days ago"]);
  });
  test("one line per display: connected now with its address, or when it was last seen", () => {
    const now = 10 * 86_400_000;
    expect(pairedDisplayLine({ id: "0123abcd", pairedAt: now - 2 * 86_400_000, lastSeenAt: now, connected: true, ip: "203.0.113.7" }, 0, now))
      .toBe("Display 1 · connected now from 203.0.113.7 · paired 2 days ago");
    expect(pairedDisplayLine({ id: "0123abce", pairedAt: now - 9 * 86_400_000, lastSeenAt: now - 3 * 3_600_000, connected: false, ip: null }, 1, now))
      .toBe("Display 2 · last seen 3 hours ago · paired 9 days ago");
  });
});

describe("displayStatus (display connected pill)", () => {
  test("hidden with no night or no display counts", () => {
    expect(displayStatus(null)).toBeNull();
    expect(displayStatus({ night: null, displays: { connected: 1 } })).toBeNull();
    expect(displayStatus({ night: {} })).toBeNull();
  });
  test("warns when none is connected, counts when several are", () => {
    expect(displayStatus({ night: {}, displays: { connected: 0 } })).toEqual({ connected: 0, text: "No display connected", tone: "warn" });
    expect(displayStatus({ night: {}, displays: { connected: 1 } })).toEqual({ connected: 1, text: "Display connected", tone: "ok" });
    expect(displayStatus({ night: {}, displays: { connected: 3 } })).toEqual({ connected: 3, text: "3 displays connected", tone: "ok" });
  });
});

describe("pickOpenQuiz (quiz dates, Cas 2026-11-29)", () => {
  const qs = [
    { id: "a", ready: true, date: null },
    { id: "b", ready: false, date: "2026-11-29" },
    { id: "c", ready: true, date: "2026-11-29" },
    { id: "d", ready: true, date: "2026-12-05" },
  ];
  test("the Library's ?quiz= wins, then a ready quiz planned for today, then the first ready one", () => {
    expect(pickOpenQuiz(qs, "d", "2026-11-29")).toBe("d");
    expect(pickOpenQuiz(qs, null, "2026-11-29")).toBe("c");
    expect(pickOpenQuiz(qs, "b", "2026-11-29")).toBe("c");
    expect(pickOpenQuiz(qs, null, "2026-11-30")).toBe("a");
    expect(pickOpenQuiz([{ id: "x", ready: false }], null, "2026-11-29")).toBe("");
  });
});

describe("pointsNote (H-28 bonus points)", () => {
  test("only bonus questions get a note", () => {
    expect(pointsNote(1)).toBe("");
    expect(pointsNote(undefined)).toBe("");
    expect(pointsNote(3)).toBe(" · 3 points");
  });
});

describe("autoStartNote (auto-run: Quiz Start at the planned start)", () => {
  const at = new Date(2026, 11, 1, 20, 0).getTime();
  const auto = { timer: false, nextSeconds: 0, sdTimer: false, allIn: false, start: true, on: true, nextAt: null, startAt: at, startSkipped: false };
  const v = (a: object, extra: object = {}) => ({ phase: "lobby", night: { plannedStart: at }, waiting: [], auto: { ...auto, ...a }, ...extra }) as unknown as HostView;
  test("says when it starts, holds and skips", () => {
    expect(autoStartNote(v({}), at - 1)).toBe("The quiz starts by itself at 20:00, and joining closes then. Teams can still rejoin.");
    expect(autoStartNote(v({}, { waiting: [{}] }), at + 1)).toBe("Starts as soon as you've let in or turned away the teams waiting.");
    expect(autoStartNote(v({ startAt: null, startSkipped: true }), at + 1)).toMatch(/No team had joined/);
    expect(autoStartNote(v({ on: false, startAt: null }), at - 1)).toMatch(/off tonight/);
    expect(autoStartNote(v({ startAt: null }, { night: { plannedStart: null } }), at)).toMatch(/Set a planned start/);
    expect(autoStartNote(v({ start: false }), at)).toBe("");
    expect(autoStartNote(v({}, { phase: "round_intro" }), at)).toBe("");
  });
});
