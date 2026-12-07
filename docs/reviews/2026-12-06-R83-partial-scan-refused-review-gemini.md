# External review of R83, gemini, 2026-12-06

A review of R83 (a security scan that read part of the tree is refused) and of
the two changes that rode in its commit range. Each finding is verified and
answered in `2026-12-06-R83-partial-scan-refused-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools.
  `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex raised gemini-1, 2 and 7 (its 1), gemini-5
  (its 2), gemini-6 (its 3) and the first part of gemini-4 (its 4). gemini
  alone raised 3, the rest of 4, 8, 9 and 10.
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R83-partial-scan-refused-review-bundle.txt`, SHA-256
  `7b15835eb9ae0ebf081edf75c48306c5e58db8b5c99c2dd11e3ca3531d33702f`, base
  `82fff79` (`reviewed/R45`), head `dc210a1` (the unit as shipped, with `v2`
  merged in). It held every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-06-R83-partial-scan-refused-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. A self-report,
  not independently verifiable.
- **Coverage, and any gap:** items 1, 4, 5, 6 and 7 were answered, and the
  workflow and documentation questions. Item 2 (tautological checks) is
  answered through finding 6. Item 3 (fails open) has no section of its own;
  the second part of finding 4 is its only claim of that kind.
- **Citations:** line numbers are positions in the bundle, treated as hints.
  Each finding was located by the function or declaration it describes.

---

reviewed/R45
dc210a1
packages/conformance/src/registry/scan-reach.ts
728efc9154cb1f78d74581437895388d

Prior context: none.
Lookups performed: none.

---

### Findings (ordered by severity)

#### High

1. **`.github/workflows/benchmark-model.yml:27-30,99-159` — factually wrong — high**
   - **Issue:** `model-part` (and `model-tier`) runs on `on: pull_request` and exposes `secrets.ANTHROPIC_API_KEY` to PR-controlled workflow and repository code. Because GitHub Actions executes `on: pull_request` using the workflow file and checkout from the PR's merge commit (`refs/pull/<n>/merge`), any same-repo PR (`head.repo.full_name == github.repository`) can:
     1. **Run without the `run-benchmark-part` label or raise the cap:** Edit `.github/workflows/benchmark-model.yml` in the PR itself to change `types: [labeled]` to `types: [opened, synchronize]`, remove the `if: github.event.label.name == 'run-benchmark-part'` guard, or raise `BENCHMARK_CAP_USD`.
     2. **Expose `ANTHROPIC_API_KEY` and bypass the $3 cap without touching the workflow:** Modify `packages/benchmark/vitest.config.model.ts` or `packages/benchmark/src/comparison.ts` (which is what enforces `BENCHMARK_CAP_USD`, `BENCHMARK_ITEMS`, and `BENCHMARK_ARMS`) to ignore the cap, switch to a more expensive model, make unbounded API calls, or exfiltrate `process.env.ANTHROPIC_API_KEY` over the network or into the uploaded `docs/benchmark/v2-part-*.json` artifact.
     3. **Bypass the `grep` guard:** Line 118 (`grep -q "BENCHMARK_ITEMS" packages/benchmark/src/comparison.ts`) only checks for the substring anywhere in the file (even in a comment) and provides no assurance that the tree enforces selectors.
   - **Resolution:** Move paid benchmark execution to a workflow triggered from the trusted default branch (`workflow_dispatch` or `pull_request_target` with strict separation), run the cap-enforcing harness/relay from a pinned commit on `v2` rather than from the PR checkout, and never pass `ANTHROPIC_API_KEY` directly into PR-controlled test/benchmark code (route calls through a host-side metering proxy that enforces the $3 cap outside the PR's code).

2. **`.github/workflows/benchmark-model.yml:101-106` — factually wrong — high**
   - **Issue:** Label-to-HEAD TOCTOU race allows a PR to run code or `docs/benchmark/part-run.json` selectors the label's author never saw. Adding `run-benchmark-part` does not pin a commit SHA; `actions/checkout@v5` checks out the PR's current merge ref (`refs/pull/<n>/merge`). A push to the PR branch between the reviewer reading the PR and clicking the label (or between the label event and checkout) silently swaps both the code executed with `ANTHROPIC_API_KEY` and `docs/benchmark/part-run.json`.
   - **Resolution:** Require the authorizing trigger to name an explicit commit SHA (e.g., `workflow_dispatch` taking a PR number + reviewed head SHA, or an approval comment/check that pins the SHA) and verify `github.event.pull_request.head.sha` matches before checking out that exact SHA.

3. **`packages/api/src/scan.ts:186-197` — factually wrong — high**
   - **Issue:** `unableToFind` checks whether every source file appears in Semgrep's `paths.scanned`, which is the **union** of files touched by *any* rule in the configuration. Any Semgrep config that includes a single cross-cutting `languages: [regex]` or `languages: [generic]` rule without `paths.include` (e.g., a generic check for conflict markers, `http://`, or `TODO`) causes Semgrep to list every file in the tree in `paths.scanned`. As a result, `unableToFind` admits the scan even if the actual `typescript`/`javascript`/`python` rules exclude entire directories (`paths.exclude: ['src/auth/**']`) or omit a declared language completely.
   - **Resolution:** Do not rely solely on Semgrep's top-level `paths.scanned` union across mixed `regex`/`generic` and AST rules. Either run language-specific rules separately from `regex`/`generic` rules (or inspect rule-level target coverage / disallow unscoped `regex`/`generic` rules from satisfying language coverage), or require each declared language to have at least one language-scoped rule whose `paths` do not exclude source files.

