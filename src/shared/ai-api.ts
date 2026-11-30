// The quiz builder's AI help API (docs/NOTES.md "AI features: agreed plan", TECH-SPEC 12.7):
// Bouncer checks questions (H-33), Brewmaster writes them (H-32). Both run as a job: the
// builder starts one with a POST and asks how it is going every 2 seconds, because a check
// with web searches can take a couple of minutes (longer than a proxy holds a request open).
// Types only; the server's checks are in src/server/ai/bouncer.ts and brewmaster.ts.

import type { DraftAnswer, DraftQuestion } from "./formats.ts";

/** Which builder features may run now, and if not, one line saying why. GET /api/ai/builder */
export interface BuilderAiStatus {
  bouncer: { ok: boolean; why: string };
  brewmaster: { ok: boolean; why: string };
}

// ---------------------------------------------------------------------------
// Bouncer (H-33)
// ---------------------------------------------------------------------------

/** What Bouncer found, most important first (Cas, 2026-11-30). */
export type FindingKind = "wrong_answer" | "ambiguous" | "out_of_date" | "spelling" | "theme";
export const FINDING_KINDS: readonly FindingKind[] = ["wrong_answer", "ambiguous", "out_of_date", "spelling", "theme"];

/**
 * What Apply does. Nothing changes until the host taps Apply, and a fix never rewrites more
 * than the problem (the server drops a text fix that changes too much of the host's words).
 */
export type BouncerFix =
  | { type: "text"; text: string }              // the question text with only the problem fixed
  | { type: "accept"; add: string[] }           // more accepted answers for a typed answer ("JFK")
  | { type: "answer"; answer: DraftAnswer };    // the right answer, same answer type

export interface BouncerFinding {
  id: string;
  questionId: string;
  kind: FindingKind;
  /** One or two sentences for the host. */
  message: string;
  /** A page that backs it up (a wrong answer should have one). http(s) only. */
  source: { title: string; url: string } | null;
  fix: BouncerFix | null;
}

/** POST /api/ai/bouncer */
export interface BouncerRequest {
  quizTitle: string;
  /** The round's title: the theme the questions should fit. "" for sudden death or no title. */
  roundTitle: string;
  /** 1 to 30 questions, as the builder has them (unsaved edits included). */
  questions: DraftQuestion[];
}

export interface BouncerResult {
  checked: number;
  findings: BouncerFinding[];
}

// ---------------------------------------------------------------------------
// Brewmaster (H-32)
// ---------------------------------------------------------------------------

/** The answer types Brewmaster writes: no pictures or clips. */
export type BrewType = "text" | "choice" | "number" | "closest" | "datetime";
export const BREW_TYPES: readonly BrewType[] = ["text", "choice", "number", "closest", "datetime"];
export type BrewDifficulty = "easy" | "medium" | "hard" | "mixed";
/** The most questions one brew writes (a round holds 30; brew again for more). */
export const BREW_MAX = 10;

/** POST /api/ai/brewmaster */
export interface BrewRequest {
  quizTitle: string;
  /** The round's title is the topic ("80s music"). */
  roundTitle: string;
  count: number;
  /** One type, several, or all five for a mix. */
  types: BrewType[];
  difficulty: BrewDifficulty;
  familyFriendly: boolean;
  /** Question texts not to repeat: the round's own, and ones the host already dropped. At most 100. */
  avoid: string[];
}

/** Bouncer's quick verdict on a brewed question: ✓, or ⚠ with the reason. */
export interface BrewCheck {
  state: "ok" | "warn" | "unchecked";
  /** "" for ok; the top finding, or why it wasn't checked. */
  message: string;
  source: { title: string; url: string } | null;
}

export interface BrewCandidate {
  question: DraftQuestion;
  check: BrewCheck;
}

export interface BrewResult {
  candidates: BrewCandidate[];
  /** How many the model wrote that Lock-In couldn't use (too long, broken options). */
  dropped: number;
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

/** GET /api/ai/jobs/:id */
export type AiJob<T> =
  | { id: string; state: "running" }
  | { id: string; state: "done"; result: T }
  | { id: string; state: "failed"; error: { kind: string; message: string } };
