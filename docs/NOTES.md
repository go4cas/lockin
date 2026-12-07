# Lock-In: decisions and findings

Decisions from the Interview thread (and findings from later threads). Each entry says what was decided, why, and what it affects. Nothing here overrides REQUIREMENTS.md or TECH-SPEC.md once those exist; later threads update this file when a decision changes.

## Interview decisions

### 1. Who hosts (2026-11-23)

- **Host is non-technical pub staff by default.** Anything the host touches must be usable without tech knowledge. Cas may host, but design for staff.
- **Starting Lock-In is double-click.** No terminal, no config editing on the night. Affects Architecture (local-mode launch, first-run setup) and Release (run sheet).
- **Host reads questions aloud and the TV shows them too.** The TV is not a substitute for the host's voice, and the host console needs the question text (and the answer) in front of the host.
- **Marking happens both ways:** the host can mark during the round (between questions) or at the end of a round. Neither model is the only one; the console must support both.

### 2. Shape of a night (2026-11-23)

- **Team count, rounds, questions per round and quiz length are all configurable** by the quizmaster per quiz. Nothing is hard-coded.
- **Halftime placement follows from the number of rounds** (the quizmaster sets it; no fixed rule).
- **Lock timing is a config option: per question or per round.** Per question: each question has its own timer and locks on its own. Per round: answers stay open across the round and lock together at the end, like collecting paper sheets. Affects the "answers locked" moment (once per question vs once per round), reveal flow and the WS protocol.
- **Pilot pub sizing:** a typical night is about 6 teams of 4 people.
- **Default quiz: 6 rounds of 5 questions** (30 questions), configurable. Since 2026-11-27 the venue sets these in Venue settings, Quiz defaults (UI-33). Halftime defaults to after round 3 (assumption, not stated by Cas).
- **Design target (assumption, proposed by the interviewer, not contested):** layouts and load tests aim for up to 20 teams, with the app still working at 30. The TV leaderboard must stay readable at 20 teams.

### 3. The TV (2026-11-23)

- **Support at least smart-TV browsers and casting** as ways to get the TV display on screen. HDMI from a laptop is assumed to work anyway since it is just a browser.
- **The TV is shared.** Assume most pubs use the TV for streaming, ads ("spots") and music, so the quiz takes over the TV for the night and hands it back; it is not a dedicated quiz screen.
- **Host location: support both** the host laptop driving the TV and the host on a separate device, **but analyse before designing**. Architecture should compare the setups before Design commits to one console layout.
- **Do not assume the pub has speakers.** When the quizmaster creates a music or video round, the app shows a message telling them the round needs sound in the room.

Findings to carry forward (interviewer's notes, not decisions):
- Smart-TV browsers are often old engines with weak font, CSS and audio support and fussy remote-control input. The TV view should rely on basic CSS and must not need any interaction after it opens.
- Tab casting usually needs desktop Chrome and adds lag; a Fire stick does not cast a browser tab. The "answers locked" moment must look right with a second or two of lag on the TV.
- A smart TV or cast receiver must reach the Lock-In server, so it has the same network question as the phones (topic 4).

### 4. Network: local or hosted (2026-11-23)

- **The pilot runs in hosted mode** (VPS behind Cloudflare).
- **Pilot pub:** guest Wi-Fi with a password; good mobile signal inside.
- **"Local first" means the client devices, not local mode.** A client (team phone at least) keeps working when its connection to the server breaks and syncs when it comes back. Hosted is still the pilot mode; local mode stays in the one binary for venues that can use it.
- **Local-first clients are not MVP.** They are a Later feature. For Later, the interviewer's proposed rule (not yet agreed): the phone queues answers offline, the server accepts a late-synced answer only before that question or round is revealed, and the host sees it flagged "synced late" to accept or reject. Reason: a phone's clock cannot prove when an answer was typed, so an unflagged late answer invites Googling.
- **MVP behaviour (interviewer's default, stated to Cas):** the lock is strict and server-side; an answer counts only if it reached the server before the lock. A phone that loses its connection shows a clear "offline, reconnecting" state, and on reconnect the team gets back its identity, answers and score (the brief's "rejoin without losing score" core feature). TV and host console show "reconnecting" and resume where they left off.

How the devices connect (explained to Cas): no device talks to another device directly. Phones, TV and host console each talk only to the Lock-In server.
- Hosted: every device needs internet to reach the VPS. Guest isolation on the Wi-Fi does not matter. If the pub's internet drops, phones on mobile data carry on; the host laptop and TV (on pub Wi-Fi) lose the server until they reconnect.
- Local: the server is the host's laptop, so phones and TV must reach the laptop across the pub's Wi-Fi. No internet needed, but guest isolation (common on guest networks) blocks it outright, and phones on mobile data cannot reach it.

### 5. League, prizes and seasons (2026-11-23)

- **Two milestones, not one.** Cas distinguishes the **pilot** (first nights at the one pub) from the **product launch**. League, weekly standings and hall of fame are not needed for the pilot but are needed before launch. Requirements should make clear whether "MVP" means pilot or launch (see open questions).
- **Prizes:** an optional space to show the night's prizes (for example on the TV in the lobby, at halftime and at the winner moment). The app does not manage or award prizes; the host announces them.
- **Keep event history from day 1.** Every night's teams, scores and results are stored from the first pilot night, so a later league or hall of fame has real data. Affects the data model from B0 onward even though no league screens exist yet.
- **Reusing teams and members across nights is a bonus** (nice to have, not pilot).

### 6. The questions (2026-11-23)

- **A regular quizmaster (QM) writes the questions, a couple of days ahead.**
- **They are written on paper today.** So the QM types every question into Lock-In: the quiz builder must be a friendly screen a non-technical QM can use, not hand-edited Markdown or JSON. Plain files can still be the stored format, written by the builder. Import from other formats is not a pilot need.
- **No editing questions on the night.** Instead, a spelling and grammar check in the builder is a wanted feature, so mistakes are caught before the night.
- **Acceptable alternatives for typed answers are added by the QM while marking**, not listed up front. Interviewer's note: once the QM accepts an answer, the same (or fuzzily same) answer from other teams on that question should be accepted too, so the QM marks each distinct answer once.
- **AI help is wanted (interviewer suggests Later):** generating questions, and a new idea, checking the accuracy of the QM's questions and answers. The brief already lists an optional AI generator with host review. Points for Requirements/Architecture: it needs internet and an API key (a secret, so never in the repo), and it must stay optional so local mode and offline nights work without it.

### 7. Scoring and the joker (2026-11-23)

- **1 point per question.** A bonus question worth more is an idea for later.
- **No negative marking** (a wrong answer scores 0) and **speed never affects score**.
- **Joker is played before a round starts** and cannot be changed once the round begins. It can be played on the final round. Points in that round count double.
- **Ties need sudden death.** Cas's idea: one question at a time, repeated until one tied team gets it right and the other does not. Interviewer's note: "first right" can go many rounds if both teams keep getting questions right or wrong, so the QM needs a stock of tiebreak questions; a closest-number question settles it in one go and matches the brief's "closest-guess tiebreaker". Cas chose **right/wrong sudden death**: tied teams answer one question; if exactly one is right, it wins; otherwise ask another. **The QM sets the maximum number of sudden-death questions; still tied after that, the teams share the position.**
- **Sudden death gets its own branding** (Cas). Design should treat it as a key moment alongside join, locked, reveal, leaderboard, halftime and winner, with its own look and copy. Finding: the `tiebreak` copy pool includes "Closest guess wins. No pressure.", which no longer fits right/wrong sudden death; the copy review should fix it and consider a dedicated sudden-death pool.
- **Tie rule for positions:** if teams are level on points, the team with more round wins ranks higher; if still level, they share the position. Interviewer's note: "round win" needs defining (suggest: highest score in that round, joker included, shared top scores count as a win for each).
- **Configurable (both):** whether sudden death applies to first place only or to other places too, and whether a closest-number question scores the closest team only or every team within a range.

### 8. Joining and team names (2026-11-23)

- **No name approval or rude-word filter.** The QM can rename a team from the console.
- **A second phone joining an existing team** either joins as a viewer or gets a "this team already has a phone" message; **configurable**. Default to be set by Requirements (interviewer suggests viewer, since teammates will want to see the question).
- **Replacing a team's phone:** the team's phone shows a short rejoin code, and the host can also move a team to a new phone from the console. The team keeps its name, answers and score.
- **No late joining.** The night has explicit **Quiz Start** and **Quiz End** events. Joining is open before Quiz Start and closed after it (rejoining an existing team still works). Quiz End closes the night and is the point where results are saved to history (topic 5).

### 9. Open source and venue branding (2026-11-23)

- **The `lockin` repo is already public** (the brief says it "starts private"; that is out of date). Everything committed here is public from now on, so the no-secrets, no-venue-data rule applies to every commit, including these notes.
- **Release path:** build and test in the public repo up to `v1.0.0`, then take it to the pilot pub. So the pilot runs `v1.0.0`.
- **A private, branded pilot repo exists.** Interviewer's recommendation (pending Cas's agreement): do not fork the code for the pilot. Treat a venue's branding as data: uploaded through the host's settings screen, stored on the server's data folder as plain files, and covered by backups. A private repo is then only useful, if at all, for the venue's own data (theme files, quiz packs, deploy settings), never a copy of the code. This keeps one codebase and avoids a fork that drifts.
- **Venue themes are made by non-technical people** (pub staff, designers). So branding needs a settings screen (name, logo, colours, fonts, TV background, copy lines) rather than hand-editing a theme file. The theme file stays the stored format, and can be exported and imported.
- **The pilot pub uses its own branding**, with the small "Powered by Lock-In" credit.
- **Licence: decide later** (Cas, 2026-11-23). **Decided 2026-11-24: AGPL-3.0** (Cas agreed the recommendation below; `LICENSE` added with audit Batch 3).

#### Licence recommendation

What matters here: Lock-In is a server app that venues self-host or that someone could run as a paid hosted service; it has no runtime dependencies, so there are no licence-compatibility constraints; and venues' own themes and quiz packs are data, not code, so no licence touches them.

- **AGPL-3.0 (recommended).** Free for any pub to run, modified or not. Anyone who runs a *modified* version as a service for others must publish their changes. Stops a company taking Lock-In, improving it in private and selling it as a closed hosted service. Cas, as copyright holder, can still run a paid hosted version. Cost: some companies avoid AGPL code, and if Cas ever wants to sell other licences, outside contributions need a contributor agreement.
- **MIT or Apache-2.0.** Anyone can do anything, including a closed paid service built on it. Most adoption and least friction; Apache-2.0 adds a patent grant. Choose this if wide reuse matters more than keeping improvements open.
- **MPL-2.0.** A middle ground: changes to Lock-In's own files must be shared when distributed, but the network-service loophole stays open, so it does not stop a closed hosted service.

## Requirements decisions (2026-11-23)

