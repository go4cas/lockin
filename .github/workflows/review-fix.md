---
name: "Review: Fixer"
description: Runs the pipeline's Fixer on a pull request. The Auditor dispatches it; you can also run it by hand.
# This wrapper picks the trigger, engine, model and the product's toolchain.
# Install with `gh aw add go4cas/pipeline/teams/review@<commit>`: it pins the import below to
# that commit. To install by hand, replace the import with go4cas/pipeline/teams/review/fixer.md@<commit>.
# The file name must stay `review-fix.md`: the Auditor dispatches it by that name.
on:
  workflow_dispatch:
    inputs:
      pull_request_number:
        description: Pull request number to fix
        type: number
        required: true
permissions:
  contents: read
  pull-requests: read
  issues: read
engine:
  id: claude
  model: sonnet
imports:
  - ../fixer.md
# --- Product toolchain: Lock-In. Matches the `check` job in ci.yml. ---
runtimes:
  bun:
    version: "1.4.5"
network:
  allowed: [defaults, node]
# Host steps run on the default branch, before gh-aw checks out the PR. Install the PR's
# own dependencies from inside the agent (REVIEW.md lists `bun install` first).
steps:
  - name: Tools the deploy/ tests use
    run: command -v sqlite3 && command -v shellcheck || { sudo apt-get update -qq && sudo apt-get install -y -qq sqlite3 shellcheck; }
  - name: Install dependencies
    run: bun install --frozen-lockfile
# --- End product toolchain ---
timeout-minutes: 30
source: go4cas/pipeline/teams/review/product/review-fix.md@cf2bf7fad8633a07baee3e0db4f4bac78263d5e3
---

<!-- Product notes for the Fixer go here. The check commands live in .github/aw/REVIEW.md. -->