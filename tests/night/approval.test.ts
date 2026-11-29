// Host approval (H-37): with the venue setting joinApproval on, a team joining by phone waits in
// the lobby until the host lets it in (team.accept) or turns it away (team.decline). A waiting
// phone keeps its token, so a reconnect finds it still waiting. Teams still waiting at Quiz Start
// are turned away. Paper teams and phones with a team key (S-23) come straight in.
import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import { displayView, hostView, teamView } from "../../src/server/night/views.ts";
import { choice, code, host, makeQuiz, q, rig, writeQuiz, type Rig } from "./fakes.ts";

const rigs: Rig[] = [];
afterEach(() => { while (rigs.length) rigs.pop()!.close(); });

function setup(approval = true, settings: Record<string, unknown> = {}) {
  const r = rig();
  rigs.push(r);
  writeQuiz(r.dataDir, makeQuiz("friday", [[q(choice(0))]], settings));
  setApproval(r, approval);
  host(r, "night.open", { quizId: "friday" });
  return r;
}

function setApproval(r: Rig, on: boolean, regularsStraightIn?: boolean) {
  writeFileSync(pathJoin(r.dataDir, "venue.json"), JSON.stringify({ format: "lockin.venue/1", joinApproval: on, ...(regularsStraightIn === undefined ? {} : { regularsStraightIn }) }));
  r.engine.venueChanged();
}

let conn = 5000;
type Joined = { teamId: string; token: string; teamKey?: string; waiting?: true; actor: { role: "team"; teamId: string; connId: number } };
function join(r: Rig, args: Record<string, unknown>): Joined {
  const actor = { role: "team" as const, teamId: null, connId: conn++ };
  const res = r.engine.command(actor, "team.join", { roomCode: r.engine.m!.night.roomCode, ...args });
  if (!res.ok) throw new Error(`join failed: ${JSON.stringify(res.error)}`);
  const out = res.result as Omit<Joined, "actor">;
  return { ...out, actor: { role: "team", teamId: out.teamId, connId: actor.connId } };
}
const tryJoin = (r: Rig, args: Record<string, unknown>) =>
  r.engine.command({ role: "team", teamId: null, connId: conn++ }, "team.join", { roomCode: r.engine.m!.night.roomCode, ...args });
const byes = (r: Rig) => r.events.flatMap((e) => e.byes);

