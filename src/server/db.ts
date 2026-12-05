// SQLite database (TECH-SPEC section 6): opening, pragmas and migrations.

import { Database } from "bun:sqlite";
import { chmodSync, existsSync } from "node:fs";
import init001 from "./migrations/001_init.sql" with { type: "text" };
import venueTeams002 from "./migrations/002_venue_teams.sql" with { type: "text" };
import paperTeams003 from "./migrations/003_paper_teams.sql" with { type: "text" };
import teamWaiting004 from "./migrations/004_team_waiting.sql" with { type: "text" };
import aiUsage005 from "./migrations/005_ai_usage.sql" with { type: "text" };
import aiUsageCached006 from "./migrations/006_ai_usage_cached_tokens.sql" with { type: "text" };

export interface Migration { version: number; name: string; sql: string }

/** Every migration, in order. A new table needs Cas's agreement (TECH-SPEC 3.2). */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: "001_init", sql: init001 },
  { version: 2, name: "002_venue_teams", sql: venueTeams002 },
  { version: 3, name: "003_paper_teams", sql: paperTeams003 },
  { version: 4, name: "004_team_waiting", sql: teamWaiting004 },
  { version: 5, name: "005_ai_usage", sql: aiUsage005 },
  { version: 6, name: "006_ai_usage_cached_tokens", sql: aiUsageCached006 },
];

/** Opens (and creates if needed) the database, sets pragmas and runs pending migrations. */
export function openDb(path: string, migrations: readonly Migration[] = MIGRATIONS): Database {
  const db = new Database(path, { create: true, strict: true });
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  migrate(db, migrations);
  privateFiles(path);
  return db;
}

/**
 * SA-10: the database and its -wal and -shm files are for this user only. SQLite makes new
 * -wal and -shm files with the database's mode, so setting the database is enough from then on.
 */
export function privateFiles(path: string): void {
  if (path === ":memory:") return;
  for (const p of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      if (existsSync(p)) chmodSync(p, 0o600);
    } catch { /* not ours, or a file system without modes */ }
  }
}

export function schemaVersion(db: Database): number {
  const hasMeta = db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get();
  if (!hasMeta) return 0;
  const row = db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'schema_version'").get();
  return row ? Number(row.value) : 0;
}

/** Applies every migration newer than the recorded schema_version, each in its own transaction. */
export function migrate(db: Database, migrations: readonly Migration[] = MIGRATIONS): number {
  let version = schemaVersion(db);
  for (const m of migrations) {
    if (m.version <= version) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.query("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(String(m.version));
    })();
    version = m.version;
  }
  return version;
}
