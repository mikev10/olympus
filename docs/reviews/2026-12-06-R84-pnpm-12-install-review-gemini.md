# External review of R84, gemini, 2026-12-06

The pnpm 12 install and audit (R84), with two changes that rode in the range: a benchmark workflow and README wording. Every finding is verified and answered in `2026-12-06-R84-pnpm-12-install-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex raised gemini-1 (as codex-2), gemini-2 in part (codex-3), gemini-3 (codex-4), gemini-5 (codex-1), and parts of gemini-6 (codex-5, codex-6). gemini-4 was raised by gemini alone.
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R84-pnpm-12-install-review-bundle.txt`, SHA-256 `84b6decf38d28b601afc683f0f0cd95b914622b52d2575b4d8c982222f075f63`, base `reviewed/R45`, head `514677e` (the unit as shipped, before any review fix). It held 22 sections: every new file in full and every modified file as a function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-06-R84-pnpm-12-install-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. That is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 5, 6 and 7 were answered. Item 2 (tautological checks) and item 4 (language escape hatches) came back empty: neither is mentioned, which clears nothing.
- **Citations:** line numbers refer to the bundle's diffs, not the repository, and were treated as hints: each finding was located by the construct it names.

---

reviewed/R45
514677e
packages/vault/test/local.test.ts
bf9b1ac608ea26476b207023ee34076c

Prior context: none. Lookups performed: none.

---

### Findings

#### 1. `.github/workflows/benchmark-model.yml:100-150` — factually wrong — high
**Issue / bypass:** The workflow comments claim that adding `run-benchmark-part` *"is the authorization for that cap and no more"* (lines 11–12) and that `$3` is *"The most this run may spend, in US dollars, whatever the pull request asks for"* (line 142). Against the code in the workflow, this is false:
- `actions/checkout@v5` (line 106) checks out the pull request's own code, runs `pnpm install --frozen-lockfile` (line 132), and runs `vitest` from that checkout (line 150) with `ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}` in the environment (line 146).
- Both the spending cap (`BENCHMARK_CAP_USD: '3'`) and the item/arm filters (`BENCHMARK_ITEMS`, `BENCHMARK_ARMS`) are enforced solely by the PR's own code. Anyone who can push to a branch in `github.repository` can edit `packages/benchmark/` or `vitest.config.model.ts` (leaving the literal string `BENCHMARK_ITEMS` in a comment in `packages/benchmark/src/comparison.ts` to pass `grep -q` at line 119) to ignore `BENCHMARK_CAP_USD`, run the entire corpus, or directly exfiltrate `ANTHROPIC_API_KEY` over the runner's unrestricted network.
- Even without adversarial intent, `model-part` does not set `BENCHMARK_TIER` or `BENCHMARK_CALL_USD` in `env:`, relying on the PR branch's defaults; a PR changing those defaults silently changes the tier or call price.
- **Who can trigger it & TOCTOU:** Any user with **Triage** permission (not just maintainers) can add/remove `run-benchmark-part` or `run-benchmark` repeatedly on any open same-repo PR to multiply spend arbitrarily (no concurrency/dedup guard). Because `actions/checkout@v5` checks out the moving PR ref rather than a reviewed SHA, a push between review and labelling races the authorization.

**Resolution:** Enforce the spending cap outside the PR's code (e.g., a dedicated API key with a hard $3 limit, or run the benchmark runner/proxy from a trusted base ref rather than the PR head); pin `BENCHMARK_TIER: fast` and `BENCHMARK_CALL_USD` explicitly in `env:`; and gate secret access behind a GitHub Environment requiring maintainer approval on a specific commit SHA.

---

