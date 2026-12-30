---
id: 001
title: The load test works without ps
status: in progress
---

# The load test works without `ps`

## Why

`tests/load/night.test.ts` plays a full quiz with 30 teams. At the end it runs the system's `ps` command to print how much memory the server used. On a slim Linux machine, such as the one BlockCrew builds on, there is no `ps`, so the whole test fails after everything it's there to check has passed. The memory figure is only printed; nothing depends on it.

## What

Get the figure without needing `ps`, and never let a missing figure fail the test.

## Acceptance criteria

- **AC1** On Linux, a running process's memory is read without `ps`, and is a believable number: more than zero, and in the right unit.
- **AC2** Where the system doesn't offer it that way (a Mac), `ps` is still used, so the figure is still printed there.
- **AC3** When neither way works, or the process has already stopped, the answer is "unknown" and nothing throws.
- **AC4** The load test uses this, prints `server RSS at end: <n> MB` as it does now, or `server RSS at end: unknown`, and passes on a machine with no `ps`.

## Limits

- Only test code changes: nothing in `src/`, `public/` or `scripts/`.
- No new packages.
- What the load test checks about the quiz stays exactly as it is, its time limits included.

## Good to know

- Put the new code in `tests/helpers/`, with its own quick tests, so the criteria don't each need a full 30-team night.
- Tests: `bun test`. All of them take about two minutes, so run only the ones near the change until the end. Types: `bun run typecheck`.
- This repo has no `changes/` folder yet: the change note is its first file.