describe("host approval (H-37)", () => {
  test("off by default: a team is in at once, as before", () => {
    const r = rig();
    rigs.push(r);
    writeQuiz(r.dataDir, makeQuiz("friday", [[q(choice(0))]]));
    host(r, "night.open", { quizId: "friday" });
    const t = join(r, { name: "Quizzards" });
    expect(t.waiting).toBeUndefined();
    expect(r.engine.teams().map((x) => x.name)).toEqual(["Quizzards"]);
    expect(hostView(r.engine)).toMatchObject({ waiting: [], joinApproval: false });
  });

  test("on: a new team waits; it is not on the display, in the count or in the team list", () => {
    const r = setup();
    const t = join(r, { name: "Quizzards" });
    expect(t.waiting).toBe(true);
    expect(t.token).toBeTruthy();
    expect(r.engine.teams()).toEqual([]);
    expect(r.engine.waitingTeams().map((x) => x.name)).toEqual(["Quizzards"]);
    const hv = hostView(r.engine);
    expect(hv.joinApproval).toBe(true);
    expect(hv.teams).toEqual([]);
    expect(hv.waiting!.map((x) => x.name)).toEqual(["Quizzards"]);
    expect(hv.can["quiz.start"]).toBe(false);   // no team is in yet
    const dv = displayView(r.engine);
    expect(dv.teams).toEqual([]);
    expect(dv.night!.teamCount).toBe(0);
    expect(JSON.stringify(dv)).not.toContain("Quizzards");
    // The display doesn't say hello to a team that isn't in.
    expect(r.engine.state.flash).toBeNull();
  });

  test("the waiting phone sees only its own name and that it waits; no room code, teams or rejoin code", () => {
    const r = setup();
    join(r, { name: "Brains" });
    host(r, "team.accept", { teamId: r.engine.waitingTeams()[0]!.id });
    const t = join(r, { name: "Quizzards" });
    const v = teamView(r.engine, t.teamId);
    expect(v.self).toMatchObject({ id: t.teamId, name: "Quizzards", waiting: true, rejoinCode: "" });
    expect(v.teams).toEqual([]);
    expect(v.night!.roomCode).toBe("");
    expect(JSON.stringify(v)).not.toContain("Brains");
    expect(JSON.stringify(v)).not.toContain(r.engine.m!.teams.get(t.teamId)!.rejoinCode);
  });

  test("a reconnect finds the team still waiting (its token binds); it is never asked again", () => {
    const r = setup();
    const t = join(r, { name: "Quizzards" });
    expect(r.engine.teamForToken(t.token)).toBe(t.teamId);
    // A restart keeps it waiting too.
    const r2 = r.restart();
    rigs.push(r2);
    expect(r2.engine.waitingTeams().map((x) => x.id)).toEqual([t.teamId]);
    expect(r2.engine.teamForToken(t.token)).toBe(t.teamId);
    expect(teamView(r2.engine, t.teamId).self!.waiting).toBe(true);
  });

  test("Accept lets the team in: the display says hello and the phone gets the lobby", () => {
    const r = setup();
    const t = join(r, { name: "Quizzards" });
    host(r, "team.accept", { teamId: t.teamId });
    expect(r.engine.teams().map((x) => x.name)).toEqual(["Quizzards"]);
    expect(r.engine.waitingTeams()).toEqual([]);
    expect(r.engine.state.flash).toMatchObject({ key: "team_joined" });
    const v = teamView(r.engine, t.teamId);
    expect(v.self!.waiting).toBeUndefined();
    expect(v.self!.rejoinCode).toHaveLength(6);
    expect(v.teams.map((x) => x.name)).toEqual(["Quizzards"]);
    expect(hostView(r.engine).can["quiz.start"]).toBe(true);
    // Accepting twice, or a team that isn't waiting, says so.
    expect(code(r.engine.command(r.host, "team.accept", { teamId: t.teamId }))).toBe("not_found");
  });

  test("Decline turns the team away: its phone gets bye declined and the name is free again", () => {
    const r = setup();
    const t = join(r, { name: "Quizzards" });
    host(r, "team.decline", { teamId: t.teamId });
    expect(byes(r)).toContainEqual({ teamId: t.teamId, reason: "declined" });
    expect(r.engine.waitingTeams()).toEqual([]);
    expect(r.engine.teamForToken(t.token)).toBeNull();
    // Its new venue team is forgotten, so the key it got finds nothing.
    expect(code(tryJoin(r, { teamKey: t.teamKey }))).toBe("unknown_team");
    expect(join(r, { name: "Quizzards" }).waiting).toBe(true);
    expect(code(r.engine.command(r.host, "team.decline", { teamId: t.teamId }))).toBe("not_found");
  });

  test("two phones can't wait under the same name, and waiting teams count toward the team limit", () => {
    const r = setup(true, { maxTeams: 2 });
    join(r, { name: "Quizzards" });
    expect(code(tryJoin(r, { name: "quizzards" }))).toBe("team_has_phone");
    join(r, { name: "Brains" });
    expect(code(tryJoin(r, { name: "Third" }))).toBe("night_full");
    expect(code(r.engine.command(r.host, "team.addPaper", { name: "Paper" }))).toBe("night_full");
  });

  test("a paper team and a phone with its team key come straight in", () => {
    const r = setup(false);
    const first = join(r, { name: "Regulars" });
    host(r, "quiz.start");
    host(r, "quiz.end", { early: true });
    host(r, "night.close");
    setApproval(r, true);
    host(r, "night.open", { quizId: "friday" });
    const back = join(r, { teamKey: first.teamKey });
    expect(back.waiting).toBeUndefined();
    host(r, "team.addPaper", { name: "The Inkwells" });
    expect(r.engine.teams().map((x) => x.name)).toEqual(["Regulars", "The Inkwells"]);
    expect(r.engine.waitingTeams()).toEqual([]);
  });

  test("with regularsStraightIn off, a phone with its team key waits too", () => {
    const r = setup(false);
    const first = join(r, { name: "Regulars" });
    host(r, "quiz.start");
    host(r, "quiz.end", { early: true });
    host(r, "night.close");
    setApproval(r, true, false);
    host(r, "night.open", { quizId: "friday" });
    const back = join(r, { teamKey: first.teamKey });
    expect(back.waiting).toBe(true);
    expect(r.engine.waitingTeams().map((x) => x.name)).toEqual(["Regulars"]);
    expect(hostView(r.engine).waiting![0]!.regular).toEqual({ nights: 1, wins: expect.any(Number) });
  });

  test("Quiz Start turns away teams still waiting", () => {
    const r = setup();
    const a = join(r, { name: "Quizzards" });
    const b = join(r, { name: "Latecomers" });
    host(r, "team.accept", { teamId: a.teamId });
    host(r, "quiz.start");
    expect(r.engine.teams().map((x) => x.name)).toEqual(["Quizzards"]);
    expect(r.engine.waitingTeams()).toEqual([]);
    expect(byes(r)).toContainEqual({ teamId: b.teamId, reason: "declined" });
    expect(r.engine.teamForToken(b.token)).toBeNull();
    // Accept and decline are lobby commands.
    expect(code(r.engine.command(r.host, "team.accept", { teamId: b.teamId }))).toBe("wrong_phase");
  });

  test("the host can rename or remove a waiting team; closing the night says bye to it", () => {
    const r = setup();
    const t = join(r, { name: "Rude Name" });
    host(r, "team.rename", { teamId: t.teamId, name: "Nice Name" });
    expect(hostView(r.engine).waiting![0]!.name).toBe("Nice Name");
    const u = join(r, { name: "Other" });
    host(r, "night.close");
    expect(byes(r)).toContainEqual({ teamId: u.teamId, reason: "night_closed" });
  });

  test("a waiting team can't play its joker", () => {
    const r = setup(true, { joker: true });
    const t = join(r, { name: "Quizzards" });
    expect(code(r.engine.command(t.actor, "joker.play", { round: 0 }))).toBe("not_allowed");
    host(r, "team.accept", { teamId: t.teamId });
    expect(r.engine.command(t.actor, "joker.play", { round: 0 }).ok).toBe(true);
  });

  test("turning the setting off leaves waiting teams for the host; new teams come straight in", () => {
    const r = setup();
    join(r, { name: "Waiting" });
    setApproval(r, false);
    expect(join(r, { name: "Straight In" }).waiting).toBeUndefined();
    expect(r.engine.waitingTeams().map((x) => x.name)).toEqual(["Waiting"]);
    expect(hostView(r.engine).joinApproval).toBe(false);
  });
});
