# External review of R80, gemini, 2026-11-29

An external review of R80: the refusal of a security scan that could find nothing, a static-analysis scan that read none of its tree's source and a secret scan that does not report the secret the runtime seeds. It was triaged in `2026-11-29-R80-scan-could-find-nothing-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** gemini-2, gemini-3 and gemini-4 were raised by codex too (codex-1, codex-3, codex-2). It raised gemini-1, gemini-5, gemini-6 and gemini-7 alone.
- **Date:** 2026-11-29
- **Bundle:** `2026-11-29-R80-scan-could-find-nothing-review-bundle.txt`, SHA-256 `5f164be244e61177dd111f4159293fc27ee73f138e3b7704cb19b1076f0ea372`, base `50dda4a` (`reviewed/R78`), head `6f66c69` (the unit as shipped, before the review files). It held every new file in full and every modified file as a function-context diff, the review tooling changes merged since the base among them; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-29-R80-scan-could-find-nothing-review-prompt.txt`.
- **Prior context and lookups:** it stated none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** all seven items were answered; item 5 through finding 3.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository. Each finding was located by the construct it names.

reviewed/R78
6f66c69
scripts/run-external-review.ts
7bda29353eed6e6e9a03b6fa029dd718

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/adapters/src/security.ts:205-238, 310-313` and `packages/api/src/scan.ts:140-146` — factually wrong — high

**Semgrep silently skips oversized (>1 MB) and minified source files into `paths.skipped` with `errors: []`, allowing the untrusted tree to hide findings while passing `unableToFind`.**

`STATIC_ANALYSIS_SCANNER.invocation` (`packages/adapters/src/security.ts:310-313`) does not disable Semgrep's default file-size cap (`--max-target-bytes`, 1,000,000 bytes by default) or minified-file heuristic. When Semgrep skips a file for either reason, it exits `0`, leaves `report.errors` empty (`[]`), omits the file from `report.paths.scanned`, and records it only in `report.paths.skipped`. `parseSemgrepReport` (`security.ts:205-222`) only rejects on `report.errors.length > 0`, `semgrepScanned` (`security.ts:229-238`) ignores `report.paths.skipped`, and `unableToFind` (`scan.ts:144`) only requires *at least one* source file in `paths.scanned`.

- **Concrete bypass (tree-controlled):** In any repository with at least one normal source file (e.g., `src/index.ts`), the change places a sink (e.g., `eval(x)`) in `src/payload.ts` and either:
  1. Pads `src/payload.ts` with >1,000,000 bytes of whitespace or comments (`exceeded_size_limit`), or
  2. Formats `src/payload.ts` on a single long low-whitespace line (`minified_file`, e.g., >1,000 characters on one line).
  Semgrep scans `src/index.ts`, silently skips `src/payload.ts`, exits `0` with `errors: []`, passes `unableToFind`, and records a clean scan (`findings: []`) with the sink dropped from the result.

- **Resolution:** Pass `--max-target-bytes=0` to Semgrep, parse `report.paths.skipped` in `parseSemgrepReport` / `semgrepScanned`, and refuse the scan if any source file (or any copied file outside `.git/`) appears in `paths.skipped` rather than `paths.scanned`.

---

#### 2. `packages/api/src/scan.ts:144` and `packages/adapters/src/detect.ts:185-200` — factually wrong — high

**`unableToFind` checks `source.some((file) => read.has(file))` over a flat union of all Node and Python extensions, so scanning a single peripheral or decoy file passes while leaving 100% of the code that matters unscanned.**

`stackSource` (`detect.ts:185-200`) pools `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` together for any `package.json`, and concatenates `.py` for dual-stack trees. `unableToFind` (`scan.ts:144`) passes as soon as *one* file from that entire list appears in `paths.scanned`.

