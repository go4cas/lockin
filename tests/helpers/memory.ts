// How much memory a process is using (resident set size), for the load test's report.
// Linux says so in /proc, so a slim machine with no `ps` can still answer; elsewhere (a Mac)
// we ask `ps`. It is only ever printed, so a missing figure is "unknown" (null), never an error.

import { readFile } from "node:fs/promises";

/** Where to look. The tests point these elsewhere to stand in for other machines. */
export interface MemorySources {
  procDir?: string;
  ps?: string;
  /** How long `ps` gets before it is killed. */
  psTimeoutMs?: number;
}

/** The process's resident memory in MB, or null when it can't be told. Never throws. */
export async function residentMemoryMb(pid: number, { procDir = "/proc", ps = "ps", psTimeoutMs = 2000 }: MemorySources = {}): Promise<number | null> {
  const kb = await fromProc(procDir, pid) ?? await fromPs(ps, pid, psTimeoutMs);
  return kb === null ? null : kb / 1024;
}

/** The load test's report line for that figure. */
export function rssLine(mb: number | null): string {
  return `server RSS at end: ${mb === null ? "unknown" : `${Math.round(mb)} MB`}`;
}

/** `VmRSS:     51234 kB` in /proc/<pid>/status. A stopped process has no file, or no such line. */
async function fromProc(procDir: string, pid: number): Promise<number | null> {
  try {
    const status = await readFile(`${procDir}/${pid}/status`, "utf8");
    return positive(/^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1]);
  } catch {
    return null;
  }
}

/** `ps -o rss=` prints the figure alone, in kB. A `ps` that hasn't exited by the deadline is killed. */
async function fromPs(ps: string, pid: number, timeoutMs: number): Promise<number | null> {
  try {
    const proc = Bun.spawn([ps, "-o", "rss=", "-p", String(pid)], {
      stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: timeoutMs, killSignal: "SIGKILL",
    });
    // the exit code first: after a kill, something ps started could still hold the output open
    if (await proc.exited !== 0) return null;
    return positive((await new Response(proc.stdout).text()).trim());
  } catch {
    return null;   // no ps
  }
}

function positive(text: string | undefined): number | null {
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
}
