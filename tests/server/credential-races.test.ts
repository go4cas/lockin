// Security audit LI-SEC-01 (2026-12-02): a sign-in, setup or password change checked against an
// earlier password can't finish after the password changed. A gated fake hasher holds each
// check open so the race can be set up exactly.
import { afterEach, describe, expect, test } from "bun:test";
import type { PasswordHasher } from "../../src/server/auth.ts";
import { TEST_PASSWORD, startTestServer, type TestServer } from "../helpers/server.ts";

const NEW = "a brand new passphrase";
const servers: TestServer[] = [];
afterEach(async () => { while (servers.length) await servers.pop()!.stop(); });

/** A hasher whose verify() (and, when held, hash()) waits until released. */
function gated() {
  const waiting: (() => void)[] = [];
  let holdVerify = false, holdHash = false;
  let n = 0;
  const wait = () => new Promise<void>((r) => waiting.push(r));
  const hasher: PasswordHasher = {
    hash: async (p) => { if (holdHash) await wait(); return `fake:${n++}:${p}`; },
    verify: async (p, h) => { if (holdVerify) await wait(); return h.endsWith(`:${p}`); },
  };
  return {
    hasher,
    hold(what: { verify?: boolean; hash?: boolean }) { holdVerify = !!what.verify; holdHash = !!what.hash; },
    async held(count = 1) { for (let i = 0; i < 200 && waiting.length < count; i++) await Bun.sleep(5); expect(waiting.length).toBe(count); },
    release() { holdVerify = holdHash = false; while (waiting.length) waiting.shift()!(); },
  };
}

async function server(g: ReturnType<typeof gated>) {
  const s = await startTestServer({ hasher: g.hasher });
  servers.push(s);
  return s;
}
const post = (s: TestServer, path: string, body: unknown, cookie?: string) =>
  s.fetch(path, { method: "POST", body: JSON.stringify(body), cookie });
const signedIn = async (s: TestServer, res: Response) => {
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  return (await (await s.fetch("/api/auth/status", { cookie })).json()).signedIn as boolean;
};

describe("LI-SEC-01", () => {
  test("a sign-in checked against the old password that finishes after a new password is set gets no session", async () => {
    const g = gated();
    const s = await server(g);
    const host = await s.signIn();
    g.hold({ verify: true });
    const racing = post(s, "/api/auth/login", { password: TEST_PASSWORD });
    await g.held();
    const gen = s.app.auth.credential()!;
    g.hold({});
    await s.app.auth.setPassword(NEW);   // a reset and a new setup, while the sign-in was being checked
    expect(s.app.auth.credential()).not.toBe(gen);
    g.release();
    const res = await racing;
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("password_changed");
    expect(await signedIn(s, res)).toBe(false);
    expect((await (await s.fetch("/api/auth/status", { cookie: host })).json()).signedIn).toBe(false);
  });

  test("a console change wins over a sign-in that was being checked at the same time", async () => {
    const g = gated();
    const s = await server(g);
    const host = await s.signIn();
    const before = await post(s, "/api/auth/login", { password: TEST_PASSWORD });   // signed in before the change
    g.hold({ verify: true });
    const racing = post(s, "/api/auth/login", { password: TEST_PASSWORD });
    await g.held();
    g.hold({});   // the change's own check runs straight through
    expect((await post(s, "/api/auth/password", { current: TEST_PASSWORD, password: NEW }, host)).status).toBe(200);
    g.release();
    const res = await racing;
    expect(res.status).toBe(409);
    expect(await signedIn(s, res)).toBe(false);
    expect(await signedIn(s, before)).toBe(false);   // signed out by the change
    expect((await (await s.fetch("/api/auth/status", { cookie: host })).json()).signedIn).toBe(true);   // the changer stays
  });

  test("two password changes at once: one wins, the other is refused and writes nothing", async () => {
    const g = gated();
    const s = await server(g);
    const host = await s.signIn();
    g.hold({ hash: true });
    const a = post(s, "/api/auth/password", { current: TEST_PASSWORD, password: "first new passphrase" }, host);
    const b = post(s, "/api/auth/password", { current: TEST_PASSWORD, password: "second new passphrase" }, host);
    await g.held(2);
    g.release();
    const statuses = [(await a).status, (await b).status].sort();
    expect(statuses).toEqual([200, 409]);
    const okFirst = await s.app.auth.verifyPassword("first new passphrase");
    const okSecond = await s.app.auth.verifyPassword("second new passphrase");
    expect(okFirst !== okSecond).toBe(true);
  });

  test("two setups at once: only one sets the password", async () => {
    const g = gated();
    const s = await server(g);
    const code = s.app.auth.ensureSetupCode()!;
    g.hold({ hash: true });
    const a = post(s, "/api/auth/setup", { setupCode: code, password: "first passphrase" });
    const b = post(s, "/api/auth/setup", { setupCode: code, password: "second passphrase" });
    await g.held(2);
    g.release();
    const ra = await a, rb = await b;
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const winner = ra.status === 200 ? ra : rb;
    expect(await signedIn(s, winner)).toBe(true);
    expect(await signedIn(s, ra.status === 200 ? rb : ra)).toBe(false);
  });

  test("a change whose session was signed out while it was hashing writes nothing", async () => {
    const g = gated();
    const s = await server(g);
    const host = await s.signIn();
    const before = s.app.auth.credential();
    g.hold({ hash: true });
    const ch = post(s, "/api/auth/password", { current: TEST_PASSWORD, password: NEW }, host);
    await g.held();
    await s.fetch("/api/auth/logout", { method: "POST", cookie: host });
    g.release();
    expect((await ch).status).toBe(409);
    expect(s.app.auth.credential()).toBe(before);
  });

  test("lockin reset-password while a sign-in is being checked: no session", async () => {
    const g = gated();
    const s = await server(g);
    await s.signIn();
    g.hold({ verify: true });
    const racing = post(s, "/api/auth/login", { password: TEST_PASSWORD });
    await g.held();
    s.app.auth.resetPassword();   // what the CLI does, from another process, to the same files
    g.release();
    const res = await racing;
    expect(res.status).toBe(409);
    expect(await signedIn(s, res)).toBe(false);
  });
});
