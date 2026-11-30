// Quiz store (B3): quizzes/<id>/quiz.json plus media/ (TECH-SPEC 5.1, 5.2, S-09).
//
// The folder is the source of truth and is rescanned on every list, so a quiz
// folder copied in by hand appears straight away. Files are written atomically
// through writeJsonAtomic (B0).

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { MEDIA_KINDS, MEDIA_RULES, QUIZ_LIMITS, isQuizDate, validateQuiz, type Problem, type QuizDefaults, type QuizDraft } from "../../shared/formats.ts";
import { writeJsonAtomic } from "../files.ts";
import { MEDIA_FILE, QUESTION_ID, QUIZ_ID, checkDraft, newQuiz } from "./draft.ts";

export interface QuizSummary {
  id: string;
  title: string;
  rounds: number;
  questions: number;
  updatedAt: string;
  ready: boolean;
  problems: Problem[];
  /** The planned date "YYYY-MM-DD", or null when the quiz has none (or a hand-edited bad one). */
  date: string | null;
  /** When a night with this quiz last started (Quiz Start, epoch ms), or null if never. */
  lastRun: number | null;
  /** How many nights with this quiz have started. */
  runs: number;
  /** True while an open night uses the quiz. */
  inUse: boolean;
}

/** Nights that started with one quiz: how many, and the latest Quiz Start (epoch ms). */
export interface QuizRuns {
  runs: number;
  lastRun: number;
}

/** A quiz for the builder: the draft (possibly unfinished) and whether it is ready to play (LI-009). */
export interface LoadedQuiz {
  quiz: QuizDraft;
  ready: boolean;
  problems: Problem[];
}

/** Why a store call failed; the routes turn it into a status code (TECH-SPEC 9.2). */
export class QuizError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly problems?: Problem[]) {
    super(message);
  }
}

export const MAX_IMAGE_BYTES = MEDIA_RULES.image.maxBytes;
/** The largest upload of any media kind (the video limit), for reading the request body. */
export const MAX_MEDIA_BYTES = Math.max(...Object.values(MEDIA_RULES).map((r) => r.maxBytes));

/** "That video clip is over 50 MB. Try a smaller one." */
export function tooLargeMessage(kind: MediaKind): string {
  const r = MEDIA_RULES[kind];
  return `That ${r.label} is over ${r.maxBytes / (1024 * 1024)} MB. Try a smaller one.`;
}
export const TRASH = ".trash";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Question pictures the builder made (saveMedia): question id, content hash, optional number. */
const BUILDER_MEDIA = /^q-[a-z0-9]{8}-[0-9a-f]{4,16}(?:-\d+)?\.(?:jpg|png|webp|mp3|m4a|ogg|wav|mp4|webm)$/;
/** An unreferenced picture is removed on a draft save once it is this old (SA-20). */
const MEDIA_SWEEP_AFTER_MS = 60 * 60_000;

export interface QuizStoreOptions {
  /** `<dataDir>/quizzes` */
  dir: string;
  now: () => number;
  /** True while an open night uses the quiz (H-02: no edits while it runs). */
  inUse: (quizId: string) => boolean;
  log?: (message: string) => void;
  /** What a new quiz starts with: the venue's quiz defaults (UI-33). Missing = the built-in ones. */
  quizDefaults?: () => QuizDefaults;
  /** Night history per quiz id, from the database (the library's "Last run"). Missing = none. */
  runs?: () => Map<string, QuizRuns>;
}

/** Makes a folder id from a title (TECH-SPEC 5.2): "Friday Classics!" -> "friday-classics". */
export function slugify(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
    .replace(/-+$/g, "");
  return s === "" ? "quiz" : s;
}

/** Image type from the file's first bytes: JPEG, PNG or WebP (H-03), else null. */
export function sniffImage(b: Uint8Array): "jpg" | "png" | "webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "png";
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "webp";
  return null;
}

/**
 * A clip's container from its first bytes (H-24, H-25), else null: MP3 (an ID3 tag or an MPEG
 * audio frame), MP4/M4A (an "ftyp" box), Ogg, WAV (RIFF WAVE) or WebM/Matroska (EBML).
 */
export function sniffClip(b: Uint8Array): "mp3" | "mp4" | "ogg" | "wav" | "webm" | null {
  const ascii = (from: number, to: number) => (b.length >= to ? String.fromCharCode(...b.subarray(from, to)) : "");
  if (ascii(0, 3) === "ID3") return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) !== 0) return "mp3";   // frame sync, layer set
  if (ascii(4, 8) === "ftyp") return "mp4";
  if (ascii(0, 4) === "OggS") return "ogg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  return null;
}

