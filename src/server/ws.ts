// WebSocket hub: hello, roles, ping/pong, command routing (TECH-SPEC section 10).
// The night module plugs in through setCommandHandler, setViewProvider and
// setTeamTokenResolver, and the display module through setDisplayAuthoriser. All
// four are required: createApp() calls assertWired() after every module registered,
// so a missing one fails at construction instead of answering with a default (LI-020).

import type { Server, ServerWebSocket } from "bun";
import {
  COMMAND_NAMES, PROTOCOL, TEAM_COMMANDS, emptyLines,
  type ClientMsg, type CommandName, type ErrorCode, type HostView, type Role, type ServerMsg, type TeamView, type DisplayView, type View,
} from "../shared/protocol.ts";
import type { Clock } from "./auth.ts";

export const HELLO_TIMEOUT_MS = 5_000;
export const IDLE_TIMEOUT_S = 60;
/** Largest client frame (SA-04): the biggest real one, night.open with 30 long prizes, is about 11 KB. */
export const MAX_MESSAGE_BYTES = 32 * 1024;
/** A socket that has this much unsent data queued (it is not reading) is closed (SA-04). */
export const BACKPRESSURE_LIMIT = 1024 * 1024;
/**
 * Open sockets (SA-04): in total, and per client IP. A full pub on one Wi-Fi address is
 * 30 phones, a few displays and a console, with room for every phone reconnecting at once.
 */
export const MAX_SOCKETS = 600;
export const MAX_SOCKETS_PER_IP = 120;
/**
 * Room kept for the venue's own screens (security audit LI-SEC-03). Strangers can't fill the
 * caps above and lock out the host, the TV or the teams:
 * - Sockets whose upgrade carried a valid host session (the console, a display opened from it)
 *   don't count under the caps above; they have their own cap.
 * - Sockets that have not said hello yet ("pending", at most 5 s each) are capped on their own.
 * - After hello, a phone with no team and a display that is not paired are guests, capped on
 *   their own; over it, the socket is closed (the page tries again a little later). A team
 *   phone with its key and a paired display are never guests.
 * So from one IP, strangers can hold at most 30 pending + 60 guests of its 120 places, and the
 * rest stays free for the venue's teams and displays. A full pub on one address is about 30
 * team phones, 30 more phones on the join page, a few displays and a console.
 */
export const MAX_HOST_SOCKETS = 40;
export const MAX_PENDING = 150;
export const MAX_PENDING_PER_IP = 30;
export const MAX_GUESTS = 300;
export const MAX_GUESTS_PER_IP = 60;
/**
 * Messages per socket (SA-04), pings included: a burst of 20, then 10 a second. Hosts are trusted
 * and not limited. A message over the budget is dropped quietly (not read, not answered); only a
 * socket that keeps flooding, FLOOD_CUTOFF messages dropped in a row, is closed.
 */
export const MESSAGE_BURST = 20;
export const MESSAGES_PER_SECOND = 10;
export const FLOOD_CUTOFF = 200;
/**
 * Answer changes per team (`answer.submit`), across all its sockets so a reconnect does not reset
 * it: a burst of 20, then 5 a second. A phone sends one answer at a time and waits for the reply,
 * so even frantic tapping before the lock stays well under this. Over it the change is refused
 * with `too_many_tries` (nothing written); the team stays connected.
 */
export const ANSWER_BURST = 20;
export const ANSWERS_PER_SECOND = 5;
/** Host-only updates (presence, display counts) are sent at most this often (SA-04, SA-03). */
export const HOST_UPDATE_MS = 250;

export type ByeReason = Extract<ServerMsg, { t: "bye" }>["reason"];
export type CommandResult = { ok: true; result?: unknown } | { ok: false; error: { code: ErrorCode; message: string } };

/** Data Bun keeps on each socket. */
export interface SocketData {
  connId: number;
  ip: string;
  /** Hash of the host session cookie sent on the upgrade request, if it was valid. */
  hostSession: string | null;
  /** True while this socket holds a place under the socket caps (SA-04). */
  admitted?: boolean;
  /** LI-SEC-03: "host" holds a host place (outside the caps above); "pending" until hello. */
  place?: "host" | "pending" | "open";
}

