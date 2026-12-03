// Release thread: the server setup files in deploy/ (docs/RELEASE.md).
// The backup and restore scripts are run for real against a temporary data folder whose
// database is still open with writes in its write-ahead log, as on a quiz night.

import { describe, expect, test, afterAll } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const DEPLOY = join(ROOT, "deploy");
const SCRIPTS = ["setup.sh", "backup.sh", "restore.sh", "offsite.sh"];
const has = (cmd: string) => Bun.spawnSync(["sh", "-c", `command -v ${cmd}`]).exitCode === 0;
// On CI these must run, not skip: ci.yml installs sqlite3 and shellcheck if the runner lacks them.
const CI = !!process.env.CI;
const HAS_SQLITE = CI || has("sqlite3");
const HAS_SHELLCHECK = CI || has("shellcheck");
const temps: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "lockin-deploy-"));
  temps.push(d);
  return d;
};
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

function run(args: string[]) {
  const p = Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}
const mode = (p: string) => (statSync(p).mode & 0o777).toString(8);

describe("deploy scripts", () => {
  test.each(SCRIPTS)("%s parses and is executable", (s) => {
    const r = run(["bash", "-n", join(DEPLOY, s)]);
    expect(r.out).toBe("");
    expect(r.code).toBe(0);
    expect(statSync(join(DEPLOY, s)).mode & 0o111).not.toBe(0);
  });

  test.skipIf(!HAS_SHELLCHECK)("shellcheck finds nothing", () => {
    const r = run(["shellcheck", ...SCRIPTS.map((s) => join(DEPLOY, s))]);
    expect(r.out).toBe("");
    expect(r.code).toBe(0);
  });

  test("setup writes a loopback bind and never opens a port", () => {
    const s = readFileSync(join(DEPLOY, "setup.sh"), "utf8");
    expect(s).toContain("LOCKIN_BIND=127.0.0.1");
    expect(s).not.toMatch(/ufw allow|iptables -A|0\.0\.0\.0 *$/m);
    expect(s).toContain("sha256sum -c");
  });

  test("the program lives in /opt/lockin, and an old /usr/local install is moved there", () => {
    const s = readFileSync(join(DEPLOY, "setup.sh"), "utf8");
    expect(s).toContain("BIN=$OPT/lockin");
    expect(s).toContain("LIB=$OPT/scripts");
    expect(s).toContain('cp -p "$OLD_BIN" "$BIN"');
    // The old files go only after the new install answered.
    expect(s.indexOf('rm -f "$OLD_BIN"')).toBeGreaterThan(s.indexOf("is running on 127.0.0.1"));
    for (const u of ["lockin.service", "lockin-backup.service", "lockin-offsite.service"]) {
      const unit = readFileSync(join(DEPLOY, "systemd", u), "utf8");
      expect(unit).toMatch(/^ExecStart=\/opt\/lockin\//m);
      expect(unit).not.toContain("/usr/local");
    }
  });

  test("setup refuses a port another app uses and checks it is Lock-In that answers", () => {
    const s = readFileSync(join(DEPLOY, "setup.sh"), "utf8");
    expect(s).toContain('ss -Hltnp "sport = :$port"');
    expect(s).toContain(`*'"app":"lockin"'*`);
    // Retention goes to Lock-In's own namespace, never the shared journal.
    expect(s).toContain("/etc/systemd/journald@lockin.conf");
    expect(s).not.toContain("journald.conf.d");
  });
});

describe("systemd units", () => {
  const unit = readFileSync(join(DEPLOY, "systemd/lockin.service"), "utf8");
  const lines = new Set(unit.split("\n").map((l) => l.trim()));

  test("the server restarts forever and runs as its own user (SA-09)", () => {
    for (const want of ["Restart=always", "RestartSec=1", "StartLimitIntervalSec=0", "User=lockin", "Group=lockin"]) expect(lines.has(want)).toBe(true);
  });

  test("the hardening list from SA-09 is there", () => {
    for (const want of ["NoNewPrivileges=yes", "ProtectSystem=strict", "ReadWritePaths=/var/lib/lockin", "PrivateTmp=yes", "MemoryMax=1G", "CapabilityBoundingSet=", "UMask=0077", "StateDirectoryMode=0700"]) {
      expect(lines.has(want)).toBe(true);
    }
    // Bun's JIT needs writable, executable memory.
    expect(unit).not.toMatch(/^MemoryDenyWriteExecute=yes/m);
  });

  test("only this machine can connect (SA-06), and the only way out is Anthropic's API (AI help)", () => {
    expect(lines.has("IPAddressAllow=localhost")).toBe(true);
    expect(lines.has("IPAddressDeny=any")).toBe(true);
    // Anthropic's published API addresses, and nothing else.
    const allowed = unit.split("\n").filter((l) => l.startsWith("IPAddressAllow=")).flatMap((l) => l.slice("IPAddressAllow=".length).trim().split(/\s+/));
    expect(allowed.sort()).toEqual(["153.61.224.0/22", "160.79.104.0/23", "2607:6bc0::/48", "localhost"]);
    // The AI key file is optional and separate from the settings file setup.sh rewrites.
    expect(lines.has("EnvironmentFile=-/etc/lockin/ai.env")).toBe(true);
    expect(readFileSync(join(DEPLOY, "setup.sh"), "utf8")).not.toContain("ai.env");
    expect(unit).toContain("ExecStart=/opt/lockin/lockin serve --data /var/lib/lockin");
  });

  test("the backup runs as lockin without network, from a daily timer", () => {
    const b = readFileSync(join(DEPLOY, "systemd/lockin-backup.service"), "utf8");
    expect(b).toMatch(/^User=lockin$/m);
    expect(b).toMatch(/^PrivateNetwork=yes$/m);
    expect(readFileSync(join(DEPLOY, "systemd/lockin-backup.timer"), "utf8")).toMatch(/^Persistent=true$/m);
  });

  test("logs go to their own namespace and share the CPU (shared server)", () => {
    expect(lines.has("LogNamespace=lockin")).toBe(true);
    expect(lines.has("CPUQuota=150%")).toBe(true);
  });

  test("the off-server copy follows a good backup, reads root-only credentials, and is idle without them", () => {
    expect(readFileSync(join(DEPLOY, "systemd/lockin-backup.service"), "utf8")).toMatch(/^OnSuccess=lockin-offsite.service$/m);
    const o = readFileSync(join(DEPLOY, "systemd/lockin-offsite.service"), "utf8");
    for (const want of [/^ConditionPathExists=\/etc\/lockin\/r2.env$/m, /^LoadCredential=r2:\/etc\/lockin\/r2.env$/m, /^User=lockin$/m, /^ProtectSystem=strict$/m, /^NoNewPrivileges=yes$/m]) expect(o).toMatch(want);
    expect(o).not.toMatch(/^EnvironmentFile=/m);
  });

  test("journal retention is 30 days (SA-17)", () => {
    expect(readFileSync(join(DEPLOY, "journald-lockin.conf"), "utf8")).toMatch(/^MaxRetentionSec=30day$/m);
  });
});

describe("LI-SEC-04: setup checks where a downloaded binary was built", () => {
  const setup = readFileSync(join(DEPLOY, "setup.sh"), "utf8");
  test("the attestation must come from the release workflow on main of the repo, before install", () => {
    expect(setup).toContain('gh attestation verify "$file" -R "$repo"');
    expect(setup).toContain('--signer-workflow "$repo/.github/workflows/release.yml" --source-ref refs/heads/main');
    const download = setup.indexOf('sha256sum -c --quiet "$asset.sha256"');
    expect(setup.indexOf('check_provenance "$tmp/$asset"')).toBeGreaterThan(download);
    expect(setup.indexOf('check_provenance "$tmp/$asset"')).toBeLessThan(setup.indexOf('install -m 755 "$new"'));
  });
  test("--provenance require refuses without a signed-in gh; only auto, require, skip are accepted", () => {
    expect(setup).toContain("--provenance require: install the GitHub CLI");
    expect(setup).toContain('case "$provenance" in auto|require|skip)');
  });
});

describe.skipIf(!HAS_SQLITE)("backup and restore", () => {
  /** A data folder like a running server's: 0700 folders, 0600 files, a database with unflushed WAL writes. */
  function dataFolder() {
    const data = join(temp(), "data");
    for (const d of ["", "quizzes/pilot", "theme/assets", "backups"]) mkdirSync(join(data, d), { recursive: true, mode: 0o700 });
    writeFileSync(join(data, "auth.json"), '{"hash":"x"}\n', { mode: 0o600 });
    writeFileSync(join(data, "quizzes/pilot/quiz.json"), '{"title":"Pilot"}\n', { mode: 0o600 });
    writeFileSync(join(data, "backups/old-note.txt"), "not backed up\n", { mode: 0o600 });
    const db = new Database(join(data, "lockin.db"));
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA wal_autocheckpoint = 0");
    db.exec("CREATE TABLE answers (team TEXT, answer TEXT)");
    db.exec("INSERT INTO answers VALUES ('Quizzy Rascals', 'Paris')");
    // The tables restore.sh touches (LI-SEC-05), as in the real schema.
    db.exec("CREATE TABLE host_sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER, last_seen_at INTEGER, expires_at INTEGER)");
    db.exec("INSERT INTO host_sessions VALUES ('old-session', 1, 1, 9999999999999)");
    db.exec("CREATE TABLE teams (id TEXT, token_hash TEXT)");
    db.exec("INSERT INTO teams VALUES ('t1', 'phone-token-hash')");
    db.exec("CREATE TABLE venue_teams (id TEXT, key_hash TEXT)");
    db.exec("INSERT INTO venue_teams VALUES ('v1', 'team-key-hash')");
    writeFileSync(join(data, "displays.json"), '{"tokens":[]}\n', { mode: 0o600 });
    chmodSync(join(data, "lockin.db"), 0o600);
    return { data, db };
  }

  test("a backup holds the WAL's writes and keeps the modes; restore brings it back", () => {
    const { data, db } = dataFolder();
    try {
      expect(statSync(join(data, "lockin.db-wal")).size).toBeGreaterThan(0);
      // Two older archives; with --keep 2 the oldest goes.
      for (const n of ["lockin-backup-20200101-000000.tar.gz", "lockin-backup-20200102-000000.tar.gz"]) writeFileSync(join(data, "backups", n), "", { mode: 0o600 });
      const r = run([join(DEPLOY, "backup.sh"), "--data", data, "--keep", "2"]);
      expect(r.code).toBe(0);
      const archives = readdirSync(join(data, "backups")).filter((f) => f.endsWith(".tar.gz")).sort();
      expect(archives.length).toBe(2);
      expect(archives[0]).toBe("lockin-backup-20200102-000000.tar.gz");
      const archive = join(data, "backups", archives[1]!);
      expect(mode(archive)).toBe("600");
      expect(mode(join(data, "backups"))).toBe("700");

      const listing = run(["tar", "-tvzf", archive]).out;
      expect(listing).not.toContain("old-note.txt");
      expect(listing).not.toContain("lockin.db-wal");
      for (const line of listing.trim().split("\n")) expect(line).toMatch(/^(-rw-------|drwx------) /);

      // Restore into a fresh server's folder, which already has its own backups.
      const target = join(temp(), "data");
      mkdirSync(join(target, "backups"), { recursive: true, mode: 0o700 });
      writeFileSync(join(target, "backups/keep-me.txt"), "x");
      writeFileSync(join(target, "setup-code"), "ABCD2345", { mode: 0o600 });
      const rr = run([join(DEPLOY, "restore.sh"), archive, "--data", target, "--no-service"]);
      expect(rr.code).toBe(0);
      const restored = new Database(join(target, "lockin.db"), { readonly: true });
      expect(restored.query("SELECT answer FROM answers").all()).toEqual([{ answer: "Paris" }]);
      // LI-SEC-05: console sign-ins don't come back; team keys and pairings do (standard restore)
      expect(restored.query("SELECT COUNT(*) AS n FROM host_sessions").get()).toEqual({ n: 0 });
      expect(restored.query("SELECT token_hash FROM teams").get()).toEqual({ token_hash: "phone-token-hash" });
      expect(restored.query("SELECT key_hash FROM venue_teams").get()).toEqual({ key_hash: "team-key-hash" });
      restored.close();
      expect(existsSync(join(target, "displays.json"))).toBe(true);
      expect(rr.out).toContain("sign in again");
      expect(readFileSync(join(target, "quizzes/pilot/quiz.json"), "utf8")).toContain("Pilot");
      expect(mode(target)).toBe("700");
      expect(mode(join(target, "auth.json"))).toBe("600");
      expect(mode(join(target, "lockin.db"))).toBe("600");
      expect(mode(join(target, "quizzes/pilot"))).toBe("700");
      expect(readFileSync(join(target, "backups/keep-me.txt"), "utf8")).toBe("x");
      // What was there is moved aside, not deleted.
      const aside = readdirSync(join(target, "..")).find((f) => f.startsWith("data.before-restore-"));
      expect(aside).toBeDefined();
      expect(readFileSync(join(target, "..", aside!, "setup-code"), "utf8")).toBe("ABCD2345");
    } finally {
      db.close();
    }
  });

  test("LI-SEC-05: restore --incident also drops the password, display pairings and team keys", () => {
    const { data, db } = dataFolder();
    try {
      expect(run([join(DEPLOY, "backup.sh"), "--data", data]).code).toBe(0);
      const archive = join(data, "backups", readdirSync(join(data, "backups")).filter((f) => f.endsWith(".tar.gz"))[0]!);
      const target = join(temp(), "data");
      const rr = run([join(DEPLOY, "restore.sh"), archive, "--incident", "--data", target, "--no-service"]);
      expect(rr.code).toBe(0);
      expect(rr.out).toContain("setup-code");
      // UI-75: --no-service restores into the caller's own folder, so the hint has no sudo -u or /opt path
      expect(rr.out).toContain(`lockin setup-code --data ${target}`);
      expect(rr.out).not.toContain("sudo -u");
      expect(existsSync(join(target, "auth.json"))).toBe(false);
      expect(existsSync(join(target, "displays.json"))).toBe(false);
      const restored = new Database(join(target, "lockin.db"), { readonly: true });
      expect(restored.query("SELECT COUNT(*) AS n FROM host_sessions").get()).toEqual({ n: 0 });
      expect(restored.query("SELECT token_hash FROM teams").get()).toEqual({ token_hash: null });
      expect(restored.query("SELECT key_hash FROM venue_teams").get()).toEqual({ key_hash: null });
      expect(restored.query("SELECT answer FROM answers").all()).toEqual([{ answer: "Paris" }]);   // data stays
      restored.close();
      expect(readFileSync(join(target, "quizzes/pilot/quiz.json"), "utf8")).toContain("Pilot");
    } finally {
      db.close();
    }
  });

  /** A tar.gz with one lockin-backup-* folder holding an empty lockin.db, plus `extra` done in that folder first. */
  function craft(extra: (dir: string, top: string) => string[]): { archive: string; target: string } {
    const dir = temp();
    const top = "lockin-backup-20260101-000000";
    mkdirSync(join(dir, top), { mode: 0o700 });
    new Database(join(dir, top, "lockin.db")).close();
    const args = extra(dir, top);
    const archive = join(dir, "crafted.tar.gz");
    expect(run(["tar", "-C", dir, "-czf", archive, ...args]).code).toBe(0);
    const target = join(temp(), "data");
    mkdirSync(target, { recursive: true, mode: 0o700 });
    writeFileSync(join(target, "keep.txt"), "current data");
    return { archive, target };
  }

  test("LI-SEC-06: restore refuses links, special bits, duplicates and database side files, before touching the data", () => {
    const cases: [string, (dir: string, top: string) => string[], string][] = [
      ["a symlink", (dir, top) => { symlinkSync("/etc/passwd", join(dir, top, "theme")); return [top]; }, "links or special files"],
      ["a hard link", (dir, top) => { writeFileSync(join(dir, top, "a.txt"), "x"); linkSync(join(dir, top, "a.txt"), join(dir, top, "b.txt")); return [top]; }, "links or special files"],
      ["a setuid file", (dir, top) => { writeFileSync(join(dir, top, "s.sh"), "x"); chmodSync(join(dir, top, "s.sh"), 0o4755); return [top]; }, "setuid"],
      ["a name twice", (_dir, top) => ["--hard-dereference", top, `${top}/lockin.db`], "same name twice"],
      ["a WAL file", (dir, top) => { writeFileSync(join(dir, top, "lockin.db-wal"), "x"); return [top]; }, "side files"],
    ];
    for (const [what, extra, says] of cases) {
      const { archive, target } = craft(extra);
      const r = run([join(DEPLOY, "restore.sh"), archive, "--data", target, "--no-service"]);
      expect(r.code, what).not.toBe(0);
      expect(r.out, what).toContain(says);
      expect(readFileSync(join(target, "keep.txt"), "utf8"), what).toBe("current data");   // nothing moved
      expect(readdirSync(join(target, "..")).some((f) => f.startsWith("data.before-restore-")), what).toBe(false);
    }
  });

  test("LI-SEC-06: restored files get private modes, whatever the archive said", () => {
    const { archive, target } = craft((dir, top) => {
      mkdirSync(join(dir, top, "quizzes"), { mode: 0o777 });
      writeFileSync(join(dir, top, "quizzes/q.json"), "{}");
      chmodSync(join(dir, top, "quizzes/q.json"), 0o666);
      return [top];
    });
    const r = run([join(DEPLOY, "restore.sh"), archive, "--data", target, "--no-service"]);
    expect(r.code).toBe(0);
    expect(mode(join(target, "quizzes"))).toBe("700");
    expect(mode(join(target, "quizzes/q.json"))).toBe("600");
  });

  test("restore refuses an archive with paths outside its folder", () => {
    const dir = temp();
    mkdirSync(join(dir, "lockin-backup-20260101-000000"), { mode: 0o700 });
    writeFileSync(join(dir, "lockin-backup-20260101-000000/lockin.db"), "");
    writeFileSync(join(dir, "evil.txt"), "x");
    const bad = join(dir, "bad.tar.gz");
    expect(run(["tar", "-C", dir, "-czf", bad, "lockin-backup-20260101-000000", "evil.txt"]).code).toBe(0);
    const target = join(temp(), "data");
    const r = run([join(DEPLOY, "restore.sh"), bad, "--data", target, "--no-service"]);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("outside");

    const notOurs = join(dir, "other.tar.gz");
    expect(run(["tar", "-C", dir, "-czf", notOurs, "evil.txt"]).code).toBe(0);
    const r2 = run([join(DEPLOY, "restore.sh"), notOurs, "--data", target, "--no-service"]);
    expect(r2.code).not.toBe(0);
    expect(r2.out).toContain("does not look like a Lock-In backup");
  });

  test("backup refuses a folder that is not a Lock-In data folder", () => {
    const r = run([join(DEPLOY, "backup.sh"), "--data", temp()]);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("no lockin.db");
  });
});

describe("off-server copy", () => {
  const ACCOUNT = "0123456789abcdef0123456789abcdef";
  const SECRET = "s3cretValue/With+Chars=";
  /** A data folder with two archives, credentials, and a stand-in curl that records what it was given. */
  function setup(creds: string) {
    const dir = temp();
    const data = join(dir, "data");
    mkdirSync(join(data, "backups"), { recursive: true, mode: 0o700 });
    for (const n of ["lockin-backup-20261123-050000.tar.gz", "lockin-backup-20261124-050000.tar.gz"]) writeFileSync(join(data, "backups", n), "x", { mode: 0o600 });
    const credFile = join(dir, "r2.env");
    writeFileSync(credFile, creds, { mode: 0o600 });
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const log = join(dir, "curl.log");
    writeFileSync(join(bin, "curl"), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > ${JSON.stringify(log)}\necho '--stdin--' >> ${JSON.stringify(log)}\ncat >> ${JSON.stringify(log)}\n`, { mode: 0o755 });
    const go = () => {
      const p = Bun.spawnSync([join(DEPLOY, "offsite.sh"), "--data", data, "--credentials", credFile], {
        stdout: "pipe", stderr: "pipe", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
    };
    return { go, log };
  }
  const GOOD = `R2_ACCOUNT_ID=${ACCOUNT}\nR2_BUCKET=lockin-backups\nR2_ACCESS_KEY_ID=abc123\nR2_SECRET_ACCESS_KEY=${SECRET}\n`;

  test("uploads the newest archive, signed, with the secret only on standard input", () => {
    const { go, log } = setup(GOOD);
    const r = go();
    expect(r.code).toBe(0);
    expect(r.out).toContain("copied lockin-backup-20261124-050000.tar.gz");
    const [args, stdin] = readFileSync(log, "utf8").split("--stdin--\n") as [string, string];
    expect(args).toContain(`https://${ACCOUNT}.r2.cloudflarestorage.com/lockin-backups/lockin-backup-20261124-050000.tar.gz`);
    expect(args).toContain("aws:amz:auto:s3");
    expect(args).toContain("=https");
    expect(args).not.toContain(SECRET);
    expect(stdin).toBe(`user = "abc123:${SECRET}"\n`);
  });

  test("refuses credentials that are missing or malformed, and never runs them as a script", () => {
    expect(setup(GOOD.replace(ACCOUNT, "not-an-account")).go().code).not.toBe(0);
    expect(setup(GOOD.replace("lockin-backups", "Bad_Bucket")).go().code).not.toBe(0);
    const { go, log } = setup(GOOD.replace("abc123", "$(touch /tmp/lockin-pwned)"));
    expect(go().code).not.toBe(0);
    expect(() => statSync(log)).toThrow();
  });
});