/** The stored extension for an upload of `kind`, from its first bytes; null if it is not that kind. */
export function mediaExtension(kind: MediaKind, b: Uint8Array): string | null {
  if (kind === "image") return sniffImage(b);
  const c = sniffClip(b);
  if (kind === "audio") return c === "mp4" ? "m4a" : c === "mp3" || c === "ogg" || c === "wav" ? c : null;
  return c === "mp4" || c === "webm" ? c : null;
}

export type MediaKind = (typeof MEDIA_KINDS)[number];

export class QuizStore {
  constructor(private readonly opts: QuizStoreOptions) {
    mkdirSync(opts.dir, { recursive: true });
  }

  private folder(id: string): string {
    return join(this.opts.dir, id);
  }

  private exists(id: string): boolean {
    return QUIZ_ID.test(id) && existsSync(join(this.folder(id), "quiz.json"));
  }

  private mediaExists(id: string) {
    return (file: string) => MEDIA_FILE.test(file) && existsSync(join(this.folder(id), "media", file));
  }

  /** Reads quiz.json; throws QuizError 404 if the quiz is not there. */
  private readRaw(id: string): { raw: unknown; updatedAt: string; parseError?: string } {
    if (!this.exists(id)) throw new QuizError(404, "not_found", "There is no quiz with that name. It may have been deleted.");
    const path = join(this.folder(id), "quiz.json");
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return { raw: undefined, updatedAt: statSync(path).mtime.toISOString(), parseError: "The quiz file is not valid JSON." };
    }
    const u = isObj(raw) ? raw.updatedAt : undefined;
    const updatedAt = typeof u === "string" && !Number.isNaN(Date.parse(u)) ? u : statSync(path).mtime.toISOString();
    return { raw, updatedAt };
  }

  private readiness(id: string, raw: unknown): { ready: boolean; problems: Problem[] } {
    const v = validateQuiz(raw, { folderId: id, mediaExists: this.mediaExists(id) });
    return v.ok ? { ready: true, problems: [] } : { ready: false, problems: v.problems };
  }

  /** Every quiz in the folder, newest edit first. Unreadable files are listed as not ready. */
  list(): QuizSummary[] {
    const out: QuizSummary[] = [];
    const history = this.opts.runs?.() ?? new Map<string, QuizRuns>();
    for (const entry of readdirSync(this.opts.dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !this.exists(entry.name)) continue;
      const id = entry.name;
      try {
        const { raw, updatedAt, parseError } = this.readRaw(id);
        const r = isObj(raw) ? raw : {};
        const rounds = Array.isArray(r.rounds) ? r.rounds : [];
        const questions = rounds.reduce((n: number, x) => n + (isObj(x) && Array.isArray(x.questions) ? x.questions.length : 0), 0);
        const title = typeof r.title === "string" && r.title.trim() !== "" ? r.title : id;
        const { ready, problems } = parseError ? { ready: false, problems: [{ path: "", message: parseError }] } : this.readiness(id, raw);
        const date = isQuizDate(r.date) ? r.date : null;
        const h = history.get(id);
        out.push({
          id, title, rounds: rounds.length, questions, updatedAt, ready, problems,
          date, lastRun: h ? h.lastRun : null, runs: h ? h.runs : 0, inUse: this.opts.inUse(id),
        });
      } catch (e) {
        this.opts.log?.(`Quiz "${id}" could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id.localeCompare(b.id)));
  }

  /** One quiz for the builder. A file the builder cannot edit answers 422 with its problems. */
  get(id: string): LoadedQuiz {
    const { raw, updatedAt, parseError } = this.readRaw(id);
    if (parseError) throw new QuizError(422, "quiz_unreadable", `${parseError} Fix or remove quizzes/${id}/quiz.json.`);
    const draft = checkDraft(raw);
    if (!draft.ok) {
      throw new QuizError(422, "quiz_unreadable", `The builder can't open this quiz file: ${draft.problems[0]!.message}`, draft.problems);
    }
    const quiz: QuizDraft = { ...draft.quiz, id, updatedAt };
    return { quiz, ...this.readiness(id, raw) };
  }

  /** A free folder id for a title: "friday-classics", then "friday-classics-2", ... */
  private freeId(title: string): string {
    const base = slugify(title);
    if (!existsSync(this.folder(base))) return base;
    for (let n = 2; ; n++) {
      const id = `${base}-${n}`;
      if (!existsSync(this.folder(id))) return id;
    }
  }

  private stamp(previous?: string): string {
    let t = this.opts.now();
    if (previous !== undefined) {
      const p = Date.parse(previous);
      if (!Number.isNaN(p) && t <= p) t = p + 1;   // updatedAt always moves forward, so 409 checks work
    }
    return new Date(t).toISOString();
  }

  /** Writes quiz.json: a checked draft, or (saveAcceptedAnswer) the file as read with one change. */
  private write(id: string, file: QuizDraft | Obj): void {
    writeJsonAtomic(join(this.folder(id), "quiz.json"), file);
  }

  private checkTitle(title: unknown): string {
    const t = typeof title === "string" ? title.trim() : "";
    if (t === "") throw new QuizError(400, "bad_title", "Give the quiz a title.");
    if ([...t].length > 80) throw new QuizError(400, "bad_title", "The title can be at most 80 characters.");
    return t;
  }

  create(title: unknown): QuizDraft {
    const t = this.checkTitle(title);
    const quiz = newQuiz(this.freeId(t), t, this.stamp(), this.opts.quizDefaults?.());
    mkdirSync(join(this.folder(quiz.id), "media"), { recursive: true });
    this.write(quiz.id, quiz);
    return quiz;
  }

  /** Saves a draft from the builder (PUT). 409 if someone saved since `baseUpdatedAt`, 423 while in use. */
  save(id: string, draftJson: unknown, baseUpdatedAt: unknown): LoadedQuiz {
    const current = this.readRaw(id);
    if (this.opts.inUse(id)) throw new QuizError(423, "quiz_in_use", "A night is using this quiz, so it can't be changed until the night ends.");
    if (typeof baseUpdatedAt !== "string" || baseUpdatedAt !== current.updatedAt) {
      throw new QuizError(409, "edited_elsewhere", "This quiz was changed somewhere else since you opened it. Reload to see the latest version.");
    }
    const draft = checkDraft(draftJson);
    if (!draft.ok) throw new QuizError(400, "invalid_quiz", draft.problems[0]!.message, draft.problems);
    const quiz: QuizDraft = { ...draft.quiz, id, updatedAt: this.stamp(current.updatedAt) };
    this.write(id, quiz);
    this.sweepMedia(id, quiz);
    return { quiz, ...this.readiness(id, quiz) };
  }

  duplicate(id: string, title: unknown): QuizDraft {
    const { quiz } = this.get(id);
    const t = title === undefined ? `${quiz.title.slice(0, 73)} (copy)` : this.checkTitle(title);
    const newId = this.freeId(t);
    const media = join(this.folder(id), "media");
    mkdirSync(join(this.folder(newId), "media"), { recursive: true });
    if (existsSync(media)) cpSync(media, join(this.folder(newId), "media"), { recursive: true });
    // Round and question ids stay as they are: media files are named after them, and a night keeps its own snapshot.
    // The planned date is not copied: a copy is usually for another night.
    const { date: _date, ...rest } = quiz;
    const copy: QuizDraft = { ...rest, id: newId, title: t, updatedAt: this.stamp() };
    this.write(newId, copy);
    return copy;
  }

  /**
   * Adds a copy of a shipped demo quiz (demos.ts) to the library as a normal quiz: a free folder
   * id from its title, its media copied into media/, a fresh updatedAt. `date` replaces the
   * shipped date (undefined drops it). The demo's own media names are not builder names, so the
   * media sweep never removes them while a question uses them.
   */
  addDemo(raw: unknown, media: Map<string, Uint8Array>, date: string | undefined): QuizDraft {
    const draft = checkDraft(raw);
    if (!draft.ok) throw new QuizError(500, "demo_invalid", `A demo quiz could not be read: ${draft.problems[0]!.message}`, draft.problems);
    const { date: _shipped, ...rest } = draft.quiz;
    const id = this.freeId(rest.title);
    const dir = join(this.folder(id), "media");
    mkdirSync(dir, { recursive: true });
    for (const [file, bytes] of media) {
      if (!MEDIA_FILE.test(file)) throw new QuizError(500, "demo_invalid", `A demo quiz names a media file Lock-In can't store: ${file}`);
      writeFileSync(join(dir, file), bytes);
    }
    const quiz: QuizDraft = date === undefined ? { ...rest, id, updatedAt: this.stamp() } : { ...rest, id, date, updatedAt: this.stamp() };
    this.write(id, quiz);
    return quiz;
  }

  /** Moves the folder to quizzes/.trash/ (TECH-SPEC 9.2); 423 while in use. */
  remove(id: string): void {
    this.readRaw(id);
    if (this.opts.inUse(id)) throw new QuizError(423, "quiz_in_use", "A night is using this quiz, so it can't be deleted until the night ends.");
    const trash = join(this.opts.dir, TRASH);
    mkdirSync(trash, { recursive: true });
    const when = new Date(this.opts.now()).toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
    let target = join(trash, `${id}-${when}`);
    for (let n = 2; existsSync(target); n++) target = join(trash, `${id}-${when}-${n}`);
    renameSync(this.folder(id), target);
  }

  /**
   * Stores an uploaded picture (H-03) or clip (H-24, H-25) for a question; returns its file name
   * in media/. The type comes from the file's first bytes; the size limits are MEDIA_RULES.
   */
  saveMedia(id: string, questionId: unknown, bytes: Uint8Array, kind: unknown = "image"): string {
    this.readRaw(id);
    if (this.opts.inUse(id)) throw new QuizError(423, "quiz_in_use", "A night is using this quiz, so it can't be changed until the night ends.");
    if (typeof kind !== "string" || !(MEDIA_KINDS as readonly string[]).includes(kind)) throw new QuizError(400, "bad_kind", "Say whether this is a picture, a sound clip or a video clip.");
    const rule = MEDIA_RULES[kind as MediaKind];
    if (typeof questionId !== "string" || !QUESTION_ID.test(questionId)) throw new QuizError(400, "bad_question", `The ${rule.label} is not linked to a question.`);
    if (bytes.length > rule.maxBytes) throw new QuizError(413, "too_large", tooLargeMessage(kind as MediaKind));
    const ext = mediaExtension(kind as MediaKind, bytes);
    if (!ext) throw new QuizError(415, kind === "image" ? "not_an_image" : "wrong_type", `That file is not ${rule.formats}.`);
    // 16 hex characters of the content's SHA-256 (code review LI-004, audit SA-20). A file already at
    // that name is reused only if its bytes are the same; otherwise a numbered name is used, so an
    // upload never reports success while keeping another picture.
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const dir = join(this.folder(id), "media");
    mkdirSync(dir, { recursive: true });
    for (let n = 1; ; n++) {
      const file = `${questionId}-${hash}${n === 1 ? "" : `-${n}`}.${ext}`;
      const path = join(dir, file);
      if (!existsSync(path)) {
        writeFileSync(path, bytes);
        return file;
      }
      if (Buffer.from(bytes).equals(readFileSync(path))) {
        utimesSync(path, new Date(), new Date());   // fresh again: not swept before the draft refers to it
        return file;
      }
    }
  }

  /**
   * Removes question pictures no question refers to (audit SA-20), after a draft save. Only
   * builder-made names (`q-xxxxxxxx-<hex>.<ext>`) are touched, and only when older than
   * MEDIA_SWEEP_AFTER_MS, so an upload whose draft save is still on its way is kept.
   */
  private sweepMedia(id: string, quiz: QuizDraft): void {
    const dir = join(this.folder(id), "media");
    if (!existsSync(dir)) return;
    const used = new Set<string>();
    for (const q of [...quiz.rounds.flatMap((r) => r.questions), ...quiz.suddenDeath]) {
      if (q.media) used.add(q.media.file);
    }
    const cutoff = Date.now() - MEDIA_SWEEP_AFTER_MS;
    for (const file of readdirSync(dir)) {
      if (used.has(file) || !BUILDER_MEDIA.test(file)) continue;
      const path = join(dir, file);
      try {
        if (statSync(path).mtimeMs < cutoff) unlinkSync(path);
      } catch { /* gone already */ }
    }
  }

  /** Path of a media file for GET /media/quiz/:quizId/:file, or null. */
  mediaPath(id: string, file: string): string | null {
    if (!this.exists(id) || !MEDIA_FILE.test(file)) return null;
    const path = join(this.folder(id), "media", file);
    return existsSync(path) ? path : null;
  }

  /**
   * B1 calls this when the host accepts a typed answer while marking (TECH-SPEC 5.2, H-10).
   * It works while the night runs (the in-use lock is for the builder) and never throws:
   * the night's own snapshot already has the answer, so a missing quiz is only logged.
   */
  saveAcceptedAnswer(quizId: string, questionId: string, text: string): void {
    const answer = text.trim();
    try {
      if (answer === "" || [...answer].length > QUIZ_LIMITS.answerChars) return;
      const { raw, updatedAt } = this.readRaw(quizId);
      if (!isObj(raw)) return;
      const questions = [
        ...(Array.isArray(raw.rounds) ? raw.rounds.flatMap((r) => (isObj(r) && Array.isArray(r.questions) ? r.questions : [])) : []),
        ...(Array.isArray(raw.suddenDeath) ? raw.suddenDeath : []),
      ];
      const q = questions.find((x) => isObj(x) && x.id === questionId);
      if (!isObj(q) || !isObj(q.answer) || q.answer.type !== "text" || !Array.isArray(q.answer.accepted)) {
        this.opts.log?.(`Accepted answer not saved: quiz "${quizId}" has no typed-answer question ${questionId}.`);
        return;
      }
      const key = answer.toLowerCase();
      if (q.answer.accepted.some((a) => typeof a === "string" && a.trim().toLowerCase() === key)) return;
      if (q.answer.accepted.length >= QUIZ_LIMITS.accepted) return;   // the file stays openable in the builder (LI-009)
      q.answer.accepted.push(answer);
      raw.updatedAt = this.stamp(updatedAt);
      this.write(quizId, raw);
    } catch (e) {
      this.opts.log?.(`Accepted answer not saved to quiz "${quizId}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
