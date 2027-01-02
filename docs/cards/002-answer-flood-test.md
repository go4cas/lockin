---
id: 002
title: The answer flood test only fails for a real reason
status: in progress
---

# The answer flood test only fails for a real reason

## Why

In `tests/e2e/hardening.test.ts`, the test "an answer flood from one phone is cut off and does not slow the host's counts for the others" fails now and then, although the server does what it should. That can hold up work that has nothing to do with it. There are two causes, both in the test:

- **It allows too few answers.** The server lets a team change its answer 20 times at once, then 5 times a second (`ANSWER_BURST` and `ANSWERS_PER_SECOND` in `src/server/ws.ts`). The test accepts 20 at most, however long the flood takes. If the machine pauses for half a second, the server rightly accepts 22 or 23, and the test fails.
- **It looks too early.** It checks that the phone was cut off without waiting for it, so it fails when that message is still on its way.

## What

Make the test hold the server to the limit it really promises, and wait for the cut-off before checking it.

## Acceptance criteria

- **AC5** The number of answers the test allows follows from the server's own two limits and the time the flood took. A machine that pauses for half a second in the middle of a flood no longer makes the test fail.
- **AC6** The test waits for the phone to be cut off, for 5 seconds at most, and fails if that never happens.
- **AC7** The test still fails when more answers get through than the server's limits allow, such as 40 in a tenth of a second.

## Limits

- Only test code changes: nothing in `src/`, `public/` or `scripts/`.
- No new packages.
- The rest of this test stays as strict as it is: the other nine answers are counted on the host within a second, and the flooding team is kept.
- The other tests in the file stay as they are.
- Don't fix it by running the test again when it fails, or by simply raising 20 to a higher fixed number.

## Good to know

- The criteria start at AC5 because card 001's tests already use AC1 to AC4, and each number is looked up across all tests.
- Put the sum for how many answers are allowed in `tests/helpers/`, with its own quick tests.
- To make a pause happen: stop the server process with `SIGSTOP` about 1 ms after the flood starts, and let it go on with `SIGCONT` 500 ms later. When the pause lands outside the flood nothing special happens, so a flood that itself waits half a second after its first 100 messages is steadier.
- A phone's messages have a limit of their own as well (`MESSAGE_BURST`), so raising only `ANSWER_BURST` doesn't let more answers through.
- Tests: `bun test`. All of them take about two minutes, so run only the ones near the change until the end. Types: `bun run typecheck`.
