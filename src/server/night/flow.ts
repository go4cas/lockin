// The shape of a night (TECH-SPEC 7.1, 7.2, S-08): opening and closing it, rounds and
// questions, reveal, leaderboard, halftime and Quiz End. Split from the engine (code review
// LI-016); each function is one host command run inside the engine's unit of work.

import { PRIZE_IMAGE, type Prize } from "../../shared/formats.ts";
import { pickClipLine } from "./clip.ts";
import { randomCode } from "../auth.ts";
import type { CommandResult } from "../ws.ts";
import { leaderboardMoments } from "./commentary.ts";
import { halftimeRound, joinNames, timerSecondsOf } from "./quiz.ts";
import { idleTimer, initialState } from "./state.ts";
import { declineWaiting, JOIN_KEY_LENGTH, linkUnlinked, randomId, roomCode } from "./teams.ts";
import { Roster } from "../roster/store.ts";
import { lockOpen, timerStart } from "./timer.ts";
import { armAutoStart, autoRunOf, hasClip, setAutoRun } from "./auto.ts";
import { fail, isInt, isObj, len, OK, type NightReader, type Vars, type Work } from "./work.ts";

export const LOBBY_LINE_MS = 45_000;

/** The night's prizes from night.open or night.update. A picture must be an upload that is there (UI-47). */
function parsePrizes(v: unknown, assetExists: (ref: string) => boolean): Prize[] | null {
  if (!Array.isArray(v) || v.length > 30) return null;
  const out: Prize[] = [];
  for (const p of v) {
    if (!isObj(p) || !isInt(p.place) || p.place < 1 || p.place > 100) return null;
    if (typeof p.text !== "string" || p.text.trim() === "" || len(p.text) > 80) return null;
    if (p.image === undefined || p.image === null) { out.push({ place: p.place, text: p.text.trim() }); continue; }
    if (typeof p.image !== "string" || !PRIZE_IMAGE.test(p.image) || !assetExists(p.image)) return null;
    out.push({ place: p.place, text: p.text.trim(), image: p.image });
  }
  return out;
}

const PRIZES_BAD = "Each prize needs a place and 1 to 80 characters of text, and a picture must be uploaded first.";

function parsePlannedStart(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.round(v);
  return undefined;
}

// --- the night --------------------------------------------------------------------------------

/** night.open runs with no night open yet: `w.m` and `w.s` are not there until openNight(). */
export function nightOpen(w: Work, a: Record<string, unknown>): CommandResult {
  if (typeof a.quizId !== "string") return fail("bad_args");
  let plannedStart: number | null = null;
  if (a.plannedStart !== undefined) {
    const ps = parsePlannedStart(a.plannedStart);
    if (ps === undefined) return fail("bad_args");
    plannedStart = ps;
  }
  let prizes = w.venue().venue.prizes;
  if (a.aiLines !== undefined) {
    // T-24: the Regular's switch for tonight on Run night (the venue's switch stays as it is).
    if (typeof a.aiLines !== "boolean") return fail("bad_args");
    if (a.aiLines) delete w.s.aiLines;
    else w.s.aiLines = false;
  }
  if (a.prizes !== undefined) {
    const p = parsePrizes(a.prizes, (ref) => w.sources.themeAssetExists(ref));
    if (!p) return fail("bad_args", PRIZES_BAD);
    prizes = p;
  }
  const load = w.sources.loadQuiz(a.quizId);
  if (!load.ok) {
    if (load.code === "not_found") return fail("not_found", "That quiz could not be found.");
    const first = load.problems[0]?.message;
    return fail("quiz_not_ready", first ? `That quiz isn't ready yet: ${first}` : undefined);
  }
  const now = w.now();
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const id = `n-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}-${randomId(4)}`;
  const code = roomCode();
  const state = initialState();
  state.joinKey = randomCode(JOIN_KEY_LENGTH);
  w.guard.resetJoins();
  w.openNight({
    night: {
      id, quizId: load.quiz.id, quizTitle: load.quiz.title, quiz: load.quiz, roomCode: code, status: "open", openedAt: now,
      plannedStart, startedAt: null, endedAt: null, endReason: null, prizes,
    },
    teams: new Map(), answers: new Map(), sd: [], state,
  });
  w.dirty.nightNew = true;
  w.setPhase("lobby");
  w.setLine("lobby", "lobby", { n: 0 });
  w.setLobbyLineAt(now + LOBBY_LINE_MS);
  armAutoStart(w);   // auto-run: Quiz Start at the planned start
  return { ok: true, result: { nightId: id, roomCode: code } };
}

