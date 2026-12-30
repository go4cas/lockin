import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { residentMemoryMb, rssLine } from "./memory.ts";

const dir = mkdtempSync(join(tmpdir(), "lockin-memory-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const noProc = join(dir, "no-proc");   // a machine without /proc, such as a Mac
const noPs = join(dir, "no-ps");       // a machine without ps

/** A stand-in `ps`: a shell script with the given body. */
function fakePs(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** A stand-in /proc holding one process's status file. */
function fakeProc(name: string, pid: number, status: string): string {
  const procDir = join(dir, name);
  mkdirSync(join(procDir, String(pid)), { recursive: true });
  writeFileSync(join(procDir, String(pid), "status"), status);
  return procDir;
}

/** A process that has already stopped, and been reaped. */
async function stoppedPid(): Promise<number> {
  const proc = Bun.spawn([process.execPath, "-e", "0"]);
  await proc.exited;
  return proc.pid;
}

describe("residentMemoryMb", () => {
  test.skipIf(process.platform !== "linux")("AC1 reads a running process's memory without ps, in MB", async () => {
    const own = process.memoryUsage.rss() / 1024 / 1024;
    const mb = await residentMemoryMb(process.pid, { ps: noPs });
    // within a factor of two of the runtime's own figure: kB or bytes would be 1024 times out
    expect(mb).toBeGreaterThan(own / 2);
    expect(mb).toBeLessThan(own * 2);
  });

  test("AC1 converts the kB in /proc to MB", async () => {
    const procDir = fakeProc("proc", 4321, "Name:\tbun\nVmPeak:\t  900000 kB\nVmRSS:\t   51200 kB\nThreads:\t9\n");
    expect(await residentMemoryMb(4321, { procDir, ps: noPs })).toBe(50);
  });

  test("AC2 asks ps where there is no /proc", async () => {
    // answers only the exact question, so wrong arguments give no figure
    const ps = fakePs("mac-ps", `[ "$*" = "-o rss= -p 4321" ] && echo "  20480"`);
    expect(await residentMemoryMb(4321, { procDir: noProc, ps })).toBe(20);
  });

  test("AC3 is unknown when neither /proc nor ps is there", async () => {
    expect(await residentMemoryMb(process.pid, { procDir: noProc, ps: noPs })).toBeNull();
  });

  test.each([
    ["fails", "exit 1"],
    ["prints nothing", "exit 0"],
    ["prints words", "echo unsupported option"],
    ["prints zero", "echo 0"],
  ])("AC3 is unknown when ps %s", async (name, body) => {
    const ps = fakePs(`ps-${name.replaceAll(" ", "-")}`, body);
    expect(await residentMemoryMb(4321, { procDir: noProc, ps })).toBeNull();
  });

  test("AC3 is unknown, and ps is killed, when ps does not exit", async () => {
    const pidFile = join(dir, "stalled-ps.pid");
    const ps = fakePs("ps-stalls", `echo $$ > "${pidFile}"\nexec sleep 30`);
    expect(await residentMemoryMb(4321, { procDir: noProc, ps, psTimeoutMs: 500 })).toBeNull();
    const psPid = Number(readFileSync(pidFile, "utf8"));
    expect(() => process.kill(psPid, 0)).toThrow();   // no such process
  });

  test("AC3 is unknown when the status file has no memory line", async () => {
    const procDir = fakeProc("zombie-proc", 4321, "Name:\tbun\nState:\tZ (zombie)\n");
    expect(await residentMemoryMb(4321, { procDir, ps: noPs })).toBeNull();
  });

  test("AC3 is unknown for a process that has already stopped", async () => {
    expect(await residentMemoryMb(await stoppedPid())).toBeNull();
  });
});

describe("rssLine", () => {
  test("AC4 prints the figure in whole MB", () => {
    expect(rssLine(87.6)).toBe("server RSS at end: 88 MB");
  });

  test("AC4 prints unknown when there is no figure", () => {
    expect(rssLine(null)).toBe("server RSS at end: unknown");
  });
});
