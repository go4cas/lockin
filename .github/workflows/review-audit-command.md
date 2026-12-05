---
name: "Review: Auditor (/audit)"
description: Runs the pipeline's Auditor again when someone comments `/audit` on a pull request. Thin wrapper; the team lives in go4cas/pipeline.
# This wrapper picks the trigger, engine and model. Everything else comes from the import.
# Keep the engine and model the same as review-audit.md: they are the same Auditor.
# Install with `gh aw add go4cas/pipeline/teams/review@<commit>`: it pins the import below to
# that commit. To install by hand, replace the import with go4cas/pipeline/teams/review/auditor.md@<commit>.
on:
  slash_command:
    name: audit
    events: [pull_request_comment]
permissions:
  contents: read
  pull-requests: read
  issues: read
engine:
  id: codex
  model: gpt-5.5
imports:
  - ../auditor.md
timeout-minutes: 20
source: go4cas/pipeline/teams/review@579e64b1148e1f156a100368e804f413a615a106
source-sha: "579e64b1148e1f156a100368e804f413a615a106"
---

<!-- Product notes for the Auditor go here. Keep them short; the rules live in .github/aw/REVIEW.md. -->
