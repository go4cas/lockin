// Changing the host password from the console (Cas, 2026-11-29): POST /api/auth/password.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { connectClient, type TestClient } from "../helpers/client.ts";
import { FakeClock } from "../helpers/fake-clock.ts";
import { TEST_PASSWORD, startTestServer, type TestServer } from "../helpers/server.ts";

const NEW_PASSWORD = "a brand new passphrase";
const servers: TestServer[] = [];
const clients: TestClient[] = [];
afterEach(async () => {
  while (clients.length) clients.pop()!.close();
  while (servers.length) await servers.pop()!.stop();
});

async function server(opts: Parameters<typeof startTestServer>[0] = {}) {
  const s = await startTestServer(opts);
  servers.push(s);
  return s;
}

const change = (s: TestServer, body: unknown, cookie?: string, headers?: Record<string, string>) =>
  s.fetch("/api/auth/password", { method: "POST", body: JSON.stringify(body), cookie, headers });
const status = async (s: TestServer, cookie: string) => (await (await s.fetch("/api/auth/status", { cookie })).json()).signedIn;

describe("change password from the console", () => {
  test("needs a session", async () => {
    const s = await server();
    await s.signIn();
    expect((await change(s, { current: TEST_PASSWORD, password: NEW_PASSWORD })).status).toBe(401);
    expect((await s.fetch("/api/auth/password")).status).toBe(401);
  });

  test("needs the right current password; wrong ones are logged and count against the sign-in limit", async () => {
    const s = await server();
    const cookie = await s.signIn();
    const ip = { "CF-Connecting-IP": "203.0.113.20" };
    for (let i = 0; i < 5; i++) {
      const res = await change(s, { current: "not my password", password: NEW_PASSWORD }, cookie, ip);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("bad_password");
    }
    // Blocked now, even with the right password.
    const res = await change(s, { current: TEST_PASSWORD, password: NEW_PASSWORD }, cookie, ip);
    expect(res.status).toBe(429);
    expect(s.logs.some((l) => l.includes("Security: password_change_failed from"))).toBe(true);
    // The password did not change.
    expect(await s.app.auth.verifyPassword(TEST_PASSWORD)).toBe(true);
  });

  test("the new password must be 8 to 200 characters and different", async () => {
    const s = await server();
    const cookie = await s.signIn();
    let res = await change(s, { current: TEST_PASSWORD, password: "short" }, cookie);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("weak_password");
    res = await change(s, { current: TEST_PASSWORD, password: "x".repeat(201) }, cookie);
    expect(res.status).toBe(400);
    res = await change(s, { current: TEST_PASSWORD, password: TEST_PASSWORD }, cookie);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("same_password");
    res = await change(s, { current: TEST_PASSWORD }, cookie);
    expect(res.status).toBe(400);
  });

  test("changes the password, keeps this session and signs out every other one", async () => {
    const clock = new FakeClock();
    const s = await server({ clock });
    const mine = await s.signIn();
    const other = await s.signIn();
    const third = await s.signIn();
    const otherSocket = await connectClient(s, { role: "host", cookie: other });
    clients.push(otherSocket);
    await otherSocket.hello();
    const mySocket = await connectClient(s, { role: "host", cookie: mine });
    clients.push(mySocket);
    await mySocket.hello();

    clock.advance(60_000);
    const res = await change(s, { current: TEST_PASSWORD, password: NEW_PASSWORD }, mine);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, signedOut: 2 });
    expect(res.headers.get("set-cookie")).toBeNull();   // the same cookie stays valid

    expect(await status(s, mine)).toBe(true);
    expect(await status(s, other)).toBe(false);
    expect(await status(s, third)).toBe(false);
    expect((await otherSocket.next("bye")).reason).toBe("signed_out");
    // The changing console's own socket carries on.
    mySocket.send({ t: "ping", c: 1 });
    await mySocket.next("pong");
    expect(mySocket.received.some((m) => m.t === "bye")).toBe(false);

    expect(await s.app.auth.verifyPassword(TEST_PASSWORD)).toBe(false);
    expect(await s.app.auth.verifyPassword(NEW_PASSWORD)).toBe(true);
    const file = JSON.parse(readFileSync(join(s.dataDir, "auth.json"), "utf8"));
    expect(file.passwordHash).toStartWith("$argon2id$");
    expect(file.setAt).toBe(clock.now());
    expect(JSON.stringify(file)).not.toContain(NEW_PASSWORD);
    expect(s.logs.some((l) => l.includes("Security: password_changed from") && l.includes("2 other sessions signed out"))).toBe(true);
    expect(s.logs.join("\n")).not.toContain(NEW_PASSWORD);

    // Sign in with the new one; the old one is refused.
    expect((await s.fetch("/api/auth/login", { method: "POST", body: JSON.stringify({ password: TEST_PASSWORD }) })).status).toBe(401);
    expect((await s.fetch("/api/auth/login", { method: "POST", body: JSON.stringify({ password: NEW_PASSWORD }) })).status).toBe(200);
  });

  test("GET says when the password was last set", async () => {
    const clock = new FakeClock();
    const s = await server({ clock });
    const cookie = await s.signIn();
    expect(await (await s.fetch("/api/auth/password", { cookie })).json()).toEqual({ setAt: clock.now() });
  });

  test("is refused from another site (Origin check)", async () => {
    const s = await server();
    const cookie = await s.signIn();
    const res = await s.fetch("/api/auth/password", { method: "POST", cookie, origin: "https://evil.example", body: JSON.stringify({ current: TEST_PASSWORD, password: NEW_PASSWORD }) });
    expect(res.status).toBe(403);
    expect(await s.app.auth.verifyPassword(TEST_PASSWORD)).toBe(true);
  });

  test("the console page needs a session", async () => {
    const s = await server();
    await s.signIn();
    const res = await s.fetch("/host/password", { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/host/login?next=%2Fhost%2Fpassword");
  });
});
