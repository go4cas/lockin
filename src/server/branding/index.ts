// B4: venue theme, venue settings, /theme.css and the copy pools
// (TECH-SPEC 5.3 to 5.5, 8.6, 9; docs/DESIGN-SYSTEM.md).
//
// The store and the copy picker are built by the composition root (services.ts,
// code review LI-020); other modules use app.services.branding and
// app.services.copyPicker.

import type { App } from "../app.ts";
import { COUNTDOWN_STYLES, validateTheme } from "../../shared/formats.ts";
import { UPLOAD_CSP, errorResponse, json, BodyTooLarge, readBodyBytes, readFormBody, readJsonBody } from "../http.ts";
import { ASSET_KINDS, ASSET_RULES, type AssetKind } from "./assets.ts";
import { themeCss } from "./theme-css.ts";
import { IMPORT_MAX_BYTES, type LibraryResult } from "./themes.ts";
import { addSampleThemes, isSampleThemeId } from "./samples.ts";

export { BrandingStore } from "./store.ts";

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml",
};

function cssResponse(req: Request, css: string): Response {
  const etag = `"${Bun.hash(css).toString(16)}"`;
  const headers = { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache", ETag: etag };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(req.method === "HEAD" ? null : css, { headers });
}

function problemsResponse(problems: { path: string; message: string }[]): Response {
  return Response.json({ error: { code: "invalid", message: problems[0]?.message ?? "Those settings are not valid.", problems } }, { status: 400 });
}

// Code review R04: theme and venue reads carry their version as an ETag; a save may send it back
// as If-Match, and is refused if the file changed since (another tab or device saved, or the
// Themes tab switched theme). Without If-Match a save goes through as before (older consoles).
const versioned = (version: string): ResponseInit => ({ headers: { ETag: `"${version}"`, "Cache-Control": "no-store" } });

function stale(req: Request, current: string): boolean {
  const want = req.headers.get("if-match");
  if (want === null) return false;
  return want.trim().replace(/^W\//, "").replace(/^"|"$/g, "") !== current;
}

function staleResponse(what: "theme" | "venue"): Response {
  const message = what === "theme"
    ? "The look was changed somewhere else (another tab or device, or a theme switch) since this page loaded, so your changes are not saved. Reload the page to see the latest, then make them again."
    : "These settings were changed somewhere else (another tab or device) since this page loaded, so your changes are not saved. Reload the page to see the latest, then make them again.";
  return errorResponse(409, "edited_elsewhere", message);
}

export function register(app: App): void {
  const store = app.services.branding;

  // --- public: the theme for every page ------------------------------------

  app.route("GET", "/theme.css", (req) => cssResponse(req, themeCss(store.theme(), { version: store.themeVersion() })));

  app.route("GET", "/theme/assets/:file", async (req, ctx) => {
    const path = store.assetPath(ctx.params.file ?? "");
    if (!path) return errorResponse(404, "not_found", "There is no such file.");
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
    const etag = `"${Bun.hash(bytes).toString(16)}"`;
    const ext = path.split(".").pop() ?? "";
    const headers = {
      "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
      "Content-Security-Policy": UPLOAD_CSP,
      "Cache-Control": "no-cache",
      ETag: etag,
    };
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return new Response(req.method === "HEAD" ? null : bytes, { headers });
  });

  // --- host API (9.2) ---------------------------------------------------------

  app.route("GET", "/api/theme", () => json({ theme: store.theme(), version: store.themeVersion(), countdownStyles: COUNTDOWN_STYLES, problems: store.themeProblems() }, versioned(store.themeVersion())), { host: true });

  app.route("PUT", "/api/theme", async (req) => {
    const body = await readJsonBody(req);
    if (!body || !("theme" in body)) return errorResponse(400, "bad_request", "Send the theme as { \"theme\": ... }.");
    if (stale(req, store.themeVersion())) return staleResponse("theme");
    const v = store.saveTheme(body.theme);
    if (!v.ok) return problemsResponse(v.problems);
    return json({ theme: v.value, version: store.themeVersion() }, versioned(store.themeVersion()));
  }, { host: true });

  app.route("POST", "/api/theme/assets", async (req) => {
    const length = Number(req.headers.get("content-length") ?? "0");
    if (length > 6 * 1024 * 1024) return errorResponse(413, "too_big", "That file is too big. Logos can be up to 2 MB, pictures up to 5 MB.");
    // Counted while it is read, so a chunked body is stopped at the limit too (SA-02).
    let form: FormData | null;
    try {
      form = await readFormBody(req, 6 * 1024 * 1024);
    } catch (e) {
      if (!(e instanceof BodyTooLarge)) throw e;
      return errorResponse(413, "too_big", "That file is too big. Logos can be up to 2 MB, pictures up to 5 MB.");
    }
    if (!form) return errorResponse(400, "bad_request", "Send the file as a form upload.");
    const kind = form.get("kind");
    if (typeof kind !== "string" || !(ASSET_KINDS as readonly string[]).includes(kind)) {
      return errorResponse(400, "bad_request", "Say which picture this is: the logo, the display background, the poster or a prize.");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") return errorResponse(400, "bad_request", "No file was sent.");
    if (file.size > ASSET_RULES[kind as AssetKind].maxBytes) {
      const rule = ASSET_RULES[kind as AssetKind];
      return errorResponse(413, "too_big", `The ${rule.label} must be ${rule.maxBytes / (1024 * 1024)} MB or smaller.`);
    }
    const saved = store.saveAsset(kind as AssetKind, new Uint8Array(await file.arrayBuffer()));
    if (!saved.ok) return errorResponse(saved.status, saved.code, saved.message);
    return json({ file: saved.file });
  }, { host: true });

  app.route("GET", "/api/venue", () => json(store.venue(), versioned(store.venueVersion())), { host: true });

  app.route("PUT", "/api/venue", async (req) => {
    const body = await readJsonBody(req);
    if (!body) return errorResponse(400, "bad_request", "Send the venue settings as JSON.");
    if (stale(req, store.venueVersion())) return staleResponse("venue");
    const v = store.saveVenue(body);
    if (!v.ok) return problemsResponse(v.problems);
    return json(v.value, versioned(store.venueVersion()));
  }, { host: true });

  // --- saved themes, switcher, export and import (H-22) ---------------------

  const themes = app.services.themes;
  const answer = <T>(r: LibraryResult<T>): Response => r.ok
    ? json(r.value)
    : Response.json({ error: { code: r.code, message: r.message, ...(r.problems ? { problems: r.problems } : {}) } }, { status: r.status });
  const labelOf = async (req: Request): Promise<unknown> => (await readJsonBody(req))?.label;
  const download = (r: ReturnType<typeof themes.exportFile>): Response => {
    if (!r.ok) return answer(r);
    return new Response(JSON.stringify(r.value.file, null, 2) + "\n", {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${r.value.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  };

  app.route("GET", "/api/themes", () => json(themes.list()), { host: true });
  app.route("POST", "/api/themes", async (req) => answer(themes.copyInUse(await labelOf(req))), { host: true });
  app.route("POST", "/api/theme/name", async (req) => answer(themes.nameInUse(await labelOf(req))), { host: true });
  app.route("POST", "/api/theme/default/use", () => answer(themes.useDefault()), { host: true });
  app.route("GET", "/api/theme/export", () => download(themes.exportFile(null)), { host: true });
  app.route("PUT", "/api/themes/:slug/name", async (req, ctx) => answer(themes.rename(ctx.params.slug ?? "", await labelOf(req))), { host: true });
  app.route("POST", "/api/themes/:slug/use", (_req, ctx) => answer(themes.use(ctx.params.slug ?? "")), { host: true });
  app.route("DELETE", "/api/themes/:slug", (_req, ctx) => answer(themes.remove(ctx.params.slug ?? "")), { host: true });
  app.route("GET", "/api/themes/:slug/export", (_req, ctx) => download(themes.exportFile(ctx.params.slug ?? "")), { host: true });

  // The file's text is the body. ?name= is the file's name, used when the theme has no label.
  app.route("POST", "/api/themes/import", async (req, ctx) => {
    let bytes: Uint8Array;
    try {
      bytes = await readBodyBytes(req, IMPORT_MAX_BYTES);
    } catch (e) {
      if (!(e instanceof BodyTooLarge)) throw e;
      return errorResponse(413, "too_big", "That theme file is too big. A theme file is at most 12 MB.");
    }
    const name = (ctx.url.searchParams.get("name") ?? "").replace(/\.json$/i, "").replace(/\.lockin-theme$/i, "").replace(/[-_]+/g, " ").trim();
    return answer(themes.importFile(bytes, name || undefined));
  }, { host: true });

  // Sample themes (Cas, 2026-11-30): adds shipped made-up pubs to the saved themes.
  // Body: { samples: ["magpie-and-lantern", "glitch-and-tonic"] }.
  app.route("POST", "/api/themes/samples", async (req) => {
    const body = await readJsonBody(req);
    const ids: unknown[] = body && Array.isArray(body.samples) ? body.samples : [];
    if (ids.length === 0 || ids.length > 10 || !ids.every(isSampleThemeId)) return errorResponse(400, "bad_request", "Pick at least one sample theme to add.");
    return answer(await addSampleThemes(app.files, themes, ids));
  }, { host: true });

  // Live preview (H-16): the CSS for an unsaved theme, scoped to the preview so it never restyles the console.
  app.route("GET", "/api/theme/preview.css", (req, ctx) => {
    const raw = ctx.url.searchParams.get("theme");
    let parsed: unknown;
    try {
      parsed = raw === null ? null : JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const v = validateTheme(parsed);
    if (!v.ok) {
      // SA-19: nothing from the request is echoed (the branding page validates with PUT /api/theme).
      return new Response("/* This theme is not valid. */\n", {
        status: 400, headers: { "Content-Type": "text/css; charset=utf-8" },
      });
    }
    return cssResponse(req, themeCss(v.value, { selector: ".lockin-preview" }));
  }, { host: true });
}