- **Concrete bypasses (configuration- and tree-controlled):**
  1. *JavaScript rules on a TypeScript repository (common accidental config error):* A Semgrep config specifies `languages: [javascript]` on a TypeScript repo. Any single `.js`/`.mjs`/`.cjs` config file (e.g., `eslint.config.mjs`, `postcss.config.cjs`, `jest.config.js`) is scanned by Semgrep, while 100% of `.ts`/`.tsx` source files are skipped. `source.some(...)` returns `true` and the scan is recorded as clean. Even on a pure-`.ts` repo, the untrusted tree can add a 1-byte `a.js` to satisfy the check.
  2. *Polyglot / dual-stack repo (accidental config error or tree decoy):* In a repo with both `package.json` and `pyproject.toml`, Semgrep rules covering only Python pass while scanning zero JS/TS files, and vice versa. Worse, on a Python repo whose Semgrep rules mistakenly target JavaScript, the untrusted tree can add `package.json` (`{}`) and `a.js` (`1;`); `stackSource` then includes `NODE_SOURCE`, Semgrep scans `a.js`, and `unableToFind` passes while zero `.py` files were scanned.
  3. *Path-restricted Semgrep rules:* A Semgrep rule with `paths: { exclude: ["src/"] }` or `paths: { include: ["test/empty.ts"] }` scans one file, satisfies `source.some(...)`, and leaves all production source unscanned.

- **Resolution:** Require full coverage rather than existential coverage: every file in `source` (or at minimum every file in `source` per language/extension family present in the tree, plus every source file added/modified by the change) must appear in `paths.scanned`.

---

#### 3. `packages/api/src/scan.ts:137` and `packages/adapters/src/security.ts:114-125, 241-258` — factually wrong — high

**The gitleaks proof only verifies that *any* finding was reported at a fixed, root-level `.txt` filename (`runtime-scan-proof.txt`), allowing configurations that suppress all real repository files or all default secret rules to pass both `gitleaksRulesProblem` and `unableToFind`.**

Three weaknesses compound here:
1. `SCAN_PROOF_FILE` (`security.ts:241`) is always `'runtime-scan-proof.txt'` at the tree root (no `/` in its relative path, `.txt` extension), and `SECRET_PROOF.text` (`security.ts:255-258`) is a fixed, publicly derivable `github-pat` string (`TOKEN=ghp_...`).
2. `unableToFind` (`scan.ts:137`) checks only `!findings.some((f) => f.location.path === proof.file)` — it does not check `f.rule` (e.g., `'github-pat'`) or the expected fingerprint/secret.
3. `gitleaksRulesProblem` (`security.ts:114-125`) checks only `isTable(document.extend) && document.extend.useDefault === true` and inspects no other keys under `[extend]` (such as `disabledRules`) and no `[allowlist]` / `[[allowlists]]` blocks.

- **Concrete bypasses (configuration-controlled):**
  1. *Path allowlist skipping subdirectories or code extensions (accidental or deliberate):*
     ```toml
     [extend]
     useDefault = true

     [allowlist]
     paths = ['''/''']
     ```
     (or `paths = ['''\.(ts|tsx|js|jsx|py|json|env|ya?ml)$''']`, or a pure RE2 complement regex matching every path except `runtime-scan-proof.txt`: `paths = ['''^(?:[^r]|r(?:$|[^u])|...|runtime-scan-proof\.txt.)''']`). Because `runtime-scan-proof.txt` is at root with no `/` and a `.txt` extension, gitleaks still reports the proof, `unableToFind` passes, the proof is stripped, and every file in every subdirectory (or every code file) is ignored.
  2. *Disabling default rules via `[extend] disabledRules`:*
     ```toml
     [extend]
     useDefault = true
     disabledRules = [ ...all default rules... ]

     [[rules]]
     id = "proof-only"
     regex = '''^TOKEN='''
     ```
     `gitleaksRulesProblem` admits this because `extend.useDefault === true`. Even if `github-pat` is disabled, `"proof-only"` emits a finding at `runtime-scan-proof.txt`, satisfying `f.location.path === proof.file`. Even without a custom rule, disabling every default rule *except* `github-pat` passes both checks while blinding gitleaks to AWS keys, private keys, and all other secret types. *(Confidence: high on `unableToFind` and `gitleaksRulesProblem`; medium-high on `[extend] disabledRules` support in pinned gitleaks 8.21.2 — verify against the pinned image.)*

