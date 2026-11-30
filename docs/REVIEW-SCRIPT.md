# Device review script

A walk-through for checking Lock-In on real devices before a release (RELEASE.md section 10). It uses the two demo quizzes that ship with Lock-In, so nobody has to write questions first:

- **Quick demo**: 2 rounds of 4 questions with typed answers, multiple choice and numbers, a 30-second timer and no halftime. About 10 minutes. Use it first, and again after any fix, as a smoke test.
- **Full tour of Lock-In**: 4 rounds that use everything a quiz can hold: every answer type, pictures, a video clip and a sound clip, bonus points, a question with its own timer, jokers, halftime after round 2 and three tie-breakers. About 35 minutes.

Write every finding down as you go: the device, the screen, what you did and what you saw, with a photo or screenshot if you can.

## What you need

- **Host:** the laptop (or tablet) that will run the night, signed in to the console. Ideally the console installed as an app too.
- **Display:** the TV with its casting device and browser, on `/display`, with the pub speakers (or the TV's own) turned up for the clips.
- **Phones:** at least two, ideally three: one iPhone (Safari), one Android (Chrome) and a third of either. One on the pub's Wi-Fi and one on mobile data.

## Setting up (5 minutes)

1. Console, **Quizzes**, **Add demo quizzes**. Leave both ticked and press **Add**. Both appear in the list as **Ready**. The Full tour is dated today, so it sits under **Upcoming**.
2. Open each demo in the builder once. Check the pictures show in the Full tour's rounds 2 and 3 and in its first tie-breaker, and that the video and sound clips play in the builder.
3. **Venue settings, Default prizes:** add a first and second prize (one with a picture) if there are none. Prizes belong to the night, so the demos don't carry any.

You can change or delete the demos like any quiz. Adding them again makes new copies.

## Run 1: Quick demo (smoke test)

| Step | Host (console) | Display | Phones |
| --- | --- | --- | --- |
| Open the night | **Open night →** on Quick demo; pair the display from **Pair a display** if it isn't paired. "Display connected" shows. | The lobby: room code, QR code and joined teams. | Scan the QR code. Join with a team name each. |
| Lobby | Teams appear in the list. | Teams appear, each in its colour. | The waiting screen with the team's name. |
| Round 1 | **Start the quiz**, **Start round 1**, then **Show question 1**, 2, 3, 4, with **Lock now** after each (or let the timer run out). | Question, countdown, answer count going up. | Type, pick or enter a number; the answer can be changed until it locks. |
| Typed answers | On one phone, answer "Pariss" to question 1. | | |
| Marking | **Finish the round**. "Pariss" is grouped near "Paris"; mark it right or wrong. | "Marking" holding screen. | Waiting for the marking. |
| Reveal | **Reveal the answers**, then step through them. | Each answer with how many got it. | Each team sees whether it was right. |
| Leaderboard | On to the leaderboard, then **Next: round 2**. | Leaderboard with movement arrows after round 2. | The team's place. |
| Round 2 and the end | Play round 2 the same way, then **End the quiz**. | Winner screen, then the final standings. | Winner or final place. |
| Close | **Close the night**; check **History** shows the night. | Back to idle. | The "thanks for playing" screen. |

Things to watch on every screen: text that is cut off or wraps badly, buttons too small to tap, slow updates, a phone that loses its place after locking the screen, and the venue's look (logo, colour).

Then try **rejoining**: close the browser on one phone mid-round, reopen the join link, and check it comes back as the same team with its answers.

## Run 2: Full tour (every feature)

Play with three phones. To get a tie at the end (and so the tie-breaker), give two of the teams the same answers throughout and let the third team get things wrong.

| Round | Question | What it tests | Right answer |
| --- | --- | --- | --- |
| **Lobby** | | Jokers: each phone can play its joker on round 1 now, or on round 3 at halftime. With **Venue settings**, "Ask me before a new team joins" on, the host lets each team in (**Let in**). Add one paper team from the lobby, and try **Print answer sheets**. | |
| 1. Every answer type | King of the Jungle | Typed answer with several accepted answers; a host note on the console | Lion |
| | Smallest planet | Multiple choice, 4 options | Mercury |
| | Tomato true or false | Multiple choice, 2 options | True |
| | Sides of a hexagon | Exact number | 6 |
| | Bones in the body | Closest number | 206 |
| | First Moon walk | Year, closest wins | 1969 |
| 2. Dates, times, bonus points | Berlin Wall fell | Date, closest wins (the phone's date picker) | 9 November 1989 |
| | Clock picture | Picture; time, exact | 10:10 |
| | Chemical symbol for gold | Bonus: worth 3 points | Au |
| | Minutes in a day | Bonus: worth 2 points | 1440 |
| | Paint picture | Picture with multiple choice | Green |
| **Halftime** | | Halftime screen and leaderboard. Play a joker on round 3 from a phone. | |
| 3. Pictures and clips | Flag picture | Picture with a typed answer | Japan |
| | Shapes video | Video clip with sound: plays on the display only. Press **Play on display** on the console, then try **Pause clip** and **Restart**. The phones show a line, never the video. On Google TV, check it plays with sound (you may need to press OK once). | 3 |
| | Nursery rhyme | Sound clip on the pub speakers | Twinkle, Twinkle, Little Star |
| | Dots picture | Picture with closest number | 47 |
| | Frozen water | A question with its own 20-second timer | Ice |
| 4. Final round | Tallest animal | Typed answer | Giraffe |
| | Which is a mammal | Multiple choice with 6 options (the most) | Dolphin |
| | Eiffel Tower height | Closest number | 330 |
| | Players on a football team | Bonus: worth 2 points | 11 |
| **Tie-breakers** (Deadlock) | Stars picture | **Start Deadlock**: a tie-breaker with a picture, closest wins. Only the tied teams answer. | 23 |
| | Planet with rings | Multiple choice (if still tied) | Saturn |
| | Height of Everest | Closest wins (if still tied) | 8849 |

Also check in this run:

- **Reveal:** pictures show beside their answers; the clips can be replayed from the console at the reveal; bonus questions show their points; the joker doubles a team's round 3 score.
- **Marking:** accept a near miss on the typed questions. It is saved to the quiz's accepted answers. Mark the paper team with ✓ and ✗, and type its closest-number answers.
- **Commentary:** the display's line after each leaderboard (leader change, close race).
- **Winner:** the winner screen names the team that won the tie-breaker, with the prizes from Venue settings.
- **AI help** (once it is live): with the Ref switched on, marking shows "Likely right" badges; with the Regular on, the display's commentary mixes in AI lines. Leave the other switches off unless you are testing them.
- **History:** the night is listed with its final standings and how the tie was decided; the hall of fame counts the winner.

## Quick checks to try separately

These need a setting changed, so they are not part of a demo run. Change them on a copy of a demo (⋯, **Duplicate**):

- **Lock by round:** Quiz settings, Lock answers "At the end of each round". All the round's questions are shown, and phones answer them in any order until the round locks.
- **Closest within a range:** Quiz settings, Closest-number scoring "Everyone within range". Every answer within the question's range scores.
- **Winner screen timing:** Venue settings, After the winner, "Wait until I press Next on the host screen" instead of the timer.
- **Hide answers on this screen** on the console, and **returning teams** ("Playing as X again?") on a second night with the same phones.
- **Sample themes:** Venue settings, Themes, **Add sample themes**, then **Use** on The Magpie & Lantern (brass, flip countdown) and later Glitch & Tonic (hot pink, bar countdown). The display shows the pub's logo, name and TV picture from its next screen; check the logo is crisp on the TV and the countdown style changes on all three screens. Switch back with **Use** on Lock-In default.
