# Coding Conventions

Follow the project's existing conventions at all times:

- Use tabs for indentation (matches `@antfu/eslint-config`).
- Follow the project ESLint config (`@antfu/eslint-config`) and TypeScript strictness.
- Prefer Nuxt auto-imports (composables, components, utilities) over manual imports.
- Use `<script setup>` in Vue SFCs.
- Respect the existing folder structure and naming patterns (e.g. `app/composables/`, `app/components/<Group>/`).
- Run `pnpm typecheck` and `pnpm lint` after changes and fix any errors.
- After changing `runtimeConfig` keys in `nuxt.config.ts`, run `pnpm exec nuxt prepare` before `pnpm typecheck` — `.nuxt/types/runtime-config.d.ts` is generated, so a stale copy fails with `TS2353 ... does not exist in type`.
- Do not introduce new dependencies unless they are already used in the project.

## UI component conventions

- Use Nuxt UI v4 native components (`UButton`, `UPopover`, `USelect`, `UInput`, `UFormField`, `UAlert`, `UModal`, `UDropdownMenu`, `USkeleton`…) — never hand-roll a button, dropdown, popover or input equivalent. When no native component fits, write the ADR for the gap first, then build the smallest possible wrapper.
- Lift a filter into the page toolbar only when it decides the data scope (time window, low-cardinality enum): at most 2 standing controls, ≤45% of the content box, and the popover's "has filters" highlight must narrow to what actually remains inside the popover (`NMCPS-ARCH-006` §4.1).
- A time-range filter is one summary `UButton` plus a `UPopover` holding a preset column and a `UCalendar range` calendar — never two side-by-side `datetime-local` inputs. Build date values with the `@internationalized/date` that Nuxt UI already ships, and let a calendar pick land on a whole-day window (`00:00:00` … `23:59:59`), not on `23:59`. The popover is sized by its content, so never wrap the calendar in `w-0 flex-1` (the month grids collapse to zero width and overlap).

## Copy and i18n conventions

- All visible copy lives in `i18n/locales/{cn,en}.json`; a `.vue` `<template>` must never hardcode CJK, and both locale files carry the same key set with the same `{placeholders}`. Run `pnpm check:i18n` after touching copy or a page template.
- Interface copy and upstream data are different things (`NMCPS-ARCH-006` §7 row 22): policy names, role names, tenant names, descriptions and raw upstream errors are rendered verbatim and are never localised or aliased in the display layer. So Chinese showing up in the English UI is data, not a copy defect — first check whether the string exists in `i18n/locales/*.json`; if it does, fix the value, if it does not, fix the data source.
- Never wrap a whole phrase in vue-i18n literal escaping. Only the characters that break the message syntax (`@`, `|`, `{`, `}`) get escaped, e.g. `[{'{'}"Action":["*"]{'}'}]` — `{'[...]'}` renders an extra pair of single quotes.

## CI self-check conventions

