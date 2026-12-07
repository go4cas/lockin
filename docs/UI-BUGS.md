# UI bugs from real-device testing

Found by Cas while testing v0.2.0 on real devices (console on a laptop, display on a Google TV
casting device, phones), from 2026-11-24. Each is reproduced against `main` in
`tests/e2e/ui-bugs-browser.ts` (part of the browser checks) before it is fixed.

| # | Where | Bug | Cause | Status |
|---|---|---|---|---|
| UI-01 | Console, Run night, Open a night | A quiz that is not ready shows "[object Object]" instead of why, and "1 rounds". | The lobby joined the server's problem objects (`{ path, message }`) as strings; the counts were not pluralised. | Fixed: shows the first two problem messages; "1 round", "1 question". |
| UI-02 | Phone, lobby after joining | "Name your team. Choose wisely, it goes on the telly." shows to a team that already has a name. | The phone lobby screen showed the `lobby` pool, which copy-review.md gives to the join page and the display only. | Fixed: the joined lobby shows no lobby line (the "Welcome, {team}" toast still shows). |
| UI-03 | Display, a 6-option multiple-choice question (1920x1080) | The question slides up under the header and option F is cut off. | Full-size question text and options beside the big timer column; `justify-content: center` pushes overflow off the top. | Fixed: 5 or 6 options move the timer into the meta row (as a picture question does), the question steps down a size, options use the small size; the body centres with auto margins, which never push content above the top. Same for the reveal and Deadlock. |
| UI-04 | Display, leaderboard and halftime with 8 teams | The 8th row is cut off; halftime prizes are cut off at the bottom. | 8 rows at full height plus the title is taller than the screen; the halftime column did not shrink. | Fixed: one-column standings rows shrink to fit, the title is one size down above 6 teams; halftime prizes are one line each at the small size. |
| UI-05 | Display, lobby team chips | About 4 of 8 teams show, with no "+N more". | Big chips up to 8 teams, one per line; the overflow was hidden silently. | Fixed: big chips only up to 4 teams; chips that do not fit are hidden whole and counted as "+N more". |
| UI-06 | Display, Reconnecting pill | Overlaps the round strip in the header. | The pill sat at the top right of the safe area, where the strip is. | Fixed: it sits just under the header. |
| UI-07 | Display, round intro | "Round 1 of 2" shows twice (header and above the title). | The strip repeated the centre line. Also a round titled "Round 1" read "Round 1 Round 1" in the strip (Cas's TV photo). | Fixed: no strip on the round intro; the strip shows "Round 2 · Music and Film" and skips a title that only repeats the number. |
| UI-08 | Display, holding page | A `team_joined` line seemed to stay long after the join. | Not reproduced: the line goes after 6 s (FLASH_MS); the screenshot was taken within 6 s of the join. | Kept as a regression check. |
| UI-09 | Display and phone, leaderboard | Three joint new leaders read "A, B and C has entered the chat". | `lead_change` lines are singular. | Fixed: new pool `lead_change_shared` for joint leaders (like `winner_shared`). |
| UI-10 | Display, waiting screen | The tagline "Answers locked. Next round's on you." reads like a game state when no quiz is running. | Copy. | Fixed: that tagline is removed. |
| UI-11 | Console, Run night at 1280x800 | The teams list shows 7 of 8 teams and needs a scroll, with empty space below it. | The list was capped at 45vh. | Fixed: on a laptop the side panel is the window's height and the list takes all its free room. |
| UI-13 | Display, reveal tally dots | "5 of 8 teams got it" with 6 dots filled (and "2 of 8" with 7). | The dots were keyed by position only, so a reused dot kept the previous question's colour. | Fixed: the key carries the state. |

## Checked, not bugs

- TV header "Round 1 · Round Number 1": the round title only repeated the number; now skipped (UI-07).
- TV shows "1:00" while the phone says "Timer not started": both mean the host has not started the timer yet; the TV shows the full time dimmed.
- Join page "Quiz night at Lock-In": the default venue name until one is set in Branding.
- UI-12, phone date questions show mm/dd/yyyy on a US-locale phone: the native picker follows the phone's own date settings, which is what its owner reads every day; the answer is sent as an ISO date either way. Cas (2026-11-26): keep the phone's picker and say what is asked. Now a line under the picker reads "Pick the day, month and year. Your phone shows them in its own order." (time: "Pick the hours and minutes.", year: "Type the year, like 1969, or use − and +.").

## Host console review on v0.3.0 (Last Call), batches 1 to 3 (Cas, 2026-11-26)

| # | Where | Report | Finding | Status |
|---|---|---|---|---|
| UI-14 | Console nav | The first nav item says "Library", but the page says "Quizzes". | Naming. | Fixed: the nav item, the home page text and the Run night link say "Quizzes". |
| UI-15 | Branding, Main colour | The colours are a set list; what if the pub's colour is not in it? | Any colour already works (the big square is a colour picker); the dots are suggestions only. Nothing on the page said so. | Fixed: a colour-code field next to the square (type #c8102e) and a line saying any colour works. |
| UI-16 | Console, unsaved changes | Leaving with unsaved changes shows the browser's own alert. | Browsers allow only their own prompt on reload or closing the tab. Links inside the console can use our own dialog. | Fixed: nav links and Sign out ask in the design system's dialog ("Leave without saving?"); reload and close keep the browser's prompt. Branding and the quiz builder use it. |
| UI-17 | Flip countdown | The numbers just change; expected a flip. The gap between the top and bottom halves looks too big. | No animation; the hinge was a 2 px (TV 0.45vh) band. | Fixed: the lower flap falls into place on each change (260 ms, off with reduced motion); the hinge is a 1 px line. |
| UI-18 | Branding, Prizes tab | The Prizes section is empty. | Going from Holding page to Prizes threw an Arrow error ("getNode(...).after is not a function") and left the tab blank. | Fixed: the three tabs are built once and shown or hidden. |
| UI-19 | Branding, preview | Are the preview cards the team's view or the TV as well? | Both: the left card is the TV, the right one a team's phone. Not labelled. | Fixed: captions "The TV" and "A team's phone". |

| UI-20 | Venue settings, holding page panels | A panel that is switched off disappears from the list. | The row's "off" class clashed with a shared `.off { display: none }` rule. | Fixed: the row uses its own class, so it stays in the list, dimmed. |
| UI-21 | Console nav | The nav says "Branding"; everything else says "Venue settings". | Naming. | Fixed: the nav item and the page title say "Venue settings". |
| UI-22 | Venue settings, holding page panels | "Brand animation": how does a venue upload that? What if they want a static picture, like a "Live music on Thursday" poster? | The panel was Lock-In's own mark animation, nothing to upload. Cas: one panel is enough. | Fixed: one "Poster" panel. The venue uploads a picture (JPEG, PNG or WebP, up to 5 MB) on the Holding page tab; without one the panel shows the Lock-In mark and a tagline. Venue files that say "animation" load as "poster". |
| UI-23 | Holding page | Why 12 seconds per panel? Why not a setting? | It was a fixed design value. Cas: a setting, 12 s by default. | Fixed: "Show each panel for N seconds" (5 to 60) on the Holding page tab; the display uses it. |
| UI-24 | Run night on a phone | Is the host console meant to work on a phone? | It was built for laptop and tablet. On a 390 px phone the Night menu was off screen, the quiz list squashed and tables cut off. Cas: a phone layout for Run night only. | Fixed: under 600 px the run header keeps the room and the Night menu (the phase steps hide), marking stacks, quiz rows stack and wide tables scroll sideways. The top nav scrolls sideways on every console page. |
| UI-25 | Venue settings, Prizes | Why prizes under Venue settings and per quiz? | Prizes belong to the night, not the quiz: the venue's are defaults that fill in "Prizes tonight" when a night opens, changeable for that night only (H-15). Cas: call them defaults. | Fixed: the tab is "Default prizes" and says how they are used. |
| UI-26 | Pair a display | Why under Run night and not Venue settings? | Pairing lasts across nights, so it is a setup task too. Cas: agreed to both. | Fixed: a "Displays" tab in Venue settings with the same card (pair, list, unpair one or all), usable at any time; Run night keeps it for pairing on the spot. |
| UI-27 | Quiz builder | The left nav is messy and not in line with the other nav; the quiz settings inputs are all over, compared with Venue settings. | The builder had its own head and a mixed outline (quiz, rounds, sudden death, wrapped question text); its settings sat in a loose two-column grid with full-width segments. The design system names no left nav beyond "outline + editor"; the design canvas shows a title with Rounds · Sudden death · Settings tabs. Cas chose a slim left list over collapsibles. | Fixed: the builder has Venue settings' page head (title, the same tab bar: Rounds, Sudden death, Settings). The left list holds only the tab's rounds or questions, one line each with a number. Settings drops the list and uses Venue settings' cards (Quiz, Answers, Rounds and teams, Ties), short inputs with their unit, hints under. Shared `.page-head` and `.form-card` in host.css. |

Questions answered, not changed:

- **Is the host console meant to work on a phone?** It was designed for a laptop and a tablet; Cas chose a phone layout for Run night only (UI-24). The other pages stay laptop and tablet.
- **Holding page panels, why 12 seconds?** Now a venue setting (UI-23).

## Host console review on v0.3.1, batch 4 (Cas, 2026-11-27)

| # | Where | Report | Finding | Status |
|---|---|---|---|---|
| UI-28 | Host console, display, phone | Show the version on the host, the TV and the phones. | Only the server log and `lockin --version` showed it. | Fixed: the "Powered by Lock-In" credit ends with the running server's version (v0.3.1), read once from `/api/ping` by `LockIn.version` in shared/source.js (now loaded by the display too). |
| UI-29 | Quiz builder, question | "Add a picture" is not vertically centred. | The shared `.field > label` rule made the button label a block, so its text sat at the top. | Fixed: that rule skips `label.btn`. |
| UI-30 | Host console | The header should be sticky. | The nav scrolled away with the page. | Fixed: the top nav, and Run night's header while a night is open, stay at the top; the builder outline and the Venue settings preview stick under it. |
| UI-31 | Quiz builder, Settings | The Settings tab is messy; arrange it by the design system. | Labels sat above controls of mixed widths, unpicked segment options floated with no outline, units were body size. | Fixed: the design canvas's field grid: the label in a 200 px left column, the control and its hint on the right, a hairline between rows, units small and grey, segments outlined in cards. Readiness is a row, "Ready to run". Shared as `.form-card.cols`. |
| UI-32 | Host home page | Add the artwork to the landing page, with the app name and logo in the right branding. | The home page was a heading and one line. | Done: Cas's animated "Last orders" artwork (inline SVG and CSS, no JavaScript or outside files) beside the Lock-In lockup, a tagline and buttons to Run night, Quizzes and Venue settings. Its mint and coral are the venue colour and the ember token, so a pub's colour shows in it; the beer mat says "LOCK-IN". With reduced motion it is a still frame. CSS in public/host/home.css. |
| UI-33 | Venue settings | Should defaults (rounds, questions, timings) live in Venue settings rather than be hard-coded? | New quizzes always started with 6 rounds of 5 and the built-in settings. Cas chose a Quiz defaults tab (2026-11-27). | Done: a "Quiz defaults" tab: rounds, questions per round and every quiz setting (lock, timer, halftime, joker, most teams, closest scoring, sudden death). `venue.json` gains `quizDefaults` (TECH-SPEC 5.4, additive: older files take the built-in values). A new quiz starts with them; quizzes that exist keep their own. |
| UI-34 | Quizzes | Do we need sections, search? | One list of every quiz, newest edit first. Cas chose a search box and a ready filter (2026-11-27). | Done: "Search by title" (ignores case and accents) and All / Ready / Needs work with counts; "No quizzes match" with Show all. |

Questions answered, not changed:

- **Quizzes list: limited or filtered?** No. It lists every quiz in the data folder, most recently edited first. A quiz has no date (a night does, and past nights are in History), so active, past and future sections do not fit quizzes as they are. Cas chose search and a ready filter instead (UI-34).
- **Builder: do questions crowd the left list?** Only the open round's questions show under it; the other rounds are one line each. Ten rounds of twelve shows ten round lines plus twelve question lines at most.
- **"Saved" when changes save themselves?** It is the auto-save status: "Opening…", "Saving…" (about a second after typing), "Saved", or "Not saved" in red when a save failed or a problem stops it. A banner says what to do when the quiz was changed elsewhere.

## Host console review on v0.3.1, batch 5 (Cas, 2026-11-27)

| # | Where | Report | Finding | Status |
|---|---|---|---|---|
| UI-35 | Host console | Add loading indicators in place of text, in line with the design. | Pages said "Loading quizzes…", "Connecting to Lock-In…", "Opening the quiz…"; buttons said "Saving…" and "Uploading…". The design system has no loader, so it follows the mark and the Status component (Active). | Fixed: a loader drawn from the Lock-In mark (its ring with the venue arc turning; it pulses with reduced motion) replaces the page and panel loading text, which is still read out to screen readers. Save and upload buttons show a small one with "Saving" or "Uploading"; the builder's status pill shows it in the Active colour. `public/host/loading.js`, `.loading`/`.spin` in host.css. |
| UI-36 | Host console | Pages have different margins: some left aligned, some with bigger margins. | Most pages were capped at 1280 px and centred, so on a wide screen they started further in than the nav; the builder and Run night ran full width with their own 28 px gutter; Quizzes had a bigger title. | Fixed: one gutter for the nav and every page (32 px laptop, 20 px tablet, 16 px phone, `--host-gutter`) and one top (`--host-top`); pages are left aligned to the nav; every page title is the 44 px console title. |
| UI-37 | Host console | Selects use the browser's look. | `select.input` kept the native arrow and light list. | Fixed: no native arrow, an Ash chevron, the field's box and radius, a dark option list. |

Questions answered, not changed:

- **A venue picture library for posters and other uploads?** Today each picture has one use (logo, TV picture, poster), uploaded where it is used. Cas (2026-11-27): not now, after 1.0. When built, it is a new venue concept, so the file format, its validator, TECH-SPEC and docs change together.

## Host console review on v0.3.3, batch 6 (Cas, 2026-11-27)

| # | Where | Report | Finding | Status |
|---|---|---|---|---|
| UI-38 | Host console | Pages sit too far to the left; bigger side margins. | UI-36 put every page on a 32 px gutter at any width, so a wide screen had a long empty right side. | Fixed: the nav and every page are one centred column of at most 1200 px with at least 48 px each side (`--host-max`, `--host-gutter`); 20 px on a tablet, 16 px on a phone. |
| UI-39 | Host console | Should the loading indicators be centred? | They sat at the left edge. | Fixed: a loader is centred in what it stands for; a page's loader takes half the screen's height. |
| UI-40 | Host console, selects | Selects still look like the browser's. | The live build had the styled box (no-cache with ETags, so not a stale file); the open list was still the operating system's, which a page could not style before customizable select. | Fixed where the browser allows it (Chrome and Edge 135 and later): the open list is the design system's Menu (Smoke, radius 12, 44 px rows, a venue-colour tick). Safari and Firefox keep their own list under the styled box. |

## Host console review on v0.3.3, batch 7 (Cas, 2026-11-27)

| # | Where | Report | Finding | Status |
|---|---|---|---|---|
| UI-41 | Quiz builder | Some actions still use the browser's own alerts. | Two: Delete round and Delete question used `confirm()`. Nothing else in `public/` calls `alert`, `confirm` or `prompt`. | Fixed: both ask in the console's dialog (`LockIn.nav.ask`, the one Leave uses): a title, what goes, "Delete round" or "Delete question" in red and "Keep it", which has the focus; Escape keeps it. A test (`tests/host-run/native-dialogs.test.ts`) fails if a browser dialog comes back. |
| UI-42 | Quiz builder, Settings | Quiz Settings needs a lot of scrolling. | Four full-width cards one under the other: about 1,560 px on a 1440 x 900 laptop. | Fixed: the cards sit two by two on a laptop (one column below about 950 px), with tighter rows: about 1,150 px, mostly one screen. |
| UI-43 | Quiz builder | Do all the outstanding issues need to be listed on the main page? | No. The Settings tab carried the whole list (up to 40 lines) inside the "Ready to run" row. | Moved: the header's "N questions need work" pill opens "What needs fixing", the design system's Popover, wherever you are in the builder; each line goes to the problem and closes it. Settings keeps one line and "See what needs fixing". |
| UI-44 | Host home page | The text and the artwork have a big space between them; bring them to the centre. | The text took the whole left column, so the artwork was pushed to the right edge. | Fixed: text and artwork are one centred group with a small gap. |
| UI-46 | Venue settings, Quiz defaults | Is Halfway always after round 3? Should it be a default setting? | It was already a quiz default, but only "Halfway" or "No halftime", and "Halfway" did not say which round. | Done: the default can be Halfway (with its round shown, e.g. "after round 3" for 6 rounds), No halftime, or after a set round (1 up to one less than the default round count). The file format already allowed a round number (`quizDefaults.settings.halftimeAfterRound`), so no format change. |
| UI-47 | Prizes | Prizes should have an option to upload an image. | A prize was a place and a line of text. Cas chose prize pictures now (2026-11-27). | Done: a prize can have a picture (JPEG, PNG or WebP, up to 5 MB), added in Venue settings → Default prizes and in Run night → Prizes tonight. The display shows it in the Playing for panel, the halftime list and beside the 1st prize on the winner screen; phones show it in their prize cards. Format: `Prize.image` ("assets/prize-…", TECH-SPEC 5.4), checked by the venue validator and by `night.open` / `night.update`, which refuse a picture that was not uploaded. Screens get `imageUrl`. The night's prizes column is JSON, so no migration. |
| UI-45 | Quiz builder | (Found by the UI-41 check.) Deleting a question could stop the builder updating. | The delete ran in `nextTick`, which can come before Arrow's queued updates; the outline row being taken down in the same pass threw "expressionPool[effect] is not a function". | Fixed: deletes run after the page has drawn (a new task), for rounds and questions. |

Questions answered, not changed:

- **Is Halfway always after round 3?** No. "Halfway" is after round ceil(rounds ÷ 2): round 3 of 6, round 4 of 8, round 1 of a one-round test quiz. Each quiz can pick a round instead (Settings → Halftime), and Quiz defaults now can too (UI-46).

### Full UI consistency review (batch 7, 2026-11-27)

Method: `tests/e2e/ui-audit.ts` opens 22 screens on a real server (home, Quizzes, the builder's three views, every Venue settings tab, History, sign in, Run night idle, lobby, round intro and asking, the phone's join, lobby and question, the display's pairing, lobby and question) and measures every button, field, heading, card, text size and text colour, which were then compared with the design system's tokens (`tokens.json` in the Design System artifact, `assets/tokens.css`). Buttons, fields, cards, radii, spacing and page edges were already consistent; these were not:

| # | Where | Finding | Status |
|---|---|---|---|
| UI-48 | Run night | Section titles on one page came in two styles: "Quiz", "Planned start" were the 12 px overline, "Prizes tonight", "Pair a display", "Teams join at", "Room code" were 15 px (an `h3` rule won over `.label`). | Fixed: every section title is the overline (12 px, Ash, 0.14em). |
| UI-49 | History | The Refresh button stopped 160 px short of the page's right edge (History used Run night's 1,040 px column). | Fixed: History's head runs to the page column's edge like every other page. |
| UI-50 | Sign in, first-run setup | The button was 52 px and 16 px text (the phone's size); console primary buttons are 44 px and 15 px. | Fixed. |
| UI-51 | Quizzes, Open a night | Quiz names were 16 px; the design system's list title (host-title) is 18 px. | Fixed. |
| UI-52 | Every console dialog | Dialog titles were 18 px Funnel Sans; the design system's dialog title (title-m) is 26 px Funnel Display 500. | Fixed (the delete and leave dialogs and every Run night dialog). |
| UI-53 | Run night, marking | Answer groups were 20 px Funnel Sans; the design system's marking answer group is title-m. | Fixed. |
| UI-54 | Console header | Nav links, Sign out and Night menu were 14 px, between the scale's 13 and 15. | Fixed: 15 px (host-body). |
| UI-55 | Display, Branding preview | A grey that is not in the palette (#8a8a85) on the display's credit, the standings header and the preview's credit. | Fixed: Ash. |
| UI-56 | Phone | Text between the phone scale's sizes: the team status 14 px, the voice line 17 px, lists, prizes and install steps 16 px, the overline 12 px. | Fixed: 15 (small), 18 (body), 18, 13 (label). |

## Host console review on v0.3.4, batch 8 (Cas, 2026-11-28)

| # | Where | Finding | Status |
|---|---|---|---|
| UI-57 | Builder, left nav | Questions were listed under the open round in the nav, and the nav repeated the round's own question list. | Fixed: the nav lists rounds only (number, title, question count). A question page has a back link to its round ("← Music") and its heading follows a move. The Sudden death tab is one page, without the nav. |
| UI-58 | Builder, Delete round | Deleting a round broke the builder: the nav showed numbers only, with no round or question titles (Arrow error `expressionPool[effect] is not a function`). A nav row read the whole rounds list, and the next round was selected while the deleted row was still being taken down. | Fixed: rows read only their own round; the next round is selected after the nav has redrawn. Same for deleting a question. |
| UI-59 | Builder, "What needs fixing" | Once open, the popover closed only by clicking its pill again; a click outside or Escape left it open. | Fixed: a click outside or Escape closes it (every console popover), and "See what needs fixing" on Settings no longer closes it in the same click. |
| UI-60 | Quiz Settings, Quiz defaults | Options that wrap in a narrow card (Lock answers, Closest-number scoring) left a short chip on the first line and an unboxed one under it, with no padding. | Fixed: wrapped options each fill their line. |
| UI-61 | Quiz Settings, Quiz defaults | "Most teams" read oddly. | Renamed "Team limit", hint "2 to 30. Joining closes when the quiz is full." |
| UI-62 | Builder, Sudden death | Sudden-death questions had fewer settings than round questions. | Answer types stay text, choice and closest (H-14: a tie-breaker needs one decisive answer); Cas agreed. A sudden-death question can now have a picture, shown on the display's Deadlock screen and the tied teams' phones. The quiz format already allowed it; REQUIREMENTS H-14 and TECH-SPEC say so now. |
| UI-63 | Builder | Found while testing: clicking a round in the outline (or any in-page link) while a change was still being saved asked "Leave without saving?", though nothing was being left. | Fixed: links within the page are not guarded. |

## Host console review on v0.3.5 (Cas, 2026-11-29)

| # | Where | Finding | Status |
|---|---|---|---|
| UI-64 | Builder, left nav | Still only the round numbers, no titles (screenshot). Only on wide screens: the outline was a fixed 300 px column with the page gutter as its left padding, and since UI-38 the gutter grows with the screen (about 200 px at 1,600 px wide), so titles got 6 px at 1,600 and none at 1,920. My checks ran at 1,280, where it fitted. | Fixed: the outline column is the gutter plus 252 px (210 px under 1,024), and the editor ends at the page column like the head. Checked at 1,280, 1,600, 1,920 and 2,560. |

## Host console review on v0.3.7 (Cas, 2026-11-29)

| # | Where | Finding | Status |
|---|---|---|---|
| UI-65 | Run night | No site footer ("Powered by Lock-In", the AGPL source link and the version); the Last Call rework had hidden it on Run night. | Fixed: shown like on every console page; with a night open it sits under the console, below the fold. |
| UI-66 | How Lock-In works | Should say the team phone app is a PWA (Cas: yes). | Added a "Team phones" note: no download, can be added to the home screen (the phone shows how), opens full screen, optional. |

## Review on v0.4.2 (Cas, 2026-12-01)

| # | Where | Finding | Status |
|---|---|---|---|
| UI-67 | Builder, Import from Open Trivia DB | With no round title and one category picked (Geography), the questions came in but the round stayed "Round 5". (Brewmaster needs a title first, so only the import did this.) | Fixed: when every added question is from one category and the round has no title, the category names it. Mixed categories ("Any category") leave it alone. |
| UI-68 | Phone, after answering | "The quizmaster has Atlantic" could read as the quizmaster's own answer. | Reworded: "Your answer is in: Atlantic", and "Changed, not sent yet. Your answer is still …". Same in the Branding preview. "quizmaster" stays one lowercase word elsewhere unless Cas prefers "Quiz Master". |
| UI-69 | Display, team phones | The venue logo on the holding page was far too small (5% of the screen height, 54 px on a 1080p TV); phones showed no venue logo at all. | Display: on the lobby and holding page (with a logo) the header grows and the logo is 11% of the height (119 px on 1080p, a wide logo up to 36% of the width); question and other screens keep a modest 6.2% (was 5%) so the question leads. Phones (Cas chose "Yes, on join and lobby"): the logo leads the join screen in place of the Lock-In mark and tops the lobby, 96 px tall. The views' `venue` now carries `logo` (protocol and TECH-SPEC). Checked with a square and a wide logo at 1920x1080 and 1280x720: nothing is pushed off the screen. |
| UI-70 | Run night, Lobby | With no teams yet, the big next-step button at the bottom read just "Waiting…", with no hint: the server does not allow Start the quiz until a team has joined, so the console had no step to offer. | The lobby always shows "Start the quiz", greyed out until the first team joins, with the hint "You can start once the first team joins." |
| UI-71 | Run night, marking | Accept and Reject showed on answers already marked right (exact matches), so it looked like the quizmaster had to mark every answer. | Cas asked for a setting: Venue settings, Quiz defaults, "Marking, every night", Answers already right: "Show Accept and Reject" (default, as before) or "Just mark them right" (a Right badge and a Change link; Change opens the buttons for that answer). Venue file and host view gain `checkAutoMarked` (TECH-SPEC, NOTES). |
| UI-72 | Quizzes, while a night runs | Every ready quiz showed "Open night →", which led to the night already running. | Cas chose (2026-12-03): the running quiz shows "Go to tonight's night →"; the other quizzes show a greyed "Open night" (no link; the tooltip says why); a banner above the list names the running night with a link to it. |
| UI-73 | Quizzes, row subtitle | A quiz with uneven rounds read "4 rounds, 18 questions · 18 questions". | The first part names only the rounds ("4 rounds · 18 questions"); an even quiz still reads "4 × 5 · 20 questions". |
| UI-74 | Builder, Brewmaster and Bouncer | Brewmaster wrote "Which Australian singer… Never Gonna Give You Up?" (Rick Astley) with its own note saying he is English, and the check gave it ✓. Two ⚠ messages said nothing was wrong ("No change is needed"). | Bouncer's prompt: a fact stated in the question can be a wrong_answer, the host note is read against the question and answer and a contradiction is always reported, and a finding that needs no change is never sent; a wrong fact in the question text comes with a small text fix (Apply). Code: a finding with no fix whose message says nothing is wrong is dropped, so the question keeps ✓. Brewmaster's prompt: check each question against its own answer and note before giving it. |
| UI-75 | deploy/restore.sh | With `--incident --no-service` (a restore into a user folder) the setup-code hint still said `sudo -u lockin /opt/lockin/lockin …`. | With `--no-service` the hint is `lockin setup-code --data <folder>`, run as the user that runs Lock-In; the service install keeps the `sudo -u` line. |
| UI-76 | Display, reveal | During the reveal (answers on screen) the footer could read "Answers coming up. Avert your eyes.": the reveal line is picked once at the start of the reveal and stays for every answer. | That line in `assets/copy.en.json` (moment `reveal`) is now "The truth hurts. Avert your eyes."; the other three lines already fit while answers show. |
| UI-77 | Run night, marking | On a short window the last answer row looked hidden behind the "On the display now" footer. Checked: at the bottom of the page every row sits clear of it; a row only slides under the sticky footer while scrolling, with nothing to show where the footer starts. | The footer gets a thin top line (and 16 px above its contents), so a row scrolling under it reads as "more below". Checked at 1280x560, scrolled to the bottom. |
| UI-78 | Display, standings | The leaderboard rows touched each other, with no space between the lines (Cas: "We need vertical margins on the leaderboard lines"). | A 0.9vh gap between rows; it comes out of each row's height, so 8 teams in one column and 20 in two still fit. New browser check `tests/e2e/leaderboard-browser.ts` (2, 8, 14 and 20 teams at 1920x1080 and 1280x720). |
| UI-79 | Display, standings line | Two teams level on 4 points got "One point in it." (`close_race` fires for a gap of 0 or 1). Seen while checking: four teams level got "Three-way fight at the top." | The `close_race` line is now "Not much in it.", so every line in that pool fits a tie too; `three_way` needs exactly three teams within 2 points (no fourth as close). COPY.md updated. |
| UI-80 | Run night, marking ("Just mark them right") | An exact match showed Right and Change, but a near miss the host had rejected showed Wrong and still both Accept and Reject. | Every marked group, right or wrong, shows its badge and Change; only answers still to mark have Accept and Reject (Cas asked to add it). |
| UI-81 | Display, footer line | The Regular's AI line ("Testers are one point up with the final round to co…") was cut off: the footer line is one line beside the credit, and the Regular allows up to 120 characters. | A line too long for one line steps down to 2.9vh and wraps to two lines, inside the footer (measured after layout, like the lobby chips); short lines stay one line at full size. Checked with a 120-character line at 1920x1080 and 1280x720. |
| UI-82 | Quizzes, while a night runs | After deleting or duplicating a quiz the whole list showed twice (banner, filters and table), and once more after each action. Since UI-72: the list branch started with the banner's own reactive slot, and Arrow left the old copy behind when it swapped the branch. | The list branch has one root element (`.lib-body`). Browser check: duplicate then delete with a night running; one banner, one set of filters, one table. |
| UI-83 | Builder, Brewmaster brew (live, v0.4.6) | A one-hit wonders brew gave drafts with false starts ("Which Icelandic-born… no: which Swedish group…"), notes saying "Skip this", the answer inside the question ("Video Killed the Radio Star") and questions off the theme; one Bouncer ⚠ read "this is a theme problem". | Brewmaster drops drafts whose note says to skip, whose text has a false start, or whose typed answer is in the question; it asks for a few spares and brews once more if still short, so the review list says "Brewmaster wrote X of Y" only when both brews fall short. The prompt reads the round's topic strictly, keeps the answer out of the question and adds a self-check. Bouncer's theme warning is one sentence: "Off topic: …". | `tests/ai/builder-ai.test.ts` (Cas's drafts as cases, top-up brew) |
| UI-84 | Builder | After "+ Add round" or "+ Add question" the cursor stayed on the button, so the host had to click into the new field first (Cas, enhancement). | A new round puts the cursor in its title; a new question (also sudden death) in its question text. |
| UI-85 | Venue settings, AI help: this month's spend | Searches showed 0 for every feature after 3 Bouncer checks and 8 Brewmaster calls, though Bouncer is meant to search the web and its findings carried "Source: … Wikipedia" links. | The count was right: Lock-In reads Anthropic's own search counter (`usage.server_tool_use.web_search_requests`, as documented), and the cost (about 2 cents a check) fits no searches. The model was told to search only facts it was "not certain of", so it searched nothing and gave sources from memory. Bouncer is now told to search each question's facts and never to cite from memory, and a source that is not one of the pages its searches found is dropped. | `tests/ai/anthropic.test.ts`, `tests/ai/builder-ai.test.ts` |
| UI-86 | Builder, Brewmaster results (enhancement) | Every brewed question started unticked, so the host ticked each keeper and could add a ⚠ question by mistake. | The ✓ questions (checked by Bouncer) start ticked; ⚠ and "Not checked" ones start unticked and the note says so. The host can change any tick. Open Trivia DB's import still starts with none ticked. | `tests/ai/builder-ai.test.ts` (review list) |
| UI-87 | Builder, Check questions (enhancement) | A finding on a question that can't be fixed (Cas's two garbled brews) had only Dismiss: the host had to close the panel, open the question and delete it. | Every finding has **Remove question** next to Dismiss. It asks first ("Remove this question?"), deletes the question, drops its findings, renumbers the pick list and stays on the round. Findings with a small fix keep Apply. | `tests/e2e/ui-bugs-browser.ts` (Bouncer mocked) |

Kept as they are, on purpose:

- Page titles are 44 px (title-l), not the design system's 64 px title-xl for Library and Marking: one title size for every console page was agreed in UI-36.
- The builder outline's row numbers are 20 px and 16 px, not number-m's 24 px, so the slim outline stays slim.
- The phone's screen titles are 34 px, not the scale's 44 px (the canvas's phone screens use 34). Worth a look on the device check if they should grow.
