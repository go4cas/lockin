// Auto-run (Cas, 2026-12-01): two optional quiz settings that take the host's routine clicks off
// a night. autoStartTimer starts the timer when a question shows (per-round lock mode: when the
// round's last question shows); autoNextSeconds shows the next question that long after the
// current one locks (per-question lock mode only, and never past the round's last question).
// Both are off by default. The host can always step in: pause or lock as usual, hold a pending
// next question (question.hold), or switch auto-run off for tonight (night.update autoRun).
// A question with a sound or video clip never starts its timer by itself, so the host plays the
// clip first. Two more (Cas, 2026-12-01): suddenDeathAutoTimer starts a sudden-death question's
// timer when it is asked, and lockWhenAllAnswered locks as soon as every phone team has answered
// (not while a paper team plays: its answers are on a sheet). Marking and the reveal stay manual.

import type { QuizFile } from "../../shared/formats.ts";
import type { CommandResult } from "../ws.ts";
import type { EngineState } from "./state.ts";
import { fail, OK, type NightReader, type Work } from "./work.ts";

export interface AutoRun {
  /** Start the timer when a question shows. */
  timer: boolean;
  /** Seconds between a lock and the next question; 0 when off (or per-round lock mode). */
  nextSeconds: number;
  /** Start a sudden-death question's timer when it is asked. */
  sdTimer: boolean;
  /** Lock as soon as every phone team has answered. */
  allIn: boolean;
  /** False when the host switched auto-run off for tonight. */
  on: boolean;
}

/** The night's auto-run settings, from its quiz snapshot (a night opened before they existed has neither). */
export function autoRunOf(quiz: QuizFile, s: EngineState): AutoRun {
  const st = quiz.settings;
  const next = st.lockMode === "question" && typeof st.autoNextSeconds === "number" ? st.autoNextSeconds : 0;
  return {
    timer: st.autoStartTimer === true, nextSeconds: next > 0 ? next : 0,
    sdTimer: st.suddenDeathAutoTimer === true, allIn: st.lockWhenAllAnswered === true, on: s.autoRun !== false,
  };
}

/** True when any auto-run setting is on in the quiz. */
export function anyAuto(a: AutoRun): boolean {
  return a.timer || a.nextSeconds > 0 || a.sdTimer || a.allIn;
}

/** True when the question has a sound or video clip, so the host starts its timer after playing it. */
export function hasClip(r: NightReader, questionId: string): boolean {
  const kind = r.qIndex.get(questionId)?.q.media?.kind;
  return kind === "audio" || kind === "video";
}

/** After a lock while asking: the next question's time, when auto-next is on and the round has one left. */
export function scheduleNext(w: Work): void {
  const s = w.s;
  const a = autoRunOf(w.quiz, s);
  if (!a.on || a.nextSeconds === 0 || s.phase !== "asking") return;
  if (s.shown >= w.read.roundQuestions().length) return;   // the round's last question: marking stays the host's call
  s.nextAt = w.now() + a.nextSeconds * 1000;
}

/** question.hold: the pending next question waits for the host's own Show question. */
export function questionHold(w: Work): CommandResult {
  if (w.s.nextAt == null) return fail("wrong_phase");
  delete w.s.nextAt;
  return OK;
}

/** night.update { autoRun }: tonight's switch on Run night (the quiz's settings stay as they are). */
export function setAutoRun(w: Work, on: unknown): CommandResult | null {
  if (typeof on !== "boolean") return fail("bad_args");
  if (on) delete w.s.autoRun;
  else { w.s.autoRun = false; delete w.s.nextAt; }
  return null;
}