4. **`packages/adapters/src/detect.ts:204-219`, `packages/api/src/scan.ts:122-134,190-197` — factually wrong — high**
   - **Issue:** What counts as "source" is derived solely from manifest filenames (`package.json`, `pyproject.toml`, `requirements[\w.-]*\.txt`) and regular-file extensions, allowing a task (or a repo) to leave executable source completely unscanned while `unableToFind` passes:
     1. **Unmanifested second-language files:** In a Node.js repo (locked to `[javascript, typescript]`), a task writes `scripts/evil.py` (without adding `pyproject.toml` or `requirements*.txt`) and invokes it from Node or a script. `stackSource` returns `NODE_SOURCE` only, `filesWith` omits `scripts/evil.py`, and Semgrep never scans it. The symmetric bypass works in a Python repo by writing `helper.js` without `package.json`.
     2. **Legacy Python manifests fail open:** A Python repository using `setup.py`, `setup.cfg`, or `Pipfile` (with no `pyproject.toml` or `requirements*.txt`) causes `stackSource` to return `[]`. Because `source` is empty (`scan.ts:190-197`), `unableToFind` returns `undefined` even if Semgrep scanned zero files.
     3. **Symlinks and extensionless scripts:** `copyScanned` preserves symlinks (`verbatimSymlinks: true`), while `filesWith` (`scan.ts:129`) only collects `entry.isFile()` (which is `false` for symlinks) and matches `extname(entry.name)`. A task can place `eval(x)` in `src/payload.txt` and create a symlink `src/app.js -> payload.txt` (which Node executes, while both `filesWith` and Semgrep skip it), or write an extensionless executable script (`bin/cli` with `#!/usr/bin/env node` or `#!/usr/bin/env python3`).
   - **Resolution:** Collect source extensions directly from the files present in the tree (union of `NODE_SOURCE` and `PYTHON_SOURCE` whenever any such file exists, rather than gating on manifests), recognize `setup.py`/`setup.cfg`/`Pipfile`, fail closed when `source.length === 0` if the tree contains executable scripts or symlinks to non-source files, and either resolve/scan symlink targets inside the tree or refuse symlinks carrying source extensions.

#### Medium

5. **`packages/adapters/src/security.ts:284-299,312-313` — a tradeoff I would have made differently — medium**
   - **Issue:** Seeding gitleaks only with `github-pat` at `runtime-scan-proof.txt` and `runtime-scan-proof/proof.<source-ext>` leaves three realistic, non-deceptive gitleaks misconfigurations completely undetected:
     1. **Non-source config/data extensions:** Secrets most commonly leak in `.env`, `.json`, `.yaml`, `.yml`, `.toml`, `.sh`, `.pem`, `.key`, or `.ini` files. A gitleaks allowlist skipping noisy config files (e.g., `paths = ['''\.json$''', '''\.ya?ml$''', '''\.env''', '''\.toml$''']`) still reports every seed and passes.
     2. **Real repository directories and depth >= 2:** All subdirectory seeds live at depth 1 under the synthetic `runtime-scan-proof/` directory. An overly broad allowlist like `paths = ['''^src/''']`, `paths = ['''packages/''']`, or a depth-2 pattern `'''^[^/]+/[^/]+/'''` hides the entire repository while reporting all seeds.
     3. **Rule-specific allowlists / disabled rules:** Because only `github-pat` is seeded, a configuration that allowlists or disables other critical rules (e.g., `aws-access-token`, `private-key`, `anthropic-api-key`) still reports every seed and passes.
   - **Resolution:** Seed common secret-bearing config extensions (`.env`, `.json`, `.yaml`, `.yml`, `.toml`, `.sh`, `.pem`) in addition to source extensions, and seed inside a nested path (e.g., `runtime-scan-proof/nested/...`) or an existing directory of the tree; complement seeding with static validation of the gitleaks TOML config's `[allowlist]` sections.

