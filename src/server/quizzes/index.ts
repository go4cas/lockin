// Quiz library and builder, server side (B3): the quiz store, quiz media and
// the /api/quizzes routes (TECH-SPEC 5.2, 9.1, 9.2; H-01 to H-04, S-09).

import { join } from "node:path";
import type { App } from "../app.ts";
import { UPLOAD_CSP, errorResponse, json, BodyTooLarge, readFormBody, readJsonBody } from "../http.ts";
import { contentType, isClipFile, serveFile, serveRanged, type FileSource } from "../static.ts";
import { MAX_MEDIA_BYTES, QuizError, tooLargeMessage, type MediaKind } from "./store.ts";
import { MEDIA_RULES } from "../../shared/formats.ts";
import { demoDate, isDemoId, readDemo } from "./demos.ts";

export { QuizStore, QuizError } from "./store.ts";

/** Largest quiz JSON body accepted by PUT (a full 20 x 30 quiz is well under this). */
const MAX_QUIZ_BODY = 2_000_000;

function fail(e: unknown): Response {
  if (e instanceof QuizError) {
    const body: Record<string, unknown> = { error: { code: e.code, message: e.message } };
    if (e.problems) (body.error as Record<string, unknown>).problems = e.problems;
    return Response.json(body, { status: e.status });
  }
  throw e;
}

/** Reads files from the data folder, for serveFile (ETag, 304). */
const dataFiles: FileSource = {
  async read(path) {
    const f = Bun.file(path);
    return (await f.exists()) ? new Uint8Array(await f.arrayBuffer()) : null;
  },
  exists: () => true,
};

export function register(app: App): void {
  // The store is built by the composition root (services.ts, LI-020); B1 reaches saveAcceptedAnswer there too.
  const store = app.services.quizStore;
  const host = { host: true };

  app.route("GET", "/api/quizzes", () => json({ quizzes: store.list() }), host);

  app.route("POST", "/api/quizzes", async (req) => {
    const body = await readJsonBody(req);
    if (!body) return errorResponse(400, "bad_request", "The request was not understood.");
    try {
      return json({ quiz: store.create(body.title) });
    } catch (e) { return fail(e); }
  }, host);

  // Demo quizzes (Cas, 2026-11-30): copies shipped sample quizzes into the library, one new quiz each.
  // Body: { demos: ["quick-demo", "full-tour"], today?: "YYYY-MM-DD" (the QM's local date) }.
  app.route("POST", "/api/quizzes/demos", async (req) => {
    const body = await readJsonBody(req);
    const ids: unknown[] = body && Array.isArray(body.demos) ? body.demos : [];
    if (ids.length === 0 || ids.length > 10 || !ids.every(isDemoId)) return errorResponse(400, "bad_request", "Pick at least one demo quiz to add.");
    try {
      const quizzes = [];
      for (const id of new Set(ids)) {
        const demo = await readDemo(app.files, id);
        quizzes.push(store.addDemo(demo.quiz, demo.media, demoDate(demo.quiz, body!.today)));
      }
      return json({ quizzes });
    } catch (e) { return fail(e); }
  }, host);

  app.route("GET", "/api/quizzes/:id", (_req, ctx) => {
    try {
      return json(store.get(ctx.params.id!));
    } catch (e) { return fail(e); }
  }, host);

  app.route("PUT", "/api/quizzes/:id", async (req, ctx) => {
    const body = await readJsonBody(req, MAX_QUIZ_BODY);
    if (!body) return errorResponse(400, "bad_request", "The quiz was too big or not understood.");
    try {
      return json(store.save(ctx.params.id!, body.quiz, body.baseUpdatedAt));
    } catch (e) { return fail(e); }
  }, host);

  app.route("POST", "/api/quizzes/:id/duplicate", async (req, ctx) => {
    const body = (await readJsonBody(req)) ?? {};
    try {
      return json({ quiz: store.duplicate(ctx.params.id!, body.title) });
    } catch (e) { return fail(e); }
  }, host);

  app.route("DELETE", "/api/quizzes/:id", (_req, ctx) => {
    try {
      store.remove(ctx.params.id!);
      return json({ ok: true });
    } catch (e) { return fail(e); }
  }, host);

  app.route("POST", "/api/quizzes/:id/media", async (req, ctx) => {
    // Read up to the largest kind's limit (video); the kind's own limit is checked below.
    const limit = MAX_MEDIA_BYTES + 64 * 1024;
    const length = Number(req.headers.get("content-length") ?? "0");
    if (length > limit) return errorResponse(413, "too_large", tooLargeMessage("video"));
    // Counted while it is read, so a chunked body is stopped at the limit too (SA-02).
    let form: FormData | null;
    try {
      form = await readFormBody(req, limit);
    } catch (e) {
      if (!(e instanceof BodyTooLarge)) throw e;
      return errorResponse(413, "too_large", tooLargeMessage("video"));
    }
    if (!form) return errorResponse(400, "bad_request", "The upload was not understood.");
    const kind = form.get("kind") ?? "image";   // pictures were sent without a kind before clips (H-24, H-25)
    const file = form.get("file");
    if (!(file instanceof Blob)) return errorResponse(400, "no_file", kind === "image" ? "Pick a picture to upload." : "Pick a file to upload.");
    if (typeof kind === "string" && kind in MEDIA_RULES && file.size > MEDIA_RULES[kind as MediaKind].maxBytes) {
      return errorResponse(413, "too_large", tooLargeMessage(kind as MediaKind));
    }
    try {
      const name = store.saveMedia(ctx.params.id!, form.get("questionId"), new Uint8Array(await file.arrayBuffer()), kind);
      return json({ file: name });
    } catch (e) { return fail(e); }
  }, host);

  // Quiz media for the builder; host only (TECH-SPEC 9.1). Served like an upload (12.4).
  app.route("GET", "/media/quiz/:quizId/:file", async (req, ctx) => {
    const path = store.mediaPath(ctx.params.quizId!, ctx.params.file!);
    if (path && isClipFile(path)) return serveRanged(req, path, { "Content-Security-Policy": UPLOAD_CSP, "Cache-Control": "private, no-cache" });
    const res = path && (await serveFile(req, dataFiles, path, { "Content-Security-Policy": UPLOAD_CSP, "Content-Type": contentType(path) }));
    return res || errorResponse(404, "not_found", "There is no such picture.");
  }, host);
}
