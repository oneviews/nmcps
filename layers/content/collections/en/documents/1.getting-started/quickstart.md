---
title: "Quick Start"
description: "Quick start for the content center dev environment: prerequisites, install, start the dev server, and run validation commands."
excerpt: "Prerequisites, install, start dev server, run validation."
createdAt: "2026-10-25"
updatedAt: "2026-11-29"
icon: "carbon:book"
---

# Quick Start

Quick start for the content center dev environment.

## Prerequisites

- Node.js >= 20.
- Package manager: pnpm >= 9.

## Install

```bash
pnpm install
```

## Start the Dev Server

```bash
pnpm dev
```

Listens on `http://localhost:3000` (strictPort).

## Run Validation

```bash
pnpm typecheck        # type check
pnpm lint             # ESLint (including i18n key order)
pnpm check:doc-system # doc-system guard (seven assertions: uniqueness / completeness / closure / acyclicity / tier validity / staleness / CN-EN parity)
pnpm check:doc-system:selftest # guard self-test: plant four kinds of drift on a temp copy and assert the guard goes red (so an assertion cannot be silently neutered)
pnpm check:ci-summary # step-summary self-test: twenty-three assertions pinning ci-summary.sh's `--expect` contract, the wiring of all thirteen call sites in ci.yml (regexes live only in scripts/ci-expectations.sh), a replay of the real-log fixtures in scripts/fixtures/ci-logs/ (with a sha256 manifest and a provenance check for artifact backfills), an `::error` annotation whenever any assertion reddens (so the Checks page names the failing assertion itself), the wiring of `scripts/ci-doctor.sh drill` (usage / dispatch / trap rollback / `--yes` / main-only push / `--keys` batching), the wiring of the scheduled drill in `.github/workflows/drill-nightly.yml` (cron / PAT push / concurrency / leftover-drift self-heal / issue on failure / closing that issue once the drill is green again) together with its `DRILL_TOKEN` expiry preflight, and the read-only audit entry `scripts/ci-doctor.sh nightly` (schedule-only / never green without data / `^{tree}` proof of a net-zero rollback / full-log fallback for the expiry preflight when the log archive has no step names / must never write to the repo)
pnpm check:i18n       # copy self-check (ten assertion groups: key sets / no CJK in en values / value shape / placeholders / system-page references / site-wide t() references / no CJK in templates)
pnpm build:server     # build the BFF artifact first; check:bff consumes .output/server
pnpm check:bff        # BFF gateway contract (allowlists / verbs / traversal / CORS / envelope / readiness probe / SSE, per NMCPS-ADR-0007 and NMCPS-ADR-0010)
pnpm check:lab-bff    # Lab BFF channel (the /api/mininet/** allowlist / ledger ownership / session channel / exports; also consumes .output/server)
pnpm check:ui         # page checks (Playwright; needs a running server, defaults to http://192.168.1.90:3000)
pnpm check:lab-terminal # webshell keystrokes → PTY byte equivalence (real bash + pseudo-terminal, POSIX only; the governing decision is NMCPS-ADR-0025)
pnpm check:engines    # engine layering guard + the dryrun session chain (pure Node, no mininet / fastapi dependency; CI runs it in the quality job)
pnpm check:simulation # boots the real backend and drives a dryrun session through all three `applied` tiers (needs mininet + uvicorn, no root; CI runs it in the simulation job)
```

> The BFF exposes two probes: `GET /health` only proves the process can serve (liveness), while `GET /ready` also probes the upstream (200 `ready` / 503 `not_ready` + `upstream.reason`), per NMCPS-ADR-0010.

> `check:ui` takes `CHECK_UI_BASE_URL` to override the target (CI points it at the local build, `http://127.0.0.1:3000`) and `CHECK_UI_SCREENSHOT` to override the screenshot path. CI lives in `.github/workflows/ci.yml` and runs the same three groups.

