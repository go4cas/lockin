// Lock-In file formats: quiz, theme and venue files (TECH-SPEC section 5).
// The interfaces are a contract: they change only with Cas's agreement.
// The validators turn untrusted JSON into typed, defaulted values and report
// problems in plain English.

// ---------------------------------------------------------------------------
// 5.2 Quiz file: quizzes/<quizId>/quiz.json
// ---------------------------------------------------------------------------

export interface QuizFile {
  format: "lockin.quiz/1";
  id: string;                      // equals the folder name
  title: string;                   // 1..80 chars
  date?: string;                   // optional planned night, a local calendar date "YYYY-MM-DD"
  updatedAt: string;               // ISO 8601, set by the server on every save
  settings: QuizSettings;
  rounds: Round[];                 // 1..20
  suddenDeath: Question[];         // 0..20; answer types "text", "choice" or "closest" only (H-14); media allowed
}

export interface QuizSettings {
  lockMode: "question" | "round";              // default "question"
  timerSeconds: number;                        // 10..300, default 60
  noTimer: boolean;                            // default false: no countdown at all; answers stay open until the host locks (or lockWhenAllAnswered). Question timers, autoStartTimer and suddenDeathAutoTimer are then unused
  halftimeAfterRound: "auto" | "none" | number; // default "auto" = after round ceil(rounds/2); number is 1-based
  joker: boolean;                              // default false
  maxTeams: number;                            // 2..30, default 30
  suddenDeathScope: "first" | "all";           // default "first"
  suddenDeathMax: number;                      // 1..10, default 3
  closestScoring: "closest" | "range";         // default "closest"
  autoStartTimer: boolean;                     // default false: the timer starts by itself when a question shows (round mode: when the last one shows); never for a question with a clip
  autoNextSeconds: number;                     // 0 = off (default), 3..60: after a question locks, the next one shows by itself this long after (per-question lock mode only; stops at the round's last question)
  suddenDeathAutoTimer: boolean;               // default false: a sudden-death question's timer starts by itself when it is asked (never for a clip)
  lockWhenAllAnswered: boolean;                // default false: lock as soon as every phone team has answered (per-round mode: every question, once the last is shown); not while a paper team is playing
  autoStartAtPlanned: boolean;                 // default false: Quiz Start happens by itself at the night's planned start (not with no teams in; waits while teams wait to be let in)
}

export interface Round {
  id: string;                      // "r-" + 8 chars [a-z0-9], stable for the quiz's life
  title: string;                   // 0..60 chars
  questions: Question[];           // 1..30
}

export interface Question {
  id: string;                      // "q-" + 8 chars [a-z0-9], stable across reordering
  text: string;                    // 1..300 chars
  note?: string;                   // host-only, 0..300 chars
  timerSeconds?: number;           // 10..300, overrides settings.timerSeconds (unused when settings.noTimer)
  points?: number;                 // H-28 bonus points: 1..10 for a right answer, default 1; ignored on sudden-death questions (they are not scored)
  media?: Media;
  source?: QuestionSource;         // where the question came from, when it was not written here (Open Trivia DB import); credited on the display
  answer: AnswerSpec;
}

/**
 * Where an imported question came from and its licence (Cas, 2026-11-30). Kept when the
 * QM edits the question: a CC BY-SA question stays under that licence after changes.
 * The display credits it under the question; phones list it in their credits.
 */
export interface QuestionSource {
  name: string;                    // 1..60 chars, e.g. "Open Trivia DB"
  licence?: string;                // 1..40 chars, e.g. "CC BY-SA 4.0"
  url?: string;                    // https address of the source, at most 200 chars
}

/** Open Trivia DB's credit, set on every question imported from it (opentdb.com, CC BY-SA 4.0). */
export const OPENTDB_SOURCE: QuestionSource = { name: "Open Trivia DB", licence: "CC BY-SA 4.0", url: "https://opentdb.com" };

/** The credit line for a source: "Open Trivia DB (CC BY-SA 4.0)". */
export function sourceCredit(s: QuestionSource): string {
  return s.licence ? `${s.name} (${s.licence})` : s.name;
}

