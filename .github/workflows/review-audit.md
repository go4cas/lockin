---
name: "Review: Auditor"
description: Runs the pipeline's Auditor on a pull request. Thin wrapper; the team lives in go4cas/pipeline.
# This wrapper picks the trigger, engine and model. Everything else comes from the import.
# Install with `gh aw add go4cas/pipeline/teams/review@<commit>`: it pins the import below to
# that commit. To install by hand, replace the import with go4cas/pipeline/teams/review/auditor.md@<commit>.
on:
  pull_request:
    types: [opened, reopened, ready_for_review]
  # `/audit` in a PR comment re-runs the Auditor. Centralized mode routes it through a
  # generated agentic_commands.yml, because slash commands and pull_request can't share a workflow.
  slash_command:
    name: audit
    strategy: centralized
    events: [pull_request_comment]
if: github.event_name != 'pull_request' || github.event.pull_request.draft == false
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
source: go4cas/pipeline/teams/review@c207571c8f76e8c873faf858c8d3fa1f0ba63267
source-sha: "c207571c8f76e8c873faf858c8d3fa1f0ba63267"
---

<!-- Product notes for the Auditor go here. Keep them short; the rules live in .github/aw/REVIEW.md. -->