> Triage CI with `sh scripts/ci-doctor.sh`: with no arguments it summarizes the latest run and job conclusions, `logs [run-id]` fetches the full log with ✅/❌ counts, `artifacts [run-id]` downloads artifacts into `ci-logs/downloads/`, and `fixtures [run-id]` turns that same artifact batch into the twelve samples (it delegates to `--from-ci` and keeps only steps whose conclusion is `success`). It requires `gh auth login` on the machine. The step summary is written by `scripts/ci-summary.sh`, which first declares the conclusion line a step must contain via `--expect`; when it cannot find that line it emits `::error` and exits 1 (wired as `|| status=1` in `ci.yml`), so "the check ran but the summary has no verdict" reddens the step instead of degrading silently. The twelve regexes are defined once in `scripts/ci-expectations.sh` and `ci.yml` only names a key (`--expect "$(sh scripts/ci-expectations.sh <key>)"`); `pnpm check:ci-summary` asserts in reverse that all thirteen call sites carry `--expect` and end with `|| status=1`, then replays every regex with `grep -aE` against `scripts/fixtures/ci-logs/<key>.log` and checks the `sha256` and provenance recorded in `.manifest.json` (⑮–⑰). How to refresh a sample, and which entry point counts as an emergency, is the table in the next section.

> Restart the dev server after adding a new collection directory so the `@nuxt/content` watcher picks it up.

## The Four Ways to Refresh a CI Sample

The twelve samples under `scripts/fixtures/ci-logs/` are the **tail of each step's real log**, so a wording change means a refresh. There are four entry points; only the first two are normal routes. The third column is what you **must do afterwards**, the fourth is the assertion that reddens when you don't (numbering follows the header comment of `scripts/check-ci-summary.mjs`, ⑫–⑳).

