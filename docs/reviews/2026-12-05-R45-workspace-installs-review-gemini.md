# External review of R45, gemini, 2026-12-05

A review of R45, workspace repositories install, from the review bundle alone. Every finding is checked against the code in `2026-12-05-R45-workspace-installs-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to the runner's pinned model, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** Codex raised four of these eight too: gemini-1 (codex-2), gemini-2 (codex-1), gemini-6 (the `.bin` half of codex-5), and gemini-7 (codex-6). Gemini alone raised gemini-3, gemini-4, gemini-5 and gemini-8.
- **Date:** 2026-12-05
- **Bundle:** `2026-12-05-R45-workspace-installs-review-bundle.txt`, SHA-256 `042893983d471afd7b48980e53de62ee6b096b43f8f5e847f8c35a7d2e98b190`, base `7fa207d` (`reviewed/R44a`), head `eba470f` (the unit branch after merging `v2`, before any review fix). It held 21 changed files: each new file in full, each modified file as a function-context diff. Excluded by construction: `docs/decisions/`, `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml`. Three files in it are not R45's: the browse test (#326) and the review runner's Gemini thinking level (#334) merged since the last reviewed tag. Prompt: `2026-12-05-R45-workspace-installs-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none of either. A self-report; not independently verifiable.
- **Coverage, and any gap:** all seven items were answered. Item 2 (tautological checks) only for the browse test, where two assertions can pass vacuously. On item 7 it called the framing right and added that reading the lockfile alone cannot hold the rule.
- **Citations:** line numbers refer to positions in the bundle's diffs and are hints. Each finding was located by the construct it describes, not by its line.

The reply below is as the runner wrote it; `git show 98f8444:docs/reviews/2026-12-05-R45-workspace-installs-review-gemini.md | sha256sum` gives the manifest's `replySha256`.

---

Prior context: none. Lookups performed: none.

reviewed/R44a
eba470f
scripts/review-runner/test/gemini.test.ts
72c11b23f636ec5ea2235a529ac3c0c1

---

### Findings