- **Resolution:**
  - In `unableToFind`, require the finding at `proof.file` to match the expected default rule (`github-pat`) and expected fingerprint/value, not just `location.path`.
  - In `gitleaksRulesProblem`, reject `disabledRules` (and any unexpected keys under `[extend]`).
  - Seed proof tokens in paths that mirror real repository structure (e.g., inside a subdirectory with a source extension, or randomized per-scan directory/filename derived from the tree's directories/extensions) so static root/extension path allowlists cannot leave the canary intact while skipping the tree.

---

#### 4. `packages/api/src/scan.ts:107-119, 190` and `packages/adapters/src/detect.ts:185-200` — factually wrong — high

**`stackSource` and `filesWith` derive the required source set from untrusted files in the copy being scanned, allowing the tree to make `source` empty and fail `unableToFind` open to a clean scan.**

This directly violates the invariant that an agent may not be judged by an artifact it can write.

- **Concrete bypasses (tree-controlled):**
  1. *Removing or breaking the manifest:* `scanTree` (`scan.ts:190`) calls `stackSource(scratch.tree)` on the copy of the untrusted tree. `stackSource` (`detect.ts:196-200`) returns `NODE_SOURCE` only if `manifestOf(root, new Map()) !== null` and `PYTHON_SOURCE` only if `isPythonProject(root)`. If the tree deletes or writes invalid JSON into `package.json` (with no Python manifest), `stackSource` returns `[]`, `filesWith` returns `[]`, and `unableToFind` (`scan.ts:144`: `if (source.length > 0 && ...)`) returns `undefined` — recording a clean scan even when Semgrep scanned zero files (`paths.scanned: []`). `packages/api/test/scan.test.ts:123` explicitly exercises and admits this. *(Confidence: certain for missing `package.json` per `scan.test.ts:123`; high for invalid JSON / `isPythonProject`, though `manifestOf` and `isPythonProject` bodies are outside this diff and should be verified in `packages/adapters/src/detect.ts`.)*
  2. *Symlinked source files or directories:* `copyScanned` (`scan.ts:100`) copies symlinks verbatim (`verbatimSymlinks: true`), while `filesWith` (`scan.ts:113-114`) ignores symlinks because `entry.isDirectory()` and `entry.isFile()` are both `false` for symlinks. If a tree puts its source behind a symlinked directory (e.g., `src -> _lib`) or symlinks `.ts`/`.py` entrypoints to non-source filenames, `filesWith` returns `[]` and `unableToFind` fails open even if Semgrep reads nothing (while Node and Python still execute through symlinks).
  3. *Nested manifests / uppercase extensions / extensionless scripts:* In a monorepo with `apps/web/package.json` (no root manifest), or files named `App.TS` / `script.PY` (`extname` is case-sensitive in `scan.ts:114`) or extensionless shebang scripts, `filesWith` misses them and `unableToFind` can fail open.

- **Resolution:** Pass the expected stack/source extensions from the trusted run/adapter resolution (derived from the admitted base, not re-detected from the untrusted change tree); refuse when `paths.scanned.length === 0` on any non-empty tree (or when a stack was declared at admission and disappeared); normalize `extname(entry.name).toLowerCase()`; and either follow bounded in-tree symlinks or reject symlinks to source/manifests.

---

#### 5. `packages/api/src/scan.ts:178-191` — factually wrong (on case-insensitive filesystems) — medium

**Case-sensitive filename checks for `proof.file` (and potentially `inTreeConfig`) misfire on case-insensitive host filesystems (Windows/macOS), including Docker Desktop bind mounts.**

`packages/api/src/scan.ts:184` checks `(await readdir(scratch.tree)).includes(proof.file)` with exact-case string equality. On Windows (NTFS) or macOS (case-insensitive APFS), if the untrusted tree contains `RUNTIME-SCAN-PROOF.TXT`, the check returns `false` (bypassing the clean `{ ok: false, at: 'provision' }` refusal), and line 191 (`writeFile(..., { flag: 'wx' })`) throws an uncaught `EEXIST` instead of returning a `ScanOutcome` refusal (the same applies to `.SEMGREPIGNORE` at line 188 if `setAsideNamed` is case-sensitive).

More seriously, for `SECRET_SCANNER` (`ownInTree: []`), there is no `writeFile` for `.gitleaksignore`. If `setAsideNamed` (body outside this diff — *confidence: medium, verify `setAsideNamed` in `packages/api/src/scan.ts`*) matches case-sensitively, a tree containing `.GITLEAKSIGNORE` on a case-insensitive host mount survives `setAsideNamed` without error, and gitleaks inside a container mounting that directory resolves `.gitleaksignore` to `.GITLEAKSIGNORE`, suppressing tree findings while still reporting `runtime-scan-proof.txt`.

- **Resolution:** Compare names case-insensitively (`name.toLowerCase()`) in the `proof.file` check and in `setAsideNamed`, and return a structured `{ ok: false, at: 'provision' }` refusal if `ownInTree`/`proof` writes fail with `EEXIST`/`EISDIR`.

---

#### 6. `packages/api/test/scan.test.ts:93-99` — factually wrong — low

**Partially tautological unit test: asserts that tree findings survive proof-stripping on a tree that contains no findings.**

The test at `packages/api/test/scan.test.ts:93-99` is titled `"a secret scan reports the tree's findings without the secret the runtime seeded, which is in no result"`, but runs against `{ 'a.txt': 'nothing here\n' }` and asserts `expect(outcome.result.findings).toEqual([])`. That assertion would still pass if `scanTree` dropped *all* findings instead of filtering only `f.location.path !== proof.file`. (The Docker conformance assertion `SECRET_SCAN_PROVED` in `packages/conformance/src/registry/scan-reach.ts:154-183` *does* plant a PAT in `x.py` and checks it is retained, so the property is tested at the conformance layer, but this unit test is tautological for the first half of its claim.)

- **Resolution:** Put a `SEEDED_SECRET` in `a.txt` in `scan.test.ts:94` and assert `outcome.result.findings` contains exactly that finding while `SCAN_PROOF_FILE` and `proof.text` appear nowhere in `outcome.result`.

---

#### 7. `packages/conformance/src/registry/scan-reach.ts:277, 286, 309` — unclear — low

**`REFUSED_WHERE_EVERY_SCAN_RUNS` claims to assert that `verify` leaves the check unstarted "on every iteration", but collapses all iterations into one `Map`.**

At `scan-reach.ts:277`, `lineOverRealScanners` builds `verify: new Map(evidence.flatMap((b) => b.unstarted.map((u) => [u.checkId, u.reason] as const)))`. Merging all iterations' `unstarted` arrays into a single map by `checkId` loses per-iteration visibility: if one iteration left `static-analysis` unstarted and another did not, `atVerify.verify.get('static-analysis')` still matches. Additionally, `atVerify` exercises only `static-analysis` at `verify`, not `secret-scan` (e.g., a change introducing `runtime-scan-proof.txt` at `verify`).

- **Resolution:** Return per-iteration `unstarted` maps from `lineOverRealScanners` and assert `evidence.length > 0 && evidence.every(...)` in `REFUSED_WHERE_EVERY_SCAN_RUNS`, and add a `verify`-stage case for `secret-scan`.

---

### Additional Requested Assessments

#### Item 4 — TypeScript Escape Hatches

None found in the production code under review (`packages/adapters/src/`, `packages/api/src/`). Both `gitleaksRulesProblem` and `semgrepScanned` narrow `unknown` results from `parseToml`/`parseJson` with runtime guards (`isTable`, `isRecord`, `Array.isArray`, `typeof`) and contain no `as`, `any`, or non-null assertions. The only casts in the diff are in conformance test harnesses (`packages/conformance/src/registry/nightly.ts:120` has a redundant `findings as unknown[]` after `Array.isArray(findings)`; `packages/conformance/src/registry/scan-reach.ts:252,258` casts test manifest JSON).

#### Item 6 — Mechanisms Assessed as Sound

- **Writing an empty `.semgrepignore` via `ownInTree` (`packages/adapters/src/security.ts:306`, `packages/api/src/scan.ts:188`):** Sound (on case-sensitive Linux filesystems, assuming `setAsideNamed` removes `.semgrepignore` at every depth). It neutralizes Semgrep 1.95.0's built-in ignore list (`test/`, `tests/`, `dist/`, `build/`, `vendor/`, `node_modules/`), and `NO_DIRECTORY_SKIPPED` verifies this directly against the pinned image.
- **Fail-closed parsing in `semgrepScanned` (`packages/adapters/src/security.ts:229-238`, `packages/api/src/scan.ts:141-142`):** Sound. Missing or malformed `paths.scanned` returns `undefined` rather than `[]` and refuses the scan.
- **Requiring `[extend] useDefault = true` across all three admission points (`packages/adapters/src/security.ts:114-125`, tested in `MUST_EXTEND_DEFAULT`):** Sound as a baseline gate against rule-less or custom-only configs, though incomplete without blocking `disabledRules` (Finding 3).
- **Runtime-derived `SECRET_PROOF` and redaction from rendered results/refusals (`packages/adapters/src/security.ts:244-258`, `packages/api/src/scan.ts:138, 216`):** Sound for its narrow goal of avoiding a literal secret in source and keeping the proof out of stored outputs.
- **Review-runner tooling updates (`scripts/review-runner/*`, `.claude/skills/*`):** Sound. The `gemini-4-neon` pin preserves the no-fallback-model invariant and defensive `parseGeminiResponse` checks.

#### Item 7 — Critique of the Framing (`a tradeoff I would have made differently` / structural finding)

The framing asks how a tree or config could get a scan that *"read none of the code that matters, or whose rules could not report a secret"* recorded as clean — and R80 answered that exact question with **existential liveness checks** ("did Semgrep scan *at least one* file of the stack?" and "did gitleaks find *one* fixed root-level `github-pat`?").

That framing is too weak for both stated threat models:
- **Against Party 1 (controls the tree):** The tree does not need the scanner to read *nothing* to hide a vulnerability or secret — it only needs *the one file carrying the finding* to be skipped (e.g., Semgrep's 1 MB limit or minified-file skip in Finding 1, symlinks in Finding 4) while any other normal file satisfies the existential check. Whole-scan liveness ("could find *something*") does not enforce per-file coverage ("actually scanned every file the change wrote").
- **Against Party 2 (accidental misconfiguration):** Realistic accidental mistakes are partial-coverage mistakes — `languages: [javascript]` on a TypeScript repo that contains `eslint.config.mjs` (Finding 2), one language configured in a Node+Python repo (Finding 2), or an overbroad path allowlist containing `/` that misses root `.txt` files (Finding 3) — rather than `languages: [ruby]` or `paths = ['.*']`.

A better adversarial question for this code is: **For every file the change adds or modifies (and every source language the repository declares), can the scanner silently skip it — either via scanner defaults, tree-controlled manifests/symlinks, or partial-coverage config errors — while still recording the scan as clean?**