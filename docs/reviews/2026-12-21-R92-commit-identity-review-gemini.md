# External review of R92, gemini, 2026-12-21

R92 lets the host name the identity the runtime's commits carry, and names the Workflows permission when GitHub refuses a workflow file. The bundle also held the release-code fixes of #486 (R46b), which merged after the last reviewed tag. The triage of both reviews is `2026-12-21-R92-commit-identity-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`, `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-2 was raised by codex too (codex-2), gemini-4 in part by codex (codex-1), and gemini-5 in part by codex (codex-3). gemini-1, gemini-3, gemini-6 and gemini-7 were raised by gemini alone.
- **Date:** 2026-12-21
- **Bundle:** `2026-12-21-R92-commit-identity-review-bundle.txt`, SHA-256 `8f4442ec60e12060998dd30eca77261a78df362463b85d484f93617ec0718214` (the manifest's `bundleSha256`), base `56618dc5` (`reviewed/R126`), head `3ac003df` (R92's tip before review). It held every changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-21-R92-commit-identity-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none and none. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2 and 5 answered through the numbered findings; item 3 answered in the framing section for the 403 rewording and the identity, not for the release code; item 4 (casts and other language escape hatches) was not answered; item 6 answered (seven mechanisms judged sound); item 7 answered (for the identity the adversarial framing is the wrong question, and plumbing and validation parity are the right ones).
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

