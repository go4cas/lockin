// Engine state persisted in `nights.state` (TECH-SPEC 7.5). The shape of
// EngineState is binding for persistence; B1 owns this file.

import type { Flash, Lines, Phase } from "../../shared/protocol.ts";
import type { Moment } from "./commentary.ts";

/** A copy line on a screen slot (10.4): the text the copy picker returned. TECH-SPEC 7.5 left `Line` undefined. */
export type Line = string;

/** 7.3 timer. Running: `locksAt` is a server time. Paused: `remainingMs` holds what is left. Done: `locksAt` is when it locked. */
export interface TimerState {
  state: "idle" | "running" | "paused" | "done";
  durationMs: number;
  locksAt: number | null;
  remainingMs: number | null;
}

export interface QuestionState {
  status: "hidden" | "open" | "locked";
  openedAt?: number;
  lockedAt?: number;
  /** A question with a clip: the phones' line (copy pool clip_audio or clip_video), picked when it opened. */
  clipLine?: string | null;
  /**
   * H-38, the Ref: typed answers it rates as likely right, group key (normalised text) -> short
   * reason. Present once the Ref has looked (empty when it found none); absent when it didn't.
   */
  ref?: Record<string, string>;
}

/**
 * The clip on the display (H-24, H-25): the host plays, pauses and restarts it. Playing: it was at
 * `positionMs` at server time `at`. Paused: it stopped at `positionMs`. Only for the question on
 * screen while it is open, or while it is being revealed (replay at reveal); the engine drops it when that question locks or leaves the screen.
 */
export interface ClipState {
  questionId: string;
  state: "playing" | "paused";
  positionMs: number;
  at: number;
}

export interface SuddenDeathState {
  position: number;               // position being decided
  teamIds: string[];              // still in it
  asked: number;                  // questions asked for this position
  nextQuestion: number;           // index into quiz.suddenDeath across the night
  current: null | { questionId: string; status: "open" | "locked" | "revealed" };
  decided: { position: number; teamIds: string[]; outcome: "won" | "shared" }[];
}

export interface EngineState {
  phase: Phase;
  round: number;                    // 0-based current or upcoming round
  shown: number;                    // questions shown in this round so far
  questions: Record<string, QuestionState>;
  timer: TimerState;
  revealIndex: number;
  halftimeShown: boolean;
  sd: SuddenDeathState | null;
  copyLast: Record<string, number>; // last line index per pool (no repeats)
  lines: Record<string, Line | null>; // current line per screen slot (10.4), keyed like `Lines`
  flash: Flash | null;
  seq: number;                      // increases on every change
  /** Ended: server time the final standings replace the winner screen; null while waiting for the host's final.show. Absent before Quiz End. */
  finalStandingsAt?: number | null;
  /** The clip the host is playing on the display; absent or null when none (H-24, H-25). */
  clip?: ClipState | null;
  /** T-23: the moment behind the current leaderboard line (kept for the next leaderboard, and for T-24 AI lines); absent before the first leaderboard. */
  leaderboardMoment?: Moment | null;
  /** T-24: false when the host switched the Regular's AI lines off for tonight on Run night; absent = on. */
  aiLines?: false;
  /**
   * Auto-run (quiz settings autoStartTimer, autoNextSeconds): server time the next question shows
   * by itself, after the current one locked; absent or null when nothing is pending. Cleared when
   * a question shows, the phase changes, the host holds it, or auto-run is switched off tonight.
   */
  nextAt?: number | null;
  /**
   * Auto-run autoStartAtPlanned: the planned start Quiz Start will happen at, while the night is in
   * the lobby; absent or null when nothing is armed. Armed only for a planned start still to come.
   */
  autoStartAt?: number | null;
  /** Auto-run: the planned start came with no team in, so Quiz Start was left to the host. */
  autoStartSkipped?: true;
  /** Auto-run: false when the host switched it off for tonight on Run night; absent = as the quiz says. */
  autoRun?: false;
  /** D1: the join key in the QR code and join link (10 characters); absent on nights opened before it existed. */
  joinKey?: string;
}

export const LINE_SLOTS: readonly (keyof Lines)[] = [
  "lobby", "round", "question", "locked", "reveal", "leaderboard", "halftime", "suddenDeath", "winner", "lastPlace", "goodbye",
];

export function idleTimer(durationMs = 0): TimerState {
  return { state: "idle", durationMs, locksAt: null, remainingMs: null };
}

export function initialState(): EngineState {
  return {
    phase: "lobby",
    round: 0,
    shown: 0,
    questions: {},
    timer: idleTimer(),
    revealIndex: 0,
    halftimeShown: false,
    sd: null,
    copyLast: {},
    lines: {},
    flash: null,
    seq: 1,
  };
}
