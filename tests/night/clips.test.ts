// Sound and video clips (H-24, H-25; Cas, 2026-11-29): they play on the display only and the
// host plays, pauses and restarts them. Phones never get the clip's address, only a line.
import { afterEach, describe, expect, test } from "bun:test";
import type { ServerMsg } from "../../src/shared/protocol.ts";
import { validateQuiz } from "../../src/shared/formats.ts";
import { connectClient, type TestClient } from "../helpers/client.ts";
import { FakeClock } from "../helpers/fake-clock.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";
import { fakeCopy, fakeRules, makeQuiz, q, text, writeQuiz } from "./fakes.ts";

const MP3 = new Uint8Array([...new TextEncoder().encode("ID3"), 4, 0, 0, 0, 0, 0, 0, ...Array.from({ length: 200 }, (_, i) => i)]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypisom"), 0, 0, 2, 0, ...Array.from({ length: 200 }, (_, i) => i)]);

const open: TestClient[] = [];
const servers: TestServer[] = [];
afterEach(async () => {
  while (open.length) open.pop()!.close();
  while (servers.length) await servers.pop()!.stop();
});

async function client(s: TestServer, role: "host" | "display" | "team", cookie?: string) {
  const c = await connectClient(s, { role, cookie });
  open.push(c);
  await c.hello({});
  return c;
}
function view(c: TestClient): any {
  const states = c.received.filter((m): m is Extract<ServerMsg, { t: "state" }> => m.t === "state");
  return states[states.length - 1]!.view;
}
async function ok(c: TestClient, name: string, args: object = {}) {
  const ack = await c.cmd(name, args);
  if (!ack.ok) throw new Error(`${name}: ${JSON.stringify(ack.error)}`);
  return ack.result as any;
}
async function refused(c: TestClient, name: string, args: object = {}) {
  const ack = await c.cmd(name, args);
  expect(ack.ok).toBe(false);
  return (ack as any).error.code as string;
}

async function setup() {
  const clock = new FakeClock();
  const s = await startTestServer({ clock, services: { rules: fakeRules, copyPicker: fakeCopy() } });
  servers.push(s);
  const video = q(text("Jaws"), { media: { kind: "video", file: "jaws.mp4" } });
  const audio = q(text("Queen"), { media: { kind: "audio", file: "queen.mp3", alt: "Opening bars" } });
  const plain = q(text("Paris"));
  const quiz = makeQuiz(`clips-${Math.random().toString(36).slice(2, 8)}`, [[video, audio, plain]]);
  writeQuiz(s.dataDir, quiz, { "jaws.mp4": MP4, "queen.mp3": MP3 });
  const cookie = await s.signIn();
  const host = await client(s, "host", cookie);
  const display = await client(s, "display", cookie);
  const { roomCode } = await ok(host, "night.open", { quizId: quiz.id });
  const phone = await client(s, "team");
  await ok(phone, "team.join", { roomCode, name: "The Clippers" });
  await ok(host, "quiz.start");
  await ok(host, "round.start");
  return { s, clock, host, display, phone, video, audio, plain, quiz, cookie };
}
const settle = () => Bun.sleep(150);

describe("clips in quiz files", () => {
  test("audio and video media are ready; a clip needs a clip's file type", () => {
    const ok1 = makeQuiz("ok", [[q(text("a"), { media: { kind: "video", file: "x.webm" } }), q(text("b"), { media: { kind: "audio", file: "y.m4a", alt: "Hum" } })]]);
    expect(validateQuiz(ok1).ok).toBe(true);
    const bad = makeQuiz("bad", [[q(text("a"), { media: { kind: "video", file: "x.mp3" } })]]);
    const r = validateQuiz(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]!.message).toBe("Round 1, question 1's video clip must be an MP4 or WebM video.");
  });
});