| Entry point | When it is allowed | What you must do afterwards | Who catches it |
| --- | --- | --- | --- |
| `node scripts/check-ci-summary.mjs --write-fixtures [key,key]` | The wording of one of the nine laptop steps (lint / typecheck / i18n / governance / lab-terminal / lab-api / snmp / engines / simulation) changed, or the samples are missing | Only steps that exit 0 are written (failing output never becomes a sample); with a key list only those samples are re-taken and the rest stay untouched (use it when adding samples, so nobody else's provenance is rewritten as "local"); every new sample is replayed against its regex immediately; the manifest is sealed along the way, no separate `--seal` | ⑫⑮ manifest ↔ samples, ⑬ regex replay, ⑯ `sha256` |
| `node scripts/check-ci-summary.mjs --from-ci [run-id]` (`sh scripts/ci-doctor.sh fixtures [run-id]` is the same entry point) | Always for bff / ui / lab-bff (their environment cannot be booted locally — all three need the `.output` build); or to re-sync all twelve from the latest green run | Only steps whose `conclusion=success` in that run are taken, anything else is skipped and exits 1; provenance is written as `CI run <id> 步骤 "<step>"（job: <job>）产物 <artifact>/<file> 尾部`; the new samples are replayed | the conclusion filter itself, ⑯⑰ bytes ↔ provenance, ⑱ step / artifact names must still exist in `ci.yml` |
| `node scripts/check-ci-summary.mjs --seal --reason "…"` | **Emergency only**: the manifest is damaged or the artifacts have expired, so neither machine route applies | The reason is mandatory (without it the seal is refused and not one byte of the manifest is written); read the "本次封存改动" list it prints, then paste the commit message draft it emits — it must say which fixture changed and why neither machine route applied | the `--reason` requirement; ⑯ stays red while the seal is refused |
| Hand-copying `gh run view` output | Never (the only way to fake a sample's provenance) | — | ⑭ every sample carries a `# source:` line, ⑯ a hand edit without a re-seal reddens, ⑰ a header-only edit contradicts the manifest's source |

When something is red, start from the Checks annotations: every failed assertion prints one `::error title=step-summary self-test failed (item N): <name>::<first detail line>（共 N 行明细，见日志）` line, so the annotation locates the problem and the log keeps the full detail (the `❌` block).

### Drilling the Red Annotation

The annotation path has to prove itself periodically, otherwise "a drifted sample turns CI red" is just belief:

```bash
sh scripts/ci-doctor.sh drill ui --dry-run            # inject + check the local expectation only, no commit, no push
sh scripts/ci-doctor.sh drill ui --yes                # full drill: push, compare against the Checks annotation, auto-rollback
sh scripts/ci-doctor.sh drill --keys all --dry-run    # drift all twelve samples, exercising the folded "N detail lines" message
sh scripts/ci-doctor.sh drill --keys lint,governance --yes
```

`drill` appends one drifted line to `scripts/fixtures/ci-logs/<key>.log` (body only, never the `# source:` line — so it trips ⑯, not ⑰), pushes a temporary commit, waits for that run to redden, compares that commit's failure annotation with the expectation generated locally on the spot, then rolls back and drives the rollback run back to green. The expectation is never hardcoded, so changing assertion wording does not invalidate the drill. `key` defaults to `ui`; `--yes` is mandatory (it pushes two commits to main); it requires a clean worktree and `HEAD == origin/main`.

`--keys a,b,c` (or `--keys all`) drills several samples at once: ⑯ emits one detail line per drifted sample, while the annotation keeps only the **first** line plus `（共 N 行明细，见日志）`, so a batch drill also covers the folded-message path — a single-sample drill only ever has one detail line and cannot. The comparison is not "one matching annotation is enough": the whole expected annotation set is `diff`ed against the observed set, so a missing line, an extra line or a dropped fold all redden. It still produces exactly one annotation, so GitHub's 10-error-annotations-per-step cap is out of reach for sample drift — the script warns only when the observed count exceeds 10, rather than pretending the cap was verified.

**Scheduled drill**: `.github/workflows/drill-nightly.yml` runs `drill --keys all --yes` every Monday at 03:00 UTC (plus `workflow_dispatch` for a manual re-run, so triage does not have to wait a week) and opens an issue when it fails (one open issue per title; later failures become comments).

It needs a repository secret `DRILL_TOKEN` (a PAT with `contents: write`), for a hard reason: a commit pushed with `GITHUB_TOKEN` **does not trigger `ci.yml` again**, so the drill would only ever "wait for a run that never comes" and declare itself invalid — that is a false green. Therefore a missing secret makes the workflow **fail outright** with an `::error` naming what to configure; it never silently skips.

A PAT expires, so the workflow first runs a preflight called `Warn early when DRILL_TOKEN is about to expire`: one `GET /user` call with the token, reading the `github-authentication-token-expiration` response header GitHub returns. With ≤`WARN_DAYS` (default 14) days left it only emits a `::warning` and writes the expiry date into the step summary — that week's drill still runs, so a run that would have finished is never killed early; only a **401 or an already-expired token** reddens the step, because the drill is then guaranteed to fail on push and saying so up front saves a round of triage. A non-200 (API hiccup) or a token that simply has no expiry only logs a line and never blocks the drill. When it does expire, mint a new fine-grained PAT (`Contents: Read and write`) and overwrite the secret with `gh secret set DRILL_TOKEN --repo <owner>/<repo>`. Assertion ㉒ pins all nine checks.

Automation also gets one extra safety net: the normal path is rolled back by the drill's own `trap`, and if the runner is killed mid-drill, the final `always()` step checks `origin/main` for `# drill: 注入漂移` marker lines and, if found, strips exactly those lines and pushes a rollback commit — no other byte is touched, so real drift is never masked.

The human gate is not gone: day-to-day use is still `--yes` by hand, and the nightly run is only a net that guarantees "at least once a week"; none of the script's preconditions (`--yes`, `HEAD == origin/main`, clean worktree) were relaxed.

Auditing the Monday run does not need a string of hand-typed `gh` calls: `sh scripts/ci-doctor.sh nightly [run-id]` is the read-only check for this scheduled chain — it only accepts the run triggered by `schedule` (a green manual `workflow_dispatch` says nothing about whether the schedule still fires), and when there is no scheduled run yet it prints ⏳ and **exits 1** ("no data" must never read as "passed", the same principle as `--expect`), and right there it **checks why nothing fired** — the workflow `state` comes from the API and the cron comes from the workflow file on the default branch, so `disabled_inactivity` / `disabled_manually` say outright "the schedule is not running, run `gh workflow enable`"; without that the ⏳ would hang there for weeks with nobody able to tell "not yet" from "stopped long ago". It prints the expiry date the preflight reported (when the log archive has no step metadata the whole log is `UNKNOWN STEP`; the audit then falls back to a full-log match and says so, instead of reporting a healthy run as "no preflight output"), then proves **net zero change** by comparing `git rev-parse <rollback>^{tree}` against the tree from before the drill (reading the commit message alone would miss a rollback commit that smuggled in something else), and finally scans the twelve samples for leftover markers and checks for a hanging failure issue. It never commits or pushes: an audit tool that writes would modify the thing it audits. Assertion ㉓ pins every one of them.

It is **not** a fifth refresh entry point: the sample was never broken — it is broken on purpose and repaired again. So the drill has exactly one legal end state: clean worktree, `HEAD == origin/main`, rollback run `success` with 0 failure annotations. If any of that fails, `drill` exits 1 itself (and a `trap` rolls back if it crashes mid-way).