56618dc5
3ac003df
scripts/test/release-tree.test.ts
f7271f20852fb358bd10d89f7990fb19

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/integrate.ts:112-129` — factually wrong — high**
   - **Issue:** `commitIdentityProblems` and `ADDRESS` admit values that git's ident formatter (`ident.c`: `strbuf_addstr_without_crud`) strips or rejects, violating both "what is configured is what the commit carries" and fail-closed at startup:
     - Git strips leading and trailing `. , : ; < > " \ '` (in addition to `<= 0x20`) from author/committer names and emails. Values such as `name = "."`, `name = ",,,"`, or `name = "\"\""` pass `commitIdentityProblems` but strip to an empty name in git (causing a mid-run failure); `name = "\"Preview Member\""` or `name = "Member."` passes and is silently rewritten to `Preview Member` / `Member`; `email = "'member@example.com"` passes `ADDRESS` (`'` is in the local-part class) and has its leading `'` stripped.
     - `/[<>\p{Cc}]/u` only blocks `Cc` control characters, not Unicode format (`\p{Cf}`) or line/paragraph separators (`\p{Zl}`, `\p{Zp}`). `name = "\u200B"` (zero-width space) passes `name.trim() === ''` and renders blank; `name = "Alice\u2028Bob"` (line separator) and `name = "Alice\u202Ebob"` (bidi override) also pass.
   - **Confidence:** High for git's `ident.c` behavior and the regex/trim behavior; medium on whether GitHub's `POST /repos/{owner}/{repo}/git/commits` applies git's exact `crud()` stripping versus returning 422. Verify by sending `name: "."`, `name: "\"Alice\""`, and `email: "'a@example.com"` to `POST /git/commits` on `api.github.com`.
   - **Resolution:** Reject leading/trailing git-crud characters (`[.,:;<>'"\\]`) on `name` and `email`, and reject `\p{Cf}`, `\p{Zl}`, and `\p{Zp}` in `name`.

2. **`packages/api/src/host/config.ts:76-77`, `packages/api/test/host-config.test.ts:229-266`, `packages/api/test/integrate.test.ts:456-577` — unclear — high**
   - **Issue:** The host composition entrypoint (`main.ts` / `compose.ts`) is not in this diff, and no test in the diff exercises the wiring from `readHostConfig` into `GitHubIntegrator`. `host-config.test.ts` stops at `result.settings.git.identity`, and `integrate.test.ts` constructs `new GitHubIntegrator({ ..., identity })` directly. If `main.ts` constructs `GitHubIntegrator` by picking `{ repository, baseBranch, token }` from `settings.git` (or is ever refactored to do so) instead of forwarding `settings.git` whole, every new test passes while `FACTORY_COMMIT_NAME` and `FACTORY_COMMIT_EMAIL` are completely ignored at runtime.
   - **Confidence:** High for the test gap; uncertain whether `main.ts` currently forwards `settings.git.identity` (resolve by inspecting where `new GitHubIntegrator` is called in `packages/api/src/host/`).
   - **Resolution:** Add a test that passes an env with `FACTORY_COMMIT_NAME` and `FACTORY_COMMIT_EMAIL` through host composition and asserts the constructed integrator sends that identity.

3. **`packages/conformance/src/registry/release.ts:185-193,256` — unclear / a tradeoff I would have made differently — medium**
   - **Issue:**
     - `assertPublishedInstallRuns` calls `isolatedNpm(join(dir, 'npm'))` without passing `registry` (`'https://registry.npmjs.org/'`). If npm's builtin config or `baseEnv()` points at another registry, the published-install drive tests against that registry instead of npmjs.org.
     - `isolatedNpm` sets lowercase `npm_config_*` keys, merged over `baseEnv()` (`release.ts:173`). Because `baseEnv()` is outside the diff, if it forwards any `npm_config_*` or uppercase `NPM_CONFIG_*` variables (such as `NPM_CONFIG_CACHE`, `NPM_CONFIG_REGISTRY`, `npm_config_offline`, or `npm_config_prefer_offline`), npm (which lowercases env keys) can still read runner-supplied config or cache settings.
   - **Confidence:** Medium (resolve by checking `baseEnv()` in `packages/conformance/src/registry/release.ts` to confirm whether it is an allowlist or copies `process.env`).
   - **Resolution:** Pass `'https://registry.npmjs.org/'` explicitly in `assertPublishedInstallRuns`, and strip all `/^npm_config_/i` keys in `baseEnv()`.

4. **`scripts/release-pack.ts:49-65,346` — a tradeoff I would have made differently — medium**
   - **Issue:**
     - At `scripts/release-pack.ts:346`, `packRelease` calls `assertCarriedTree(verify, tree, { scope: SCOPE, released: carried.map((p) => p.name) })`. Passing `carried` — the list `packRelease` itself just staged — makes the released-set check tautological inside `packRelease`: any bug in `packRelease`'s staging loop that omits or adds a workspace package will still pass `assertCarriedTree` there (it would only be caught later by `checkInstalledTree`, which uses `workspace(root)`).
     - `releasedPackages(root)` (`scripts/release-pack.ts:49-60`) defines the released set solely as directories under `packages/` or `packages/drivers/` with a string `scripts.build`, without checking `private` or an explicit list. Adding a `build` script to an internal package under `packages/` causes both `packRelease` and `assertInstalledTree` to bundle and accept it; dropping `scripts.build` or moving a package causes both to silently omit it.
   - **Resolution:** Pass `workspace(root)` to `assertCarriedTree` in `packRelease`, and gate `releasedPackages` on an explicit release list (or exclude `private: true` packages if internal packages set it).

5. **`packages/api/test/integrate.test.ts:471-475,520-536` — a tradeoff I would have made differently — low**
   - **Issue:**
     - **Leakage gap:** `integrated()` only captures `POST /git/commits`, not `POST /pulls`. A change that leaks `this.#identity.name` or `this.#identity.email` into the PR `title` or `body` leaves every new test passing.
     - **Fragility to harmless refactors:** The `globalThis.fetch` spy checks `init?.method === 'POST' && url.endsWith('/git/commits') && typeof init.body === 'string'`. Passing a `Request` object to `fetch`, sending `body` as a `Buffer`/`Uint8Array`, or using lowercase `'post'` causes `commits` to stay empty and fails the tests.
   - **Resolution:** Capture both `POST /git/commits` and `POST /pulls` at the HTTP layer (like `behind()` in the same file) and assert the PR payload is identical with and without an identity and contains neither `NAMED.name` nor `NAMED.email`.

6. **`packages/api/src/integrate.ts:236-248` — a tradeoff I would have made differently — low**
   - **Issue:** `treeRefusal` rewords every HTTP 403 on `POST /git/trees` whenever `req.diff` adds or edits a file under `.github/workflows/`. Other 403 causes (primary/secondary rate limits, archived repository, SAML/SSO enforcement) will therefore be framed around `"Workflows: Read and write"` first. It does **not** hide GitHub's own answer (the first 300 characters of GitHub's response are preserved), and it leaves non-403s, removals-only, sibling directories, `testsTree`, and `/git/refs` or `/pulls` 403s untouched.
   - **Resolution:** Acceptable given the hedged wording ("check that permission first") and preserved upstream body; optionally narrow the rewording to exclude explicit rate-limit/archived-repo responses.

