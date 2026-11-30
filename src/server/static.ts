// Static files and the host console's pages (TECH-SPEC 9.1).
// Files are read through a FileSource so that B8 can swap the disk for files
// embedded in the binary (TECH-SPEC 4.6) without touching the routes.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { App } from "./app.ts";
import { BUILDER_CSP, redirect } from "./http.ts";

/** Reads a file by its repo-relative path, e.g. "public/shared/base.css". */
export interface FileSource {
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
  exists(path: string): boolean;
}

export const REPO_ROOT = resolve(import.meta.dir, "../..");

export function diskSource(root: string = REPO_ROOT): FileSource {
  return {
    async read(path) {
      try {
        return new Uint8Array(await readFile(join(root, path)));
      } catch {
        return null;
      }
    },
    exists(path) {
      return existsSync(join(root, path));
    },
  };
}

export const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  ico: "image/x-icon",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
};

const CLIP_EXTS = new Set(["mp3", "m4a", "ogg", "wav", "mp4", "webm"]);

/** Is this a sound or video clip (served in byte ranges)? */
export function isClipFile(path: string): boolean {
  return CLIP_EXTS.has(path.toLowerCase().split(".").pop() ?? "");
}

/**
 * Serves a file from disk with byte ranges (RFC 9110 14), for sound and video clips: browsers
 * ask for ranges to start playing before the whole file is in and to seek (H-24, H-25). One
 * range per request; anything else gets the whole file. Not read into memory.
 */
export function serveRanged(req: Request, path: string, extraHeaders: Record<string, string> = {}): Response {
  const file = Bun.file(path);
  const size = file.size;
  const headers: Record<string, string> = { "Content-Type": contentType(path), "Accept-Ranges": "bytes", ...extraHeaders };
  const head = req.method === "HEAD";
  const range = req.headers.get("range");
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (range && m && (m[1] !== "" || m[2] !== "")) {
    let start: number, end: number;
    if (m[1] === "") { start = Math.max(0, size - Number(m[2])); end = size - 1; }   // the last N bytes
    else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new Response(head ? null : file.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(head ? null : file, { headers: { ...headers, "Content-Length": String(size) } });
}

export function contentType(path: string): string {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/** Rejects anything that could leave the folder: "..", backslashes, NUL, empty or hidden segments. */
export function safeRelative(path: string): string | null {
  if (path.includes("\\") || path.includes("\0")) return null;
  const segs = path.split("/");
  if (segs.some((s) => s === "" || s === "." || s === ".." || s.startsWith("."))) return null;
  return segs.join("/");
}

/**
 * Runtime assets that are not page code: the default tokens, the bundled fonts with their
 * licences, the Lock-In logo and the copy pools. They ship in the binary; design notes stay
 * in docs/ and never do (code review LI-021).
 */
export const ASSETS_DIR = "assets";

/** The default theme: Design's tokens, served at /static/shared/tokens.css (TECH-SPEC 9.1). */
export const TOKENS_PATH = `${ASSETS_DIR}/tokens.css`;

/**
 * Maps a /static/... URL path to a repo-relative file path, or null.
 *   shared/tokens.css   -> assets/tokens.css
 *   fonts/<file>        -> assets/fonts/<file> (e.g. funnel-sans-wght.woff2, OFL-*.txt)
 *   logo/<file>         -> assets/logo/<file> (the Lock-In mark)
 *   anything else       -> public/<path>
 */
export function staticPath(rest: string): string | null {
  const rel = safeRelative(rest);
  if (!rel) return null;
  if (rel === "shared/tokens.css") return TOKENS_PATH;
  if (rel.startsWith("fonts/") || rel.startsWith("logo/")) return `${ASSETS_DIR}/${rel}`;
  return `public/${rel}`;
}

/**
 * Maps a /vendor/... URL path to a repo-relative file in public/vendor/, or null.
 * Pages import Arrow as "/vendor/arrow/index.mjs" (TECH-SPEC 3.4).
 */
export function vendorPath(rest: string): string | null {
  const rel = safeRelative(rest);
  return rel ? `public/vendor/${rel}` : null;
}

function etagOf(bytes: Uint8Array): string {
  return `"${Bun.hash(bytes).toString(16)}"`;
}

/**
 * Serves a file with `Cache-Control: no-cache` and an ETag (TECH-SPEC 4.5),
 * answering 304 when the browser already has it.
 */
export async function serveFile(req: Request, files: FileSource, path: string, extraHeaders?: Record<string, string>): Promise<Response | null> {
  const bytes = await files.read(path);
  if (!bytes) return null;
  const etag = etagOf(bytes);
  const headers: Record<string, string> = { "Cache-Control": "no-cache", ETag: etag, "Content-Type": contentType(path), ...extraHeaders };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(req.method === "HEAD" ? null : bytes, { headers });
}

/** Host console sections: URL segment -> folder in public/host/ and its owner thread. */
export const HOST_SECTIONS = {
  build: "Quizzes",       // B3 (shown as "Quizzes" since UI-14)
  brand: "Venue settings", // B4 (was "Branding", UI-21)
  run: "Run night",       // B5
  history: "History",     // B5
  how: "How Lock-In works", // connections diagram (Cas, 2026-11-28), linked from home and Displays
  password: "Change password", // console password change (Cas, 2026-11-29), linked from the nav
} as const;

export function registerStatic(app: App): void {
  const files = app.files;
  const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  app.route("GET", "/static/*", async (req, ctx) => {
    const path = staticPath(ctx.params["*"] ?? "");
    if (!path) return notFound();
    return (await serveFile(req, files, path)) ?? notFound();
  });

  // Vendored browser code (ArrowJS), imported by pages as /vendor/arrow/index.mjs (TECH-SPEC 3.4).
  app.route("GET", "/vendor/*", async (req, ctx) => {
    const path = vendorPath(ctx.params["*"] ?? "");
    if (!path) return notFound();
    return (await serveFile(req, files, path)) ?? notFound();
  });

  // Host console pages. Signed-out visitors go to the setup or login page.
  const page = async (req: Request, path: string) => (await serveFile(req, files, path)) ?? notFound();
  const gate = (signedIn: boolean, here: string): Response | null => {
    if (app.auth.setupNeeded()) return redirect("/host/setup");
    if (!signedIn) return redirect(`/host/login?next=${encodeURIComponent(here)}`);
    return null;
  };

  app.route("GET", "/host/setup", async (req) => {
    if (!app.auth.setupNeeded()) return redirect("/host/login");
    return page(req, "public/host/setup.html");
  });
  app.route("GET", "/host/login", async (req, ctx) => {
    if (app.auth.setupNeeded()) return redirect("/host/setup");
    if (ctx.hostSession) return redirect("/host");
    return page(req, "public/host/login.html");
  });
  app.route("GET", "/host", async (req, ctx) => gate(!!ctx.hostSession, "/host") ?? page(req, "public/host/index.html"));
  app.route("GET", "/host/:section", async (req, ctx) => {
    const section = ctx.params.section!;
    if (!(section in HOST_SECTIONS)) return notFound();
    const gated = gate(!!ctx.hostSession, `/host/${section}`);
    if (gated) return gated;
    // The builder may call Open Trivia DB from the browser (BUILDER_CSP); every other page keeps PAGE_CSP.
    if (section === "build") return (await serveFile(req, files, "public/host/build/index.html", { "Content-Security-Policy": BUILDER_CSP })) ?? notFound();
    return page(req, `public/host/${section}/index.html`);
  });
}