/** Checks a question's source; null and a problem message when it is not valid. */
export function checkSource(v: unknown): { ok: true; source: QuestionSource } | { ok: false; message: string } {
  const bad = { ok: false as const, message: "source must have a name (at most 60 characters), and may have a licence (at most 40) and an https address (at most 200)." };
  if (typeof v !== "object" || v === null || Array.isArray(v)) return bad;
  const o = v as Record<string, unknown>;
  const text = (x: unknown, max: number) => typeof x === "string" && x.trim() !== "" && [...x].length <= max && !/[\u0000-\u001f\u007f]/.test(x);
  if (!text(o.name, 60)) return bad;
  if (o.licence !== undefined && !text(o.licence, 40)) return bad;
  if (o.url !== undefined && !(text(o.url, 200) && /^https:\/\/[^\s"'<>]+$/.test(o.url as string))) return bad;
  const source: QuestionSource = { name: o.name as string };
  if (o.licence !== undefined) source.licence = o.licence as string;
  if (o.url !== undefined) source.url = o.url as string;
  return { ok: true, source };
}

export type Media =
  | { kind: "image"; file: string; alt?: string }    // file is relative to media/, e.g. "q-ab12cd34-<hash>.jpg"
  | { kind: "audio" | "video"; file: string; alt?: string };   // a clip (H-24, H-25): plays on the display only, started by the host

/** A clip's kind: plays on the display only (Cas, 2026-11-29). */
export type ClipKind = "audio" | "video";
export const MEDIA_KINDS = ["image", "audio", "video"] as const;

/**
 * What each media kind may be (Cas, 2026-11-29): the file types the server accepts (by their
 * first bytes, never the name) and the largest upload. The builder mirrors these.
 */
export const MEDIA_RULES = {
  image: { exts: ["jpg", "png", "webp"], maxBytes: 5 * 1024 * 1024, label: "picture", formats: "a JPEG, PNG or WebP picture" },
  audio: { exts: ["mp3", "m4a", "ogg", "wav"], maxBytes: 10 * 1024 * 1024, label: "sound clip", formats: "an MP3, M4A, OGG or WAV sound file" },
  video: { exts: ["mp4", "webm"], maxBytes: 50 * 1024 * 1024, label: "video clip", formats: "an MP4 or WebM video" },
} as const satisfies Record<(typeof MEDIA_KINDS)[number], { exts: readonly string[]; maxBytes: number; label: string; formats: string }>;

/** Does a media file's extension fit its kind? Pictures are not checked (any name was always allowed). */
export function mediaFileFits(kind: string, file: string): boolean {
  if (kind === "image") return true;
  const rule = (MEDIA_RULES as Record<string, { exts: readonly string[] }>)[kind];
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase() ?? "";
  return !!rule && rule.exts.includes(ext);
}

export type AnswerSpec =
  | { type: "text"; accepted: string[] }             // 1+; accepted[0] is the answer shown at reveal
  | { type: "choice"; options: string[]; correct: number }   // 2..6 options; correct is a 0-based index
  | { type: "number"; value: number }
  | { type: "closest"; value: number; range?: number }      // range used when closestScoring = "range"
  | { type: "datetime"; precision: "year" | "date" | "time";
      value: string;                                 // "1969" | "1969-07-20" | "20:17"
      scoring: "exact" | "closest"; range?: number }; // range in years, days or minutes by precision

/**
 * A quiz as the builder edits and saves it (code review LI-009). The file format is the same
 * as QuizFile, but anything a QM fills in later may still be empty: question text "", an
 * accepted answer "", no number yet (null), no choice picked (correct -1), no rounds or
 * questions. An answer type from a newer Lock-In is kept as it is (FutureAnswer), so saving
 * never loses it. Only `validateQuiz` turns a draft into a QuizFile the engine may use.
 */
export interface QuizDraft {
  format: "lockin.quiz/1";
  id: string;
  title: string;
  date?: string;
  updatedAt: string;
  settings: QuizSettings;
  rounds: DraftRound[];
  suddenDeath: DraftQuestion[];
}

export interface DraftRound {
  id: string;
  title: string;
  questions: DraftQuestion[];
}

export interface DraftQuestion {
  id: string;
  text: string;                    // may be ""
  note?: string;
  timerSeconds?: number;
  points?: number;                 // 1..10 (H-28)
  media?: DraftMedia;
  source?: QuestionSource;         // as Question.source
  answer: DraftAnswer | FutureAnswer;
}

/** `kind` may be one a newer Lock-In added; readiness accepts "image", "audio" and "video". */
export interface DraftMedia { kind: string; file: string; alt?: string }

export type DraftAnswer =
  | { type: "text"; accepted: string[] }                       // may be [] or [""]
  | { type: "choice"; options: string[]; correct: number }     // -1: no option picked yet
  | { type: "number"; value: number | null }                   // null: no number yet
  | { type: "closest"; value: number | null; range?: number }
  | { type: "datetime"; precision: "year" | "date" | "time"; value: string; scoring: "exact" | "closest"; range?: number };   // value may be ""

/** An answer of a type this version does not know, kept unchanged in drafts (S-09). Never ready. */
export interface FutureAnswer { type: string; [field: string]: unknown }

// ---------------------------------------------------------------------------
// 5.3 Theme file: theme/theme.json
// ---------------------------------------------------------------------------

export interface ThemeFile {
  format: "lockin.theme/1";
  label: string | null;                        // the theme's own name in the switcher (H-22), e.g. "Christmas"; 1..40 chars; null = not saved as a theme yet
  name: string | null;                         // venue name, fills {pub}; 1..60 chars
  logo: string | null;                         // "assets/<file>", PNG, SVG or JPEG, <= 2 MB
  colours: { accent: Hex | null };             // Branding "Main colour" (--venue); default Mint #7df0c3
  countdown: CountdownStyle | null;            // countdown style on all three screens; default "ring"
  displayBackground: { image: string } | null; // TV picture under a 78% Ink scrim: "assets/<file>", JPEG/PNG/WebP <= 5 MB
  copy: Record<string, { mode: "replace" | "add"; lines: string[] }>;  // key = copy pool key
}
export type Hex = string;                      // "#rrggbb", sRGB

/**
 * A theme as one file, for moving it between servers (H-22): the theme plus the pictures
 * it names, base64 encoded. Nothing else from the data folder is in it.
 */
export interface ThemeExportFile {
  format: "lockin.theme-export/1";
  exportedBy: string;                          // "Lock-In 0.3.7", for people reading the file
  theme: ThemeFile;
  assets: Record<string, string>;              // "<file>" (as named in theme, without "assets/") -> base64 bytes
}
export const THEME_EXPORT_FORMAT = "lockin.theme-export/1";
export type CountdownStyle = "number" | "ring" | "bar" | "dashed" | "flip";
export const COUNTDOWN_STYLES: readonly CountdownStyle[] = ["number", "ring", "bar", "dashed", "flip"];
export const DEFAULT_COUNTDOWN: CountdownStyle = "ring";

// ---------------------------------------------------------------------------
// 5.4 Venue settings: venue.json
// ---------------------------------------------------------------------------

export interface VenueFile {
  format: "lockin.venue/1";
  prizes: Prize[];                             // default prizes for new nights; default []
  holding: {
    minutesBefore: number;                     // 0..120, default 30
    panels: HoldingPanel[];                    // shown in this order; default all seven
    panelSeconds: number;                      // 5..60, default 12: how long each panel stays up
    posters: string[];                         // up to MAX_POSTERS "assets/<file>" pictures (JPEG/PNG/WebP <= 5 MB), each its own turn of the poster panel, in this order; [] = the Lock-In mark. Old files' single `poster` is read as a list of one
    atHalftime: boolean;                       // H-17 halftime (Cas 2026-12-01): the panels also take turns with the standings at halftime; default false
  };
  afterWinner: {                               // Quiz End: winner screen, then final standings (T-12)
    mode: "timer" | "host";                    // timer: standings after `seconds`; host: on the host's Next (final.show). Default "timer"
    seconds: number;                           // 5..120, default 15; used in timer mode
  };
  quizDefaults: QuizDefaults;                  // what a new quiz starts with (UI-33); missing = the built-in defaults
  joinApproval: boolean;                       // H-37: a team joining by phone waits until the host lets it in; default false
  regularsStraightIn: boolean;                 // H-37: with joinApproval on, a phone joining with its team key (played here before) skips the wait; default true
  checkAutoMarked: boolean;                    // UI-71 (Cas 2026-12-02): marking shows Accept and Reject on answers already marked right; false = a "Right" badge and a Change link; default true
  ai: AiSettings;                              // AI help (H-32, H-33, H-38, T-24); missing = everything off
}

/** The AI features, by their role names (Cas 2026-11-30). */
export type AiFeature = "brewmaster" | "bouncer" | "ref" | "regular";
export const AI_FEATURES: readonly AiFeature[] = ["brewmaster", "bouncer", "ref", "regular"];
/** The monthly spend cap's limits, in whole US dollars. */
export const AI_CAP_LIMITS = { min: 1, max: 500, default: 5 } as const;

/**
 * AI help (docs/NOTES.md "AI features: agreed plan"). Everything is off by default, and setting
 * an API key on the server turns nothing on. A feature runs only when `enabled` and its own
 * switch are both on, a key is set and this month's spend is under `monthlyCapUsd`.
 */
export interface AiSettings {
  enabled: boolean;                            // the main "AI help" switch; default false
  features: Record<AiFeature, boolean>;        // one switch per feature; default all false
  monthlyCapUsd: number;                       // whole US dollars, 1..500, default 5: Lock-In's own estimate, per calendar month (UTC)
}
/** A new quiz's shape and settings, set in Venue settings (UI-33). Existing quizzes keep their own. */
export interface QuizDefaults {
  rounds: number;                              // 1..20, default 6 empty rounds
  questionsPerRound: number;                   // 1..30, default 5 empty questions in each
  settings: QuizSettings;                      // default DEFAULT_QUIZ_SETTINGS; same checks as a quiz's settings
}
export interface Prize { place: number; text: string; image?: string }   // place 1.., text 1..80 chars; image "assets/<file>" (UI-47), JPEG/PNG/WebP <= 5 MB

/** A prize picture's reference: an upload in theme/assets (UI-47). */
export const PRIZE_IMAGE = /^assets\/prize-[a-f0-9]{6,64}\.(jpg|png|webp)$/;
export type HoldingPanel = "countdown" | "teams" | "join" | "install" | "poster" | "prizes" | "fame";   // fame: hall of fame (H-21)

// ---------------------------------------------------------------------------
// Defaults and constants
// ---------------------------------------------------------------------------

export const QUIZ_FORMAT = "lockin.quiz/1";
export const THEME_FORMAT = "lockin.theme/1";
export const VENUE_FORMAT = "lockin.venue/1";

export const DEFAULT_QUIZ_SETTINGS: QuizSettings = {
  lockMode: "question",
  timerSeconds: 60,
  noTimer: false,
  halftimeAfterRound: "auto",
  joker: false,
  maxTeams: 30,
  suddenDeathScope: "first",
  suddenDeathMax: 3,
  closestScoring: "closest",
  autoStartTimer: false,
  autoNextSeconds: 0,
  suddenDeathAutoTimer: false,
  lockWhenAllAnswered: false,
  autoStartAtPlanned: false,
};

/** The pause before the next question shows by itself (autoNextSeconds), when it is on. */
export const AUTO_NEXT_LIMITS = { min: 3, max: 60, default: 5 } as const;

/** How many posters a venue can have (Cas 2026-12-01); a full media library is after 1.0. */
export const MAX_POSTERS = 3;

export const HOLDING_PANELS: readonly HoldingPanel[] = ["countdown", "teams", "join", "install", "poster", "prizes", "fame"];

export function defaultTheme(): ThemeFile {
  return {
    format: THEME_FORMAT,
    label: null,
    name: null,
    logo: null,
    colours: { accent: null },
    countdown: null,
    displayBackground: null,
    copy: {},
  };
}

export function defaultQuizDefaults(): QuizDefaults {
  return { rounds: 6, questionsPerRound: 5, settings: { ...DEFAULT_QUIZ_SETTINGS } };
}

export function defaultAiSettings(): AiSettings {
  return { enabled: false, features: { brewmaster: false, bouncer: false, ref: false, regular: false }, monthlyCapUsd: AI_CAP_LIMITS.default };
}

export function defaultVenue(): VenueFile {
  return { format: VENUE_FORMAT, prizes: [], holding: { minutesBefore: 30, panels: [...HOLDING_PANELS], panelSeconds: 12, posters: [], atHalftime: false }, afterWinner: { mode: "timer", seconds: 15 }, quizDefaults: defaultQuizDefaults(), joinApproval: false, regularsStraightIn: true, checkAutoMarked: true, ai: defaultAiSettings() };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface Problem { path: string; message: string }
export type Validated<T> = { ok: true; value: T } | { ok: false; problems: Problem[] };
export type QuizValidation = { ok: true; quiz: QuizFile } | { ok: false; problems: Problem[] };

export interface ValidateQuizOptions {
  /** When given, `id` must equal the folder name. */
  folderId?: string;
  /** When given, every media file must exist (readiness, H-01). */
  mediaExists?: (file: string) => boolean;
}

export const ROUND_ID = /^r-[a-z0-9]{8}$/;
export const QUESTION_ID = /^q-[a-z0-9]{8}$/;
export const QUIZ_ID = /^[a-z0-9-]{1,60}$/;

/**
 * A quiz's planned date (optional): a real calendar date written "YYYY-MM-DD", with no time
 * or time zone, because it is the pub's local date. The library sorts quizzes into Upcoming
 * and Past with it.
 */
export function isQuizDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
export const QUIZ_DATE_PROBLEM = "The quiz's date must be a real date written like 2026-12-05.";
/** Whole days from `today` to a quiz's date, both "YYYY-MM-DD": 0 on the night, negative once it has passed. */
export function daysUntilQuiz(date: string, today: string): number {
  const ms = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.floor(ms / 86_400_000) + 1;
}
const HEX = /^#[0-9a-fA-F]{6}$/;
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** A media or asset file name inside a quiz's or theme's folder. */
export const MEDIA_FILE = SAFE_FILE;

/**
 * The size limits of a quiz file (section 5.2). Readiness (`validateQuiz`) and the
 * builder's draft check (`checkDraft` in src/server/quizzes/draft.ts) both use these, so
 * a quiz that is ready to play always opens and saves in the builder (code review LI-009).
 * The builder page (public/host/build/) mirrors them in its inputs.
 */
export const QUIZ_LIMITS = {
  titleChars: 80,
  rounds: 20,
  roundTitleChars: 60,
  questionsPerRound: 30,
  suddenDeath: 20,
  textChars: 300,      // question text, host note, media description
  answerChars: 100,    // each accepted answer and each option
  accepted: 50,        // accepted answers per typed question, also when marking adds them
  options: 6,
  maxPoints: 10,       // H-28: the most points one question can be worth
} as const;

/** H-28: what a right answer to a question scores before any joker (1 unless the question says more). */
export function questionPoints(q: { points?: number }): number {
  return q.points ?? 1;
}
const COPY_KEY = /^[a-z][a-z0-9_]{0,39}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const len = (s: string) => [...s].length;

function oneOf<T extends string>(v: unknown, options: readonly T[]): v is T {
  return typeof v === "string" && (options as readonly string[]).includes(v);
}

const DAY_MS = 86_400_000;

/**
 * Reads a datetime value at a precision (the one parser for readiness, submissions and marking,
 * code review LI-002). Returns its normal form (`YYYY` or `-YYYY`, `YYYY-MM-DD` or `HH:MM`) and an
 * ordinal in the unit used for distance (signed years, days or minutes), or null if it is not a
 * valid value. Lenient with what people type: single-digit month, day and hour ("1969-7-20",
 * "9:05"), and seconds on a time are dropped ("20:17:30" is "20:17"). Years run from -9999 to 9999;
 * dates from 0000-01-01 to 9999-12-31 in the proleptic Gregorian calendar.
 */
export function parseDatetime(precision: "year" | "date" | "time", raw: string): { key: string; ordinal: number } | null {
  const s = raw.trim();
  if (precision === "year") {
    const m = /^(-?)(\d{1,4})$/.exec(s);
    if (!m) return null;
    const y = Number(m[2]) * (m[1] ? -1 : 1);
    return { key: (y < 0 ? "-" : "") + String(Math.abs(y)).padStart(4, "0"), ordinal: y === 0 ? 0 : y };
  }
  if (precision === "date") {
    const m = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    // setUTCFullYear, not Date.UTC: Date.UTC reads years 0 to 99 as 1900 to 1999.
    const date = new Date(0);
    date.setUTCFullYear(y, mo - 1, d);
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
    const key = `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return { key, ordinal: Math.round(date.getTime() / DAY_MS) };
  }
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]), sec = m[3] === undefined ? 0 : Number(m[3]);
  if (h > 23 || min > 59 || sec > 59) return null;
  return { key: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`, ordinal: h * 60 + min };
}

/**
 * Checks a datetime answer's value against its precision, as stored in a quiz or sent by a phone:
 * the canonical shape (`-?Y{1,4}`, `YYYY-MM-DD`, `HH:MM`) and a value parseDatetime accepts,
 * so every valid value can be marked.
 */
export function validDatetime(precision: "year" | "date" | "time", value: string): boolean {
  const shape = precision === "year" ? /^-?\d{1,4}$/ : precision === "date" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{2}:\d{2}$/;
  return shape.test(value) && parseDatetime(precision, value) !== null;
}

/**
 * Validates a quiz file and checks readiness (TECH-SPEC 5.2, H-01).
 * Missing settings take their defaults; anything else wrong is a problem.
 */
export function validateQuiz(json: unknown, opts: ValidateQuizOptions = {}): QuizValidation {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });

  if (!isObj(json)) return { ok: false, problems: [{ path: "", message: "The quiz file is not a JSON object." }] };

  if (json.format !== QUIZ_FORMAT) {
    add("format", typeof json.format === "string"
      ? `This quiz uses format "${json.format}", which this version of Lock-In cannot read.`
      : "The quiz file has no format line, so it may not be a Lock-In quiz.");
  }

  const id = json.id;
  if (typeof id !== "string" || !QUIZ_ID.test(id)) add("id", "The quiz id must be 1 to 60 lower-case letters, digits or hyphens.");
  else if (opts.folderId !== undefined && id !== opts.folderId) add("id", `The quiz id "${id}" does not match its folder "${opts.folderId}".`);

  const title = json.title;
  if (typeof title !== "string" || title.trim() === "") add("title", "The quiz has no title.");
  else if (len(title) > QUIZ_LIMITS.titleChars) add("title", `The quiz title is longer than ${QUIZ_LIMITS.titleChars} characters.`);

  if (json.date !== undefined && !isQuizDate(json.date)) add("date", QUIZ_DATE_PROBLEM);

  const updatedAt = json.updatedAt;
  if (typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) add("updatedAt", "The quiz's saved time is missing or not a date.");

  const settings = validateSettings(json.settings, add);

  const rounds: Round[] = [];
  const seenIds = new Set<string>();
  if (!Array.isArray(json.rounds) || json.rounds.length === 0) {
    add("rounds", "The quiz has no rounds.");
  } else {
    if (json.rounds.length > QUIZ_LIMITS.rounds) add("rounds", `The quiz has more than ${QUIZ_LIMITS.rounds} rounds.`);
    json.rounds.forEach((r, i) => {
      const round = validateRound(r, i, seenIds, opts, add);
      if (round) rounds.push(round);
    });
  }

  if (typeof settings.halftimeAfterRound === "number" && rounds.length > 0 && settings.halftimeAfterRound > rounds.length) {
    add("settings.halftimeAfterRound", `Halftime is set after round ${settings.halftimeAfterRound}, but the quiz has only ${rounds.length} rounds.`);
  }

  const suddenDeath: Question[] = [];
  if (json.suddenDeath !== undefined) {
    if (!Array.isArray(json.suddenDeath)) add("suddenDeath", "The sudden-death questions must be a list.");
    else {
      if (json.suddenDeath.length > QUIZ_LIMITS.suddenDeath) add("suddenDeath", `The quiz has more than ${QUIZ_LIMITS.suddenDeath} sudden-death questions.`);
      json.suddenDeath.forEach((q, i) => {
        const label = `Sudden-death question ${i + 1}`;
        const question = validateQuestion(q, `suddenDeath.${i}`, label, seenIds, opts, add);
        if (question && !["text", "choice", "closest"].includes(question.answer.type)) {
          add(`suddenDeath.${i}.answer.type`, `${label} must be a typed answer, multiple choice or closest number.`);
        }
        if (question) suddenDeath.push(question);
      });
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    quiz: {
      format: QUIZ_FORMAT,
      id: id as string,
      title: title as string,
      ...(json.date !== undefined ? { date: json.date as string } : {}),
      updatedAt: updatedAt as string,
      settings,
      rounds,
      suddenDeath,
    },
  };
}

/** Checks quiz settings; missing ones take the defaults. Shared with the builder's draft check (LI-009). */
export function validateSettings(v: unknown, add: (p: string, m: string) => void): QuizSettings {
  const s: QuizSettings = { ...DEFAULT_QUIZ_SETTINGS };
  if (v === undefined) return s;
  if (!isObj(v)) { add("settings", "The quiz settings are not a JSON object."); return s; }
  const p = (k: string) => `settings.${k}`;

  if (v.lockMode !== undefined) {
    if (oneOf(v.lockMode, ["question", "round"] as const)) s.lockMode = v.lockMode;
    else add(p("lockMode"), 'Lock mode must be "question" or "round".');
  }
  if (v.timerSeconds !== undefined) {
    if (isInt(v.timerSeconds) && v.timerSeconds >= 10 && v.timerSeconds <= 300) s.timerSeconds = v.timerSeconds;
    else add(p("timerSeconds"), "The timer must be a whole number of seconds from 10 to 300.");
  }
  if (v.halftimeAfterRound !== undefined) {
    const h = v.halftimeAfterRound;
    if (h === "auto" || h === "none") s.halftimeAfterRound = h;
    else if (isInt(h) && h >= 1 && h <= 20) s.halftimeAfterRound = h;
    else add(p("halftimeAfterRound"), 'Halftime must be "auto", "none" or a round number.');
  }
  if (v.joker !== undefined) {
    if (typeof v.joker === "boolean") s.joker = v.joker;
    else add(p("joker"), "The joker setting must be on or off (true or false).");
  }
  if (v.maxTeams !== undefined) {
    if (isInt(v.maxTeams) && v.maxTeams >= 2 && v.maxTeams <= 30) s.maxTeams = v.maxTeams;
    else add(p("maxTeams"), "The team limit must be a whole number from 2 to 30.");
  }
  if (v.suddenDeathScope !== undefined) {
    if (oneOf(v.suddenDeathScope, ["first", "all"] as const)) s.suddenDeathScope = v.suddenDeathScope;
    else add(p("suddenDeathScope"), 'Sudden death must apply to "first" place or "all" places.');
  }
  if (v.suddenDeathMax !== undefined) {
    if (isInt(v.suddenDeathMax) && v.suddenDeathMax >= 1 && v.suddenDeathMax <= 10) s.suddenDeathMax = v.suddenDeathMax;
    else add(p("suddenDeathMax"), "The most sudden-death questions per place must be a whole number from 1 to 10.");
  }
  if (v.closestScoring !== undefined) {
    if (oneOf(v.closestScoring, ["closest", "range"] as const)) s.closestScoring = v.closestScoring;
    else add(p("closestScoring"), 'Closest-number scoring must be "closest" or "range".');
  }
  if (v.autoStartTimer !== undefined) {
    if (typeof v.autoStartTimer === "boolean") s.autoStartTimer = v.autoStartTimer;
    else add(p("autoStartTimer"), "Starting the timer by itself must be on or off (true or false).");
  }
  if (v.autoNextSeconds !== undefined) {
    const n = v.autoNextSeconds;
    if (isInt(n) && (n === 0 || (n >= AUTO_NEXT_LIMITS.min && n <= AUTO_NEXT_LIMITS.max))) s.autoNextSeconds = n;
    else add(p("autoNextSeconds"), `The pause before the next question must be 0 (off) or a whole number of seconds from ${AUTO_NEXT_LIMITS.min} to ${AUTO_NEXT_LIMITS.max}.`);
  }
  for (const k of ["noTimer", "suddenDeathAutoTimer", "lockWhenAllAnswered", "autoStartAtPlanned"] as const) {
    if (v[k] === undefined) continue;
    if (typeof v[k] === "boolean") s[k] = v[k];
    else add(p(k), "This setting must be on or off (true or false).");
  }
  return s;
}

function validateRound(v: unknown, i: number, seen: Set<string>, opts: ValidateQuizOptions,
                       add: (p: string, m: string) => void): Round | null {
  const path = `rounds.${i}`;
  const label = `Round ${i + 1}`;
  if (!isObj(v)) { add(path, `${label} is not a JSON object.`); return null; }
  let ok = true;
  if (typeof v.id !== "string" || !ROUND_ID.test(v.id)) { add(`${path}.id`, `${label} has a missing or malformed id.`); ok = false; }
  else if (seen.has(v.id)) { add(`${path}.id`, `${label} has the same id as another round or question.`); ok = false; }
  else seen.add(v.id);

  const title = v.title === undefined ? "" : v.title;
  if (typeof title !== "string") { add(`${path}.title`, `${label}'s title must be text.`); ok = false; }
  else if (len(title) > QUIZ_LIMITS.roundTitleChars) { add(`${path}.title`, `${label}'s title is longer than ${QUIZ_LIMITS.roundTitleChars} characters.`); ok = false; }

  const questions: Question[] = [];
  if (!Array.isArray(v.questions) || v.questions.length === 0) { add(`${path}.questions`, `${label} has no questions.`); ok = false; }
  else {
    if (v.questions.length > QUIZ_LIMITS.questionsPerRound) { add(`${path}.questions`, `${label} has more than ${QUIZ_LIMITS.questionsPerRound} questions.`); ok = false; }
    v.questions.forEach((q, j) => {
      const question = validateQuestion(q, `${path}.questions.${j}`, `${label}, question ${j + 1}`, seen, opts, add);
      if (question) questions.push(question); else ok = false;
    });
  }
  return ok ? { id: v.id as string, title: title as string, questions } : null;
}

function validateQuestion(v: unknown, path: string, label: string, seen: Set<string>, opts: ValidateQuizOptions,
                          add: (p: string, m: string) => void): Question | null {
  if (!isObj(v)) { add(path, `${label} is not a JSON object.`); return null; }
  const before = { count: 0 };
  const err = (p: string, m: string) => { before.count++; add(p, m); };

  if (typeof v.id !== "string" || !QUESTION_ID.test(v.id)) err(`${path}.id`, `${label} has a missing or malformed id.`);
  else if (seen.has(v.id)) err(`${path}.id`, `${label} has the same id as another question.`);
  else seen.add(v.id);

  if (typeof v.text !== "string" || v.text.trim() === "") err(`${path}.text`, `${label} has no question text.`);
  else if (len(v.text) > QUIZ_LIMITS.textChars) err(`${path}.text`, `${label}'s text is longer than ${QUIZ_LIMITS.textChars} characters.`);

  if (v.note !== undefined && (typeof v.note !== "string" || len(v.note) > 300)) err(`${path}.note`, `${label}'s host note must be text of at most 300 characters.`);

  if (v.timerSeconds !== undefined && !(isInt(v.timerSeconds) && v.timerSeconds >= 10 && v.timerSeconds <= 300)) {
    err(`${path}.timerSeconds`, `${label}'s timer must be a whole number of seconds from 10 to 300.`);
  }

  if (v.points !== undefined && !(isInt(v.points) && v.points >= 1 && v.points <= QUIZ_LIMITS.maxPoints)) {
    err(`${path}.points`, `${label}'s points must be a whole number from 1 to ${QUIZ_LIMITS.maxPoints}.`);
  }

  let media: Media | undefined;
  if (v.media !== undefined) {
    const m = v.media;
    if (!isObj(m)) err(`${path}.media`, `${label}'s media is not a JSON object.`);
    else if (!oneOf(m.kind, MEDIA_KINDS)) err(`${path}.media.kind`, `${label} uses media of kind "${String(m.kind)}", which this version of Lock-In cannot show.`);
    else if (typeof m.file !== "string" || !SAFE_FILE.test(m.file)) err(`${path}.media.file`, `${label}'s ${MEDIA_RULES[m.kind].label} file name is missing or not allowed.`);
    else if (!mediaFileFits(m.kind, m.file)) err(`${path}.media.file`, `${label}'s ${MEDIA_RULES[m.kind].label} must be ${MEDIA_RULES[m.kind].formats}.`);
    else if (m.alt !== undefined && (typeof m.alt !== "string" || len(m.alt) > 300)) err(`${path}.media.alt`, `${label}'s ${MEDIA_RULES[m.kind].label} description must be text of at most 300 characters.`);
    else if (opts.mediaExists && !opts.mediaExists(m.file)) err(`${path}.media.file`, `${label}'s ${MEDIA_RULES[m.kind].label} "${m.file}" is missing from the quiz's media folder.`);
    else media = m.alt === undefined ? { kind: m.kind, file: m.file } : { kind: m.kind, file: m.file, alt: m.alt as string };
  }

  let source: QuestionSource | undefined;
  if (v.source !== undefined) {
    const c = checkSource(v.source);
    if (c.ok) source = c.source; else err(`${path}.source`, `${label}'s ${c.message}`);
  }

  const answer = validateAnswer(v.answer, `${path}.answer`, label, err);

  if (before.count > 0 || !answer) return null;
  const q: Question = { id: v.id as string, text: v.text as string, answer };
  if (v.note !== undefined) q.note = v.note as string;
  if (v.timerSeconds !== undefined) q.timerSeconds = v.timerSeconds as number;
  if (v.points !== undefined) q.points = v.points as number;
  if (media) q.media = media;
  if (source) q.source = source;
  return q;
}

function validateRange(v: unknown, path: string, label: string, err: (p: string, m: string) => void): number | undefined | null {
  if (v === undefined) return undefined;
  if (isNum(v) && v >= 0) return v;
  err(`${path}.range`, `${label}'s range must be a number of 0 or more.`);
  return null;
}

function validateAnswer(v: unknown, path: string, label: string, err: (p: string, m: string) => void): AnswerSpec | null {
  if (v === undefined || v === null) { err(path, `${label} has no answer.`); return null; }
  if (!isObj(v)) { err(path, `${label}'s answer is not a JSON object.`); return null; }
  switch (v.type) {
    case "text": {
      const acc = v.accepted;
      if (!Array.isArray(acc) || acc.length === 0 || acc.every((a) => typeof a === "string" && a.trim() === "")) {
        err(`${path}.accepted`, `${label} has no answer.`); return null;
      }
      if (acc.length > QUIZ_LIMITS.accepted) {
        err(`${path}.accepted`, `${label} has more than ${QUIZ_LIMITS.accepted} accepted answers.`); return null;
      }
      if (!acc.every((a) => typeof a === "string" && a.trim() !== "" && len(a) <= QUIZ_LIMITS.answerChars)) {
        err(`${path}.accepted`, `${label} has an accepted answer that is empty or longer than ${QUIZ_LIMITS.answerChars} characters.`); return null;
      }
      return { type: "text", accepted: acc as string[] };
    }
    case "choice": {
      const opts = v.options;
      if (!Array.isArray(opts) || opts.length < 2 || opts.length > QUIZ_LIMITS.options) {
        err(`${path}.options`, `${label} needs 2 to ${QUIZ_LIMITS.options} options.`); return null;
      }
      if (!opts.every((o) => typeof o === "string" && o.trim() !== "" && len(o) <= QUIZ_LIMITS.answerChars)) {
        err(`${path}.options`, `${label} has an option that is empty or longer than ${QUIZ_LIMITS.answerChars} characters.`); return null;
      }
      if (!isInt(v.correct) || v.correct < 0 || v.correct >= opts.length) {
        err(`${path}.correct`, `${label} has no correct option picked.`); return null;
      }
      return { type: "choice", options: opts as string[], correct: v.correct };
    }
    case "number": {
      if (!isNum(v.value)) { err(`${path}.value`, `${label} has no answer.`); return null; }
      return { type: "number", value: v.value };
    }
    case "closest": {
      if (!isNum(v.value)) { err(`${path}.value`, `${label} has no answer.`); return null; }
      const range = validateRange(v.range, path, label, err);
      if (range === null) return null;
      return range === undefined ? { type: "closest", value: v.value } : { type: "closest", value: v.value, range };
    }
    case "datetime": {
      if (!oneOf(v.precision, ["year", "date", "time"] as const)) {
        err(`${path}.precision`, `${label} must say whether the answer is a year, a date or a time.`); return null;
      }
      if (typeof v.value !== "string" || !validDatetime(v.precision, v.value)) {
        const shape = { year: "a year like 1969", date: "a date like 1969-07-20", time: "a time like 20:17" }[v.precision];
        err(`${path}.value`, `${label}'s answer must be ${shape}.`); return null;
      }
      if (!oneOf(v.scoring, ["exact", "closest"] as const)) {
        err(`${path}.scoring`, `${label} must be scored "exact" or "closest".`); return null;
      }
      const range = validateRange(v.range, path, label, err);
      if (range === null) return null;
      const spec: AnswerSpec = { type: "datetime", precision: v.precision, value: v.value, scoring: v.scoring };
      if (range !== undefined) spec.range = range;
      return spec;
    }
    default:
      err(`${path}.type`, typeof v.type === "string"
        ? `${label} uses answer type "${v.type}", which this version of Lock-In cannot mark.`
        : `${label} has no answer type.`);
      return null;
  }
}

function assetPath(v: unknown, exts: string[]): boolean {
  if (typeof v !== "string") return false;
  const m = /^assets\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})$/.exec(v);
  if (!m) return false;
  const ext = m[1]!.toLowerCase().split(".").pop() ?? "";
  return exts.includes(ext);
}

/** A theme's own name (H-22): 1 to 40 characters, no control characters. */
export function isThemeLabel(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "" && len(v.trim()) <= 40 && !/[\u0000-\u001f\u007f]/.test(v);
}

/**
 * The file name a saved theme is kept under in theme/saved/ (H-22): the label in lower case,
 * letters and digits with hyphens, at most 40 characters. "Christmas 2026!" is "christmas-2026".
 */
export function themeSlug(label: string): string {
  const s = label.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return s === "" ? "theme" : s;
}
export const THEME_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Validates a theme file (TECH-SPEC 5.3). Missing fields mean "use the default". */
export function validateTheme(json: unknown): Validated<ThemeFile> {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });
  if (!isObj(json)) return { ok: false, problems: [{ path: "", message: "The theme file is not a JSON object." }] };

  const t = defaultTheme();
  if (json.format !== THEME_FORMAT) {
    add("format", typeof json.format === "string"
      ? `This theme uses format "${json.format}", which this version of Lock-In cannot read.`
      : "The theme file has no format line, so it may not be a Lock-In theme.");
  }

  if (json.label !== undefined && json.label !== null) {
    if (isThemeLabel(json.label)) t.label = json.label.trim();
    else add("label", "The theme's name must be 1 to 40 characters.");
  }

  if (json.name !== undefined && json.name !== null) {
    if (typeof json.name === "string" && json.name.trim() !== "" && len(json.name) <= 60) t.name = json.name;
    else add("name", "The venue name must be 1 to 60 characters.");
  }

  if (json.logo !== undefined && json.logo !== null) {
    if (assetPath(json.logo, ["png", "svg", "jpg", "jpeg"])) t.logo = json.logo as string;
    else add("logo", "The logo must be a PNG, SVG or JPEG file in the theme's assets folder.");
  }

  // v1 themes also had background, text and accent2 colours, fonts and a background colour:
  // they still load, and those fields are ignored (the Last Call look fixes them).
  if (json.colours !== undefined && json.colours !== null) {
    if (!isObj(json.colours)) add("colours", "The colours are not a JSON object.");
    else {
      const c = json.colours.accent;
      if (c !== undefined && c !== null) {
        if (typeof c === "string" && HEX.test(c)) t.colours.accent = c.toLowerCase();
        else add("colours.accent", "The main colour must be a colour code like #1a2b3c.");
      }
    }
  }

  if (json.countdown !== undefined && json.countdown !== null) {
    if (oneOf(json.countdown, COUNTDOWN_STYLES)) t.countdown = json.countdown;
    else add("countdown", "The countdown style must be number, ring, bar, dashed or flip.");
  }

  if (json.displayBackground !== undefined && json.displayBackground !== null) {
    const bg = json.displayBackground;
    if (isObj(bg) && bg.image !== undefined) {
      if (assetPath(bg.image, ["jpg", "jpeg", "png", "webp"])) t.displayBackground = { image: bg.image as string };
      else add("displayBackground.image", "The display background picture must be a JPEG, PNG or WebP file in the theme's assets folder.");
    } else if (!(isObj(bg) && bg.colour !== undefined)) add("displayBackground", "The display background must be a picture.");
  }

  if (json.copy !== undefined && json.copy !== null) {
    if (!isObj(json.copy)) add("copy", "The copy lines are not a JSON object.");
    else {
      for (const [key, pool] of Object.entries(json.copy)) {
        const p = `copy.${key}`;
        if (!COPY_KEY.test(key)) { add(p, `"${key}" is not a copy pool name.`); continue; }
        if (!isObj(pool) || !oneOf(pool.mode, ["replace", "add"] as const)) { add(p, `The "${key}" lines must say whether they replace or add to the default lines.`); continue; }
        const lines = pool.lines;
        if (!Array.isArray(lines) || lines.length > 50 || !lines.every((l) => typeof l === "string" && l.trim() !== "" && len(l) <= 200)) {
          add(`${p}.lines`, `The "${key}" lines must be up to 50 lines of 1 to 200 characters.`);
          continue;
        }
        t.copy[key] = { mode: pool.mode, lines: lines as string[] };
      }
    }
  }

  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: t };
}

