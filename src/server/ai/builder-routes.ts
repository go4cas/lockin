// The quiz builder's AI help routes: Bouncer (H-33) and Brewmaster (H-32). Each starts a job
// and the builder asks for it every 2 seconds (jobs.ts says why). Host only. A feature that may
// not run (switch off, no key, monthly limit) answers 409 with the one line the builder shows.
//
//   GET  /api/ai/builder        which builder features may run now, and why not
//   POST /api/ai/bouncer        BouncerRequest  -> { job }
//   POST /api/ai/brewmaster     BrewRequest     -> { job }
//   GET  /api/ai/jobs/:id       AiJob

import type { App } from "../app.ts";
import { errorResponse, json, readJsonBody } from "../http.ts";
import type { AiFeature } from "../../shared/formats.ts";
import type { BuilderAiStatus } from "../../shared/ai-api.ts";
import { parseBouncerRequest, runBouncer } from "./bouncer.ts";
import { parseBrewRequest, runBrew } from "./brewmaster.ts";
import { AiJobs } from "./jobs.ts";

/** 30 questions with long accepted-answer lists fit easily. */
const MAX_BODY = 512 * 1024;
const NAMES: Record<AiFeature, string> = { brewmaster: "Brewmaster", bouncer: "Bouncer", ref: "The Ref", regular: "The Regular" };

export function registerBuilderAi(app: App): void {
  const ai = app.services.ai;
  const jobs = new AiJobs(() => app.clock.now(), app.log);
  const host = { host: true };
  const today = () => new Date(app.clock.now()).toISOString().slice(0, 10);

  /** "" when the feature may run, else the one line the builder shows under its button. */
  function whyNot(f: AiFeature): string {
    if (ai.canUse(f)) return "";
    const s = app.services.branding.venue().ai;
    if (!ai.keySet) return "AI help needs a key on the server (see the release guide, \"AI help\").";
    if (!s.enabled) return "AI help is off. Turn it on in Venue settings, AI help.";
    if (!s.features[f]) return `${NAMES[f]} is off. Turn it on in Venue settings, AI help.`;
    return "This month's AI limit is reached, so AI help is paused until next month.";
  }

  app.route("GET", "/api/ai/builder", () => {
    const status = (f: AiFeature) => { const why = whyNot(f); return { ok: why === "", why }; };
    const body: BuilderAiStatus = { bouncer: status("bouncer"), brewmaster: status("brewmaster") };
    return json(body);
  }, host);

  /** The checks every start does: may it run, is one already running, is the request sound. */
  async function start<R>(req: Request, f: AiFeature, parse: (v: unknown) => { ok: true; req: R } | { ok: false; message: string }, run: (r: R) => Promise<unknown>): Promise<Response> {
    const why = whyNot(f);
    if (why) return errorResponse(409, "ai_off", why);
    const busy = () => errorResponse(429, "busy", `${NAMES[f]} is already working on something. Wait for it to finish.`);
    if (jobs.busy(f)) return busy();   // early answer only; start() decides (R02)
    const body = await readJsonBody(req, MAX_BODY);
    const p = parse(body);
    if (!p.ok) return errorResponse(400, "bad_request", p.message);
    const job = jobs.start(f, () => run(p.req));
    return job === null ? busy() : json({ job });
  }

  app.route("POST", "/api/ai/bouncer", (req) => start(req, "bouncer", parseBouncerRequest, (r) => runBouncer(ai, "bouncer", r, today())), host);
  app.route("POST", "/api/ai/brewmaster", (req) => start(req, "brewmaster", parseBrewRequest, (r) => runBrew(ai, r, today())), host);

  app.route("GET", "/api/ai/jobs/:id", (_req, ctx) => {
    const job = jobs.get(ctx.params.id!);
    return job ? json(job) : errorResponse(404, "not_found", "That AI job is gone (the server restarted, or it finished a while ago). Try again.");
  }, host);
}