export interface Conn {
  readonly id: number;
  readonly ip: string;
  /** Null until `hello`. */
  readonly role: Role | null;
  /** The team this connection is bound to (team role only). */
  readonly teamId: string | null;
  readonly hostSession: string | null;
  /** Display role: true once paired (token or host session), as the display authoriser decided at hello. */
  readonly paired: boolean;
  /** Display role: paired by the host session it was opened with (D5), not by a stored token; ends with that session. */
  readonly pairedBySession: boolean;
  readonly connectedAt: number;
  lastMessageAt: number;
  send(msg: ServerMsg): void;
  /** Binds or unbinds the team on this connection (B1: after team.join / team.rejoin). */
  bindTeam(teamId: string | null): void;
  /** Sends `bye` and closes the connection. */
  bye(reason: ByeReason): void;
  /** Marks a display paired or not; with a token, sends it `paired` so it keeps the token. */
  setPaired(paired: boolean, token?: string): void;
  /** D5: pairs a display by its upgrade request's host session, with no token; signing out unpairs it. */
  pairBySession(): void;
}

export type CommandHandler = (conn: Conn, name: CommandName, args: Record<string, unknown>) => CommandResult | Promise<CommandResult>;
export type ViewProvider = (conn: Conn) => { seq: number; view: View };
export type TeamTokenResolver = (token: string) => string | null;
/** Decides at hello whether a display connection is paired (it may call conn.setPaired with a new token). */
export type DisplayAuthoriser = (conn: Conn, token: string | null) => void;

export const MESSAGES: Partial<Record<ErrorCode, string>> = {
  not_allowed: "This screen cannot do that.",
  wrong_phase: "That can't be done right now.",
  bad_args: "That request was not understood.",
  server_error: "Something went wrong on the server. Try again.",
};

/**
 * Runs a timer callback so that an exception is logged instead of ending the process (SA-09:
 * Bun exits on an error thrown from setTimeout). Use it for every timer and interval.
 */