6. **`packages/conformance/src/registry/scan-coverage.ts:49-201` — factually wrong — medium**
   - **Issue:** Several realistic regressions to R83's checks leave all three conformance assertions in `scan-coverage.ts` passing:
     1. **Dropping `options.stack` from `scanTree` (`packages/api/src/scan.ts:246`):** Changing `stackSource([options.stack, scratch.tree], options.installed)` to `stackSource([scratch.tree], options.installed)` still passes all three assertions in `scan-coverage.ts`. In `UNREAD_SOURCE_IS_REFUSED` (line 84) and `REFUSED_WHERE_EVERY_SCAN_RUNS` (line 169), the scanned tree *adds* a manifest on top of the base's manifest; neither assertion tests a change that *removes* a manifest from the scanned tree while keeping source files. (Confidence: medium — `scan-reach.ts` was only shown as a diff, so I cannot confirm whether an R80 assertion covers manifest removal.)
     2. **Dropping `options.installed` from `stackSource` (`scan.ts:246`):** `scan()` in `scan-reach.ts:75` hardcodes `installed: []`, so `scan-coverage.ts` never exercises `skip` through `scanTree`.
     3. **Dropping `requirements*.txt` or re-enabling manifest parsing:** Every Python fixture in `scan-coverage.ts` uses a valid `pyproject.toml`.
     4. **Reverting `scanNames` (`scan.ts:341`) to single-file seeding:** Neither `scan-coverage.ts` nor `packages/api/test/scan.test.ts` tests `scanNames` against `SPARES_THE_ROOT` or per-extension allowlists.
     5. **Subdirectory `.mts`/`.cts` coverage for `NODE_MODULE_RULE`:** `module` (line 63) places `legacy.cts` and `vitest.config.mts` only at the root, not under a subdirectory.
   - **Resolution:** Add conformance cases for (a) a change that deletes `package.json`/`pyproject.toml` at `verify`, (b) `scanTree` with a populated `installed` directory containing a foreign manifest, (c) a malformed `package.json` and a `requirements-dev.txt` manifest, (d) `scanNames` under `SPARES_THE_ROOT`, and (e) a `.mts`/`.cts` file inside a subdirectory (e.g., `src/mod.mts`).

7. **`.github/workflows/benchmark-model.yml:144-152` — unclear — medium**
   - **Issue:** Unlike `model-tier` (lines 83-89), `model-part` does not explicitly set `BENCHMARK_TIER: fast` or `BENCHMARK_CALL_USD`, relying on "the tier's own defaults" inside the PR's code. Even without malicious intent, a PR that changes the default tier or call-price estimate can silently run a slower/pricier tier or miscalculate the worst-case call cost against `BENCHMARK_CAP_USD: '3'`.
   - **Resolution:** Pin `BENCHMARK_TIER: fast` and `BENCHMARK_CALL_USD` explicitly in `model-part`'s `env:` block, matching `model-tier`.

8. **`packages/adapters/src/detect.ts:204-219`, `packages/adapters/src/python/config.ts:199-201` — a tradeoff I would have made differently — medium**
   - **Issue:** Harmless repository changes can cause false refusals of scans that read all actual source:
     - `isPythonManifestName` matches `/^requirements[\w.-]*\.txt$/u` at **any depth**, so a harmless documentation file like `docs/requirements.txt` or `specs/requirements-v2.txt` in a Node.js repo with a single `.py` helper/fixture causes `stackSource` to require Python scanning and refuse the Node.js scan.
     - Similarly, a test fixture directory holding a sample `package.json` + `.js` file in a Python-only repo (or `pyproject.toml` + `.py` in a Node.js-only repo) triggers a refusal even though the fixture is test data, not a project stack.
   - **Resolution:** Document this explicitly for repo owners (or scope fixture exclusions deliberately via policy), and tighten `requirements*.txt` detection or require `pyproject.toml` / root-level requirements files when non-Python directories like `docs/` hold prose `.txt` files.

