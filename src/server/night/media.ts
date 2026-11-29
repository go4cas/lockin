// Question media addresses (TECH-SPEC 9.1, code review LI-003): pictures and clips.
// The address names the night and the media file, so a browser cache can never show
// one night's picture or clip for another night's question with the same id. Quiz media
// file names are content-derived (quizzes/store.ts saveMedia), and a night's quiz cannot be
// edited while it runs, so night + file identifies the bytes.

import { createHash } from "node:crypto";

/** The version for a question's media file in a night. */
export function mediaVersion(nightId: string, file: string): string {
  return createHash("sha256").update(`${nightId}\0${file}`).digest("hex").slice(0, 16);
}

/** The public address of a question's picture or clip in a night. */
export function mediaUrl(nightId: string, questionId: string, file: string): string {
  return `/media/q/${questionId}?v=${mediaVersion(nightId, file)}`;
}

/** Older names, kept for callers from before clips. */
export const imageVersion = mediaVersion;
export const imageUrl = mediaUrl;