- Before editing a UI / integration self-check step in `.github/workflows/ci.yml`, confirm the instance under test gets its required environment: `check:ui` and `check:bff` boot their own fake upstream plus build output, so hand-starting a server (or pointing `CHECK_UI_BASE_URL` at an external one) requires providing `NUXT_BFF_UPSTREAM_BASE` yourself — otherwise the "upstream ready" and login cases fail as false positives (measured 2026-10-31).
- When a self-check gains cases, update the counts quoted in its own summary output and in the related architecture doc — never leave a stale "N/N" in prose.
- Every `sh scripts/ci-summary.sh` call in `ci.yml` must pass `--expect "$(sh scripts/ci-expectations.sh <key>)"` (the regexes live only in that table) followed by `|| status=1` (an already-red branch may use `|| true`) — otherwise a check that runs but prints no verdict still shows a green step. Each key also needs a real-log sample `scripts/fixtures/ci-logs/<key>.log` that its regex still hits, sealed with its `sha256` + `source` in `scripts/fixtures/ci-logs/.manifest.json`; the `--from-ci` table pins each key's step and artifact name, and assertion ⑱ keeps that table in sync with `ci.yml`. All three halves are pinned by `pnpm check:ci-summary`. The four ways to refresh a sample (`--write-fixtures` / `--from-ci [run-id]` / `sh scripts/ci-doctor.sh fixtures [run-id]` / `--seal --reason "…"`) — when each is allowed, what it obliges you to do afterwards, and which assertion catches a miss — are **one table** in quickstart §「CI 样本重采的四个入口」（`layers/content/collections/cn/documents/1.getting-started/quickstart.md`, mirrored in `collections/en`）: point at that table instead of restating it here, and never paste `gh run view` output into a sample. Every failed assertion also prints an `::error title=…::…` annotation, so the Checks page names the failing assertion and the drifting sample instead of only "Process completed with exit code 1." — keep that path alive when touching `wiring()`, and note that annotations are single-line (the message is folded, the full detail stays in the `❌` block). `sh scripts/ci-doctor.sh drill [key|--keys a,b,c|all] --yes` is the only tool that pushes commits on its own (drill + rollback to main), so keep its `trap` rollback, its `--yes` gate, its locally generated expectation and its **set** comparison alive (`--keys` drifts several samples; the expected annotation set is `diff`ed against the observed one, never `head -n 1`) — ⑳ pins all of them; a broken drill is fixed in the script, never by hand-editing main. `sh scripts/ci-doctor.sh nightly [run-id]` is the read-only audit for that scheduled chain: it only accepts a `schedule`-triggered run, prints ⏳ and exits 1 while no scheduled run exists yet ("no data" is never "passed"), proves the rollback is a net-zero change with `^{tree}`, falls back to a full-log match for the expiry preflight when GitHub's log archive loses step names (the whole log reads `UNKNOWN STEP`, so a step-name-scoped grep reports a healthy run as "no preflight output"), and must never `git commit` / `git push` — an audit tool that writes would change the object it audits (㉓ pins those checks and the fallback). `.github/workflows/drill-nightly.yml` runs that same drill weekly (`schedule` + `workflow_dispatch`) so the folded-annotation path is covered even when nobody remembers — it must keep using a PAT (`secrets.DRILL_TOKEN`), because a commit pushed with `GITHUB_TOKEN` never re-triggers `ci.yml` and the drill would "wait for a run that never comes" = a false green; keep its `concurrency`, its "strip only the `# drill: 注入漂移` marker line" self-heal step and its failure→issue step alive — ㉑ pins all seven properties. A PAT also expires, so that workflow runs a preflight reading GitHub's `github-authentication-token-expiration` response header: ≤14 days left is only a `::warning` (that week's drill still runs), 401 / already-expired is red, and neither an API hiccup nor a token without an expiry may block the drill; its `run:` block must stay free of `${{ }}` so it can be lifted out and exercised locally — ㉒ pins all nine checks.

## Tauri Conventions

- Tauri APIs are auto-imported with the `useTauri<Module><Function>` prefix (generated by `modules/tauri.ts`); use them instead of manual imports.
- When adding a new Tauri plugin, register it in three places: `src-tauri/src/lib.rs`, `src-tauri/capabilities/*.json`, and `modules/tauri.ts`.
- Guard Tauri API calls that run at page load with `isTauri()` (from `@tauri-apps/api/core`) so the app still works in a plain browser.

## Platform capability conventions

- Never grant `shell:allow-execute` in `src-tauri/capabilities/*.json`; that validator is arbitrary command execution. The `shell` plugin itself is removed too (Rust dependency/registration, npm dependency, `modules/tauri.ts` auto-import) and `check:platform` asserts that zero residue — do not re-introduce it; use a dedicated `#[tauri::command]` instead. Run `pnpm check:platform` after touching `layers/platform` or any capability file.
- Probe pages (`/os`, `/file`, `/store`, `/notifications`, `/webview`) are capability probes, not product features: keep `meta.group = "platform"` plus `meta.tauriOnly`, and call `layers/platform/app/composables` instead of Tauri plugins directly.
- The capability matrix lives in `NMCPS-ARCH-005`; state mobile behaviour as fact only after running the probe on a real device.
- `pnpm check:ui` covers both navigation branches (browser: no group; injected `globalThis.isTauri` plus an IPC stub: the group with five entries), but native windows and mobile need a real display / device.
- `pnpm tauri:dev` refuses to start early when another Nuxt dev server owns this directory (`.nuxt/nuxt.lock`) or when no display server is present — picking another port does not bypass the lock.
