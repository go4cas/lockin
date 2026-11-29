// The Teams tab and hall of fame API (S-23, H-21): GET /api/teams, POST /api/teams/:id,
// POST /api/teams/merge, GET /api/hall-of-fame. Host only.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestServer, type TestServer } from "../helpers/server.ts";

let s: TestServer;
let cookie = "";
beforeAll(async () => {
  s = await startTestServer();
  cookie = await s.signIn();
  // Two nights: Quizzards won the first, a typo duplicate "Quizards" won the second.
  const db = s.app.db;
  const night = db.query("INSERT INTO nights (id, quiz_id, quiz_title, quiz_snapshot, room_code, status, opened_at, state) VALUES (?, 'q', ?, '{}', 'BCDF', 'ended', ?, '{}')");
  const vt = db.query("INSERT INTO venue_teams (id, name, name_key, created_at) VALUES (?, ?, ?, ?)");
  const team = db.query("INSERT INTO teams (id, night_id, name, name_key, colour, rejoin_code, joined_at, venue_team_id) VALUES (?, ?, ?, ?, 1, ?, ?, ?)");
  const result = db.query("INSERT INTO results (night_id, team_id, position, shared, total, round_scores, round_wins, decided_by) VALUES (?, ?, ?, 0, 5, '[5]', 1, 'points')");
  night.run("n-1", "Friday classics", 1_000); night.run("n-2", "Music night", 2_000);
  vt.run("v-quizzards", "Quizzards", "quizzards", 1_000); vt.run("v-quizards", "Quizards", "quizards", 2_000); vt.run("v-brains", "Brains", "brains", 1_000);
  team.run("t-1", "n-1", "Quizzards", "quizzards", "AAAAA1", 1_000, "v-quizzards"); result.run("n-1", "t-1", 1);
  team.run("t-2", "n-1", "Brains", "brains", "AAAAA2", 1_000, "v-brains"); result.run("n-1", "t-2", 2);
  team.run("t-3", "n-2", "Quizards", "quizards", "AAAAA3", 2_000, "v-quizards"); result.run("n-2", "t-3", 1);
  team.run("t-4", "n-2", "Brains", "brains", "AAAAA4", 2_000, "v-brains"); result.run("n-2", "t-4", 2);
});
afterAll(async () => { await s.stop(); });

const get = async (path: string) => (await s.fetch(path, { cookie })).json() as Promise<any>;
const post = (path: string, body: unknown) => s.fetch(path, { method: "POST", cookie, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

describe("teams and hall of fame API", () => {
  test("need a signed-in console", async () => {
    for (const p of ["/api/teams", "/api/hall-of-fame"]) expect((await s.fetch(p)).status).toBe(401);
    expect((await s.fetch("/api/teams/merge", { method: "POST", body: "{}" })).status).toBe(401);
  });

  test("lists teams and the hall of fame; renames, merges and retires", async () => {
    const list = await get("/api/teams");
    expect(list.teams.map((t: any) => [t.name, t.nights, t.wins])).toEqual([["Brains", 2, 0], ["Quizards", 1, 1], ["Quizzards", 1, 1]]);
    let fame = await get("/api/hall-of-fame");
    expect(fame.nights).toBe(2);
    expect(fame.mostWins.map((r: any) => r.name)).toEqual(["Quizards", "Quizzards"]);

    // Brains played both nights with Quizzards' duplicate: merging those two is refused.
    const same = await post("/api/teams/merge", { from: "v-quizards", into: "v-brains" });
    expect(same.status).toBe(409);
    expect((await same.json()).error.message).toContain("same night");
    expect((await post("/api/teams/merge", { from: "v-nope", into: "v-brains" })).status).toBe(404);
    expect((await post("/api/teams/merge", { from: "v-brains" })).status).toBe(400);

    const merged = await post("/api/teams/merge", { from: "v-quizards", into: "v-quizzards" });
    expect(merged.status).toBe(200);
    expect((await merged.json()).teams.map((t: any) => [t.name, t.nights, t.wins])).toEqual([["Brains", 2, 0], ["Quizzards", 2, 2]]);

    expect((await post("/api/teams/v-quizzards", { name: "  The   Quizzards " })).status).toBe(200);
    expect((await post("/api/teams/v-quizzards", { name: "x".repeat(31) })).status).toBe(400);
    expect((await post("/api/teams/v-quizards", { name: "Gone" })).status).toBe(404);   // merged away
    fame = await get("/api/hall-of-fame");
    expect(fame.mostWins.map((r: any) => [r.name, r.wins, r.nights])).toEqual([["The Quizzards", 2, 2]]);
    expect(fame.mostNights.map((r: any) => r.name)).toEqual(["The Quizzards", "Brains"]);
    expect(fame.recent.map((r: any) => [r.quizTitle, r.winners])).toEqual([["Music night", ["The Quizzards"]], ["Friday classics", ["The Quizzards"]]]);

    const retired = await (await post("/api/teams/v-brains", { retired: true })).json();
    expect(retired.teams.find((t: any) => t.id === "v-brains").retired).toBe(true);
    expect((await get("/api/hall-of-fame")).mostNights.map((r: any) => r.name)).toEqual(["The Quizzards", "Brains"]);   // history stays
    expect((await post("/api/teams/v-brains", {})).status).toBe(400);
  });
});
