# Lock-In: technical spec

This is how Lock-In is built. It turns [REQUIREMENTS.md](REQUIREMENTS.md) into a design that build threads can implement in parallel without colliding. Where this file and REQUIREMENTS.md differ on *what* the product does, REQUIREMENTS.md wins; this file decides *how*. The decisions behind it are in [NOTES.md](NOTES.md), and the visual design is in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) (Last Call).

Sections 5 to 11 are **contracts**. The TypeScript blocks in them are normative: B0 copies them into `src/shared/` and build threads code against them. Once this file is merged, a contract changes only with Cas's agreement (project rule), recorded in NOTES.md.

## Contents

1. Decisions on the open items
2. System overview
3. Stack and code rules
4. Runtime: one binary, hosted
5. Data folder and file formats
6. Data model (SQLite)
7. The night: state machine
8. Marking, scoring and positions
9. HTTP routes
10. WebSocket protocol
11. Reconnect, rejoin and moving a team
12. Security
13. Testing
14. Build plan (B0 to B9)
15. Open questions

---

## 1. Decisions on the open items

### 1.1 Host on the TV laptop or on a separate device (N3)

Three setups are realistic. All talk only to the server, so the software supports every one of them; the question is which one the console layout and the run sheet are designed around.

| | A. One laptop, HDMI to the TV | B. Laptop on HDMI plus a host tablet or phone | C. Host device only; display on its own browser or a cast |
|---|---|---|---|
| Devices for the host | 1 | 2 | 1 (plus the display) |
| How the display gets the picture | Laptop's second screen (extended display), display page full screen | Same as A | Smart-TV browser, or "Cast tab" from desktop Chrome to a Chromecast |
| Display reliability | Best: a normal desktop browser, wired | Best | Weakest: the TV's own browser may be older than the baseline (1.2), cast lag of 1 to 2 s, remote-control typing |
| Host mobility | Tied to the TV's cable | Free to walk the room | Free |
| Risk | **Mirrored display shows the console, and its answers, to the room.** Moving a window to the display and making it full screen is fiddly for staff | Two devices to keep charged and signed in | Display setup on the night depends on the TV model |
| Network | Laptop needs the server (internet) | Same | Display needs the server too |

**Decision:**

- **The pilot's recommended setup is A**, upgraded to **B** when the host wants to walk around. It avoids smart-TV quirks on night one, and the laptop is needed anyway.
- **The console layout is designed for a laptop first (1280 px and up) and works on a tablet (768 px and up).** A phone-sized console is not a target for `v1.0.0`.
- **The console assumes it is never on the display.** To cut the mirroring risk in setup A, the console has an **"Open display" button** that opens `/display` in a new window, and the run sheet (Release) shows how to set "extend" rather than "mirror" on Windows and macOS. Design may add a "hide answers" switch on the console; that would be a small scope addition, so it goes to Cas first (open question 15.2).
- **Several host devices can be signed in at once** (S-03). Commands are applied in the order the server receives them, and every console shows the same state.

### 1.2 Smart TVs and casting (T-01)

**Decided by Cas (2026-11-24): the display supports modern browsers only.** The display page is an ArrowJS page like the console and the phones (3.1), and its baseline is Chromium 86 / Safari 14 class engines (3.3). That is roughly smart TVs from 2022 onwards, plus any current desktop browser or Chromecast. Pubs with an older TV use a laptop over HDMI or a Chromecast instead. A vanilla fallback display page for older TVs is **not** planned for `v1.0.0`; it can be added later if users report displays that don't work (15.4).

Support has three tiers:

| Tier | Setups | What it means |
|---|---|---|
| **Supported, tested before `v1.0.0`** | A laptop over HDMI with current Chrome, Edge, Firefox or Safari. "Cast tab" from desktop Chrome to a Chromecast or Google TV. The smart-TV browser and the streaming or casting device at the pilot pub (Cas reports a modern TV; models to confirm, 15.1). | Checked by hand on real hardware (T-01). |
| **Targeted, not tested** | Smart-TV browsers at or above the baseline in 3.3 (roughly Samsung Tizen and LG webOS models from 2022 onwards; check the browser version, not the year), Android TV and Google TV browsers with Chromium 86 or newer, current Fire TV Silk browser, AirPlay or Miracast screen extension from a laptop (behaves like HDMI). | The code follows the baseline in 3.3, so these should work; bugs are fixed when reported. |
| **Not supported** | Smart-TV browsers older than the baseline (use a laptop or Chromecast instead), casting a browser tab to a Fire TV stick (not possible), anything that needs input on the display (T-22). | The display page says so in plain English instead of showing a blank screen (B6). |

The display page does not need casting software of its own: Cast tab mirrors a Chrome tab, so it inherits the 1 to 2 s lag that T-04 already allows for.

