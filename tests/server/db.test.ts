import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIGRATIONS, migrate, openDb, schemaVersion } from "../../src/server/db.ts";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function dbPath() {
  const d = mkdtempSync(join(tmpdir(), "lockin-db-"));
  dirs.push(d);
  return join(d, "lockin.db");
}

const EXPECTED: Record<string, string[]> = {
  meta: ["key", "value"],
  nights: ["id", "quiz_id", "quiz_title", "quiz_snapshot", "room_code", "status", "opened_at", "planned_start", "started_at", "ended_at", "end_reason", "prizes", "state"],
  teams: ["id", "night_id", "name", "name_key", "colour", "token_hash", "rejoin_code", "joker_round", "joined_at", "removed_at", "venue_team_id", "paper", "waiting"],
  venue_teams: ["id", "name", "name_key", "key_hash", "created_at", "retired_at", "merged_into"],
  answers: ["night_id", "team_id", "question_id", "value", "received_at", "changes", "mark", "marked_by", "marked_at"],
  mark_changes: ["id", "night_id", "team_id", "question_id", "from_mark", "to_mark", "at"],
  sudden_deaths: ["night_id", "seq", "position", "team_ids", "question_id", "right_ids"],
  results: ["night_id", "team_id", "position", "shared", "total", "round_scores", "round_wins", "decided_by"],
  host_sessions: ["token_hash", "created_at", "last_seen_at", "expires_at"],
  ai_usage: ["month", "feature", "calls", "input_tokens", "output_tokens", "web_searches", "cost_micros", "cached_tokens"],
};

describe("database (TECH-SPEC 6.2)", () => {
  test("a fresh database has every table and column, and records schema_version", () => {
    const db = openDb(dbPath());
    const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
    expect(tables).toEqual(Object.keys(EXPECTED).sort());
    for (const [table, cols] of Object.entries(EXPECTED)) {
      const actual = db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().map((r) => r.name);
      expect(actual).toEqual(cols);
    }
    expect(schemaVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(db.query<{ journal_mode: string }, []>("PRAGMA journal_mode").get()!.journal_mode).toBe("wal");
    expect(db.query<{ foreign_keys: number }, []>("PRAGMA foreign_keys").get()!.foreign_keys).toBe(1);
    db.close();
  });

  test("only one night can be open", () => {
    const db = openDb(dbPath());
    const add = db.query("INSERT INTO nights (id, quiz_id, quiz_title, quiz_snapshot, room_code, status, opened_at, state) VALUES (?, 'q', 'Q', '{}', 'BCDF', ?, 0, '{}')");
    add.run("n-1", "open");
    add.run("n-2", "ended");
    expect(() => add.run("n-3", "open")).toThrow();
    db.close();
  });

  test("check constraints hold", () => {
    const db = openDb(dbPath());
    expect(() => db.query("INSERT INTO nights (id, quiz_id, quiz_title, quiz_snapshot, room_code, status, opened_at, state) VALUES ('n', 'q', 'Q', '{}', 'BCDF', 'paused', 0, '{}')").run()).toThrow();
    db.close();
  });

  test("reopening runs no migration twice, and later migrations apply in order", () => {
    const path = dbPath();
    openDb(path).close();
    const db = openDb(path);
    const last = MIGRATIONS.at(-1)!.version;
    expect(schemaVersion(db)).toBe(last);
    const v = migrate(db, [...MIGRATIONS, { version: last + 1, name: "test", sql: "CREATE TABLE extra (x INTEGER)" }]);
    expect(v).toBe(last + 1);
    expect(schemaVersion(db)).toBe(last + 1);
    expect(migrate(db, [...MIGRATIONS, { version: last + 1, name: "test", sql: "CREATE TABLE extra (x INTEGER)" }])).toBe(last + 1);
    db.close();
  });

  test("a failing migration leaves the version unchanged", () => {
    const db = openDb(dbPath());
    const last = MIGRATIONS.at(-1)!.version;
    expect(() => migrate(db, [...MIGRATIONS, { version: last + 1, name: "bad", sql: "CREATE TABLE nights (x)" }])).toThrow();
    expect(schemaVersion(db)).toBe(last);
    db.close();
  });

  test("006 adds cached_tokens to a database already at version 5, keeping its rows", () => {
    const db = openDb(dbPath(), MIGRATIONS.slice(0, 5));
    db.query("INSERT INTO ai_usage (month, feature, calls, input_tokens) VALUES ('2026-11', 'bouncer', 1, 500)").run();
    migrate(db);
    expect(db.query("SELECT input_tokens, cached_tokens FROM ai_usage").get()).toEqual({ input_tokens: 500, cached_tokens: 0 });
    db.close();
  });

  test("002 gives every team that reached Quiz End a venue team, one per name (S-23)", () => {
    const db = openDb(dbPath(), MIGRATIONS.slice(0, 1));
    const night = db.query("INSERT INTO nights (id, quiz_id, quiz_title, quiz_snapshot, room_code, status, opened_at, state) VALUES (?, 'q', 'Q', '{}', 'BCDF', 'ended', ?, '{}')");
    const team = db.query("INSERT INTO teams (id, night_id, name, name_key, colour, rejoin_code, joined_at) VALUES (?, ?, ?, ?, 1, ?, ?)");
    const result = db.query("INSERT INTO results (night_id, team_id, position, shared, total, round_scores, round_wins, decided_by) VALUES (?, ?, 1, 0, 5, '[5]', 1, 'points')");
    night.run("n-1", 1); night.run("n-2", 2); night.run("n-3", 3);
    team.run("t-a1", "n-1", "Quizzards", "quizzards", "AAAAA1", 10); result.run("n-1", "t-a1");
    team.run("t-a2", "n-2", "QUIZZARDS", "quizzards", "AAAAA2", 20); result.run("n-2", "t-a2");
    team.run("t-b1", "n-2", "Brains", "brains", "AAAAA3", 21); result.run("n-2", "t-b1");
    team.run("t-c1", "n-3", "Never started", "never started", "AAAAA4", 30);   // closed in the lobby: no results
    migrate(db);
    const v = db.query<{ id: string; venue_team_id: string | null }, []>("SELECT id, venue_team_id FROM teams ORDER BY id").all();
    const byId = Object.fromEntries(v.map((r) => [r.id, r.venue_team_id]));
    expect(byId["t-a1"]).toBe(byId["t-a2"]!);
    expect(byId["t-b1"]).not.toBe(byId["t-a1"]!);
    expect(byId["t-c1"]).toBeNull();
    const names = db.query<{ name: string }, []>("SELECT name FROM venue_teams ORDER BY name").all().map((r) => r.name);
    expect(names).toEqual(["Brains", "QUIZZARDS"]);   // the latest name played under
    db.close();
  });
});