#### 2. `packages/adapters/src/audit.ts:154` & `packages/api/src/nightly.ts:393, 421` — factually wrong — high
**Issue / bypass:** The nightly pnpm audit copies `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` **as written** into the audit sandbox (`nightly.ts:393`), without filtering `pnpm-workspace.yaml` through `keptSettings` or stripping `pnpm.auditConfig` from `package.json`.
- **Concrete bypass (clean report hiding known advisories):** A party controlling the tree can add:
  ```yaml
  auditConfig:
    ignoreGhsas:
      - GHSA-xvch-5gv4-984h
  ```
  (or `ignoreCves`) to `pnpm-workspace.yaml` — or `"pnpm": { "auditConfig": { "ignoreGhsas": [...] } }` to `package.json`. When `pnpm audit --json --pm-on-fail=ignore` runs, it contacts `registry.npmjs.org` (satisfying the proxy `reached` check at `nightly.ts:421`), suppresses the listed advisories, prints `{"advisories":{},"metadata":{...}}`, and exits `0`. `PNPM_AUDITOR.parse` returns `{ ok: true, findings: [] }`, recording a clean audit.
- **Compounding gap in `nightly.ts:421`:** Because `corepack` and pnpm 12's wrapper download `pnpm@12.3.4` and `@pnpm/exe` from `registry.npmjs.org` (the same host as `PNPM_AUDITOR.advisoryHost`), `egress.connections` already contains a tunnelled connection to `registry.npmjs.org` before `pnpm audit` executes. The `reached` check therefore cannot distinguish "corepack fetched pnpm and `pnpm audit` never queried the advisory endpoint" from "the advisory endpoint was actually queried."

**Resolution:** Filter `pnpm-workspace.yaml` (e.g., via `keptSettings`, which strips `auditConfig`) and strip the `pnpm` field from `package.json` before copying them into the audit sandbox. To restore the `reached` check's meaning, pre-bake the pinned pnpm binary into `DEPENDENCY_AUDIT_IMAGE` (or cross-check `metadata.totalDependencies` against the lockfile's package count, as `UV_AUDITOR` does).

---