**Sound and video clips on the display (H-24, H-25, T-21; Cas, 2026-11-29).** Browsers refuse to start sound until someone has pressed something on the page (Chrome's autoplay rule; an Android TV browser built on WebView may require the press for every play). The display does not depend on it: when `play()` is refused (`NotAllowedError`) the clip box shows a large **Press OK to play the clip** button, focused so the remote's OK presses it, and the clip then plays from where it was (the display keeps how long it waited, so the start is not skipped). When the night's quiz has clips, the lobby and holding page show a focused note asking for one press of OK, which is enough for Chrome-based browsers for the rest of the page's life. The display has no other input (T-22 still holds). One media element is kept outside Arrow and moved into the screen's clip slot, so view updates never restart it; it follows the server's `ClipPlay` and seeks when it is more than 1.2 s out. MP4 (H.264 + AAC) video and MP3 sound are the formats to use for a TV; WebM, OGG and WAV play in Chromium browsers. A clip's sound goes wherever the TV's sound goes (the pub speakers through HDMI or the TV's own); on Cast tab the sound is cast with the picture.

### 1.3 Platforms and local mode (S-01, S-02)

**Local mode is Later (Cas, 2026-11-23).** It does not hold up the pilot or the launch. Until then Lock-In is built for one platform, **Linux x64**, and runs only in hosted mode on a VPS. The design keeps local mode possible: the server is one process with no dependency on the VPS or Cloudflare, so adding it later is the extra work listed in 4.8, not a redesign.

### 1.4 Server restart during a night (S-05)

Confirmed, at low cost. Every state change is written to SQLite in the same step that applies it, before the client gets its acknowledgement (section 6.3). `bun:sqlite` is synchronous and in WAL mode a write takes well under a millisecond, so this is cheap even at 30 teams answering at once. On start, the server reloads any open night and carries on (section 7.6).

### 1.5 Home-screen install (P-10)

A full web-app install needs a secure context (HTTPS). Hosted mode has HTTPS through Cloudflare, so P-10 works as written. (Local mode, when it comes, would only get a home-screen shortcut; see 4.8.)

---

## 2. System overview

```
           ┌──────────────── one Lock-In process ────────────────┐
 phones ───┤ HTTP: pages, static files, theme, media, REST (host) │
 Display     ───┤ WebSocket /ws: hello → state views ← commands        ├── data folder
 host   ───┤ Night engine (in memory, written through to SQLite)  │   (files + lockin.db)
           └──────────────────────────────────────────────────────┘
```

- **One process** serves every page and the one WebSocket endpoint. No device talks to another device (S-26).
- **Server-authoritative.** The night engine holds the night's state in memory, writes every change through to SQLite, and pushes each connected client a **view** of the state for its role (host, display or team). Clients render the view they are given and send commands; they never compute scores or decide the lock.
- **Full views, not deltas.** After every change the server sends each client its whole current view. Views are small (a 30-team leaderboard is a few kilobytes), and it makes reconnecting trivial: a client that reconnects gets the current view and renders it.
- **Plain files** hold quizzes, the theme and venue settings (S-09). **SQLite** holds nights, teams, answers, marks, history and host sessions.

---

## 3. Stack and code rules

### 3.1 Stack

- **Server:** Bun (pinned in `package.json` `engines` and in CI; currently 1.4.x) and TypeScript. Built-ins only: `Bun.serve` (HTTP and WebSocket), `bun:sqlite`, `Bun.password` (argon2id), `node:os`, `node:fs`, `node:crypto`.
- **Runtime dependencies: none.** `package.json` has no `dependencies`. `devDependencies` are limited to `typescript` and `@types/bun`, used only for `bun run typecheck`. The vendored Arrow files (above) are the one agreed exception in the browser; adding or updating any third-party code is a contract change that needs Cas.
- **Browser:** [ArrowJS](https://arrow-js.com) core, `@arrow-js/core` 1.0.6 (MIT), for reactive templates on every page: host console, display and phones (agreed with Cas 2026-11-24). It is **vendored unchanged** in `public/vendor/arrow/` (version, source and checksums in its `vendor.json`), served from our own server and embedded in the binary: no CDN, no npm package, no import map. It is the only third-party browser code. Quiver and other Arrow add-ons are not used. CSS is vanilla CSS. **No bundler or transpiler for browser code**, so what is in `public/` is what runs.
- **Tests:** `bun test`. CI runs `bun run typecheck` and `bun test` on every PR.
- **Browser check tooling (agreed with Cas 2026-11-24, code review LI-018):** Playwright is pinned in its own package, `tools/browser/` (`package.json` and `bun.lock`), not in the root `package.json`. Nothing in it is shipped or imported by the app. CI's `browser` job installs it and runs the browser checks (13.3).

### 3.2 Repository layout and ownership

Each build thread owns the paths marked for it. A thread changes another thread's paths only through a contract change agreed with Cas. Paths marked B0 are shared contracts: after B0 merges, they change only by agreement.

```
package.json, tsconfig.json, bunfig.toml        B0
.github/workflows/ci.yml                        B0
scripts/build.ts                                B0 (dev run), B8 (compile and packaging)
scripts/fixture-server.ts                       B0
src/shared/protocol.ts                          B0  contract: WS envelope, commands, views (section 10)
src/shared/formats.ts                           B0  contract: quiz, theme, venue file types and validators (section 5)
src/shared/rules-api.ts                         B0  contract: marking and scoring function signatures (section 8)
src/server/main.ts                              B0  CLI, wires modules together
src/server/config.ts                            B0
src/server/http.ts, static.ts                   B0  router and static files
src/server/ws.ts                                B0  socket hub, hello, ping, auth of roles
src/server/auth.ts                              B0  host password, sessions, setup code
src/server/db.ts, src/server/migrations/        B0  schema (section 6); new tables need agreement
src/server/night/                               B1  engine, commands, views, persistence, history API
src/server/rules/                               B2  pure marking, scoring, positions
src/server/quizzes/                             B3  quiz store, media store, quiz REST
src/server/branding/                            B4  theme, venue settings, /theme.css, copy pools
src/server/qr/                                  B8  QR code encoder and /qr routes
src/server/ai/                                      AI help: provider interface, Anthropic adapter, switches, spend cap, /api/ai (NOTES "AI features"); Bouncer (bouncer.ts), Brewmaster (brewmaster.ts), builder jobs (jobs.ts, builder-routes.ts)
public/shared/                                  B0  ws-client.js, clock.js, base.css, view helpers
public/host/index.html, host.css, nav           B0  console shell, login and setup pages
public/host/build/                              B3  library and builder
public/host/brand/                              B4  branding, venue and holding-page settings; ai.js is the AI help tab
public/host/run/, public/host/history/          B5  run the night, history list
public/host/how/                                     "How Lock-In works": how the screens connect (linked from home and Displays)
public/display/                                      B6
public/phone/                                   B7  phone pages, manifest, service worker, install guide
public/vendor/                                  contract: vendored third-party browser code (ArrowJS, 3.1); changes only with Cas's agreement
tests/fixtures/views/                           B0  sample views per role and phase (section 13.2)
tests/<module>/                                 owned by the module's thread
tests/load/, tests/e2e/                         B9
```

Each server module exposes one `register(app: App)` function from its `index.ts`. B0 creates every module folder with an empty `register`, and `main.ts` already calls all of them, so no build thread edits `main.ts`.

Shared services are built once per app by the composition root, `createServices()` in `src/server/services.ts`, before any module registers (code review LI-020): the rules, the copy picker, the branding store, the quiz store, display pairing and AI help (`app.services.ai`, 12.7). A module reaches them through `app.services`; all are required and read-only. Tests swap the rules and the copy picker through `AppOptions.services` when the app is built. The socket hub's four plug-ins (command handler, view provider, team token resolver, display authoriser) are checked by `hub.assertWired()` at the end of `createApp()`, so a missing one fails at start, not as a fail-open default.

### 3.3 Browser baselines

| Page | Must run on | So it may use |
|---|---|---|
| **Display** (`public/display/`, plus `public/shared/` and `public/vendor/`, which the display loads) | Chromium 86 and Safari 14 class engines: roughly smart TVs from 2022 onwards, Chromecast with Google TV, any current desktop browser (1.2) | **JS:** ES modules (`<script type="module">`, `import`/`export`, dynamic `import()`), `async`/`await`, `?.`, `??`, `??=`/`\|\|=`/`&&=`, object and array spread, classes without fields. **Not:** class fields or `#private`, top-level `await`, import maps, `.at()`, `structuredClone()`, `Object.hasOwn()`, `.findLast()`, `.toSorted()`/`.toReversed()`/`.toSpliced()`, `WeakRef`, regex lookbehind. **CSS:** grid (spaced with `grid-gap`), flexbox (spaced with margins), custom properties, `calc()`, `clamp()`/`min()`/`max()`, `vw`/`vh`, transforms, transitions, `@keyframes`, `conic-gradient()`, `@font-face` (WOFF2). **Not:** `gap`/`row-gap`/`column-gap` (flexbox `gap` is Safari 14.1), `aspect-ratio`, `:is()`/`:where()`/`:has()`, `:focus-visible`, `backdrop-filter`, `color-mix()`/`oklch()`/`lab()`, the `inset` shorthand, `@container`/`@layer`, `dvh`/`svh`/`lvh`. |
| **Phone** | Current and previous major Safari on iOS and Chrome on Android (P-01) | Modern JS (ES2022, modules) and CSS. Files from `public/shared/` and `public/vendor/` must still follow the display rules. |
| **Host console** | Current Chrome, Edge, Firefox and Safari on laptops; Safari and Chrome on tablets | Modern JS and CSS. |

A test (`tests/browser-baseline.test.ts`, B0) scans `public/display/`, `public/shared/` and `public/vendor/` for the banned JS and CSS above and fails the build if it finds any. The same test checks that no page code in `public/` (outside `public/vendor/`) uses an HTML sink such as `innerHTML` (12.4).

Browser files may use JSDoc types with `// @ts-check` and `import('../../src/shared/protocol').DisplayView` style typedefs; they are type-checked by `bun run typecheck` but served unchanged. `tsconfig.json` maps `/vendor/*` to `public/vendor/*`, so `import { html } from "/vendor/arrow/index.mjs"` type-checks as written.

### 3.4 Front-end pattern (ArrowJS)

Every page follows the same pattern, so the console, display and phone code read alike. The server stays authoritative (2): Arrow only draws the view it is given and keeps the page's own short-lived UI state.

- **Pages are ES modules** that import Arrow by absolute path: `import { html, reactive, watch, component } from "/vendor/arrow/index.mjs"`. Import maps are not used (the display baseline does not have them).
- **The shared classic scripts stay as they are.** A page loads `public/shared/ws-client.js` and `clock.js` with plain `<script>` tags before its module and uses `window.LockIn` (B0). They keep `seq` ordering, reconnects and the clock; Arrow is not loaded by `public/shared/`. `view.js` helpers (`countdown`, `joinNames`, `teamColour`) are still used; its `el()`/`replace()` DOM helpers are not needed in Arrow pages.
- **One view store per page.** `const page = reactive({ view: null, status: "connecting" })`. The client's state callback does `page.view = view` with the whole view; Arrow redraws only what changed.
- **Live slots are functions.** Anything that comes from the view is written `${() => page.view.round.title}`. A bare `${value}` renders once and never updates, so it is only for constants.
- **Lists are keyed by stable ids** with `.key()` (team id, question id, round id, group id), so leaderboard rows, team lists and answer groups move instead of being rebuilt, and the display's leaderboard re-order animation works on the same nodes.
- **Local UI state lives in its own store, never inside `page.view`.** A typed answer, an open dialog, the builder's draft quiz and the branding page's unsaved colours sit in a separate `reactive()` object, so a new view from the server never clears what someone is typing or moves focus.
- **Reusable pieces are `component()`s** (countdown, answer inputs, leaderboard row, team chip), kept in the owning page's folder. A piece that two roles need goes to its own module under that role's folder and is shared by import, never copied.
- **Side effects use `watch()`**: playing a sound, starting a flash, scheduling the timer tick.
- **Text is data, never markup** (12.4). Arrow puts every `${}` value into a text node or an attribute value. Templates are always tagged template literals written in the source; data is never concatenated into a template or passed to an HTML sink. URLs in `href`/`src` come from the server's own routes, never from team input.
- **No business logic in the browser.** Pages never compute scores, marks, positions or the lock; they send commands and render views.

---

## 4. Runtime: one binary, hosted

### 4.1 Commands

The one executable, `lockin`, takes an optional subcommand:

| Command | What it does |
|---|---|
| `lockin` or `lockin serve` | Starts the server (what systemd runs on the VPS). |
| `lockin reset-password` | Removes the host password and prints a new setup code (S-03). |
| `lockin setup-code` | Prints the current setup code if no password is set. |
| `lockin --version` | Prints the version. |

### 4.2 Configuration

Precedence: command-line flag, then environment variable, then `config.json` in the data folder, then the default. The Release thread's systemd unit sets them; hosts never touch them.

| Key | Flag / env | Default | Notes |
|---|---|---|---|
| `dataDir` | `--data` / `LOCKIN_DATA` | `./lockin-data` | systemd sets `/var/lib/lockin` |
| `port` | `--port` / `LOCKIN_PORT` | 8080 | |
| `bind` | `--bind` / `LOCKIN_BIND` | `127.0.0.1` | Only the Cloudflare tunnel on the same machine connects |
| `publicUrl` | `--public-url` / `LOCKIN_PUBLIC_URL` | required | For example `https://quiz.example.com`. Used for QR codes, join links and the display address. The server refuses to start without it. |

`config.json` holds only these keys. It never holds secrets. (A `mode` key is reserved for local mode, 4.8.)

AI help (12.7) reads two more settings from the environment only, never from a flag or `config.json`: `ANTHROPIC_API_KEY` (the venue's key; without it AI help can't run) and, optionally, `LOCKIN_AI_MODEL_<FEATURE>` (`BREWMASTER`, `BOUNCER`, `REF`, `REGULAR`, `TEST`) to replace a feature's model, for when a model is retired. On a server they live in `/etc/lockin/ai.env`, root only, which `setup.sh` never writes (RELEASE.md, "AI help").

### 4.3 Data folder

- Set by `--data`, normally `/var/lib/lockin/` on the VPS.
- The host console's settings page shows the data folder's path. Moving Lock-In to another server is: install the binary, copy this folder, point the Cloudflare tunnel at the new server (RELEASE.md).

### 4.4 Start-up sequence

1. Read config, create the data folder and its subfolders if missing, open `lockin.db`, run migrations.
2. Load the theme, venue settings and the quiz list. A file that fails validation is reported in the log and on the console (quiz marked "not ready"); it never stops the server.
3. Reload an open night if there is one (7.6).
4. Start listening.
5. Log the public URL and, if no host password is set, the setup code.

### 4.5 Behind Cloudflare

- `cloudflared` on the same VPS forwards the public hostname to `127.0.0.1:<port>`. Cloudflare provides HTTPS and WSS.
- The client's IP for rate limits comes from `CF-Connecting-IP`.
- Cloudflare closes idle WebSockets after 100 s, so clients ping every 25 s (10.6).
- Static files get `Cache-Control: no-cache` with ETags, so Cloudflare and browsers never serve a stale app after an update.

### 4.6 Packaging

- `bun run build` (B8) runs `bun build --compile --target=bun-linux-x64`, producing `dist/lockin-linux-x64`.
- Everything in `public/` (including the vendored Arrow in `public/vendor/`; `.mjs` files are served as `text/javascript`, which module scripts require), `assets/copy.en.json`, `assets/tokens.css`, bundled fonts and the default theme assets are **embedded in the binary** through a generated `src/server/embedded.ts` (a map from URL path to a file imported `with { type: "file" }`). In development (`bun run dev`) the same paths are served from disk.

- Runtime files that are not page code live in `assets/` (copy pools, default tokens, bundled fonts with their OFL licences, the Lock-In logo, the demo quizzes in `assets/demos/` with their pictures and clips, made by `tools/demo-media/make.py`, the sample themes in `assets/sample-themes/` with their logos and TV pictures, made by `tools/sample-themes/make.py`); the binary embeds exactly `public/` and `assets/`, so editing design notes or wireframes in `docs/` never changes what ships (code review LI-021). Their public URLs (`/static/shared/tokens.css`, `/static/fonts/…`, `/static/logo/…`) are unchanged. The two copies of the venue-token code (`src/server/branding/derive.ts`, `public/host/brand/derive.js`) stay hand-kept and are held equal by `tests/branding/derive.test.ts`; the service worker's shell list is checked against the files and the current Arrow chunk by `tests/phone/routes.test.ts`.

### 4.7 Development

`bun run dev` starts the server from source with `--public-url http://localhost:8080` and `--bind 127.0.0.1`, serving `public/` from disk. To try phones on a laptop's Wi-Fi during development, run it with `--bind 0.0.0.0 --public-url http://<laptop address>:8080`.

### 4.8 Local mode (Later, S-02)

Not built until it is ranked again. Kept here so the work is known when it is:

- `--mode local`: bind `0.0.0.0`; `publicUrl` from the laptop's LAN address (private IPv4 on a physical interface, skipping loopback, link-local and virtual adapters; the host picks if there are several; a plain-English problem if there is none); open the browser at `/host`; a second launch opens the running one; data folder in the OS app-data folder.
- Builds for Windows x64 and macOS arm64, a macOS `.app` wrapper, a titled Windows console window.
- Setup from the laptop itself (loopback) may skip the setup code.
- Known costs: unsigned apps warn on first open (macOS Gatekeeper, Windows SmartScreen) unless signed, which costs money every year; the first run asks for firewall permission; guest Wi-Fi isolation and phones on mobile data cannot reach a laptop; phones get only a home-screen shortcut over plain HTTP.

---

## 5. Data folder and file formats

### 5.1 Layout

```
<dataDir>/
  config.json                  runtime config (4.2)
  auth.json                    host password hash (12.1); never in the repo
  displays.json                paired display token hashes (12.6); never in the repo
  lockin.db                    SQLite: nights, teams, answers, history, sessions
  venue.json                   venue settings (5.4)
  theme/
    theme.json                 venue theme in use (5.3)
    saved/<slug>.json          saved themes for the switcher (5.3a, H-22)
    assets/                    logo, display background, uploaded fonts
  quizzes/
    <quizId>/
      quiz.json                the quiz (5.2)
      media/                   question images
  backups/                     written by the Release thread's backup script
```

All JSON files are written **atomically** (write to `<name>.tmp`, then rename) with two-space indentation and keys in a fixed order, so they diff cleanly in git. Copying a quiz folder into another Lock-In's `quizzes/` folder makes it appear in that library (S-09); the library rescans the folder each time it is listed.

### 5.2 Quiz file: `quizzes/<quizId>/quiz.json`

`quizId` is the folder name: lower-case letters, digits and hyphens, 1 to 60 characters, made from the title when the quiz is created (`friday-classics`, then `friday-classics-2` if taken). Renaming a quiz changes its title, not its folder.

```ts
// src/shared/formats.ts (contract)
export interface QuizFile {
  format: "lockin.quiz/1";
  id: string;                      // equals the folder name
  title: string;                   // 1..80 chars
  date?: string;                   // optional planned night, a local calendar date "YYYY-MM-DD"
  updatedAt: string;               // ISO 8601, set by the server on every save
  settings: QuizSettings;
  rounds: Round[];                 // 1..20
  suddenDeath: Question[];         // 0..20; answer types "text", "choice" or "closest" only (H-14); media allowed
}

export interface QuizSettings {
  lockMode: "question" | "round";              // default "question"
  timerSeconds: number;                        // 10..300, default 60
  noTimer: boolean;                            // default false. No timer (Cas, 2026-12-02): no countdown at all; answers stay open until the host locks (or lockWhenAllAnswered); question timers, autoStartTimer and suddenDeathAutoTimer are unused (7.3a)
  halftimeAfterRound: "auto" | "none" | number; // default "auto" = after round ceil(rounds/2); number is 1-based
  joker: boolean;                              // default false
  maxTeams: number;                            // 2..30, default 30
  suddenDeathScope: "first" | "all";           // default "first"
  suddenDeathMax: number;                      // 1..10, default 3
  closestScoring: "closest" | "range";         // default "closest"
  autoStartTimer: boolean;                     // default false. Auto-run (2026-12-01): the timer starts when a question shows; per-round mode: when the last question shows; never for a question with a sound or video clip
  autoNextSeconds: number;                     // 0 = off (default), 3..60. Auto-run: the next question shows this long after a lock; per-question mode only; never past the round's last question
  suddenDeathAutoTimer: boolean;               // default false. Auto-run: a sudden-death question's timer starts when it is asked; never for a clip
  lockWhenAllAnswered: boolean;                // default false. Auto-run: lock as soon as every phone team has answered (per-round: all questions, once the last is shown); never while a paper team plays
  autoStartAtPlanned: boolean;                 // default false. Auto-run: Quiz Start happens by itself at the night's planned start (7.5a)
}

export interface Round {
  id: string;                      // "r-" + 8 chars [a-z0-9], stable for the quiz's life
  title: string;                   // 0..60 chars
  questions: Question[];           // 1..30
}

export interface Question {
  id: string;                      // "q-" + 8 chars [a-z0-9], stable across reordering
  text: string;                    // 1..300 chars
  note?: string;                   // host-only, 0..300 chars
  timerSeconds?: number;           // 10..300, overrides settings.timerSeconds (unused with settings.noTimer)
  points?: number;                 // H-28 bonus points: 1..10 for a right answer, default 1; ignored on sudden-death questions (they are not scored)
  media?: Media;
  source?: QuestionSource;         // H-30: where an imported question came from; kept when the QM edits it
  answer: AnswerSpec;
}

/** H-30 (Cas, 2026-11-30): an imported question's source and licence. Open Trivia DB questions get
 *  { name: "Open Trivia DB", licence: "CC BY-SA 4.0", url: "https://opentdb.com" }. */
export interface QuestionSource {
  name: string;                    // 1..60 chars, no control characters
  licence?: string;                // 1..40 chars
  url?: string;                    // https only, at most 200 chars
}

export type Media =
  | { kind: "image"; file: string; alt?: string }    // file is relative to media/, e.g. "q-ab12cd34-<hash>.jpg"
  | { kind: "audio" | "video"; file: string; alt?: string };   // a clip (H-24, H-25): plays on the display only

export type AnswerSpec =
  | { type: "text"; accepted: string[] }             // 1..50; accepted[0] is the answer shown at reveal
  | { type: "choice"; options: string[]; correct: number }   // 2..6 options; correct is a 0-based index
  | { type: "number"; value: number }
  | { type: "closest"; value: number; range?: number }      // range used when closestScoring = "range"
  | { type: "datetime"; precision: "year" | "date" | "time";
      value: string;                                 // "1969" | "1969-07-20" | "20:17"
      scoring: "exact" | "closest"; range?: number }; // range in years, days or minutes by precision
```

Rules:

- **Readiness (H-01).** A quiz is ready when it validates, has at least one round, every round has at least one question, every question has text and a complete answer, and every media file exists. `validateQuiz(json)` returns `{ ok: true, quiz } | { ok: false, problems: { path: string; message: string }[] }`; messages are plain English ("Round 2, question 4 has no answer").
- **Forward compatibility.** An unknown `media.kind` or `answer.type` makes the quiz "not ready" with a message naming it; it never crashes the server. A breaking change bumps `format` to `lockin.quiz/2` and the server reads both.
- **Images (H-03).** The builder resizes images **in the browser** (canvas) to at most 1920×1080 and re-encodes them as JPEG (quality 0.85) or keeps PNG when the image has transparency, so the server needs no image library. The server checks the file's first bytes (JPEG, PNG or WebP), caps uploads at 5 MB, and names the file after the question id plus 16 hex characters of the content's SHA-256 (`q-ab12cd34-9f3a07c2d1e4b5a6.jpg`). An existing file at that name is reused only when its bytes are identical; otherwise a numbered name (`…-2.jpg`) is used. Older 4-character names stay valid. Each draft save removes builder-made pictures (`q-…-<hex>.<ext>`) that no question refers to and that are over an hour old, so an upload whose save is still on its way is kept; a quiz in use by a night cannot be saved, so a running night never loses a picture (code review LI-004, audit SA-20).
- **Sound and video clips (H-24, H-25; Cas, 2026-11-29).** A question has at most one media item: a picture or a clip. `MEDIA_RULES` in `formats.ts` is the one list of what each kind may be: sound is MP3, M4A (AAC), OGG or WAV up to 10 MB; video is MP4 (H.264/AAC is the safe choice for TV browsers) or WebM up to 50 MB (sizes chosen by Cas). The upload sends `kind`; the server checks the container from the file's first bytes (ID3 or an MPEG frame, `ftyp`, `OggS`, RIFF `WAVE`, EBML) and names the file like a picture, with the extension for its kind (an `ftyp` file is `.m4a` as sound, `.mp4` as video). Readiness also checks that a clip's file name has an extension of its kind. Clips are not transcoded or trimmed: the builder says which formats work. A clip plays **on the display only**, through the pub's speakers, when the host presses Play (section 7.2 `clip.*`); phones show a line from copy pools `clip_video` / `clip_audio` instead and never get the clip's address. Pictures still show on phones.
- **Accepted answers added while marking (H-10)** are appended to `accepted` in the quiz file and in the running night's snapshot. The file stops growing at 50 (the snapshot keeps any further ones for that night's marking).
- **One set of limits (code review LI-009).** `QUIZ_LIMITS`, the id patterns and `validateSettings` in `formats.ts` are used by both readiness and the builder's draft check (`src/server/quizzes/draft.ts`), so a ready quiz always opens and saves in the builder. A draft may be incomplete (empty text, no correct option, unknown kinds), but never beyond a limit. A hand-made file with more than 50 accepted answers is not ready, with a message saying so (before, it played but the builder refused it). The builder's side has its own type, `QuizDraft` (with `DraftQuestion`, `DraftAnswer` and `FutureAnswer` for an answer type from a newer version): numbers may be `null`, text `""`, `correct` `-1`. The quiz store reads and writes `QuizDraft`; only `validateQuiz` produces a `QuizFile`, which is what the engine takes.

### 5.3 Theme file: `theme/theme.json`

The theme file stores the venue's **branding inputs**, not raw CSS. Design defines the inputs and how they expand into CSS custom properties (`docs/DESIGN-SYSTEM.md` section 2.2, `assets/tokens.css`). Every field is optional; `null` or a missing field means "use the default theme".

```ts
// src/shared/formats.ts (contract)
export interface ThemeFile {
  format: "lockin.theme/1";
  label: string | null;                        // the theme's own name in the switcher (H-22), e.g. "Christmas"; 1..40 chars; null = not saved as a theme yet
  name: string | null;                         // venue name, fills {pub}; 1..60 chars
  logo: string | null;                         // "assets/<file>", PNG, SVG or JPEG, <= 2 MB
  colours: { accent: Hex | null };             // Branding "Main colour" (--venue); default Mint #7df0c3
  countdown: CountdownStyle | null;            // countdown style on all three screens; default "ring"
  displayBackground: { image: string } | null; // TV picture under a 78% Ink scrim: "assets/<file>", JPEG/PNG/WebP <= 5 MB
  copy: Record<string, { mode: "replace" | "add"; lines: string[] }>;  // key = copy pool key
}
export type Hex = string;                      // "#rrggbb", sRGB
export type CountdownStyle = "number" | "ring" | "bar" | "dashed" | "flip";
```

A theme saved before Last Call still loads: its `background`, `text` and `accent2` colours, `fonts` and a `displayBackground.colour` are ignored (not errors).

- **`GET /theme.css`** is generated from the theme file: the venue tokens `--venue`, `--venue-tint`, `--on-venue`, `--display-bg-image` and `--display-scrim` (computed on the server as sRGB mixes, because old TV engines have no `color-mix()`), and the roles that point at them. Pages load `/static/shared/tokens.css` (the default theme) and then `/theme.css` on top. Fonts are fixed (Funnel Display and Funnel Sans), so there is no font upload.
- Theme asset files are served from `/theme/assets/<file>`. The fonts are the WOFF2 files in `assets/fonts/` (OFL licensed, licences shipped alongside), embedded in the binary and served from `/static/fonts/<file>`.
- Every view carries `venue.themeVersion` (a hash of `theme.json`); when it changes, pages reload `/theme.css?v=<version>` (H-16 "from the next screen they show").
- Readability warnings (H-16) are computed on the branding screen with the contrast rules in `docs/DESIGN-SYSTEM.md` section 2.2.
- `label` was added with the theme switcher (H-22, 2026-11-29). A theme file without it still loads (as `null`); the next save writes `"label": null` after `format`.

### 5.3a Saved themes, switcher, export and import (H-22)

- **Saved themes** are more theme files in `theme/saved/<slug>.json`, one per theme. The slug is made from the label (`themeSlug` in `formats.ts`: lower case, letters and digits joined by hyphens, at most 40 characters; "Christmas 2026!" is `christmas-2026`), so two labels that make the same slug are the same name. At most 50 saved themes.
- **`theme/theme.json` stays the theme in use** and is still the only file the screens read. Using a saved theme copies it over `theme.json` through the same save as Branding (asset check, `themeVersion` change, views re-sent). While the theme in use has a label, `saved/<slug(label)>.json` is kept equal to `theme.json`: after every save, and before every switch (so a hand-edited `theme.json` is kept too).
- A theme in use with no label and not Lock-In's own look (an install from before themes) cannot be switched away from until it is named. Naming it writes its saved copy. The theme in use cannot be deleted. Deleting a theme leaves its pictures (uploads are never deleted).
- **Export file** (`ThemeExportFile`, `lockin.theme-export/1`): `{ format, exportedBy: "Lock-In <version>", theme: ThemeFile, assets: { "<file>": "<base64>" } }`, with only the pictures the theme names (logo, display background). Nothing else from the data folder is in it. Downloaded as `<slug>.lockin-theme.json`.
- **Import** reads at most 12 MB (counted while read). It takes an export file, or a plain `lockin.theme/1` file whose pictures are already on this server. The theme goes through `validateTheme`; each picture it names must be in the file (or already here) and is checked like an upload (`checkAsset`: first bytes, allowed type for logo or display background, size), then stored under its generated content name, and the theme's references are rewritten. Other files in `assets` are ignored. The theme is added as a saved theme (label from the file, else the file name, else "Imported theme"; a taken name gets " (2)", " (3)"), and is not used until the host picks it.
- **Lock-In default** (Cas, 2026-11-29) is a built-in theme, always listed first in the Themes tab and never stored in `saved/`: it cannot be renamed, exported or deleted. Using it writes the default theme (no label, name, logo or colour) to `theme.json`, after the usual check that the theme in use has a name. While it is unchanged, switching away needs no name; once Branding changes it, the result has to be named first like any unnamed theme.
- Anyone signed in to the console can do all of this (Cas, 2026-11-29): one server is one venue.

### 5.4 Venue settings: `venue.json`

```ts
// src/shared/formats.ts (contract)
export interface VenueFile {
  format: "lockin.venue/1";
  prizes: Prize[];                             // default prizes for new nights; default []
  holding: {
    minutesBefore: number;                     // 0..120, default 30
    panels: HoldingPanel[];                    // shown in this order; default all seven
    panelSeconds: number;                      // 5..60, default 12: each panel's time on screen (UI-23)
    posters: string[];                         // up to MAX_POSTERS (3) "assets/<file>", JPEG/PNG/WebP <= 5 MB each, each its own turn of the poster panel, in this order; [] = the Lock-In mark (UI-22; list since 2026-12-01)
    atHalftime: boolean;                       // H-17 halftime (Cas 2026-12-01): the panels also take turns with the standings at halftime; default false
  };
  afterWinner: {                               // Quiz End: winner screen, then final standings (T-12; added by B6, Cas 2026-11-24)
    mode: "timer" | "host";                    // timer: standings after `seconds`; host: on the host's Next (final.show). Default "timer"
    seconds: number;                           // 5..120, default 15; used in timer mode
  };
  quizDefaults: QuizDefaults;                  // what a new quiz starts with (UI-33, Cas 2026-11-27)
  joinApproval: boolean;                       // H-37 (Cas 2026-11-29): a team joining by phone waits until the host lets it in (11.2b); default false
  regularsStraightIn: boolean;                 // H-37: with joinApproval on, a phone joining with its team key (S-23) skips the wait; default true
  checkAutoMarked: boolean;                    // UI-71 (Cas 2026-12-02): marking shows Accept and Reject on groups already marked right; false = a "Right" badge and a Change link; default true
  ai: AiSettings;                              // AI help (12.7, Cas 2026-11-30); missing = everything off
}
export type AiFeature = "brewmaster" | "bouncer" | "ref" | "regular";   // H-32, H-33, H-38, T-24
export interface AiSettings {
  enabled: boolean;                            // the main "AI help" switch; default false
  features: Record<AiFeature, boolean>;        // one switch per feature; default all false; unknown names ignored
  monthlyCapUsd: number;                       // whole US dollars, 1..500, default 5 (Lock-In's own estimate, per UTC calendar month)
}
export interface QuizDefaults {
  rounds: number;                              // 1..20, default 6 empty rounds
  questionsPerRound: number;                   // 1..30, default 5 empty questions in each
  settings: QuizSettings;                      // default as 5.2; checked like a quiz's settings
}
export interface Prize { place: number; text: string; image?: string }   // place 1.., text 1..80 chars; image "assets/prize-<hash>.<jpg|png|webp>", <= 5 MB (UI-47)
export type HoldingPanel = "countdown" | "teams" | "join" | "install" | "poster" | "prizes" | "fame";   // fame: hall of fame (H-21)
```

A venue file saved before the hall of fame panel existed keeps its own panel list, so the panel is off there until the host ticks it on the Holding page tab.

`holding.atHalftime` is set on the Holding page tab ("Also show the panels at halftime"). A venue file without it is off, so halftime looks as it always did. With it on, the halftime screen takes turns: the standings (title, line, "Playing for" and the leaderboard, as before), then one panel, then the standings again, then the next panel, each for `panelSeconds`, so the standings are on screen half the time. Only the panels that make sense once the quiz has started take part: install, poster, prizes and hall of fame, in the venue's order and only when ticked (countdown, teams and join are left out, since joining is closed by halftime). With none of those to show, halftime stays the plain standings. The engine reads the setting at each view, so a change shows at the next halftime (or at once, if it is halftime now).

`joinApproval` is set on the Teams tab ("Ask me before a new team joins"). The engine reads it at each join, so a change applies to the next team that joins, not only to new nights; a venue file without it is off.

`ai` is set on the AI help tab. A venue file without it (every file from before 0.4.0) reads as all off; setting an API key on the server turns nothing on. The AI service reads it at every call, so a change applies to the next call.

Unknown panel names are ignored, so more panels can be added later (H-17). A venue file without `quizDefaults` (or with only some of it) takes the built-in defaults for what is missing; existing quizzes never change when the defaults do. A halftime round number must be lower than the default number of rounds. "animation", the poster panel's old name, is read as "poster". Posters (Cas, 2026-12-01): a venue has up to `MAX_POSTERS` (3, in `src/shared/formats.ts`; Venue settings keeps a copy, checked by a test). A venue file from before the list has a single `poster` (string or null): it is read as `posters: [poster]` (or `[]`), and the next save writes `posters` only, so nothing needs migrating by hand. When both are present, `posters` wins. More than three, or a path that is not a JPEG, PNG or WebP in `assets/`, is refused; a repeat is dropped. On the display, the one "poster" panel becomes one turn per poster ("poster:0", "poster:1", ...) in the list's order, with a dot each, on the holding page and at halftime (with `atHalftime`); with one poster or none it stays a single turn. A full media library is after 1.0. Each poster file lives in `theme/assets/` with the other uploads; saving a venue file that names a missing poster is refused. A prize picture (UI-47) is uploaded the same way (`kind: "prize"`) and is refused when it is missing or is not a prize upload. The night's prizes (`night.open`, `night.update`, the `nights.prizes` column) are the same `Prize` JSON, so a picture travels with them and history keeps it; uploads are never deleted, so a past night's picture stays. The column did not change shape (it is JSON), so no migration.

### 5.5 Copy pools

- The default pools are `assets/copy.en.json` (embedded in the binary). The theme's `copy` replaces or adds to any pool by key.
- The engine asks for lines by **pool key**. Keys used by the engine (Design's copy review, `docs/COPY.md`): `lobby`, `team_joined`, `round_start`, `last_seconds`, `locked`, `all_locked`, `no_answer`, `joker_played`, `reveal`, `lead_change`, `lead_change_shared` (joint new leaders, `{team}` names them all), `big_climb`, `close_race`, `three_way`, `runaway_leader`, `final_round`, `round_best`, `big_drop`, `wooden_spoon` (the T-23 leaderboard moments), `halftime`, `tie_breaker`, `sudden_death`, `sudden_death_again` (everyone right or everyone wrong, next question follows), `sudden_death_won` (`{team}` took the place), `sudden_death_shared` (still tied after the maximum), `winner`, `winner_shared` (`{team}` is the names joined as "A, B and C"), `last_place`, `goodbye`. The old `tiebreak` pool is gone. A missing pool gives no line (the screen shows without one).
- **Selection rules:** a line containing `{n}` is skipped when `n < 2`. A leaderboard shows at most one line (T-23), from the first moment that has a line, in this order: `tie_breaker`, `lead_change` (or `lead_change_shared`), `final_round`, `three_way`, `close_race`, `runaway_leader`, `big_climb`, `round_best`, `big_drop`, `wooden_spoon`. The kind shown on the previous leaderboard goes last unless it is news (`tie_breaker`, a lead change, `final_round`). The rules live in `src/server/night/commentary.ts`; thresholds are in `docs/COPY.md`. With no moment the leaderboard has no line. **The Regular (T-24, AI):** when the reveal starts and the Regular may run (`ai.canUse("regular")` and not switched off tonight), the engine draws at random (`REGULAR_SHARE`, half the time) whether to ask the AI for a line about the first moment the coming leaderboard has (team names and scores, never answers; `src/server/night/regular.ts`). The line is used only if it is back before the leaderboard shows, the moment is still the same (key, teams, number), and it passes moderation: the model's own `suitable` flag, 8 to 120 characters, no link, handle, hashtag or emoji, no word from the block list, and it names a team in the moment. Otherwise the pool line above is used. The prepared line is kept in memory only. The leaderboard line is for the display only: team views always carry `lines.leaderboard: null` (Cas, 2026-11-29). `rules.leaderboardLine` (section 8) stays in the contract but the engine no longer uses it.
- Lines are picked on the server (B4's `CopyPicker`, section 8.6), so the display and phones agree and "never the same line twice in a row" holds per pool for the whole night.

---

## 6. Data model (SQLite)

### 6.1 Principles

- Quizzes, the theme and venue settings live in files (section 5). The database holds what happens on nights, plus host sessions.
- **History from night one (S-08):** nothing about a night is deleted. A night keeps a full **snapshot of the quiz** as it was used (including accepted answers added while marking), so history stays readable even if the quiz file is later edited or deleted.
- No personal data: a team is a name, a colour and a device token (S-08).
- Times are integers, milliseconds since the Unix epoch, from the server's clock.

### 6.2 Schema (migration `001_init.sql`, contract)

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);       -- schema_version

CREATE TABLE nights (
  id            TEXT PRIMARY KEY,          -- "n-" + YYYYMMDD-HHMM + "-" + 4 chars
  quiz_id       TEXT NOT NULL,
  quiz_title    TEXT NOT NULL,
  quiz_snapshot TEXT NOT NULL,             -- QuizFile JSON as used, updated when answers are accepted
  room_code     TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('open','ended')),
  opened_at     INTEGER NOT NULL,
  planned_start INTEGER,                   -- nullable
  started_at    INTEGER,                   -- Quiz Start
  ended_at      INTEGER,                   -- Quiz End
  end_reason    TEXT CHECK (end_reason IN ('finished','early')),
  prizes        TEXT NOT NULL DEFAULT '[]',-- Prize[] JSON for this night
  state         TEXT NOT NULL              -- EngineState JSON (7.5), rewritten on every change
);
CREATE UNIQUE INDEX one_open_night ON nights(status) WHERE status = 'open';

CREATE TABLE teams (
  id           TEXT PRIMARY KEY,           -- "t-" + 8 chars
  night_id     TEXT NOT NULL REFERENCES nights(id),
  name         TEXT NOT NULL,
  name_key     TEXT NOT NULL,              -- the cleaned name case-folded (SA-15, 11.1), for uniqueness
  colour       INTEGER NOT NULL,           -- index into the theme's team colours (1-based)
  token_hash   TEXT,                       -- SHA-256 of the current device token; NULL while being moved
  rejoin_code  TEXT NOT NULL,
  joker_round  INTEGER,                    -- 0-based round index, NULL if not played
  joined_at    INTEGER NOT NULL,
  removed_at   INTEGER,                    -- removed before Quiz Start (H-06)
  UNIQUE (night_id, name_key),
  UNIQUE (night_id, rejoin_code)
);

CREATE TABLE answers (                     -- one row per team per question that has an answer or a mark
  night_id     TEXT NOT NULL REFERENCES nights(id),
  team_id      TEXT NOT NULL REFERENCES teams(id),
  question_id  TEXT NOT NULL,              -- a round question or a sudden-death question
  value        TEXT,                       -- AnswerValue JSON; NULL if the host marked a team that sent nothing
  received_at  INTEGER,                    -- server time of the last accepted submission
  changes      INTEGER NOT NULL DEFAULT 0, -- how many times the team changed it
  mark         TEXT NOT NULL DEFAULT 'pending' CHECK (mark IN ('pending','correct','wrong')),
  marked_by    TEXT CHECK (marked_by IN ('auto','host')),
  marked_at    INTEGER,
  PRIMARY KEY (night_id, team_id, question_id)
);

CREATE TABLE mark_changes (                -- every host change after the first mark (H-13)
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  night_id     TEXT NOT NULL, team_id TEXT NOT NULL, question_id TEXT NOT NULL,
  from_mark    TEXT NOT NULL, to_mark TEXT NOT NULL, at INTEGER NOT NULL
);

CREATE TABLE sudden_deaths (               -- one row per sudden-death question asked
  night_id     TEXT NOT NULL REFERENCES nights(id),
  seq          INTEGER NOT NULL,           -- 1.. across the night
  position     INTEGER NOT NULL,           -- the position being decided
  team_ids     TEXT NOT NULL,              -- JSON array of teams in it for this question
  question_id  TEXT NOT NULL,
  right_ids    TEXT,                       -- JSON array, set at reveal
  PRIMARY KEY (night_id, seq)
);

CREATE TABLE results (                     -- written at Quiz End (S-08)
  night_id     TEXT NOT NULL REFERENCES nights(id),
  team_id      TEXT NOT NULL REFERENCES teams(id),
  position     INTEGER NOT NULL,
  shared       INTEGER NOT NULL,           -- 1 if the position is shared
  total        INTEGER NOT NULL,
  round_scores TEXT NOT NULL,              -- JSON number[] per round, joker applied
  round_wins   INTEGER NOT NULL,
  decided_by   TEXT NOT NULL CHECK (decided_by IN ('points','tie_breaker','sudden_death','shared')),
  PRIMARY KEY (night_id, team_id)
);

CREATE TABLE host_sessions (
  token_hash   TEXT PRIMARY KEY,           -- SHA-256 of the cookie value
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
```

### 6.2a Venue teams (migration `002_venue_teams.sql`, S-23 and H-21; Cas agreed the new table 2026-11-29)

```sql
CREATE TABLE venue_teams (                 -- one team across nights
  id           TEXT PRIMARY KEY,           -- "v-" + 10 chars
  name         TEXT NOT NULL,              -- the name it last played under, or the host's rename (Teams tab)
  name_key     TEXT NOT NULL,              -- as teams.name_key; not unique
  key_hash     TEXT,                       -- SHA-256 of the team key the phone keeps; NULL for teams from before keys
  created_at   INTEGER NOT NULL,
  retired_at   INTEGER,                    -- not offered to phones, not matched in the lobby; record kept
  merged_into  TEXT REFERENCES venue_teams(id) DEFERRABLE INITIALLY DEFERRED   -- an alias kept so its phone key still finds the team
);
ALTER TABLE teams ADD COLUMN venue_team_id TEXT REFERENCES venue_teams(id) DEFERRABLE INITIALLY DEFERRED;
```

- `team.join` with a new name makes a venue team in the same transaction and returns its **team key** (32 random bytes, base64url) once; the phone keeps it in `localStorage` under `lockin.regular` as `{ key, name, teamId }`. `team.join { teamKey }` joins as that venue team, under its current name (11.1).
- A merge points every `teams` row of the merged team at the kept one and sets `merged_into`; aliases of the merged team move too, so `merged_into` is one step deep. A merge is refused for two teams with a night in common, and for a team in the open night (the lobby's `team.link` covers tonight).
- A team removed in the lobby, and the teams of a night closed before Quiz Start, lose their venue team if it has no other night. Quiz End gives a venue team (no key) to any team without one.
- The migration links nights saved before it by `name_key`: one venue team per name that reached Quiz End, named with its latest spelling.
- Nights and wins count nights with `results` (reached Quiz End); a shared first place is a win for each team. The hall of fame (9.2 `GET /api/hall-of-fame`) ranks most wins, then fewer nights, then the latest win (Cas, 2026-11-29).

### 6.2b Paper teams (migration `003_paper_teams.sql`, H-29, 2026-11-29)

```sql
ALTER TABLE teams ADD COLUMN paper INTEGER NOT NULL DEFAULT 0;   -- 1: answers on paper, marked by the host
```

- A paper team is a `teams` row with `paper = 1` and `token_hash` NULL. It has a rejoin code (the column is NOT NULL and unique), but the code is never shown and `team.rejoin` never accepts it, and `team.moveCode` refuses it.
- Its answers are ordinary `answers` rows: `value` NULL with a host mark (✓ / ✕), or the value the host typed in (`answer.paper`), marked like a phone's. At the lock a paper team with no value stays `pending`, not `wrong`.
- It has a venue team like any team (6.2a): `team.addPaper` makes one with no key, or uses the earlier venue team the host picked.

### 6.2c Teams waiting to be let in (migration `004_team_waiting.sql`, H-37, 2026-11-29)

```sql
ALTER TABLE teams ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0;   -- 1: joined, waiting for the host to let it in
```

- A waiting team is a `teams` row with `waiting = 1`: it has a name (held, so no other phone can take it), a token and a venue team like any phone team, but it is not one of tonight's teams. It is not on the display, not in `teamCount`, not in a round, and `quiz.start` needs at least one team that is in. Waiting teams do count toward `maxTeams`, so the host is never asked to let in more teams than fit.
- `team.accept` sets `waiting = 0`; `team.decline` removes it like `team.remove` (`removed_at`, venue team dropped if it has no other night). At Quiz Start every team still waiting is declined in the same transaction. A night saved before the migration reads 0 for every team.

Only the latest answer per team per question is kept (with a change count); the history needs "every answer and mark", not every keystroke. A rejected late answer is not stored.

### 6.2d AI usage (migration `005_ai_usage.sql`, AI help, Cas 2026-11-30)

```sql
CREATE TABLE ai_usage (
  month          TEXT NOT NULL,              -- "2026-11" (UTC)
  feature        TEXT NOT NULL,              -- "brewmaster" | "bouncer" | "ref" | "regular" | "test" (the key test)
  calls          INTEGER NOT NULL DEFAULT 0, -- replies received (failed calls that were not billed are not counted)
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0, -- includes the model's thinking, which is billed as output
  web_searches   INTEGER NOT NULL DEFAULT 0,
  cost_micros    INTEGER NOT NULL DEFAULT 0, -- estimated cost in millionths of a US dollar
  PRIMARY KEY (month, feature)
);
```

- Every reply from the AI provider adds its token counts and its estimated cost (list prices in `src/server/ai/models.ts`; cache reads counted at the full input price; a model with no known price at $10/$50 per million, so the cap errs early) to the row for this month and feature. A failed call that was still billed (an answer cut short, a refusal) is counted; one that was not (no connection, 5xx) is not.
- The monthly cap compares the month's total with `venue.ai.monthlyCapUsd`. It is checked before each call, so one call can take the total a little over. A table rather than a file because nights write it while they run.

### 6.3 Write-through

Every command that changes a night runs as one SQLite transaction (state row plus any team, answer or mark rows) **before** the acknowledgement and the new views go out. If the write fails, the command fails and memory is rolled back to the last written state. The database runs with `journal_mode=WAL` and `synchronous=NORMAL`.

---

## 7. The night: state machine

### 7.1 Phases

```ts
// src/shared/protocol.ts (contract)
export type Phase =
  | "idle"          // no night open (the display shows the venue's waiting screen)
  | "lobby"         // night open, before Quiz Start; holding page is a lobby sub-state (7.4)
  | "round_intro"   // round N is next; jokers can be played on it
  | "asking"        // round N's questions are being shown, answered and locked
  | "marking"       // round N is locked; host finishing marks
  | "reveal"        // round N's answers revealed one by one
  | "leaderboard"   // standings after round N
  | "halftime"      // break after the halftime round
  | "sudden_death"  // after the last round, deciding tied positions
  | "ended";        // Quiz End: winner, standings, goodbye
```

```
idle ─night.open─▶ lobby ─quiz.start─▶ round_intro ─round.start─▶ asking ─round.finish─▶ marking
                                            ▲                                   (all marked)│
                                            │                       reveal.start ◀──────────┤
                          round.next ───────┤                            │ reveal.next…     │ leaderboard.show
                                            │                            ▼                  ▼
                   halftime ◀─round.next── leaderboard ◀─────────────────┴──────────────────┘
                      └──round.next──▶ round_intro
leaderboard (last round) ─sd.start─▶ sudden_death ─quiz.end─▶ ended ─night.close─▶ idle
leaderboard (last round) ─quiz.end─▶ ended
any phase after lobby ─quiz.end {early:true}─▶ ended
```

### 7.2 Commands

All commands go over the WebSocket as `{ t: "cmd", id, name, args }` (section 10). The engine rejects a command that is not allowed in the current phase with `wrong_phase`. "Host" commands need a host connection. Who may send each command is in one registry, `COMMANDS` in `src/shared/protocol.ts`; `CommandArgs` and `CommandResults` there type every command's arguments and ack result, and `LockInClient.cmd` (`src/shared/client-api.ts`, the browser's `window.LockIn`) uses them, so page code that sends a wrong argument or reads a wrong result field fails `bun run typecheck` (code review LI-019). The server still parses every argument at run time.

In the engine (`src/server/night/`), `commands.ts` has one entry per engine command (its handler, an optional pre-check that changes nothing, and whether views may be coalesced) and `guards.ts` has one exhaustive switch saying where each command may run; both are keyed by every command name, so a new command that is left out fails typecheck. Handlers live by area (`flow.ts`, `teams.ts`, `timer.ts`, `answers.ts`, `marking.ts`, `sudden-death.ts`) and change the night only through a unit of work (`work.ts`) that the engine creates inside its single commit boundary; views read the night through the readonly `NightReader` selectors. `tests/night/command-matrix.test.ts` pins which commands are allowed at each step of a whole night in both lock modes (code review LI-016).

| Command | Args | Allowed in | Effect |
|---|---|---|---|
| **Host** | | | |
| `night.open` | `{ quizId, plannedStart?: number \| null, prizes?: Prize[] }` | idle | Snapshots a ready quiz, creates the night and a room code, goes to lobby. Prizes default to `venue.json`. |
| `night.update` | `{ plannedStart?: number \| null, prizes?: Prize[], aiLines?: boolean, autoRun?: boolean }` | lobby to ended | Changes the planned start or the night's prizes. `aiLines` (T-24): `false` switches the Regular's AI leaderboard lines off for tonight, `true` back on; the venue's switch is unchanged. `autoRun`: `false` switches auto-run off for tonight (and drops a pending next question), `true` back on; the quiz's settings are unchanged. |
| `quiz.start` | `{}` | lobby, needs at least 1 team | Closes joining for new teams, goes to round_intro for round 0. |
| `round.start` | `{}` | round_intro | Locks in jokers for this round, goes to asking with no question shown. |
| `question.next` | `{}` | asking | Shows the round's next question. Per-question mode: only when the previous question is locked. Per-round mode: earlier questions stay open. |
| `question.hold` | `{}` | asking, while a next question is pending (`nextAt`) | Auto-run: the pending next question does not show by itself; it waits for the host's `question.next`. Auto-next carries on after the next lock. |
| `timer.start` | `{}` | asking, sudden_death | Per-question: starts the current question's timer. Per-round: only after the last question is shown; starts the round timer (quiz `timerSeconds`). |
| `timer.pause` / `timer.resume` | `{}` | while a timer runs / is paused | H-08 |
| `timer.add` | `{ seconds: 15 }` | while a timer runs or is paused | Adds 15 s (the only value in `v1.0.0`). |
| `lock` | `{}` | asking, sudden_death | Locks now: the current question (per-question) or every open question (per-round, and only after the last is shown). Same as the timer running out. |
| `clip.play` | `{ questionId }` | asking or sudden_death, while that question is on the display, open, and has a clip; or reveal, for the question being revealed, if it has a clip (replay at reveal, Cas 2026-11-29) | Plays the clip on the display (H-24, H-25), from where it was paused, else from the start. At the reveal the display shows it beside the answer; it stops when the reveal moves on. |
| `clip.pause` | `{}` | while a clip plays | Holds the clip where it is. |
| `clip.restart` | `{ questionId }` | as `clip.play` | Plays the clip again from the start. |
| `round.finish` | `{}` | asking, every question shown and locked | Goes to marking. |
| `mark.group` | `{ questionId, key, mark: "correct" \| "wrong" }` | asking (locked questions), marking, and later until ended | Marks every team whose normalised answer is `key`. For "correct" on a text question, adds the group's display answer to the accepted answers (snapshot and quiz file). |
| `mark.team` | `{ questionId, teamId, mark: "correct" \| "wrong" }` | as above | Marks one team; after the first mark this is a dispute change and is logged (H-13). |
| `reveal.start` | `{}` | marking, nothing pending | Goes to reveal at question 0. |
| `reveal.next` | `{}` | reveal | Shows the next answer, or the leaderboard after the last. |
| `leaderboard.show` | `{}` | marking (nothing pending), reveal | Skips the rest of the reveal (H-11). |
| `round.next` | `{}` | leaderboard (not last round), halftime | To halftime if this was the halftime round and it has not been shown, else to round_intro of the next round. |
| `sd.start` | `{}` | leaderboard of the last round, when sudden death is needed | Goes to sudden_death for the highest tied position that needs it. |
| `sd.ask` | `{}` | sudden_death, between questions | Shows the next sudden-death question to the teams still in it. |
| `sd.reveal` | `{}` | sudden_death, question locked and marked | Shows who was right and applies 8.5. |
| `quiz.end` | `{ early?: boolean }` | leaderboard of last round, sudden_death between questions; any phase from round_intro on with `early: true` | Computes final results, writes `results`, status `ended`, goes to ended. |
| `final.show` | `{}` | ended, before the final standings show | The display moves from the winner to the final standings now (`final.standingsAt` = now). In timer mode it skips the rest of the wait. Added by B6 (Cas, 2026-11-24). |
| `night.close` | `{}` | ended; lobby (discards a night with no Quiz Start, after confirming on the console) | Goes to idle and hands the display back. A lobby night that is closed is kept with `end_reason = 'early'` and no results. |
| `team.rename` | `{ teamId, name }` | lobby to ended | H-06 |
| `team.remove` | `{ teamId }` | lobby | H-06 |
| `team.moveCode` | `{ teamId }` | lobby to ended | Returns `{ code, url }` for moving the team to a new phone (11.3). |
| `team.link` | `{ teamId, venueTeamId }` | any while a night is open | S-23, the lobby's "Same team": a team that joined under a new name is the earlier venue team (`HostTeam.likely`). Its new venue team is merged into it, and the earlier team takes tonight's name. Refused when that team is already playing tonight, or when this team has played before (merge in the Teams tab instead). |
| `team.addPaper` | `{ name?, venueTeamId? }` | lobby | H-29: adds a team that answers on paper (6.2b); returns `{ teamId }`. With `venueTeamId` it is that earlier team (S-23), under `name` or else that team's name; refused when that team is already playing tonight. Same name rules and team limit as `team.join`. |
| `team.accept` | `{ teamId }` | lobby | H-37: lets in a team that is waiting (11.2b). It gets a colour, the display says hello (`team_joined`), and its phone gets the lobby. `not_found` if it isn't waiting; `night_full` if the quiz is full. |
| `team.decline` | `{ teamId }` | lobby | H-37: turns a waiting team away. Removed like `team.remove`; its phone gets `bye { reason: "declined" }`. |
| `team.joker` | `{ teamId, round }` | lobby, round_intro, leaderboard, halftime | H-29: plays a paper team's joker, with the rules of `joker.play`. Refused for a phone team. |
| `answer.paper` | `{ questionId, teamId, value \| null }` | as `mark.team` | H-29: what a paper team wrote on a locked question. Marked as a phone's answer would be; a closest question is marked again for every team (host marks kept). `null` clears it back to pending. A ✓ / ✕ without a value is `mark.team`. |
| `night.newRoomCode` | `{}` | lobby to before ended | New room code and join key, teams kept; returns `{ roomCode }` (11.2a, D1). |
| **Team** | | | |
| `team.join` | `{ roomCode, name, joinKey? }` or `{ roomCode, teamKey, joinKey? }` | lobby | Creates the team; returns `{ teamId, token, nightId, team, teamKey? }` (11.1). `team` is the name it plays under; `teamKey` comes only for a new venue team (6.2a). With the venue's `joinApproval` on, a team joining by name gets `waiting: true` and waits for the host (11.2b). A `teamKey` that is unknown or retired answers `unknown_team`; one already playing tonight answers `team_has_phone`. Room code limits and the join key: 11.2a. |
| `team.rejoin` | `{ code }` | lobby to ended | A rejoin code or a move code; returns `{ teamId, token }` (11.2). |
| `joker.play` | `{ round }` | lobby (round 0), round_intro, leaderboard, halftime | Only on the upcoming round, once per night, when the quiz has the joker on (P-04). |
| `answer.submit` | `{ questionId, value: AnswerValue }` | asking, sudden_death | Accepted only if the question is open and server time is before `locksAt` (S-04). |

### 7.3 Timer and the strict lock (S-04)

- A timer is `{ state: "idle" | "running" | "paused" | "done", durationMs, locksAt, remainingMs }`. Running: `locksAt` is a server time. Paused: `remainingMs` holds what is left and `locksAt` is null.
- The engine schedules the lock for `locksAt` and also checks every `answer.submit` against it: **an answer is accepted only if `now() < locksAt`**, so an answer that arrives between `locksAt` and the scheduled lock firing is rejected with `too_late`. Nothing the client sends affects the check.
- A question with no timer started stays open until the host starts the timer or presses `lock`.
- The engine schedules a `last_seconds` line at `locksAt - 10 s`.
- The engine takes a `Clock` (`now()`) and a `Scheduler` (`at(time, fn)`, `cancel`) so tests run on fake time (13.1).

### 7.3a No timer (Cas, 2026-12-02)

Quiz setting `noTimer` (off by default) runs a quiz with no countdown at all, for quizmasters who read at their own pace and call time themselves. It is quiz-wide: it covers every round, every question (a question's own `timerSeconds` is ignored, and kept in the file for when the timer comes back on) and sudden death. A night snapshots it with its quiz, so changing it never affects a night that is open.

- The engine's timer stays `idle`; `timer.start`, `timer.pause`, `timer.resume` and `timer.add` are refused (`wrong_phase`), so HostView `can` reports them false. A question stays open until the host presses `lock` (per-round mode: Lock the round, once the last question is shown).
- Every view's `TimerView` has `state: "off"` and `durationMs: 0` (`locksAt` = when it locked, once locked). The display hides its countdown, the phones say "No timer. Answers lock when the quizmaster says so." in its place, and the console shows "No timer: the question stays open until you lock it." with Lock now and no timer buttons. `NightInfo.noTimer` tells clients before a question shows (the round intro says "each stays open until you lock it").
- Auto-run (7.5a): `autoStartTimer` and `suddenDeathAutoTimer` do nothing (HostView `auto.timer` and `auto.sdTimer` are false). `lockWhenAllAnswered` and `autoNextSeconds` work as before: a lock from the last phone answer or the host's Lock now schedules the next question.
- Clips, paper teams, marking and the strict lock are unchanged: the strict lock only ever applied to a running timer, and `lock` still refuses late answers.
- Builder Settings tab and Venue settings > Quiz defaults: "Timer per question: Count down / No timer", with the seconds beside Count down (one field, to keep Quiz Settings within UI-42's height). With No timer, the seconds, Start the timer, Sudden-death timer and each question's Timer field are hidden, and Lock early's off choice reads "When I lock".

### 7.4 Lobby and holding page

The lobby has a sub-state the clients work out from the view: `holdingFrom = plannedStart - venue.holding.minutesBefore` minutes. Before `holdingFrom` (or with no planned start) the display shows the plain lobby (T-02); from `holdingFrom` until Quiz Start it shows the holding page (T-12). The countdown uses the client's server-time offset (10.6). A night opened after `holdingFrom` goes straight to the holding page.

### 7.5 Engine state (persisted in `nights.state`)

```ts
// src/server/night/state.ts (owned by B1; shape below is binding for persistence)
interface EngineState {
  phase: Phase;
  round: number;                    // 0-based current or upcoming round
  shown: number;                    // questions shown in this round so far
  questions: Record<string, { status: "hidden" | "open" | "locked"; openedAt?: number; lockedAt?: number;
    clipLine?: string | null;        // a question with a clip: the phones' clip_video / clip_audio line, picked when it opens
    ref?: Record<string, string> }>; // H-38, the Ref: group key -> reason, for typed answers it rates likely right; present (maybe empty) once it has looked
  timer: TimerState;
  revealIndex: number;
  halftimeShown: boolean;
  sd: null | {
    position: number;               // position being decided
    teamIds: string[];              // still in it
    asked: number;                  // questions asked for this position
    nextQuestion: number;           // index into quiz.suddenDeath across the night
    current: null | { questionId: string; status: "open" | "locked" | "revealed" };
    decided: { position: number; teamIds: string[]; outcome: "won" | "shared" }[];
  };
  copyLast: Record<string, number>; // last line index per pool (no repeats)
  lines: Record<string, Line | null>; // current line per screen slot (10.4)
  flash: Flash | null;
  seq: number;                      // increases on every change
  // The clip on the display (H-24, H-25). Playing: at positionMs at server time `at`; paused: held at
  // positionMs. Dropped after every change once its question locks or leaves the display. Absent on older nights.
  clip?: { questionId: string; state: "playing" | "paused"; positionMs: number; at: number } | null;
  // T-23: the moment behind the current leaderboard line (5.5), kept so the next leaderboard can
  // avoid the same kind, and for T-24 AI lines. Absent on older nights and before the first leaderboard.
  leaderboardMoment?: { key: string; teamIds: string[]; n?: number } | null;
  // T-24: false when the host switched the Regular's AI lines off for tonight (night.update aiLines); absent = on.
  aiLines?: false;
  // Auto-run (quiz autoNextSeconds): server time the next question shows by itself after a lock; absent
  // or null when none is pending. Cleared by question.next, question.hold, a phase change or autoRun off.
  nextAt?: number | null;
  // Auto-run: false when the host switched it off for tonight (night.update autoRun); absent = as the quiz says.
  autoRun?: false;
  // Auto-run autoStartAtPlanned: the planned start Quiz Start happens at (lobby only); autoStartSkipped: it came with no team in.
  autoStartAt?: number | null;
  autoStartSkipped?: true;
}
```

### 7.5a Auto-run (Cas, 2026-12-01)

Five quiz settings, all off by default, take the host's routine clicks off a night. They live in the quiz (`settings.autoStartTimer`, `settings.autoNextSeconds`), so Venue settings > Quiz defaults sets them for new quizzes and each quiz's Settings tab changes its own; a night snapshots them with its quiz.

- **Start the timer when a question shows.** `question.next` starts the timer at once (as `timer.start`). Per-round mode: only when the round's last question shows (the round timer). A question with a sound or video clip never starts by itself: the host plays the clip, then presses Start timer.
- **Next question by itself.** Per-question mode only. After a question locks (timer or Lock now), `nextAt` = now + `autoNextSeconds`; at `nextAt` the engine runs `question.next` (a scheduled job, like the lock; it survives a restart). Never past the round's last question: Finish the round, marking, the reveal, the leaderboard and sudden death stay manual. The first question of each round is shown by the host.
- **Sudden-death timer** (`suddenDeathAutoTimer`). `sd.ask` starts the timer at once; not for a clip question.
- **Lock when everyone has answered** (`lockWhenAllAnswered`). After an `answer.submit`, if every team that may answer the open question has (per-round mode: every question of the round, once the last is shown; sudden death: the tied teams), the engine locks as the timer would (strict lock; auto-next follows). Never while a paper team is among them, as its answers are on a sheet. Locks on the last answer, with no grace period.
- **Start at the planned start** (`autoStartAtPlanned`). Opening the night, or setting a planned start, while that time is still to come arms `autoStartAt`; at that time the engine runs `quiz.start` (joining closes, as when the host presses Start; round 1 still waits for Start round). A planned start already past never starts the quiz at once. Edge cases: **no team in** at that time: it does not start (`autoStartSkipped`; a team joining later does not start it either, so late arrivals aren't shut out by the first team); the host starts by hand. **Teams waiting to be let in** (H-37): it holds, because Quiz Start would turn them away, and starts as soon as none waits (after the host's Let in or Turn away). **No display connected**: it starts anyway; Quiz Start only moves to the round intro, and a display that connects later shows the current screen. The host can start earlier by hand; "Auto-run tonight" off disarms it (back on re-arms it if the planned start is still to come); the armed start survives a restart.
- **The host steps in.** Pause, +15 s and Lock now work as before. `question.hold` cancels a pending next question; pressing Show question during the pause shows it at once. The night menu's "Auto-run tonight" (`night.update { autoRun }`) switches both off for the rest of the night. HostView `auto` (only when the quiz has auto-run) carries the settings, tonight's switch and `nextAt`. Paper teams are unaffected: their answers are typed in after the lock as before.

### 7.6 Restart recovery

On start, if a night has `status = 'open'`, the engine loads its `state`, teams and answers. If a timer was running and `locksAt` has passed, the question locks at once: answers stored before the crash count, nothing after `locksAt` was ever accepted. If it has not passed, the lock is rescheduled. Clients reconnect on their own (section 11) and get current views.

---

## 8. Marking, scoring and positions

These are **pure functions** in `src/server/rules/` (B2), with the signatures fixed in `src/shared/rules-api.ts` (B0). The engine (B1) calls them through that interface and its tests may pass fakes.

```ts
// src/shared/rules-api.ts (contract)
export type AnswerValue =
  | { type: "text"; text: string }          // 1..100 chars after trim
  | { type: "choice"; index: number }
  | { type: "number"; value: number }       // used by "number" and "closest"
  | { type: "datetime"; value: string };    // same shape as the spec's value

export type Mark = "pending" | "correct" | "wrong";

export interface Rules {
  normalise(text: string): string;
  similarity(a: string, b: string): number;                    // 0..1
  autoMark(spec: AnswerSpec, value: AnswerValue): Mark;        // all types except closest scoring
  markClosest(spec: AnswerSpec, values: Map<string, AnswerValue>,
              scoring: "closest" | "range"): Map<string, Mark>; // teamId -> mark
  groupText(spec: AnswerSpec & { type: "text" },
            answers: { teamId: string; text: string; mark: Mark }[]): AnswerGroup[];
  score(input: ScoreInput): ScoreResult;
  rank(score: ScoreResult, sd: SuddenDeathOutcome[]): StandingRow[];
  suddenDeathNeeded(rows: StandingRow[], scope: "first" | "all",
                    done: SuddenDeathOutcome[]): { position: number; teamIds: string[] } | null;
  resolveSuddenDeath(teamIds: string[], rightIds: string[]):
    { winner: string | null; remaining: string[] };
  leaderboardLine(before: StandingRow[] | null, after: StandingRow[]):
    "tie_breaker" | "lead_change" | "close_race" | "big_climb" | null;   // kept in the contract; the engine uses the T-23 moments in 5.5 instead
}

export interface AnswerGroup {
  key: string;                    // normalised text
  display: string;                // the first raw answer received in the group
  teamIds: string[];
  mark: Mark;                     // pending if the teams in it differ
  nearest: { accepted: string; similarity: number } | null;
}
export interface ScoreInput {
  rounds: { questionIds: string[] }[];
  teams: { id: string; jokerRound: number | null }[];
  correct: Set<string>;           // `${teamId}:${questionId}` marked correct
  points?: Map<string, number>;   // H-28: questionId -> points for a right answer; a question not in it scores 1
}
export interface ScoreResult {
  teams: { id: string; roundScores: number[]; total: number; roundWins: number }[];
}
export interface StandingRow {
  teamId: string; position: number; shared: boolean; total: number;
  roundScores: number[]; roundWins: number;
  decidedBy: "points" | "tie_breaker" | "sudden_death" | "shared";
}
export interface SuddenDeathOutcome { position: number; order: string[][] }   // groups, best first
```

### 8.1 Normalising typed answers (H-10)

In order: Unicode NFKD and drop combining marks (accents); lower-case; replace `&` with `and`; drop every character that is not a letter, digit or space; collapse runs of spaces; trim; remove one leading `the `, `a ` or `an `. So `"J.F.K."` and `"jfk"` both become `jfk`, and `"The Beatles"` becomes `beatles`.

### 8.2 Auto-marking

| Type | Rule |
|---|---|
| text | `correct` if the normalised answer equals a normalised accepted answer; otherwise `pending` (never auto-`wrong`) |
| choice | `correct` if the index matches, else `wrong` |
| number | `correct` if `abs(a - value) < 1e-9`, else `wrong` |
| datetime, exact | `correct` if the strings are equal after normalising (`YYYY`, `YYYY-MM-DD`, `HH:MM`), else `wrong` |
| closest; datetime with closest | `markClosest` at the lock (needs every team's answer): distance is the absolute difference (years, days or minutes for datetime). `closest`: every team at the smallest distance is `correct`, the rest `wrong`. `range`: every team with distance ≤ `range` is `correct` (a missing range counts as 0). |
| no answer | `wrong` |

Marking runs when a question locks. Text answers that stay `pending` go to the review queue as groups (`groupText`), ordered by `nearest.similarity` descending, so close matches come first. Similarity is `1 - distance / max(length)` with optimal string alignment (Damerau-Levenshtein) distance on normalised strings. Fuzzy matches are only suggestions; they are never marked correct without the host.

After `mark.group` with `correct`, the group's `display` is added to `accepted`, and any other pending answers on that question whose normalised form now matches are marked too.

**Answers already right (UI-71).** Exact matches (and every non-text answer) are marked at the lock, so the reveal never waits for them. By default the console still shows Accept and Reject on those groups. With the venue's `checkAutoMarked` off ("Just mark them right" in Venue settings, Quiz defaults), a group already marked (right, or wrong) shows its Right or Wrong badge and a Change link instead; Change brings back Accept and Reject for that group (UI-80). Only groups still to mark have the buttons. Console only: marking, scoring and the protocol's commands are the same either way.

**The Ref (H-38, AI marking help).** When a question locks and the Ref may run (`ai.canUse("ref")`), the engine sends the pending phone groups of each newly locked text question (at most 12 questions and 40 groups each, closest first) to the AI in one call, after the lock is written: question text, accepted answers, the host's note and the typed answers, never team names (`src/server/night/ref.ts`). The reply names the groups that are likely right, each with a reason of at most 60 characters; it is saved in `questions[id].ref` (7.5) in a unit of work of its own, so it survives a restart. The host view shows it as `MarkingGroup.likely` and `MarkingQuestion.ref` (10.3), and the console puts those groups first among the pending ones. Nothing is marked: the host still taps Accept or Reject (`mark.group`). Off, no key, over the cap, slow, failed or an unreadable reply: no badges, and marking is as above. A night never waits on it.

### 8.3 Scoring (S-06)

- Points for a team in a round = the sum of the points of the questions it got right in that round (each question's `points`, default 1; H-28), ×2 if `jokerRound` is that round. The joker doubles bonus points too: a right 3-point question in the joker round scores 6 (Cas, 2026-11-29). The night's points come from its quiz snapshot, so editing the quiz file mid-night changes nothing.
- Total = sum of round points. Sudden-death questions never add points.
- **Round win:** the team or teams with the highest points in that round, **if that score is above 0**. (REQUIREMENTS defines a round win as the top score; this spec adds that a round where everyone scores 0 has no winner, so it cannot decide a tie.)

### 8.4 Positions and the tie breaker (S-07)

1. Sort by total, highest first.
2. Teams level on total are ordered by round wins, highest first; a team placed by this has `decidedBy: "tie_breaker"`.
3. Teams still level share a position (`shared: true`, `decidedBy: "shared"`), unless a sudden-death outcome for that position orders them (`decidedBy: "sudden_death"`).
4. Positions are standard competition ranking: two teams sharing 2nd are both 2nd, and the next team is 4th.

### 8.5 Sudden death (H-14)

- `suddenDeathNeeded` returns the best (lowest) shared position that the scope covers (`first`: position 1 only; `all`: any) and that has no outcome yet.
- Each question goes to the teams still in it. After the reveal: if exactly one is right, it takes the position and the rest stay tied for the next position (decided only if the scope covers it); if more than one is right, the wrong ones drop out (they share the next position), and the right ones go on; if none or all are right, everyone stays in.
- It ends for that position when one team is left, or after `suddenDeathMax` questions for that position, or when the quiz's sudden-death list runs out: then the remaining teams share the position.
- A typed-answer sudden-death question must be fully marked before `sd.reveal`.

### 8.6 Copy picker (S-10), owned by B4

```ts
// src/shared/rules-api.ts (contract)
export interface CopyPicker {
  pick(key: string, vars: { team?: string; pub?: string; round?: number; n?: number; seconds?: number },
       last: Record<string, number>): { text: string; index: number } | null;
}
```

It merges the default pools with the theme's `copy`, skips lines whose placeholders have no value and lines with `{n}` when `n < 2`, avoids the index in `last[key]` when the pool has more than one usable line, and fills the placeholders. The engine stores the returned index in `copyLast`.

---

## 9. HTTP routes

All JSON. Host routes need the host session cookie (12.2) and return `401` without it. Mutating requests must carry an `Origin` that matches the server's own (12.4). Error bodies are `{ error: { code, message } }` with a plain-English `message`.

### 9.1 Pages and static files

| Route | Owner | What |
|---|---|---|
| `GET /` | B7 | Phone: join page |
| `GET /j/:roomCode` | B7 | Phone: join page with the room code filled in (QR target) |
| `GET /m/:moveCode` | B7 | Phone: takes over a moved team (11.3) |
| `GET /display` | B6 | Display |
| `GET /host`, `/host/*` | B0 shell; sub-pages per 3.2 | Host console; redirects to `/host/login` or `/host/setup` when needed |
| `GET /static/*` | B0 | Files from `public/` (embedded in the binary) |
| `GET /static/shared/tokens.css` | B0 | The default theme, from `assets/tokens.css` |
| `GET /theme.css` | B4 | Venue theme (5.3) |
| `GET /theme/assets/:file` | B4 | Theme assets |
| `GET /manifest.webmanifest` | B7 | Web app manifest with venue name and logo |
| `GET /host/manifest.webmanifest` | B7 | Host console web app manifest: venue name + " host", venue logo, id/scope/start `/host`, no service worker (2026-11-30) |
| `GET /sw.js` | B7 | Service worker (caches the app shell, never answers) |
| `GET /media/q/:questionId` | B1 | A question's picture or clip for the open night (clips in byte ranges, `Accept-Ranges: bytes`, so the display can start at once and seek): served to anyone only once the question has been shown; to host sessions always (so images cannot leak answers early). The view's address carries `?v=`, a hash of the night id and the image file name; a different `v` is a 404, and only a versioned address of a shown question may be cached (`private, max-age=3600`); anything else is `no-store` (code review LI-003). A clip (audio or video) needs more: a signed-in host, or the clip's key `&k=` that only display and host views carry (`clipUrl` in `night/media.ts`, an HMAC of night, question and file with a per-process secret, so a restart changes it); without either it is a 404 with no size or ranges (security audit LI-SEC-02). Phones never get the address. A key a display already used stays valid for that clip until the server restarts, and bytes a browser already has can't be taken back |
| `GET /media/quiz/:quizId/:file` | B3 | Quiz media for the builder; host only |
| `GET /qr/join.svg` | B8 | QR code for the join URL with the room code. Host session, or a paired display's token as `?d=<token>` (12.6); anyone else gets 404 |
| `GET /qr/display.svg` | B8 | QR code for the display address (host only) |
| `GET /qr/move/:code.svg` | B8 | QR code for a move link (host only) |
| `GET /api/ping` | B0 | `{ "app": "lockin", "version": "x.y.z" }` |

### 9.2 Host API

| Route | Owner | Request → response |
|---|---|---|
| `GET /api/auth/status` | B0 | → `{ setupNeeded: boolean, signedIn: boolean, setupCodeNeeded: boolean }` (public) |
| `POST /api/auth/setup` | B0 | `{ password, setupCode? }` → `{ ok: true }` and the session cookie |
| `POST /api/auth/login` | B0 | `{ password }` → `{ ok: true }` and the cookie (public, rate-limited) |
| `POST /api/auth/logout` | B0 | → `{ ok: true }` |
| `GET /api/auth/password` | Console password | → `{ setAt: number \| null }`: when the password was last set (from `auth.json`) |
| `POST /api/auth/password` | Console password | `{ current, password }` → `{ ok: true, signedOut }`: changes the password from the console (12.1). `403 bad_password` when `current` is wrong (counts against the sign-in limit), `400 weak_password` under 8 characters, `400 same_password`, `429` while blocked |
| `GET /api/server` | B8 | → `{ version, dataDir, publicUrl, displayUrl, joinUrl }` |
| `GET /api/quizzes` | B3 | → `{ quizzes: { id, title, rounds, questions, updatedAt, ready, problems, date, lastRun, runs, inUse }[] }`. `date` is the planned date or null; `lastRun` is the latest Quiz Start (epoch ms) of a night with this quiz, or null; `runs` counts nights that reached Quiz Start; `inUse` is true while an open night uses it |
| `POST /api/quizzes` | B3 | `{ title }` → `{ quiz: QuizFile }` (shape and settings from the venue's `quizDefaults`, 5.4; built in: 6 rounds of 5 empty questions, default settings) |
| `GET /api/quizzes/:id` | B3 | → `{ quiz: QuizFile, ready, problems }` |
| `PUT /api/quizzes/:id` | B3 | `{ quiz: QuizFile, baseUpdatedAt }` → `{ quiz, ready, problems }`; `409 edited_elsewhere` if `baseUpdatedAt` is stale; `423 quiz_in_use` while a night uses it (H-02) |
| `POST /api/quizzes/:id/duplicate` | B3 | `{ title }` → `{ quiz }` |
| `POST /api/quizzes/demos` | Demos | `{ demos: ("quick-demo" \| "full-tour")[], today?: "YYYY-MM-DD" }` → `{ quizzes: QuizFile[] }`. Copies each shipped demo (`assets/demos/<demo>/quiz.json` and its `media/`, embedded in the binary) into `quizzes/` as a normal quiz: a free folder id from its title, a fresh `updatedAt`. A demo with a `date` gets the QM's `today` (dropped when `today` is missing or bad). Adding one again makes another copy. `400` for an unknown demo. See `docs/REVIEW-SCRIPT.md` |
| `DELETE /api/quizzes/:id` | B3 | → `{ ok: true }`; `423` while in use. Moves the folder to `quizzes/.trash/` rather than deleting it. |
| `POST /api/quizzes/:id/media` | B3 | multipart `file`, `questionId`, `kind` (`image` when left out, `audio`, `video`) → `{ file }` |
| `GET /api/theme` | B4 | → `{ theme: ThemeFile, version, countdownStyles: CountdownStyle[], problems }`; header `ETag: "<version>"` |
| `PUT /api/theme` | B4 | `{ theme: ThemeFile }` → `{ theme, version }` and `ETag`. Optional header `If-Match: "<version>"`: `409 edited_elsewhere` when theme.json changed since (another tab, or a Themes switch or rename), with nothing written; without it the save goes through (code review R04, Cas 2026-12-02) |
| `POST /api/theme/assets` | B4 | multipart `file`, `kind: "logo" \| "displayBackground" \| "poster" \| "prize"` → `{ file: "assets/<name>" }` |
| `GET /api/venue` / `PUT /api/venue` | B4 | `VenueFile`, with header `ETag: "<version>"` (a hash of venue.json). PUT takes an optional `If-Match`: `409 edited_elsewhere` when venue.json changed since, with nothing written (code review R04, Cas 2026-12-02) |
| `GET /api/themes` | H-22 | → `{ inUse: { label, slug, isDefault }, themes: { slug, label, name, accent, logo, countdown, picture, inUse, problem? }[] }` |
| `POST /api/themes` | H-22 | `{ label }` → summary: a copy of the theme in use under a new name; `409` if the name is taken |
| `POST /api/theme/name` | H-22 | `{ label }` → list: names (or renames) the theme in use, which saves it |
| `PUT /api/themes/:slug/name` | H-22 | `{ label }` → list |
| `POST /api/theme/default/use` | H-22 | → list: switches to Lock-In default; `409 unsaved_theme` while the theme in use has no name |
| `POST /api/themes/:slug/use` | H-22 | → list; `409 unsaved_theme` while the theme in use has no name |
| `DELETE /api/themes/:slug` | H-22 | → list; `409` for the theme in use |
| `GET /api/themes/:slug/export`, `GET /api/theme/export` | H-22 | → `ThemeExportFile` as an attachment (a saved theme, or the theme in use) |
| `POST /api/themes/import` | H-22 | body: the file's text, at most 12 MB; `?name=<file name>` → summary of the new saved theme |
| `POST /api/themes/samples` | Sample themes | `{ samples: ("magpie-and-lantern" \| "glitch-and-tonic")[] }` → `{ added: summary[], skipped: label[] }`. Adds each shipped sample theme (`assets/sample-themes/<id>/theme.json` and its pictures, embedded in the binary) to `theme/saved/` through the theme import, so its pictures are checked and stored like an upload. Nothing is switched. A sample whose name is in the list already is skipped, not added as "(2)". `400` for an unknown sample. See `src/server/branding/samples.ts` |
| `GET /api/theme/preview.css` | B4 | `?theme=<url-encoded ThemeFile JSON>` → CSS, for the live preview (H-16); an invalid theme gets `400` with a fixed comment, never the input (SA-19) |
| `GET /api/ai` | AI help | → `AiStatus`: `{ state: "off" \| "no_key" \| "on" \| "over_cap" \| "key_not_working" \| "unreachable", message, provider, keySet, lastError, lastOkAt, spend: { month, capUsd, totalUsd, byUse: { use, calls, inputTokens, outputTokens, webSearches, usd }[] }, models }` (`src/server/ai/service.ts`). Never the key |
| `POST /api/ai/test` | AI help | → `{ result: { ok: true, model } \| { ok: false, kind, message }, status: AiStatus }`: one tiny call to check the key, allowed while AI help is off, counted as `test`. `429 too_soon` while a test runs or within 5 s of the last |
| `GET /api/ai/builder` | Builder AI help | → `BuilderAiStatus`: `{ bouncer: { ok, why }, brewmaster: { ok, why } }` (`src/shared/ai-api.ts`); `why` is the one line the builder shows under greyed-out buttons |
| `POST /api/ai/bouncer` | Bouncer (H-33) | `BouncerRequest` `{ quizTitle, roundTitle, questions: DraftQuestion[] }` (1 to 30, each with text; the builder's unsaved draft) → `{ job }`. `409 ai_off` (with why) when Bouncer may not run, `429 busy` while a Bouncer job runs, `400` for a bad request. The job's result is `BouncerResult` `{ checked, findings: BouncerFinding[] }` |
| `POST /api/ai/brewmaster` | Brewmaster (H-32) | `BrewRequest` `{ quizTitle, roundTitle, count (1..10), types (text, choice, number, closest, datetime), difficulty (easy, medium, hard, mixed), familyFriendly, avoid: string[] }` → `{ job }`; same refusals. Result `BrewResult` `{ candidates: { question: DraftQuestion, check: { state: "ok" \| "warn" \| "unchecked", message, source } }[], dropped }` |
| `GET /api/ai/jobs/:id` | Builder AI help | → `AiJob` `{ id, state: "running" }`, `{ id, state: "done", result }` or `{ id, state: "failed", error: { kind, message } }`. Jobs live in memory, 15 minutes after they finish; `404` once gone (or after a restart) |
| `GET /api/history` | B1 | → `HistoryList`: `{ nights: { id, quizTitle, openedAt, endedAt, teams, winners: string[] }[] }` (saved nights, newest first, at most 500: SA-21) |
| `GET /api/teams` | S-23 | → `VenueTeamList`: `{ teams: { id, name, nights, wins, firstSeenAt, lastPlayedAt, retired, tonight }[] }` (merged teams left out) |
| `POST /api/teams/:id` | S-23 | `{ name }` (1..30 after cleaning, 11.1) or `{ retired: boolean }` → `VenueTeamList`; `404` for an unknown or merged team |
| `POST /api/teams/merge` | S-23 | `{ from, into }` → `VenueTeamList`; `409 same_night` / `409 playing_tonight`, `404` (6.2a). Can't be undone. |
| `GET /api/hall-of-fame` | H-21 | → `FameBoard`: `{ nights, mostWins, mostNights, recent }`, top 10 of each (6.2a) |
| `GET /api/history/:nightId` | B1 | → `HistoryDetail` (`src/shared/protocol.ts`): `{ night, standings, rounds, answers }`; each round question carries its `points` (H-28; 1 for sudden death). Also answers for the night that is open now, so the console can change marks on earlier rounds (H-13; agreed with Cas 2026-11-24). `answers` has one row per team per question answered, with its display text and mark, plus a row with `noAnswer: true` and `display: ""` for each team that sent nothing but has a mark record (the lock's automatic Wrong, or the host's Right for an answer given in person; code review LI-006, Cas 2026-11-24). |

Upload limits: images 5 MB, logo 2 MB, fonts 2 MB. Files are checked by their first bytes, stored under generated names, and served with `X-Content-Type-Options: nosniff`.

---

## 10. WebSocket protocol

One endpoint: `GET /ws` (upgrade). Text frames, one JSON object each. Version `protocol: 1`.

### 10.1 Envelope

```ts
// src/shared/protocol.ts (contract)
export const PROTOCOL = 1;
export type Role = "host" | "display" | "team";

export type ClientMsg =
  | { t: "hello"; protocol: 1; role: Role; token?: string }    // token: team device token, or the display's pairing token, if any
  | { t: "cmd"; id: number; name: CommandName; args: object }
  | { t: "ping"; c: number };                                  // c: client time

export type ServerMsg =
  | { t: "welcome"; protocol: 1; role: Role; serverNow: number; teamId: string | null }
  | { t: "state"; seq: number; serverNow: number; view: HostView | DisplayView | TeamView }
  | { t: "ack"; id: number; ok: true; result?: unknown }
  | { t: "ack"; id: number; ok: false; error: { code: ErrorCode; message: string } }
  | { t: "pong"; c: number; s: number }                        // s: server time
  | { t: "paired"; token: string }                             // display only: it was paired (12.6); keep the token, send it in every hello
  | { t: "bye"; reason: "moved" | "removed" | "declined" | "night_closed" | "signed_out" | "protocol" };   // declined: H-37

export type CommandName =
  | "night.open" | "night.update" | "night.close" | "quiz.start" | "quiz.end"
  | "round.start" | "round.finish" | "round.next" | "question.next" | "question.hold"        // question.hold: auto-run (7.5a)
  | "timer.start" | "timer.pause" | "timer.resume" | "timer.add" | "lock"
  | "clip.play" | "clip.pause" | "clip.restart"
  | "mark.group" | "mark.team" | "reveal.start" | "reveal.next" | "leaderboard.show"
  | "sd.start" | "sd.ask" | "sd.reveal" | "final.show"
  | "team.rename" | "team.remove" | "team.moveCode" | "team.link" | "night.newRoomCode"   // newRoomCode: 11.2a (D1); team.link: S-23
  | "team.addPaper" | "team.joker" | "answer.paper"                                         // H-29 paper teams (6.2b)
  | "team.accept" | "team.decline"                                                         // H-37 host approval (11.2b)
  | "display.pair" | "display.unpair" | "display.unpairAll"    // host only (12.6)
  | "team.join" | "team.rejoin" | "joker.play" | "answer.submit";

export type ErrorCode =
  | "not_allowed"      // wrong role
  | "wrong_phase" | "bad_args" | "not_found"
  | "room_code" | "name_taken" | "team_has_phone" | "joining_closed" | "night_full"
  | "bad_code" | "too_many_tries" | "unknown_team"   // unknown_team: a team key nobody knows, or a retired team (S-23)
  | "too_late" | "question_closed"
  | "joker_used" | "joker_off" | "joker_wrong_round"
  | "quiz_not_ready" | "night_open" | "marks_pending" | "no_teams"
  | "server_error";
```

`message` is plain English for the person on that screen (for example `too_late`: "Too late, answers were locked."). Clients show `message`; they switch on `code` only for behaviour.

### 10.2 Connection flow

1. Client opens `/ws` and sends `hello`. A `host` hello needs a valid host session cookie on the upgrade request, or the server sends `bye { reason: "signed_out" }`. A `team` hello with a token that matches a team in the open night binds the connection to that team; with a missing or unknown token it is an unbound team connection that can only `team.join` or `team.rejoin`.
2. Server replies `welcome`, then `state`.
3. After every change the server sends `state` to every affected connection. `seq` increases by one per change; a client ignores a `state` whose `seq` is lower than the last one it rendered.
4. A connection that sends no `hello` within 5 s, or an unknown `protocol`, is closed.
5. A `display` hello is paired if its `token` matches a paired display, or if the upgrade request carries a valid host session (the console's "Open display"; the server then sends `paired` with a new token). Otherwise it gets the unpaired view (12.6) until the host pairs it.
6. An unbound `team` connection's view has only `phase`, `venue`, `night.started` and `lines.lobby`; the rest of `night` is blank and `teams`, `standings`, `flash`, `questions` and `suddenDeath` are empty (12.6, SA-07).

### 10.3 Views

Each role gets its own view. The display view never contains answers, marks before reveal, or anything a team should not see. A team view contains only that team's answers.

```ts
// src/shared/protocol.ts (contract)
export interface Common {
  phase: Phase;
  venue: { name: string; themeVersion: string; logo: string | null; teamColours: number; countdown: CountdownStyle };   // teamColours: count of --team-N colours; countdown: the venue's countdown style; logo: "/theme/assets/<file>" or null (the phone's join and lobby screens show it, UI-69)
  night: NightInfo | null;                                              // null when idle
  flash: Flash | null;                                                  // short-lived event line (10.4)
}

export interface NightInfo {
  id: string;
  roomCode: string;
  joinUrl: string;                 // publicUrl + "/j/" + roomCode + "-" + joinKey (11.2a, D1)
  quizTitle: string;
  plannedStart: number | null;
  holdingFrom: number | null;      // 7.4
  holdingPanels: HoldingPanel[];
  holdingSeconds: number;          // venue holding.panelSeconds
  halftimePanels: boolean;         // H-17: venue holding.atHalftime
  posters: string[];               // the posters' URLs, in order, each its own poster panel turn; [] = the Lock-In mark
  prizes: PrizeInfo[];             // Prize plus imageUrl: the picture's URL, or null (UI-47)
  fame: FameSummary | null;        // H-21: { mostWins: { name, wins }[] (top 5), recent: { date, winners }[] (last 3) } in the lobby (and at halftime with halftimePanels, H-17) when the venue shows the fame panel and a night has reached Quiz End; else null
  roundCount: number;
  round: RoundInfo | null;         // current or upcoming round; null in lobby and ended
  joker: boolean;                  // quiz has the joker on
  lockMode: "question" | "round";
  noTimer: boolean;                // the quiz has no timer (7.3a)
  teamCount: number;
  started: boolean;                // after Quiz Start
  credits: string[];               // H-30: one entry per source of tonight's imported questions, "Open Trivia DB (CC BY-SA 4.0)"; phones list them under "Powered by Lock-In"
  clips: boolean;                  // the quiz has clips: the display asks for one press of OK in the lobby
}
export interface RoundInfo { index: number; title: string; questionCount: number; isHalftimeRound: boolean; isLast: boolean }

export interface TeamChip { id: string; name: string; colour: number; jokerThisRound: boolean }

export interface QuestionPublic {
  id: string;
  roundIndex: number;              // -1 for sudden death
  number: number;                  // 1-based within the round, or the sudden-death question number
  text: string;
  points: number;                  // H-28: points for a right answer before any joker (1 = a normal question); always 1 in sudden death
  image: string | null;            // "/media/q/<id>?v=<night and image version>" (LI-003)
  clip: {                          // a sound or video clip (H-24, H-25), else null
    kind: "audio" | "video";
    url: string | null;            // display and host; null on phones (clips play on the display only)
    line: string | null;           // phones: the clip_video / clip_audio line
    play: { state: "stopped" | "playing" | "paused"; positionMs: number; at: number | null };
  } | null;
  credit: string | null;           // H-30: an imported question's "name (licence)"; the display shows "Question: ..." small under it
  input:
    | { type: "text" }
    | { type: "choice"; options: string[] }
    | { type: "number" }
    | { type: "datetime"; precision: "year" | "date" | "time" };
  status: "open" | "locked";
  timer: TimerView;                // per-round mode: the round timer, same on every question
  answered: number;                // teams that have answered (count only)
  answeredIds: string[];           // which teams have answered (never what): the display fills their bubbles
  of: number;                      // teams that can answer
}
export interface TimerView {
  state: "idle" | "running" | "paused" | "done" | "off";   // "off": the quiz has no timer (7.3a), durationMs 0
  durationMs: number;
  locksAt: number | null;          // server time; clients convert with their offset (10.6)
  remainingMs: number | null;      // when paused
}

export interface RevealItem {
  question: QuestionPublic;
  answerText: string;              // text: accepted[0]; choice: "B. Paris"; number/closest: value; datetime: formatted
  rightCount: number;
}

export interface Standings {
  round: number;                   // 0-based round these standings follow
  rows: (StandingRow & {
    name: string; colour: number; roundScore: number; jokerThisRound: boolean;
    prevPosition: number | null;   // position after the round before `round` (no sudden death); null after the first round. Drives the up/down/same arrow (B6, Cas 2026-11-24).
  })[];
}

export interface SuddenDeathPublic {
  position: number;
  teams: TeamChip[];               // still in it
  out: TeamChip[];                 // dropped out of this position
  questionNumber: number;          // 1-based for this position
  maxQuestions: number;
  question: QuestionPublic | null;
  status: "waiting" | "open" | "locked" | "revealed";
  rightIds: string[] | null;       // after reveal
  outcome: { position: number; teamIds: string[]; result: "won" | "shared" } | null;
}

export interface Lines {           // copy lines per screen slot (10.4); null = show no line
  lobby: string | null; round: string | null; question: string | null; locked: string | null;
  reveal: string | null; leaderboard: string | null; halftime: string | null;
  suddenDeath: string | null;      // sudden_death at the start, then sudden_death_again / _won / _shared after each reveal
  winner: string | null;           // winner, or winner_shared for a shared first place
  lastPlace: string | null; goodbye: string | null;
}

export interface DisplayView extends Common {
  role: "display";
  teams: TeamChip[];                         // joined teams, in join order
  question: QuestionPublic | null;           // asking: current question
  lockedMoment: { at: number; all: boolean } | null; // set when the current question or round locks
  reveal: RevealItem | null;
  standings: Standings | null;               // leaderboard, halftime, ended
  suddenDeath: SuddenDeathPublic | null;
  final: {                                   // ended
    winners: TeamChip[]; lastPlace: TeamChip[];
    standingsAt: number | null;              // server time the final standings replace the winner screen; null: waiting for the host's final.show
  } | null;
  lines: Lines;
  pairing?: { code: string } | null;         // set while this display is not paired (12.6): show only the code
}

export interface TeamSelf {
  id: string; name: string; colour: number;
  rejoinCode: string;
  jokerRound: number | null;
  jokerAvailable: boolean;                   // joker on, not used, and the upcoming round can take it
  inSuddenDeath: boolean;
  waiting?: true;                  // H-37: waiting for the host; the view is the unbound one plus self, rejoinCode "" (11.2b)
}
export interface TeamAnswer { questionId: string; value: AnswerValue; receivedAt: number; counted: boolean }

export interface TeamView extends Common {
  role: "team";
  self: TeamSelf | null;                     // null on an unbound connection (join page)
  teams: TeamChip[];                         // lobby only; [] otherwise
  questions: QuestionPublic[];               // asking: per-question mode the current one; per-round mode every open or locked question this round
  answers: TeamAnswer[];                     // this team's answers for those questions
  standings: Standings | null;               // leaderboard, halftime, ended
  suddenDeath: SuddenDeathPublic | null;
  lines: Lines;
}

export interface HostTeam extends TeamChip {
  paper: boolean;                  // H-29: answers on paper; never connected
  connected: boolean;
  lastSeenAt: number | null;
  jokerRound: number | null;
  answeredCurrent: boolean;
  total: number;
  regular: { nights: number; wins: number } | null;   // S-23: has played here before
  likely: { venueTeamId: string; name: string; nights: number; lastPlayedAt: number | null } | null;   // S-23: new tonight, name matches an earlier team ("Same team", team.link)
}
export interface QuestionHost extends QuestionPublic {
  answer: AnswerSpec;              // the full answer (H-08)
  note: string | null;
  answerText: string;
}
export interface MarkingGroup extends AnswerGroup {
  likely: string | null;           // H-38: the Ref's reason when it rates the group likely right
}
export interface MarkingQuestion {
  question: QuestionHost;
  groups: MarkingGroup[];          // text: grouped; other types: one group per distinct value, already marked
  ref: "checking" | "done" | null; // H-38: the Ref is looking / has looked / didn't (off, failed, not text)
  noAnswer: string[];              // phone team ids with no answer (marked wrong)
  paper: { teamId: string; value: AnswerValue | null; display: string | null; mark: Mark }[];   // H-29: every paper team in the question
  pending: number;                 // teams still pending on this question
}

export interface HostView extends Common {
  role: "host";
  teams: HostTeam[];
  round: { questions: QuestionHost[]; shown: number } | null;   // whole current round, for the host's script
  current: QuestionHost | null;                                 // asking: question on screen
  marking: { questions: MarkingQuestion[]; pendingTotal: number } | null; // asking (locked ones) and marking
  reveal: RevealItem | null;
  standings: Standings | null;               // live standings, always available after Quiz Start
  suddenDeath: (SuddenDeathPublic & { questionHost: QuestionHost | null; marking: MarkingQuestion | null }) | null;
  suddenDeathNeeded: { position: number; teamIds: string[] } | null;
  finalStandingsAt: number | null;           // ended: server time the display moves from the winner to the final standings (null: waiting for final.show, or not ended)
  can: Partial<Record<CommandName, boolean>>; // which commands are allowed now, to enable buttons
  lines: Lines;                              // what the display is showing, for the host's reference
  displays?: { paired: number; connected: number; waiting: number; list?: { id: string; pairedAt: number; lastSeenAt: number; connected: boolean; ip: string | null }[]; bySession?: number }; // display pairing (12.6)
  joinPausedUntil?: number;        // SA-01: typed room codes paused until this server time (11.2a)
  regular?: { on: boolean };       // T-24: the Regular's switch for tonight, only when it can run (venue switch on, a key, under the cap)
  auto?: { timer: boolean; nextSeconds: number; on: boolean; nextAt: number | null };   // auto-run (7.5a): only when the quiz has it on; on = tonight's switch; nextAt = when the next question shows by itself
  waiting?: HostTeam[];            // H-37: teams waiting for the host to let them in (11.2b)
  joinApproval?: boolean;          // H-37: venue joinApproval is on
  checkAutoMarked?: boolean;       // UI-71: venue checkAutoMarked (false: marked groups show their badge + Change, not Accept/Reject; UI-80)
}
```

### 10.4 Lines and flashes

- **Lines** are copy lines tied to the screen the room is looking at. The engine picks a new line when a screen starts (for example `lines.locked` when a question locks: from `all_locked` if every team answered, else from `locked`) and keeps it while that screen is up, so a reconnecting display shows the same line. `lines.question` holds the `round_start` line until the first question, then the `last_seconds` line in the last 10 s. `lines.leaderboard` comes from the T-23 leaderboard moments (5.5) and is null in team views. `lines.lobby` is renewed every 45 s while in the lobby.
- **Flashes** are short events: `{ id: number; key: "team_joined" | "joker_played" | "no_answer"; line: string; teamId: string | null; at: number }`. A client shows a flash once when its `id` is new and drops it after 6 s. A `no_answer` flash is only in the view of the team concerned.

### 10.5 Command acknowledgements

Every `cmd` gets exactly one `ack` with the same `id`. A client keeps at most one pending command per action button and disables the button until the ack. `answer.submit` acks with `{ receivedAt }`, which the phone shows as "received" (P-05). Commands are idempotent where it matters: submitting the same answer again, or `lock` on a locked question, is a no-op that acks `ok`.

### 10.6 Clock sync and keepalive

Clients send `ping` every 2 s for the first 10 s after connecting, then every 25 s. Offset = `s - (c + rtt / 2)`; the client uses the median of the last 5 offsets. All countdowns are drawn from `locksAt - (Date.now() + offset)`. The server closes a connection with no message for 60 s. The client keeps its own deadlines too (code review LI-001): no welcome 10 s after creating the socket, or no message of any kind for 35 s, and it abandons the socket and reconnects without waiting for the browser's close; after a suspension (timers that ran late) it first pings and allows 10 s for an answer. A command with no ack after 10 s settles as `timeout`. Neither `timeout` nor `disconnected` is retried automatically: the command may have been applied, so the client resumes from the next state. B0 provides this in `public/shared/ws-client.js` and `clock.js`, so the display, phone and console all share one implementation.

### 10.7 Sending views

The engine builds the views after each change and sends: the display view once and reuses it for every display connection; each team its own view; each host connection the host view. At 30 teams that is about 32 small JSON messages per change. Answer submissions only change counts in other views, so the engine may coalesce view sends to at most one per 100 ms per connection during asking (the submitting team's ack still goes out at once).

---

## 11. Reconnect, rejoin and moving a team

### 11.1 Team identity

- `team.join` creates the team and returns a **device token**: 32 random bytes, base64url. The server stores only its SHA-256 (`teams.token_hash`). The phone stores the token in `localStorage` under `lockin.team` as `{ nightId, teamId, token }`, and sends it in every `hello`.
- **Team names (SA-15):** a name is normalised with NFKC (full-width and other compatibility letters become plain ones); control, zero-width and bidirectional characters are removed (`\p{Cc}`, `\p{Cf}`; a ZWJ between two emoji is kept so family and profession emoji stay whole); whitespace runs become one space; the result is trimmed and must be 1 to 30 characters. The stored and shown name is this cleaned name. `name_key` is it case-folded with every ZWJ removed, so "Quizzy Rascals" with a zero-width space or a full-width letter is the same team. `team.rename` uses the same rules.
- **Returning teams (S-23):** `team.join` also returns a team key for a new team (6.2a), which the phone keeps in `lockin.regular` across nights. On the join page the phone offers "Playing as <name> again?"; yes sends `team.join { roomCode, teamKey, joinKey? }`, no shows the name form (a new team's key then replaces the old one). `unknown_team` makes the phone forget the key and show the form with the old name filled in. While playing, the phone keeps the stored name in step with the team's name in its view, so a rename by the host shows next time.
- **One phone per team (P-02):** a team has exactly one valid token. `team.join` with a name already used in the night fails with `team_has_phone` ("This team already has a phone. If it died, ask for your team's rejoin code."), pointing to 11.2.
- **Reconnect (S-05, P-08):** the client reconnects with backoff (0.5, 1, 2, 4, then every 5 s, each with up to 30% random jitter, forever) and sends `hello` with its token; it gets `welcome` and the current `state`. Nothing is lost because nothing was kept on the phone: all answers are on the server.
- A token for a night that has ended or closed binds nothing; the phone shows the join page.
- Opening the installed web app (P-10) runs the same `hello`, so it goes straight back into a running night.

### 11.2 Rejoin code (P-08)

- Each team has a **6-character rejoin code** from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0, O, 1, I or L), shown on the team's phone in a team menu.
- `team.rejoin { code }` on another phone issues a new token, sends `bye { reason: "moved" }` to the old phone's connection and closes it, and **issues a new rejoin code**, so the old phone cannot take the team back with the code it showed.
- Codes are compared case-insensitively. A connection gets 5 wrong tries per minute, then `too_many_tries` for anything it sends, right code or not. A client IP (`CF-Connecting-IP`, as login) gets 10 wrong tries a minute across all its connections (REVIEW finding 5: before, reconnecting reset the count); past that its wrong codes answer `too_many_tries`, but a right rejoin code still works (SA-14), so one phone guessing on the pub Wi-Fi cannot stop the other phones on that address rejoining. At 60 wrong tries a minute from one IP (12 or more sockets guessing) everything from it is refused for the minute, so guessing stays bounded. Move codes (8 characters, made by the host for one team) skip the IP limits.
- The limits and the code lookup run before the engine's change wrapper (SA-04), so a wrong code never copies or writes the night.

### 11.2a Joining: room code limits and the join key (SA-01, D1, Cas 2026-11-24)

- The room code is 4 letters from 19 (130,321 codes), so on its own it can be guessed in seconds. Wrong room codes in `team.join` are limited: 3 a minute per connection, 10 a minute per client IP, and 30 a minute from everyone together. When the total is reached, every join by typed code answers `too_many_tries` for 60 s, right code or not, so the answer never says whether a code was right. While any limit applies to a connection, its typed joins (right code or not, any name) answer `too_many_tries`. A wrong code answers `room_code` whatever the other args are.
- Successful joins are never limited per IP: a pub's phones share one address and join in a burst when the host says "join now".
- **Join key:** `night.open` also makes a join key, 10 characters from the rejoin alphabet (about 50 bits), kept in `EngineState.joinKey` (optional, so older nights load). `NightInfo.joinUrl` and the QR code are `<publicUrl>/j/<roomCode>-<joinKey>`. The phone reads both from its URL and sends `team.join { roomCode, name, joinKey }`. A join with the right key skips all the room code limits, so phones that scan the QR code get in even while someone is guessing. A wrong key counts as a typed join. The key goes only where the room code goes (paired displays, the console, bound phones).
- While typed joins are paused, `HostView.joinPausedUntil` (server time) is set, the console says "Someone is guessing the room code" and the server logs a line.
- **New room code:** `night.newRoomCode` (host, any phase but `ended`) makes a new room code and join key, keeps every team, and clears the limits. The console offers it as "New room code" under the room code, with a confirm step. Phones still on the join page need the new code.
- The checks run before the engine's change wrapper (SA-04): a refused join never copies or writes the night.

### 11.2b Host approval (H-37, Cas 2026-11-29)

- Off by default. With `venue.json` `joinApproval` on, `team.join` by name makes a **waiting** team (6.2c) and answers `{ ..., waiting: true }`. The phone keeps its token as usual, so a reload or a reconnect binds it again and it is still waiting: it is never asked twice.
- A waiting phone's `TeamView` is the unbound view (SA-07: no room code, join key, quiz title, prizes or team names) plus `self` with its own id, name and colour, `rejoinCode: ""` and `waiting: true`. It can't play a joker or answer. The phone shows "Waiting for the host to let you in".
- `HostView.waiting` lists waiting teams (oldest first, with the S-23 `likely` hint) and `HostView.joinApproval` says whether the setting is on. The lobby shows a "Waiting to join" card at the top with Let in (`team.accept`) and Turn away (`team.decline`). The host can also rename or remove a waiting team.
- Straight in, even with the setting on: a phone joining with its **team key** (it played here before, S-23) while `regularsStraightIn` is on (the default; Cas asked for it to be a setting, 2026-11-29), paper teams (the host adds them), and phones rejoining or moving (11.2, 11.3). With `regularsStraightIn` off, a returning team waits too, and the card shows its "Back again" record.
- Teams still waiting at Quiz Start are declined (`bye { reason: "declined" }`). A declined phone forgets its token and, if it was the one it got from this join, its team key, and shows "The host didn't let your team in".
- Turning the setting off does not let waiting teams in; they stay on the card for the host.
- Security log lines: `team_waiting`, `team_accepted`, `team_declined`.

### 11.3 The host moves a team (H-06)

- `team.moveCode { teamId }` returns a one-time **move code** (8 characters, same alphabet) valid for 10 minutes, and a URL `<publicUrl>/m/<code>`; the console shows it with a QR code (`/qr/move/<code>.svg`).
- Opening that URL on the new phone sends `team.rejoin { code }`. It works like 11.2: new token, the old phone gets `bye { reason: "moved" }`. The code is then used up.

### 11.4 Display and host

- The display and the console use the same reconnecting client and show a "reconnecting" overlay over the last view (T-11) after 2 s without a connection; it clears on the next `state`.
- The display needs no sign-in, but must be paired once (12.6). Any number of paired displays may be connected.
- A host connection whose session has expired or been signed out gets `bye { reason: "signed_out" }` and the console goes to the login page.

### 11.5 What each screen shows while offline

| | Phone | Display | Console |
|---|---|---|---|
| After 2 s disconnected | "Offline, reconnecting" bar; answer input disabled; typed but unsent answer shown as "not sent" (P-08) | Discreet "reconnecting" corner badge over the last screen | "Reconnecting" banner; buttons disabled |
| On reconnect | Renders the current view | Renders the current view | Renders the current view |

---

## 12. Security

The repo is public, and Lock-In runs on the open internet. Threats that matter: someone in the pub taking over the quiz, a team answering for another team or after the lock, and secrets leaking into the repo.

### 12.1 Host password (S-03)

- Stored in `<dataDir>/auth.json` as `{ "passwordHash": "<Bun.password argon2id hash>", "setAt": <time> }`. Never plain text, never in the repo or the database backups' file names.
- Minimum 8 characters. No other rules (non-technical hosts). The setup page says "Use a passphrase: three or four words that only you would put together" (decision D4); the sign-in limits in 12.2 do the rest.
- **First run:** while `auth.json` is missing, `/host` shows the setup page. Every setup request must include the **setup code** (requests through the tunnel all look local, so the source address proves nothing): 8 characters from the rejoin alphabet, generated at start, printed to the log and shown by `lockin setup-code`. This stops a stranger setting the password on a fresh VPS.
- **Change password (Cas, 2026-11-29):** a signed-in host changes it on the console page `/host/password` (a "Password" link beside Sign out). It needs the current password as well as the session, so a signed-in laptop left open cannot be used to lock the host out. Wrong current passwords count against the same per-IP sign-in limit (12.2) and log `password_change_failed`. The new one follows the setup rules (8 to 200 characters) and must differ from the current one. Every **other** session is deleted (their consoles get `bye signed_out`, and displays they opened go back to a code, 12.6); the session that changed it stays signed in, so a display opened from it stays paired mid-night. Displays paired by code are not affected. `setAt` in `auth.json` is updated.
- **Forgotten password:** run `lockin reset-password` on the VPS (over SSH, per the run sheet), or delete `auth.json` from the data folder and restart. Both sign out every session.

### 12.2 Host sessions

- Login sets cookie `lockin_host`: 32 random bytes, base64url; `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` (except on `http://localhost` in development); 7 days, renewed on use (so a night never needs a second login, S-03). The server stores only its SHA-256 in `host_sessions`.
- **Session lifetime (SA-12):** use renews a session by 7 days, but never past 30 days from sign-in. Host socket messages (the console pings every 25 s) renew it too, at most one write a minute, so a console left open through a night does not expire. Once a minute the server sends `bye { reason: "signed_out" }` to host sockets whose session has ended, unpairs displays paired by it (12.6) and deletes ended rows.
- **Sign-in limits (SA-08):** 5 wrong passwords (or setup codes) a minute per client IP, then a wait that doubles each time: 1 minute, 2, 4, 8, then 15 at most. A good sign-in resets it; strikes are forgotten a day after the last block ends. The limiter keeps at most 10,000 keys and drops the oldest first. There is no global lock-out (it would let a stranger lock the host out). At most 2 password hashes run at once with 8 waiting; past that the answer is `429 busy` "Lock-In is busy. Try again in a moment.", which is not counted as a wrong try.
- **Client IP (SA-06):** `CF-Connecting-IP` is used only when the peer is loopback (`cloudflared` on the same machine) and the value is an IP address; otherwise the socket's peer address. Every per-IP limit keys on this. At start, if `bind` is not loopback and `publicUrl` is `https`, the log says "This port is open to the network. Lock-In expects to sit behind the tunnel on 127.0.0.1."
- Request bodies are counted in bytes as they are read and refused with `413` as soon as they pass the route's limit (SA-02): 4 KB for `/api/auth/*`, 64 KB for theme, venue and quiz-title routes, 2 MB for `PUT /api/quizzes/:id`, 5 MB plus 64 KB for a question picture, 10 MB for a sound clip and 50 MB for a video clip (the media route reads up to 50 MB plus 64 KB, signed in only, then checks the kind's limit), and 6 MB for a theme asset. `Content-Length` is only used to refuse early. `Bun.serve` has `maxRequestBodySize` = 50 MB + 64 KB as an outer bound (was 6 MB + 64 KB before clips).
- Logout deletes the session. A password reset deletes all sessions; a password change from the console deletes all but the one that changed it (12.1).

### 12.3 Teams

- Team tokens are bearer secrets kept in `localStorage`; only hashes are stored.
- Display and team connections can never run host commands (`not_allowed`); role is fixed by `hello` and the cookie, never by a command's arguments.
- A team command can only act on the team bound to its connection.
- Question images are not served before the question is shown (9.1), and views never carry answers early (10.3).

### 12.4 Web hardening

- Every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` and `Permissions-Policy: camera=(), microphone=(), geolocation=()` (SA-13). When `publicUrl` is https, also `Strict-Transport-Security: max-age=31536000`. Everything under `/api/` is `Cache-Control: no-store` unless the route sets its own (quizzes and history carry answers). Pages get a `Content-Security-Policy` of `default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`; the builder page `/host/build` alone adds `https://opentdb.com` to `connect-src`, for the Open Trivia DB import (H-30), which the QM's browser calls itself (`'unsafe-inline'` for styles stays: Arrow sets `style` attributes and `style-src-attr` is not in the display baseline). Uploaded files (including SVG logos) are served with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and are only ever shown through `<img>`, so script in an SVG cannot run.
- Mutating HTTP requests and WebSocket upgrades must have an `Origin` that matches `publicUrl`; otherwise `403`.
- **Sockets and messages (SA-04):** at most 600 open sockets in total and 120 per client IP (a full pub on one Wi-Fi address, with room for every phone reconnecting at once); over the cap the upgrade answers `429` and no socket is made. **Room kept for the people who belong (security audit LI-SEC-03):** an upgrade with a live host session cookie counts only against its own cap of 40, so strangers can never fill the console's places. Sockets that have not sent `hello` yet may hold at most 150 places in total and 30 per IP. After `hello`, a guest (a phone with no team yet, or a display that is not paired) may hold at most 300 places and 60 per IP; past that the socket is closed with `1013` ("busy", logged as `connection_refused`). A team with its token and a paired display are never guests, so they always get back in. Each non-host socket has a message budget of 20, refilled at 10 a second, pings included; over it, `bye { reason: "protocol" }`. Frames are at most 32 KB. A socket with 1 MB of unsent data queued (it is not reading) is closed. Team commands are checked before the engine copies the night, and an `answer.submit` that repeats the team's current answer is answered without a write or a broadcast. Host-only view updates (team presence, display counts) are sent at most every 250 ms.
- **Runtime (SA-05):** the binary carries the Bun runtime, so a Bun security release only helps once the binary is rebuilt. `serve` refuses to start on a Bun older than `MIN_BUN` (`src/server/runtime.ts`, now 1.4.5); `package.json` engines and CI match it. A weekly CI job fails when a newer 1.4.x is out. Release rule: when Bun publishes a security release, raise `MIN_BUN`, rebuild and redeploy.
- **Crashes (SA-09):** every timer and interval callback (the engine's lock and lines, host updates, the answer broadcast, sweeps) runs inside `try`/`catch` and logs its error; the scheduler always re-arms. A lock that cannot be saved (disk full, database busy) is tried again every 2 s. `serve` installs `uncaughtException` and `unhandledRejection` handlers that log with a timestamp and exit 1, so the service manager restarts a clean process (the night recovers from the database, 7.6).
- **Data folder (SA-10):** `serve` sets the process umask to `077`. The data folder and its subfolders are made with mode `0700`, and a folder the server's user owns is set to `0700` at every start. `lockin.db` and its `-wal` and `-shm` files are set to `0600` when opened. Files written with a mode (`auth.json`, `setup-code`, `displays.json`) replace any stale temp file and end with exactly that mode.
- **Server mode and cookie (SA-13):** `Bun.serve` runs with `development: false`. When the cookie is `Secure` (every public URL except `http://localhost`), it is named `__Host-lockin_host`, so a sibling subdomain cannot plant one. The old name `lockin_host` is still read for one release; a request that signs in with it gets the new cookie and the old one cleared, and sign-out clears both. Remove the old name after `v1.0.0`.
- **Security log (SA-17):** one line per event, `Security: <event> from <ip>[: detail]`, never with a password, token, setup code, room code, rejoin, move or pairing code. Events: `signed_in`, `sign_in_failed`, `signed_out`, `setup_code_wrong`, `password_set`, `password_changed` (with how many other sessions were signed out), `password_change_failed`, `limiter_tripped` (sign-in, password checks busy, room code, rejoin code), `connection_refused` (wrong origin, request from another site, too many sockets, too many messages, host screen not signed in), `display_paired`, `display_unpaired`, `displays_unpaired_all`, `team_joined`, `team_rejoined`, `team_moved`, `team_removed`. At most one line per event and IP every 10 s; the rest are counted and the count is added to the next line or written by the once-a-minute sweep (`src/server/seclog.ts`).
- All input is validated against the formats in sections 5 and 10 (lengths, types, ranges) before use. Text is always rendered as text, never parsed as HTML, in every page: in Arrow templates through `${}` slots (which Arrow turns into text nodes and attribute values, see 3.4), and elsewhere through `textContent`. Page code never uses `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` or `createContextualFragment`; `tests/browser-baseline.test.ts` checks this. The one exception is inside the vendored Arrow, which uses `innerHTML` on a `<template>` element to parse the developer's own static template strings (with placeholders, never data). Arrow uses no `eval` or `new Function`, so the page CSP above needs no change.

### 12.5 Secrets and venue data in the repo

- No secrets exist in the repo or the binary. The host password and sessions live only in the data folder. The AI key (12.7) comes from the service's environment only: never the repo, the venue file, `config.json` or the console, and never logged.
- `.gitignore` (B0) excludes `data/`, `*.db`, `auth.json`, `config.json` and `dist/`.
- Test fixtures and the default theme use made-up venue names only.

### 12.6 Display pairing and the room code (REVIEW finding 4, Cas 2026-11-24)

The room code keeps casual strangers out of the night, so only screens in the pub get it. On its own it is short enough to guess; the limits and the join key in 11.2a are what stop a script (SA-01).

- An unpaired display connection gets the idle view plus `pairing: { code }`: a 6-digit code (D2), unique among open waiting displays, made per connection. It carries no night, room code, teams or questions.
- A code is never evicted, moved or reused while its connection is open (SA-03). At most 20 unpaired displays hold a code at once, and 5 per client IP; past that a display gets `pairing: { code: "" }` and says "Too many screens are waiting to be paired. Reload this page in a minute." When a place frees up, one waiting display without a code is sent one.
- A code lasts 10 minutes; the display is then sent a new one at once (a sweep runs every 15 s). An expired code pairs nothing.
- The host types the code on the console (`display.pair { code }`, "Pair a display" on the run page, idle or lobby, in the Displays dialog from the top-bar display pill at any point of a night, and on Venue settings, Displays, at any time). The display gets `paired { token }` (32 random bytes, base64url), keeps it in `localStorage` (`lockin.display`) and sends it in every `hello`. The server stores only its SHA-256 in `<dataDir>/displays.json` (mode 0600). Wrong codes: 10 a minute, then `too_many_tries`.
- `display.pair` answers `{ paired, ip, connectedFor, id }`, and the console says "Paired a display at <ip>, connected N minutes ago. Not your TV? Unpair it in the list below." (SA-03).
- **Stored pairings (SA-11):** each entry in `displays.json` is `{ id, tokenHash, pairedAt, lastSeenAt }` (`id`: 8 hex characters). `lastSeenAt` is updated at `hello` and while connected, at most once an hour. A pairing not seen for 90 days is refused at `hello` and dropped. Files from before SA-11 get ids on load and count as seen then.
- **Unpair one display (SA-11):** `display.unpair { id }` forgets that pairing; its connected screens go back to a code. `HostView.displays.list` lists each stored pairing, oldest first, with `connected` and the `ip` it is connected from now; the console shows "Display N · connected now from <ip> · paired 2 days ago" with an Unpair button on each.
- Pairing writes go to the file first and change memory only once the write worked (LI-014): a failed write leaves tokens as they were, and the visible code can be tried again.
- **Paired by the session (D5):** a display opened from a browser signed in to the console is paired for as long as that session lives, with no stored token and no `paired` message. Signing out, a password reset, a password change from another browser or the session ending (12.2) unpairs it at once and it shows a code.
- **Display connected (Cas, 2026-11-29):** while a night is open, every Run night screen has a pill in the top bar from `HostView.displays.connected`: "Display connected", "N displays connected", or a warning "No display connected". It opens a Displays dialog with the same pairing card (pair, list, unpair one, unpair all), so a TV that drops off mid-quiz can be paired again without waiting for the next night. The Night menu has the same entry.
- `display.unpairAll` forgets every paired display; connected ones (also session-paired ones) go back to showing a code.
- `HostView.displays = { paired, connected, waiting, list?, bySession? }` shows stored pairings, paired displays connected now, unpaired ones showing a code, each stored pairing (above), and how many connected displays are paired by a session.
- `GET /qr/join.svg` needs a host session or `Authorization: Bearer <paired token>` (SA-11). The token is never put in a URL, where it would land in access logs and browser history; the display fetches the QR and shows it as a `data:` image.
- Unbound team connections never see the room code or questions (10.2). Since SA-07 (D3) they get only `phase`, `venue`, `night.started` and `lines.lobby`: every other `NightInfo` field is blank (`""`, `[]`, `0`, `null`, `false`), and `teams`, `standings`, `flash`, `suddenDeath` and the other lines are empty. Joining is lobby-only already (`joining_closed`).
- What it does not stop: someone in the pub passing the room code on before Quiz Start. The host can remove teams in the lobby.

---

### 12.7 AI help (Cas 2026-11-30; docs/NOTES.md "AI features: agreed plan")

- **One door.** Features call `app.services.ai.ask(feature, { system, prompt, jsonShape?, webSearch?, maxTokens? })` (`src/server/ai/service.ts`). It throws `AiError` with a `kind` (`off`, `no_key`, `over_cap`, `bad_key`, `rate_limited`, `overloaded`, `timeout`, `unreachable`, `declined`, `bad_reply`) and a message for the host; the feature then works as it does without AI. `canUse(feature)` says beforehand whether a call would be tried. Nothing an AI says changes a quiz, a mark or a score without a host tap.
- **Gate.** A call runs only when `venue.ai.enabled` and the feature's switch are on, a key is set, and this month's estimated spend (6.2d) is under `venue.ai.monthlyCapUsd`.
- **Provider.** `AiProvider` (`src/server/ai/provider.ts`) has one method, `ask(call)`. For 1.0 the only provider is Anthropic (`anthropic.ts`): the Messages API over `fetch` (no SDK, no runtime dependency), API version `2026-10-21`, structured output for `jsonShape`, the web search tool for `webSearch`, a paused search resumed up to 3 times, 2 retries on 429, 5xx and dropped connections (waiting as `retry-after` asks, at most 10 s, never past the call's time), no retry on a timeout or another 4xx. Sonnet 5.5 calls name Sonnet 5 (same price) as the server-side fallback if the model declines. Another provider is one more file.
- **Models** are picked in code per feature (`models.ts`): Brewmaster and Bouncer use Claude Sonnet 5.5 (effort medium, 2 and 3 minutes), the Ref and the Regular Claude Haiku 5.5 (effort low, 15 and 10 seconds), the key test Haiku. `LOCKIN_AI_MODEL_<FEATURE>` in the environment replaces one (4.2).
- **Network.** The systemd unit keeps `IPAddressDeny=any` and allows only `localhost` and Anthropic's published API ranges (`160.79.104.0/23`, `153.61.224.0/22`, `2607:6bc0::/48`); RELEASE.md "AI help".
- **Builder jobs.** A Bouncer check or a Brewmaster brew can take a couple of minutes (web searches), longer than Bun's idle timeout or a proxy holds a request open, so the POST answers with a job id at once and the builder asks `GET /api/ai/jobs/:id` every 2 seconds (`jobs.ts`). One job per feature at a time, so a double tap never pays twice. Jobs are in memory only: no new file or table.
- **Bouncer (H-33)** (`bouncer.ts`): one Sonnet call with web search (about one search a question, 3 to 20) and structured output. Findings are checked against the questions sent (unknown ids and kinds dropped, one per question and kind) and sorted: wrong answer, ambiguous, out of date, spelling and clarity, theme. A fix is `text` (the question with only the problem fixed), `accept` (extra accepted answers for a typed answer) or `answer` (the right answer, same answer type). A text fix that changes more than a fifth of the host's characters (spelling; two fifths for clarity and dates) is dropped, leaving the finding without Apply: Bouncer never rewrites the host's style. Sources must be `http(s)` URLs.
- **Brewmaster (H-32)** (`brewmaster.ts`): one Sonnet call without web search writes the questions (structured output), which become draft questions with new ids; any that break the quiz limits (5.2), aren't one of the asked-for types, or repeat the round or an earlier brew are dropped and counted. Then one Bouncer check of the brewed questions gives each ✓ or ⚠ with the top finding. The check runs under Brewmaster's switch and spend, so it works with Bouncer's own switch off; if it fails, the questions still come back, marked "Not checked". Generated questions carry no `source` (no credit on the display); the model's short note becomes the host note.
- **Builder.** `public/host/build/checker.js` (Check questions, in a round and in Sudden death) and `brewer.js` (Brew questions and Suggest a question, a brew of 1) reuse the Open Trivia DB import's `review-list.js`. Apply changes only the part a fix names and refuses when that part was edited since the check. Panels keep their findings and brewed questions by round id while the host opens a question and comes back.
- **Tests** use `tests/helpers/fake-ai.ts` or a stand-in `fetch`; no test calls a real API.

## 13. Testing

### 13.1 Unit and integration (`bun test`)

- **Rules (B2):** table-driven tests for every rule in section 8, including those REQUIREMENTS names: a shared round win, a joker round win, a three-way tie, sudden death with three teams.
- **Engine (B1):** runs on a fake `Clock` and `Scheduler`. Includes the S-04 test: an answer received at `locksAt - 1` counts and one at `locksAt` does not. Includes a restart test: build an engine on a temp database, accept answers, drop the engine, build a new one on the same database, and check every answer, mark and score is back.
- **Server (B0 and each owner):** an in-process server on a random port with a temp data folder (`tests/helpers/server.ts`, B0), real WebSocket clients (`tests/helpers/client.ts`, B0) that speak the protocol, and HTTP calls.

### 13.2 View fixtures

B0 writes sample views for every role and phase in `tests/fixtures/views/{host,display,team}/<phase>.ts`, each typed `satisfies DisplayView` (etc.), so the type check proves they match the contract. `scripts/fixture-server.ts` serves `public/` and a WebSocket that sends the fixture named in the page's `?fixture=` query (for example `/display?fixture=display/leaderboard-20`). UI threads (B5, B6, B7) build and check their screens against these fixtures without needing the engine. When the engine (B1) lands, its tests check that it produces views that match the fixtures' shape.

### 13.3 Browser checks

UI threads include screenshots of each screen at the sizes in REQUIREMENTS (display 1920×1080 and 1280×720, phone 390×844, console 1280×800 and 768×1024) in their PRs. These are evidence for Review, not automated pass/fail tests.

The real-browser checks are pass/fail and run in CI's `browser` job (code review LI-018): `tests/e2e/browser-night.ts` in both lock modes (login page, display pairing, joining from the QR link, answering through the phone UI, a kill -9 mid-question, marking, reveal, sudden death, winner, history), `tests/e2e/review-fixes-browser.ts` (silent network, a picture changed between two nights, drafts across nights, branding save race) and `tests/display/stress.cjs`. They fail on page errors, console errors, failed requests or a stuck screen. One command runs them all: `bun run --cwd tools/browser checks` (setup in `tools/browser/README.md`). Every Playwright script loads the version pinned in `tools/browser/`; screenshot harnesses that mock the server stay presentation evidence, and physical phone and TV checks stay a release sign-off.

### 13.4 Load and end-to-end (B9)

- `tests/load/night.test.ts`: 30 simulated teams, one display and one host connection play a full 6×5 quiz against a real server process; every answer is acknowledged and stored, and the host sees each answer count within 1 s (S-11).
- `tests/e2e/`: a full night in each lock mode with joker, marking, dispute change, halftime, a tie and sudden death, Quiz End and history; plus a kill-and-restart of the server process mid-question.

---

## 14. Build plan

### 14.1 Order

```
B0 Foundation  ──(Cas merges)──▶  wave 1, all in parallel:
                                    B1 Night engine        B2 Rules
                                    B3 Quiz builder        B4 Branding and venue
                                    B5 Host run console    B6 Display
                                    B7 Team phone          B8 Packaging and QR codes
                                  ──(all merged)──▶ B9 Load, end-to-end and hardening
```

- B0 goes first and is merged by Cas before anything else starts.
- B1 to B8 run in parallel. They meet only through the contracts in sections 5 to 11, which B0 puts into code. Suggested merge order, so integration is easy to check: B2, B1, B3, B4, B8, then B6, B7, B5. A UI thread (B5, B6, B7) can merge before B1 because it is built against the fixtures; it is then checked against the real engine in B9.
- B9 starts when B1 to B8 are merged.
- A thread that finds a contract wrong stops and asks (through the coordinator) rather than changing it; Cas decides, and the change goes into this file and `src/shared/` in one small PR.

### 14.2 Shared "Done when" for every build thread

Every build PR, in addition to its own list:

- `bun run typecheck` and `bun test` pass, with the output in the PR.
- It changes only the paths its thread owns (3.2), or says which contract change Cas agreed.
- No runtime dependencies added and nothing added to `public/vendor/` (3.1). UI pages are ES modules built with the vendored ArrowJS following the pattern in 3.4, with vanilla CSS, and pass `tests/browser-baseline.test.ts` (display baseline and no HTML sinks).
- No secrets or venue data committed.
- The REQUIREMENTS IDs it covers are listed in the PR with how each "Done when" is met.

### B0 Foundation

**Covers:** S-01 (skeleton), S-03, parts of S-05 and S-09; every contract.

Done when:
- `package.json` (no `dependencies`; `devDependencies` only `typescript` and `@types/bun`), `tsconfig.json` (strict), `.gitignore` (12.5) and a CI workflow running typecheck and tests on PRs exist.
- `src/shared/protocol.ts`, `formats.ts` and `rules-api.ts` contain the contract types from sections 5, 8 and 10 exactly, plus `validateQuiz`, `validateTheme` and `validateVenue` with tests for valid and invalid files, and plain-English problem messages.
- `bun run dev` and `lockin serve --public-url …` start the server; it refuses to start without a public URL; config precedence (4.2) and data folder creation work, with tests.
- `lockin.db` is created with the schema in 6.2 through a migration runner that records `schema_version`; a test opens a fresh database and checks every table.
- HTTP router, static serving of `public/` and `assets/tokens.css` (or a placeholder until Design merges), security headers (12.4) and `GET /api/ping` work.
- Host auth (12.1, 12.2) works: setup only with the setup code, login, logout, rate limit, session cookie, `lockin reset-password` and `lockin setup-code`; tests cover each.
- `/ws` accepts `hello` for each role, rejects a `host` hello without a session, answers `ping` with `pong`, enforces the 5 s hello timeout, and routes `cmd` to a registered handler (with a stub that answers `wrong_phase` until B1 lands).
- `public/shared/ws-client.js` (reconnecting client with backoff, hello, ack tracking, `seq` ordering) and `clock.js` (offset) exist, follow the display baseline, and are tested against the server.
- `public/host/` shell: login and setup pages, and navigation to Library, Branding, Run night and History pages (empty placeholders owned by B3, B4, B5).
- Every server module folder in 3.2 exists with an empty `register`, already called from `main.ts`.
- `tests/helpers/server.ts` and `client.ts`, `tests/browser-baseline.test.ts`, the view fixtures for every role and phase (13.2, including a 20-team and a 30-team leaderboard) and `scripts/fixture-server.ts` exist.

### B1 Night engine

**Covers:** S-04, S-05, S-06 (applying the rules), S-07 (applying), S-08, H-05 to H-14 server side, T-xx and P-xx data, `GET /media/q/*`, history API.

Done when:
- Every command in 7.2 is implemented with its phase rules, error codes and effects, and tested.
- Both lock modes work end to end through the protocol in tests: show, answer, change answer, pause, resume, add 15 s, lock early, timer runs out.
- The S-04 test (1 ms before the lock counts; at the lock does not) passes on fake time.
- Write-through (6.3) and restart recovery (7.6) pass the restart test in 13.1, including a timer that expired while the server was down.
- Views for host, display and team match section 10.3; tests check that the display view never contains an answer before reveal and a team view never contains another team's answers.
- Marking uses `Rules`: auto-marking at lock, review groups, `mark.group` adds accepted answers to the snapshot and the quiz file (through B3's quiz store interface `saveAcceptedAnswer(quizId, questionId, text)`, stubbed if B3 has not merged).
- Joker rules (P-04), Quiz Start closing joining, one phone per team, rejoin and move codes (section 11) are tested.
- Sudden death runs through `sd.start`, `sd.ask`, `sd.reveal` with tied-team-only answering, and its outcomes feed `rank`.
- Quiz End writes `results`; `GET /api/history` returns saved nights and `/api/history/:id` saved nights and the open night (9.2); mark changes are logged (H-13).
- Lines and flashes (10.4) come from `CopyPicker` (a fake until B4 merges) with no repeats per pool.
- View sends are coalesced as in 10.7.

### B2 Rules

**Covers:** H-10 matching, S-06, S-07, H-14 decisions.

Done when:
- `src/server/rules/` implements `Rules` from 8 with no I/O and no dependency on the engine.
- Tests cover: normalising (accents, punctuation, articles, `J.F.K.` vs `jfk`, `&`), similarity ordering, every auto-mark row in 8.2, closest and range scoring with ties and missing answers, datetime precisions, joker doubling, round wins (shared, joker, all-zero round), a three-way tie by points, tie breaker, shared positions with competition ranking, sudden death with two and three teams (one right, two right, none right, max questions reached), and `leaderboardLine` cases.

### B3 Quiz library and builder

**Covers:** H-01, H-02, H-03, H-04, S-09 (quizzes).

Done when:
- Quiz store reads and writes `quizzes/<id>/quiz.json` atomically per 5.2; a quiz folder copied in by hand appears in the list; invalid files show as not ready with their problems.
- Every `/api/quizzes*` route in 9.2 works with the status codes given, including `409` and `423`, with tests.
- The builder page (`public/host/build/`) lets a QM create, open, duplicate, rename and delete quizzes; add, edit, reorder and delete rounds, questions and sudden-death questions; set every quiz setting with its default; pick every answer type; and attach an image that is resized in the browser before upload.
- It is built with Arrow (3.4): the open quiz is a local `reactive()` draft, and a `watch()` drives the debounced autosave.
- It autosaves (debounced, about 1 s) and shows "Saved" or a plain-English problem; it shows the not-ready reasons for the quiz.
- Text fields use the browser spellcheck (`spellcheck="true"`, `lang` from the page).
- It works at 1280×800 and 768×1024 (screenshots in the PR) and follows the Last Call design (docs/DESIGN-SYSTEM.md).
- `saveAcceptedAnswer(quizId, questionId, text)` is exported for B1.

### B4 Branding, venue settings and copy

**Covers:** H-15 (venue defaults), H-16, H-17 settings, S-09 (theme), S-10, T-10 data.

Done when:
- Theme and venue stores read and write `theme/theme.json` and `venue.json` per 5.3 and 5.4, with validation and defaults.
- `GET /theme.css` emits the venue tokens (docs/DESIGN-SYSTEM.md section 2.2), and tests check them for sample colours; `themeVersion` changes when the theme changes.
- Asset uploads (logo, display background, fonts) are checked by type and size, stored under generated names, and served per 12.4.
- The branding page (`public/host/brand/`) sets name, logo, the four colours, fonts (bundled list or upload) and display background, shows a live display and phone preview, and warns (without blocking) on failed contrast rules. It is built with Arrow (3.4): unsaved settings live in a local store, and the previews update from it as the QM types.
- The venue page sets default prizes and the holding page minutes, panels, seconds per panel and up to three posters (add, change, remove, and order by drag and drop or the arrow buttons).
- `CopyPicker` (8.6) merges default and theme pools, fills placeholders, skips lines with missing values and `{n}` lines when `n < 2`, and never repeats the last line; tested.

### B5 Host console: run the night and history

**Covers:** H-05 to H-15 on the console, S-08 history list.

Done when:
- `public/host/run/` renders `HostView` for every phase from the fixtures and drives every host command in 7.2, enabling buttons from `view.can`. It is built with Arrow (3.4); a new view never closes an open dialog or clears a field the host is typing in.
- The lobby shows the room code, join QR, display address and QR, teams with phone status, planned start and prizes; the "Open display" button opens `/display` in a new window (1.1).
- During asking it shows the question, answer, host note, timer controls and answered count; in per-round mode, the round's questions and the round timer.
- The marking screen shows groups with nearest matches first, accepts or rejects a group in one tap, shows pending counts, and blocks reveal until done.
- Team tools: rename, remove (lobby, with confirmation), move to a new phone with code and QR, disconnected teams highlighted.
- Disputes: any team's mark on any question can be changed until Quiz End, from the standings.
- Sudden death and Quiz End (with early-end confirmation) work from the console.
- `public/host/history/` lists past nights with final standings from `/api/history`.
- Every host-facing message is plain English; reconnecting banner per 11.5; screenshots at 1280×800 and 768×1024 for each phase in the PR.

### B6 Display

**Covers:** T-01 to T-12.

Done when:
- `public/display/` renders `DisplayView` for every phase and fixture, at 1920×1080 and 1280×720 with no scrolling, with no interaction after opening.
- It is built with Arrow (3.4), passes the display baseline test (3.3) and uses `/static/shared/tokens.css` and `/theme.css`. Leaderboard rows are keyed, so the bottom-up reveal and re-order animate on the same nodes.
- On a browser older than the baseline, a small classic script (`public/display/check.js`, plain ES5, no `eval` so it passes the CSP) tests for `Element.prototype.replaceChildren` and module support, and if either is missing shows a plain-English page: this TV's browser is too old, use a laptop over HDMI or a Chromecast (1.2). Checked in the PR by loading the page with the check forced to fail.
- Lobby and holding page (with countdown from server time and the chosen panels, plus join QR and room code always visible), question, answers-locked padlock moment (never before `lockedMoment`; makes sense up to 2 s late), reveal, leaderboard (bottom-up reveal, 20 teams on one screen, 21 to 30 by paging), halftime, sudden death, winner and goodbye all follow Design.
- The `install` panel's animated guide for iPhone and Android is bundled (no internet needed).
- "Powered by Lock-In" credit on every screen; reconnecting badge per 11.5.
- Screenshots of every fixture at both sizes in the PR; checked by hand in a desktop browser and, where available, in a Cast tab.

### B7 Team phone and web app

**Covers:** P-01 to P-10, `/`, `/j/:roomCode`, `/m/:moveCode`, manifest and service worker.

Done when:
- `public/phone/` is built with Arrow (3.4). A new view never clears a typed answer or moves focus (the answer being typed lives in the page's local store until it is sent).
- `public/phone/` renders `TeamView` for every phase and fixture: join (room code and name, with every join error shown plainly), lobby and pre-quiz (countdown, prizes, install guide link), joker, every answer input type, per-round navigation between open questions, "received" state, answers locked with the locked-in answer or "nothing sent", too late, score and position, sudden death (in it or watching), end of night.
- Token storage and automatic rejoin (11.1), rejoin code in a team menu, `/m/:code` takeover, and the "moved to another phone" screen on `bye`.
- Offline bar and "not sent" state per 11.5.
- Dark by default, tap targets at least 44 px, readable at 390×844; screenshots of every fixture in the PR.
- Manifest with venue name and logo, icons, and a service worker that caches only the app shell; installs and opens full screen on iPhone Safari and Android Chrome (checked by hand).

### B8 Packaging and QR codes

**Covers:** S-01, `/qr/*`, `/api/server`.

Done when:
- `src/server/qr/` encodes QR codes (byte mode, error correction M, versions 1 to 10) as SVG with no dependencies; tests decode known vectors (compare module matrices with published examples).
- `/qr/join.svg`, `/qr/display.svg`, `/qr/move/:code.svg` work, with host-only checks.
- `/api/server` works.
- `bun run build` produces `dist/lockin-linux-x64` with `public/`, copy, tokens and fonts embedded; a test runs the binary from an empty folder and fetches `/api/ping`, `/display` and `/static/shared/ws-client.js`.

### B9 Load, end-to-end and hardening

**Covers:** S-11, S-05 across the whole system, the quality bar.

Done when:
- The load test in 13.4 passes at 30 teams with no dropped answers and host answer counts within 1 s; the numbers are in the PR.
- The end-to-end nights in 13.4 pass in both lock modes, including the server process being killed and restarted mid-question with no lost answer, mark or score.
- Every view the engine produces in those runs is checked against the display and team privacy rules (10.3).
- Findings are recorded in NOTES.md; fixes go to the owning thread's paths with the owner thread's agreement, or are listed for Cas.

---

## 15. Open questions

1. **The pilot pub's TV.** Cas reports a modern smart TV with a streaming or casting device attached (2026-11-24), so either can show the display. The make and model of both (or the browser version in the TV's settings) confirm they meet the display baseline (1.2, 3.3) and decide which setups are tested there before `v1.0.0`. Cas to confirm later.
2. **"Hide answers" switch on the console (1.1).** Decided (Cas, 2026-11-24): yes, in v1. B5 adds it on the console only (H-08); no protocol change.
3. **Round win when everyone scores 0 (8.3).** This spec says such a round has no winner. Cas to confirm.
4. **Fallback display for older TVs (Later).** The display supports modern browsers only (1.2). If users report TVs below the baseline after launch, a vanilla, classic-script fallback display page could be added, chosen by the same check that B6 adds. Not planned for `v1.0.0`; Cas decides if it is needed.
