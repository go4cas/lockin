// AI help routes (docs/NOTES.md "AI features: agreed plan"): the status and spend that Venue
// settings shows, and the key test. The switches and the cap are venue settings (PUT /api/venue).
// The AiService itself is built by the composition root (services.ts) and features use
// app.services.ai.

import type { App } from "../app.ts";
import { errorResponse, json } from "../http.ts";
import { registerBuilderAi } from "./builder-routes.ts";

export { AiService } from "./service.ts";
export { AiError } from "./provider.ts";
export type { AiProvider, AskRequest, AskResult } from "./provider.ts";

/** The Test button: one test at a time, and at most one every 5 seconds. */
const TEST_GAP_MS = 5_000;

export function register(app: App): void {
  const ai = app.services.ai;
  let testing = false;
  let lastTest = -Infinity;

  app.onStart(() => {
    app.log(ai.keySet ? "AI help: an API key is set; the venue's switches decide what runs." : "AI help: no API key is set, so AI help can't run.");
  });

  app.route("GET", "/api/ai", () => json(ai.status()), { host: true });

  app.route("POST", "/api/ai/test", async () => {
    const now = app.clock.now();
    if (testing || now - lastTest < TEST_GAP_MS) return errorResponse(429, "too_soon", "A test is already running or just ran. Try again in a few seconds.");
    testing = true;
    lastTest = now;
    try {
      const result = await ai.test();
      return json({ result, status: ai.status() });
    } finally {
      testing = false;
    }
  }, { host: true });

  // Bouncer and Brewmaster, the quiz builder's AI help.
  registerBuilderAi(app);
}
