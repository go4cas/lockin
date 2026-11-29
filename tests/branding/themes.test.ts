// H-22: saved themes, the theme switcher, theme export and import (TECH-SPEC 5.3, 9.2).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { startTestServer, type TestServer } from "../helpers/server.ts";
import { themeSlug } from "../../src/shared/formats.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 9, 9]);
const HTML = new TextEncoder().encode("<html><body>not a picture</body></html>");
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

let s: TestServer;
let cookie: string;

beforeAll(async () => {
  s = await startTestServer();
  cookie = await s.signIn();
});
afterAll(async () => { await s.stop(); });

const send = (path: string, method: string, body?: unknown) =>
  s.fetch(path, { method, cookie, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const list = async () => (await s.fetch("/api/themes", { cookie })).json();
const theme = async () => (await (await s.fetch("/api/theme", { cookie })).json()).theme;
const putTheme = (t: unknown) => send("/api/theme", "PUT", { theme: t });
async function upload(kind: string, bytes: Uint8Array): Promise<string> {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", new File([bytes as Uint8Array<ArrayBuffer>], "x"));
  return (await (await s.fetch("/api/theme/assets", { method: "POST", body: form, cookie })).json()).file;
}
const savedDir = () => join(s.dataDir, "theme", "saved");

describe("themeSlug", () => {
  test("makes a file name from a theme's name", () => {
    expect(themeSlug("Christmas 2026!")).toBe("christmas-2026");
    expect(themeSlug("  Café Nights ")).toBe("cafe-nights");
    expect(themeSlug("🎄")).toBe("theme");
    expect(themeSlug("a".repeat(60)).length).toBe(40);
  });
});

describe("routes need a session and a matching Origin", () => {
  for (const [method, path] of [["GET", "/api/themes"], ["POST", "/api/themes"], ["POST", "/api/theme/name"], ["GET", "/api/theme/export"],
    ["PUT", "/api/themes/x/name"], ["POST", "/api/themes/x/use"], ["DELETE", "/api/themes/x"], ["GET", "/api/themes/x/export"], ["POST", "/api/themes/import"]]) {
    test(`${method} ${path} answers 401 when signed out`, async () => {
      const res = await s.fetch(path!, { method, body: method === "GET" || method === "DELETE" ? undefined : "{}" });
      expect(res.status).toBe(401);
    });
  }
  test("an import from another site is refused", async () => {
    const res = await s.fetch("/api/themes/import", { method: "POST", cookie, origin: "https://evil.example", body: "{}" });
    expect(res.status).toBe(403);
  });
});

describe("saved themes and the switcher", () => {
  test("a fresh server has Lock-In's look in use and no saved themes", async () => {
    const body = await list();
    expect(body).toEqual({ inUse: { label: null, slug: null, isDefault: true }, themes: [] });
  });

  test("an old theme.json (no label) still loads, and switching away is refused until it has a name", async () => {
    // As written before themes: no label field.
    mkdirSync(join(s.dataDir, "theme"), { recursive: true });
    writeFileSync(join(s.dataDir, "theme", "theme.json"), JSON.stringify({ format: "lockin.theme/1", name: "The Example Arms", colours: { accent: "#d9a441" }, copy: {} }));
    const t = await theme();
    expect(t.label).toBeNull();
    expect(t.name).toBe("The Example Arms");
    const body = await list();
    expect(body.inUse).toEqual({ label: null, slug: null, isDefault: false });
  });

  test("naming the theme in use saves it as a theme", async () => {
    const res = await send("/api/theme/name", "POST", { label: "Regular" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.inUse.label).toBe("Regular");
    expect(body.themes).toHaveLength(1);
    expect(body.themes[0]).toMatchObject({ slug: "regular", label: "Regular", name: "The Example Arms", accent: "#d9a441", inUse: true });
    expect((await theme()).label).toBe("Regular");
    const saved = JSON.parse(readFileSync(join(savedDir(), "regular.json"), "utf8"));
    expect(saved).toEqual(await theme());
  });

  test("a copy of the theme in use does not change the theme in use", async () => {
    const res = await send("/api/themes", "POST", { label: "Christmas" });
    expect(res.status).toBe(200);
    expect((await res.json()).label).toBe("Christmas");
    expect((await theme()).label).toBe("Regular");
    const body = await list();
    expect(body.themes.map((t: { label: string }) => t.label)).toEqual(["Christmas", "Regular"]);
  });

  test("a name that is taken (or makes the same file name) is refused", async () => {
    const res = await send("/api/themes", "POST", { label: "christmas!" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain('"Christmas"');
    expect((await send("/api/themes", "POST", { label: "" })).status).toBe(400);
    expect((await send("/api/themes", "POST", { label: "x".repeat(41) })).status).toBe(400);
  });

  test("switching copies the saved theme into theme.json, and Branding's save keeps its copy in step", async () => {
    // Change the theme in use first: its saved copy follows the save.
    expect((await putTheme({ ...(await theme()), colours: { accent: "#123456" } })).status).toBe(200);
    expect(JSON.parse(readFileSync(join(savedDir(), "regular.json"), "utf8")).colours.accent).toBe("#123456");

    const before = s.app.services.branding.themeVersion();
    const res = await send("/api/themes/christmas/use", "POST", {});
    expect(res.status).toBe(200);
    const t = await theme();
    expect(t.label).toBe("Christmas");
    expect(t.colours.accent).toBe("#d9a441");
    expect(s.app.services.branding.themeVersion()).not.toBe(before);
    // Edits in Branding now change Christmas, not Regular.
    expect((await putTheme({ ...t, colours: { accent: "#c8102e" } })).status).toBe(200);
    expect(JSON.parse(readFileSync(join(savedDir(), "christmas.json"), "utf8")).colours.accent).toBe("#c8102e");
    expect(JSON.parse(readFileSync(join(savedDir(), "regular.json"), "utf8")).colours.accent).toBe("#123456");
    // And back: nothing was lost.
    expect((await send("/api/themes/regular/use", "POST", {})).status).toBe(200);
    expect((await theme()).colours.accent).toBe("#123456");
  });

  test("a hand edit of theme.json reaches its saved copy before a switch", async () => {
    const t = await theme();
    writeFileSync(join(s.dataDir, "theme", "theme.json"), JSON.stringify({ ...t, countdown: "flip" }, null, 2) + "\n");
    expect((await send("/api/themes/christmas/use", "POST", {})).status).toBe(200);
    expect(JSON.parse(readFileSync(join(savedDir(), "regular.json"), "utf8")).countdown).toBe("flip");
    expect((await send("/api/themes/regular/use", "POST", {})).status).toBe(200);
  });

  test("renaming the theme in use renames its file and theme.json's label", async () => {
    const res = await send("/api/themes/regular/name", "PUT", { label: "Every week" });
    expect(res.status).toBe(200);
    expect((await theme()).label).toBe("Every week");
    expect(existsSync(join(savedDir(), "regular.json"))).toBe(false);
    expect(existsSync(join(savedDir(), "every-week.json"))).toBe(true);
    // A Branding save afterwards keeps the new name (the page sends the label back).
    expect((await putTheme(await theme())).status).toBe(200);
    expect(readdirSync(savedDir()).sort()).toEqual(["christmas.json", "every-week.json"]);
  });

  test("renaming a theme not in use", async () => {
    expect((await send("/api/themes/christmas/name", "PUT", { label: "Xmas" })).status).toBe(200);
    expect((await theme()).label).toBe("Every week");
    expect(JSON.parse(readFileSync(join(savedDir(), "xmas.json"), "utf8")).label).toBe("Xmas");
    expect((await send("/api/themes/xmas/name", "PUT", { label: "Every Week" })).status).toBe(409);
  });

  test("the theme in use cannot be deleted; another can", async () => {
    const res = await send("/api/themes/every-week", "DELETE");
    expect(res.status).toBe(409);
    expect((await send("/api/themes/nope", "DELETE")).status).toBe(404);
    expect((await send("/api/themes/..%2Fauth", "DELETE")).status).toBe(404);
    expect((await send("/api/themes/xmas", "DELETE")).status).toBe(200);
    expect((await list()).themes.map((t: { slug: string }) => t.slug)).toEqual(["every-week"]);
  });

  test("Lock-In default is always there to switch back to, and needs no name to switch away from", async () => {
    expect((await s.fetch("/api/theme/default/use", { method: "POST", body: "{}" })).status).toBe(401);
    const res = await send("/api/theme/default/use", "POST", {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.inUse).toEqual({ label: null, slug: null, isDefault: true });
    expect(body.themes.every((t: { inUse: boolean }) => !t.inUse)).toBe(true);
    const t = await theme();
    expect(t.label).toBeNull();
    expect(t.name).toBeNull();
    expect(t.colours.accent).toBeNull();
    // Nothing was lost: the theme that was in use is still saved, and switching back needs no name.
    expect(body.themes.map((x: { slug: string }) => x.slug)).toContain("every-week");
    expect((await send("/api/themes/every-week/use", "POST", {})).status).toBe(200);
    expect((await theme()).label).toBe("Every week");
  });

  test("after Branding changes Lock-In default, the result must be named before switching", async () => {
    expect((await send("/api/theme/default/use", "POST", {})).status).toBe(200);
    expect((await putTheme({ ...(await theme()), name: "Somewhere" })).status).toBe(200);
    const res = await send("/api/themes/every-week/use", "POST", {});
    expect(res.status).toBe(409);
    expect((await send("/api/theme/default/use", "POST", {})).status).toBe(409);
    expect((await send("/api/theme/name", "POST", { label: "Somewhere" })).status).toBe(200);
    expect((await send("/api/themes/every-week/use", "POST", {})).status).toBe(200);
    expect((await send("/api/themes/somewhere", "DELETE")).status).toBe(200);
  });

  test("a saved file that does not validate is listed with its problem and cannot be used", async () => {
    writeFileSync(join(savedDir(), "broken.json"), "{ not json");
    const body = await list();
    const broken = body.themes.find((t: { slug: string }) => t.slug === "broken");
    expect(broken.problem).toContain("could not be read");
    expect((await send("/api/themes/broken/use", "POST", {})).status).toBe(422);
    expect((await send("/api/themes/broken", "DELETE")).status).toBe(200);
  });
});

describe("export and import", () => {
  let exported: any;

  test("export is one file with the theme and its pictures, and nothing else", async () => {
    const logo = await upload("logo", PNG);
    const bg = await upload("displayBackground", JPEG);
    expect((await putTheme({ ...(await theme()), logo, displayBackground: { image: bg } })).status).toBe(200);

    const res = await s.fetch("/api/themes/every-week/export", { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="every-week.lockin-theme.json"');
    exported = await res.json();
    expect(Object.keys(exported)).toEqual(["format", "exportedBy", "theme", "assets"]);
    expect(exported.format).toBe("lockin.theme-export/1");
    expect(exported.exportedBy).toMatch(/^Lock-In \d+\.\d+\.\d+/);
    expect(exported.theme.label).toBe("Every week");
    expect(Object.keys(exported.assets).sort()).toEqual([logo.slice(7), bg.slice(7)].sort());
    expect(exported.assets[logo.slice(7)]).toBe(b64(PNG));
    // No secrets: the password hash and display tokens never appear.
    const text = JSON.stringify(exported);
    for (const secret of ["auth", "hash", "token", "password", "prizes"]) expect(text.toLowerCase()).not.toContain(secret);

    const current = await s.fetch("/api/theme/export", { cookie });
    expect(current.status).toBe(200);
    expect((await current.json()).theme).toEqual(exported.theme);
  });

  test("import adds a saved theme (with a free name), stores its pictures, and does not switch", async () => {
    const res = await s.fetch("/api/themes/import?name=every-week.lockin-theme.json", { method: "POST", cookie, body: JSON.stringify(exported) });
    expect(res.status).toBe(200);
    const added = await res.json();
    expect(added.label).toBe("Every week (2)");
    expect(added.inUse).toBe(false);
    expect((await theme()).label).toBe("Every week");
    const saved = JSON.parse(readFileSync(join(savedDir(), `${added.slug}.json`), "utf8"));
    expect(saved.logo).toBe(exported.theme.logo);   // same bytes, same content-named file
    expect(s.app.services.branding.assetPath(saved.logo.slice(7))).not.toBeNull();
  });

  test("import on a server without the pictures writes them under new safe names", async () => {
    const other = await startTestServer();
    try {
      const c = await other.signIn();
      const evil = { ...exported, theme: { ...exported.theme, label: null, logo: "assets/logo.png" }, assets: { ...exported.assets, "logo.png": b64(PNG) } };
      const res = await other.fetch("/api/themes/import?name=Quiz_night.json", { method: "POST", cookie: c, body: JSON.stringify(evil) });
      expect(res.status).toBe(200);
      const added = await res.json();
      expect(added.label).toBe("Quiz night");
      expect(added.logo).toMatch(/^assets\/logo-[0-9a-f]{10}\.png$/);
      expect(existsSync(join(other.dataDir, "theme", "assets", "logo.png"))).toBe(false);
      // Then use it there.
      const used = await other.fetch(`/api/themes/${added.slug}/use`, { method: "POST", cookie: c, body: "{}" });
      expect([used.status, used.status === 200 ? "" : await used.text()]).toEqual([200, ""]);
    } finally {
      await other.stop();
    }
  });

  const bad: [string, unknown, number, string][] = [
    ["not JSON", "nope", 400, "not a Lock-In theme"],
    ["another kind of file", { format: "lockin.quiz/1" }, 400, "not a Lock-In theme"],
    ["a newer format", { format: "lockin.theme-export/9" }, 400, "newer Lock-In"],
    ["a theme with problems", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", colours: { accent: "red" } }, assets: {} }, 400, "main colour"],
    ["a picture that is not a picture", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", logo: "assets/logo.png" }, assets: { "logo.png": b64(HTML) } }, 415, "PNG, SVG or JPEG"],
    ["a JPEG named as the logo but sent as WebP-only background", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", displayBackground: { image: "assets/bg.png" } }, assets: { "bg.png": b64(HTML) } }, 415, "JPEG, PNG or WebP"],
    ["bad base64", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", logo: "assets/logo.png" }, assets: { "logo.png": "%%%%" } }, 400, "not readable"],
    ["a picture it names but does not include", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", logo: "assets/logo-0000000000.png" }, assets: {} }, 400, "does not include"],
    ["a path in the theme", { format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", logo: "assets/../auth.json" }, assets: {} }, 400, "logo"],
  ];
  for (const [what, body, status, message] of bad) {
    test(`import refuses ${what}`, async () => {
      const before = readdirSync(savedDir()).length;
      const res = await s.fetch("/api/themes/import", { method: "POST", cookie, body: typeof body === "string" ? body : JSON.stringify(body) });
      expect(res.status).toBe(status);
      expect((await res.json()).error.message).toContain(message);
      expect(readdirSync(savedDir()).length).toBe(before);
    });
  }

  test("import refuses a file over 12 MB", async () => {
    const res = await s.fetch("/api/themes/import", { method: "POST", cookie, body: "x".repeat(12 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
  });

  test("a plain theme.json from another server imports when it has no pictures", async () => {
    const res = await s.fetch("/api/themes/import?name=theme.json", { method: "POST", cookie, body: JSON.stringify({ format: "lockin.theme/1", name: "Elsewhere", colours: { accent: "#00ff00" } }) });
    expect(res.status).toBe(200);
    expect((await res.json()).label).toBe("theme");
  });

  test("an imported label is cleaned up and validated", async () => {
    const res = await s.fetch("/api/themes/import", { method: "POST", cookie, body: JSON.stringify({ format: "lockin.theme-export/1", theme: { format: "lockin.theme/1", label: "x".repeat(41) }, assets: {} }) });
    expect(res.status).toBe(400);
  });
});
