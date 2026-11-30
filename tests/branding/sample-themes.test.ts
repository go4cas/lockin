// Sample themes (Cas, 2026-11-30): two made-up pubs shipped in assets/sample-themes/ that a
// venue adds to its saved themes from Venue settings, Themes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { startTestServer, type TestServer } from "../helpers/server.ts";
import { validateTheme } from "../../src/shared/formats.ts";
import { checkAsset } from "../../src/server/branding/assets.ts";
import { contrast, INK } from "../../src/server/branding/derive.ts";
import { SAMPLE_THEMES, SAMPLE_THEME_DIR } from "../../src/server/branding/samples.ts";

const ROOT = join(import.meta.dir, "../..");
const read = (p: string) => new Uint8Array(readFileSync(join(ROOT, SAMPLE_THEME_DIR, p)));

describe("the shipped sample themes", () => {
  for (const id of SAMPLE_THEMES) {
    test(`${id} is a valid theme with its pictures, easy to read on the dark screens`, () => {
      const v = validateTheme(JSON.parse(new TextDecoder().decode(read(`${id}/theme.json`))));
      expect(v.ok).toBe(true);
      if (!v.ok) return;
      const t = v.value;
      expect(t.label).toBeTruthy();
      expect(t.name).toBe(t.label);
      expect(t.countdown).not.toBeNull();
      // The main colour is text and buttons on Ink: keep it well clear of AA (a near-black green failed at 1.09:1).
      expect(contrast(INK, t.colours.accent!)).toBeGreaterThanOrEqual(4.5);
      const logo = read(`${id}/${t.logo!.slice("assets/".length)}`);
      expect(checkAsset("logo", logo)).toEqual({ ok: true, ext: "svg" });
      const pic = read(`${id}/${t.displayBackground!.image.slice("assets/".length)}`);
      expect(checkAsset("displayBackground", pic)).toEqual({ ok: true, ext: "webp" });
      // Small, so the binary and the repo stay light.
      expect(logo.length).toBeLessThan(64 * 1024);
      expect(pic.length).toBeLessThan(150 * 1024);
      // Logos are drawn, with lettering as outlines: no scripts, links or fonts to fetch.
      const svg = new TextDecoder().decode(logo);
      expect(svg).not.toMatch(/<script|href=|<text|@import|url\(http/i);
    });
  }

  test("the console's list names the same samples as the server", () => {
    const js = readFileSync(join(ROOT, "public/host/brand/themes.js"), "utf8");
    for (const id of SAMPLE_THEMES) expect(js).toContain(`id: "${id}"`);
    expect(statSync(join(ROOT, SAMPLE_THEME_DIR)).isDirectory()).toBe(true);
  });
});

describe("POST /api/themes/samples", () => {
  let s: TestServer;
  let cookie: string;
  beforeAll(async () => {
    s = await startTestServer();
    cookie = await s.signIn();
  });
  afterAll(async () => { await s.stop(); });

  const add = (body: unknown, origin?: string) =>
    s.fetch("/api/themes/samples", { method: "POST", cookie, origin, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const list = async () => (await s.fetch("/api/themes", { cookie })).json();

  test("needs a session and a matching Origin", async () => {
    expect((await s.fetch("/api/themes/samples", { method: "POST", body: "{}" })).status).toBe(401);
    expect((await add({ samples: ["glitch-and-tonic"] }, "https://evil.example")).status).toBe(403);
  });

  test("refuses an empty or unknown pick", async () => {
    expect((await add({ samples: [] })).status).toBe(400);
    expect((await add({ samples: ["the-crown"] })).status).toBe(400);
    expect((await add({ samples: ["../theme"] })).status).toBe(400);
    expect((await list()).themes).toEqual([]);
  });

  test("adds both as saved themes with their pictures, without switching", async () => {
    const res = await add({ samples: ["magpie-and-lantern", "glitch-and-tonic"] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.added.map((t: { label: string }) => t.label).sort()).toEqual(["Glitch & Tonic", "The Magpie & Lantern"]);
    expect(body.skipped).toEqual([]);
    const l = await list();
    expect(l.inUse.isDefault).toBe(true);
    const magpie = l.themes.find((t: { slug: string }) => t.slug === "the-magpie-lantern");
    expect(magpie).toMatchObject({ name: "The Magpie & Lantern", accent: "#e3b563", countdown: "flip", picture: true, inUse: false });
    expect(magpie.logo).toMatch(/^assets\/logo-[0-9a-f]{10}\.svg$/);
    // The stored logo is served like any uploaded one.
    const logo = await s.fetch("/theme/" + magpie.logo);
    expect(logo.status).toBe(200);
  });

  test("adding again leaves the existing ones alone", async () => {
    const body = await (await add({ samples: ["glitch-and-tonic"] })).json();
    expect(body.added).toEqual([]);
    expect(body.skipped).toEqual(["Glitch & Tonic"]);
    expect((await list()).themes.length).toBe(2);
  });

  test("a sample can be used, and brings its venue name, colour, countdown and copy lines", async () => {
    const used = await s.fetch("/api/themes/glitch-tonic/use", { method: "POST", cookie, headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(used.status).toBe(200);
    const t = (await (await s.fetch("/api/theme", { cookie })).json()).theme;
    expect(t).toMatchObject({ label: "Glitch & Tonic", name: "Glitch & Tonic", colours: { accent: "#ff4fa0" }, countdown: "bar" });
    expect(t.copy.goodbye.mode).toBe("add");
    expect(t.displayBackground.image).toMatch(/^assets\/background-[0-9a-f]{10}\.webp$/);
  });
});
