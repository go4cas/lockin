// The host console as an installable web app (Cas, 2026-11-30): its own manifest at
// /host/manifest.webmanifest, linked from every console page. No service worker.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostManifest, manifest } from "../../src/server/phone/index.ts";
import { defaultTheme } from "../../src/shared/formats.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";

const ROOT = join(import.meta.dir, "../..");
let s: TestServer;

beforeAll(async () => { s = await startTestServer(); });
afterAll(async () => { await s.stop(); });

/** Every console page on disk: public/host/*.html and public/host/<section>/index.html. */
function hostPages(): string[] {
  const dir = join(ROOT, "public/host");
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith(".html")) out.push(`public/host/${e.name}`);
    if (e.isDirectory()) {
      try { readFileSync(join(dir, e.name, "index.html")); out.push(`public/host/${e.name}/index.html`); } catch { /* no page */ }
    }
  }
  return out.sort();
}

describe("host console manifest", () => {
  test("is public (browsers fetch manifests without cookies) and is its own app at /host", async () => {
    const res = await s.fetch("/host/manifest.webmanifest");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    const m = await res.json();
    expect(m.id).toBe("/host");
    expect(m.start_url).toBe("/host");
    expect(m.scope).toBe("/host");
    expect(m.display).toBe("standalone");
    expect(m.orientation).toBeUndefined();   // laptop or tablet, either way round
    expect(m.name).toBe("Lock-In host");
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512", "512x512"]);
    for (const icon of m.icons) expect((await s.fetch(icon.src)).status).toBe(200);
  });

  test("uses the venue's name and logo, and leaves the phone's manifest as it was", async () => {
    mkdirSync(join(s.dataDir, "theme"), { recursive: true });
    writeFileSync(join(s.dataDir, "theme", "theme.json"), JSON.stringify({ ...defaultTheme(), name: "The Example Arms", logo: "assets/logo-1a2b.png" }));
    const m = await (await s.fetch("/host/manifest.webmanifest")).json();
    expect(m.name).toBe("The Example Arms host");
    expect(m.icons[0]).toEqual({ src: "/theme/assets/logo-1a2b.png", sizes: "512x512", type: "image/png", purpose: "any" });
    const phone = await (await s.fetch("/manifest.webmanifest")).json();
    expect(phone.id).toBe("/");
    expect(phone.name).toBe("The Example Arms");
  });

  test("the two manifests never share an id or start page", () => {
    const theme = { ...defaultTheme(), name: "X" };
    expect(hostManifest(theme).id).not.toBe(manifest(theme).id);
    expect(hostManifest(theme).start_url).not.toBe(manifest(theme).start_url);
  });

  test("every console page links the console manifest, not the phone's", () => {
    const pages = hostPages();
    expect(pages.length).toBeGreaterThanOrEqual(9);
    for (const p of pages) {
      const html = readFileSync(join(ROOT, p), "utf8");
      expect(html, p).toContain('<link rel="manifest" href="/host/manifest.webmanifest">');
      expect(html, p).toContain('<link rel="apple-touch-icon" href="/static/phone/icons/apple-touch-icon.png">');
      expect(html, p).not.toContain('href="/manifest.webmanifest"');
    }
  });
});
