# External review of R64, gemini, 2026-12-07

A review of R64 (`init` prepares the first run) and of the tooling change that
rode in its commit range. Each finding is verified and answered in
`2026-12-07-R64-init-first-run-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools.
  `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex raised gemini-1 (its 1), gemini-3 (its 2),
  gemini-4 (its 3), gemini-5 (its 4) and, in part, gemini-6 (its 5). gemini
  alone raised 2 and 7; codex named the subject of 2 as something it could not
  settle from the bundle.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R64-init-first-run-review-bundle.txt`, SHA-256
  `e2068449a707a0dfd58ba3c3733320e0601b916722099e90cdecfedf25ee8b25`, base
  `55a9464` (`reviewed/R83`), head `3235555` (the unit as shipped, with `v2`
  merged in). It held every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-07-R64-init-first-run-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. A self-report,
  not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 4, 6 and 7 were answered, and the
  tooling question. Items 2 (tautological checks) and 5 (configuration
  satisfied without doing what it appears to do) have no section of their own.
- **Citations:** line numbers are positions in the bundle, treated as hints.
  Each finding was located by the function or declaration it describes.

---

reviewed/R83
3235555
scripts/test/local-check.test.ts
10e8f3501df70848f1cd333ab58a0f76

Prior context: none. Lookups performed: none.

---

### Findings

#### 1. `packages/api/src/security-precheck.ts:79-95` — factually wrong — high
**Bypass / issue (arbitrary host file read & DoS via symlink and uncapped `readFile`):**
`pathProblems` only checks string syntax (non-empty, not `posix.isAbsolute`/`win32.isAbsolute`, no `..` segment), and line 93 immediately calls `readFile(resolve(checkout, options.manifest))`, which follows symlinks and has no byte cap. Because the adversary controls the working copy and the `POST /readiness` body:
- Creating a symlink inside the working copy (e.g., `.factory/verify.json -> /home/user/.factory/host.env`, `/etc/passwd`, or another repository's manifest) passes `pathProblems` and causes the host to read a file outside `checkout`, violating default deny ("may read only the named manifest and the commit's tree").
- Error codes act as an oracle for arbitrary host paths: missing/unreadable files return `code: 'unreadable'`, readable non-JSON files return `code: 'not-json'`, and valid JSON files return `parseManifest` structural problems (or run if they happen to be a manifest).
- Pointing a symlink at `/dev/zero`, a FIFO, or a very large file (or placing a huge regular file in the working copy) hangs or OOMs the host process because `readFile` has no size cap and does not check `isFile()`.
- Additionally, on Windows, drive-relative paths like `C:foo` return `false` from `win32.isAbsolute('C:foo')` yet `resolve(checkout, 'C:foo')` resolves outside `checkout` on drive `C:`.

**Resolution:**
Resolve `realpath(checkout)` and `realpath(resolve(checkout, options.manifest))` (after verifying `lstat`/`stat` is a regular file, not a FIFO/device, and that the real path is strictly inside `realpath(checkout)` with a path separator boundary). Enforce a byte cap before reading the file into memory. Reject drive-letter prefixes (`^[a-zA-Z]:`) in `pathProblems`.

---

#### 2. `packages/api/src/security-precheck.ts:109,146` and `packages/api/src/security-precheck.ts:74-76` — factually wrong — high
**Bypass / issue (fail-open on partial tree materialization / `skipped` entries):**
`materialize(checkout, commit, tree)` returns `{ skipped }` (tree entries that could not be reproduced and that no scan read). `securityPrecheck` never checks `skipped.length > 0`: it proceeds to run `scanTree` over the incomplete tree, reports each security check as `outcome: 'finished'`, returns `{ ok: true, ..., skipped }`, `precheckPassed(precheck)` returns `true`, and `packages/cli/src/cli.ts:442-477` prints the report and exits `0` with no warning on stderr.
- A commit containing entries that `materialize` skips (such as symlinks or special entries, depending on `materialize`'s implementation) is scanned incompletely and reported as `finished` with `0` findings on those entries, whereas a run's own base scan either refuses a partial tree (per the I5 rule noted at `packages/conformance/src/registry/i5.ts:148`: "a scan that read part of the tree is refused wherever a scan runs") or scans a full tree.
- *Confidence:* High on the fail-open behavior in `security-precheck.ts` and `cli.ts`; medium on the exact git tree entry types that populate `skipped` and how `admitRun`/base scan handles them (not in the bundle — check `@olympus-ai/readiness`'s `materialize` and `packages/api/src/run.ts`).

**Resolution:**
Fail closed when `skipped.length > 0`: either refuse/return an explicit failure before scanning, or mark `precheckPassed` as `false` and have the CLI print the skipped entries to stderr and exit `1`.

---

#### 3. `scripts/local-check.ts:269-292,427-432,469-476` — factually wrong — medium
**Bypass / issue (preflight leaves affected registry entries unchosen and reports success on 0 matches):**
`affectedIds` selects entries only when a top-level `packages/conformance/src/registry/*.ts` file literally quotes both the changed package name and the entry ID. Several realistic package changes leave entries that exercise the changed package unchosen, so `preflight` passes while those entries would fail:
1. **Transitive package dependencies:** A change to a package exercised through `@olympus-ai/api` (or another workspace package) without being directly imported in the registry file is missed. Example in this very diff: `packages/conformance/src/registry/first-run-ready.ts` calls `securityPrecheck`, which depends on `@olympus-ai/readiness` (`materialize`) and `@olympus-ai/integrity`, but `first-run-ready.ts` does not quote either package name. Changing `@olympus-ai/readiness` will not run `I5.security-checks-are-run-once-before-any-run`.
2. **Helper indirection within `src/registry/` or `src/kit/`:** If registry file `A.ts` defines entry IDs and calls a helper in `B.ts` (or `src/kit/`) that imports the changed package, `B.ts` is in `naming` (with no IDs) and `A.ts` is not in `naming` (and holds its own IDs in `texts`, so the unplaced-ID fallback `!texts.some(...)` does not fire). `A.ts`'s entries are not chosen.
3. **Compile-time fixtures (`compileOk` / `compileError`):** `registrySources()` (`scripts/local-check.ts:427-432`) only reads top-level `*.ts` files in `src/registry/` non-recursively. It never reads `fixtures/` (e.g., `i5/transition-has-no-warn-and-continue.ts`), so a package change that breaks a compile fixture whose registry file doesn't directly quote the package is unchosen.
4. **Silent 0-selection success:** At line 290, `if (naming.length === 0) return [];` returns an empty list without failing, and line 473 reports `{ ok: true, note: '0 chosen' }`. This happens whenever a changed package is only reached transitively (or if `src/registry` is reorganized into subdirectories), and it also short-circuits the unplaced-ID fallback (`!texts.some(...)`) so dynamically constructed IDs are skipped too.
5. **Partial drop in `listedIds`:** At lines 259-260, `listedIds` throws only if `ids.size === 0`; if a test title format drifts for a subset of tests, those IDs are silently dropped rather than failing.

**Resolution:**
Compute transitive workspace dependents of `reach` from workspace `package.json` dependencies (e.g., if `@olympus-ai/readiness` changed and `@olympus-ai/api` depends on it, include `@olympus-ai/api` in `reach`). Recursively read `src/registry/`, `src/kit/`, and `fixtures/` (or map helper imports / fixture paths to their owning registry entries). Treat `registrySources()` returning empty as an error rather than `0 chosen`.

---

#### 4. `packages/cli/src/cli.ts:442-460,470-476` — factually wrong — medium
**Bypass / issue (fail-open and unsafe casts on `security` and `report` SSE payloads):**
In `readiness`:
- Line 443-445: `seen.security = JSON.parse(data) as unknown; const { checks } = seen.security as { checks?: unknown }; for (const check of Array.isArray(checks) ? (checks as PrecheckLine[]) : [])`.
  - If the server sends a malformed `security` event such as `{}` or `{ "checks": [] }` or `{ "checks": "bad" }` (or a primitive like `true` / `1`), `seen.security` is non-null, `checks` is treated as `[]`, `seen.unfinished` remains `0`, and the CLI exits `0` (pass) despite no security check result being validated.
  - If `seen.security` is `null` (JSON `null`) or `checks` contains `null`, destructuring `seen.security` or reading `check.outcome` in `precheckProblem` throws an uncaught `TypeError`, which `runCli` misreports as `could not reach the API: ...` (exit 2).
- Line 458-459: `{ ...(scanned as Record<string, unknown>), securityChecks: seen.security }` uses an unchecked cast; if `scanned` is not a plain object, spreading it silently corrupts or discards it instead of failing closed.

**Resolution:**
Validate the `security` payload at runtime (like `isDraftView` at line 610): require a plain object with `Array.isArray(checks)` and `checks.length > 0` where every element is a non-null object with a valid `outcome`; otherwise print an error to stderr and exit `1`. Validate `scanned` is a plain object before spreading.

---

#### 5. `packages/conformance/src/registry/first-run-ready.ts:87-147` — unclear / incomplete coverage — medium
**Issue (gaps in `I5.security-checks-are-run-once-before-any-run` and brittle coupling):**
- **Realistic breaking changes that leave the assertion passing:**
  1. Changing `security-precheck.ts:136` so that an unreadable scanner report (`findings === null`, e.g., bad exit code or corrupt JSON) is reported as `outcome: 'finished', findings: 0` instead of `outcome: 'unreadable'` — the assertion never tests `unreadable`.
  2. Hardcoding `findings: 0` in `security-precheck.ts:143` instead of `scanned.result.findings.length` — the assertion commits a secret only inside `node_modules/` (removed) and `uncommitted.txt` (uncommitted), so it only ever asserts `findings === 0`.
  3. Deleting `pathProblems` in `security-precheck.ts:79-86` — the assertion only tests `not-pinned`, never path traversal or absolute paths.
  4. Deleting or breaking `POST /readiness` in `packages/api/src/http/server.ts`, `readinessScanner().securityChecks`, or CLI `--manifest` — the assertion calls `securityPrecheck` directly and never exercises the HTTP route or `readinessScanner`.
  5. Leaving `skipped.length > 0` unhandled (Finding 2) — not tested.
- **Harmless changes that make the assertion fail:**
  1. Reordering the checks in `stackManifest('node')` or renaming a check id fails line 111 (`join(',') !== 'secret-scan,static-analysis'`) and line 131 (`const [secretScan, staticAnalysis] = second.checks`).
  2. Adding a third security check to `stackManifest('node')` fails lines 111 and 119 (`clean.specs.length !== 2`).

**Resolution:**
Add cases to `SECURITY_CHECKS_RUN_ONCE_BEFORE_ANY_RUN` for (a) a committed secret verifying `findings === 1`, (b) an unreadable scanner exit/report verifying `outcome === 'unreadable'` and `precheckPassed === false`, and (c) an escaping manifest path refused before any sandbox. Look up checks by `checkId` or `kind` rather than positional index/exact comma-joined order.

---

#### 6. `packages/conformance/src/registry/first-run-ready.ts:149-191` — a tradeoff I would have made differently — low
**Issue (brittle prose/order assertions in `I5.init-offers-a-second-family-without-seating-it`):**
The behavioral checks in this assertion are solid (verifying `mergeEnvFile` + `checkStartup` both as-written with `codex === null` and uncommented with a key), but several checks couple to exact prose and ordering:
- Harmless rewording of comments (`What it buys:`, `What it costs:` at line 164), report phrasing (`second model family`, `OpenAI account` at line 184), comment spacing (`# FACTORY_CODEX_SEATS=` at lines 161, 175), or seat order in `SECOND_FAMILY_SEATS` (`join(',') !== 'specCritic,testCritic,reviewer,testDrafter'` at line 179) will fail the assertion even when the capability holds.

**Resolution:**
Compare `two.settings.codex?.seats` as a set (or sorted) rather than exact order, parse commented variable lines with a regex tolerating whitespace after `#`, and keep exact wording checks in unit tests (`packages/api/test/init.test.ts`) rather than the conformance registry.

---

#### 7. `packages/cli/src/cli.ts:411-419` — a tradeoff I would have made differently — low
**Issue (misleading stderr message for `at: 'provision'` failures):**
`precheckProblem` formats every non-`finished`, non-`unreadable` outcome as:
`security check ${id} produced no result inside its timeout of ${budget}: ${detail}`
When `outcome === 'no-result'` with `at === 'provision'` (e.g., container image pull or sandbox provisioning failure) or when a scanner exits early without finding the seeded secret (`packages/api/test/security-precheck.test.ts:103`), claiming it failed "inside its timeout of ..." is inaccurate and can mislead an operator into raising `timeoutMs` instead of fixing provisioning or the scanner.

**Resolution:**
Distinguish `at === 'provision'` (or omit the "inside its timeout" claim unless the detail/reason is a timeout) in `precheckProblem`.

---

### Mechanisms Assessed as Sound

- **`packages/api/src/init.ts` (`SECOND_FAMILY_SEATS`, `SECOND_FAMILY_LINES`, `initSetup`, `initReport`):** Every added line in `host.env` is commented out, `FACTORY_CODEX_KEY=` is empty (no secret written), `initSetup` still validates round-trip parsing of active variables and refuses overwrites with `wx`, and uncommenting the pair produces a configuration accepted by `mergeEnvFile` and `parseCodexSeats`/`checkStartup`.
- **`packages/api/src/install.ts` (`removeDependencyTrees`):** Clean extraction of the exact removal step `installInto` performs first; both `installInto` and `securityPrecheck` share the same implementation.
- **`packages/api/src/http/server.ts` (`readinessBody`, `POST /readiness` routing and auth):** Authenticated behind the same constant-time local token check as all other routes; `readinessBody` enforces `exactKeys` so callers cannot inject extra fields (`image`, `command`, `limits`, etc.); a refused manifest ends the SSE stream with `refused` and does not invoke `scanner.scan`.
- **`packages/api/src/security-precheck.ts` (scanner & sandbox binding, cleanup):** Uses `parseManifest` and `securityProblems` before provisioning any sandbox, resolves the scanner solely from `components.scanners` via `scannerFor(check.kind, ...)`, passes `components.profile.limits` and `components.workspaces.user`, and removes its temporary directory in `finally`. (Subject to Findings 1 and 2 above.)

---

### Assessment of the Framing (Question 7)

The adversarial framing is **partially right and partially mismatched**:
- **Where it fits:** The host-boundary question ("get this request to read a file, run an image or command, or reach a path the host did not intend") is the right question for `POST /readiness` / `securityPrecheck` and directly surfaced Finding 1 (symlink escape + uncapped `readFile`).
- **Where it is the wrong question:**
  1. For **pre-check vs. run parity**, `POST /readiness` gates nothing and is run by the operator to avoid paying for a doomed run. A motivated party who controls the repository and wants a paid run to fail can simply modify the repository or manifest *after* `readiness` and *before* `create`. The better question here is: *under ordinary, non-adversarial repository shapes (symlinks, submodules, partial materialization, lockfile quirks, uncommitted manifests, provisioning failures), where does the pre-check silently fail open or give the operator a misleading signal?* That is what surfaced Findings 2, 4, and 7.
  2. For **`init`'s second-family offer**, the right question is not adversarial bypass (the lines are comments in a host file the operator edits), but *whether the commented lines stay valid against `mergeEnvFile` and `checkStartup` as configuration evolves, and never silently activate or write a secret*.
  3. For **`scripts/local-check.ts`**, the prompt's specific question (false negatives and silent empty selection) was the right one and surfaced Finding 3.