// Pre-1.0 re-check helper (docs/RECHECK-1.0.md, "Shared Wi-Fi under guest pressure").
//
//   bun scripts/recheck-guests.ts <public URL> [--guests 65] [--pending 0] [--hold 120] [--rate 2]
//
// Opens sockets to <public URL>/ws from this computer, as strangers on the same Wi-Fi would
// (security audit LI-SEC-03). Run it from a laptop on the SAME Wi-Fi as the test phones, so
// Lock-In sees one address for all of them. Never run it at the pub or during a real night.
//
// --guests N   sockets that say hello as a phone with no team (a "guest"). Lock-In keeps 60
//              guest places per address: the first 60 should be welcomed, the rest closed
//              with code 1013 ("busy"). They are held open for --hold seconds (pinging, as a
//              phone does), so you can check that teams, the display and the console still
//              get back in while the guest places are full.
// --pending N  sockets that open and never say hello. Lock-In keeps 30 such places per
//              address and closes each after 5 seconds: about 30 should open, the rest be
//              refused (HTTP 429). Opened in one burst, before the guests.
// --rate R     new sockets a second (default 2: faster runs from a home connection were
//              partly refused by Cloudflare on the live re-check). The pending burst ignores it.
//
// Ctrl+C closes every socket at once. Nothing is joined or changed on the server.

export {};

const args = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const n = Number(args[i + 1]);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} needs a whole number`);
  return n;
};
const base = args.find((a) => /^https?:\/\//.test(a));
if (!base) {
  console.error("usage: bun scripts/recheck-guests.ts <public URL> [--guests 65] [--pending 0] [--hold 120] [--rate 2]");
  process.exit(2);
}
const origin = new URL(base).origin;
const wsUrl = origin.replace(/^http/, "ws") + "/ws";
const guests = flag("guests", 65);
const pending = flag("pending", 0);
const hold = flag("hold", 120);
const rate = Math.max(1, flag("rate", 2));

const held: WebSocket[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const connect = () => new WebSocket(wsUrl, { headers: { Origin: origin } } as unknown as string[]);

process.on("SIGINT", () => {
  for (const s of held) try { s.close(1000); } catch { /* closed */ }
  console.log("\nClosed every socket.");
  process.exit(0);
});

/** One socket that never says hello. Resolves "open" or "refused". */
function pendingSocket(): Promise<"open" | "refused"> {
  return new Promise((resolve) => {
    const s = connect();
    s.onopen = () => { held.push(s); resolve("open"); };
    s.onerror = () => resolve("refused");
    s.onclose = () => resolve("refused");
  });
}

/** One guest: hello as a team phone with no token. Resolves "welcome", "busy" or "refused". */
type GuestResult = "welcome" | "busy" | "refused" | "silent";
/** Close codes and errors seen on refused guests, for the summary ("1006" is a refused upgrade, e.g. Cloudflare's 429). */
const refusedWhy = new Map<string, number>();
const noteWhy = (why: string) => refusedWhy.set(why, (refusedWhy.get(why) ?? 0) + 1);

function guestSocket(): Promise<GuestResult> {
  return new Promise((resolve) => {
    const s = connect();
    let done = false;
    const finish = (r: GuestResult) => { if (!done) { done = true; clearTimeout(giveUp); resolve(r); } };
    // A socket that gets no answer at all within 10 seconds is counted as "silent" and closed,
    // so one stuck connection can't hold up the whole run.
    const giveUp = setTimeout(() => { try { s.close(1000); } catch { /* closed */ } finish("silent"); }, 10_000);
    s.onopen = () => s.send(JSON.stringify({ t: "hello", protocol: 1, role: "team" }));
    s.onmessage = (e) => {
      try {
        // Lock-In welcomes a guest, then closes it at once if the guest places are full:
        // count it only if it is still open a moment later.
        if (JSON.parse(String(e.data)).t === "welcome") {
          setTimeout(() => { if (s.readyState === WebSocket.OPEN) { held.push(s); finish("welcome"); } }, 500);
        }
      } catch { /* not JSON */ }
    };
    s.onclose = (e) => {
      if (e.code !== 1013 && !done) noteWhy(`close ${e.code}${e.reason ? ` "${e.reason}"` : ""}`);
      finish(e.code === 1013 ? "busy" : "refused");
    };
    s.onerror = () => { if (!done) noteWhy("error"); finish("refused"); };
  });
}

console.log(`Lock-In at ${origin}`);

if (pending > 0) {
  console.log(`\nOpening ${pending} sockets that never say hello, all at once…`);
  const results = await Promise.all(Array.from({ length: pending }, pendingSocket));
  const opened = results.filter((r) => r === "open").length;
  console.log(`  opened: ${opened}   refused: ${pending - opened}   (expected: about 30 opened, the rest refused)`);
  console.log("  Lock-In closes the opened ones after 5 seconds. Waiting 12 seconds before going on…");
  await sleep(12_000);
  held.length = 0;
}

if (guests > 0) {
  console.log(`\nOpening ${guests} guest sockets, ${rate} a second…`);
  const tally = { welcome: 0, busy: 0, refused: 0, silent: 0 };
  const waits: Promise<void>[] = [];
  for (let i = 0; i < guests; i++) {
    waits.push(guestSocket().then((r) => { tally[r]++; }));
    await sleep(1000 / rate);
  }
  await Promise.all(waits);
  console.log(`  welcomed: ${tally.welcome}   busy (1013): ${tally.busy}   other: ${tally.refused}   no answer: ${tally.silent}`);
  if (refusedWhy.size) console.log(`  other, by reason: ${[...refusedWhy].map(([k, n]) => `${k} x${n}`).join(", ")}`);
  console.log("  (expected with nobody else on this Wi-Fi: 60 welcomed, the rest busy)");
  if (hold > 0) {
    console.log(`\nHolding ${held.length} guest places for ${hold} seconds. Do the phone, display and console checks now.`);
    console.log("Press Ctrl+C to let them go early.");
    let c = 0;
    const pinger = setInterval(() => {
      for (const s of held) if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ t: "ping", c: ++c }));
    }, 20_000);
    for (let left = hold; left > 0; left -= 10) {
      const still = held.filter((s) => s.readyState === WebSocket.OPEN).length;
      console.log(`  ${left} s left, ${still} guests still open`);
      await sleep(Math.min(10, left) * 1000);
    }
    clearInterval(pinger);
  }
}

for (const s of held) try { s.close(1000); } catch { /* closed */ }
console.log("\nDone: every socket closed.");
process.exit(0);