- **MVP means the pilot** (`v1.0.0`). Ranks are MVP, Launch (needed before the public launch), Later and Won't (Cas chose this on the Requirements thread).
- **Cas added:** more answer types (free text, multiple choice, number, closest number, date or time); image, sound and video questions; the AI question generator and AI verifier; QM moderation of equivalent free-text answers ("JFK" for "John F Kennedy"); a configurable pre-quiz holding page (countdown, registered teams, a guide to adding Lock-In to the phone's home screen, a brand animation); prizes on TV and phones.
- **Ranking:** image questions, the new answer types, moderation, the holding page, the home-screen (PWA) install and prizes on phones are MVP. Sound and video questions and both AI features are Launch (Cas confirmed), because sound needs speakers (topic 3) and AI needs internet and an API key (topic 6).
- **Proposed by Requirements, confirmed by Cas:** host login, removing a team, pausing or extending the timer, copy-pool editing and theme export moved to Launch, browser spellcheck for the pilot with grammar check Later, and the defaults table in REQUIREMENTS.md.

- **Changes on review (Cas, 2026-11-23):** the joker is off by default; one phone per team with no viewer mode (a second phone gets a "this team already has a phone" message), replacing the configurable choice in topic 8; ties are two named steps, the **tie breaker** (most round wins, automatic) and then **sudden death**.

## Architecture decisions and findings (2026-11-23)

Full detail in [TECH-SPEC.md](TECH-SPEC.md).

- **Host setup (N3, settled by Architecture):** the pilot's recommended setup is one laptop on HDMI with the TV as an extended display, plus an optional tablet or phone for the host. The console is designed laptop-first (1280 px) and must work on a tablet (768 px); it assumes it is never shown on the TV, and has an "Open TV screen" button. Several host devices can be signed in at once.
- **TV support (T-01):** tested before `v1.0.0`: laptop over HDMI, Chrome "Cast tab" to a Chromecast or Google TV, and the pilot pub's own TV browser. Targeted but untested: Samsung Tizen 2018+, LG webOS 4+, Android TV, Fire TV Silk, AirPlay or Miracast extension. TV code follows a Chromium 56 / Safari 11 baseline (no CSS grid, no flex `gap`, no `?.`, classic scripts), enforced by a test.
- **Server restart (S-05):** confirmed at low cost. Every change is written to SQLite before it is acknowledged.
- **Theme file:** stores Design's branding inputs (name, logo, four colours, two fonts, TV background, copy overrides); the server expands them into `--brand-*` CSS properties, agreed with Design.
- **Full views over the WebSocket:** the server sends each client its whole view after every change, which makes reconnecting simple and keeps answers off the TV and other teams' phones.

- **Local mode moved to Later (Cas, 2026-11-23).** Hosted only for the pilot and the launch; local mode must not hold up the launch. Reasons: install friction for non-technical hosts (unsigned-app warnings on macOS and Windows unless paid signing, firewall prompts), guest Wi-Fi isolation and phones on mobile data cannot reach a laptop, home-screen install needs HTTPS, and Windows and Mac builds to test. Lock-In stays one binary (Linux x64), so local mode can be added later without a redesign (TECH-SPEC 4.8). REQUIREMENTS S-01 is now hosted only; S-02 is Later.
- **Hosting:** stay on a VPS behind a Cloudflare tunnel rather than Cloudflare Workers and Durable Objects (discussed with Cas): Workers would be a stack change, move quizzes and themes out of plain files, and make self-hosting harder.

Findings:
- **Home-screen install needs HTTPS.** Hosted mode has it through Cloudflare.
- **Round win with all-zero scores:** the spec says such a round has no winner (Cas to confirm).

## Design findings and decisions (2026-11-23)

From the Design thread; detail and evidence in [docs/design/](design/README.md).

- **Chalkboard is the default theme, adjusted.** Its colours pass contrast on the TV (chalk on blackboard 14.7:1), but chalk-coloured text on coral or teal fails (2.1:1, 1.8:1), so labels on filled colours are dark. Surfaces are now derived from background and text, so a venue only picks four colours.
- **Fonts:** a textured chalk font loses about half its contrast at the back of the room (simulation in docs/design/img/test-font-distance.png). Default display font is Caveat Brush (solid brush strokes), used only for moment titles and host-voice lines. Body font is Atkinson Hyperlegible (made for legibility; distinct I/l/1). Both are bundled (OFL), so screens never depend on an outside font service.
- **TV sizes come from viewing distance.** Everything a team must read is comfortable to about 5 to 6 m on a 55" TV, and the timer, lock and room code to 10 m or more. Long picture questions are the weakest case, covered by the host reading aloud and the phone showing the question.
- **TV CSS baseline** (with Architecture): Chromium 56 / Safari 11. No grid, flex gap, clamp() or color-mix() on the TV; a test checks it. Content stays inside a 5% overscan-safe area.
- **Team colours:** 8, cycled by join order. Some pairs merge for colour-blind viewers, so a team is always its colour dot plus its name.
- **Venue branding:** the branding screen sets name, logo, four colours, two fonts and the TV background; the server derives the rest (docs/design/branding.md). Low-contrast or light choices get plain-word warnings but can be saved (H-16).
- **Sudden death is branded "Deadlock"**, with "Sudden death" always on screen too, in a fixed black-and-ember look that ignores the venue theme. Cas confirmed the name (2026-11-23).
- **Logo changed (Cas, 2026-11-23):** the question-mark shackle could read as a bent padlock, so the mark is now a normal closed padlock with a "?" cut into the body, its dot as the keyhole (assets/logo/).
- **Copy pools:** `tiebreak` split into `tie_breaker` and `sudden_death`; added `sudden_death_again`, `sudden_death_won`, `sudden_death_shared` and `winner_shared`; two lines fixed. `no_answer` has no screen in `v1.0.0`. Placement rules in docs/design/copy-review.md.
- **Mirrored HDMI risk:** if the host laptop mirrors its screen to the TV, the room sees the answers. The console has a "Hide answers on this screen" switch; the release run sheet should tell hosts to use an extended display.

## B0 foundation: findings (2026-11-23)

Built against TECH-SPEC as changed by PR 5 (hosted only). None of these change a contract type; they are details the spec left open, recorded so later threads find them.

- **How modules plug in.** `src/server/app.ts` builds the `App` every module's `register(app)` receives: `route()`, `ws` (the socket hub), `auth`, `db`, `clock`, `files`, `onStart`/`onStop`, and `services`. `createApp()` calls every module's `register`, and `main.ts` (the CLI) only calls `startServer()`, so no build thread edits either file. The spec put the `register` calls in `main.ts`; they moved one file down so tests can start a server without the CLI.
- **Cross-module services.** `app.services` holds `rules` (B2), `copyPicker` (B4) and `quizStore.saveAcceptedAnswer` (B3). Each module sets its own entry in `register` and reads others' only when it needs them, so register order does not matter.
- **The engine's hooks into the socket hub (B1).** `app.ws.setCommandHandler`, `setViewProvider`, `setTeamTokenResolver`, `onConnect`, `onDisconnect`, `connections(role)`, `sendState`, `broadcastState`. The hub already enforces roles: a TV can send no command, a team only `team.join`, `team.rejoin`, `joker.play` and `answer.submit`, a host every other command (not the team ones), and a host command re-checks the session.
- **Setup code file.** The setup code lives in `<dataDir>/setup-code` (mode 0600), so `lockin setup-code`, a separate process, prints the code the running server checks. It is made at start if missing, removed when the password is set, and renewed by `lockin reset-password`. It is not in the 5.1 layout and is git-ignored.
- **The data folder cannot come from `config.json`**, because that file lives inside it. Flag, `LOCKIN_DATA`, then `./lockin-data`.
- **Secure cookie.** Left off only when the public URL is plain `http://` on localhost or 127.0.0.1 (development); on any other address it is on.
- **HTTP error codes for auth** (the spec names none): `already_set`, `setup_needed`, `bad_setup_code`, `weak_password`, `bad_password`, `too_many_tries` (429), `signed_out` (401), `forbidden_origin` (403). A wrong setup code counts towards the same 5-a-minute limit as a wrong password.
- **Additions to `src/shared/`** (new exports, no changed types): `PHASES`, `COMMAND_NAMES`, `TEAM_COMMANDS`, `View`, `Flash` (typed from the prose in 10.4), `emptyLines()`, `DEFAULT_QUIZ_SETTINGS`, `defaultTheme()`, `defaultVenue()`, `HOLDING_PANELS`, `BUNDLED_FONTS`. `validateQuiz(json, { folderId?, mediaExists? })` takes an optional second argument for the folder-name and image checks; `validateTheme` and `validateVenue` return `{ ok: true, value } | { ok: false, problems }`. Missing settings, theme fields and venue fields take their defaults; wrong values are problems.
- **Spec gap for B1:** `EngineState.lines` in 7.5 uses a `Line` type that is not defined anywhere. B1 owns that file and should define it (probably `string`).
- **`ws-client.js` behaviour the spec did not fix:** reconnecting stops after `bye` with `moved`, `removed`, `signed_out` or `protocol`, and carries on after `night_closed`. A new `welcome` resets `seq` ordering, so a restarted server's first state always renders. When the page URL has `?fixture=`, it is passed on to `/ws` for the fixture server.
- **Design files served by B0:** `/static/shared/tokens.css` is `assets/tokens.css`; `/static/fonts/<id>.woff2` is `assets/fonts/<id>-400.woff2` (Design's files carry a weight, the spec names fonts by id), and other files in `assets/fonts/` by their own names; `/static/logo/<file>` is `assets/logo/`. The theme validator follows `branding.md`: any bundled font can be the display font, only `atkinson-hyperlegible` the body font. Host pages link `/theme.css`, which answers 404 until B4, so browsers log a harmless stylesheet warning until then.

## Rename: "TV" is now "Display" (2026-11-24)

- **Cas approved renaming the TV screen to "Display"** in docs and code, merged B0 contracts included. The screen may be a smart TV, a cast tab, a projector or a laptop's second screen, so "Display" names the role, not the hardware.
- **Contract changes:** WebSocket role `"tv"` is now `"display"`; `TvView` is `DisplayView`; the theme field `tvBackground` is `displayBackground`; the page is `GET /display` from `public/display/`, its QR code is `/qr/display.svg`, and `GET /api/server` returns `displayUrl`. Tokens `--tv-*` are `--display-*` and `--brand-tv-*` are `--brand-display-*`. Fixtures live in `tests/fixtures/views/display/`, and the wireframe is `docs/design/wireframes/display.html`. Version numbers (`protocol: 1`, `lockin.theme/1`) are unchanged, since nothing has shipped.
- **Kept as they are:** requirement IDs (`T-01` and so on), so references don't break. "TV" stays where it means the hardware (smart-TV browsers, old TVs, "55-inch TV", Fire TV) and in copy that teams read ("Eyes on the TV", "Watch the TV.", "On the TV if you need it."), because that is what people in a pub call it. The brief and the dated notes above are records, so they still say "TV".
- **Watch for:** "display" is also the typography word for the headline font (`--font-display`, `fonts.display`, the `.display` class). The two don't clash in code, but prose that says "the display font" means the headline font.

## Front-end: ArrowJS and modern displays (2026-11-24)

- **Cas approved ArrowJS core for every page** (host console, display and phones) instead of vanilla JS only. Reason: reactive templates keep typed answers, focus and open dialogs when a new view arrives, keyed lists make the leaderboard re-order easy, and the builder and branding pages get simpler state. It is a stack change and changes the merged TECH-SPEC contracts 3.1 to 3.3, 12.4 and 14.2.
- **Quiver is not used.** Cas's own router and app layer for Arrow needs the Navigation API (Safari 26.2+), which misses the previous iOS Safari that P-01 promises, and Lock-In's pages are routed by the server anyway.
- **Vendored, not a package.** `@arrow-js/core` 1.0.6 (MIT) is copied unchanged into `public/vendor/arrow/`, with its licence, source tarball integrity and SHA-256 per file in `vendor.json`; a test fails if a file changes. No CDN (Arrow's docs only show an unpinned esm.sh import), no npm dependency, no import map. `package.json` still has no `dependencies`.
- **Modern displays only.** The display baseline moves from Chromium 56 / Safari 11 to Chromium 86 / Safari 14 (roughly smart TVs from 2022 onwards). Arrow cannot meet the old baseline: even its classic-script build uses `?.`, `??`, `replaceChildren` and `queueMicrotask`. Older TVs use a laptop over HDMI or a Chromecast, and the display page tells them so (B6). A vanilla fallback display is Later, only if users report problems (TECH-SPEC 15.4). Cas: "start off with only support for newer displays ... we can circle back".
- **Checked before deciding:** the scanner in `tests/helpers/baseline.ts` was updated to the new baseline, and the vendored Arrow files pass it. Arrow renders `${}` values as text nodes and attribute values, and only uses `innerHTML` on the developer's static template strings, so the security rule (12.4) is reworded rather than weakened; a new test bans HTML sinks in our own page code. Arrow has no `eval`, so the CSP is unchanged.
- **Risks accepted:** Arrow spent about five years in alpha before 1.0 (2026-03-20), has one main author, and had no release after 1.0.6 (2026-04-01). Being vendored, it keeps working if upstream stops; updating it is a contract change.
- **B0 code:** `public/shared/` behaviour is unchanged. Its classic scripts are loaded before each page's Arrow module and only their header comments changed. Two small B0 edits were needed: `src/server/static.ts` serves `.mjs` as `text/javascript` (module scripts require it), and `tsconfig.json` maps `/vendor/*` so Arrow imports type-check.

## B6 display: findings (2026-11-24)

Built against the B0 fixtures (`public/display/`, `src/server/display/`, `tests/display/`). Choices made where the contract or design left a gap, so a later thread knows they were deliberate:

- **`GET /display` lives in a small B6 module**, `src/server/display/index.ts`, plus one `register` line in `src/server/app.ts` (a B0 file). Cas approved the same pattern for B7's phone routes on 2026-11-24, and the coordinator confirmed it covers `/display`. The page is read through `app.files`, so the B8 binary serves it too.
- **Winner, then final standings: a venue setting (Cas, 2026-11-24).** Design has the screens at Quiz End "each held until the host moves on", but `ended` had no host command between them. Cas chose a setting: `venue.json` `afterWinner` is `{ mode: "timer", seconds: 15 }` by default (5 to 120 s), or `mode: "host"` to wait for the host. New host command `final.show` (allowed in `ended` until the standings show; in timer mode it skips the wait). The engine sets `DisplayView.final.standingsAt` (and `HostView.finalStandingsAt`, for B5's "standings in 12 s" hint) at Quiz End and on `final.show`, and re-sends views when a timer passes; the display compares it with server time. The setting is on the branding page's Holding page tab. Names agreed with B5, which adds the Next button in `public/host/run/`. **Contract and other modules' files touched (approved by Cas):** `src/shared/formats.ts`, `src/shared/protocol.ts` (B0), `src/server/night/{engine,state,views}.ts` (B1), `public/host/brand/brand.js` and `tests/branding/routes.test.ts` (B4), `src/server/ws.ts` (B0, the empty host view), the view fixtures, and TECH-SPEC 5.4, 7.2, 10.3.
- **Reveal: question first, answer after 1.2 s.** `RevealItem` carries both, and `reveal.next` moves to the next question, so the answer fades in on its own shortly after each question appears.
- **Leaderboard movement arrows (Cas, 2026-11-24).** Each `Standings.rows[]` row has `prevPosition: number | null`: the position after the round before, without sudden death, null after the first round (contract change in `protocol.ts`, filled in B1's `views.ts`). The display shows ▲n (green), ▼n (muted, as wrong answers are) or "–" between the round score and the total, on the leaderboard and halftime, not on the final standings (as Design). B5 was told about the field for the console.
- **Movement arrows on phones (2026-11-30).** No contract change: `TeamView.standings` already carries `prevPosition`. The score screen (after each round) shows the team's own move under its place ("▲ Up 2 places since last round", "▼ Down 1 place…" muted, "– Same place as last round"); the halftime list shows ▲n/▼n/– on every row, as the display does. Nothing after the first round, and nothing on the final standings. Helper `movement()` in `public/phone/logic.mjs`.
- **Sudden-death question shows "2 of 3 answered", not each team's "Answered / Thinking".** `SuddenDeathPublic` has only the count. The result shows each tied team as right or wrong, but not what they answered (the view does not carry their answers).
- **Venue logo and tagline: put into the page, not the view (Cas, 2026-11-24).** `DisplayView` has no logo or tagline, so `GET /display` fills two `<meta>` tags: the theme's logo URL (`/theme/assets/...`, B4's route) and a random line from the `taglines` copy pool. The header and waiting screen use the logo (the Lock-In mark when there is none). The page reloads itself when `venue.themeVersion` changes: at once in a calm phase (idle, lobby, halftime, ended), otherwise at the next phase change. No contract change. B8's binary test now ignores the tagline line when comparing `/display` with the source (it is random on every load). Cas will review the look once there is a release.
- **Bottom-up reveal and holding-page rotation are timed on the display.** Rows arrive every 0.9 s; with 21 to 30 teams, places 21 to 30 show first, hold 5 s, then the top 20. A display that reconnects mid-leaderboard shows the full table without replaying it. Holding-page panels change every 12 s from server time, so two displays show the same panel.
- **The padlock moment** plays when `lockedMoment` is under 5 s old by server time (so a display up to 2 s late still plays it); a display that connects later shows it already shut.
- **Leaderboard re-order animates on the same nodes.** Rows are one keyed list (a grid fills two columns), and a changed score slides rows to their new places (checked by sending a re-ordered view to a running page: same DOM nodes, rows moved).
- **Browser check:** `check.js` (ES5) tests for ES modules and `Element.prototype.replaceChildren`; if either is missing it shows "This TV's browser is too old for Lock-In" with the fix and the address, and the Arrow module does not start.
- **`/media/q/*` (B1) is not on main yet**, so the picture question has no image on the real server until B1 lands. `tests/display/screenshots.cjs` answers it with a placeholder (and `/vendor/*`, `/qr/join.svg` for the fixture server, which does not serve them).
- **ArrowJS 1.0.6 bug found:** a keyed list whose rows contain their own `${() => ...}` slots can leave watchers alive after the rows are recycled; a later change then throws `expressionPool[effect] is not a function` and Arrow stops updating every slot queued after it (the screen freezes). It showed up only after a whole night of screen changes (leaderboard, halftime, then a 30-team leaderboard). Fixes in the display: list rows hold plain values (the list slot re-renders them), a change of phase unmounts the old screen before drawing the new one, and as a safety net any uncaught error remounts the display from the last view. Other Arrow pages with keyed lists (B5, B7) should check for the same thing. **Second pitfall (UI-82, 2026-12-07):** a template returned from a `${() => ...}` slot must not start with its own `${() => ...}` slot: when the outer slot swaps it, the old nodes stay in the page. Give such a branch one root element. Checked with `tests/display/stress.cjs`: 400 random view changes 0 to 30 ms apart (questions, options, pictures and standings shuffled), six seeds, 0 page errors, and the right screen after each run; plus a 25-step whole night with no errors.
- **Second ArrowJS 1.0.6 pitfall (found 2026-11-24, after the PR opened):** a slot that is not a function (`${x}`) and first holds text is updated in place when its template is reused, and if it later gets a template, Arrow prints the template's source (`(el) => renderTemplate(template, el)`). The header strip did this on every screen change, and the tick on a reused reveal option could too. Fixes: the strip is one fixed template of plain text parts (`a <b>b</b> c <b>d</b> e` plus a keyed pips list in its own slot); rows and options always render their optional parts (JOKER, tie-break badge, tick) and hide them with the `off` class; `tick` is a fresh template each time. The stress run and the screenshot tool now fail if `=>` or `renderTemplate` shows on screen. Rule for B5 and B7: never let a static `${...}` switch between text and a template; use `${() => ...}` or keep it plain values.
- **Spec tidy-up for later:** TECH-SPEC 3.3 still has the old Chromium 56 / Safari 11 table rows after section 3.4 (a leftover of PR #8).

## B1 night engine: findings (2026-11-24)

Built to TECH-SPEC 7, 8 (applying), 9 (media and history), 10 and 11 with no contract type changed. These are details the spec left open, decided in `src/server/night/` and pinned by tests in `tests/night/`.

- **Files.** `state.ts` (EngineState, `Line = string`, closing the B0 spec gap), `engine.ts` (commands, timer, marking, sudden death, Quiz End), `views.ts` (host, display and team views), `store.ts` (SQLite write-through and history queries), `scheduler.ts` (Clock-driven scheduler; tests call `runDue()` on fake time), `sources.ts` (quiz, venue and theme reads), `quiz.ts` (snapshot helpers), `index.ts` (hub wiring and routes). `engines.get(app)` gives tests the engine and scheduler.
- **Write-through.** Each command runs on the in-memory model, then writes the state row and every changed team, answer, sudden-death, mark-change and result row in one transaction before views and the ack go out. If the command fails or the write throws, memory goes back to a copy taken before the command.
- **Views go out before the ack** on the commanding connection, so a button re-enables with the new view already drawn. Answer submissions send the submitting phone its view at once and everyone else within 100 ms (one coalesced broadcast, not one timer per connection). Presence changes (a phone connects or drops) bump `seq` in memory and resend only host views.
- **Cross-module services.** Rules come from `app.services.rules` and copy from `app.services.copyPicker`, looked up on use. Without rules, `night.open` fails with `server_error`; without a copy picker, screens show no line. Restart recovery that needs rules and finds none waits and finishes on the next command or view. Accepted answers go to `app.services.quizStore.saveAcceptedAnswer` after the commit; until B3 merges they stay in the night's snapshot only (logged).
- **Quiz and venue reads.** The engine reads `quizzes/<id>/quiz.json` itself (read-only, `validateQuiz` with the folder and media checks), so it works before B3. Venue name, theme version and venue defaults come from B4's `branding(app)` store (falling back to reading `theme/theme.json` and `venue.json` if that export is ever missing); theme saves call `onThemeChange`, which sends every screen a fresh view with the new `themeVersion`.
- **Lines.** One line per slot, cleared when the phase moves on (for example `locked` clears at the next question). `round` and `question` both get the `round_start` line at round_intro; `question` clears when the first question shows (per-round mode) or each question shows (per-question mode), and gets `last_seconds` at `locksAt - 10 s`. `locked` uses `all_locked` with `{n}` when every team answered. Leaderboard lines use `leaderboardLine(before, after)` with standings without sudden-death outcomes; `{team}` is the new leader(s) for `lead_change` and `tie_breaker`, the biggest climber with `{n}` places for `big_climb`. `{pub}` is always the venue name.
- **Flashes.** `team_joined` and `joker_played` live in `state.flash`. `no_answer` flashes are kept per team in memory only (not persisted, they last 6 s), because one `flash` field cannot hold one per team. Views drop a flash older than 6 s.
- **Errors chosen where the spec named none.** Joining after Quiz Start is `joining_closed`; a name already in the night is `team_has_phone` on join and `name_taken` on rename; a phone already in a team joining again is `bad_args`. A shown-then-locked question, or a timer past `locksAt`, is `too_late`; a question not shown or not current is `question_closed`. A team outside sudden death answering it is `not_allowed`. `quiz.end` without `early` outside the natural end is `wrong_phase`. Team names are 1 to 30 characters (REQUIREMENTS), spaces collapsed.
- **Removed teams.** A removed team's `name_key` gets `#<teamId>` appended, so its name can be used again (`name_key` is unique per night in 6.2).
- **Move codes and rejoin tries** are kept in memory: a restart drops unused move codes (they last 10 minutes anyway) and resets the 5-a-minute count.
- **Sudden death.** Outcomes are replayed from the `sudden_deaths` rows in the order B2 documents (winner, still-tied teams, later drop-outs above earlier ones; the maximum reached gives one shared group first). After a position is decided, `sd.ask` moves on to the next position `suddenDeathNeeded` returns (scope `all`), so the host never goes back to the leaderboard. `sd.start` needs at least one sudden-death question in the quiz.
- **Quiz End.** Open questions are locked and auto-marked first. An early end ranks the rounds played so far. `last_place` is only set when the last position is not 1st.
- **Group keys.** Typed answers group by `rules.normalise(text)`; other types use `choice:<i>`, `number:<v>` or `datetime:<v>`, which is what `mark.group` takes as `key`.
- **History.** `GET /api/history/:nightId` follows the shape agreed with B5 and Cas (open night included, live standings for it); B5 adds the `HistoryDetail` type to `protocol.ts`, and B1 defines a matching local type until then. Sudden-death questions that were asked are included (Cas, 2026-11-24): they come last in `rounds` as `{ index: -1, title: "Deadlock" }` (shape agreed with B5), numbered 1.. across the night in the order asked, and their answers are in `answers`.
- **`tests/server/ws.test.ts`** (B0) had a test named "until B1 lands, every allowed command answers wrong_phase"; it now checks that a command needing a night answers `wrong_phase` with no night open.

## B4 branding, venue settings and copy: findings (2026-11-24)

- **One colour maths, three copies, one test.** Design's `docs/design/tools/derive.ts` is the reference. The branding page uses a plain-JS copy, `public/host/brand/derive.js`, and the server uses `src/server/branding/derive.ts`. The server cannot import the page's file: B8's binary embeds everything under `public/` as raw files, and `bun build --compile` then refuses to import one of them as a module. `tests/branding/derive.test.ts` checks all three give the same tokens and checks for 507 inputs.
- **How other modules use B4.** `branding(app)` from `src/server/branding/index.ts` gives `theme()`, `themeVersion()`, `venueName()`, `venue()` and `onThemeChange(fn)`. The copy picker is `app.services.copyPicker` as planned. B4 does not push new views when the theme is saved, because view `seq` belongs to B1: **B1 should call `onThemeChange` and broadcast**, so pages see the new `venue.themeVersion` and reload `/theme.css` straight away rather than on the next state change. `venue.name` in views is a string, and `venueName()` is null without a name; B1 decides what to send then (probably "").
- **Files are read on change.** The stores check `theme.json` and `venue.json` modification times on each read, so a theme copied in by hand is used without a restart (S-09). A file that fails validation is logged, the defaults are used, the console gets the problems in `GET /api/theme` (`problems`, an extra field), and the file is left alone until the host saves.
- **Copy pools.** `assets/copy.en.json` is read through `app.files` (B8's rule), so the binary uses its embedded copy. Every array in the file is a pool named by its key (`voice.lobby` is `lobby`; the 12 `taglines` are pool `taglines`). `{pub}` defaults to the venue name when the engine does not pass one. A line with a placeholder the picker does not know is skipped rather than shown with braces.
- **Choices the spec left open:** `/api/theme/preview.css` is scoped to `.lockin-preview` and names uploaded fonts "Lock-In Preview Display/Body", so the preview never restyles the console; uploaded fonts in the real theme are "Lock-In Venue Display/Body". Uploads are named `<kind>-<10 hex of SHA-256>.<ext>`, so the same file gives the same name. A theme that names an asset that is not on disk is refused. Venue prizes are saved in place order, and two prizes for one place are refused. The holding page panels can be reordered as well as switched off (5.4 says they show in order).
- **Checked against B3's Arrow pitfalls (2026-11-24).** Every template a `${() => ...}` slot returns now has one wrapper element (two did not: the picture-background and uploaded-body-font branches). Lists that change (panels, prizes, warnings, preview prizes) are keyed, because an unkeyed or same-shape template kept its first text. A browser run switching tabs, font and background modes repeatedly, uploading, and adding, editing and removing prizes logged no errors.
- **Not done here:** old uploaded files are never deleted (they are small and content-named; clean-up could come with theme export, H-22). The PWA icon from the logo and the manifest are B7. The wireframe's "Host password" tab on Venue settings is **not in `v1.0.0`** (coordinator, asked by Cas, 2026-11-24): S-03 does not ask for a password change in the console, and `lockin reset-password` (B0) covers a forgotten one. A change-password option in the console is Later.
- **Found while building:** (1) `/vendor/*` has no server route on main yet, so every Arrow page, this one included, fails to load Arrow in a real browser until B3's route lands; screenshots here were taken with a local, uncommitted route. (2) Host pages load `/theme.css` (B0), so the console itself takes the venue's colours; a light theme makes the console light too. **Decided (Cas, 2026-11-24): branding applies on every client (team phones, console and display)**, so this stays as it is. (3) TECH-SPEC 3.4 was followed by a stale copy of the old Chromium 56 baseline table and text (left over from PR #8), contradicting 3.3; removed in PR #11 with the coordinator's OK, as it only matches what Cas approved in PR #8.

## B8 packaging and QR codes: findings (2026-11-24)

- **One B0 edit, approved by Cas (2026-11-24).** `main()` in `src/server/main.ts` takes an optional fourth argument, `appOptions`, passed to `startServer`. A compiled binary has no source folder on disk (`import.meta.dir` is `/$bunfs/root`, so B0's `diskSource()` would look in `/`), so the binary's entry passes a `FileSource` that reads the embedded copies. Dev and tests are unchanged.
- **How the binary is built.** `bun run build` (`scripts/build.ts compile`) lists the files to embed, writes `src/server/embedded.ts` (imports each file `with { type: "file" }`, maps it, then calls `main()` with that source), runs `bun build --compile --target=bun-linux-x64` and deletes `embedded.ts` again (it is also in `.gitignore`). The map is keyed by **repo-relative path** (`public/shared/ws-client.js`), because that is what B0's `FileSource` reads; TECH-SPEC 4.6 says "URL path", which is the same files under the names B0's routes already use.
- **Embedded:** all of `public/` (vendored Arrow included), `assets/copy.en.json`, `assets/tokens.css`, `assets/fonts/` (WOFF2 and OFL licences) and `assets/logo/`. Hidden files are skipped. A new folder anywhere under `public/` is picked up with no change to the build.
- **Rule for every module:** read shipped files through `app.files` (for example B4 reading `assets/copy.en.json`), never with `node:fs` relative to the repository. Anything read from disk works in `bun run dev` and silently fails in the binary. A file outside the embed list above needs a line added to `EMBED_ROOTS` in `scripts/build.ts`.
- **Binary size** is about 105 MB, almost all of it the Bun runtime.
- **The binary test** (`tests/packaging/binary.test.ts`) runs `bun run build`, copies only the binary into an empty temporary folder, starts it on a random port, and checks `/api/ping`, `/static/shared/ws-client.js`, every embedded static file byte for byte, a host page and a QR code. `/display` belongs to B6 and is not on main yet, so the test checks the binary answers exactly as the source does, and requires 200 once `public/display/index.html` exists. It only runs on Linux x64 (CI is).
- **QR mask choice differs between libraries.** For the same text, segno 1.6.6, python-qrcode 8.2 and Project Nayuki's reference encoder picked three different masks, because ISO 18004's rule 3 penalty is read differently. Every mask scans; the encoder follows Nayuki's reading, and `tests/qr/vectors.json` holds 23 of its matrices (versions 1 to 10, all 8 masks). With the mask fixed, python-qrcode gives the same matrices. segno also wrote an extra `0x00` codeword before the padding for short data, so it was not used as a reference. A separate decoder in the tests (format bits, unmasking, Reed-Solomon syndromes, byte mode) round-trips every length from 0 to 213 bytes.
- **Routes.** `/qr/join.svg` is public (the display shows it) and encodes `<publicUrl>/j/<roomCode>` for the open night, or `<publicUrl>/` when no night is open; `/api/server` reports `joinUrl` by the same rule. `/qr/display.svg`, `/qr/move/<code>.svg` and `/api/server` are host only. The move route checks only that the code looks like a move code (8 characters from the rejoin alphabet, any case); whether it is still valid is B1's check when the phone opens `/m/<code>`. QR responses are `Cache-Control: no-store` so an old night's room code is never shown from a cache. The room code is read from the `nights` table, so B8 needs nothing from B1.

## B2 rules: findings (2026-11-24)

Built to TECH-SPEC 8 with the `Rules` contract unchanged. These are details section 8 left open, decided in `src/server/rules/` and pinned by tests in `tests/rules/`, so B1 can rely on them.

- **Normalising.** Follows 8.1 literally, so `&` becomes `and` with no spaces added: "AT&T" is `atandt`, and "Rock&Roll" (`rockandroll`) does not match "Rock & Roll" (`rock and roll`). Tabs, newlines and other whitespace count as spaces. Hyphens are dropped, so "Spider-Man" is `spiderman`. An answer that normalises to nothing ("???") is never auto-marked correct.
- **Similarity** normalises both strings itself and counts code points; two empty strings are 1.
- **Review groups** (`groupText`) contain every answer passed in, grouped by normalised text, sorted by `nearest.similarity` descending, ties in the order received; groups with no accepted answer to compare go last. `display` is the first raw answer received.
- **Auto-marking.** A wrong answer type (for example a number for a choice question) or no value is `wrong`. Closest questions, and datetime questions set to `closest`, return `pending` from `autoMark`; the engine marks them with `markClosest` at the lock.
- **Datetime** values are read leniently: `1969-7-20`, `9:05` and `20:17:30` are accepted (seconds dropped). Invalid dates such as `2001-02-29` are `wrong`. Time distance does not wrap at midnight (23:50 to 00:10 is 1,420 minutes).
- **`markClosest`** uses the quiz's `closestScoring` for both closest-number and datetime-closest questions. A team in the map with no usable value is `wrong` and never counts as closest; teams not in the map are not in the result, so B1 marks missing answers `wrong` itself. Distances within 1e-9 count as equal. A spec that is not marked by closeness is auto-marked per value.
- **Sudden-death outcomes.** `SuddenDeathOutcome.order` lists the groups for that position best first, the way the helper in `tests/rules/standings.test.ts` (`playSuddenDeath`) builds it from `resolveSuddenDeath`: the winner, then the teams still tied for the next position, then teams that dropped out (later drop-outs above earlier ones). If the maximum is reached, the teams still in come first as one shared group. A shared group left by one outcome (for example 2nd place after a three-way tie) is decided by a separate outcome at that position, when the scope covers it.
- **Stale outcomes.** `rank` applies an outcome only when every team level at that position took part in it. If a mark change after sudden death (H-13) leaves different teams level there, the outcome is ignored and `suddenDeathNeeded` offers sudden death again.
- **Leaderboard line.** `tie_breaker` fires when the 1st-place row has `decidedBy: "tie_breaker"`, on every leaderboard where that holds (the copy picker already avoids repeating a line). `lead_change` fires when a team is in 1st that was not in 1st before, including a team catching a sole leader; a shared leader pulling clear is not a lead change. `close_race` needs at least two teams and a leader above 0 points, so an all-zero board gets no line. `big_climb` ignores teams that were not on the previous leaderboard. The first leaderboard (`before` null) can only get `tie_breaker` or `close_race`.

## B3 quiz library and builder: findings (2026-11-24)

- **B0 contract fix, approved by Cas (2026-11-24): `GET /vendor/*`.** TECH-SPEC 3.4 has pages import Arrow from `/vendor/arrow/index.mjs`, but only `/static/*` was served, so every Arrow page 404'd in a real browser (typecheck passed because `tsconfig.json` maps the path). `src/server/static.ts` now serves `public/vendor/` at `/vendor/*` through `app.files` (so it works in the binary) with the same safe-path check, and `scripts/fixture-server.ts` does the same. Tests: `tests/server/vendor-route.test.ts`. No other thread adds this route.
- **Drafts and readiness are two checks.** The builder autosaves half-written quizzes, which `validateQuiz` rejects. `src/server/quizzes/draft.ts` checks only what must hold to save (format, ids, the 5.2 length and count limits, setting ranges, answer field types); empty text, empty answers, no correct option (`correct: -1`), `value: null` and rounds without questions are allowed in the file and reported by `validateQuiz` as "not ready". Answer and media types this version does not know are kept untouched (forward compatibility, S-09).
- **Error bodies.** `PUT` answers `400 invalid_quiz` for a draft that breaks a limit; `GET /api/quizzes/:id` answers `422 quiz_unreadable` for a hand-edited file the builder cannot open (the library still lists it as not ready). Both add `error.problems` (path and plain-English message) to the usual `{ error: { code, message } }`. Uploads: `413 too_large`, `415 not_an_image`, `400 bad_question`.
- **In use (H-02)** means a row in `nights` with that `quiz_id` and `status = 'open'`. `PUT`, `DELETE` and media uploads answer `423 quiz_in_use`; reading and duplicating still work. `saveAcceptedAnswer` ignores the lock, skips answers already accepted (ignoring case and spaces), and only logs when the quiz or question is gone. B1 should call it through `app.services.quizStore`; the module-level export in `src/server/quizzes/index.ts` is a convenience bound to the most recently created app.
- **Ids and files.** Duplicating keeps round and question ids (media files are named after question ids, and a night keeps its own snapshot). Deleting moves the folder to `quizzes/.trash/<id>-<UTC time>`. `updatedAt` always moves forward by at least 1 ms, so the `409` check cannot miss two saves in the same millisecond. Replaced or removed pictures stay in `media/` (no clean-up yet).
- **Not built, needs another thread:** the library's "Open a night" button links to `/host/run?quiz=<id>`, for B5 to pick up (or change). The wireframe's "Used 20 Nov" status needs per-quiz history, which `GET /api/quizzes` does not return; left for later. The wireframe says 200 characters per question; the spec (5.2) says 300, which the builder uses.
- **Arrow 1.0.6 lessons for every UI thread** (each found in a real browser, not in unit tests):
  - A template returned from a `${() => ...}` slot should be one wrapper element. A template whose first or last node is itself a dynamic slot threw `Cannot read properties of null (reading 'after')` when the slot swapped templates.
  - When a slot returns a new template with the same shape as before, Arrow reuses the old DOM and re-binds only that template's own `${}` values. Templates nested inside it as constants (a list built with `.map()` outside a function, a helper's template) keep the old closures, so clicks went to the previously selected question. The builder clears the slot first (`ui.sel = none`, then the real selection in `nextTick`), and the library sets its list to `null` before the new one.
  - Do not read fast-changing state (like a save status) in a slot that renders the whole page; every change re-renders it.
  - Removing the item a mounted editor shows while its updates are queued threw `expressionPool[effect] is not a function`. Unmount the editor first, then remove the item in `nextTick`.
  - On a `<textarea>`, bind `value="${() => ...}"`; `.value=` is left as literal text.
## B5 host console: findings (2026-11-24)

- **Disputes on earlier rounds (H-13).** `HostView` only carries the current round's questions, and none in leaderboard, halftime or ended, so "change any mark from the standings" had no question ids to send. **Cas chose (2026-11-24):** `GET /api/history/:nightId` also answers for the open night. Its shape is now typed in `src/shared/protocol.ts` (`HistoryList`, `HistoryDetail`) and TECH-SPEC 9.2. Agreed with B1: sudden-death questions asked are one extra `rounds` entry with `index: -1`, title "Deadlock"; the console leaves that entry out of the dispute tabs.
- **Arrow import path.** `/vendor/arrow/index.mjs` (TECH-SPEC 3.4) 404ed on main until B3 added the `/vendor/*` route (PR #14). After merging main, B5 was checked on the real server.
- **ArrowJS 1.0.6 behaviour, checked in Chromium** (adds to B3's list):
  - A slot that returns a template with the same strings reuses the DOM and updates direct primitive slots and event handlers, but **a template passed as a constant inside it is not swapped**. Seen with the dialog frame: opening Rename after Team tools kept the Team tools body. Fixes used: put nested templates in function slots (`${() => body}`), and key whole screens and dialogs (`[tpl.key(name)]`) so a different screen or dialog gets new DOM.
  - **`expressionPool[effect] is not a function`** is thrown when a keyed list removes rows and adds new ones in the same change, and the removed rows have function slots that depend on that same change (switching marking tabs did this). It aborts the rest of that update queue. Fix used: rows look their data up by stable id from the view only, never through the selection that drives the list, so a selection change does not queue the rows being removed. A team leaving and another joining in the same view can still hit it in theory; the next view repairs the screen.
  - **Fast view changes (found after merging B3 and B7, fixed in PR #15).** On the real server, `reveal.next` threw `expressionPool[effect] is not a function` from the reveal rows' keyed Right/Wrong buttons and left the next button disabled; a 400-view random stress test gave 30 errors and a broken final screen. Cause, read in Arrow's source: a removed template's queued slot update still runs and finds its expression gone, and the throw drops the rest of that update queue (so later slots never update). Separately, removed templates' watchers are never stopped, so a console that rebuilt its screen on every phase change got slower with each one (7 s per view after about 120 phase changes). What the console does now, as B7 does on the phone: lists are row pools that only grow (`pool()` in `ui.js`), conditional pieces are always there and toggled with `hidden`, and screens and dialogs are built once and then shown and hidden (`mountParts()`), with their loads run on show. A source test checks no keyed `.map` list or `? html` conditional comes back. Result: 0 errors on four stress seeds of 400 views, steady time per view, and the real-server run through reveal, leaderboard, dispute, early end, final standings, close and History.
  - Typed text and focus survive new views when the input sits in a template that is reused or in its own store (`ui`), which is how the rename, prizes and planned-start fields are built. Checked by pushing new views while typing.
- **Console layout.** The run screen keeps B0's navigation (the B0 test needs `#host-nav` on every section page) as a slim strip above the night's top bar rather than the sidebar, so the design's full-width run layout still fits at 1280 px.
- **Hide answers on this screen (Cas approved, 2026-11-24).** Answers before the reveal carry a `secret` class and blur while the switch is on; a tap shows one for 5 seconds (a `data-peek` attribute, so Arrow's class updates never undo it). Stored in `localStorage` as `lockin.host.hideAnswers` with try/catch, so a private window still works for the session. Team answers in marking are not blurred: they are not the answer.
- **After the winner (B6, PR #16).** The console's next step in `ended` is "Show the final standings" (`final.show`) while `can` allows it, with "The display moves on by itself in N s" from `HostView.finalStandingsAt` in timer mode; then "Close the night". The leaderboard shows the display's movement arrows from `Standings.rows[].prevPosition`.
- **Not built:** a display-connected indicator is not in `HostView`, so the console shows "Open display" instead of "Display connected". (Built 2026-11-29 from `HostView.displays.connected`: see "Console password and display controls".)
- **Library link.** `/host/run?quiz=<id>` (B3's "Open a night") preselects that quiz when it is ready.
- **Fixture server limits.** It acks every command with `result: null` and serves no `/api/*` or `/qr/*`, so B5's browser checks used a scratch harness (not committed) with mocked `/api/quizzes`, `/api/venue`, `/api/server`, `/api/history`, QR and move-code results.

## Open questions

- **Licence.** Settled 2026-11-24: AGPL-3.0 (`LICENSE`, audit Batch 3).
- **Private pilot repo.** Recommendation is to drop it or keep it for venue data only, never a code fork (topic 9); Cas to confirm.
- **MVP = pilot or launch?** Cas has two milestones (pilot at `v1.0.0`, then product launch). Requirements should rank Pilot / Launch / Later / Won't, or define MVP as the pilot and list launch items separately.
- **How much is configurable for the pilot?** Cas answered "configurable" to many questions. Each option needs a sensible default so a non-technical host never touches settings, and Requirements should decide which options ship for the pilot and which stay fixed until later.
- **Host on the TV laptop or a separate device?** Analysed by Architecture (see above and TECH-SPEC 1.1): both work; laptop on HDMI is the pilot default.
- **"Members" vs "no account".** Reusing *members* across nights implies knowing individual players, while the brief says one device per team and no accounts. Decide before team history is designed (Later).
- **Defaults to confirm:** halftime after round 3; design target of 20 teams (working at 30); second phone joins as a viewer by default; definition of a "round win" for the tie rule.
- **Brief needs updating:** it says the repo "starts private" (it is public), lists a closest-guess tiebreaker (Cas chose right/wrong sudden death), and does not mention Quiz Start/End, prizes, sudden-death branding, spelling check or AI accuracy checks. The brief is raw material, so Requirements carries these forward rather than editing the brief.

## B7 team phone: findings (2026-11-24)

- **Phone routes needed a server module (Cas agreed, 2026-11-24).** TECH-SPEC 9.1 gives B7 `/`, `/j/:roomCode`, `/m/:moveCode`, `/manifest.webmanifest` and `/sw.js`, but 3.2 gave B7 no server folder. B7 added `src/server/phone/index.ts` and one `registerPhone(app)` line in `src/server/app.ts` (a B0 file). Pages and `sw.js` are read through `app.files`, so they work from the compiled binary (B8).
- **Venue name and logo on the home screen (P-10).** The manifest is built from `theme/theme.json` (read-only; B4 owns the file) with Lock-In's icons as the fallback. iPhone reads the page, not only the manifest, so the server also fills the venue name into `<title>` and `apple-mobile-web-app-title`, and a PNG or JPEG logo into `apple-touch-icon` (iOS cannot use SVG there). The logo URL is `/theme/assets/<file>`, which B4 serves.
- **Service worker** caches only the app shell, network first, and ignores everything else (`/ws`, `/api`, `/media`, `/display`, `/host`). It is registered only in a secure context and not on fixture pages. Chrome reports the page installable with no manifest errors (checked with Playwright on a local server). Opening offline from the cache needs `/vendor/*` served by the real server, which B3 is adding to `static.ts`; until then the cached shell cannot load Arrow.
- **Arrow gotcha for every Arrow page.** When a slot returns a new template whose markup matches the one already on screen, Arrow patches it in place even if `.key()` differs, and the old element keeps some of its attributes (we saw question 4 shown with question 1's input and typed text). A keyed one-item list (`[tpl.key(id)]`) always gets fresh elements. The phone wraps every slot that can show a different question or screen this way (`one()` in `public/phone/screens.mjs`). B5 and B6 may hit the same thing.
- **Offline disables all answering (Cas, 2026-11-24).** TECH-SPEC 11.5 says inputs are disabled offline; P-08 says a typed answer is shown as not sent. Cas chose "disable all": while offline every answer box, year stepper, choice button and Send is disabled, the typed text stays in the box, the banner says "Offline. Reconnecting…", and the strip under the question says "Not sent. You're offline… Answering opens again as soon as the phone reconnects." (or "Answering is paused" with nothing typed). See `tests/phone/screens/phone-q-offline.png`.
- **Arrow 1.0.6 errors when views change fast, and how the phone avoids them.** A 400-view random stress test (fixture views pushed 0 to 30 ms apart) threw "setEndAfter … has no parent" and "expressionPool[effect] is not a function" from Arrow's unmount queue. Causes found by shrinking failing runs: (1) removing a keyed list row whose own slots have queued updates (the question tabs going from one round's questions to another's); (2) removing a whole screen while its slots are queued; (3) a key coming back to a slot after it was removed reuses detached nodes; (4) hidden screens reacting to views they were not made for. What the phone does: every screen is built once and stays mounted, hidden while another shows; each screen gets its own copy of the view, fed only while it is on show; lists (question tabs, standings, prizes) are row pools that only grow, row i shows item i and spare rows are hidden; conditional pieces are always mounted and toggled with `hidden`; a question swap shows nothing for one microtask first (not `nextTick`, which runs at once outside an update and then the slot never re-runs). Result: 0 errors over four stress seeds, plus the 21-step phase sequence, the focus test and the join/rejoin/bye flow. B5 and B6 may want the same patterns.
- **No leaderboard movement on the phone.** The wireframe shows "▲2 places", but `TeamView` has no previous position, so the phone shows position, total, round points and the joker only (all P-07 asks for).
- **Joker in the lobby** is offered for round 1, as 7.2 allows (`joker.play` in lobby for round 0).

## B9 load, end-to-end and hardening: findings (2026-11-24)

What runs, all against a real server process (`bun src/server/main.ts serve`, or the compiled binary with `LOCKIN_BIN=dist/lockin-linux-x64`), on real time:

- `tests/load/night.test.ts` (S-11): 30 teams, one display, one host, a full 6×5 quiz in per-question mode. Each team answers every question within 0.7 s of it showing, one in ten changes its answer, a third play a joker, one question locks on its real 10 s timer. Checks every answer is acked and stored with the last value sent, scores match an independent count, and the host's answer count includes each answer within 1 s.
- `tests/e2e/night.test.ts`: a full night in each lock mode, 4 teams: joker, typed-answer marking, a changed answer, a dispute change (checked on the open night's history API), halftime, a tie on total and round wins, sudden death (choice, then a typed question that needs marking), Quiz End, `final.show`, history and `night.close`. The server is killed with SIGKILL mid-question (timer running, 3 of 4 answers in); after the restart every answer, mark and standing is the same, the timer keeps its `locksAt`, and the host cookie and team tokens still work.
- `tests/e2e/hardening.test.ts`: every host command from a team, an unbound phone and a display (`not_allowed`); bad answers (wrong question, wrong type, too long, empty, missing); a `teamId` argument cannot answer for another team; joining after the start, a full night, 5 wrong rejoin codes then `too_many_tries`; a 70 KB frame closes only that socket; a 2,000-message answer flood from one phone; 30 phones dropping and reconnecting at once; a kill while the timer runs out (locked on restart, later answers `too_late`); kills during marking and at the leaderboard (marks, dispute change and joker kept).
- Privacy (10.3): `tests/helpers/privacy.ts` checks every display and team `state` message from those runs: no host-only keys, no correct answer except on that question's reveal screen, no other team's typed answer, no rejoin code but the team's own, no standings, reveal or final outside their phases, `no_answer` flashes only for that team. `tests/e2e/privacy.test.ts` proves the checker catches each kind of leak.
- `tests/e2e/browser-night.ts` (a Playwright tool like `tests/display/stress.cjs`, not a bun test): the real display, console run page and four phones in Chromium through a full night; phones join and answer through their own UI; the server is killed mid-question and every page must reconnect on its own. Fails on any page error, console error, failed request or lost answer. `bun tests/e2e/browser-night.ts <outDir> question|round`.

Results (cloud container, source and binary agree):

- Load: 990 answers acked (90 changes), 900 stored, 0 dropped. Host count latency, send to host state: p50 63 ms, p95 103 ms, max 112 ms (the 100 ms coalescing of 10.7 is most of it). Ack p50 1 ms, max 11 ms. Server memory about 55 to 60 MB at the end.
- Flood: with one phone sending 2,000 answer changes, the other 9 teams' answers reached the host count in 105 to 169 ms.
- Restart: the server is back and every page (display, console, phones) has reconnected and shows the same screen about 0.65 s after `kill -9`. Nothing lost in any run.
- Browser: 32 of 32 UI answers stored in each mode, no page or console errors.

Findings:

- **No bug needed fixing.** Every B9 check passed on main as merged (B0 to B8), so this PR changes tests and notes only.
- **No per-phone rate limit on `answer.submit`.** A phone can send thousands of changes; each is a SQLite write. It did not slow anyone else at pub scale, so nothing was added. A cap (for example 5 per second per connection) is a small change if it is ever needed (for Cas: Later). Done 2026-11-30: see "Per-team answer limit" below.
- **Crash safety.** A killed process loses nothing because each command is one SQLite transaction in WAL mode. With `synchronous = NORMAL`, a power cut or kernel crash (not a process kill) could lose the last moments of writes; `FULL` would close that at some cost per answer. Worth a line in RELEASE.md; not changed.
- **Sudden-death display fixture vs engine.** `tests/fixtures/views/display/sudden_death.ts` carries `standings`, but the engine sends `standings: null` in `sudden_death` (10.3 lists leaderboard, halftime and ended). The display renders both. Harmless; the fixture could be brought in line.
- **Phone movement arrows.** B7 notes say `TeamView` has no previous position; since PR #15 `Standings.rows[].prevPosition` is in every view with standings, so the phone could show "▲2 places" now (for Cas: Later, B7's area).
- **`bun test` now takes about 70 s** (the load test is about 35 s of it). If that gets in the way, the load test can move behind an environment variable; it is in the default run because 13.4 puts it there.

## Review security fixes: findings (2026-11-24)

Fixes for REVIEW.md findings 4 and 5, and the flaky e2e test from PR #18. Cas chose display pairing on 2026-11-24 (options were: pair the display, host approves each team, rate limits only).

- **Finding 5, rejoin guessing.** `team.rejoin` wrong tries now count per connection (5 a minute, as before) and per client IP (10 a minute across all its connections; `CF-Connecting-IP`, the same source login uses). Reconnecting no longer resets the count. The IP limit is 10, not 5, because a pub's phones often share one public address, so one fumbling team shouldn't lock out the next. The tries map is pruned once it passes 1,000 keys, and keys are dropped when their minute is up (part of finding 8). A determined attacker with many IPs is still only limited per IP; with 30 teams that is about 3 million minutes of guessing per IP for one expected hit.
- **Finding 4, room code.** Display pairing (TECH-SPEC 12.6): an unpaired display sees only a 4-digit code. The host types it under "Pair a display" on the run page (idle or lobby). The display keeps a token in `localStorage` and is paired from then on, across nights and restarts. "Open display" from the console's browser pairs at once (host cookie on the upgrade). "Unpair every display" forgets them all. `/qr/join.svg` now needs a host session or `?d=<display token>`.
- **Found while fixing 4:** an unbound team socket (any phone that opens `/ws` as `team` without joining) got `night.roomCode` and, during asking, the questions. So the display wasn't the only leak. Unbound team views now have `roomCode: ""`, `joinUrl: ""`, no questions and no sudden death. The phone's join page takes the code from the URL or what is typed, so nothing visible changed.
- **Contract changes, agreed with Cas through the pairing choice:** `ServerMsg` gains `paired { token }`, `CommandName` gains `display.pair` and `display.unpairAll` (host only; not in `HostView.can`), `DisplayView.pairing?` and `HostView.displays?` (both optional, so fixtures are unchanged). Pairings live in `<dataDir>/displays.json` (hashes, mode 0600), not a new SQLite table, matching `auth.json`. `displays.json` is in `.gitignore`.
- **Tests that connect a display now pair it** by sending the host cookie (driver and protocol tests). `tests/e2e/browser-night.ts` pairs through the real UI: it reads the code off the TV page and types it into the console.
- **Flaky test (PR #18):** `tests/e2e/night.test.ts` read the phone's view straight after the host's ack. It now waits for the phone's view (`waitFor`) at the three places that did that.
- **Not covered:** someone in the pub can still pass the room code on before Quiz Start. The host can remove strange teams in the lobby. A host approve step would close that too (Later, if it is ever a problem). **Built 2026-11-29 as H-37, see "Host approval" below.**

## Code review pre-pilot bug fixes: findings (2026-11-24)

External code review of main `8060221` (Cas commissioned it; report and backlog JSON kept by Cas). This PR covers its step 1 bugs: LI-001 to LI-008 and LI-023, plus audit SA-20 (same defect as LI-004). Each was reproduced on main first; each has a regression test that fails on main and passes here. A parallel thread handles the audit's security findings (ws.ts, http.ts, pairing, rate limits, engine command pre-checks).

- **LI-001, silent WebSocket failures (P1).** Confirmed: a socket that stays OPEN while the network drops everything never went offline, and a pending command never settled. `ws-client.js` now keeps its own deadlines: no welcome 10 s after the socket is created, or no message for 35 s (pings every 25 s, so one lost pong), and it abandons the socket and reconnects without waiting for close. A command with no ack in 10 s settles as `timeout` and forces a reconnect. Nothing is replayed (the command may have committed); late acks are ignored because ids are never reused. A page whose timers were frozen (phone asleep, background tab) pings first and gives the server 10 s, so waking never drops a healthy socket. Real browser through a TCP proxy that goes silent: the phone showed "Offline. Reconnecting…" after 42 s and came back on its own; on main it was still "online" after 60 s. TECH-SPEC 10.6 has the deadlines.
- **LI-002, dates.** Confirmed both halves: `-44` was a valid year that marking could never match, and `0099-01-01` was rejected by readiness (Date.UTC reads years 0-99 as 1900s) but accepted by marking. One parser (`parseDatetime`) now lives in `src/shared/formats.ts`; `validDatetime` is its canonical-shape subset; signed years compare numerically.
- **LI-023, venue name.** Confirmed: an unbranded production app sent `venue.name: null`. The night module now uses the real `BrandingStore` type (no `unknown` cast) and one `DEFAULT_VENUE_NAME`. `{pub}` in copy lines still comes from the theme name only (unchanged).
- **LI-003, image URLs (own commit).** Confirmed: same URL for different bytes across nights, cached for an hour. `QuestionPublic.image` is now `/media/q/<id>?v=<hash(night id, file)>`; a wrong `v` is 404; only a versioned address of a shown question is cacheable. The type is unchanged (still a string); only its documented value gained a query. Real browser: night 2's replaced picture showed without clearing the cache; on main the old picture stayed.
- **LI-004 / SA-20, image names (own commit).** Confirmed with a crafted pair of PNGs sharing a 4-hex prefix: the second upload kept the first picture. Names now use 16 hex characters, and an existing name is reused only if the bytes are identical (else `-2`, `-3`). Each draft save removes builder-made pictures (`q-…-<hex>.<ext>`) that no question refers to and that are over an hour old (the hour keeps an upload whose save is still on its way). Older 4-hex names keep working.
- **LI-005, sudden-death marks.** Confirmed: after the next sudden-death question opened, an earlier revealed one could be re-marked while `rightIds` stayed. `mark.team` and `mark.group` now refuse (`wrong_phase`) any sudden-death question whose row has `rightIds`, also after a restart. Retrospective sudden-death corrections are not supported.
- **LI-007, branding save race.** Confirmed in a real browser: a name typed while Save was on its way was replaced by the submitted one and the page said saved. Theme and venue saves now go through `public/host/brand/save.js`: the baseline always updates, the draft only if unchanged since sending; otherwise the newer edits stay and read "Not saved yet".
- **LI-008, phone drafts across nights.** Confirmed in a real browser: night 1's draft appeared in night 2 on the same page. `state.mjs` now tracks the owner (night id + team id) and starts drafts, sends, errors, picked question and joker choices afresh when it changes; replies to the old owner's commands are ignored. A reconnect in the same night keeps the draft (checked).
- **LI-006, marks for teams with no answer.** Confirmed: the history detail dropped every record with no value, so after the host pressed Right for a silent team the console reloaded and showed Wrong while the score said 1. Cas chose (2026-11-24) to show these rows flagged: `HistoryDetail.answers[]` gains optional `noAnswer: true` (with `display: ""`), an additive contract change. Records with no value now come back with their real mark, including the lock's automatic Wrong for teams that sent nothing. The console shows "— no answer —" with the real mark; a real answer of "0" is not mistaken for none. `tests/e2e/night.test.ts` now accepts those Wrong rows.
- **Tools:** `tests/e2e/review-fixes-browser.ts` runs the real-browser checks for LI-001, 003, 007 and 008 (`SKIP_SILENT=1` skips the 45 s offline wait). Against main it fails five checks and times out on LI-001.

## Audit Batch 1 fixes: findings and decisions (2026-11-24)

Cas commissioned an external security audit (`docs/SECURITY-AUDIT.md`) and code review of main @ 8060221, and on 2026-11-24 agreed every recommended decision:

- **D1 (yes):** a join key in the QR code and join link, plus a "New room code" host command. Built here.
- **D2 (yes):** pairing codes are 6 digits, expire after 10 minutes, and waiting displays are capped. Built here.
- **D3 (yes):** an unbound phone gets only phase, venue, `night.started` and the lobby line. Built here.
- **D4 (yes):** keep the 8-character password minimum and change the setup hint to say "use a passphrase". Later (Batch 2, with SA-08).
- **D5 (yes):** a display opened from the signed-in console is paired by the session, with no stored token. Later (Batch 2, with SA-11).
- **D6 (yes):** `LICENSE` and `SECURITY.md` before the repo is announced. Done: `LICENSE` and `SECURITY.md` in Batch 3; supported versions and scope refreshed 2026-11-29; private vulnerability reporting confirmed on (2026-11-29).

What was built, and what was found on the way:

- **Room code (SA-01).** Confirmed on main: wrong codes were never counted, and a right code with an empty name answered `bad_args`, so the code could be confirmed without making a team. Now: 3 wrong a minute per connection, 10 per IP, 30 in total; at the total, typed joins pause for 60 s and every typed join answers `too_many_tries`, right code or not. Successful joins are never limited per IP (30 phones on one pub address join fine; tested). The join key (10 characters, `EngineState.joinKey`, optional so older nights load) skips every limit. The phone reads `/j/<code>-<key>` and sends `joinKey`. `night.newRoomCode` also clears the limits. `HostView.joinPausedUntil` drives the console warning.
- **Before the clone (SA-04, LI-011).** `Engine.command` runs a pre-check for team commands before `run()`: join limits and checks, rejoin limits and lookup, joker checks and answer checks. A repeated identical answer is answered there with no write, no seq bump and no broadcast (before, it bumped seq, wrote the state row and broadcast to everyone). The checks inside the handlers stay, so a direct call is still safe.
- **Socket caps (SA-04).** The hub admits a socket before the upgrade (`Hub.admit`) and gives the place back on close. Hosts are not message-limited (trusted once signed in, and marking can be quick). The B9 flood test changed meaning: one phone sending 2,000 changes is now cut off after 19 to 20, and the other 9 answers still count in about 55 ms. `tests/e2e/hardening.test.ts` "roles and input" now paces its 30 commands per socket to stay under the budget.
- **Host-only updates** (team presence, display counts) go through `Hub.broadcastHosts()`: the first goes at once, later ones within 250 ms fold into one. 100 display connects sent the host 2 states (before: 100). Tests that read `HostView.displays` right after a change must wait at least 250 ms.
- **Pairing (SA-03, D2, LI-014).** Confirmed on main: `codeFor` dropped the oldest half of codes at 5,000 waiting, which could hand the TV's code to another socket. Now a code is never evicted or moved; 20 waiting in total and 5 per IP, past that `pairing.code` is `""` and the display says to reload in a minute. A freed place is offered to one display without a code. Codes expire after 10 minutes (a 15 s sweep sends the new code). `display.pair` answers `{ paired, ip, connectedFor }`. The code stays claimable until the token is written, so a failed write can be retried. Per-display unpair (`display.unpair { id }`) is not built: it needs per-display records, which fits D5/SA-11 in Batch 2.
- **Bodies (SA-02, LI-015).** `readBodyBytes`/`readJsonBody`/`readFormBody` in `http.ts` count bytes as they arrive; `BodyTooLarge` becomes 413 in the router. 8 parallel 20 MB chunked logins grew the server by about 1.3 MB (the audit saw 53 MB to 857 MB on main).
- **Bun (SA-05).** `src/server/runtime.ts` has `MIN_BUN` (1.4.5). The start log now says `Lock-In <version> on Bun <version>`; `--version` is unchanged. The cloud session's own Bun was 1.4.4, so the tests here ran on a downloaded 1.4.5 binary. `tests/helpers/process.ts` still spawns `bun` from PATH.
- **Contract changes (agreed through D1 to D3):** `CommandName` gains `night.newRoomCode`; `team.join` takes optional `joinKey`; `NightInfo.joinUrl` carries the key; `HostView.joinPausedUntil?`; `display.pair` result gains `ip` and `connectedFor`; `EngineState.joinKey?`; unbound `TeamView` contents (type unchanged). The `nights.room_code` column is now updated when the code changes.
- **Not done here:** SA-06 (`CF-Connecting-IP` trust) matters more now that every limit keys on the IP; it is Batch 2. With the default `127.0.0.1` bind behind `cloudflared` it cannot be spoofed.


## Code review robustness and test items: findings (2026-11-24)

The external code review's remaining non-refactor items from LI-009 to LI-022. Each was reproduced on main first.

- **LI-010, browser safety scanner.** Confirmed: `stripJs` blanked whole template literals, so `` html`${() => el.innerHTML = x}` `` and `` html`${() => list.at(-1)}` `` gave no findings. `tests/helpers/baseline.ts` now blanks comments, strings, template text and regexes with the TypeScript parser (already a pinned dev dependency), so the code inside `${...}` slots is scanned, nested templates too. Template delimiters stay, so the bracket walk (class fields, top-level await) still balances. New fixtures cover nested templates, comments inside slots, regexes, optional calls and harmless mentions in template text. The current pages still pass with no new exceptions: no hidden sink or banned API was in a slot.
- **LI-022, design renderer.** Confirmed: `node docs/design/tools/render.js` failed at once with `require is not defined in ES module scope` (the package is `"type": "module"`). Renamed to `render.cjs` and the docs updated; it rendered all 55 wireframe frames.
- **LI-018, browser checks in CI (Cas chose a separate tools package, 2026-11-24).** `tools/browser/` pins Playwright 1.63.0 in its own `package.json` and `bun.lock`; the root `package.json` is unchanged. Every Playwright script (the two e2e checks, the display stress and screenshot tools, the phone renderer, the design renderer) now loads it through `tools/browser/playwright.cjs`/`.mjs`, by path, so a global install is never picked up (this cloud session has one on `NODE_PATH`, which the old scripts used silently), and a missing Playwright or Chromium prints the two commands to run. The hand-written `tests/e2e/playwright.d.ts` is gone: `tools/browser/tsconfig.json` typechecks the checks against the real types; the root typecheck excludes those two files. `bun run --cwd tools/browser checks` runs browser-night in both lock modes, review-fixes-browser and the display stress (3 seeds) and fails if any fails; CI's new `browser` job runs it and keeps the screenshots as an artifact. browser-night now signs the console in through the login page instead of injecting the cookie. Locally all four passed (about 2.5 minutes).
- **LI-009, draft and ready limits.** Confirmed: a quiz with 51 accepted answers was ready to play but the builder refused to save it. `formats.ts` now exports `QUIZ_LIMITS`, the id patterns, `MEDIA_FILE` and `validateSettings`; `draft.ts` and the accepted-answer save in `store.ts` use them instead of their own copies. Readiness now refuses more than 50 accepted answers ("has more than 50 accepted answers"), matching the builder and the marking save, which already stopped at 50. This tightens `validateQuiz` (a B0 contract) for hand-made files only; no file the app writes can exceed it. Tests cover 0, 1, 50 and 51 accepted answers, a quiz at the edge of every limit, every settings bound in both checks, and incomplete drafts.
- **Treated as refactors, after the pilot:** LI-016 (split the night engine), LI-017 (shared Arrow rendering primitives), LI-019 (typed command arguments and results), LI-020 (explicit service composition), LI-021 (runtime assets out of docs, generated derivatives), and the type half of LI-009 (a separate `QuizDraft` type instead of casting drafts to `QuizFile`).
- **Left to the security Batch 2 thread:** LI-012 (forwarded IP trust, same as SA-06) and LI-013 (rate-limit expiry, same as SA-08).
- **Not covered by the browser checks yet:** the first-run setup page (the driver sets the password through the API), marking through the console's buttons (marks go over the protocol), and the binary (the checks run from source; `LOCKIN_BIN` still works by hand).

## Audit Batch 2 fixes: findings (2026-11-24)

Audit Batch 2 (`docs/SECURITY-AUDIT.md`): SA-06, SA-08 to SA-12 (SA-07 was done in Batch 1), decisions D4 and D5 (Cas agreed both on 2026-11-24), and the per-display unpair left over from SA-03. It also closes code review LI-012 (same as SA-06) and LI-013 (same as SA-08). Each finding was checked on main first; `tests/server/audit-batch2.test.ts` and `tests/display/pairing.test.ts` hold the regression tests.

- **SA-06, client IP (confirmed).** From a non-loopback peer, 12 wrong logins with 12 `CF-Connecting-IP` values all got `401`, and a header of `not-an-ip` was taken as the limiter key. Now `clientIp(header, peer)` uses the header only from a loopback peer (127.0.0.0/8, `::1`, `::ffff:127.x`) and only when it parses as an IP. Through the machine's own non-loopback address, six wrong logins with six headers give five `401` then `429`. Over loopback (the tunnel) the header is still believed, so the existing tests that send it work as before. Start logs "This port is open to the network…" when the bind is open and the public URL is https. The README's `--bind 0.0.0.0` phone test uses `http`, so it does not warn.
- **SA-08, sign-in (confirmed).** On main, after 10,001 other keys an IP's fifth failure did not block it (the map was cleared), and a second block was again 1 minute. Now: blocks double (1, 2, 4, 8, 15 minutes), a good sign-in resets, strikes are forgotten a day after the last block; past 10,000 keys the oldest are dropped. `HashGate` lets 2 argon2id hashes run with 8 waiting, then `429 busy`, which is not a wrong try (so a flood cannot lock a host out by IP either). The hasher can be injected (`AppOptions.hasher`, `startTestServer({ hasher })`). No global lock-out, as the audit advised.
- **D4.** The 8-character minimum stays. The setup page says "Use a passphrase: three or four words that only you would put together", and the too-short message adds "A passphrase of a few words is easiest to remember." No example phrase is given, so nobody copies it.
- **SA-09, crashes (confirmed).** On main a scheduler job that threw ended the process with exit code 1 before the next job ran. Now the scheduler catches, logs and always re-arms; every other timer (host updates, the answer broadcast, the pairing sweep, the session sweep) runs through `safely()` in `ws.ts`. A lock whose write fails (disk full) leaves memory at the last saved state and is retried every 2 s until it saves (tested by making the database's transactions throw). `serve` logs uncaught errors and unhandled rejections with a timestamp and exits 1, so systemd starts a clean process that recovers the night. The systemd unit itself is for the Release thread.
- **SA-10, file modes (confirmed).** On a fresh folder (not made by `mkdtemp`): `lockin.db` and `-wal` were 0644, `quizzes/` 0755. Now `serve` sets umask 077, folders are made 0700, an owned data folder is set to 0700 at every start (an existing install is tightened on upgrade), and the database files are set to 0600 when opened. `writeTextAtomic` removes a stale temp file first and chmods, because `writeFileSync` only applies a mode to a new file.
- **SA-11 and D5, display token.** The display page now fetches `/qr/join.svg` with `Authorization: Bearer <token>` and shows a `data:` image; `?d=` is refused. `displays.json` entries gain `id` and `lastSeenAt` (old files get ids on load and count as seen then, so an upgrade never unpairs a working TV). A pairing unused for 90 days is refused at hello and dropped; a TV that stays connected is marked seen by the 15 s sweep (written at most hourly). D5: "Open display" from the signed-in console is paired by the session with no token and no `paired` message; signing out, a password reset or the session ending unpairs it at once (`Hub.signOut` and the session sweep). A browser that kept a token from before D5 keeps working until "Unpair" or "Unpair every display".
- **Unpair one display (SA-03 step 4).** `display.unpair { id }`; `HostView.displays` gains optional `list` (each stored pairing with `connected` and the IP it is connected from now; the IP is not stored) and `bySession`. The console lists "Display N · connected now from … · paired …" with Unpair and a confirm step; the "Paired a display at…" note now says "Not your TV? Unpair it in the list below."
- **SA-12, sessions.** On main an expired session's open host socket kept getting host views (with answers) until it sent a command, and sessions slid forever. Now a once-a-minute sweep (`sweepSessions` in `app.ts`) sends `bye signed_out` to host sockets whose session ended, unpairs session-paired displays and deletes ended rows. Host socket messages renew the session (at most one write a minute; the console pings every 25 s), so an open console never expires mid-night. A session ends 30 days after sign-in however it is used; the host then signs in again.
- **Contract changes (additive, covered by D5 and the agreed per-display unpair):** `CommandName` gains `display.unpair`; `display.pair` result gains `id`; `HostView.displays` gains optional `list` and `bySession`; `displays.json` entries gain `id` and `lastSeenAt`. `GET /qr/join.svg` no longer takes `?d=` (only the display page used it).
- **Real browser:** `tests/e2e/audit-batch2-browser.ts` (now part of `tools/browser/checks.ts`, LI-018) pairs a TV by code (18 requests from the TV page, none with the token in its URL, QR shows), opens a display from the console (paired, no token stored), unpairs the TV alone from the list (the console's display stays paired), then signs out (the console's display goes back to a code). `tests/e2e/browser-night.ts` still passes, including the kill -9 restart.
- **For the Release thread (run sheet):** systemd unit with `Restart=always` and the hardening list in SA-09; Cloudflare rate-limit rule on `/api/auth/*` (SA-08); never expose the port (SA-06); backups keep the 0600/0700 modes (SA-10).

## Audit Batch 3 fixes and licence: findings (2026-11-24)

Audit Batch 3 (`docs/SECURITY-AUDIT.md`): SA-13 to SA-21, and decision D6 (Cas chose AGPL-3.0 on 2026-11-24). `tests/server/audit-batch3.test.ts` holds the regression tests; all 21 that cover behaviour failed on main first (SA-16's file checks were written with the new files). Two older tests changed on purpose for SA-14 (`tests/night/engine.test.ts` and `tests/e2e/hardening.test.ts`: a right rejoin code from a limited IP now works).

- **SA-13, headers (confirmed).** On main: no COOP, CORP, Permissions-Policy or HSTS; `/api/` answers had no `Cache-Control`; the CSP had no `base-uri`, `form-action`, `object-src` or `script-src`; the cookie was `lockin_host` even when Secure; `Bun.serve` had no `development: false`. Now all are set (TECH-SPEC 12.4). `withSecurityHeaders(res, { https, api })`: HSTS only when the public URL is https; `no-store` only under `/api/` and only when the route set no `Cache-Control` of its own (the preview CSS keeps `no-cache` with its ETag). The Secure cookie is `__Host-lockin_host`; `lockin_host` is still read for one release, and a request with it gets the new cookie and the old one cleared, so nobody is signed out by the upgrade. **Remove the old name after `v1.0.0`.** `http://localhost` keeps `lockin_host` (a `__Host-` cookie must be Secure). The real-browser checks (`tools/browser`, all five) pass with the new CSP.
- **SA-14, rejoin lock-out (confirmed).** On main, after 10 wrong codes from one IP a right rejoin code from that IP answered `too_many_tries`. The audit's fix (count only wrong codes, let right ones through) on its own would leave the IP limit doing nothing, since a guess past the limit is still checked. So: past 10 wrong a minute, an IP's wrong codes answer `too_many_tries` and a right one works; at 60 wrong a minute (12 or more sockets guessing, which one phone cannot do) everything from that IP is refused for the minute. Move codes (8 characters from the host) skip the IP limits. The per-connection limit (5, then refuse everything) is unchanged.
- **SA-15, names (confirmed).** On main "Quizzy Rascals" plus a zero-width space, with a full-width Q, or with a trailing RTL override were all new teams, and a name of only invisible characters was accepted. Now `cleanTeamName` (NFKC, drop `\p{Cc}`/`\p{Cf}` except a ZWJ between two emoji, collapse spaces, trim) gives the stored name, and `teamNameKey` (case-folded, all ZWJ removed) the uniqueness key; the 30-character limit counts after cleaning. Existing nights keep their stored keys; ASCII names give the same key as before.
- **SA-16, CI and release.** Actions pinned to SHAs (checkout v4.4.0, setup-bun v2.2.0, upload-artifact v4.6.2, attest-build-provenance v4.2.2; same majors as before), `permissions: contents: read` on every workflow, `.github/dependabot.yml` (actions and bun, weekly), `.github/workflows/release.yml` (a `v*.*.*` tag that matches `package.json` runs the tests, builds `lockin-linux-x64` and `lockin-linux-x64-baseline`, writes `.sha256` files, attests both and publishes a GitHub release with `gh`; no third-party release action). `bun run build -- --baseline` builds the baseline binary locally (checked: 110 MB, `--version` prints 0.1.0). The release workflow has not run yet: the first tag will be its test.
- **SA-17, security log.** On main a wrong password, a tripped limiter, a pairing or a refused upgrade left no line. Now `SecurityLog` (`src/server/seclog.ts`, `app.security`) writes `Security: <event> from <ip>[: detail]` for the events in TECH-SPEC 12.4, at most once per event and IP every 10 s, with the count of held-back ones added to the next line or written by the once-a-minute session sweep. Team names in a line are cut to 80 characters and have control characters removed. The test checks no line carries the password, setup code, session, team token, room code, rejoin, move or pairing code (the start-up line with the setup code is by design).
- **SA-18 (confirmed).** On main a venue named ``The $` Arms $' $&`` pasted the page head into the title. Both `personalise` functions now pass functions to `replace`. No other `replace` in `src/server` inserts data with a string replacement.
- **SA-19 (confirmed).** On main the crafted theme closed the comment early. Now an invalid theme gets `/* This theme is not valid. */` and nothing else; the branding page never read that text.
- **SA-20.** Already fixed with LI-004 (code review PR #21): 16 hex characters, a byte check on an existing name, and unreferenced pictures swept on a draft save. Status line updated only.
- **SA-21 (confirmed).** `fillLine` used inherited properties (`{constructor}` printed `function Object()…`), now `Object.hasOwn`. `?fixture=` is passed to `/ws` and skips the service worker only on `localhost`/`127.0.0.1` (`LockIn.isFixtureHost`). Theme assets named `.jpeg` are served as `image/jpeg`. `historyList` is one query (subqueries for the team count and winners) with `LIMIT 500` (`HISTORY_LIMIT`); the shape is unchanged.
- **D6.** `LICENSE` is the verbatim AGPL-3.0 text (from choosealicense.com, front matter removed); `package.json` `license: "AGPL-3.0-only"`; README has Licence and Security sections; `SECURITY.md` asks for private reports through GitHub's private vulnerability reporting (no personal email), with aims, not promises, for response times.
- **For Cas (repository settings, not code):** turn on private vulnerability reporting (Settings, Security, "Private vulnerability reporting"), secret scanning and push protection (SA-16 item 6). Private reporting was confirmed on 2026-11-29, so the link in `SECURITY.md` works.
- **Source link (Cas agreed 2026-11-24).** AGPL section 13 asks a *modified* version run as a service to offer its source to users. The "Powered by Lock-In" credit on the phone and a new credit footer on every console page link to `LockIn.SOURCE_URL`, set in one place, `public/shared/source.js` (also in the service worker's shell). A fork changes that one line. The display's credit stays text (nobody clicks a TV); the branding preview's credit stays text too. Screenshots: project files `source-link/`.
- **Not done (outside Batch 3):** the libraries table's suggestion to extend `tests/browser-baseline.test.ts` against Arrow `.innerHTML` bindings and view-built `href`/`src`/`style`, and a provenance record for the bundled fonts. Both are small; ask before adding.
- **For the Release thread (run sheet):** log retention for the security lines (SA-17); the three repository settings above; the first tag tests `release.yml`; `bun run build -- --baseline` for a VPS without AVX2; remove the old cookie name after `v1.0.0`.

## Release docs and server setup: findings and decisions (2026-11-24)

`docs/RELEASE.md`, `docs/RUN-SHEET.md` and `deploy/` (setup, backup and restore scripts, systemd units, journal setting). Tests: `tests/release/deploy.test.ts`. Local mode and any real deploy are out of scope.

- **Tried end to end in a container, not on a VPS.** The container has no running systemd, so a stand-in `systemctl` started the real binary as `lockin`. Checked: first run (user, binary, `/etc/lockin/lockin.env`, units, setup code printed and matching the server log); a second run changed nothing and did not restart; a new binary was backed up first, installed with `lockin.previous` kept, and restarted; a move to a "new server" (everything removed, `lockin` given another uid, fresh setup, `restore.sh`) brought back the password and quizzes with `0600`/`0700` modes kept. `systemd-analyze verify` passes the three units. The hardening has not run under a real systemd: the first VPS start is its test.
- **Backups use the `sqlite3` CLI's online backup** (`.backup`), which reads a consistent copy including what is still in the WAL while the server writes. The test keeps a database open with unflushed WAL writes and finds them in the restored copy. Adding a `lockin backup` subcommand would avoid the `sqlite3` package but changes a merged contract (TECH-SPEC 4.1); not done. CI installs `sqlite3` and `shellcheck` if the runner lacks them, and the tests refuse to skip on CI.
- **Backups live in `<data>/backups/`** (TECH-SPEC 5.1), 14 kept, daily at 05:00 server time. They do not survive losing the VPS, so RELEASE.md asks for an off-server copy at least weekly.
- **The unit adds `IPAddressAllow=localhost` / `IPAddressDeny=any`** beyond the audit's list, so the port cannot be reached from outside even if the bind is changed (SA-06). Lock-In makes no outgoing connections today; AI calls (Launch) would need this loosened.
- **Not `MemoryDenyWriteExecute`** (Bun's JIT) and no `SystemCallFilter` (not testable here; could be added after a VPS run).
- **Log retention: 30 days, 500 MB,** set for the whole journal by a drop-in (`--no-journald` skips it). Security lines carry IP addresses, which are personal information. Cas can change the number.
- **Cloudflare rate limits:** the Free plan allows one rule, counted per IP over 10 s, blocking 10 s, with the path field (Cloudflare docs, checked 2026-11-24). Every phone on the pub's Wi-Fi shares one address and Lock-In allows 120 sockets per address, so the rule is 100 requests per 10 s on `/api/auth/*` and `/ws` together; Pro gets two rules (20/min sign-in, 300/min sockets).
- **Run sheet findings from the code:** the "Pair a display" card (and its unpair list) is only on the console's idle and lobby screens, so a TV that loses its pairing mid-quiz is replaced by a session-paired window from the laptop until the next night. Worth a console change later if pilots hit it.
- **Version stays `0.1.0`** in this PR; RELEASE.md section 1 says to bump it in its own PR after the real-hardware checks, then tag.

## Code review refactors: findings and decisions (2026-11-24)

LI-016, LI-017, LI-019, LI-020, LI-021 and the draft-type half of LI-009, before the pilot. The rule was no behaviour change; the one deliberate change is REVIEW finding 12. Where every LI and SA item stands is in `docs/REVIEW.md`.

- **LI-020 was not already covered.** Rules, the copy picker, the branding store and the quiz store were still found through module globals and a WeakMap, with optional hub plug-ins. Now `createServices` (`src/server/services.ts`) builds them once per app, tests pass fakes at construction, and `hub.assertWired()` fails at start if a plug-in is missing.
- **LI-016, how behaviour was pinned.** Before the split, a test walked a whole night in both lock modes and wrote which commands `can`/`blocked` allow at every step (`tests/night/fixtures/command-matrix-*.json`). The same fixtures pass after the split. Then finding 12 was fixed on its own, and the fixtures changed in exactly one row per mode (`lock` after a sudden-death reveal). Handlers change the night only through a `Work` object made inside the engine's one `run()` commit; deep-readonly types on the model were judged not worth their cost.
- **LI-017, what the three clients had in common.** Console and phone each had an identical `pool()`; the phone had generation keys; both kept screens built once and hidden (`mountParts` and `mount`, the console showing a microtask later, the phone at once with a view copy per screen). These now share `public/shared/parts.mjs`, keeping each client's timing. The display keeps its own 30 ms blank swap between phases (it is the only client that animates a swap). Its error listener used to remount on any error, endlessly; now only errors from `/vendor/arrow/`, `/static/display/` or `parts.mjs` count, at most 3 a minute, and the old tree is disposed first. `window.LockInDisplayRecovery` shows the counts. The stress check (`tests/display/stress.cjs`) has a recovery check.
- **LI-021.** Runtime files moved to `assets/` with `git mv`; public URLs are unchanged. Design notes and wireframes stay in `docs/design/` and link to `assets/`. Copy pools are now edited in `assets/copy.en.json`.
- **Not done, on purpose:** generating the three derived-token copies (parity tests already hold them equal), a per-release service worker cache name (network-first already), splitting the big client modules, and any Arrow upgrade. Each is listed in REVIEW.md with its reason.

## Release: sharing the VPS with other apps (2026-11-24)

Lock-In may share a VPS with other apps behind one Cloudflare tunnel. Checked deploy/ and RELEASE.md for that case:

- **Port 8080 is a common default** (other apps on a shared server often use it). Lock-In would fail to bind and restart forever, and `setup.sh`'s check of `/api/ping` could pass on the other app's answer. Fix: `setup.sh` refuses a port another program listens on (`ss -ltnp`), and the ping check now needs `"app":"lockin"` in the answer.
- **Log retention was server-wide.** `journald.conf.d/lockin.conf` set 30 days for every app's logs. Fix: the service logs to its own namespace (`LogNamespace=lockin`, systemd 245+), and the 30-day file is `/etc/systemd/journald@lockin.conf`. Logs are read with `journalctl --namespace=lockin`.
- **The rate-limiting rule matched paths on the whole domain.** Fix: the expressions include `http.host`. Free plan allows one rate rule per domain, so RELEASE.md says to check none is in use.
- **CPU:** `CPUQuota=150%` beside `MemoryMax=1G`, the same caps as the other apps.
- RELEASE.md: reuse an existing tunnel (add a hostname, no second `cloudflared`); zone settings are shared, so check rather than change.
- **Off-server copy to R2 (Cas chose it, 2026-11-24).** Backups on the VPS's own disk die with it. `deploy/offsite.sh` uploads the newest archive with `curl --aws-sigv4` (no new package or runtime dependency), run by `lockin-offsite.service` from the backup's `OnSuccess=`. Credentials: `/etc/lockin/r2.env`, root `0600`, passed with `LoadCredential=` and to curl on stdin, never argv; the file is parsed, not sourced. Idle until that file exists. Retention is the bucket's 30-day lifecycle rule. Tested with a stand-in curl, not yet against real R2: the first VPS run is its test.

## Release: setup kit on the release, program in /opt (2026-11-24)

Cas asked for the server install to match the other apps on the shared VPS: one release download, no git, and the program under `/opt` (Cas agreed both before 1.0.0).

- **`lockin-deploy.tar.gz`** is now a release asset with a `.sha256` and a build attestation: `deploy/` at the tag, packed reproducibly (sorted, owner 0, the commit's time, `gzip -n`). The server fetches it with `curl` and checks it with `sha256sum -c`.
- **Program in `/opt/lockin/`** (binary `lockin`, `lockin.previous`, scripts in `scripts/`). Settings stay in `/etc/lockin`, data in `/var/lib/lockin`, so nothing in the data moves. `setup.sh` copies a `/usr/local` install (from v0.2.0) to `/opt/lockin`, installs the new units, restarts, and removes the old files only after the new install answers its health check.
- Not yet run on the VPS: the v0.2.0 server moving to 1.0.0 is its test.

## Last Call UI rework (2026-11-26)

Cas's new design system, **Last Call** (Design System and Design Canvas artifacts), replaces the
Chalkboard look on all three clients. Decisions and evidence:

- **Branding follows the design system** (Cas, decision card): a venue sets its name, logo, one
  main colour, the countdown style (number, ring, bar, dashed, flip; default ring) and a TV
  picture. Fonts are fixed (Funnel Display and Funnel Sans). Older theme files still load; their
  extra colours, fonts and `displayBackground.colour` are ignored. Font uploads are gone.
- **Contract additions** (additive): `Common.venue.countdown` and `QuestionPublic.answeredIds` (which
  teams have answered, never what, so the display can fill their bubbles).
- **One countdown** (`public/shared/countdown.mjs`) on display, phone and console. Both clients
  compute seconds from the same server timer, which fixes the display/phone mismatch; before the
  start it shows the full time, dimmed.
- **Cleanup** (Cas: remove leftovers of the previous design): `docs/design/` (wireframes, tools,
  branding and moments notes, images) and the old Caveat Brush, Alfa Slab One, Bebas Neue and
  Atkinson Hyperlegible fonts are removed; the copy-pool placement notes moved to `docs/COPY.md`;
  `docs/DESIGN-SYSTEM.md` is rewritten for Last Call; the old phone screenshots in
  `tests/phone/screens/` are no longer committed. Earlier entries above that point at
  `docs/design/` describe the history and are left as they were.
- **Deviations** are listed in docs/DESIGN-SYSTEM.md section 6.

## Release: tag on version bump (2026-11-28)

- **Decision (Cas, 2026-11-28):** releases tag themselves. `release.yml` also runs on a push to
  `main` that changes `package.json`; if `v<version>` is not a tag yet, its `tag` job tags that
  commit with the workflow token and the `release` job builds and publishes it. A tag made with
  the workflow token starts no second run, which is why both steps are in one workflow.
- **Why:** a hand tag pushed before the version PR merged (v0.3.4, 2026-11-28) pointed at a
  commit still saying 0.3.3; the version check refused it, but it took a delete and retag.
- Hand tags (`v*.*.*`) still release, and the version check still refuses a mismatch. A
  `package.json` change that keeps the version (a dependency bump) finds the tag and does nothing.

## How Lock-In works page (2026-11-28)

- **Decision (Cas, 2026-11-28):** the connections diagram becomes a console page, `/host/how`
  ("How Lock-In works"), linked from the home page and the Displays tab in Venue settings
  (Cas picked "Both"). Not a nav item.
- Static page: inline SVG in `public/host/how/index.html` drawn with the venue tokens, so it
  follows the venue colour; `how.js` writes this server's own address (`location.host`) into the
  `[data-address]` spots. No hosting or stack names on the page, on Cas's request.
- No data or schema change: the page reads nothing from the server.

## Sound and video clips (2026-11-29)

- **Decision (Cas, 2026-11-29):** build sound and video clips (H-24, H-25, T-21) before 1.0, not
  at Launch. Clips play **on the display only**, through the pub speakers; the host starts them
  from the console (Play, Pause, Restart). Pictures may still show on phones. Phones show a
  quirky line per clip type instead (copy pools `clip_video`, `clip_audio`).
- **Limits (Cas, 2026-11-29, decision card):** video 50 MB, sound 10 MB. Video MP4 or WebM; sound
  MP3, M4A, OGG or WAV. No transcoding: the server checks the container by first bytes only.
- **Schema:** `Media.kind` is now `"image" | "audio" | "video"` (quiz files stay
  `lockin.quiz/1`: older Lock-In versions already treated an unknown kind as "not ready", never
  a crash). Engine state gains `clip` (where the clip is) and `questions[id].clipLine`; views gain
  `QuestionPublic.clip` and `NightInfo.clips`; commands `clip.play`, `clip.pause`,
  `clip.restart`. TECH-SPEC 1.2, 5.2, 7.2, 7.5, 9, 10.3 and 12.2 are updated.
- **Where the clip is** is kept on the server (playing from `positionMs` at server time `at`, or
  paused), so a display that reconnects carries on from the right place, and the console shows
  the position. The engine drops it after any change once its question locks or leaves the
  display, so a clip never plays over the lock screen or the next question.
- **Autoplay on the TV:** browsers refuse sound before a press on the page. The display asks for
  one press of OK in the lobby (only when the quiz has clips), and if `play()` is still refused it
  shows a focused "Press OK to play the clip" button. The clip then starts from where it was when
  it was refused, not from where the server's clock has got to. The console can't see that the
  display is waiting; the host sees it on the TV (the console's clip box says so).
- **Body limit:** `maxRequestBodySize` rises from 6 MB + 64 KB to 50 MB + 64 KB so a video upload
  can arrive. Every route still stops reading at its own limit (SA-02); only the signed-in media
  upload reads up to 50 MB. Cloudflare's free plan caps uploads at 100 MB, so this fits.
- **Clips are served in byte ranges** (`serveRanged` in `static.ts`, from disk, not read into
  memory), on `/media/q/:id` and the builder's `/media/quiz/:quiz/:file`.
- **Not in this change:** a clip on a phone, trimming or start times, and the display telling the
  console it is waiting for OK. Each can follow if wanted. (Replay at the reveal followed the same
  day: see "Bonus points and clip replay".)
- Browser check: `tests/e2e/clips-browser.ts` (in `tools/browser/checks.ts`). Headless Chromium
  ignores `--autoplay-policy`, so the check puts the strict rule in the page.

## Leaderboard commentary and copy pool editing (2026-11-29)

- **Decision (Cas, 2026-11-29):** leaderboard commentary goes on the backlog in two layers, both
  Launch:
  - **T-23, rules, no AI.** The server spots moments from the scores (a runaway leader, two
    teams neck and neck, a team climbing fast, last place, and similar). Each moment has its own
    pool in `assets/copy.en.json` and shows a random line from it, the same way as the other
    copy moments (S-10). Works offline. Shown on the display; phones are still open.
  - **T-24, AI.** Same rank as the AI features H-32 and H-33. AI writes fresh lines for the same
    moments with the real team names and scores. The host can switch it off, lines are moderated
    so nothing rude reaches the pub screen, and the T-23 pools stay as the fallback.
- **Decision (Cas, 2026-11-29):** H-23, editing copy pools in Venue settings, moves from Launch
  to Later. A venue theme file can still replace or add to any pool (S-10).
- No code, data or schema change yet: these are backlog entries. When T-23 is built, the new
  moment pools and the moment rules belong in `assets/copy.en.json` and the docs in the same
  change.

## T-23 leaderboard commentary built (2026-11-29)

- **Decision (Cas, 2026-11-29):** the commentary shows on the **display only**. Phones get no
  leaderboard line any more (they used to show the `lead_change` / `close_race` line too), because
  some moments tease a team (a big drop, the wooden spoon) and a phone is that team's own screen.
- **Where:** `src/server/night/commentary.ts` (pure: spots the moments), called from
  `showLeaderboard` in `flow.ts`. Moments, thresholds and pools: `docs/COPY.md`, "Leaderboard
  commentary".
- **Six new pools** in `assets/copy.en.json`: `three_way`, `runaway_leader`, `final_round`,
  `round_best`, `big_drop`, `wooden_spoon`. The four older leaderboard pools stay as they are.
- **No repeats:** the moment behind the line is kept in the night state (`leaderboardMoment`), and
  the next leaderboard puts that kind last, unless it is news (tie breaker, lead change, one round
  to go). So a runaway leader doesn't get a "runaway" line after every round.
- **Fallback:** when a moment's pool is missing, or all its lines are skipped (a `{n}` below 2),
  the next moment is tried. With no moment there is no line.
- **Fix found while building:** a leaderboard with nothing to say kept the previous round's line
  (for example "New leaders: X" a round later). It now shows no line.
- **Contract kept:** `rules.leaderboardLine` (TECH-SPEC 8, a Cas-agreed contract) is unchanged and
  still exported, but the engine no longer calls it. Removing it is a contract change for later.
- **Data:** no SQLite change. `nights.state` is JSON and gets one optional field,
  `leaderboardMoment` (absent on older nights, read as none).
- **For T-24:** the AI layer can take `leaderboardMoment` (key, team ids, number) plus the
  standings, write a line, and fall back to these pools when it is off, offline or refused.

## Returning teams and hall of fame (2026-11-29)

- **Moved to MVP (Cas, 2026-11-29):** returning teams (S-23) and the hall of fame (H-21), for the pilot. The league (H-20) stays Launch. Members stay anonymous: no accounts (S-24 Later, S-25 Won't).
- **Design Cas agreed:** the phone keeps a team key after joining and next night asks "Playing as <team> again?"; Venue settings has a Teams tab to rename, merge and retire teams; the lobby marks a new name that matches an earlier team and the host confirms with one tap ("Same team"); the hall of fame counts by team, not name.
- **Storage (Cas, 2026-11-29):** a new SQLite table `venue_teams` and a `teams.venue_team_id` column (migration 002, TECH-SPEC 6.2a), not a plain file: phones and Quiz End write it during a night, next to the nights and results it links to. Nights saved before the migration are linked by team name once.
- **What the hall of fame shows:** most wins, most nights played, recent winners (last 10). A night counts once it reaches Quiz End, as in History; a shared first place is a win for each team. On History, a Hall of fame tab; on the holding page, a "fame" panel (top 5 by wins, last 3 winners), skipped until a night has results.
- **Ranking is fixed (Cas agreed, 2026-11-29):** wins, then fewer nights played, then the latest win. Points are not compared across nights (quizzes differ in length). A venue choice of ranking can come with the league (H-20).
- **Details decided while building:** a team's name across nights is the name it last played under (a rename tonight renames it), unless the host renames it in the Teams tab; History keeps each night's own name. Retired teams keep their record in the hall of fame and can be brought back. A merge can't be undone, and is refused for two teams that played the same night or a team playing tonight. A venue file saved before this change keeps its own holding panel list, so the fame panel is off there until the host ticks it.
- **Finding:** the engine reads venue settings at most every 2 s (`Engine.venue()` cache), so a night opened within 2 s of saving Venue settings uses the old ones. Pre-existing; the browser check waits 2.5 s.
- **Checks:** `tests/night/roster.test.ts` (engine), `tests/night/roster-routes.test.ts` (API), `tests/server/db.test.ts` (migration and backfill), `tests/e2e/returning-teams-browser.ts` (real browser, in `tools/browser/checks.ts`).

## Paper mode (2026-11-29)

- **Asked by Cas (2026-11-29), built for the pilot:** H-29 moved from Later to MVP.
- **Per team, not per night:** a night can mix phone and paper teams; an all-paper night works too. The display still runs questions, reveals and leaderboards.
- **Joining:** the host adds paper teams in the lobby by name (lobby only, like phone joins). The name box suggests teams that played here before; picking one links it to that venue team, so returning teams and the hall of fame (S-23, H-21) carry on. A typed name that matches gets the usual "Same team" hint.
- **Marking:** per question, ✓ / ✕ for each paper team (`mark.team`). Closest questions need what the team wrote, so the host types the number or date in (`answer.paper`) and the closest marking runs again for every team. The server also takes a typed value for other types (marked as a phone's would be); the console only asks for it on closest questions, to keep marking quick.
- **Schema:** `teams.paper` (migration 003, TECH-SPEC 6.2b). No new table.
- **Answer sheets (Cas chose "Yes, a simple sheet", 2026-11-29):** printed from the lobby with the browser's print dialog; no PDF library. The sheet has no questions (they stay on the display), only round titles and numbered lines, the joker box when the quiz has the joker, and three tie-breaker lines.
- **Details decided while building:** a paper team's joker is played by the host from its team tools. A paper team never counts as offline, and the "answered" counts and the "everyone's in" line count phones only (a night with no phones never says everyone's in). A phone whose team key or name belongs to a paper team tonight is told the team is on paper and to ask the host.
- **Marking layout:** paper teams show only in the "On paper" list, not in the answer groups with the phones, so a typed closest value doesn't list the team twice.
- **Not built:** switching a team between phone and paper mid-night (a phone that dies can still move to a new phone).
- **Checks:** `tests/night/paper.test.ts` (engine), `tests/server/db.test.ts` (migration), `tests/night/command-matrix.test.ts` (guards, fixtures rewritten), `tests/e2e/paper-browser.ts` (real browser, in `tools/browser/checks.ts`).

## Themes: switcher, export and import (2026-11-29)

- **Asked by Cas (2026-11-29):** theme export and import (H-22, moved from Launch to MVP), plus a theme switcher. **Who can use it (Cas, 2026-11-29):** anyone with the console login, in Venue settings. One server is one venue, and the login can already change all of Branding.
- **Design:** `theme/theme.json` stays the theme in use, so every screen, the hand-copy rule (S-09) and old installs work as before. Saved themes are more theme files in `theme/saved/`. The theme file gained one optional field, `label` (the theme's own name); a file without it still loads. The saved copy of the theme in use follows every save, so switching never loses a change. A theme with no name has to be named before switching away from it. No database change.
- **Export format:** one JSON file (theme plus its pictures in base64), not a zip as TECH-SPEC once said: Bun has no zip writer and the rules allow no runtime deps. A logo (2 MB) and a TV picture (5 MB) make at most about 10 MB, so imports are capped at 12 MB.
- **Import checks:** the theme by `validateTheme`, each picture by `checkAsset` (first bytes, type, size) and stored under a new content name, so a file can never name a path or overwrite a file. Prizes and the poster are venue settings, not theme, and are not exported.
- **Venue data:** test themes for a real venue (like the pilot pub) are made as export files outside the repo, never committed.
- **Lock-In default (Cas, 2026-11-29, found on 0.3.7):** there was no way back to Lock-In's own look once custom themes were in use. A built-in "Lock-In default" row now sits first in the Themes tab (`POST /api/theme/default/use`); it is not a file in `saved/`, so it can't be renamed, exported or deleted. Switching to it drops the venue name and logo from the screens until another theme is used.
- **Checks:** `tests/branding/themes.test.ts`.

## Console password and display controls (2026-11-29)

Cas picked three console items: change the password in the console, a "display connected" indicator, and unpairing one display at a time.

- **Unpair one display was already built** (audit Batch 2, SA-11: `display.unpair { id }`, the list under Pair a display and on Venue settings, Displays). Checked on main before starting. What was missing was reaching it during a quiz: the pairing card was only on the idle and lobby screens (run sheet finding above). The new Displays dialog fixes that.
- **Display connected:** a pill in the Run night top bar on every screen while a night is open, from `HostView.displays.connected` (stored pairings and session-opened displays connected now): "Display connected", "N displays connected", or a warning "No display connected". It opens a Displays dialog holding the same pairing card, so a TV that drops off or loses its pairing mid-quiz can be paired again on the spot. Night menu has "Displays: pair, check or unpair". No contract change: the counts were already in `HostView` (sent to hosts at most every 250 ms, and on every display connect and disconnect). Logic in `displayStatus` (`public/host/run/logic.js`).
- **Change password:** `/host/password` (a "Password" link beside Sign out; not in Venue settings, which a parallel thread is changing). `POST /api/auth/password { current, password }` needs the session and the current password. Wrong current passwords use the sign-in limiter (same per-IP key, so login and change share 5 a minute) and log `password_change_failed`; success logs `password_changed` with the count of other sessions signed out (never the password). Rules as setup: 8 to 200 characters, must differ from the current one.
- **Which sessions end (decided while building):** every other session, not this one. Deleting all sessions would also unpair a display opened from this laptop (D5) in the middle of a night. Other consoles get `bye signed_out` at once (through `Auth.onSessionsDeleted`, as with sign-out). The session is kept rather than rotated: the request proved the password, and rotating would unpair the session's display. Displays paired by code are not touched.
- **Schema:** no new data. `auth.json` keeps `{ passwordHash, setAt }`; `setAt` is shown on the page as "Last set …" (`GET /api/auth/password`). TECH-SPEC 9.2, 12.1, 12.2, 12.6 and the security log events, REQUIREMENTS S-03 and the RUN-SHEET are updated.
- **Checks:** `tests/server/password-change.test.ts` (session needed, wrong current password and the limit, rules, other sessions and their sockets signed out while this one carries on, old password refused, Origin check, page gate), `displayStatus` in `tests/host-run/logic.test.ts`, and `tests/e2e/console-controls-browser.ts` in `tools/browser/checks.ts` (pill in the lobby and mid-quiz, warning when every display closes, Unpair from the dialog mid-quiz, password change in a real browser with a second signed-in browser sent to the login page).

## Host approval (2026-11-29)

- **Asked by Cas (2026-11-29): "Host approval - let's implement".** H-37, MVP. Closes the gap noted under the pairing fixes: a room code passed on outside the pub.
- **A venue setting, off by default** (`venue.json` `joinApproval`, set on Venue settings, Teams: "Ask me before a new team joins"). It applies from the next join, not only to new nights.
- **How it works:** a new team's phone joins as usual but waits ("Waiting for the host to let you in"). The lobby shows a "Waiting to join" card at the top with Let in and Turn away. Teams still waiting at Quiz Start are turned away. A turned-away phone shows "The host didn't let your team in" and forgets its token and the team key it got.
- **Never asked twice:** the waiting phone has its token, so a reload, a reconnect or a server restart finds it still waiting, and once in it reconnects like any team. Rejoin and move codes are never asked about.
- **Returning teams, a setting (Cas, 2026-11-29):** "Teams that played here before come straight in" (`regularsStraightIn`, on by default) under the main switch. On: a phone joining with its team key ("Playing as X again?", S-23) skips the wait. Off: it waits like a new team, and the card shows its "Back again" record. Paper teams are added by the host, so they always come straight in.
- **Privacy:** a waiting phone gets the unbound view (SA-07) plus its own name. It sees no room code, team names, prizes or rejoin code until it is let in, and it can't play a joker.
- **Mid-night joins:** none to approve. Joining closes at Quiz Start as before (`joining_closed`).
- **Details:** waiting teams hold their name and count toward the team limit. The host can rename or remove a waiting team. Turning the setting off leaves teams already waiting on the card. The display never shows a waiting team and says hello only when it is let in.
- **Schema:** `teams.waiting` (migration 004, TECH-SPEC 6.2c). New host commands `team.accept`, `team.decline`; bye reason `declined`; `HostView.waiting`, `HostView.joinApproval`, `TeamSelf.waiting` (TECH-SPEC 7.2, 10.3, 11.2b). Security log: `team_waiting`, `team_accepted`, `team_declined`.
- **Checks:** `tests/night/approval.test.ts` (engine), `tests/server/db.test.ts` (migration), `tests/night/command-matrix.test.ts` (guards, fixtures rewritten for the two lobby commands), `tests/phone/logic.test.ts` with the new `team/lobby-waiting` fixture, `tests/e2e/approval-browser.ts` (real browser, in `tools/browser/checks.ts`).

## Quiz dates and last run (2026-11-29)

Cas asked for "Last used" in the Quizzes list, plus a date on each quiz so the list shows past and future quizzes.

- **Quiz file:** `date?: "YYYY-MM-DD"`, after `title` (TECH-SPEC 5.2, `isQuizDate` in `src/shared/formats.ts`). A local calendar date with no time or time zone, since it is the pub's own date. Optional, so every existing quiz file stays valid with no migration. The builder sends `""` when the field is cleared and the server drops it. A date that is not a real day (`2026-02-30`, `5 Dec`) is refused on save (`400 invalid_quiz`, path `date`); a hand-edited bad one makes the quiz not ready and the list shows no date. A night's snapshot carries the date along unchanged.
- **Duplicate leaves the date behind** (decided while building): a copy is usually for another night.
- **Last run** comes from the database, not the quiz file: `MAX(started_at)` and `COUNT(*)` from `nights` per `quiz_id`, counting only nights that reached Quiz Start (one opened and closed in the lobby is not a run). Read in `services.ts` and passed to the store as `runs()`. No schema change: `nights.started_at` already existed. `GET /api/quizzes` adds `date`, `lastRun`, `runs`, `inUse` (TECH-SPEC 9.2).
- **What "Upcoming" and "Past" mean** (decided while building): Upcoming = the planned date is today or later (the browser's local day), soonest first. Past = the planned date has gone, or the quiz has no date but has been run, most recent first. A quiz with no date that was never run shows under Any date only. A quiz reused with a new future date is Upcoming even though it ran before.
- **Library:** a "Date" filter (Any date / Upcoming / Past) beside All / Ready / Needs work, and Date and Last run columns ("Today", "Sun 6 Dec"; "Nov 26 · 2 nights", "Running now", "Never"). Below 768 px the two columns fold into a line under the title. Rows are reordered for Upcoming and Past (keyed rows, no Arrow errors in Chromium).
- **Run night, Open a night (Cas asked, 2026-11-29):** the planned start there is a time of day for tonight, so a quiz's date can't fill it. Instead the picker selects the ready quiz planned for today first (after the Library's `?quiz=`; `pickOpenQuiz` in `public/host/run/logic.js`), shows each quiz's date ("Today", "Sun, Dec 6"), and says so when the picked quiz is planned for another day (it can still be run).
- **Checks:** `tests/quizzes/api.test.ts` (save, clear, field order, bad dates, hand-edited date, duplicate, last run and run count, in use), `tests/quizzes/page-helpers.test.ts` (`whenGroup`, labels) and `tests/e2e/quiz-dates-browser.ts` in `tools/browser/checks.ts` (builder sets and clears a date, library columns, filters and order, phone width, Open a night picks today's quiz and notes another day's), `pickOpenQuiz` in `tests/host-run/logic.test.ts`.

## Bonus points and clip replay (2026-11-29)

- **Decisions (Cas, 2026-11-29):** H-28 bonus points moved from Later to MVP. The joker keeps
  doubling everything a team scores in its joker round, bonus points included (a right 3-point
  question scores 6). Clips can be replayed at the reveal: host-started, display only.
- **Schema:** quiz files gain an optional `Question.points` (whole number 1 to 10; missing = 1),
  still `lockin.quiz/1`. An older Lock-In ignores the field and scores the question 1. The
  builder writes `points` only when it is above 1. No SQLite change: the night's quiz snapshot
  carries the points, and `results.round_scores` already stores points, not answer counts.
  Contract changes (agreed as part of the feature): `ScoreInput.points` (optional map, rules
  8.3), `QuestionPublic.points`, `HistoryDetail` round questions gain `points`. TECH-SPEC 5.2,
  7.2 (`clip.*`), 8, 8.3, 9.2 and 10.3 and REQUIREMENTS H-24 and H-28 are updated.
- **Sudden-death questions** have no points field in the builder and are scored 1 in views (they
  never add to totals). A file that sets `points` on one is valid; it is ignored.
- **What else reads points:** round wins, the tie breaker, the hall of fame (wins) and the T-23
  commentary all read standings, so they follow bonus points with no change. Commentary
  thresholds (a runaway leader is 5+ points clear, a three-way fight is within 2) stay as they
  are; with big bonuses they fire a little less often.
- **Closest** questions give their points to every team marked right; with a paper team typed in,
  the closest marking runs again for everyone as before.
- **Where points show:** display "Bonus · 3 points" pill over the question and "· 3 points each"
  on the reveal's tally; phone "Bonus: 3 points" (", 6 with your joker" when the team's joker is
  on this round); console after the question's place ("· 3 points") and on the reveal; builder
  round page lists bonus questions and the round's total; printed answer sheets mark bonus lines
  ("3 pts").
- **Clip replay at reveal:** `clipQuestionOnScreen` also returns the question being revealed when
  it has a clip, so `clip.play`, `clip.pause` and `clip.restart` work there. The reveal starts
  with the clip stopped (a clip from asking is always dropped at the lock), and moving to the next
  answer drops it. The display shows the clip slot beside the answer only once the host has played
  it, so reveals without a replay look as before. The console's clip box on the reveal says "Play
  again on display".
- Tests: `tests/night/bonus-points.test.ts` (real rules: joker x bonus, closest bonus, paper team),
  `tests/rules/standings.test.ts`, `tests/quizzes/draft-ready.test.ts`, the replay test in
  `tests/night/clips.test.ts`, and `tests/e2e/clips-browser.ts` (bonus pill on display and phone,
  builder Points, Play again at the reveal plays beside the answer and stops on the next answer).

## Console as an installable app (2026-11-30)

- Cas asked for it (2026-11-30). The console gets its own manifest at
  `GET /host/manifest.webmanifest` (`hostManifest()` in `src/server/phone/index.ts`, next to the
  phone's): id, scope and start page `/host`, so it installs as a separate app from the team phone
  (id `/`). Name is the venue name + " host" (Lock-In host without a theme), short name "Quiz
  host", the venue logo first and Lock-In's icons as the fallback, Ink colours, no orientation
  (laptop or tablet).
- The route is public, like the phone's: browsers fetch manifests without cookies. It holds only
  the venue name and logo, which the phone manifest already shows.
- **No service worker.** Current Chrome, Edge and Safari install without one, and the console
  must always talk to the server, so nothing is cached for it. The phone worker (scope `/`) only
  answers for phone pages and shell files, so it leaves `/host` and the new manifest alone.
- Every console page (including sign-in and setup) links the manifest and Lock-In's
  apple-touch-icon, with the iPhone/iPad home-screen title "Quiz host" (static: console pages are
  plain files, not personalised like the phone page).
- No data or schema change. No new requirement ID (parallel threads are adding H-38 onwards).
- Tests: `tests/phone/host-manifest.test.ts`.

## AI features: agreed plan (2026-11-30)

Brainstorm with Cas on 2026-11-30, before building. Covers H-32 (generator), H-33 (checker), T-24
(AI commentary) and a new feature, H-38 (marking help). Cas's plan is to build and release all of
them before `v1.0.0`, so they move from Launch to MVP. Nothing is built yet.

### Decisions (Cas, 2026-11-30)

- **Off by default.** One main "AI help" switch in Venue settings, with a switch for each feature
  under it. All off. Setting a key turns nothing on by itself.
- **Cost copy.** The settings say plainly that the venue pays the AI provider on its own key and
  Lock-In takes nothing. They give example prices (for example "a round of 10 is about 5p") and
  suggest also setting a hard limit in the provider's own console.
- **Spend cap.** A monthly cap in Venue settings, default **$5**. Lock-In adds up its own estimate
  from the token counts each reply reports and shows a running total in the console. Once the
  cap is reached, AI calls stop until the next month and every feature falls back as if AI were off.
- **One provider for 1.0: Anthropic.** It sits behind a small adapter so another provider can be
  added later as one more file (an "OpenAI-compatible" adapter would also cover local models such
  as Ollama). Models are not a venue setting. Lock-In picks one per feature, and the server can
  override it (for when a model is retired).
- **Plain HTTPS (`fetch`), no SDK.** This keeps the no-runtime-dependencies rule. Features call
  one internal function, roughly `ask({ system, prompt, jsonShape, webSearch, maxTokens })`. Each
  provider adapter turns that into its own HTTP request, and handles timeouts, retries and token
  counts.
- **Suggest, never decide.** No AI output changes a quiz, a mark or a score without a host tap.

### The features

Cas wants role names, pub themed. **Agreed (Cas, 2026-11-30):** Brewmaster, Bouncer, the Ref, the
Regular. Buttons stay plain ("Brew questions", "Check questions").

| Role | Req | Where | What it does | Model |
|---|---|---|---|---|
| **Brewmaster** | H-32 | Builder | Writes questions for a round | Sonnet 5.5 |
| **Bouncer** | H-33 | Builder | Checks questions and answers before the night | Sonnet 5.5 + web search |
| **The Ref** | H-38 | Run night, marking | Points out near-miss answers that are likely right | Haiku 5.5 |
| **The Regular** | T-24 | Display, leaderboard | Writes some of the leaderboard lines | Haiku 5.5 |

**Brewmaster (H-32)**
- From a round: the host opens Brew and picks the number of questions, the question type or types
  (one, several or a mix), difficulty and "family friendly". The round title is the topic. The
  round's existing questions are sent too, so it doesn't repeat them.
- Results come back **already checked by Bouncer**, each with ✓ or ⚠ and the reason. The host
  ticks which to keep (or all); the ✓ ones start ticked (UI-86, Cas 2026-12-07). For the rest: "Brew again" (same count, avoiding the dropped ones)
  or write them by hand.
- **Suggest a question** is the same feature with a count of 1, started from a button in a round.
- Text, multiple choice, number, closest and date or time questions only. No pictures or clips.

**Bouncer (H-33)**
- The host selects questions (or all) and presses Check. Findings, most important first:
  1. wrong answer (with a source link),
  2. ambiguous: another answer could be right, or a multiple choice question has two right
     options, plus suggested extra accepted answers ("JFK"),
  3. out of date ("current champion"),
  4. spelling and clarity,
  5. doesn't fit the round theme.
- Each finding has Apply or Dismiss. Bouncer never rewrites the host's style.

**The Ref (H-38, new)**
- Text answers only. Today's marking queue already groups answers that aren't an exact match,
  closest first (TECH-SPEC 8.2). When a question locks, the Ref looks at those groups and puts a
  **"Likely right"** badge and a short reason ("misspelling of Kennedy") on the ones it rates as
  right. Those groups move to the top.
- The host still taps Correct or Wrong, which is the existing `mark.group`. Correct adds the answer
  to the accepted answers, as today. **No auto-accept** (Cas agreed): a wrong auto-award becomes a
  pub dispute.
- If the Ref is slow, off or over the cap, marking works exactly as it does today, with no badges.
- Team answers are sent to the provider; the setting says so.

**The Regular (T-24)**
- The T-23 rules still pick the moment. The Regular only writes the words, using the moment, team
  names and scores. **The code decides, not the AI.**
- **Mix (Cas):** roughly half the leaderboards get an AI line, at random. The rest get a T-23 pool
  line. A pool line is also used whenever the AI line isn't back in time, fails moderation (a
  word list, a length limit and the model's own check) or AI is off.
- The line is asked for when marking finishes, so it is ready when the host shows the leaderboard.
  Display only, like T-23. Team names are sent to the provider; the setting says so.

### Groundwork (shared, built first)

- **Key:** `ANTHROPIC_API_KEY` from the service's environment (a root-owned environment file on
  the server), never in the repo, the venue file or the console. The console shows only "AI: on",
  "off", "no key" or "key not working", plus a "Test" button.
- **Settings:** an `ai` object in `venue.json` (main switch, the four feature switches, monthly
  cap). Older venue files without it read as all off.
- **Spend:** a new SQLite table for usage per month and feature (tokens in and out, estimated
  cost), because nights write it. New migration, TECH-SPEC data section updated in the same change.
- **Network:** the systemd unit keeps `IPAddressDeny=any` and adds only Anthropic's published API
  address ranges to `IPAddressAllow` (checked against Anthropic's docs when building, including DNS). `RELEASE.md` explains the change. Without a key, nothing goes out.
- **No key, or AI off:** buttons are greyed out with one line saying why. A night never waits on AI.
- **Tests** use a fake provider. No real API calls in CI.

### Build order

1. **Groundwork**: adapter, settings, key, spend cap, systemd change, docs. One PR.
2. Then two threads side by side (different parts of the code, so fewer merge conflicts):
   - **Builder thread:** Bouncer first, then Brewmaster (which uses Bouncer).
   - **Night thread:** the Ref first, then the Regular.
3. Version bump and release (`0.4.0`), then Cas's device review before `1.0.0`.

### Groundwork: built (2026-11-30)

What the feature threads build on (TECH-SPEC 12.7, 6.2d, 5.4; RELEASE.md "AI help"):

- **Call it like this:** `app.services.ai.ask("bouncer", { system, prompt, jsonShape, webSearch })`
  returns `{ text, json?, usage, model }` or throws `AiError` with a `kind`. Check
  `app.services.ai.canUse(feature)` first to grey out a button (with `status().message` as the
  one line saying why). Every object in a `jsonShape` needs `additionalProperties: false` and
  `required` (structured output). Catch every `AiError` and carry on as without AI.
- **Models in code** (`src/server/ai/models.ts`): Sonnet 5.5 for Brewmaster and Bouncer (effort
  medium; 2 and 3 minutes), Haiku 5.5 for the Ref and the Regular (effort low; 15 and 10 seconds).
  The server can replace one with `LOCKIN_AI_MODEL_<FEATURE>`. Change a plan there if a feature
  needs it; the time limit is the whole call, retries included.
- **Key file:** `/etc/lockin/ai.env` (root, 0600), loaded with `EnvironmentFile=-` so the service
  starts without it, and kept apart from `lockin.env` because `setup.sh` rewrites that file.
- **Network:** `IPAddressAllow=160.79.104.0/23 153.61.224.0/22 2607:6bc0::/48` (Anthropic's
  published API addresses, checked 2026-11-30) beside `localhost`; DNS through the local resolver.
  systemd can only allow addresses, not host names, so another outside service (for example a
  question bank) can't simply be added to this list.
- **Venue settings, AI help tab** (`public/host/brand/ai.js`): status pill (On, Off, No key, Key
  not working, Can't reach Anthropic, Monthly limit reached), Test the key, the main switch and four
  feature switches with what each sends, the cost copy, the monthly limit and this month's spend
  per feature. Each feature has `built: false` there ("Coming soon"); its thread sets it to true.
- **Spend** is counted per UTC calendar month, as Anthropic bills. A failed call that was billed
  (cut short, declined) counts; a failed connection doesn't. The cap is checked before a call, so
  one call can take the total a little over the limit.
- **Refusals:** Sonnet 5.5 calls name Sonnet 5 (same price) as the server-side fallback.
- **Tests:** `tests/helpers/fake-ai.ts` (queue replies and failures, see what was asked) for
  features; the adapter is tested with a stand-in `fetch`. No test calls the real API. One manual
  check: a real request with a fake key came back 401 and showed "Key not working".

## Bouncer and Brewmaster: built (2026-11-30)

The builder side of the AI plan above (H-33, then H-32). TECH-SPEC 9.2 and 12.7 have the API.

- **Where.** A round's button row now has "+ Add question", "Import from Open Trivia DB", "Suggest
  a question", "Brew questions" and "Check questions"; Sudden death has "Check questions". With
  AI help off, no key, the feature off or the month's limit reached, the AI buttons are greyed out
  and one line under them says why, with a link to the AI help tab. Nothing is sent.
- **Jobs, not long requests.** A check with web searches can take a couple of minutes, past Bun's
  idle timeout and Cloudflare's 100 s. The POST returns a job id and the builder asks every 2 s.
  Jobs are in memory (15 minutes after finishing); one per feature at a time.
- **Bouncer.** Tick questions (all with text, by default), Check. Findings most important first,
  each with the question, the message, a source link, what Apply would do, Apply and Dismiss.
  Apply refuses ("edited since the check") when the host changed that part since. Dismissed
  findings are not remembered: a new check can raise them again (fine for 1.0; say if you want
  them remembered, which would need a place in the quiz file).
- **"Never rewrites the host's style"** is enforced in code as well as asked for in the prompt: a
  suggested question text that changes more than 20% of the characters (spelling) or 40%
  (clarity, out of date) is dropped and the finding shows without Apply. Wrong answers keep the
  answer type (a choice fix only moves the right option).
- **Brewmaster.** Count 1 to 10 a brew (brew again for more; a round holds 30), types (Mix, or any
  of the five), difficulty (Easy, Medium, Hard, Varied), family friendly (on by default). The round
  title is the topic and must be set. The round's question texts and everything already brewed
  for it are sent as "avoid". Results use the Open Trivia DB review list: tick, "Brew again to
  replace the rest", "Add N to the round" (fills blank questions first). Each shows ✓ Checked by
  Bouncer, ⚠ with the reason and source, or "Not checked" with why.
- **Decision made here (tell Cas):** the auto-check of brewed questions counts under Brewmaster's
  switch and spend, not Bouncer's, so Brewmaster alone still gives checked questions. The AI help
  tab says so.
- **Brewed questions have no `source`,** so no credit line on the display or phones; the model's
  note (a source or fun fact) becomes the host note.
- **Panels survive opening a question.** The round editor is rebuilt on every selection, so the
  check and brew panels keep their state per round id (and `review-list.js` got an optional
  memory) instead of losing paid-for results.
- **No data schema change.** Nothing new is stored: jobs are in memory, findings and brewed
  questions live in the page until applied or added, then they are ordinary quiz edits.
- Tests: `tests/ai/builder-ai.test.ts` (requests, prompts, findings and fixes, the style guard,
  brewed question mapping, jobs, routes with the fake provider, Apply and the review list memory).
  Checked in Chromium against an in-process server with a scripted fake AI: greyed out when off,
  ranked findings, Apply three, Dismiss one, open a question and back, stale Apply refused, saved
  quiz has the fixes, brew 3, ⚠ shown, brew again replaces only the unticked one, add to the
  round, Suggest a question. No page errors. Not tried against the real API from here.

### The Ref: built (2026-11-30, H-38)

- **When:** after any commit that locks questions (a host lock, the timer, a per-round lock, Quiz End,
  sudden death), the engine compares the night before and after and sends the newly locked text
  questions' pending phone groups to the Ref in one call (`Engine.askAi`, `src/server/night/ref.ts`).
  No changes to the lock code itself. Paper teams' answers aren't sent (they have their own rows).
- **What is sent:** question, accepted answers, the host's note, the typed answers (JSON-quoted,
  numbered). No team names. The prompt says team text is data, never instructions. The reply is
  structured (`likelyRight: [{question, answer, reason}]`), read back by number, so the model
  can't name a group that wasn't asked about. The reason is one line, at most 60 characters.
- **Where it lives:** `QuestionState.ref` (key -> reason) in `nights.state`, written in its own
  unit of work when the reply comes (so it survives a restart). "Checking" is memory only. No
  migration: `nights.state` is JSON and older nights simply have no `ref`.
- **Console:** a "Likely right" pill in the venue colour with the reason above the answer, those
  groups first among the pending ones (`sortGroups`), and one line under the marking hint
  ("The Ref is looking at these answers…", "The Ref thinks 2 answers are likely right. You
  decide.", "The Ref found nothing likely right here."). Accept and Reject are unchanged, so
  Accept still adds the answer to the quiz's accepted answers.
- **Without it:** off, no key, over the cap, failed, slow (15 s limit) or a bad reply: no badges,
  marking as before. A reply that comes after the night closed is dropped.
- Venue settings, AI help: the Ref's switch is live (`built: true`) and says what is sent.
- Tests: `tests/night/ref.test.ts`; fixtures `host/marking` (done) and `host/asking` (checking).

### The Regular: built (2026-11-30, T-24)

- **When:** on entering the reveal (marking is done), the engine draws `random() < 0.5` (Cas: a
  mix). Heads, it asks the AI for a line about the first T-23 moment the coming leaderboard has;
  tails, nothing is sent. The moment is worked out the same way `showLeaderboard` does.
- **What is sent:** the moment in words, the moment's team names, the top six names and totals,
  round N of M, the pub's name and up to two pool lines for the tone. Never answers. The prompt
  says names are data, never instructions, and to set `suitable: false` for a rude name.
- **The code decides:** at `leaderboard.show` / the last `reveal.next`, the AI line is used only if
  it is back, the moment is the same (key, teams, number), the Regular is still on, and it passed
  moderation: `suitable`, 8 to 120 characters, no link, @, # or emoji, no word from a block list
  (prefixes like "fuck", and whole words like "dick", so "Dickens" and "Arsenal" are fine), and
  it names a team from the moment. Otherwise the pool line. Skipping the reveal means a pool line.
  The prepared line is memory only (a restart: pool line).
- **Switches:** Venue settings, AI help, the Regular (now live; it says team names and scores go
  to Anthropic). Run night: "AI leaderboard lines tonight" in the Night menu, shown only when the
  Regular can run; it is `night.update { aiLines }` and kept in `nights.state` (`aiLines: false`),
  so a restart remembers it and the venue's switch is untouched.
- Display only, like T-23. Tests: `tests/night/regular.test.ts`; fixture `host/leaderboard-regular`
  has the switch.

## Per-team answer limit (2026-11-30)

Cas asked for an app-level limit on phone messages, on top of the Cloudflare rate rule. Players must never notice it, and a phone over the limit is slowed, not kicked.

What was there: SA-04 gave each non-host socket a budget (a burst of 20, then 10 a second, pings included). Over it, the socket got `bye protocol`, and `ws-client.js` stops for good on that reason, so one buggy burst would have locked a team's phone out until a reload. Reconnecting gave a fresh budget, so the cap did not hold across sockets.

What changed (`src/server/ws.ts`):

- **Over the socket budget, a message is dropped quietly**: not parsed, not answered. Only a socket that keeps flooding (`FLOOD_CUTOFF`, 200 messages dropped in a row) still gets `bye protocol`. A phone that is merely a bit fast gets messages through as the budget refills and is never closed. The 2,000-message flood test still closes the flooder (19 accepted), and the other 9 answers count in about 50 ms.
- **Answer changes are limited per team** (`answer.submit`, keyed on the team id so a reconnect does not reset it): a burst of 20, then 5 a second. Over it the change is refused with `too_many_tries` and the message "That's a lot of changes at once. Wait a second, then send your answer again." Nothing is written; the team stays connected and its last accepted answer stands. The phone sends one answer at a time and waits for the reply, so normal play (even 40 changes in a row) never reaches it; a test checks that.
- `TokenBucket` is a small shared helper on real time (`performance.now`). Full buckets are forgotten once 1,000 teams are remembered.
- No protocol change: `too_many_tries` already existed, and the phone shows any command error's message under the question.

## Open Trivia DB import, H-30 (Cas, 2026-11-30)

- **Asked by Cas:** an import in the builder, the same keep/replace pattern as Brewmaster, credit
  shown to the QM, on the display and on phones. Works with AI help off. H-30 moves Later -> MVP.
- **Flow.** A round's editor has "Import from Open Trivia DB" beside "+ Add question". The panel
  loads the categories from `api_category.php`; the QM picks category, how many (up to 50, and
  never more than the round has room for), difficulty, type (any, multiple choice, true or false)
  and, for multiple choice, whether teams pick from the options or type the answer. The preview
  lists each question with its options (right one in the venue colour), answer, category and
  difficulty. Tick the keepers, "Fetch more to replace the rest" swaps only the unticked ones in
  their places, "Add N to the round" fills the round's blank questions first, then adds at the
  end (30 at most). They become normal questions; "+ Add question" still adds your own.
- **Mapping.** url3986 decoding (`decodeURIComponent`; control characters dropped; Arrow renders
  text, never HTML). True or false -> a choice with options True, False. Multiple choice -> a
  choice with the options shuffled, or a typed answer with the right answer accepted. Anything
  over Lock-In's limits (300 / 100 characters) or with repeated options is left out, with a note.
- **Who calls opentdb.com: the QM's browser, not the server.** The AI groundwork pins the unit's
  outbound traffic to Anthropic's published ranges with systemd `IPAddressAllow`, which only
  takes addresses. Open Trivia DB publishes no fixed range, so a server-side call would need the
  VPS egress loosened or a forward proxy (a security change for Cas). Calling from the browser
  needs neither: only `/host/build` gets `connect-src 'self' https://opentdb.com`
  (`BUILDER_CSP` in `src/server/http.ts`); every other page keeps `PAGE_CSP`. Requests go with
  `credentials: "omit"` and no referrer, so nothing about the venue is sent. A self-hosted venue
  needs nothing extra either. Not checked from this container (opentdb.com is blocked here):
  that opentdb.com sends `Access-Control-Allow-Origin: *`; it is widely used from browser apps.
  If it ever stopped, the panel shows "Can't reach Open Trivia DB" and nothing else breaks.
- **Rate limit and token.** `public/host/build/opentdb.js`: one client per page, calls queued at
  least 5.2 s apart ("Waiting 4 s: Open Trivia DB takes one request every 5 seconds"); a session
  token (one request at a time, kept in `localStorage` with try/catch) so later imports skip
  questions already sent. Codes: 1 -> "hasn't got that many", 3 -> new token, 4 -> reset the token
  once and say repeats may come back, 5 -> wait and retry.
- **Schema (contract change, Cas's OK with the feature).** `Question.source?` / `DraftQuestion.source?`
  `{ name, licence?, url? }` in `formats.ts`, checked by `checkSource` in both the draft check and
  readiness, kept when the question is edited (share-alike). Old quizzes are unchanged.
  `QuestionPublic.credit` ("Open Trivia DB (CC BY-SA 4.0)" or null) and `NightInfo.credits`
  (tonight's distinct sources) in `protocol.ts`. TECH-SPEC 5.2, 10.3 and 12.4 updated.
- **Credits.** Builder: "From Open Trivia DB" tag on the question with the licence line, and
  "· Open Trivia DB" in the round's question list. Display: "Question: Open Trivia DB (CC BY-SA
  4.0)", small and muted, under the question, the reveal and the sudden-death question. Phones:
  "Questions from Open Trivia DB (CC BY-SA 4.0)" under "Powered by Lock-In" when the night has
  any. All always mounted and hidden when empty (Arrow pitfalls above).
- **Shared review list for Brewmaster.** `public/host/build/review-list.js` knows nothing about
  where candidates come from: `set`, `kept`, `unkept`, `replaceUnkept`, `tickAll`, `view`. Ticks
  live outside the reactive state so ticking never redraws rows; a generation in each row key
  gives fresh rows when the list changes. Brewmaster should reuse it (told the AI groundwork thread).
- Tests: `tests/quizzes/opentdb.test.ts` (decoding, mapping, client gap/token/codes, source
  checks, display and phone credits, builder CSP); fixtures `display/asking-credit`,
  `team/lobby-credits`. Checked in Chromium against the real server with opentdb.com mocked:
  fetch, tick, fetch more, add, autosave keeps `source`; no page errors.

## Demo quizzes for the device review (Cas, 2026-11-30)

Cas asked for a "Demo quiz" feature to help the full device review before 1.0: a simple quiz
for a quick end-to-end run, and a bigger one showing every Lock-In feature.

- **Where they live.** `assets/demos/quick-demo/` and `assets/demos/full-tour/`, each a normal
  `lockin.quiz/1` file plus `media/`. `assets/` is embedded in the binary, so every install has
  them. Nothing new in the quiz format, the venue file or SQLite: a demo becomes an ordinary
  quiz once added. Brewmaster, Bouncer and the Ref see them like any quiz.
- **Adding.** Quizzes, "Add demo quizzes" (also named in the empty library): a dialog with both
  demos ticked. `POST /api/quizzes/demos` (`src/server/quizzes/demos.ts`, `QuizStore.addDemo`)
  reads them through `app.files`, copies quiz and media into `quizzes/<free id>/`, and stamps
  `updatedAt`. The Full tour's date becomes the QM's own today (the browser sends `localDate()`),
  so it sits under Upcoming and Open a night picks it; no good `today` drops the date. Adding again
  makes a numbered copy. Demo media names (`flag.png`, `shapes.mp4`, ...) are not builder names,
  so the media sweep never removes them.
- **Quick demo:** 2 rounds x 4 (text, choice, number), 30 s timer, no halftime, no joker, one
  closest tie-breaker, no media.
- **Full tour:** 4 rounds: every answer type, datetime year/date/time with exact and closest,
  choice with 2 and 6 options, several accepted answers, host notes, bonus points (3 and 2),
  a 20-second and a 60-second own timer, 5 pictures, a video clip with beeps and a sound clip,
  joker on, halftime after round 2, three tie-breakers (closest with a picture, choice,
  closest). Prizes are not in quiz files (they belong to the night), so the review script says
  to set Default prizes.
- **Media is our own.** `tools/demo-media/make.py` draws the pictures with Pillow and makes the
  clips with ffmpeg: shapes, a clock, a plain flag, and "Twinkle, Twinkle, Little Star"
  (traditional, public domain) as sine tones. 131 KB in all.
- **Review script:** `docs/REVIEW-SCRIPT.md`, linked from RELEASE.md section 10: setup, a table
  of host / display / phone checks for the Quick demo, the Full tour's questions with what each
  tests and its answer, and settings to try separately (lock by round, range scoring).
- Tests: `tests/quizzes/demos.test.ts` (files valid and ready, media sniffed and small, embedded
  in the binary, the tour covers every feature, the route), `tests/night/demos.test.ts` (both
  demos played through the real engine and rules; the tour through halftime, jokers, bonus
  points, a clip and a tie settled by sudden death), browser check `tests/e2e/demos-browser.ts`.

## Sample themes: two made-up pubs (Cas, 2026-11-30)

Cas asked for two fictitious pubs as sample themes, one like a traditional old English pub and
one modern for a younger crowd, and to show them in the landing page's "Your look" section.

- **The pubs.** "The Magpie & Lantern" (traditional): brass `#e3b563` (10.4:1 on Ink), flip
  countdown, a round brass and cream pub sign with a magpie on a lantern bracket ("Free house,
  est. 1784"), and a TV picture of a back bar of bottles under lamplight. "Glitch & Tonic"
  (modern): hot pink `#ff4fa0` (6.4:1 on Ink), bar countdown, a "G&T" badge with an RGB-split
  glitch and pixel bubbles, and a TV picture of neon (sound wave, lime wheel, tall glass) on bare
  concrete. Names checked against pub listings: no pub with either name found. "The Crown" (the
  landing page's demo venue) and "The Hanks Arms" were avoided.
- **Own artwork.** `tools/sample-themes/make.py` draws everything (Pillow, numpy, fontTools,
  fixed seeds). Logo lettering is turned into outlines from OFL fonts (Liberation Serif Bold;
  Funnel Display 800 from `assets/fonts/`), so the SVGs fetch nothing and render the same
  everywhere. Logos 15 to 40 KB, pictures 25 to 60 KB WebP; tests keep them under 64 KB / 150 KB.
- **Copy lines.** Each theme adds a few lines to the `lobby`, `halftime`, `winner` and `goodbye`
  pools (mode `add`), so the pubs have their own voice on the TV. Branding saves keep them.
- **Adding.** Venue settings, Themes, "Add sample themes": a card with both ticked (only those not
  in the list yet). `POST /api/themes/samples` (`src/server/branding/samples.ts`) builds a theme
  export from `assets/sample-themes/<id>/` and runs it through `ThemeLibrary.importFile`, so the
  pictures are checked like uploads and stored with hashed names. Nothing switches until the
  host presses Use; a sample already in the list is skipped. Nothing new in the theme format, the
  venue file or SQLite: a sample becomes an ordinary saved theme once added.
- **Landing page.** "Your look" gains two pub cards (picture, logo, colour). Picking one sets the
  page colour and dresses the simulator's TV and phone with the pub's logo, name and TV picture
  under the same 78% scrim; a plain swatch puts The Crown back. `site/img/pub-*`.
- **Checks.** `tests/branding/sample-themes.test.ts` (files valid, contrast, sizes, route);
  `tests/e2e/sample-themes-browser.ts` (in `tools/browser/checks.ts`); previews with
  `bun tests/e2e/design-shots.ts <dir> sample:<id>`.

## Auto-run: starting the timer and showing the next question by themselves (Cas, 2026-12-01)

Cas asked whether "Show question" and "Start timer" are always clicks, and said yes to an
optional setting that automates them.

- **Where the settings live, and why.** Two new quiz settings, `autoStartTimer` (on/off) and
  `autoNextSeconds` (0 = off, 3 to 60), in the quiz file next to `lockMode` and `timerSeconds`.
  Venue settings > Quiz defaults already holds a whole `QuizSettings` for new quizzes, so the
  venue default and the per-quiz override come for free and follow the existing rule: a new quiz
  copies the defaults, an existing quiz keeps its own. A separate venue-level switch read at run
  time was not used: it would make two places decide one night, and the night already snapshots
  its quiz. Both screens put them in the Answers card (the sudden-death timer under Ties and closest numbers), keeping Quiz Settings to four cards in two rows (UI-42).
- **Behaviour.** See TECH-SPEC 7.5a. Timer: starts when a question shows (per-round: when the
  last one shows), never on a clip question. Next: per-question mode only, N seconds after any
  lock, never past the round's last question. The first question of a round, Finish the round,
  marking, the reveal and sudden death stay manual.
- **Stepping in.** Run night shows "Question N shows by itself in X s" with Hold
  (`question.hold`), the big button still shows the question at once, and the night menu has
  "Auto-run tonight" (`night.update { autoRun }`, kept in `nights.state` as `autoRun: false`).
- **Data.** Quiz file: two settings (old files load with both off). `nights.state`: `nextAt`,
  `autoRun`. No SQLite migration (state is JSON). Protocol: command `question.hold`, HostView `auto`.
- **Added the same day (Cas: "yes, but as a config option").** `suddenDeathAutoTimer` (sd.ask
  starts the timer, not for a clip) and `lockWhenAllAnswered` (locks on the last phone answer;
  per-round once the last question is shown; never while a paper team plays; no grace period).
  Both quiz settings, off by default, Lock early in Answers, the sudden-death timer under Ties; the tonight switch
  covers them too.
- **Tests.** `tests/night/auto-run.test.ts` (fake time): defaults and checks, off = as before,
  pause/resume with auto-start, clip waits, per-round, auto-next to the round's end, hold, the
  host's own Show question, tonight's switch, paper team + clip question, restart.

### Auto-run: start the quiz at the planned start (Cas, 2026-12-01)

Cas asked whether the quiz starts by itself at the planned start (it didn't: the planned start
only drives the holding-page countdown) and said yes to an optional setting.

- **Setting.** Quiz setting `autoStartAtPlanned` (off by default), in the builder's Quiz card next
  to Quiz date, and in Quiz defaults' "A new quiz" card. The tonight switch covers it.
- **Edge cases, and the choices.** No team in at the planned start: it doesn't start, and a team
  joining later doesn't start it either (otherwise the first team in would shut later ones out);
  the lobby says so and the host starts by hand. Teams waiting for host approval: it holds until
  none waits, because Quiz Start turns waiting teams away. No display connected: it starts anyway,
  since Quiz Start only reaches the round intro (Start round stays the host's) and a display that
  connects later shows the current screen. A planned start already past never fires at once.
- **Data.** `nights.state`: `autoStartAt`, `autoStartSkipped`. HostView `auto.start`, `startAt`,
  `startSkipped`. No migration. Tests: `tests/night/auto-run.test.ts` (7 more),
  `tests/host-run/logic.test.ts` (autoStartNote), the auto-run browser check (lobby note).

## Up to three posters per venue (Cas, 2026-12-01)

Cas asked for several posters per venue, with a limit of three, and for their order to be set
once they are uploaded (drag and drop). A full venue media library stays after 1.0 (Cas, 2026-11-27).

- **Data.** Venue file `holding.poster` (one, or null) became `holding.posters` (a list, at most
  `MAX_POSTERS` = 3). An old file's `poster` is read as a list of one and written back as
  `posters` on the next save; no SQLite change (the venue is a plain file). Protocol: NightInfo
  `poster` became `posters` (URLs). Upload kind stays `poster`.
- **Display.** Each poster is its own turn of the poster panel ("poster:0".."poster:2"), with its
  own dot, on the holding page and at halftime when "Also show the panels at halftime" is on.
  One poster or none is a single turn, as before.
- **Venue settings, Holding page.** A Posters card: one row per poster (thumbnail, drag handle,
  up/down, Change, Remove), "Add another poster" until there are three, "N of 3". Drag and drop
  uses the browser's own drag events (mouse); the arrow buttons are the keyboard and touch way.
- **Tests.** `tests/shared/formats.test.ts` (limit, order, old single poster, console copy of
  the limit), `tests/branding/routes.test.ts` (missing upload refused per poster, order kept),
  `tests/display/logic.test.ts` (one turn each, halftime). Browser: `tests/e2e/posters-browser.ts`
  (three uploads, drag, keyboard move, save, the display shows each in order, remove, phone width).

## Answers already right: a marking setting (Cas, 2026-12-02, UI-71)
- Cas asked whether the quizmaster has to mark every answer, even when it is right. They don't: exact matches (and every multiple-choice or number answer) are marked right at the lock, and the reveal only waits for pending answers. But Accept and Reject still showed on those rows, so it looked like they needed a tap.
- Cas asked for it to be a setting. **Venue setting** `venue.json` `checkAutoMarked` (default true, the old look), on Venue settings, Quiz defaults, card "Marking, every night": "Show Accept and Reject" / "Just mark them right". It is a venue setting, not a quiz setting, because it is about how this host likes to mark, not about the quiz.
- Off: a group marked right shows a Right badge and a **Change** link; Change opens Accept and Reject for that one group. Groups the host accepted collapse the same way.
- **Schema:** `VenueFile.checkAutoMarked` (formats.ts, TECH-SPEC 5.4), `HostView.checkAutoMarked` (protocol.ts, TECH-SPEC 10.3). No database change: marks are stored as before.

## No timer (Cas, 2026-12-02)

Cas asked for the timer to be optional.

- **Scope: per quiz.** One quiz setting, `noTimer` (off by default, so every existing quiz runs
  as before). Per round or per question was considered: a per-question "no timer" clashes with
  per-round lock mode (one round timer) and with auto-run, and a quizmaster who calls time out
  loud does it for the whole night. A question's own timer is kept in the file and comes back
  if the timer is switched on again. Per-round or per-question can be added later if asked.
- **How.** The engine's timer stays idle and the timer commands are refused; views send
  `TimerView.state: "off"` and `NightInfo.noTimer`. No new state field, no migration: the
  setting rides in the night's quiz snapshot. Details in TECH-SPEC 7.3a.
- **Auto-run.** Start-the-timer and the sudden-death timer do nothing without a timer; lock
  when everyone has answered and next question by itself still work, which makes a quick
  untimed night possible (last phone answer locks, next question follows).
- **Before this,** a host could already leave a question open by never pressing Start timer,
  but the display and phones showed the full time, dimmed, which looked like a timer that was
  about to run.
- **Tests.** `tests/night/no-timer.test.ts` (setting, views, refused timer commands, a
  question's own timer, auto-run, per-round, sudden death) and `tests/shared/countdown.test.ts`
  (off shows nothing); the settings tests now include `noTimer`.


## Pre-1.0 code review: triage (2026-12-02)

An independent code review of main `411014f` (v0.4.4), commissioned by Cas before 1.0, has 18 findings, R01 to R18 (report kept by Cas). Every finding was checked against main `411014f` (unchanged when this work started). Defects were reproduced with a test that fails on main and passes after the fix. A separate security audit follows.

| ID | Finding | Verdict | What happens |
| --- | --- | --- | --- |
| R01 | Pause or Add time after the timer ran out, before its lock job runs, reopens the question | **Confirmed** (5 of 6 new tests fail on main) | **Fixed.** Before any host or display command, a running timer whose `locksAt` has passed is locked at `locksAt` in its own write, so Pause / Add time then answer `wrong_phase`. Same for per-round and sudden-death timers (one timer). A failed write throws to the caller as for any failed write; answers stay refused meanwhile. Phones' commands skip it (they cannot move the timer, and `answerCheck` already refuses late answers). `tests/night/overdue-lock.test.ts`. |
| R02 | Two Bouncer/Brewmaster requests whose bodies arrive together both start a paid job | **Confirmed** (route test: 200, 200, two provider calls) | **Fixed.** `AiJobs.start` checks busy and starts in one step with no await between, returns `null` when busy (route answers 429). A run that throws straight away fails its job instead of leaving it "running" forever. |
| R03 | A failed `ai_usage` insert drops the cost, so the cap undercounts | **Confirmed** | **Fixed.** Unsaved usage is kept in memory (with its month), counts towards spend and the cap, and is saved once when the database works again. A restart while the database is failing forgets it (logged). No new table. |
| R04 | A stale venue or theme tab overwrites newer settings | **Confirmed by reading** (no revision check on `PUT /api/venue`, `PUT /api/theme`) | **Fixed** (Cas chose "fix now", 2026-12-02). Additive: GET and PUT of `/api/theme` and `/api/venue` send an `ETag` (the file's hash); the console sends it back as `If-Match`, and a save from an out-of-date page gets `409 edited_elsewhere` with nothing written. The page keeps the edits and says to reload. A weak `W/` tag (Cloudflare compression) still matches. Saves without `If-Match` work as before. `tests/branding/stale-saves.test.ts`; real browser in `tests/e2e/review-fixes-browser.ts` (R04). |
| R05 | Closest scoring overflows for huge finite numbers | **Confirmed** (target -1e308, answers 9e307 and 1e308 both "correct") | **Fixed.** Distances are compared at half scale, so they never overflow; the 1e-9 tie tolerance and range scoring keep their meaning. |
| R06 | Finished AI jobs never expire unless another job starts | **Confirmed** | **Fixed.** `get()` drops a job finished more than 15 minutes ago. |
| R07 | Display recovery (after a render error) keeps the old Arrow tree's expression slots | **Confirmed by reading** (no Arrow unmount on the remount path) | See its own PR, or after 1.0 if the fix is risky for the device review. Bounded today: recovery runs only after a render error, at most 3 times a minute. |
| R08 | `NightReader` readonly is shallow; views take `Engine` | Confirmed (type-level only; no out-of-bounds write found) | After 1.0 (refactor). The misleading comment in `work.ts` now says so. |
| R09 | Runtime import cycle marking → answers → timer → marking | Confirmed | **Fixed.** `validValue` moved to `night/answer-value.ts` (pure); `tests/server/import-cycles.test.ts` fails on any runtime import cycle in `src/`. |
| R10 | Large client closures (display, builder, branding, phone screens) | Confirmed (known debt, deferred in the first review) | After 1.0, one client area per PR. |
| R11 | `formats.ts` owns many validation domains | Confirmed | After 1.0 (refactor). |
| R12 | Each command clones the whole night; sync file work on the timer's event loop | Confirmed as a scaling risk, not a measured problem (30-team load test passes) | After 1.0, benchmark first. |
| R13 | Engine tests use a fake rules copy that differs from production (tabs, code points) | Confirmed (`fakes.ts` strips tabs before turning whitespace to spaces) | **Fixed** (tests only). The engine rig now uses the real rules by default; `fakeRules` stays for the service-override tests. All 162 night tests passed unchanged; `tests/night/real-rules.test.ts` pins the tab case. |
| R14 | Test lists duplicated; Linux-only tests fail on macOS | Confirmed | After 1.0 (tests run on Linux in CI and in the cloud). |
| R15 | REST responses typed through `any` in the console | Confirmed | After 1.0 (refactor). |
| R16 | Browser copies of shared limits | Confirmed; equality tests already catch drift | After 1.0 (optional). |
| R17 | Stale comments and docs | Confirmed: SECURITY.md said 0.3.x, app.ts said 6 MB, display route said the view has no logo, README pointed at a missing dark logo | **Fixed** (SECURITY.md 0.4.x, comments, README logo). A new contributor entry point is after 1.0. |
| R18 | Python media tools' dependencies not pinned | Confirmed (tools only; nothing ships) | After 1.0. |

The review's note about the reconnect browser scenario timing out once on its first run (`review-fixes-browser.ts:154`) is tracked as a possible flake; it passed on rerun there and in CI.

## Security audit: triage (2026-12-02)

An independent security audit of main `5c737ca` (after PR #108), commissioned by Cas before 1.0, has seven findings, LI-SEC-01 to LI-SEC-07, plus hardening checks (report kept privately by Cas; this repo is public, so only what is fixed or decided is written here). Every finding was checked against `5c737ca` by reading the code; the races and limits were reproduced with tests that fail on main. All seven are confirmed and fixed in one PR, one commit each.

| ID | Finding | Verdict | What happens |
| --- | --- | --- | --- |
| LI-SEC-01 | A sign-in, setup or password change that was checking (argon2, slow) while the password changed could still commit against the old password | **Confirmed** (6 race tests in `tests/server/credential-races.test.ts` fail on main) | **Fixed.** The stored hash is the credential's generation. A sign-in makes its session only if the generation it checked is still current; a change or setup commits only if nothing changed while it hashed and its own session is still alive. Sessions are deleted before the new password is written, so a crash in between signs people out rather than keeping old sessions. A lost race answers `409 password_changed` ("sign in again with the current password"). |
| LI-SEC-02 | `/media/q/:id` served the question's clip (video/audio) to anyone who knew the night and question id while it was shown | **Confirmed** | **Fixed.** Clips need the host's session cookie or a clip key: HMAC-SHA256 of night, question and file with a per-process secret, added to the clip URL in the display view only (phones get `url: null` as before). No key, a wrong key, or a Range/HEAD request without one: `404` before any file is read. Pictures are unchanged (phones need them). A restart changes the secret; the display gets new URLs with its next view. |
| LI-SEC-03 | Strangers on the venue's own IP (the pub Wi-Fi) could fill the 120 sockets per IP and lock out the host, the display and teams | **Confirmed** (integration test) | **Fixed.** See TECH-SPEC, Sockets and messages: the console has its own 40 places, sockets before `hello` at most 150 / 30 per IP, guests after `hello` (no team yet, unpaired display) at most 300 / 60 per IP. Teams with their token and paired displays always get back in. `tests/server/ws-limits.test.ts`. |
| LI-SEC-04 | A tag pushed by hand released from any commit; installers checked only checksums from the same release | **Confirmed** | **Fixed in the repo.** `release.yml` runs only for a version change on protected `main`, builds `github.sha` and checks the tag points at it. `setup.sh --version` checks the GitHub build attestation (signer `release.yml`, source `refs/heads/main`) when `gh` is signed in; `--provenance require` makes it compulsory, `skip` turns it off for own builds. RELEASE.md and SELF-HOSTING.md verify the kit before unpacking. **Cas (repo owner) to set:** a tag ruleset on `refs/tags/v*` (restrict updates and deletions; creations only with GitHub Actions as bypass, else off, so the auto-tag still works) and immutable releases. v0.4.4 stays as it was (mutable); the first release with this work gets a new version. |
| LI-SEC-05 | A restore brought back console sessions, the password, pairings and team keys revoked after the backup | **Confirmed** | **Fixed** (Cas, 2026-12-02: "Sign out hosts; --incident resets all"). Every restore deletes `host_sessions`, so everyone signs in again. `restore.sh --incident` (after a leak) also removes `auth.json`, the setup code and `displays.json` and clears `teams.token_hash` and `venue_teams.key_hash`: new password via setup code, displays paired again, tonight's teams rejoin with a move code, returning teams by name. Data is untouched. Tables an older backup lacks are skipped. |
| LI-SEC-06 | `restore.sh` (root) unpacked whatever entry types the archive held, with its modes | **Confirmed** | **Fixed.** Before anything stops or moves: only plain files and folders (no symlinks, hard links, devices), no setuid/setgid/sticky bits, no name twice, no `lockin.db-wal/-shm/-journal`, at most 200,000 entries and 20 GB. Unpacked with `--no-same-owner --no-same-permissions`, checked again with `find`, then folders 700 and files 600. Tests in `tests/release/deploy.test.ts`. |
| LI-SEC-07 | The AI monthly limit counted only finished calls, so calls running together could go over it | **Confirmed** (after #108 narrowed it) | **Fixed** (Cas, 2026-12-02: "Hard stop, reserve before call"). Each call reserves its worst case first (input about chars/3 tokens, the full output allowance, 10,000 tokens and the fee per allowed web search) and is refused before it is sent if spent plus everything reserved would pass the limit. The reservation is released when the call ends, and the real cost counts. A call near the limit may be refused although it would have fitted. |

**Hardening checks from the audit:**

| Area | What happens |
| --- | --- |
| HTTPS by default | Production setups already use `https` (setup.sh, both guides). An `http` public URL off loopback still starts (LAN testing); after 1.0, make it need an explicit flag. |
| Legacy host cookie name | Still accepted under HTTPS as a migration path from 0.2.x. Remove at 1.1 (every live install has signed in since). |
| Join / move links and player data | Join and move links are treated as passwords (never logged; SA-17). Data retention (team history, IPs in logs, backups, retired teams) to be written up in SELF-HOSTING after 1.0. |
| Uploads and browser isolation | Kept: type and size checks, sandboxed CSP on uploads, phone service worker caches the shell and public branding only. |
| AI data | Already in SELF-HOSTING, AI help: the Ref sends answer text for marking suggestions, the Regular sends team names and scores, nothing else; all off by default. |
| Backup uploader identity | The off-site uploader runs as `lockin`. A separate user with read access to finished archives only: after 1.0. |
| Supply chain | Bun pinned to 1.4.5 everywhere; actions pinned by SHA; ArrowJS vendored with provenance. Private vulnerability reporting is on (PR #61). Cas to confirm account 2FA, secret scanning and push protection (push protection on). |

## Pre-1.0 re-check findings (Cas, 2026-12-03, v0.4.5): UI-72 to UI-75
- **One night at a time on Quizzes (UI-72, Cas chose on a decision card):** the running quiz's row says "Go to tonight's night →", every other quiz shows a greyed "Open night" with no link, and a banner names the running night. Console only, from `QuizSummary.inUse`; no schema change.
- **Bouncer and the host note (UI-74):** a question whose own note contradicts it must never get ✓. Bouncer now reads the note against the question and answer and reports a contradiction as wrong_answer, with a small fix of the question text where the wrong fact is in the question. Findings that say nothing is wrong are not sent (prompt) and are dropped (code, `saysNothingWrong`), so a ⚠ always names a real problem. Brewmaster is asked to check each question against its note first. Not yet tried against the real API: worth one brew on the live install.
- **Marked wrong too (UI-80, Cas 2026-12-03):** with "Just mark them right", a group the host rejected (or a choice answer marked wrong at the lock) also shows its Wrong badge and Change, so every marked row looks the same and only answers still to mark have Accept and Reject.

## Brewmaster quality (Cas, 2026-12-07, v0.4.6 live brew): UI-83
- **Drafts it flags itself are dropped in code**, before Bouncer: a note that says skip/flawed/trick question, a false start in the question ("… no: which …", "…" outside quotes), or a typed answer of 4+ letters found as whole words in the question. A lyric that trails off inside quotes is fine.
- **Spares and one top-up:** the first brew asks for `brewAsk(n)` (n plus about a quarter, at least one). If good drafts are still short, one more brew asks for the gap plus a spare, avoiding what was kept and dropped. No third try: the review list's "Brewmaster wrote X of Y" covers the rest. Cost: at most one extra call per brew, inside the hard cap.
- **Theme** stays a prompt and Bouncer job (no code check can judge "one-hit wonder"). Bouncer's theme message is one sentence, "Off topic: <why>".
- No data or schema change.

## Bouncer's web searches (Cas, 2026-12-07, v0.4.6 live): UI-85
- **Evidence:** the spend table showed 0 searches for 3 Bouncer checks and 8 Brewmaster calls. The provider reads `usage.server_tool_use.web_search_requests`, the field Anthropic's web search docs name, and it is summed across paused turns; the counter path to the table is covered by tests. Bouncer's cost, about $0.017 a check on Sonnet 5.5, fits a few thousand tokens in and out with no search results. So the model made no searches: the prompt said to search "any fact you are not certain of", and it was certain.
- **Fix:** the prompt now has Bouncer check every question's facts with web_search (one search may cover several questions) and never give a URL from memory. The Anthropic provider returns the URLs of the pages the searches found (`AskResult.sources`), and a finding's source that is not one of them is dropped; the finding stays.
- **Cost:** a check now does make searches, up to `searchesFor(n)` (one a question, 3 to 20) at $0.01 each, which is what the "about $0.15 a round" copy already assumed. The hard cap still reserves the worst case first.
- To confirm on the live server after the update: run one Check questions and see Searches above 0 for Bouncer.

## Brew results start with the ✓ ones ticked (Cas, 2026-12-07): UI-86
- Brewed questions Bouncer passed (✓) start ticked; ⚠ and "Not checked" ones start unticked, so a doubtful question is never added by mistake. The host can still tick or untick any, and Tick all / Untick all stay. "Brew again" keeps the ticked ones and new ✓ ones start ticked too.
- The Open Trivia DB import shares the review list and still starts with nothing ticked (it has no check).
- Console only; no data or schema change.

## Remove question from a Bouncer finding (Cas, 2026-12-07): UI-87
- Each finding has **Remove question** beside Dismiss (Apply stays for findings with a small fix). It asks with the same dialog as Delete, removes the question from its round or Sudden death, drops every finding about it and stays on the round, with "Removed question N." as the note.
- Console only; the quiz saves as after any other delete. No data or schema change.