/** Validates a venue file (TECH-SPEC 5.4). Unknown holding panels are ignored. */
export function validateVenue(json: unknown): Validated<VenueFile> {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });
  if (!isObj(json)) return { ok: false, problems: [{ path: "", message: "The venue file is not a JSON object." }] };

  const v = defaultVenue();
  if (json.format !== VENUE_FORMAT) {
    add("format", typeof json.format === "string"
      ? `This venue file uses format "${json.format}", which this version of Lock-In cannot read.`
      : "The venue file has no format line, so it may not be a Lock-In venue file.");
  }

  if (json.prizes !== undefined) {
    if (!Array.isArray(json.prizes)) add("prizes", "The prizes must be a list.");
    else {
      v.prizes = [];
      json.prizes.forEach((p, i) => {
        if (!isObj(p) || !isInt(p.place) || p.place < 1) { add(`prizes.${i}.place`, `Prize ${i + 1} needs a place of 1 or more.`); return; }
        if (typeof p.text !== "string" || p.text.trim() === "" || len(p.text) > 80) { add(`prizes.${i}.text`, `The prize for place ${p.place} must be 1 to 80 characters.`); return; }
        if (p.image !== undefined && p.image !== null && (typeof p.image !== "string" || !PRIZE_IMAGE.test(p.image))) { add(`prizes.${i}.image`, `The picture for place ${p.place} is not an uploaded prize picture.`); return; }
        v.prizes.push(typeof p.image === "string" ? { place: p.place, text: p.text, image: p.image } : { place: p.place, text: p.text });
      });
    }
  }

  if (json.holding !== undefined) {
    const h = json.holding;
    if (!isObj(h)) add("holding", "The holding page settings are not a JSON object.");
    else {
      if (h.minutesBefore !== undefined) {
        if (isInt(h.minutesBefore) && h.minutesBefore >= 0 && h.minutesBefore <= 120) v.holding.minutesBefore = h.minutesBefore;
        else add("holding.minutesBefore", "The holding page must start 0 to 120 minutes before the quiz.");
      }
      if (h.panels !== undefined) {
        if (!Array.isArray(h.panels)) add("holding.panels", "The holding page panels must be a list.");
        else {
          const panels: HoldingPanel[] = [];
          for (const raw of h.panels) {
            const p = raw === "animation" ? "poster" : raw;   // "animation" was renamed "poster" (UI-22)
            if (oneOf(p, HOLDING_PANELS) && !panels.includes(p)) panels.push(p);
          }
          v.holding.panels = panels;
        }
      }
      if (h.panelSeconds !== undefined) {
        if (isInt(h.panelSeconds) && h.panelSeconds >= 5 && h.panelSeconds <= 60) v.holding.panelSeconds = h.panelSeconds;
        else add("holding.panelSeconds", "Each holding page panel must show for 5 to 60 seconds.");
      }
      if (h.posters !== undefined) {
        if (!Array.isArray(h.posters)) add("holding.posters", "The posters must be a list.");
        else if (h.posters.length > MAX_POSTERS) add("holding.posters", `A venue can have up to ${MAX_POSTERS} posters.`);
        else {
          const posters: string[] = [];
          h.posters.forEach((p, i) => {
            if (!assetPath(p, ["jpg", "jpeg", "png", "webp"])) add(`holding.posters.${i}`, "A poster must be a JPEG, PNG or WebP picture in the theme's assets folder.");
            else if (!posters.includes(p as string)) posters.push(p as string);
          });
          v.holding.posters = posters;
        }
      } else if (h.poster !== undefined && h.poster !== null) {
        // Venue files from before multiple posters had one `poster` (UI-22); it becomes a list of one.
        if (assetPath(h.poster, ["jpg", "jpeg", "png", "webp"])) v.holding.posters = [h.poster as string];
        else add("holding.poster", "The poster must be a JPEG, PNG or WebP picture in the theme's assets folder.");
      }
      if (h.atHalftime !== undefined) {
        if (typeof h.atHalftime === "boolean") v.holding.atHalftime = h.atHalftime;
        else add("holding.atHalftime", "\"Show the panels at halftime\" must be on or off.");
      }
    }
  }

  if (json.afterWinner !== undefined) {
    const w = json.afterWinner;
    if (!isObj(w)) add("afterWinner", "The after-the-winner setting is not a JSON object.");
    else {
      if (w.mode !== undefined) {
        if (w.mode === "timer" || w.mode === "host") v.afterWinner.mode = w.mode;
        else add("afterWinner.mode", "After the winner, the standings show on a timer or when the host presses Next.");
      }
      if (w.seconds !== undefined) {
        if (isInt(w.seconds) && w.seconds >= 5 && w.seconds <= 120) v.afterWinner.seconds = w.seconds;
        else add("afterWinner.seconds", "The winner screen must show for 5 to 120 seconds.");
      }
    }
  }

  if (json.quizDefaults !== undefined) {
    const q = json.quizDefaults;
    if (!isObj(q)) add("quizDefaults", "The quiz defaults are not a JSON object.");
    else {
      if (q.rounds !== undefined) {
        if (isInt(q.rounds) && q.rounds >= 1 && q.rounds <= QUIZ_LIMITS.rounds) v.quizDefaults.rounds = q.rounds;
        else add("quizDefaults.rounds", `A new quiz must start with 1 to ${QUIZ_LIMITS.rounds} rounds.`);
      }
      if (q.questionsPerRound !== undefined) {
        if (isInt(q.questionsPerRound) && q.questionsPerRound >= 1 && q.questionsPerRound <= QUIZ_LIMITS.questionsPerRound) v.quizDefaults.questionsPerRound = q.questionsPerRound;
        else add("quizDefaults.questionsPerRound", `Each round of a new quiz must start with 1 to ${QUIZ_LIMITS.questionsPerRound} questions.`);
      }
      v.quizDefaults.settings = validateSettings(q.settings, (path, message) => add(`quizDefaults.${path}`, message));
      const h = v.quizDefaults.settings.halftimeAfterRound;
      if (typeof h === "number" && h >= v.quizDefaults.rounds) add("quizDefaults.settings.halftimeAfterRound", `Halftime is set after round ${h}, but a new quiz starts with ${v.quizDefaults.rounds} rounds.`);
    }
  }

  if (json.joinApproval !== undefined) {
    if (typeof json.joinApproval === "boolean") v.joinApproval = json.joinApproval;
    else add("joinApproval", "Letting teams in must be on or off.");
  }
  if (json.regularsStraightIn !== undefined) {
    if (typeof json.regularsStraightIn === "boolean") v.regularsStraightIn = json.regularsStraightIn;
    else add("regularsStraightIn", "Letting returning teams straight in must be on or off.");
  }
  if (json.checkAutoMarked !== undefined) {
    if (typeof json.checkAutoMarked === "boolean") v.checkAutoMarked = json.checkAutoMarked;
    else add("checkAutoMarked", "Showing Accept and Reject on answers already marked right must be on or off.");
  }

  if (json.ai !== undefined) {
    const a = json.ai;
    if (!isObj(a)) add("ai", "The AI help settings are not a JSON object.");
    else {
      if (a.enabled !== undefined) {
        if (typeof a.enabled === "boolean") v.ai.enabled = a.enabled;
        else add("ai.enabled", "AI help must be on or off.");
      }
      if (a.features !== undefined) {
        if (!isObj(a.features)) add("ai.features", "The AI feature switches are not a JSON object.");
        else {
          // Unknown names are ignored, so a newer venue file still loads.
          for (const f of AI_FEATURES) {
            const on = a.features[f];
            if (on === undefined) continue;
            if (typeof on === "boolean") v.ai.features[f] = on;
            else add(`ai.features.${f}`, "Each AI feature must be on or off.");
          }
        }
      }
      if (a.monthlyCapUsd !== undefined) {
        if (isInt(a.monthlyCapUsd) && a.monthlyCapUsd >= AI_CAP_LIMITS.min && a.monthlyCapUsd <= AI_CAP_LIMITS.max) v.ai.monthlyCapUsd = a.monthlyCapUsd;
        else add("ai.monthlyCapUsd", `The monthly AI limit must be a whole number of dollars from ${AI_CAP_LIMITS.min} to ${AI_CAP_LIMITS.max}.`);
      }
    }
  }

  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: v };
}
