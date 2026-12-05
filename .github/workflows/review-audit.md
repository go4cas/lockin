---
name: "Review: Auditor"
description: Runs the pipeline's Auditor on a pull request. Thin wrapper; the team lives in go4cas/pipeline.
# This wrapper picks the trigger, engine and model. Everything else comes from the import.
# Install with `gh aw add go4cas/pipeline/teams/review@<commit>`: it pins the import below to
# that commit. To install by hand, replace the import with go4cas/pipeline/teams/review/auditor.md@<commit>.
# Runs when a pull request opens. `/audit` comments go to review-audit-command.md instead:
# a workflow with a slash command treats an opening PR as a command too, and then runs only
# if the PR description starts with `/audit`.
on:
  pull_request:
    types: [opened, reopened, ready_for_review]
if: github.event.pull_request.draft == false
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
source: go4cas/pipeline/teams/review@b203d0dde460514ae42deb8f17a0c1827a9d8a66
source-sha: "b203d0dde460514ae42deb8f17a0c1827a9d8a66"
---

<!-- Product notes for the Auditor go here. Keep them short; the rules live in .github/aw/REVIEW.md. -->
