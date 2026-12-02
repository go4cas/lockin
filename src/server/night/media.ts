// Question media addresses (TECH-SPEC 9.1, code review LI-003): pictures and clips.
// The address names the night and the media file, so a browser cache can never show
// one night's picture or clip for another night's question with the same id. Quiz media
// file names are content-derived (quizzes/store.ts saveMedia), and a night's quiz cannot be
// edited while it runs, so night + file identifies the bytes.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * LI-SEC-02: clips play on the display only, so their address carries a key that only the
 * views for paired displays and the host have (phones get the clip without an address). The key
 * is made from a secret that lives in this process only: after a restart the views carry new
 * keys, and old ones stop working. It is a capability for one clip of one night, not a pairing
 * token, so seeing it in a URL gives nothing else.
 */
const CLIP_SECRET = randomBytes(32);

export function clipKey(nightId: string, questionId: string, file: string): string {
  return createHmac("sha256", CLIP_SECRET).update(`${nightId}\0${questionId}\0${file}`).digest("hex").slice(0, 32);
}

/** True when `given` is this clip's key. */
export function clipKeyOk(given: string | null, nightId: string, questionId: string, file: string): boolean {
  if (given === null || given.length !== 32) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(clipKey(nightId, questionId, file)));
}

/** A clip's address for the display and the host: the media address plus its key. */
export function clipUrl(nightId: string, questionId: string, file: string): string {
  return `${mediaUrl(nightId, questionId, file)}&k=${clipKey(nightId, questionId, file)}`;
}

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
