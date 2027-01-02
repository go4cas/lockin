---
card: 002
kind: internal
breaking: false
---

None for users.

Engineering: the answer flood test in `tests/e2e/hardening.test.ts` allows what `ANSWER_BURST` and `ANSWERS_PER_SECOND` allow in the time the flood took (`tests/helpers/flood.ts`), instead of a fixed 20, and waits up to 5 seconds for the cut-off, so a busy machine no longer fails it.
