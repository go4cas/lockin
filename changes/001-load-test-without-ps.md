---
card: 001
kind: internal
breaking: false
---

None for users.

Engineering: the load test reads the server's memory from `/proc` (falling back to `ps`) through `tests/helpers/memory.ts`, so it passes on a machine with no `ps`; a missing figure prints as `unknown`.