describe("clip playback (H-24, H-25)", () => {
  test("the display and host get the clip's address; the phone gets a line and no address", async () => {
    const { host, display, phone, video } = await setup();
    expect(view(display).night.clips).toBe(true);
    await ok(host, "question.next");
    await settle();
    const dq = view(display).question;
    expect(dq.image).toBeNull();
    expect(dq.clip.kind).toBe("video");
    expect(dq.clip.url.startsWith(`/media/q/${video.id}?v=`)).toBe(true);
    expect(dq.clip.play).toEqual({ state: "stopped", positionMs: 0, at: null });
    expect(view(host).current.clip.url).toBe(dq.clip.url);
    const pq = view(phone).questions[0];
    expect(pq.clip.url).toBeNull();
    expect(pq.clip.line).toBe("clip_video#0");
    expect(JSON.stringify(view(phone))).not.toContain("/media/q/");
  });

  test("play, pause, resume and restart keep where the clip is, in server time", async () => {
    const { clock, host, display, video } = await setup();
    await ok(host, "question.next");
    await settle();
    expect(view(host).can["clip.play"]).toBe(true);
    expect(view(host).can["clip.pause"]).toBe(false);
    const t0 = clock.now();
    await ok(host, "clip.play", { questionId: video.id });
    await settle();
    expect(view(display).question.clip.play).toEqual({ state: "playing", positionMs: 0, at: t0 });
    expect(view(host).can["clip.pause"]).toBe(true);

    clock.advance(4_000);
    await ok(host, "clip.pause");
    await settle();
    expect(view(display).question.clip.play).toEqual({ state: "paused", positionMs: 4_000, at: null });

    clock.advance(10_000);
    await ok(host, "clip.play", { questionId: video.id });
    await settle();
    expect(view(display).question.clip.play).toEqual({ state: "playing", positionMs: 4_000, at: clock.now() });

    clock.advance(2_000);
    await ok(host, "clip.restart", { questionId: video.id });
    await settle();
    expect(view(display).question.clip.play).toEqual({ state: "playing", positionMs: 0, at: clock.now() });
  });

  test("a clip stops when its question locks or the next one is shown; refusals", async () => {
    const { host, display, video, audio, plain } = await setup();
    expect(await refused(host, "clip.play", { questionId: video.id })).toBe("wrong_phase");
    await ok(host, "question.next");
    expect(await refused(host, "clip.play", { questionId: audio.id })).toBe("question_closed");
    await ok(host, "clip.play", { questionId: video.id });
    await ok(host, "lock");
    await settle();
    expect(view(host).can["clip.play"]).toBe(false);
    expect(await refused(host, "clip.pause")).toBe("wrong_phase");

    await ok(host, "question.next");
    await ok(host, "clip.play", { questionId: audio.id });
    await settle();
    expect(view(display).question.clip.kind).toBe("audio");
    expect(view(display).question.clip.play.state).toBe("playing");
    await ok(host, "lock");
    await ok(host, "question.next");
    await settle();
    expect(view(display).question.id).toBe(plain.id);
    expect(view(display).question.clip).toBeNull();
    expect(await refused(host, "clip.play", { questionId: plain.id })).toBe("wrong_phase");
  });

  test("the clip is served to the display in byte ranges once its question is shown", async () => {
    const { s, host, display, video, cookie } = await setup();
    await ok(host, "question.next");
    await settle();
    const url = view(display).question.clip.url as string;
    const part = await s.fetch(url, { headers: { Range: "bytes=0-15" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-type")).toBe("video/mp4");
    expect(part.headers.get("content-range")).toBe(`bytes 0-15/${MP4.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(MP4.slice(0, 16));
    const whole = await s.fetch(url);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("cache-control")).toContain("max-age");
    // Not before it is shown (no host session).
    expect((await s.fetch(`/media/q/${view(host).round.questions[1].id}`)).status).toBe(404);
    // LI-SEC-02: without the display's key, a shown clip is not there either: no bytes, no size.
    const bare = url.replace(/&k=[0-9a-f]+/, "");
    expect(bare).not.toBe(url);
    for (const init of [{}, { headers: { Range: "bytes=0-15" } }, { method: "HEAD" }]) {
      const r = await s.fetch(bare, init);
      expect(r.status).toBe(404);
      expect(r.headers.get("content-range")).toBeNull();
    }
    expect((await s.fetch(url.replace(/&k=([0-9a-f])/, (_m, c) => `&k=${c === "0" ? "1" : "0"}`))).status).toBe(404);   // a wrong key
    expect((await s.fetch(bare, { cookie })).status).toBe(200);   // the signed-in host may
    void video;
  });

  test("replay at reveal: the host plays the clip again beside the answer; it stops when the reveal moves on (Cas, 2026-11-29)", async () => {
    const { clock, host, display, phone, video, audio, plain } = await setup();
    for (let i = 0; i < 3; i++) { await ok(host, "question.next"); await ok(host, "lock"); }
    await ok(host, "round.finish");
    await ok(host, "reveal.start");
    await settle();
    // The first question is revealed with its clip stopped (the asking play was dropped at the lock).
    expect(view(display).reveal.question.id).toBe(video.id);
    expect(view(display).reveal.question.clip.play.state).toBe("stopped");
    expect(view(host).can["clip.play"]).toBe(true);
    expect(await refused(host, "clip.play", { questionId: audio.id })).toBe("question_closed");
    await ok(host, "clip.play", { questionId: video.id });
    await settle();
    expect(view(display).reveal.question.clip.play).toEqual({ state: "playing", positionMs: 0, at: clock.now() });
    clock.advance(3_000);
    await ok(host, "clip.pause");
    await ok(host, "clip.restart", { questionId: video.id });
    await settle();
    expect(view(display).reveal.question.clip.play.positionMs).toBe(0);
    // Phones never get the clip's address, at the reveal either.
    expect(JSON.stringify(view(phone))).not.toContain("/media/q/");
    await ok(host, "reveal.next");
    await settle();
    expect(view(display).reveal.question.id).toBe(audio.id);
    expect(view(display).reveal.question.clip.play.state).toBe("stopped");
    await ok(host, "clip.play", { questionId: audio.id });
    await ok(host, "reveal.next");
    await settle();
    expect(view(display).reveal.question.id).toBe(plain.id);
    expect(view(host).can["clip.play"]).toBe(false);
    expect(await refused(host, "clip.play", { questionId: plain.id })).toBe("wrong_phase");
  });
});