9. **`README.md:260-272`, `.env.example:25-33` — unclear — medium**
   - **Issue:** Following the GitHub token and trial-branch instructions can lead to a configuration less safe than the text implies:
     1. **False sense of branch isolation:** The text recommends creating a throwaway `olympus-trial` branch "instead of an important `main` branch" and states "The runtime does not push commits directly to the base branch." However, a GitHub fine-grained PAT with **Contents: Read and write** and **Pull requests: Read and write** on `FACTORY_GIT_REPOSITORY` is **repository-wide** (GitHub cannot scope fine-grained PATs to a single branch). Unless `main` has branch protection rules blocking pushes/merges from that token, `FACTORY_GIT_TOKEN` has full write/merge power over `main`.
     2. **Risk of weakening branch protection:** Telling operators that the base branch's "protection rules must allow the token to create the run branch and merge the pull request" (and not require linear history) can lead them to disable required PR reviews or grant token bypass on `main` (since the token that opens the PR cannot approve its own PR). Note also a minor inaccuracy: branch creation (`factory/<run-id>`) is governed by rules matching `factory/*`, not the base branch's protection rule.
   - **Resolution:** State explicitly that `FACTORY_GIT_TOKEN` has write access to every unprotected branch in the repository, recommend protecting `main` (or using a dedicated disposable repository for trials), and clarify that only the trial branch's ruleset should permit the token to merge without a second reviewer.

#### Low

10. **`packages/api/src/scan.ts:369` — a tradeoff I would have made differently — low**
    - **Issue:** In `scanNames`, seeded secrets are filtered out by `s.fingerprint !== proof.fingerprint` rather than by file path (`!proof.files.includes(...)` as in `scanTree:266`). Because `PROOF_TOKEN` is deterministically derived from public source (`derivedText('secret-scan proof', ...)`), if a changed path name itself contained `PROOF_TOKEN`, `scanNames` would filter it out instead of returning it for redaction. (Low impact since `PROOF_TOKEN` is a dummy value, not a real secret, though inconsistent with `scanTree`.)
    - **Resolution:** Filter `scanNames` secrets by location path (excluding `proof.files`) once `ScannedSecret` carries its path, matching `scanTree`.

---

### TypeScript Escape Hatches

No unsafe TypeScript escape hatches were introduced in the production diff. `NonNullable<SecurityScanner['proof']>` (`scan.ts:138`) is sound; the casts in `packages/conformance/src/registry/scan-coverage.ts:57` and `nightly.ts:122` are immediately guarded by runtime checks (`typeof initRules !== 'string'`, `Array.isArray(findings)`).

---

### Mechanisms Assessed as Sound

- **`proofClash` and `seedProof` (`packages/api/src/scan.ts:141-153,239-247`):** Checking all root entries case-insensitively via `readdir` before provisioning, refusing on any collision (whether file, directory, or symlink), and writing seeds with `{ flag: 'wx' }` prevents clobbering tree files or letting a tree pre-populate `runtime-scan-proof`.
- **Proof verification and scrubbing in `unableToFind` / `scanTree` (`packages/api/src/scan.ts:176-185,266`):** Requiring both exact path match (`f.location.path === file`) and exact `proof.fingerprint` for *every* seeded file prevents an unrelated rule matching `TOKEN=` from satisfying the check, and keeping `SCAN_PROOF_DIR` and `PROOF_TOKEN` out of refusal reasons and stored results avoids leaking internal proof paths.
- **Unparsed manifest detection (`packages/adapters/src/detect.ts:214-215`):** Identifying `package.json` and Python manifests by filename without parsing prevents a task from corrupting a manifest to disable stack detection.
- **`part-run.json` parsing in `benchmark-model.yml:117-128`:** `set -euo pipefail`, strict key validation (`items`/`arms` only), and the `/^[a-z0-9]+(-[a-z0-9]+)*$/` regex prevent `$GITHUB_ENV` newline or variable injection from `part-run.json`.

---

### Assessment of the Framing

The adversarial framing is **right for `model-part`**, where it directly surfaces the broken trust boundary of running PR-controlled workflow/benchmark code with `ANTHROPIC_API_KEY`.

For **Semgrep and gitleaks coverage**, however, the framing exposes a deeper design limit in the chosen mechanisms:
- For **Semgrep**, treating `paths.scanned` (a file-level union across all rules) as proof of static-analysis coverage breaks as soon as a rule set includes any general `regex`/`generic` rule, and deriving "source" solely from manifest filenames creates both blind spots (unmanifested scripts, `setup.py`, symlinks) and false refusals (`docs/requirements.txt`, test fixtures). A better question is: *How can the runtime verify per-language rule coverage over all executable/source files present in the tree, without letting a `regex` rule mask an excluded AST rule?*
- For **gitleaks**, black-box seeding in a synthetic directory can only sample a tiny fraction of extensions, paths, and rules. A better question is: *Should the runtime parse and constrain the gitleaks TOML configuration directly (e.g., bounding `[allowlist]` and verifying required rule sets) instead of relying solely on synthetic probe files?*