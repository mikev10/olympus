# External review of R81, gemini, 2026-12-08

An adversarial review of R81, the registry evaluated where no code of the
change runs, by a second model family working from the bundle alone.
The findings are weighed in `2026-12-08-R81-registry-evaluation-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. The manifest's
  `invocation.kind` is `agent`: the review ran through the Antigravity CLI
  on the Google subscription, the model as an agent with no tools (zero
  tool steps), in a scratch home and work folder listed in the manifest's
  `cleanRoom`. The model reported is the model requested. Nothing was
  billed.
- **Cross-family agreement:** gemini-1 (the lockfile) is codex-1; gemini-3
  (producer integrity) is codex-2; gemini-4's first part (an `import()`
  inside a function) is codex-3; gemini-5 (the configuration denylist) is
  codex-4; gemini-6's first part (the job reader) is codex-5. gemini-2,
  gemini-7, gemini-8, and the rest of gemini-4 and gemini-6 were raised by
  this family alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R81-registry-evaluation-review-bundle.txt`, SHA-256
  `688ffc97867e9be0b86ea005ffeeb32b887694b11dcf7b3f56c3dfcacbf701c3`, base
  `a776f30` (`reviewed/R97`), head `9ae72ac` (the unit's tip when the
  bundle was built). Seventeen changed files: each new file in full, each
  modified file as a diff showing every changed function whole. Excluded:
  `docs/decisions/`, `docs/reviews/`, `docs/plan/`. Prompt:
  `2026-12-08-R81-registry-evaluation-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. This is its own
  account and cannot be checked independently.
- **Coverage, and any gap:** items 1, 3, 5 and 6 are answered. Items 2
  (tautological checks), 4 (escape hatches of the language) and 7 (whether
  the framing is right) have no answer of their own.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each was treated as a hint and the construct it describes was
  read in the code.

---

a776f30
9ae72ac
scripts/test/ci-merge-report.test.ts
c358a1a3d449817b993054b52d23120b

Prior context: none. Lookups performed: none.

---

### Findings

1. **`.github/workflows/ci.yml` (`registry` job, `pnpm install --frozen-lockfile --filter @olympus-ai/conformance` step) & `packages/conformance/src/registry/evaluation.ts:33,242` — factually wrong — high**
   - **Concrete bypass:** Under the stated threat model, an unlabelled pull request controls `pnpm-lock.yaml`. The `registry` job runs `pnpm install --frozen-lockfile --filter @olympus-ai/conformance` and then executes `vitest` (and `typescript`, via the conformance package) while every downloaded report is on disk. `--frozen-lockfile` verifies that `importers` specifiers match `package.json` (which the PR does not modify), but installs the exact package resolutions recorded in `pnpm-lock.yaml`. A PR can edit `pnpm-lock.yaml` to point `vitest` or any transitive dependency of `@olympus-ai/conformance` to an attacker-controlled `resolution: { tarball: "https://...", integrity: "..." }` (or a different package/version). Even if pnpm blocks install lifecycle scripts, `vitest` executes immediately in the `Conformance registry` step with full write access to all downloaded reports on disk (`packages/conformance/.conformance/registry/*.json` and `packages/*/.conformance/run.json`), allowing it to rewrite any report or exit 0 with forged output. Hashing `pnpm-lock.yaml` in `packageTreeHash` invalidates cached reports, but does not prevent code execution in the `registry` job.
   - **Resolution:** Move `pnpm-lock.yaml` into the protected gate paths (requiring the gate-change label / maintainer review), or verify in a gate check before install that `pnpm-lock.yaml` contains no custom `tarball:` / non-registry resolutions and run with `--ignore-scripts`.

2. **`.github/workflows/ci.yml` (`registry` job, `Shard reports` step; `registry-shards` & `registry-after-reports` upload steps) — factually wrong — high**
   - **Concrete bypass:** `registry` downloads all shard reports with `actions/download-artifact@v4`, `pattern: registry-shard-*`, `path: packages/conformance/.conformance/registry`, and `merge-multiple: true`. In each shard job, `upload-artifact@v4` uploads `path: packages/conformance/.conformance/registry/${{ matrix.shard }}.json` without checking that the path is a regular file. Because application code runs in every shard, code in a single shard (e.g., an application package exercised only in `shard-1`) can replace `packages/conformance/.conformance/registry/shard-1.json` with a **directory** of that name containing forged `shard-1.json`, `shard-2.json`, `shard-3.json`, `shard-4.json`, and `after-reports.json`. `actions/upload-artifact@v4` archives a directory's contents at the root of the zip; when `registry` unpacks all `registry-shard-*` artifacts with `merge-multiple: true` into the same directory, `shard-1`'s archive overwrites the other shards' reports (including `after-reports.json`, which carries `I8.registry-complete` and `I8.registry-evaluation-loads-no-application-code`).
   - **Resolution:** Remove `merge-multiple: true` so each `registry-shard-*` artifact extracts into its own subdirectory (and read `<artifact>/<shard>.json`), and/or assert `[ -f ... ]` (regular file, not directory) before uploading each shard report.

3. **`.github/workflows/ci.yml` (`registry-shards`, `registry-after-reports`, `*-report` jobs) & `packages/sandbox/test/sweep-wiring.test.ts:67-73` — framing / threat-model mismatch — high**
   - **Issue (answering item 7):** The adversarial framing asks how an unprotected PR could forge or rewrite a report between the job that wrote it and the evaluation that reads it. Isolating the `registry` job closes cross-contamination *inside the evaluator*, but it does not stop an unprotected PR from forging reports in the **producer** jobs:
     - `packages/sandbox/test/sweep-setup.ts` is an unprotected file, and `sweep-wiring.test.ts` requires it as `globalSetup` in every package's Vitest config except `vitest.config.registry.ts`. A PR modifying `sweep-setup.ts` therefore runs in **every** shard (`shard-1`..`shard-4`), in `registry-after-reports`, and in every suite job (`claude-code-report`, `codex-report`, `line-report`, `openai-compatible-report`). Its `globalSetup` teardown (or `process.on('exit')`) runs on the same runner right before `upload-artifact@v4`, so it can overwrite that job's report before upload.
     - More generally, any PR touching an application package runs its code in the same process/runner that writes that package's `run.json` and the shard reports that test it.
   - **What to ask instead / resolution:** R81's actual boundary is narrower and still valuable: preventing code from an *unrelated* package from rewriting *already-produced or cached* reports (especially paid-suite cache hits) during final aggregation. If `sweep-setup.ts` is meant to be outside a normal PR's reach, move it into a protected path (e.g., `packages/conformance/`) or protect it directly.

4. **`packages/conformance/src/registry/evaluation.ts:116-146` — factually wrong — medium**
   - **Concrete bypasses (changes that leave `I8.registry-evaluation-loads-no-application-code` passing while the evaluation loads application code):**
     - **`runsAtLoad` (lines 128-130) skips every `import()` inside any function:** An IIFE (`(() => import('../../../sandbox/test/sweep-setup.ts'))()`), a helper called at module top level, or a dynamic `import()` inside `test/registry.test.ts`'s `describe`/`test` callbacks or `src/kit/*` helpers called during evaluation all run during the `registry` job yet are ignored by `loadedAtStart`. Crucially, a **relative** path (`../../../sandbox/...`) resolves even without any Vitest alias.
     - **`createRequire` is undetected (lines 146-148):** `loadedAtStart` only checks for a direct identifier call `require(...)`. `import { createRequire } from 'node:module'; const req = createRequire(import.meta.url); req('../../../sandbox/test/sweep-setup.ts');` passes `evaluation.ts`.
     - **Empty re-export side effect (line 117):** In `isTypeOnly`, `statement.exportClause.elements.every((e) => e.isTypeOnly)` returns `true` for `export {} from '@olympus-ai/vault'` because `[].every(...)` is `true` (unlike line 124 for `ImportDeclaration`, which checks `bindings.elements.length > 0`).
   - **Resolution:** Add `statement.exportClause.elements.length > 0 &&` on line 117; reject `node:module` / `createRequire` in the closure; and forbid any relative `import()` escaping `conformanceDir` *anywhere* in the closure (even inside functions — registry assertions only need bare `@olympus-ai/*` specifiers inside `run()`), as well as any `import()` inside `test/registry.test.ts` and `src/kit/*`.

5. **`packages/conformance/src/registry/evaluation.ts:42,83-112` — factually wrong — medium**
   - **Concrete bypasses (realistic config changes that leave `I8.registry-evaluation-loads-no-application-code` passing while loading application code):**
     - **Incomplete denylist (`LOADING_KEYS`, line 42):** Omits Vitest/Vite options that load external code or redirect `include` resolution: `reporters` (accepts a custom reporter module path), `runner` (custom test runner path), `projects` (can reference another package's Vitest config), `snapshotSerializers` (loads module paths), `coverage` (`customProviderModule`), and `root` / `dir` (changes where `include` resolves relative to, diverging from `join(inputs.conformanceDir, file)`).
     - **Non-literal `include` elements silently dropped (`includedFiles`, lines 105-106):** `if (ts.isStringLiteral(element))` skips identifiers, spreads, or template literals. `include: ['test/registry.test.ts', extraFile]` passes `include.length > 0` without ever walking `extraFile`.
     - **Bypassing `SpreadAssignment` check (`configProblems`, lines 88-99):** `mergeConfig(baseConfig, { ... })`, `Object.assign(...)`, computed keys (`['globalSetup']: [...]`), and getters (`get globalSetup() { ... }`) are not flagged by `propertyName` or `configProblems`.
   - **Resolution:** Replace the denylist with a strict allowlist on a single `export default defineConfig({ test: { ... } })` object literal (permitting only `test`, `include`, `testTimeout`, `hookTimeout`), reject any non-`StringLiteral` element in `include`, and reject computed property names, getters, `mergeConfig`, and `Object.assign`.

6. **`packages/conformance/src/registry/evaluation.ts:204-247` — factually wrong / a tradeoff I would have made differently — medium**
   - **Concrete bypasses (workflow changes that leave `I8` passing while violating isolation or failing open):**
     - `pnpm/action-setup@v4` with `with: run_install: true` runs an unfiltered workspace install without a `run:` line.
     - `env:` setting `NODE_OPTIONS: --import ...` (or `--require ...`) loads arbitrary code into Vitest without touching `run:` or `uses:`.
     - Adding `continue-on-error: true` or `if: false` to the `Conformance registry` step passes `workflowProblems` while letting the job succeed without a passing evaluation.
     - `actions/download-artifact@v4` is allowed with any `path:`, without checking that it only writes under `.conformance`.
   - **Harmless changes that break `I8` (making weakening it the easy path):**
     - Adding an inline comment on `  registry:` (line 206 checks exact `line === '  registry:'`) makes `jobLines` return `undefined`.
     - Adding an inline comment on the next job's key (`  gate: # ...`) breaks the stop regex `/^ {2}[A-Za-z0-9_-]+:\s*$/` (line 210), causing `jobLines` to read into `gate` and fail on `gate`'s `run: |` script.
     - Hardening the install command (e.g., adding `--ignore-scripts`) or quoting/wrapping a `run:` command in YAML fails the exact string comparisons against `REGISTRY_INSTALL` and `REGISTRY_EVALUATION`.
   - **Resolution:** Parse `.github/workflows/ci.yml` as YAML (instead of line regexes) and validate the structured `registry` job: no `NODE_OPTIONS` in `env`, no `run_install` on `pnpm/action-setup`, `download-artifact` targets restricted to `.conformance` directories, and no `continue-on-error: true` or `if: false` on the evaluation step.

7. **`.github/workflows/ci.yml` (`Keep the * report for the merge` steps in `claude-code-report`, `codex-report`, `line-report`) & `scripts/test/ci-merge-report.test.ts:36-45` — a tradeoff I would have made differently — low**
   - **Issue:** Unlike the `Hand the * report to the registry job` steps (which set `if-no-files-found: error`), the three merge-artifact upload steps omit `if-no-files-found`, so `actions/upload-artifact@v4` defaults to `warn`. If `run.json` is missing on a cache hit or broken run, the step silently warns instead of failing.
   - **Resolution:** Add `if-no-files-found: error` to all three merge-artifact upload steps and assert it in `scripts/test/ci-merge-report.test.ts`.

8. **`packages/conformance/src/registry/evaluation.ts:157-161` — factually wrong — low**
   - **Issue:** In `resolveRelative`, `candidates` checks `base` before `join(base, 'index.ts')`. Because `existsSync(base)` returns `true` for a directory, an extensionless directory import (e.g., `from '../kit'`) resolves to the directory path and crashes `readFileSync` on line 183 with `EISDIR`. It fails closed, but breaks on a valid import form.
   - **Resolution:** Filter candidates with `existsSync(candidate) && statSync(candidate).isFile()`.

---

### Mechanisms Assessed as Sound

- **`packages/conformance/vitest.config.registry.ts` and `packages/conformance/vitest.config.ts`:** Running `test/registry.test.ts` under a dedicated config with no `globalSetup` and no `resolve.alias` (while excluding it from `vitest.config.ts`) ensures that `@olympus-ai/*` bare value imports fail to resolve at runtime (since `@olympus-ai/conformance` has no workspace dependencies in `package.json` and Vite does not resolve `tsconfig.json` `paths` by default) and keeps `sweep-setup.ts` out of the evaluation process.
- **Lazy `@olympus-ai/vault` imports in `packages/conformance/src/registry/admission-readiness.ts:37` and `admission-reads.ts:68`:** Deferring `isNoRunState` to `await import('@olympus-ai/vault')` inside `recorded()` while keeping `AdmissionRecord` type-only cleanly removes the remaining load-time value imports of sibling packages.
- **`packageTreeHash` lockfile root (`packages/conformance/src/kit/run-report.ts:112-130`):** Hashing `pnpm-lock.yaml` as a separate `HashRoot` (`root:pnpm-lock.yaml`) ensures dependency version changes invalidate cached reports and fail tree-hash reconciliation, while handling an absent lockfile deterministically.
- **Splitting `registry-after-reports` out of `registry` and removing `cache: pnpm` from `registry` (`.github/workflows/ci.yml`):** Moves `I8.test.ts` (which loads application code and `sweep-setup.ts`) onto its own runner and prevents `registry` from restoring a dependency cache saved by another job of the PR.
- **Merge-artifact upload on cache hits with `overwrite: true` (`.github/workflows/ci.yml` & `scripts/test/ci-merge-report.test.ts`):** Keeping the 30-day merge artifact on cache hits as well as fresh runs fixes the cancelled/re-run cache-hit gap without weakening the push-side check (`head_repository_id == repository_id`).
- **`packages/sandbox/test/sweep-wiring.test.ts:67-70`:** Exempting only `vitest.config.registry.ts` while still asserting that the file exists and `setupsOf(exempt)` is `[]` fails closed if the file is missing or gains a setup.