export function nightUpdate(w: Work, a: Record<string, unknown>): CommandResult {
  const n = w.m.night;
  if (a.plannedStart !== undefined) {
    const ps = parsePlannedStart(a.plannedStart);
    if (ps === undefined) return fail("bad_args");
    n.plannedStart = ps;
    armAutoStart(w);
  }
  if (a.aiLines !== undefined) {
    // T-24: the Regular's switch for tonight on Run night (the venue's switch stays as it is).
    if (typeof a.aiLines !== "boolean") return fail("bad_args");
    if (a.aiLines) delete w.s.aiLines;
    else w.s.aiLines = false;
  }
  if (a.autoRun !== undefined) {
    // Auto-run's switch for tonight on Run night (the quiz's settings stay as they are).
    const bad = setAutoRun(w, a.autoRun);
    if (bad) return bad;
  }
  if (a.prizes !== undefined) {
    const p = parsePrizes(a.prizes, (ref) => w.sources.themeAssetExists(ref));
    if (!p) return fail("bad_args", PRIZES_BAD);
    n.prizes = p;
  }
  w.dirty.night = true;
  return OK;
}

export function nightClose(w: Work): CommandResult {
  const n = w.m.night;
  if (w.s.phase === "lobby") {
    n.status = "ended";
    n.endReason = "early";
    n.endedAt = w.now();
    // S-23: teams that never played anywhere (the night closed before Quiz Start) are forgotten.
    const nightId = n.id;
    w.dirty.roster.push((db) => Roster.dropUnplayed(db, nightId));
  }
  w.dirty.night = true;
  for (const t of [...w.read.teams(), ...w.read.waitingTeams()]) w.bye({ teamId: t.id, reason: "night_closed" });
  w.closeNight();
  return OK;
}

export function quizStart(w: Work): CommandResult {
  declineWaiting(w);   // H-37: teams the host never let in don't play
  w.m.night.startedAt = w.now();
  w.dirty.night = true;
  enterRoundIntro(w, 0);
  return OK;
}

function enterRoundIntro(w: Work, r: number): void {
  const s = w.s;
  s.round = r;
  s.shown = 0;
  s.revealIndex = 0;
  s.timer = idleTimer();
  w.setPhase("round_intro");
  const line = w.pick("round_start", { round: r + 1 });
  s.lines.round = line;
  s.lines.question = line;
}

// --- rounds and questions ----------------------------------------------------------------------

export function roundStart(w: Work): CommandResult {
  const s = w.s;
  for (const q of w.read.roundQuestions()) s.questions[q.id] = { status: "hidden" };
  s.shown = 0;
  s.timer = w.quiz.settings.lockMode === "round" ? idleTimer(w.quiz.settings.timerSeconds * 1000) : idleTimer();
  w.setPhase("asking");
  return OK;
}

export function questionNext(w: Work): CommandResult {
  const s = w.s;
  const q = w.read.roundQuestions()[s.shown]!;
  s.shown++;
  delete s.nextAt;
  s.questions[q.id] = { status: "open", openedAt: w.now() };
  pickClipLine(w, q.id);
  s.lines.locked = null;
  if (w.quiz.settings.lockMode === "question") {
    s.timer = idleTimer(timerSecondsOf(w.quiz, q) * 1000);
    s.lines.question = null;
  } else if (s.shown === 1) {
    s.lines.question = null;
  }
  s.lines.round = null;
  // Auto-run: the timer starts by itself (per-round mode: once the last question is up). Never
  // for a clip, which the host plays first; the host then presses Start timer.
  const auto = autoRunOf(w.quiz, s);
  const perRound = w.quiz.settings.lockMode === "round";
  if (auto.on && auto.timer && !hasClip(w.read, q.id) && s.timer.state === "idle"
      && (!perRound || s.shown === w.read.roundQuestions().length)) timerStart(w);
  return OK;
}

export function roundFinish(w: Work): CommandResult {
  w.setPhase("marking");
  return OK;
}

// --- reveal, leaderboard, halftime -------------------------------------------------------------

export function revealStart(w: Work): CommandResult {
  w.s.revealIndex = 0;
  w.setPhase("reveal");
  w.setLine("reveal", "reveal");
  return OK;
}

