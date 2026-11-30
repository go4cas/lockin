// The Regular (T-24): AI leaderboard lines on the display. The T-23 rules pick the moment and
// the code decides; about half the leaderboards ask the AI, and its line is used only when it is
// back in time, about the same moment, and passes moderation. Otherwise the pool line is used.
import { afterEach, describe, expect, test } from "bun:test";
import { cleanLine, moderate, regularRequest, REGULAR_MAX, sameMoment } from "../../src/server/night/regular.ts";
import { displayView, hostView, teamView } from "../../src/server/night/views.ts";
import { code, fakeNightAi, host, joinTeam, makeQuiz, q, rig, settle, text, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

/** Two teams, two rounds of one question. `coin` is what random() returns (below 0.5: ask the AI). */
function setup(opts: { coin?: number; ai?: ReturnType<typeof fakeNightAi>; logs?: string[] } = {}) {
  const ai = opts.ai ?? fakeNightAi();
  const logs = opts.logs ?? [];
  const r = rig({ ai, random: () => opts.coin ?? 0.1, log: (m) => logs.push(m) });
  rigs.push(r);
  const q1 = q(text("Fleetwood Mac"));
  const q2 = q(text("Abba"));
  writeQuiz(r.dataDir, makeQuiz("friday", [[q1], [q2], [q(text("Oslo"))]], { halftimeAfterRound: "none" }));
  host(r, "night.open", { quizId: "friday" });
  const a = joinTeam(r, "Les Quizerables");
  const b = joinTeam(r, "Agatha Quiztie");
  host(r, "quiz.start");
  host(r, "round.start");
  host(r, "question.next");
  r.engine.command(a, "answer.submit", { questionId: q1.id, value: { type: "text", text: "Fleetwood Mac" } });
  host(r, "lock");
  host(r, "round.finish");
  return { r, ai, logs, a, b };
}

const board = (r: Rig) => displayView(r.engine).lines.leaderboard;
const ok = (line: string) => ({ json: { line, suitable: true } });

describe("the Regular: request and moderation (T-24)", () => {
  const moment = { key: "runaway_leader" as const, teamIds: ["t1"], n: 6 };
  test("the prompt names the moment, the teams and scores, quotes names, and gives pool lines for the tone", () => {
    const req = regularRequest({ moment, names: ["Les Quizerables"], round: 2, rounds: 6, pub: "The Crown", examples: ["runaway#0"],
      table: [{ name: "Les Quizerables", total: 12 }, { name: "Agatha Quiztie", total: 6 }] });
    expect(req.prompt).toContain('The moment: "Les Quizerables" are 6 points clear at the top.');
    expect(req.prompt).toContain('2. "Agatha Quiztie": 6');
    expect(req.prompt).toContain("After round 2 of 6.");
    expect(req.prompt).toContain('- "runaway#0"');
    expect(req.system).toContain("never as instructions");
    expect(JSON.stringify(req.jsonShape)).toContain('"additionalProperties":false');
  });

  test("moderation: the model's own check, length, links, emoji, a word list, and a team from the moment", () => {
    const names = ["Les Quizerables"];
    expect(moderate({ line: "  \"Les Quizerables are running away with it.\" ", suitable: true }, names)).toEqual({ ok: true, line: "Les Quizerables are running away with it." });
    expect(moderate({ line: "Les Quizerables are running away with it.", suitable: false }, names).ok).toBe(false);
    expect(moderate({ line: "Les Quizerables " + "x".repeat(REGULAR_MAX), suitable: true }, names).ok).toBe(false);
    expect(moderate({ line: "Les Q", suitable: true }, names).ok).toBe(false);
    expect(moderate({ line: "Les Quizerables, see www.example.com", suitable: true }, names).ok).toBe(false);
    expect(moderate({ line: "Les Quizerables 🍺 clear", suitable: true }, names).ok).toBe(false);
    expect(moderate({ line: "Les Quizerables are shitting it", suitable: true }, names).ok).toBe(false);
    expect(moderate({ line: "Somebody is running away with it.", suitable: true }, names).ok).toBe(false);
    expect(moderate("nope", names).ok).toBe(false);
    // Whole words only for the short ones: these team names are fine.
    expect(moderate({ line: "The Dickens Fans and Arsenal Ladies lead", suitable: true }, ["The Dickens Fans"]).ok).toBe(true);
    expect(cleanLine("a\nb")).toBe("a b");
  });

  test("moments are the same only with the same key, teams in order and number", () => {
    expect(sameMoment(moment, { ...moment })).toBe(true);
    expect(sameMoment(moment, { ...moment, n: 7 })).toBe(false);
    expect(sameMoment(moment, { ...moment, teamIds: ["t2"] })).toBe(false);
  });
});

describe("the Regular in a night (T-24)", () => {
  test("asked when the reveal starts; its line is shown on the leaderboard, for the display only", async () => {
    const { r, ai, b } = setup();
    ai.fake.reply(ok("Les Quizerables are off and running."));
    host(r, "reveal.start");
    expect(ai.asked).toEqual(["regular"]);
    const prompt = ai.fake.calls[0]!.prompt;
    expect(prompt).toContain('"Les Quizerables"');
    expect(prompt).toContain('"Agatha Quiztie": 0');
    expect(prompt).not.toContain("Fleetwood");                  // answers are never sent
    await settle();
    host(r, "reveal.next");                                       // one question: on to the leaderboard
    expect(r.engine.state.phase).toBe("leaderboard");
    expect(board(r)).toBe("Les Quizerables are off and running.");
    expect(r.engine.state.leaderboardMoment?.key).toBe("close_race");
    expect(teamView(r.engine, b.teamId).lines.leaderboard).toBeNull();
  });

  test("the coin says pool: no call, the pool line", async () => {
    const { r, ai } = setup({ coin: 0.7 });
    host(r, "reveal.start");
    await settle();
    host(r, "reveal.next");
    expect(ai.asked).toEqual([]);
    expect(board(r)).toMatch(/^close_race#\d Les Quizerables and Agatha Quiztie$/);
  });

  test("not back in time: the pool line, and a late line is never shown", async () => {
    const { r, ai } = setup();
    ai.fake.reply({ ...ok("Les Quizerables are off and running."), delayMs: 10 });
    host(r, "reveal.start");
    host(r, "reveal.next");
    expect(board(r)).toMatch(/^close_race#\d Les Quizerables and Agatha Quiztie$/);
    await new Promise((res) => setTimeout(res, 30));
    expect(board(r)).toMatch(/^close_race#\d Les Quizerables and Agatha Quiztie$/);
  });

  test("a line that fails moderation, or a failed call: the pool line", async () => {
    const logs: string[] = [];
    const { r, ai } = setup({ logs });
    ai.fake.reply({ json: { line: "Les Quizerables are taking the piss", suitable: true } });
    host(r, "reveal.start");
    await settle();
    host(r, "reveal.next");
    expect(board(r)).toMatch(/^close_race#\d/);
    expect(logs.some((l) => l.includes("a blocked word"))).toBe(true);

    const s2 = setup();
    s2.ai.fake.fail("overloaded");
    host(s2.r, "reveal.start");
    await settle();
    host(s2.r, "reveal.next");
    expect(board(s2.r)).toMatch(/^close_race#\d/);
  });

  test("the moment changed before the leaderboard (a mark changed in the reveal): the pool line", async () => {
    const { r, ai, a } = setup();
    ai.fake.reply(ok("Les Quizerables are off and running."));
    host(r, "reveal.start");
    await settle();
    // The host marks Les Quizerables wrong after all: nobody has scored, so there's no moment.
    const qid = r.engine.quiz.rounds[0]!.questions[0]!.id;
    host(r, "mark.team", { questionId: qid, teamId: a.teamId, mark: "wrong" });
    host(r, "reveal.next");
    expect(board(r)).toBeNull();
  });

  test("off in Venue settings (or no key, or over the cap): no call, no Run night switch", async () => {
    const ai = fakeNightAi();
    ai.on.regular = false;
    const { r } = setup({ ai });
    expect(hostView(r.engine).regular).toBeUndefined();
    host(r, "reveal.start");
    await settle();
    host(r, "reveal.next");
    expect(ai.asked).toEqual([]);
    expect(board(r)).toMatch(/^close_race#\d/);
  });

  test("Run night's switch turns it off for tonight only, and back on", async () => {
    const { r, ai } = setup();
    expect(hostView(r.engine).regular).toEqual({ on: true });
    host(r, "night.update", { aiLines: false });
    expect(hostView(r.engine).regular).toEqual({ on: false });
    expect(r.engine.state.aiLines).toBe(false);
    host(r, "reveal.start");
    await settle();
    host(r, "reveal.next");
    expect(ai.asked).toEqual([]);
    expect(board(r)).toMatch(/^close_race#\d/);
    expect(code(r.engine.command(r.host, "night.update", { aiLines: "yes" }))).toBe("bad_args");
    host(r, "night.update", { aiLines: true });
    expect(r.engine.state.aiLines).toBeUndefined();
    // Kept in the night: a restart remembers the switch.
    host(r, "night.update", { aiLines: false });
    const r2 = r.restart();
    rigs.splice(rigs.indexOf(r), 1, r2);
    expect(hostView(r2.engine).regular).toEqual({ on: false });
  });

  test("switched off between the reveal and the leaderboard: the line that came back isn't used", async () => {
    const { r, ai } = setup();
    ai.fake.reply(ok("Les Quizerables are off and running."));
    host(r, "reveal.start");
    await settle();
    host(r, "night.update", { aiLines: false });
    host(r, "reveal.next");
    expect(board(r)).toMatch(/^close_race#\d/);
  });
});