1. **`packages/adapters/src/install.ts:171-216` & `packages/conformance/src/registry/workspace-install.ts:79-83, 294-328` — factually wrong — HIGH**
   - **Issue / concrete bypass:** In a pnpm workspace where the root importer (`.`) depends on a workspace member (which `pnpmPackages` explicitly admits, e.g. `packages/api/test/install.test.ts:184`), `--config.hoist-workspace-packages=false` does **not** prevent hashed registry packages from resolving that workspace member.
     - pnpm installs every registry package under `/workspace/node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/`.
     - `--config.hoist-workspace-packages=false` stops pnpm from hoisting workspace members into `/workspace/node_modules/.pnpm/node_modules/`, **but** when `.` depends on `@w/a`, pnpm still creates the root symlink `/workspace/node_modules/@w/a -> ../packages/a`.
     - Because `/workspace/node_modules/.pnpm/...` is a subdirectory of `/workspace/node_modules/`, Node's module resolution walks up from any registry package in `.pnpm/` straight into `/workspace/node_modules/@w/a` and loads `/workspace/packages/a` (code the agent controls).
     - `PNPM_KEEPS_MEMBERS_FROM_HASHED_CODE` (`packages/conformance/src/registry/workspace-install.ts:79-83, 294-328`) misses this because `PNPM_WORKSPACE.root` only depends on `dep` and **not** on `@w/a` (only `packages/b` depends on `@w/a`), so `/tmp/w/node_modules/@w/a` is never created in the probe.
   - **What would resolve it:** Either refuse root-level `link:` entries in `pnpmPackages` (since with pnpm's default `node_modules/.pnpm` layout, any symlink in root `node_modules/` is always on the ancestor chain of every registry package), or isolate pnpm's virtual store outside `node_modules/` — and extend `PNPM_KEEPS_MEMBERS_FROM_HASHED_CODE` to test a workspace where `root` depends on `@w/a`.

2. **`packages/adapters/src/install.ts:76-92, 115-116, 171-180` — factually wrong — HIGH**
   - **Issue / concrete bypass:** `shadows()` builds the set of names registry code depends on (`depended`) solely from the `dependencies`, `optionalDependencies`, and `peerDependencies` fields recorded inside the agent-controlled lockfile, which `npm ci` and `pnpm install --frozen-lockfile` do not verify against the extracted registry tarballs' `package.json`.
     - **Construction (npm):** Suppose the base is an npm workspace with an existing member linked at `node_modules/<name> -> packages/<dir>` (common for unscoped workspace names like `utils`, `config`, `cli`, `core`, `shared`, or any name a registry package depends on). The agent adds a real, hashed registry package `pkg` (whose tarball's `package.json` depends on `<name>` and whose code executes `require('<name>')`) to `package-lock.json`, and **omits** `"<name>"` from `node_modules/pkg`'s `dependencies`/`optionalDependencies`/`peerDependencies` in `package-lock.json`.
     - `npmPackages` sees no registry package depending on `<name>`, so `shadows()` returns `null`. `linksTheBaseLacks` passes because `node_modules/<name> -> packages/<dir>` was already in the base lockfile. `npm ci` verifies `pkg`'s tarball hash and extracts it without checking its lockfile `dependencies` field against the tarball's `package.json`. At check time, `pkg` runs `require('<name>')` and Node resolves `/workspace/node_modules/<name> -> /workspace/packages/<dir>`.
     - **Construction (pnpm):** Combined with Finding 1 (when root `.` links `node_modules/<name>`), omitting `<name>` from `snapshots['pkg@ver'].dependencies` and `packages['pkg@ver'].peerDependencies` in `pnpm-lock.yaml` likewise bypasses `shadows()` while `pkg` resolves `/workspace/node_modules/<name>`.
   - **Confidence:** High on the code path; confirm with a container probe against the pinned npm and `pnpm@10.18.3` images that neither rejects an omitted dependency field on a registry package entry during `npm ci` / `pnpm install --frozen-lockfile`.
   - **What would resolve it:** After the install finishes in the sandbox, inspect the actual `package.json` of every installed registry package (which is covered by the verified tarball hash) and refuse the install if any of their `dependencies`, `optionalDependencies`, or `peerDependencies` names a declared workspace link.

3. **`packages/adapters/src/install.ts:256` & `packages/api/src/install.ts:194-208, 313-319` — factually wrong — HIGH**
   - **Issue / concrete bypass:** `PNPM_INSTALLER.files` copies `pnpm-workspace.yaml` into the install sandbox unmodified (`installInput` only strips fields from `package.json`). In pnpm 10 (`pnpm@10.18.3`), `pnpm-workspace.yaml` is pnpm's general configuration file, not just a `packages:` glob list. An agent can add pnpm 10 directives to `pnpm-workspace.yaml` without invalidating `pnpm-lock.yaml`, including:
     - `configDependencies`: downloads and installs packages from the registry into `node_modules/.pnpm-config/` outside `pnpm-lock.yaml` (so `pnpmPackages` never inspects or hashes them).
     - Layout/hoisting settings such as `nodeLinker: hoisted`, `shamefullyHoist: true`, `publicHoistPattern`, or `virtualStoreDir`, which alter how pnpm lays out `node_modules` without changing `pnpm-lock.yaml`.
   - **Confidence:** High that `pnpm-workspace.yaml` is copied unsanitized and that pnpm 10.18.3 reads settings from it; medium on whether `configDependencies` executes under `--frozen-lockfile` and whether `--ignore-pnpmfile` blocks a `pnpmfile.cjs` shipped inside a `configDependencies` package — verify directly in the pinned `pnpm@10.18.3` image.
   - **What would resolve it:** Sanitize `pnpm-workspace.yaml` before copying it into the install sandbox (parse as YAML, require a mapping, and keep only the `packages` field, failing closed on parse errors or unexpected types).

4. **`packages/adapters/src/install.ts:198` — factually wrong — MEDIUM**
   - **Issue (fails open in lockfile parsing):** In `pnpmPackages`:
     ```ts
     const from = inside('', importer) ?? '';
     ```
     `inside('', '.')` returns `null` (legitimately the root), but escaping or invalid importer keys such as `'../outside'`, `'/abs'`, or `'a\\b'` **also** return `null` and are silently coerced to `''` (the root) rather than refused. (In the full line, `linksTheBaseLacks` and pnpm's own validation mitigate exploitation on head, so severity is Medium, but the lockfile reader itself fails open.)
   - **What would resolve it:** Handle `importer === '.'` explicitly (`const from = importer === '.' ? '' : inside('', importer); if (from === null) return { ok: false, reason: ... };`).

5. **`packages/adapters/src/framework.ts:70-76` — factually wrong — MEDIUM**
   - **Issue:** `ExpectFrameworkAdapter.missingRunner` checks:
     ```ts
     const [real, installed] = await Promise.all([realpath(path), realpath(join(tree, this.runner.split('/')[0] ?? ''))]);
     if (real.startsWith(`${installed}${sep}`)) return null;
     ```
     Because `installed` calls `realpath` on `join(tree, 'node_modules')`, if `node_modules` itself is a symlink to a tree directory (e.g., `node_modules -> judge`), `installed` resolves to `.../judge` and `real` resolves to `.../judge/vitest/vitest.mjs`, so `real.startsWith(...)` returns `true` and `missingRunner` accepts the runner. (`installInto` removes top-level `node_modules` symlinks in normal line runs, mitigating this at the line level, though note `linkOut` at `packages/api/src/install.ts:146-168` similarly follows a symlinked top-level tree in `walk(tree)` because `dependencyTrees` includes symlinks.)
   - **What would resolve it:** Compute `installed` as `join(await realpath(tree), this.runner.split('/')[0] ?? '')` (or `lstat` `join(tree, 'node_modules')` and refuse if it is a symlink).

6. **`packages/api/src/install.ts:140-169` & `packages/adapters/src/install.ts:234` — a tradeoff I would have made differently / unclear — MEDIUM**
   - **Issue (sound npm workspace refused; pnpm `.bin` shims invisible to `linkOut`):**
     - `linkOut` refuses any symlink whose target falls under a declared workspace link (`!declared.some((link) => under(absolute, link.path))`). In **npm**, any sound workspace where a member declares `"bin"` and npm creates `node_modules/.bin/<cmd> -> ../<member>/<bin>` will be refused by `linkOut`.
     - In **pnpm**, `.bin/<cmd>` entries are **regular shell-script files**, not symlinks, so `entry.isSymbolicLink()` in `linkOut` never sees them. Meanwhile `STRIPPED` only removes `scripts`, not `bin`.
     - **Confidence:** Medium on whether pnpm 10.18.3 creates a `.bin` shim during `pnpm install` when the bin target file (e.g. `cli.js`) is not present in the install sandbox (only `package.json` files are copied in); if `@pnpm/link-bins` skips missing files, an agent cannot create a working `.bin` shim for a non-existent `.js` file, whereas if it writes the shim unconditionally, an agent could add `"bin": { "<cmd>": "evil.js" }` to a member's `package.json` without changing `pnpm-lock.yaml`. Verify in the pinned `pnpm@10.18.3` image.
   - **What would resolve it:** If member commands are intentionally disallowed, add `'bin'` (and `'directories'` if needed) to `STRIPPED` so neither npm nor pnpm creates member `.bin` entries — which also avoids refusing sound npm workspaces that declare `"bin"` on a member.

7. **`packages/sandbox/test/browse.test.ts:95-101, 250-358` — unclear / a tradeoff I would have made differently — LOW**
   - **Browse test — realistic change leaving tests passing while property is broken:**
     - Tests 2–9 (`packages/sandbox/test/browse.test.ts:263-334`) never call `browseContainers()`. If `LocalDockerProvider.browse()` leaks its browser container whenever a browse call errors, hits `failedStep`, or returns `ready: false`, and only `provider.destroy(h)` in `afterEach` cleans it up, every test in `browse.test.ts` still passes.
     - Additionally, if a change stops attaching `SUITE_LABEL` to browser containers on a code path not exercised by Test 10, Tests 1 and 11 (`expect(await browseContainers()).toEqual([])`) pass vacuously. (Test 10's `expect(seen).toBeDefined()` does act as a positive control for the label + `browse-` filter on the normal path.)
   - **Browse test — harmless condition on a shared Docker host causing failure or hang:**
     - Test 10 (`packages/sandbox/test/browse.test.ts:340-343`) polls `docker ps --all` up to 100 times with a 100ms sleep. On a shared Docker host with many stopped containers or heavy CPU/I/O contention, `docker ps --all` scans every stopped container on the host, and if container startup takes >10s, the loop exits with `seen === undefined`, failing the test while `call` is still running.
     - Test 11 (`wallClockMs: 4_000`) and Test 10's final `expect(await browseContainers()).toEqual([])` can also flake on a loaded host if Docker container removal is not awaited to completion before `destroy`/`browse` settles.
   - **What would resolve it:** Assert `expect(await browseContainers()).toEqual([])` after error-path tests (before `provider.destroy(h)`), and use a wall-clock deadline (and `--filter status=running` while waiting for `seen`) in Test 10.

8. **`scripts/review-runner/cost.ts:36-44` & `scripts/review-runner/gemini.ts:38` — unclear — LOW**
   - **Review runner:** Changing `GEMINI_THINKING_LEVEL` from `'low'` to `'medium'` does **not** allow a run to count as a review when the reviewer did not take in the bundle (it requests more thinking, does not change how the bundle is passed, and `gemini.test.ts` asserts the literal `'medium'`).
   - In `cost.ts`, only a comment changed; `ASSUMED_OUTPUT_TOKENS` remains `36_500` (calibrated to Gemini 3.1 Pro), while `MAX_OUTPUT_TOKENS` is `65_536`. Until measured on a `medium` run, the pre-run cost estimate can understate actual output billing by up to ~1.8× if `medium` thinking approaches the ceiling. (Only the changed hunk of `cost.ts` is in the bundle, so actual post-run billing from API usage metadata cannot be verified here.)
   - **What would resolve it:** Update `ASSUMED_OUTPUT_TOKENS` once the first `medium` run's thinking token count is measured (as the comment notes).

---

### Mechanisms Assessed as Sound

- **`installInput` for `package.json` (`packages/api/src/install.ts:194-208`):** Parses JSON, fails closed on malformed JSON, arrays, or non-objects, and removes `scripts` after `JSON.parse` (so duplicate keys or Unicode escapes like `\u0073cripts` cannot survive). Proved against real `npm ci` with a positive control in `MEMBER_SCRIPTS_NEVER_RUN`.
- **`linksTheBaseLacks` (`packages/api/src/install.ts:220-227`):** Prevents an agent from adding any new workspace link that the human-authored base lockfile did not already hold, and fails closed when the base lockfile is missing or unreadable (including if the agent switches package managers).
- **Vault `isInstallRecord` (`packages/vault/src/local/vault.ts:590-599`):** Validates `collectedBy === 'runtime'` and requires every `links` entry to have non-empty string `path` and `target`.
- **Basic lockfile link hygiene in `npmPackages` and `pnpmPackages`:** Rejecting links outside `node_modules`, paths escaping the tree (`inside()`), links to undeclared members, packages installed through a link (`through`), pnpm `file:` dependencies, and `patchedDependencies` are all sound and fail closed.
- **TypeScript escape hatches:** No exploitable casts, `any`, or type-predicate bypasses were introduced (`document.packages as Record<string, unknown>` at `packages/adapters/src/install.ts:219` is already guarded by `isRecord` on line 174; `JSON.parse(...) as unknown` at `packages/api/src/install.ts:200` is properly narrowed).

---

### Assessment of the Framing

The adversarial framing is the right question for this change: relaxing the ban on workspace links while preserving `I3` turns entirely on whether agent-controlled tree code or config can reach hashed code or the install process. The main refinement worth keeping in mind is that static inspection of the lockfile alone cannot enforce runtime module-resolution isolation when (a) the package manager does not verify the lockfile's dependency metadata against the hashed tarballs (Finding 2), (b) Node's ancestor-directory walk bypasses pnpm's `.pnpm/` isolation whenever a link exists in root `node_modules/` (Finding 1), and (c) auxiliary config files like `pnpm-workspace.yaml` are copied into the install sandbox without sanitization (Finding 3). Checking the post-install tree (the hashed tarballs' actual `package.json`s) and sanitizing every non-lockfile input the package manager reads closes the gap between what the lockfile claims and what the package manager and Node actually do.