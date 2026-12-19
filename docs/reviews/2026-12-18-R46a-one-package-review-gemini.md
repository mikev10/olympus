# External review of R46a, gemini, 2026-12-18

The external review of R46a (one package that can be published, and the
workflow that publishes it), from the Gemini family. The triage of this
review and the Codex family's is `2026-12-18-R46a-one-package-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity
  CLI, signed in to the maintainer's subscription, running
  `gemini-4-neon-medium` as an agent with no tools and every action denied, in
  a scratch home that was empty and a scratch work folder holding only the
  agent definition; the pre-run listing is the manifest's `cleanRoom`.
  `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The
  model name is the one the CLI's own stream gave, checked by the runner
  against the model asked for, not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 pairs with codex-3; gemini-2 with
  codex-2; gemini-5 with codex-1; gemini-7 with codex-5. Raised by gemini
  alone: gemini-3, gemini-4, gemini-6, gemini-8.
- **Date:** 2026-12-18
- **Bundle:** `2026-12-18-R46a-one-package-review-bundle.txt`, SHA-256
  `8978d9ca193eeefb187d38665456e8f1be508abde091ac442385face488b875a` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `31144ec0` (the unit branch after v2 was merged into it). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`,
  and not `pnpm-lock.yaml`: new files whole, modified files as
  function-context diffs. The range also carries what merged to `v2` since
  that tag. Prompt: `2026-12-18-R46a-one-package-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** all seven numbered items of the prompt were
  answered, item 7 (whether the framing was right) among them. None came
  back empty.
- **Citations:** line numbers are positions in the bundle's diffs and files,
  not located in the repository. The triage found each construct by name.

---

reviewed/R116
31144ec0
scripts/test/release-pack.test.ts
c351b8eafee9713203e08930443821bb

Prior context: none. Lookups performed: none (reviewed from the provided bundle text alone).

---

### Findings

1. **`.github/workflows/release.yml:25-120` — factually wrong — high**
   - **Issue / concrete bypass:** A tag-triggered workflow (`on: push: tags: ['v*']`) executes `.github/workflows/release.yml` (and `scripts/release-pack.ts`) from the tagged commit itself (`GITHUB_SHA`), not from `v2`. Under the threat model, a party who can push a `v*` tag can create an unreviewed branch off `v2`, add arbitrary code or workspace dependencies, edit `.github/workflows/release.yml` to delete the `origin/v2` ancestry check (lines 52–58), the CI gate check (lines 60–71), `--check-tag` (line 93), and `--check-manifest` (line 112), and push `v5.0.0` pointing to that unmerged commit. Because the workflow filename (`.github/workflows/release.yml`), repository, and `environment: npm` are unchanged, npm trusted publishing accepts the OIDC token once the `npm` environment approval is granted. GitHub's environment approval UI shows the ref and commit message, not whether the workflow file was modified or whether the commit is on `v2`, so the comment on lines 18–20 ("so a tag pushed by anyone else waits there") relies on human inspection of the commit rather than the workflow's own gates.
   - **Resolution:** Enforce the boundary outside the untrusted ref: either protect `v*` tags with a GitHub Repository Ruleset so only maintainers can push them, or move publishing to a `workflow_dispatch` workflow whose `npm` deployment environment is restricted strictly to branch `v2` (taking a version/commit on `v2` as input), so only reviewed workflow code on `v2` can ever obtain the `npm` environment's OIDC token.

2. **`scripts/release-pack.ts:93-112` — a tradeoff I would have made differently — medium**
   - **Issue / concrete bypass:** While `publishedManifest` (lines 144, 172–178) constructs the manifest from an allowlist (`KEPT_FIELDS` + `bin`, `files`, `repository`, `dependencies`), the independent verification gate `assertPublishedManifest` uses a **denylist** (`OTHER_DEPENDENCY_FIELDS`, line 80) and fails open on any field not listed there:
     - `pnpm` (`pnpm.overrides`, `pnpm.patchedDependencies`), `publishConfig`, `dependenciesMeta`, `gypfile`, and `exports`/`imports` all pass `--check-manifest`. If `publishedManifest` or the packing step is later relaxed to carry any of them, `--check-manifest` in `release.yml` and `I9.packaged-host-runs` will not refuse.
     - `assertPublishedManifest` only checks `manifest.scripts !== undefined` (line 99), and `packRelease` does not reject a root-level `binding.gyp`. If a `binding.gyp` reaches the tarball root (e.g., referenced via `main` or `bin`, which `npm-packlist` always includes regardless of `files: ["dist"]`), `npm install` synthesizes and runs `node-gyp rebuild` even when `scripts` is absent.
     - `manifest.name` (line 95) accepts any unscoped string rather than requiring `'olympus-ai'`, and `dependency.startsWith(SCOPE)` (line 108) is case-sensitive.
   - **Resolution:** Convert `assertPublishedManifest` to an allowlist of top-level keys matching what `publishedManifest` writes, require `name === 'olympus-ai'`, require every `bin` target to be under `./dist/` and end in `.js`, check `dependency.toLowerCase().startsWith(SCOPE)`, and reject any root-level `binding.gyp` in `packRelease`.

3. **`.github/workflows/release.yml:60-71` — factually wrong — medium**
   - **Issue / harmless change that breaks it:** The CI gate check queries `commits/${GITHUB_SHA}/check-runs` and requires every matching `"typecheck, lint, test, conformance"` check-run on that commit to have conclusion `success` (`sort -u | tr '\n' ' '` equal to `"success "`). If CI fails once on `GITHUB_SHA` due to a transient runner/Docker/network flake and is re-run to success, GitHub's `commits/{sha}/check-runs` endpoint returns both the failed attempt and the succeeded attempt, producing `"failure success "` and permanently blocking that commit from publishing. That makes weakening or bypassing the check the easiest path after a single CI flake. (Confidence: medium-high — depends on whether GitHub re-run creates a new check-run row on the same commit, which it does for new workflow runs and re-runs of failed jobs.)
   - **Resolution:** Query the latest completed workflow run of the specific CI workflow file for `GITHUB_SHA` (via `actions/workflows/<ci-file>/runs?head_sha=$GITHUB_SHA`) or take the most recent check-run by `id`/`completed_at` for that workflow, rather than aggregating all historical attempts.

4. **`scripts/test/release-pack.test.ts:83-93` — factually wrong — medium**
   - **Issue / tautological or missing coverage:**
     - Line 83 passes `'v5.0.0-latest.0 '` with a trailing space. That fails the `TAG` regex (`is not v<major>`) and **never exercises** `if (match[2] === 'latest')` in `scripts/release-pack.ts:284`.
     - `releaseTag` has no positive test for either a stable tag (`distTag: 'latest'`) or a prerelease tag (`distTag: 'rc'`). Deleting line 284 or returning `'latest'` for every prerelease in `scripts/release-pack.ts:293` leaves `release-pack.test.ts` and both conformance entries passing; it would only be caught *after* `npm publish` by `release.yml:166-169`, when the version can no longer be withdrawn.
     - `readPacked`'s refusals of `peerDependencies`/`optionalDependencies`/`bundleDependencies`/`bundledDependencies` (`scripts/release-pack.ts:136-138`) have no unit tests; deleting those lines leaves every test green while silently dropping those dependency kinds from carried packages.
   - **Resolution:** Remove the trailing space from `'v5.0.0-latest.0 '` and assert it throws `/cannot be named latest/u`; add a temp-dir test for `releaseTag` asserting `{ version, distTag }` for both stable and prerelease tags; and add unit tests for `readPacked` refusals.

5. **`scripts/release-pack.ts:154-179` & `packages/adapters/package.json:25-35` — a tradeoff I would have made differently — medium**
   - **Issue:** Pinning direct third-party dependencies to exact versions in `olympus-ai/package.json` does not pin **transitive** dependencies. Because no `npm-shrinkwrap.json` is included in the tarball, packages like `tinyglobby@0.2.17` and `@lezer/python@1.1.19` still resolve their own `^` semver ranges live from the npm registry when a user runs `npm install olympus-ai`, fetching versions (and running any lifecycle scripts in them) that this repository never pinned or tested.
   - **Resolution:** Either generate and ship an `npm-shrinkwrap.json` (or bundle third-party runtime dependencies) if transitive pinning is required, or explicitly scope the invariant to direct dependencies so the guarantee is stated accurately.

6. **`packages/conformance/src/registry/release.ts:195-200` — unclear — low**
   - **Issue / harmless event that causes failure:** `assertPublishedInstallRuns` retries `npm install` up to 10 times with a 30s wait to tolerate registry propagation delay, but does not pass `--prefer-online` (or isolate `--cache`). If attempt 1 caches a stale packument that does not yet list the newly published version, subsequent retries in the same cache can keep failing with `ETARGET` until cache TTL expires, failing the post-publish verification job on a healthy publish.
   - **Resolution:** Pass `--prefer-online` (and a per-attempt `--cache` path inside `dir`) to `npm install` in the retry loop.

7. **`packages/conformance/src/registry/release.ts:220-310` — unclear — low**
   - **Issue / packaging regression that still passes:** `drivePackagedInstall` exercises host refusal on empty env, unlinkable trees, rejected key, `outcomes`, `status` 404, and `create --help`. A packaging change that drops non-JS shipped assets (`packages/compiler/roles`, `packages/api/rubrics`, `packages/api/setup`, `packages/drivers/codex/image`) from a package's `"files"` field passes `packRelease`, `I5.release-refuses-a-workspace-dependency`, `I9.packaged-host-runs`, and `assertPublishedInstallRuns`, because none of those assets are read during start-up or `outcomes`.
   - **Resolution:** Verify in `drivePackagedInstall` (or `packRelease`) that each carried package's expected asset directories (`roles`, `rubrics`, `setup`, `image`) are present in the installed `dist/node_modules/@olympus-ai/*`.

8. **`scripts/release-pack.ts:251` — unclear — low**
   - **Issue / TypeScript escape hatch:** `publishedManifest` returns `Record<string, unknown>` (line 154), erasing `bin`'s type and forcing `manifest.bin as Record<string, string>` at line 251. (Similarly, `JSON.parse(...) as { ... }` casts appear at `scripts/release-pack.ts:48,288` and `packages/conformance/src/registry/release.ts:201`.)
   - **Resolution:** Return `Record<string, unknown> & { readonly bin: Readonly<Record<string, string>> }` from `publishedManifest` to remove the cast at line 251.

---

### Mechanisms Assessed as Sound

- **Nesting carried packages under `dist/node_modules/@olympus-ai/*` (`scripts/release-pack.ts:147,234-243`):** Node resolves `@olympus-ai/*` imports from `dist/node_modules` for the carried packages without exposing them as install-time npm dependencies, and `npm install` does not treat `dist/node_modules` as bundled dependencies to reinstall or rebuild.
- **Read-back verification of the packed tarball (`scripts/release-pack.ts:258-266`):** Re-unpacking the exact `.tgz` produced by `npm pack`, running `assertPublishedManifest`, checking exact manifest equality, and diffing the complete staged vs. packed file sets catches silent drops or additions by `npm pack`.
- **Exact-version regex (`scripts/release-pack.ts:77`):** `EXACT` rejects ranges (`^`, `~`, `*`, `>=`), `npm:` aliases, `workspace:`, `file:`, URLs, git refs, and dist-tags.
- **Defense against accidental per-package publish (`packages/*/package.json` `"private": true`, `packages/cli/package.json` `prepublishOnly`, `.changeset/config.json` `privatePackages.version: true`):** Prevents `pnpm publish` or `changeset publish` from accidentally publishing `@olympus-ai/*` or `packages/cli` directly, while `publishedManifest` strips `scripts` so the assembled tarball still publishes cleanly.
- **Separate-process verification in `I9.packaged-host-runs` (`packages/conformance/src/registry/release.ts:227-318`):** Installs the single tarball into an empty directory, verifies both `bin` shims resolve inside the install (not the checkout), checks that `node_modules/@olympus-ai` does not exist beside `olympus-ai`, and spawns `factory-host` and `olympus-ai` as separate processes communicating only over HTTP.

---

### Assessment of the Framing

The adversarial framing is **partially right and reveals a mismatch in where the security boundary actually sits**:

- **Where it is right:** Modeling a party who can push a `v*` tag immediately exposes the core flaw in `.github/workflows/release.yml` (Finding 1): in GitHub Actions, a tag-triggered workflow cannot enforce ancestry or CI checks on itself against a party who controls the tag's target commit.
- **Where it is slightly misaimed:** For PR contents (manifests, changesets, source) that must pass human review and protected-path guards before reaching `v2`, `scripts/release-pack.ts` is less an adversarial security boundary and more a **fail-closed regression guard against accidental drift** ("the easiest path gets taken"). For that role, the right questions are: *what accidental edit to `package.json`, `release-pack.ts`, or `release.yml` slips past CI untested (Findings 2, 4, 7)*, and *what harmless operational event (a CI flake or npm CDN lag, Findings 3, 6) breaks the release path and tempts someone to weaken the checks*. Meanwhile, if the goal truly is "installs no unpinned code," the main gap is transitive npm dependencies (Finding 5), which `package.json` pinning alone cannot close.