export function revealNext(w: Work): CommandResult {
  const s = w.s;
  if (s.revealIndex + 1 >= w.read.roundQuestions().length) showLeaderboard(w);
  else s.revealIndex++;
  return OK;
}

export function leaderboardShow(w: Work): CommandResult {
  showLeaderboard(w);
  return OK;
}

function showLeaderboard(w: Work): void {
  w.setPhase("leaderboard");
  const r = w.s.round;
  const after = w.read.standingsRows(r, false);
  const before = r > 0 ? w.read.standingsRows(r - 1, false) : null;
  // T-23: the first moment that has a line wins. A moment whose pool is missing, or whose lines
  // are all skipped (a {n} below 2), gives way to the next one. No moment: no line, so last
  // round's line never lingers on this leaderboard.
  const name = (id: string) => w.m.teams.get(id)?.name ?? "";
  const moments = leaderboardMoments({ before, after, round: r, roundCount: w.quiz.rounds.length, previous: w.s.leaderboardMoment?.key ?? null });
  // T-24: the Regular's line, when one was asked for this moment and is back in time and clean.
  const first = moments[0];
  const ai = first ? w.aiLine(r, first) : null;
  if (first && ai) {
    w.s.lines.leaderboard = ai;
    w.s.leaderboardMoment = first;
    return;
  }
  for (const m of moments) {
    const vars: Vars = { team: joinNames(m.teamIds.map(name)) };
    if (m.n !== undefined) vars.n = m.n;
    const line = w.pick(m.key, vars);
    if (line) {
      w.s.lines.leaderboard = line;
      w.s.leaderboardMoment = m;
      return;
    }
  }
  w.s.lines.leaderboard = null;
  w.s.leaderboardMoment = null;
}

export function roundNext(w: Work): CommandResult {
  const s = w.s;
  if (s.phase === "leaderboard" && halftimeRound(w.quiz) === s.round && !s.halftimeShown) {
    s.halftimeShown = true;
    w.setPhase("halftime");
    w.setLine("halftime", "halftime");
    return OK;
  }
  enterRoundIntro(w, s.round + 1);
  return OK;
}

// --- Quiz End (S-08) ---------------------------------------------------------------------------

/** True when Quiz End would be a normal finish (not early). */
export function naturalEnd(r: NightReader): boolean {
  if (!r.m) return false;
  const s = r.state;
  if (s.phase === "leaderboard" && r.isLastRound()) return true;
  if (s.phase === "sudden_death" && (!s.sd?.current || s.sd.current.status === "revealed")) return true;
  return false;
}

export function quizEnd(w: Work, a: Record<string, unknown>): CommandResult {
  const early = a.early === true;
  if (!naturalEnd(w.read) && !early) return fail("wrong_phase", "The quiz isn't finished. End it early instead?");
  const s = w.s;
  if (Object.values(s.questions).some((q) => q.status === "open")) lockOpen(w, w.now());
  s.timer = idleTimer();
  const n = w.m.night;
  const last = Math.min(Math.max(s.round, 0), w.quiz.rounds.length - 1);
  const rows = w.read.standingsRows(early ? last : w.quiz.rounds.length - 1);
  n.status = "ended";
  n.endedAt = w.now();
  n.endReason = naturalEnd(w.read) ? "finished" : "early";
  w.dirty.night = true;
  w.dirty.results = rows;
  linkUnlinked(w);
  w.setPhase("ended");
  const after = w.venue().venue.afterWinner;
  s.finalStandingsAt = after.mode === "host" ? null : n.endedAt + after.seconds * 1000;
  const name = (id: string) => w.m.teams.get(id)?.name ?? "";
  const winners = rows.filter((r) => r.position === 1).map((r) => name(r.teamId));
  if (winners.length > 1) w.setLine("winner", "winner_shared", { team: joinNames(winners), n: winners.length });
  else if (winners.length === 1) w.setLine("winner", "winner", { team: winners[0] });
  const lastPos = Math.max(0, ...rows.map((r) => r.position));
  if (lastPos > 1) {
    const losers = rows.filter((r) => r.position === lastPos).map((r) => name(r.teamId));
    w.setLine("lastPlace", "last_place", { team: joinNames(losers), n: losers.length });
  }
  w.setLine("goodbye", "goodbye");
  return OK;
}

export function finalShow(w: Work): CommandResult {
  w.s.finalStandingsAt = w.now();
  return OK;
}
