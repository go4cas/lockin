// Code review R04: a save from a page that is out of date (another tab or device saved since, or
// the Themes tab switched theme) is refused instead of quietly undoing the newer settings.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startTestServer, type TestServer } from "../helpers/server.ts";

let s: TestServer;
let cookie: string;
beforeAll(async () => { s = await startTestServer(); cookie = await s.signIn(); });
afterAll(async () => { await s.stop(); });

const get = async (path: string) => {
  const res = await s.fetch(path, { cookie });
  return { body: await res.json(), etag: res.headers.get("ETag") };
};
const put = (path: string, body: unknown, etag?: string | null) =>
  s.fetch(path, { method: "PUT", cookie, headers: { "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) }, body: JSON.stringify(body) });

describe("R04: venue settings", () => {
  test("two tabs load the same settings: the first save wins, the second is refused and changes nothing", async () => {
    const tabA = await get("/api/venue");
    const tabB = await get("/api/venue");
    expect(tabA.etag).toMatch(/^"[0-9a-f]{12}"$/);
    expect(tabB.etag).toBe(tabA.etag);
    const aiOn = { ...tabA.body, ai: { ...tabA.body.ai, enabled: true } };
    const first = await put("/api/venue", aiOn, tabA.etag);
    expect(first.status).toBe(200);
    const newTag = first.headers.get("ETag");
    expect(newTag).not.toBe(tabA.etag);
    const second = await put("/api/venue", { ...tabB.body, holding: { ...tabB.body.holding, panelSeconds: 20 } }, tabB.etag);
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("edited_elsewhere");
    const onDisk = JSON.parse(readFileSync(join(s.dataDir, "venue.json"), "utf8"));
    expect(onDisk.ai.enabled).toBe(true);   // AI is not switched off again
    expect(onDisk.holding.panelSeconds).toBe(12);
    // the first tab saves again with the version it got back; a weak ETag (a proxy) matches too
    const again = await put("/api/venue", { ...aiOn, holding: { ...aiOn.holding, panelSeconds: 15 } }, "W/" + newTag);
    expect(again.status).toBe(200);
    expect((await get("/api/venue")).etag).toBe(again.headers.get("ETag"));
  });

  test("a save without If-Match goes through as before (an older console)", async () => {
    const { body } = await get("/api/venue");
    expect((await put("/api/venue", { ...body, joinApproval: true })).status).toBe(200);
  });
});

describe("R04: theme", () => {
  test("a stale Branding save can't replace a theme switched in another tab", async () => {
    const start = await get("/api/theme");
    expect(start.etag).toBe(`"${start.body.version}"`);
    expect((await put("/api/theme", { theme: { ...start.body.theme, name: "The Anchor" } }, start.etag)).status).toBe(200);
    const tabA = await get("/api/theme");
    // another tab names the theme in use, then switches back to Lock-In default
    expect((await s.fetch("/api/theme/name", { method: "POST", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: "Quiz nights" }) })).status).toBe(200);
    expect((await s.fetch("/api/theme/default/use", { method: "POST", cookie })).status).toBe(200);
    const switched = readFileSync(join(s.dataDir, "theme", "theme.json"), "utf8");
    const res = await put("/api/theme", { theme: { ...tabA.body.theme, name: "Stale name" } }, tabA.etag);
    expect(res.status).toBe(409);
    expect(readFileSync(join(s.dataDir, "theme", "theme.json"), "utf8")).toBe(switched);
    const fresh = await get("/api/theme");
    const ok = await put("/api/theme", { theme: { ...fresh.body.theme, name: "The Crown" } }, fresh.etag);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("ETag")).toBe(`"${(await ok.json()).version}"`);
  });
});