export function safely(log: ((message: string) => void) | undefined, what: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    (log ?? console.error)(`${what} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  }
}

export function fail(code: ErrorCode, message?: string): CommandResult {
  return { ok: false, error: { code, message: message ?? MESSAGES[code] ?? "That can't be done right now." } };
}

/** The view every role sees while no night is open, before the engine (B1) provides real views. */
export function idleView(role: Role, venueName = "Lock-In"): View {
  const common = { phase: "idle" as const, venue: { name: venueName, themeVersion: "default", logo: null, teamColours: 8, countdown: "ring" as const }, night: null, flash: null };
  if (role === "display") {
    return { ...common, role: "display", teams: [], question: null, lockedMoment: null, reveal: null, standings: null, suddenDeath: null, final: null, lines: emptyLines() } satisfies DisplayView;
  }
  if (role === "team") {
    return { ...common, role: "team", self: null, teams: [], questions: [], answers: [], standings: null, suddenDeath: null, lines: emptyLines() } satisfies TeamView;
  }
  return {
    ...common, role: "host", teams: [], round: null, current: null, marking: null, reveal: null, standings: null,
    suddenDeath: null, suddenDeathNeeded: null, finalStandingsAt: null, can: {}, lines: emptyLines(),
  } satisfies HostView;
}

/** A token bucket on real time (performance.now), so a fake clock in tests does not refill it. */
export class TokenBucket {
  private tokens: number;
  private at = performance.now();
  constructor(private burst: number, private perSecond: number) { this.tokens = burst; }
  /** Takes one token; false when the bucket is empty. */
  take(): boolean {
    this.refill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
  /** True when the bucket has refilled completely (nothing to remember). */
  full(): boolean { this.refill(); return this.tokens >= this.burst; }
  private refill(): void {
    const now = performance.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.perSecond);
    this.at = now;
  }
}

class Connection implements Conn {
  role: Role | null = null;
  teamId: string | null = null;
  paired = true;
  pairedBySession = false;
  lastMessageAt: number;
  readonly connectedAt: number;
  helloTimer: ReturnType<typeof setTimeout> | null = null;
  closed = false;
  /** Message budget (SA-04). */
  private budget = new TokenBucket(MESSAGE_BURST, MESSAGES_PER_SECOND);
  /** Messages dropped in a row for being over the budget. */
  dropped = 0;

  constructor(readonly ws: ServerWebSocket<SocketData>, private clock: Clock) {
    this.connectedAt = clock.now();
    this.lastMessageAt = this.connectedAt;
  }
  get id() { return this.ws.data.connId; }
  get ip() { return this.ws.data.ip; }
  get hostSession() { return this.ws.data.hostSession; }

  send(msg: ServerMsg): void {
    // Bun closes the socket itself once BACKPRESSURE_LIMIT is queued (closeOnBackpressureLimit).
    if (!this.closed) this.ws.send(JSON.stringify(msg));
  }
  /** Takes one message from the budget; false when the socket is over it (SA-04). */
  spend(): boolean {
    if (this.role === "host") return true;
    if (this.budget.take()) { this.dropped = 0; return true; }
    this.dropped++;
    return false;
  }
  bindTeam(teamId: string | null): void {
    this.teamId = teamId;
  }
  setPaired(paired: boolean, token?: string): void {
    this.paired = paired;
    this.pairedBySession = false;
    if (token) this.send({ t: "paired", token });
  }
  pairBySession(): void {
    this.paired = !!this.hostSession;
    this.pairedBySession = this.paired;
  }
  bye(reason: ByeReason): void {
    if (this.closed) return;
    this.send({ t: "bye", reason });
    this.closed = true;
    this.ws.close(1000, reason);
  }
}

export interface HubOptions {
  clock: Clock;
  /** True if the host session (by hash) is still valid. */
  sessionAlive: (hash: string) => boolean;
  /** Renews a host session from socket activity (SA-12); false if it has ended. */
  touchSession?: (hash: string) => boolean;
  log?: (msg: string) => void;
  /** Security events (SA-17). */
  security?: { event(type: "connection_refused", ip: string, detail?: string): void };
}

export class Hub {
  private conns = new Map<number, Connection>();
  private nextId = 1;
  /** Sockets admitted (upgrade accepted, not yet closed), in total and by client IP (SA-04). */
  private socketCount = 0;
  private socketsByIp = new Map<string, number>();
  /** LI-SEC-03: host-session sockets, and sockets that have not said hello yet (in total and by IP). */
  private hostSockets = 0;
  private pendingCount = 0;
  private pendingByIp = new Map<string, number>();
  private hostTimer: ReturnType<typeof setTimeout> | null = null;
  private hostPending = false;
  private hostLastAt = -Infinity;
  private commandHandler: CommandHandler | null = null;
  private viewProvider: ViewProvider | null = null;
  private tokenResolver: TeamTokenResolver | null = null;
  private displayAuthoriser: DisplayAuthoriser | null = null;
  /** Answer budgets by team id (survive reconnects). Full buckets are forgotten. */
  private answerBudgets = new Map<string, TokenBucket>();
  private connectListeners: ((conn: Conn) => void)[] = [];
  private disconnectListeners: ((conn: Conn) => void)[] = [];

  constructor(private opts: HubOptions) {}

  // --- plug-in points (night and display modules) ---------------------------

  setCommandHandler(fn: CommandHandler): void { this.commandHandler = fn; }
  setViewProvider(fn: ViewProvider): void { this.viewProvider = fn; }
  setTeamTokenResolver(fn: TeamTokenResolver): void { this.tokenResolver = fn; }
  /** Display pairing (REVIEW finding 4): decides whether a display that said hello is paired. */
  setDisplayAuthoriser(fn: DisplayAuthoriser): void { this.displayAuthoriser = fn; }

  /** Throws unless every plug-in point is set (LI-020). createApp() calls it once modules registered. */
  assertWired(): void {
    const missing = [
      ["command handler", this.commandHandler], ["view provider", this.viewProvider],
      ["team token resolver", this.tokenResolver], ["display authoriser", this.displayAuthoriser],
    ].filter(([, fn]) => fn === null).map(([name]) => name);
    if (missing.length > 0) throw new Error(`The socket hub is missing its ${missing.join(", ")}.`);
  }

  private wired<T>(fn: T | null): T {
    if (fn === null) throw new Error("The socket hub is not wired (assertWired was not called).");
    return fn;
  }
  /** True if the connection's host session (from its upgrade request) is still valid. */
  hostSessionAlive(conn: Conn): boolean { return !!conn.hostSession && this.opts.sessionAlive(conn.hostSession); }
  /** A connection by id, if it is open. */
  connection(id: number): Conn | null { const c = this.conns.get(id); return c && !c.closed ? c : null; }
  /** Called after a connection's hello has been accepted (welcome and state sent). */
  onConnect(fn: (conn: Conn) => void): void { this.connectListeners.push(fn); }
  /** Called when a connection that said hello closes. */
  onDisconnect(fn: (conn: Conn) => void): void { this.disconnectListeners.push(fn); }

  /** Connections that have said hello, optionally filtered by role. */
  connections(role?: Role): Conn[] {
    return [...this.conns.values()].filter((c) => !c.closed && c.role !== null && (!role || c.role === role));
  }

  /** Sends a connection its current view. */
  sendState(conn: Conn): void {
    const { seq, view } = this.wired(this.viewProvider)(conn);
    conn.send({ t: "state", seq, serverNow: this.opts.clock.now(), view });
  }

  /**
   * Sends every host connection its view, at most once every HOST_UPDATE_MS (SA-04, SA-03):
   * the first change goes at once, later ones in the window are folded into one send at its end.
   */
  broadcastHosts(): void {
    const now = performance.now();
    if (this.hostTimer) { this.hostPending = true; return; }
    const wait = this.hostLastAt + HOST_UPDATE_MS - now;
    if (wait <= 0) {
      this.hostLastAt = now;
      this.broadcastState((c) => c.role === "host");
      this.hostTimer = setTimeout(() => safely(this.opts.log, "Host update", () => this.flushHosts()), HOST_UPDATE_MS);
      return;
    }
    this.hostPending = true;
    this.hostTimer = setTimeout(() => safely(this.opts.log, "Host update", () => this.flushHosts()), wait);
  }

  private flushHosts(): void {
    this.hostTimer = null;
    if (!this.hostPending) return;
    this.hostPending = false;
    this.hostLastAt = performance.now();
    this.hostTimer = setTimeout(() => safely(this.opts.log, "Host update", () => this.flushHosts()), HOST_UPDATE_MS);
    this.broadcastState((c) => c.role === "host");
  }

  /** Sends every connection its current view (or only those matching `filter`). */
  broadcastState(filter?: (conn: Conn) => boolean): void {
    for (const c of this.connections()) if (!filter || filter(c)) this.sendState(c);
  }

  /**
   * Signs out host connections whose session was deleted (null = all host connections), and
   * unpairs displays that were paired by one of those sessions (D5): they show a code again.
   */
  signOut(hashes: string[] | null): void {
    const ended = (c: Conn) => hashes === null || (!!c.hostSession && hashes.includes(c.hostSession));
    let unpaired = 0;
    for (const c of this.connections()) {
      if (c.role === "host" && ended(c)) c.bye("signed_out");
      else if (c.role === "display" && c.pairedBySession && ended(c)) {
        c.setPaired(false);
        this.sendState(c);
        unpaired++;
      }
    }
    if (unpaired > 0) this.broadcastHosts();
  }

  /**
   * SA-12: ends connections whose host session has ended without a sign-out (it expired, or
   * passed its 30 days). Host sockets get `bye signed_out`; displays paired by that session
   * go back to a code. Run once a minute. Returns how many connections it changed.
   */
  sweepSessions(): number {
    const dead = new Set<string>();
    for (const c of this.connections()) {
      if (!c.hostSession || dead.has(c.hostSession)) continue;
      if ((c.role === "host" || c.pairedBySession) && !this.opts.sessionAlive(c.hostSession)) dead.add(c.hostSession);
    }
    if (dead.size === 0) return 0;
    const before = this.connections().filter((c) => c.hostSession && dead.has(c.hostSession) && (c.role === "host" || c.pairedBySession)).length;
    this.signOut([...dead]);
    return before;
  }

  closeAll(): void {
    if (this.hostTimer) { clearTimeout(this.hostTimer); this.hostTimer = null; }
    for (const c of this.conns.values()) {
      if (c.helloTimer) clearTimeout(c.helloTimer);
      c.closed = true;
      try { c.ws.close(1001, "server stopping"); } catch { /* already closed */ }
    }
    this.conns.clear();
  }

  // --- Bun websocket handlers ---------------------------------------------

  /**
   * Admits a socket before the upgrade (SA-04): null when the server or this client IP is
   * at its cap, so the caller can answer 429 and no socket is made. Otherwise the socket's
   * data; its place is held until it closes, or until `release` if the upgrade fails.
   */
  admit(ip: string, hostSession: string | null): SocketData | null {
    if (hostSession !== null) {
      // LI-SEC-03: a signed-in console always has room, whatever strangers hold.
      if (this.hostSockets >= MAX_HOST_SOCKETS) return null;
      this.hostSockets++;
      return { connId: this.nextId++, ip, hostSession, admitted: true, place: "host" };
    }
    const mine = this.socketsByIp.get(ip) ?? 0;
    if (this.socketCount >= MAX_SOCKETS || mine >= MAX_SOCKETS_PER_IP) return null;
    const pending = this.pendingByIp.get(ip) ?? 0;
    if (this.pendingCount >= MAX_PENDING || pending >= MAX_PENDING_PER_IP) return null;
    this.socketCount++;
    this.socketsByIp.set(ip, mine + 1);
    this.pendingCount++;
    this.pendingByIp.set(ip, pending + 1);
    return { connId: this.nextId++, ip, hostSession, admitted: true, place: "pending" };
  }

  /** A pending socket said hello (or closed): it no longer holds a pending place. */
  private unpend(data: SocketData): void {
    if (data.place !== "pending") return;
    data.place = "open";
    this.pendingCount = Math.max(0, this.pendingCount - 1);
    const n = (this.pendingByIp.get(data.ip) ?? 1) - 1;
    if (n > 0) this.pendingByIp.set(data.ip, n); else this.pendingByIp.delete(data.ip);
  }

  /** Gives back a place taken by `admit` (the socket closed, or the upgrade failed). Safe to call twice. */
  release(data: SocketData): void {
    if (!data.admitted) return;
    data.admitted = false;
    if (data.place === "host") {
      this.hostSockets = Math.max(0, this.hostSockets - 1);
      return;
    }
    this.unpend(data);
    this.socketCount = Math.max(0, this.socketCount - 1);
    const n = (this.socketsByIp.get(data.ip) ?? 1) - 1;
    if (n > 0) this.socketsByIp.set(data.ip, n); else this.socketsByIp.delete(data.ip);
  }

  /** LI-SEC-03: is this connection a guest (said hello, but no team and not a paired display)? */
  private isGuest(c: Connection): boolean {
    if (c.ws.data.place === "host" || c.closed) return false;
    return (c.role === "team" && !c.teamId) || (c.role === "display" && !c.paired);
  }

  /** Guests now, in total and from one IP. */
  guestsOpen(ip?: string): number {
    let n = 0;
    for (const c of this.conns.values()) if (this.isGuest(c) && (ip === undefined || c.ip === ip)) n++;
    return n;
  }

  /** Sockets open (or being opened) now, in total or from one IP. */
  socketsOpen(ip?: string): number {
    return ip === undefined ? this.socketCount : this.socketsByIp.get(ip) ?? 0;
  }

  /** Socket data without the caps (tests that drive the hub directly). */
  upgradeData(ip: string, hostSession: string | null): SocketData {
    return { connId: this.nextId++, ip, hostSession };
  }

  readonly websocket = {
    idleTimeout: IDLE_TIMEOUT_S,
    sendPings: false,
    maxPayloadLength: MAX_MESSAGE_BYTES,
    backpressureLimit: BACKPRESSURE_LIMIT,
    closeOnBackpressureLimit: true,
    open: (ws: ServerWebSocket<SocketData>) => {
      const conn = new Connection(ws, this.opts.clock);
      this.conns.set(conn.id, conn);
      conn.helloTimer = setTimeout(() => {
        if (conn.role === null) conn.bye("protocol");
      }, HELLO_TIMEOUT_MS);
    },
    message: (ws: ServerWebSocket<SocketData>, raw: string | Buffer) => {
      const conn = this.conns.get(ws.data.connId);
      if (!conn || conn.closed) return;
      if (!conn.spend()) {
        // Over the budget: drop it quietly. Only a socket that keeps flooding is closed.
        if (conn.dropped === 1) this.opts.security?.event("connection_refused", conn.ip, "too many messages, dropping");
        if (conn.dropped >= FLOOD_CUTOFF) {
          this.opts.security?.event("connection_refused", conn.ip, "message flood, closed");
          return conn.bye("protocol");
        }
        return;
      }
      conn.lastMessageAt = this.opts.clock.now();
      // SA-12: a console in use keeps its session alive (pings every 25 s count).
      if (conn.role === "host" && conn.hostSession && this.opts.touchSession && !this.opts.touchSession(conn.hostSession)) {
        return conn.bye("signed_out");
      }
      let msg: ClientMsg;
      try {
        msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8"));
      } catch {
        conn.bye("protocol");
        return;
      }
      this.onMessage(conn, msg).catch((e) => {
        this.opts.log?.(`WebSocket message failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
      });
    },
    close: (ws: ServerWebSocket<SocketData>) => {
      this.release(ws.data);
      const conn = this.conns.get(ws.data.connId);
      if (!conn) return;
      conn.closed = true;
      if (conn.helloTimer) clearTimeout(conn.helloTimer);
      this.conns.delete(conn.id);
      if (conn.role !== null) for (const fn of this.disconnectListeners) fn(conn);
    },
  };

  private async onMessage(conn: Connection, msg: ClientMsg): Promise<void> {
    if (typeof msg !== "object" || msg === null) return conn.bye("protocol");

    if (msg.t === "ping") {
      if (typeof msg.c !== "number") return conn.bye("protocol");
      conn.send({ t: "pong", c: msg.c, s: this.opts.clock.now() });
      return;
    }

    if (msg.t === "hello") {
      if (conn.role !== null) return conn.bye("protocol");
      if (msg.protocol !== PROTOCOL || !["host", "display", "team"].includes(msg.role)) return conn.bye("protocol");
      if (msg.role === "host" && !(conn.hostSession && this.opts.sessionAlive(conn.hostSession))) {
        this.opts.security?.event("connection_refused", conn.ip, "host screen not signed in");
        return conn.bye("signed_out");
      }
      if (conn.helloTimer) { clearTimeout(conn.helloTimer); conn.helloTimer = null; }
      conn.role = msg.role;
      if (msg.role === "team" && typeof msg.token === "string" && msg.token.length > 0 && msg.token.length <= 100) {
        conn.teamId = this.wired(this.tokenResolver)(msg.token);
      }
      conn.send({ t: "welcome", protocol: PROTOCOL, role: conn.role, serverNow: this.opts.clock.now(), teamId: conn.teamId });
      if (msg.role === "display") {
        conn.paired = false;
        const token = typeof msg.token === "string" && msg.token.length > 0 && msg.token.length <= 100 ? msg.token : null;
        this.wired(this.displayAuthoriser)(conn, token);
      }
      this.unpend(conn.ws.data);
      // LI-SEC-03: a guest over the guest caps is closed, so strangers can't fill the places the
      // venue's teams and displays need. No bye: the page simply tries again later.
      if (this.isGuest(conn) && (this.guestsOpen(conn.ip) > MAX_GUESTS_PER_IP || this.guestsOpen() > MAX_GUESTS)) {
        this.opts.security?.event("connection_refused", conn.ip, "too many guests");
        conn.closed = true;
        conn.ws.close(1013, "busy");
        return;
      }
      this.sendState(conn);
      for (const fn of this.connectListeners) fn(conn);
      return;
    }

    if (msg.t === "cmd") {
      if (conn.role === null) return conn.bye("protocol");
      if (typeof msg.id !== "number") return conn.bye("protocol");
      const result = await this.runCommand(conn, msg);
      conn.send(result.ok ? { t: "ack", id: msg.id, ok: true, ...(result.result !== undefined ? { result: result.result } : {}) }
                          : { t: "ack", id: msg.id, ok: false, error: result.error });
      return;
    }

    conn.bye("protocol");
  }

  /** Takes one answer change from the team's budget. */
  private answerAllowed(teamId: string): boolean {
    let bucket = this.answerBudgets.get(teamId);
    if (!bucket) {
      if (this.answerBudgets.size >= 1000) for (const [id, b] of this.answerBudgets) if (b.full()) this.answerBudgets.delete(id);
      bucket = new TokenBucket(ANSWER_BURST, ANSWERS_PER_SECOND);
      this.answerBudgets.set(teamId, bucket);
    }
    return bucket.take();
  }

  private async runCommand(conn: Connection, msg: Extract<ClientMsg, { t: "cmd" }>): Promise<CommandResult> {
    const name = msg.name;
    if (!COMMAND_NAMES.includes(name)) return fail("bad_args", "That request was not understood.");
    const args = msg.args;
    if (typeof args !== "object" || args === null || Array.isArray(args)) return fail("bad_args");
    const isTeamCommand = TEAM_COMMANDS.includes(name);
    if (conn.role === "display") return fail("not_allowed");
    if (conn.role === "team" && !isTeamCommand) return fail("not_allowed");
    if (conn.role === "team" && name === "answer.submit" && conn.teamId && !this.answerAllowed(conn.teamId)) {
      return fail("too_many_tries", "That's a lot of changes at once. Wait a second, then send your answer again.");
    }
    if (conn.role === "host") {
      if (isTeamCommand) return fail("not_allowed");
      if (!conn.hostSession || !this.opts.sessionAlive(conn.hostSession)) {
        conn.bye("signed_out");
        return fail("not_allowed", "You have been signed out.");
      }
    }
    try {
      return await this.wired(this.commandHandler)(conn, name, args as Record<string, unknown>);
    } catch (e) {
      this.opts.log?.(`Command ${name} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
      return fail("server_error");
    }
  }
}

export type BunServer = Server<SocketData>;
