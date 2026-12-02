// Builder AI jobs: Bouncer's checks and Brewmaster's brews take from a few seconds to a couple
// of minutes (web searches), longer than Bun's idle timeout or a Cloudflare proxy holds a
// request open. So the builder starts a job with a POST and asks for it every 2 seconds.
// Jobs live in memory only: a restart forgets them, and the builder says "try again".

import type { AiFeature } from "../../shared/formats.ts";
import type { AiJob } from "../../shared/ai-api.ts";
import { AiError } from "./provider.ts";

/** A finished job is kept this long for the builder to collect. */
const KEEP_MS = 15 * 60_000;
/** At most this many jobs are remembered; the oldest finished ones go first. */
const MAX_JOBS = 50;

interface Entry {
  feature: AiFeature;
  job: AiJob<unknown>;
  finishedAt: number | null;
}

export class AiJobs {
  private readonly jobs = new Map<string, Entry>();

  constructor(private readonly now: () => number, private readonly log: (m: string) => void) {}

  /** True while a job for this feature runs: one at a time, so a double tap never pays twice. */
  busy(feature: AiFeature): boolean {
    for (const e of this.jobs.values()) if (e.feature === feature && e.job.state === "running") return true;
    return false;
  }

  /**
   * Starts `run` and returns the job's id at once, or null while a job for this feature runs.
   * The check and the start happen together, with no await between them, so two requests whose
   * bodies arrive at the same time can't both start one (code review R02).
   */
  start<T>(feature: AiFeature, run: () => Promise<T>): string | null {
    this.prune();
    if (this.busy(feature)) return null;
    const id = crypto.randomUUID();
    const entry: Entry = { feature, job: { id, state: "running" }, finishedAt: null };
    this.jobs.set(id, entry);
    let p: Promise<T>;
    try {
      p = run();
    } catch (e) {
      p = Promise.reject(e);   // a run that throws straight away fails its job, not the request
    }
    p.then(
      (result) => { entry.job = { id, state: "done", result }; },
      (e) => {
        const err = e instanceof AiError ? { kind: e.kind, message: e.message } : { kind: "server_error", message: "Something went wrong on the server. Try again." };
        if (!(e instanceof AiError)) this.log(`AI job (${feature}) failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
        entry.job = { id, state: "failed", error: err };
      },
    ).finally(() => { entry.finishedAt = this.now(); });
    return id;
  }

  /** A job, or null once it is unknown or was finished longer ago than KEEP_MS (code review R06). */
  get(id: string): AiJob<unknown> | null {
    const e = this.jobs.get(id);
    if (!e) return null;
    if (e.finishedAt !== null && this.now() - e.finishedAt > KEEP_MS) {
      this.jobs.delete(id);
      return null;
    }
    return e.job;
  }

  private prune(): void {
    const now = this.now();
    for (const [id, e] of this.jobs) if (e.finishedAt !== null && now - e.finishedAt > KEEP_MS) this.jobs.delete(id);
    if (this.jobs.size < MAX_JOBS) return;
    const done = [...this.jobs].filter(([, e]) => e.finishedAt !== null).sort((a, b) => (a[1].finishedAt ?? 0) - (b[1].finishedAt ?? 0));
    for (const [id] of done.slice(0, this.jobs.size - MAX_JOBS + 1)) this.jobs.delete(id);
  }
}