#### 3. `packages/adapters/src/audit.ts:75, 161` — factually wrong — medium
**Issue / bypass:** Two misclassification bugs in `PNPM_AUDITOR.parse`'s handling of `stderr`:
1. **Tampered/malformed lockfile misclassified as `advisory-unreachable`:** `PNPM_REQUEST_FAILED` (`/error sending request|dns error|tcp connect error|tunnel error|Failed to request the audit endpoint/u`) matches unanchored short substrings anywhere in `stderr`. A malformed `pnpm-lock.yaml` or `pnpm-workspace.yaml` containing the literal text `dns error` (e.g., `dns error: [`) causes pnpm to echo the offending line to `stderr` and exit `1` with empty `stdout`. `PNPM_AUDITOR.parse` matches `dns error` and returns `{ ok: false, unreachable: true }`, turning a broken/tampered lockfile refusal (`audit-failed`) into an `advisory-unreachable` refusal.
2. **Unreachable registry during corepack/wrapper download misclassified as `audit-failed`:** `REQUEST_FAILED` (which matches Node/undici/corepack errors such as `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `403`, `407`) is only tested against `stdout` inside `unreachable(stdout, parsed)` (lines 78–81), not `stderr`. If `registry.npmjs.org` is unreachable or blocked during the initial `corepack` or pnpm-wrapper fetch (before pnpm's native binary runs), `stdout` is empty and `stderr` contains Node/undici error codes that do not match `PNPM_REQUEST_FAILED`, yielding `unreachable: false` (`audit-failed`) instead of `advisory-unreachable`.

**Resolution:** Anchor `PNPM_REQUEST_FAILED` to pnpm's audit-request error framing (e.g., requiring `ERR_PNPM_AUDIT_BAD_RESPONSE` or `Failed to request the audit endpoint`) rather than bare `dns error`, and also test `REQUEST_FAILED` against `stderr` when `stdout` is empty (or match corepack/undici fetch failures explicitly).

---

#### 4. `packages/adapters/src/install.ts:172-244` & `README.md:311` — factually wrong — medium
**Issue:** `README.md:311` states *"A lockfile with a config dependency is refused."* `notThePackageManagers` (`install.ts:278–281`) does refuse `configDependencies` in document 1 of a two-document lockfile, but `pnpmProject` (`install.ts:172–244`) — which reads every single-document lockfile (pnpm 9/10) as well as document 2 of a two-document lockfile — never checks `document.configDependencies` or `importers['.'].configDependencies`.
- **Concrete construction:** A single-document `pnpm-lock.yaml` declaring `configDependencies` (top-level or under `importers['.']`) is admitted by `lockedPackages` and passes admission. At install time, `PNPM_KEPT` strips `configDependencies` from `pnpm-workspace.yaml`, so pnpm 12 should fail on mismatch, but the lockfile reader itself does not refuse it as documented. (Confidence: high that `pnpmProject` omits the check; medium on whether pnpm 12 refuses or ignores a single-document `configDependencies` when `pnpm-workspace.yaml` omits it — verify with a Docker probe.)

**Resolution:** Check and refuse non-empty `configDependencies` (both top-level and under `importers['.']`) in `pnpmProject`, matching `notThePackageManagers`.

---

#### 5. `packages/adapters/src/install.ts:172-244` & `packages/api/src/install.ts:58-63` — unclear — medium
**Issue (potential YAML parser differential):** `lockedPackages` parses `pnpm-lock.yaml` with `eemeli/yaml`'s `parseAllDocuments(text)` using default options (YAML 1.2, `merge: false`). Unlike `notThePackageManagers` (which enforces `PACKAGE_MANAGER_KEYS` on document 1), `pnpmProject` does not reject unknown top-level keys. If pnpm 12's YAML parser expands YAML 1.1 merge keys (`<<`), a lockfile could hide `patchedDependencies` (or additional `packages`/`importers`) behind an anchor merged at the top level via `<<: *anchor`: `eemeli/yaml` treats `<<` as an ordinary unknown key and ignores it, while a YAML 1.1 parser merges it into the document.
- **Confidence:** Low-to-medium — I cannot verify without running pnpm 12.3.4 whether its YAML parser expands `<<` merge keys. Check by running a Docker probe with a `pnpm-lock.yaml` that merges `patchedDependencies` or `packages` via `<<: *anchor`.

**Resolution:** Reject unknown top-level keys in `pnpmProject` (matching `notThePackageManagers`) and/or reject YAML aliases and `<<` merge keys when parsing `pnpm-lock.yaml` (analogous to `policy.yaml` hardening).

---

#### 6. `packages/conformance/src/registry/pnpm-install.ts:281-334, 388-393` & `packages/conformance/src/registry/nightly.ts:506-535` — tradeoff I would have made differently — low
**Conformance gaps (realistic changes that leave assertions passing while the property is broken):**
1. **`PNPM_READS_KEPT_SETTINGS_ALONE` (`pnpm-install.ts:281–334`):** Proves that `modulesDir` is stripped and that 7 kept keys reach pnpm, but does not assert that `installer.kept.keys` contains *only* those keys (or probe `excludeLinksFromLockfile`, `injectWorkspacePackages`, `publicHoistPattern`, or `pnpmfile`). Adding any of those dangerous keys to `PNPM_KEPT.keys` leaves every R84 conformance assertion passing. (Also, `devEngines` stripping is only unit-tested in `install.test.ts:261`, not probed in Docker alongside `packageManager`.)
2. **`PNPM_AUDIT_IS_READ` (`nightly.ts:506–535`):** Runs only against `ScriptedProvider` with canned stdout/stderr and a `PNPM_TREE` whose `package.json` has no `packageManager` pin. It never runs `PNPM_AUDITOR.invocation` against real pnpm 12.3.4 in Docker — so if pnpm 12 stops honouring `--pm-on-fail=ignore` or changes its stderr format, this assertion continues to pass.

**Fragility (harmless changes that make assertions fail/flake, encouraging weakening):**
1. **`THIS_REPOSITORY_INSTALLS` (`pnpm-install.ts:388–393`):** Uses `git ls-files` for `**/package.json` and then `cp` from the working tree (contradicting its comment *"What is committed, not what this checkout happens to hold"*). Any intentionally malformed `package.json` added anywhere as a test fixture will be copied into `tree` and cause `installInput` to fail the assertion.
2. **`PNPM_DOCUMENTS_ARE_ACCOUNTED_FOR` (`pnpm-install.ts:366–367`):** Couples conformance to this repository's live `pnpm-lock.yaml` remaining two-document; removing `packageManager` from the repo's root `package.json` breaks the assertion.
3. **Live network & `sleep 1`:** Five Docker assertions (`PNPM_RUNS_NO_CODE`, `PNPM_IS_FROZEN_AND_ASKS_ONCE`, `PNPM_READS_KEPT_SETTINGS_ALONE`, `PNPM_KEEPS_MEMBERS_FROM_HASHED_CODE`, `THIS_REPOSITORY_INSTALLS`) each fetch `pnpm@12.3.4` + `@pnpm/exe` live from `registry.npmjs.org` into a fresh volume (plus the full repo install), and `PROBE` (`pnpm-install.ts:86`) uses a hardcoded `sleep 1` to wait for `FAILING_REGISTRY` to bind.

**Resolution:** Assert exact key membership (or probe `excludeLinksFromLockfile` / `injectWorkspacePackages` / `publicHoistPattern`) in `PNPM_READS_KEPT_SETTINGS_ALONE`; add a Docker probe for `PNPM_AUDITOR` with a conflicting `packageManager` pin; copy only workspace manifests from committed blobs (`git archive` / `pnpm-workspace.yaml` globs) in `THIS_REPOSITORY_INSTALLS`; replace `sleep 1` with a readiness poll.

---

### Mechanisms Assessed as Sound

- **Pinned pnpm 12 invocation and environment (`packages/adapters/src/install.ts:320, 355–366`, `audit.ts:38`):** `PNPM_PACKAGE` pins `pnpm@12.3.4` by SHA-512; moving `PNPM_CONFIG_FETCH_RETRIES=0` and `PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES=false` to `env` with `NODE_USE_ENV_PROXY=1`, alongside `--frozen-lockfile --ignore-scripts --ignore-pnpmfile`, is backed by real-Docker positive and negative probes in `pnpm-install.ts` and `workspace-install.ts`.
- **First-document validation (`packages/adapters/src/install.ts:264–292`):** `notThePackageManagers` strictly allowlists top-level keys, requires `.` as the sole importer, allowlists its fields, refuses non-empty `configDependencies`, refuses any `packageManagerDependencies` other than `pnpm`, and restricts `packages`/`snapshots` keys to `pnpm@` / `@pnpm/exe...@`.
- **Workspace settings filter (`packages/api/src/install.ts:306–320`):** `keptSettings` refuses unparseable YAML, multi-document files, and non-mappings, and re-serializes only allowlisted top-level keys.
- **Install cache key & Vault record validation (`packages/api/src/install.ts:405`, `packages/vault/src/local/vault.ts:594`):** `installer.env` and `installer.kept` are both hashed into the install cache key, and `LocalVault` validates `InstallRecord.env` is a string-valued record.
- **`benchmark-model.yml` `$GITHUB_ENV` input validation (line 122):** Strict `/^[a-z0-9]+(-[a-z0-9]+)*$/` check prevents `$GITHUB_ENV` injection via `part-run.json`.
- **`.env.example` & `README.md` GitHub token guidance (`README.md:260–272`):** A fine-grained token restricted to `FACTORY_GIT_REPOSITORY` with `Contents: Read and write` and `Pull requests: Read and write` is the minimal GitHub permission set for creating a branch via the Git Data API and opening/merging a PR (no broader credential is advised; the GitHub integrator code itself is outside this diff).

---

### Assessment of the Framing

The adversarial framing is well-targeted for the **install** path, where the tree is untrusted and every protection can be tested against real pnpm 12 in Docker. Two places where a slightly different question surfaces the real risk:
1. For the **nightly audit**, asking only *"what can the audit print on either stream"* misses the larger bypass: **what files the audit is handed** (`pnpm-workspace.yaml` and `package.json` unfiltered, enabling `auditConfig.ignoreGhsas` to produce a clean report) and the fact that corepack's own download from `registry.npmjs.org` satisfies the `advisoryHost` proxy-contact check.
2. For **`benchmark-model.yml`**, the core issue is not a subtle cap-math or label-parsing edge case, but an inverted trust boundary: `ANTHROPIC_API_KEY` is placed in the environment of code checked out from the PR itself, so no workflow-level `env:` cap or `grep` check can enforce the budget or protect the secret.