7. **`.github/workflows/release.yml:119` — a tradeoff I would have made differently — low**
   - **Issue:** `npm install --global "$RUNNER_TEMP/pinned-npm/npm.tgz"` runs without `--offline`. Although npm's published tarball bundles its dependencies, omitting `--offline` does not enforce that the preinstalled npm cannot fetch unpinned packages from the registry during installation.
   - **Resolution:** Add `--offline` to the `npm install --global` command if supported for local tarball installs.

---

### Mechanisms Assessed as Sound

- **Startup pair & aggregate check (`packages/api/src/host/config.ts:190-199`):** Refuses half-pairs, aggregates field-level problems into the single startup refusal list, and defaults to `null` (default-deny) when neither variable is set.
- **Integrator constructor & immutability (`packages/api/src/integrate.ts:263-267`):** Re-validates any caller-supplied identity, defaults `null`/`undefined` to frozen `DEFAULT_COMMIT_IDENTITY`, and copies into a frozen private `#identity` field, preventing post-construction mutation.
- **Commit creation & resume protection (`packages/api/src/integrate.ts:323-384`):** Uses the same `who` on both the locked-tests commit and the change commit, keeps `IntegrationOpened`/`IntegrationMerged` and commit messages independent of the configured identity, and refuses to force-push if a run resumes under a different identity.
- **`init` defaults (`packages/api/src/init.ts:77-86,270`):** Writes both variables commented out so unmodified `host.env` preserves the runtime's fixed identity.
- **`treeRefusal` boundary (`packages/api/src/integrate.ts:236-248,344-346`):** Scoped strictly to the change's `POST /git/trees` call, keyed on `GitHubError` with `status === 403`, ignores `removed` entries and non-`.github/workflows/` paths, and retains GitHub's response text.
- **Registry retry loop (`packages/conformance/src/registry/release.ts:223-240`, `packages/conformance/test/registry-install.test.ts`):** Retries only on `ETARGET`/`E404` with `--prefer-online`, stops immediately on unrecoverable errors such as integrity mismatch, and is backed by a real HTTP `max-age=300` test.
- **Carried/installed tree checks (`scripts/release-tree.ts:377-464`):** Enforces exact workspace-scope membership, forbids nested `node_modules` inside carried workspace packages, forbids extra root entries, and verifies third-party files byte-for-byte against lockfile integrity.

---

### Assessment of the Framing

For the **commit identity** change, the adversarial-party framing is largely the wrong question. Under the stated threat model, the party controls agent files, run identifiers, and repo contents — none of which feed into `FACTORY_COMMIT_NAME` or `FACTORY_COMMIT_EMAIL` (which come only from the trusted operator's environment). An adversary in that position cannot forge or alter the commit identity. The right questions for this code are **plumbing** (is `settings.git.identity` actually wired end-to-end into `GitHubIntegrator`, and tested?) and **validation parity** (does `commitIdentityProblems` match what git and GitHub accept unmodified?).

For the **403 rewording**, the failure mode is operator misdirection rather than a security bypass, since `open` fails closed either way.

For the **release hardening**, the adversarial/supply-chain framing is appropriate, subject to the boundary `release.yml` itself notes (who can push tags and approve the `npm` environment).
