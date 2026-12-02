// Host auth HTTP routes (TECH-SPEC 9.2, 12.1, 12.2).

import type { App } from "./app.ts";
import { Busy, CredentialChanged, MIN_PASSWORD, type RateLimiter } from "./auth.ts";
import { AUTH_BODY_MAX, errorResponse, json, readJsonBody } from "./http.ts";

/** SA-08: blocks grow (1, 2, 4, 8, then 15 minutes), so say how long. SA-17: logged. */
function tooMany(app: App, limiter: RateLimiter, ip: string): Response {
  app.security.event("limiter_tripped", ip, "sign-in");
  const mins = Math.max(1, Math.ceil(limiter.blockedFor(ip) / 60_000));
  const wait = mins === 1 ? "a minute" : `${mins} minutes`;
  return errorResponse(429, "too_many_tries", `Too many wrong tries. Wait ${wait} and try again.`);
}

/** SA-08: every password check slot and queue place is taken. Not counted as a wrong try. */
/** LI-SEC-01: the password changed while this request was being checked. */
function changed(): Response {
  return errorResponse(409, "password_changed", "The host password was changed meanwhile. Sign in again with the current password.");
}

function busy(app: App, ip: string): Response {
  app.security.event("limiter_tripped", ip, "password checks busy");
  return errorResponse(429, "busy", "Lock-In is busy. Try again in a moment.");
}

export function registerAuthRoutes(app: App, limiter: RateLimiter): void {
  app.route("GET", "/api/auth/status", (_req, ctx) => {
    const setupNeeded = app.auth.setupNeeded();
    // Since PR 5 every setup needs the setup code (requests through the tunnel all look local).
    return json({ setupNeeded, signedIn: !!ctx.hostSession, setupCodeNeeded: setupNeeded });
  });

  app.route("POST", "/api/auth/setup", async (req, ctx) => {
    if (!app.auth.setupNeeded()) return errorResponse(409, "already_set", "A host password is already set. Sign in instead.");
    if (limiter.blocked(ctx.ip)) return tooMany(app, limiter, ctx.ip);
    const body = await readJsonBody(req, AUTH_BODY_MAX);
    if (!body) return errorResponse(400, "bad_request", "That request was not understood.");
    if (!app.auth.checkSetupCode(body.setupCode)) {
      limiter.fail(ctx.ip);
      app.security.event("setup_code_wrong", ctx.ip);
      return errorResponse(403, "bad_setup_code", "That setup code is not right. It is printed in the server log, or run \"lockin setup-code\" on the server.");
    }
    const password = body.password;
    if (typeof password !== "string" || [...password].length < MIN_PASSWORD) {
      return errorResponse(400, "weak_password", `The password must be at least ${MIN_PASSWORD} characters. A passphrase of a few words is easiest to remember.`);
    }
    if (password.length > 200) return errorResponse(400, "bad_request", "That password is too long.");
    let token: string;
    try {
      const gen = await app.auth.setPassword(password, app.auth.setupCode() ?? "");
      token = app.auth.createSessionFor(gen);
    } catch (e) {
      if (e instanceof Busy) return busy(app, ctx.ip);
      if (e instanceof CredentialChanged) return changed();
      throw e;
    }
    limiter.succeed(ctx.ip);
    ctx.setCookies.push(app.auth.sessionCookie(token));
    app.log("Host password set.");
    app.security.event("password_set", ctx.ip);
    return json({ ok: true });
  });

  app.route("POST", "/api/auth/login", async (req, ctx) => {
    if (app.auth.setupNeeded()) return errorResponse(409, "setup_needed", "No host password is set yet. Set one up first.");
    if (limiter.blocked(ctx.ip)) return tooMany(app, limiter, ctx.ip);
    const body = await readJsonBody(req, AUTH_BODY_MAX);
    if (!body || typeof body.password !== "string" || body.password.length > 200) {
      return errorResponse(400, "bad_request", "That request was not understood.");
    }
    let gen: string | null;
    try {
      gen = await app.auth.checkPassword(body.password);
    } catch (e) {
      if (e instanceof Busy) return busy(app, ctx.ip);
      throw e;
    }
    if (gen === null) {
      limiter.fail(ctx.ip);
      app.security.event("sign_in_failed", ctx.ip);
      return errorResponse(401, "bad_password", "That password is not right.");
    }
    let token: string;
    try {
      token = app.auth.createSessionFor(gen);   // LI-SEC-01: not if the password changed meanwhile
    } catch (e) {
      if (e instanceof CredentialChanged) return changed();
      throw e;
    }
    limiter.succeed(ctx.ip);
    ctx.setCookies.push(app.auth.sessionCookie(token));
    app.security.event("signed_in", ctx.ip);
    return json({ ok: true });
  });

  // Change the password from the console (Cas, 2026-11-29). Needs the current password as well
  // as a session, so an unattended signed-in laptop cannot be used to lock the host out. Wrong
  // current passwords count against the same per-IP limit as sign-in. Every other session is
  // signed out; this one stays.
  app.route("GET", "/api/auth/password", () => json({ setAt: app.auth.passwordSetAt() }), { host: true });

  app.route("POST", "/api/auth/password", async (req, ctx) => {
    const session = ctx.hostSession!;
    if (limiter.blocked(ctx.ip)) return tooMany(app, limiter, ctx.ip);
    const body = await readJsonBody(req, AUTH_BODY_MAX);
    if (!body || typeof body.current !== "string" || typeof body.password !== "string" || body.current.length > 200) {
      return errorResponse(400, "bad_request", "That request was not understood.");
    }
    const password = body.password;
    if ([...password].length < MIN_PASSWORD) {
      return errorResponse(400, "weak_password", `The new password must be at least ${MIN_PASSWORD} characters. A passphrase of a few words is easiest to remember.`);
    }
    if (password.length > 200) return errorResponse(400, "bad_request", "That password is too long.");
    let gen: string | null;
    try {
      gen = await app.auth.checkPassword(body.current);
    } catch (e) {
      if (e instanceof Busy) return busy(app, ctx.ip);
      throw e;
    }
    if (gen === null) {
      limiter.fail(ctx.ip);
      app.security.event("password_change_failed", ctx.ip);
      return errorResponse(403, "bad_password", "Your current password is not right.");
    }
    if (password === body.current) return errorResponse(400, "same_password", "The new password is the same as the current one. Choose a different one.");
    let signedOut: number;
    try {
      signedOut = await app.auth.changePassword(password, session, gen);
    } catch (e) {
      if (e instanceof Busy) return busy(app, ctx.ip);
      if (e instanceof CredentialChanged) return changed();
      throw e;
    }
    limiter.succeed(ctx.ip);
    app.log("Host password changed from the console.");
    app.security.event("password_changed", ctx.ip, `${signedOut} other session${signedOut === 1 ? "" : "s"} signed out`);
    return json({ ok: true, signedOut });
  }, { host: true });

  app.route("POST", "/api/auth/logout", (req, ctx) => {
    const { token } = app.auth.readSessionCookie(req.headers.get("cookie"));
    if (token) app.auth.deleteSession(token);
    ctx.setCookies.push(app.auth.clearCookie());
    if (app.auth.secureCookie) ctx.setCookies.push(app.auth.clearCookie(true));   // the pre-SA-13 name too
    if (token) app.security.event("signed_out", ctx.ip);
    return json({ ok: true });
  });
}
