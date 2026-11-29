// Sound and video clips (H-24, H-25; Cas, 2026-11-29): a question's clip plays on the display
// only, through the pub's speakers, and the host plays, pauses and restarts it from the console.
// The engine keeps where the clip is (EngineState.clip) so a display that reconnects carries on
// from the right place. Phones never play it: they get a line from copy pool clip_audio or
// clip_video instead, picked when the question opens.

import type { ClipPlay } from "../../shared/protocol.ts";
import type { CommandResult } from "../ws.ts";
import type { ClipState, EngineState } from "./state.ts";
import { fail, OK, type NightReader, type Work } from "./work.ts";

/**
 * The question on the display whose clip may play now: asking or sudden death while the question
 * is open, or the question being revealed (clip replay at reveal: the host plays it again beside
 * the answer; Cas, 2026-11-29). Only a question with a clip.
 */
export function clipQuestionOnScreen(r: NightReader): string | null {
  if (!r.m) return null;
  const s = r.state;
  let qid: string | null = null;
  if (s.phase === "reveal") qid = r.roundQuestions()[s.revealIndex]?.id ?? null;
  else if (s.phase === "asking" || s.phase === "sudden_death") {
    qid = r.currentQuestionId();
    if (!qid || s.questions[qid]?.status !== "open") return null;
  }
  if (!qid) return null;
  const kind = r.qIndex.get(qid)?.q.media?.kind;
  return kind === "audio" || kind === "video" ? qid : null;
}

/**
 * Drops the clip state once its question is off the display or locked (run after every change).
 * A clip played while asking is always dropped by the time the reveal starts (it locked, then
 * marking came between), so a replay at the reveal starts from the beginning.
 */
export function settleClip(r: NightReader, s: EngineState): void {
  if (s.clip && s.clip.questionId !== clipQuestionOnScreen(r)) s.clip = null;
}

/** Where the clip is now, for views. */
export function clipPlay(s: EngineState, questionId: string): ClipPlay {
  const c = s.clip;
  if (!c || c.questionId !== questionId) return { state: "stopped", positionMs: 0, at: null };
  return { state: c.state, positionMs: c.positionMs, at: c.state === "playing" ? c.at : null };
}

/** The phones' line for a question with a clip, when it opens. */
export function pickClipLine(w: Work, questionId: string): void {
  const kind = w.read.qIndex.get(questionId)?.q.media?.kind;
  if (kind !== "audio" && kind !== "video") return;
  const q = w.s.questions[questionId];
  if (q) q.clipLine = w.pick(kind === "video" ? "clip_video" : "clip_audio");
}

function target(w: Work, a: Record<string, unknown>): string | CommandResult {
  const qid = clipQuestionOnScreen(w.read);
  if (!qid) return fail("wrong_phase");
  if (a.questionId !== qid) return fail("question_closed", "That question's clip isn't on the display now.");
  return qid;
}

function playing(w: Work, questionId: string, positionMs: number): ClipState {
  return { questionId, state: "playing", positionMs: Math.max(0, Math.round(positionMs)), at: w.now() };
}

/** clip.play: plays the clip of the question on screen, from where it was paused (or the start). */
export function clipPlayCmd(w: Work, a: Record<string, unknown>): CommandResult {
  const qid = target(w, a);
  if (typeof qid !== "string") return qid;
  const c = w.s.clip;
  if (c && c.questionId === qid && c.state === "playing") return OK;
  w.s.clip = playing(w, qid, c && c.questionId === qid ? c.positionMs : 0);
  return OK;
}

/** clip.pause: stops the clip where it is. */
export function clipPauseCmd(w: Work): CommandResult {
  const c = w.s.clip;
  if (!c || c.state !== "playing") return OK;
  w.s.clip = { ...c, state: "paused", positionMs: Math.max(0, Math.round(c.positionMs + (w.now() - c.at))), at: w.now() };
  return OK;
}

/** clip.restart: plays the clip again from the start. */
export function clipRestartCmd(w: Work, a: Record<string, unknown>): CommandResult {
  const qid = target(w, a);
  if (typeof qid !== "string") return qid;
  w.s.clip = playing(w, qid, 0);
  return OK;
}
