# Review rules

Read by the pipeline's review team (the Auditor and the Fixer) before every review and fix. It adds to the pipeline's review baseline and wins where they disagree. Keep it short.

Not to be confused with `docs/REVIEW.md`, which is the record of the pilot release review.

## Checks

Commands that prove a change works. The Fixer runs all of them, in this order, and pushes only if all pass. The same commands run in CI's `check` job.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
```

The `deploy/` tests need `sqlite3` and `shellcheck`; the Fixer's workflow installs them. The browser checks in `tools/browser` are left to CI's `browser` job.

## Watch for

- **Answers lock on the server.** A lock enforced only in the browser is a bug.
- **What each screen can see.** The display and team phones must never receive answers, marks or other teams' data before the host reveals them.
- **Host sign-in, sessions and the setup code** (`src/server/auth*.ts`).
- **No runtime dependencies.** Nothing new in `dependencies`; the app ships as a single binary.
- **Shared protocol.** A change in `src/shared/` must update the server and the browser code that use it.
- **Database migrations.** A schema change is a new numbered file in `src/server/migrations/`.
- **Deploy scripts run as root.** Quote paths, fail on errors, keep `shellcheck` clean.

## Don't touch

- `.github/`, which includes this file
- `bun.lock` and `tools/browser/bun.lock`
- `public/vendor/`: vendored ArrowJS, checked by a test
- Existing files in `src/server/migrations/`
- `docs/REVIEW.md` and `docs/SECURITY-AUDIT.md`: records of past reviews

## Out of scope

- Style, formatting and wording in docs.
- Findings already listed as out of scope in `SECURITY.md`.
