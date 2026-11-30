// Demo quizzes (Cas, 2026-11-30): two sample quizzes shipped in assets/demos/ (so the compiled
// binary carries them) that the library copies into the venue's own quizzes/ folder as normal,
// editable quizzes. "Quick demo" is a short end-to-end run with the basic answer types; "Full
// tour" uses every feature a quiz file can hold. docs/REVIEW-SCRIPT.md pairs each with what to
// check on the host, display and phones. The media is made by tools/demo-media/make.py.

import { isQuizDate } from "../../shared/formats.ts";
import type { FileSource } from "../static.ts";
import { QuizError } from "./store.ts";

export const DEMO_DIR = "assets/demos";

/** The shipped demos' folders in assets/demos/. The library's dialog names them (DEMO_QUIZZES in public/host/build/api.js). */
export const DEMOS = ["quick-demo", "full-tour"] as const;
export type DemoId = (typeof DEMOS)[number];

export function isDemoId(v: unknown): v is DemoId {
  return (DEMOS as readonly unknown[]).includes(v);
}

/** A demo as shipped: its quiz.json (parsed) and every media file a question names. */
export interface DemoFiles {
  quiz: Record<string, unknown>;
  media: Map<string, Uint8Array>;
}

/** Reads one demo through the FileSource, so the compiled binary finds its embedded copy. */
export async function readDemo(files: FileSource, id: DemoId): Promise<DemoFiles> {
  const bytes = await files.read(`${DEMO_DIR}/${id}/quiz.json`);
  if (!bytes) throw new QuizError(500, "demo_missing", "This copy of Lock-In has no demo quizzes. Reinstall it to get them back.");
  const quiz = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  const media = new Map<string, Uint8Array>();
  const questions = [
    ...((quiz.rounds as { questions?: unknown[] }[] | undefined) ?? []).flatMap((r) => r.questions ?? []),
    ...((quiz.suddenDeath as unknown[] | undefined) ?? []),
  ] as { media?: { file?: unknown } }[];
  for (const q of questions) {
    const file = q.media?.file;
    if (typeof file !== "string" || media.has(file)) continue;
    const b = await files.read(`${DEMO_DIR}/${id}/media/${file}`);
    if (!b) throw new QuizError(500, "demo_missing", `The demo quiz "${id}" is missing its file ${file}. Reinstall Lock-In to get it back.`);
    media.set(file, b);
  }
  return { quiz, media };
}

/**
 * The demo's planned date: a demo that has one (the Full tour shows the quiz date) gets the
 * QM's own today, so it sits under Upcoming and "Open a night" picks it. Without a good
 * `today` the date is dropped rather than left on the shipped placeholder.
 */
export function demoDate(quiz: Record<string, unknown>, today: unknown): string | undefined {
  if (quiz.date === undefined) return undefined;
  return isQuizDate(today) ? today : undefined;
}
