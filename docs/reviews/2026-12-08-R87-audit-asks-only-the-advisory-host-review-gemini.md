# External review of R87, gemini, 2026-12-08

The external review of R87 (the nightly audit's sandbox asks the advisory host and nothing else) by the Gemini family, exactly as the runner wrote it beneath this header. Each finding is verified and decided in `2026-12-08-R87-audit-asks-only-the-advisory-host-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini.
  Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`. The manifest records `invocation.toolSteps` 0 and `invocation.streamFaults` as an empty list. The model name is the one the CLI's own stream gave, checked by the runner against the model asked for; it is not a name Google's API service reported.
- **Cross-family agreement:** gemini-2 (a count of refused connections cannot see what a tool asks after an answer, nor tell requests apart) was raised by Codex too, in codex-1. gemini-5 (the image check's tool list against what its title claimed) was raised by Codex too, in codex-5. gemini-1, gemini-3, gemini-4 and gemini-6 were raised by Gemini alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R87-audit-asks-only-the-advisory-host-review-bundle.txt`, SHA-256 `abbeaf1c5f491d6ab6e18c400401d8928a1b2c2c0a026ab94839b3f7f13dea9a` (the manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `07dd624` (the unit branch after `v2` was merged in and the unit marked done). It held the changeset and the ten changed files under `packages/`, new files in full and modified files as function-context diffs. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-08-R87-audit-asks-only-the-advisory-host-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated "Prior context: none. Lookups performed: none." This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** all seven items were answered, items 2 to 7 under their own headings. On item 7 it accepted the framing in the main and proposed a sharper question for the assertions: a stand-in advisory server that answers, with hostile manifests.
- **Citations:** line numbers refer to positions in the bundle's diffs and files, not to the repository. Each was treated as a hint, and the construct it names was opened instead.

---

reviewed/R97
07dd624
packages/conformance/src/registry/scanning.ts
a3f69a73821611908bfa57f8c0010a07

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/adapters/src/audit.ts:190-193`, `packages/api/src/nightly.ts:443-469`, `packages/conformance/src/registry/audit-egress.ts:29` — **factually wrong / unclear** — **high**
- **Issue**: `package.json` is copied verbatim from the audited repository into the sandbox (`nightly.ts:444-449`), and `PNPM_AUDITOR` runs `pnpm audit --json --pm-on-fail=ignore` with `{ HOME: '/tmp', PNPM_CONFIG_FETCH_RETRIES: '0' }` — without disabling pnpm's `manage-package-manager-versions` (on by default in pnpm 10+). If the audited repo's `package.json` declares `"packageManager": "pnpm@<other-version>"`, pnpm can contact `registry.npmjs.org` (`NPM_ADVISORY_HOST`) to fetch that pnpm version and execute it instead of the pinned binary. Two failure modes follow:
  1. **Unpinned tool execution + non-advisory request**: with `"packageManager": "pnpm@12.3.3"` (or an older pnpm version), pnpm fetches and runs a repo-chosen pnpm version from the allowed advisory host.
  2. **False clean audit on a non-advisory connection**: if pnpm attempts the `packageManager` lookup against `registry.npmjs.org` (recording a tunnelled connection in the proxy) and `--pm-on-fail=ignore` lets it fall through to `audit` on a lockfile that makes no advisory request (e.g., zero dependencies), `reached` (`nightly.ts:484`) is satisfied by the `packageManager` request rather than an advisory answer.
  - `AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST` does not catch this because `PNPM_TREE` (`nightly.ts:535-538`) intentionally omits `packageManager`.
- **Confidence**: Medium-high. I do not have the `pnpm 12.3.4` binary to verify whether `--pm-on-fail=ignore` suppresses the `packageManager` network fetch or only ignores its failure/mismatch. **To resolve**: run `AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST` against a `PNPM_TREE` whose `package.json` includes `"packageManager": "pnpm@12.3.3"` (and `"pnpm@99.99.99"`).
- **Resolution**: Set `PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false` (or `--config.manage-package-manager-versions=false`) in the pnpm audit invocation/env (or strip `packageManager` when copying `package.json`), and include a `packageManager` pin to a different pnpm version in `PNPM_TREE` (or a dedicated refused-egress test case) so the conformance assertion proves no fetch occurs.

#### 2. `packages/conformance/src/registry/audit-egress.ts:27-59` — **a tradeoff I would have made differently** — **high**
- **Issue**: `AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST` verifies only the *total count* of refused connections (`npm: 2`, `pnpm: 1`, `uv: 4`, `pip: 4`) when every egress attempt is immediately refused. This has three structural blind spots:
  1. **Count-preserving substitution**: Wherever `count > 1` (`npm`, `uv`, `pip`), a future tool/image update that reduces retries or drops a fallback by 1 while adding 1 non-advisory request to the same host keeps `log.connections.length === expected.count` and passes silently (e.g., npm dropping its legacy audit fallback while `--no-update-notifier` is accidentally removed, or `osv-scanner` reducing retries from 4 to 3 while adding a version/telemetry check to `api.osv.dev`).
  2. **Post-success and async traffic is invisible**: Because the first connection fails immediately with 403, any non-advisory request that runs only *after* a successful response, or asynchronously in the background and loses the race with fast error exit (a common pattern for update notifiers), is never recorded in a refused-egress run.
  3. **Pressure to weaken on harmless bumps**: `ATTEMPTS` hardcodes internal retry counts (`4` for `osv-scanner`, `2` for `npm`). A harmless image bump that changes retry/fallback behavior fails the assertion, and the comment at line 25 (`A number here moves only with the image or the arguments, by a run`) encourages the easiest path: updating the number to whatever the failing run printed without proving the extra connection was an advisory retry.
- **Resolution**: In addition to (or instead of relying solely on) refused-egress counts, run a conformance check against a local HTTPS stand-in origin on the sandbox allowlist (using the existing `withOrigin` pattern from `i5.ts`) and assert the exact HTTP request path(s) received — no production proxy changes required. That proves *what* was requested on both the failing and succeeding paths.

#### 3. `packages/conformance/src/registry/audit-egress.ts:78-92`, `packages/conformance/src/registry/pnpm-install.ts:194-208` — **factually wrong / a tradeoff I would have made differently** — **medium**
- **Issue**: `PNPM_IMAGE_HOLDS_THE_INSTALLS_PNPM` is fragile against ordinary host, network, and packaging variations, creating pressure to weaken or skip it:
  1. **Architecture / libc mismatch across hosts**: `inImage` runs `PNPM_AUDITOR.image` (`ghcr.io/pnpm/pnpm@sha256:b81d5318...`) while `withPnpm` runs `PNPM_INSTALLER.image`. If either digest is single-arch (e.g., `linux/amd64`) while the other is a multi-arch manifest list, running conformance on an ARM64 machine hashes an `amd64` binary against an `arm64` binary and fails. Similarly, if the two images ever diverge in libc (musl vs glibc) and pnpm's native binary differs by libc, hashes diverge even for the exact same version. (**To check**: `docker buildx imagetools inspect` on `PNPM_AUDIT_IMAGE` and `PNPM_INSTALLER.image`.)
  2. **Live internet dependency**: `withPnpm` fetches `pnpm` over the live network from `registry.npmjs.org` on every run of this I8 assertion. Offline/air-gapped CI, corporate proxies, or transient npm registry outages fail or hang the assertion (up to 5–10 minutes).
  3. **Coupling to corepack's internal cache layout**: Line 89 hardcodes `/corepack/v1/pnpm/${PNPM_AUDIT_VERSION}/pnpm-native`. A harmless corepack or pnpm wrapper update that changes that internal path breaks the assertion even when the binary is identical.
  4. **Breaks on a stricter distroless/scratch image**: Line 79 invokes `--entrypoint sh` and relies on `sh`, `sha256sum`, `readlink -f`, and `command -v`. Switching `PNPM_AUDIT_IMAGE` to a minimal scratch/distroless image holding *only* the `pnpm` binary (strictly safer) would break this assertion.
- **Resolution**: Pass an explicit `--platform` (or assert both images resolve for the same platform) when comparing binaries; copy the binary out with `docker create` + `docker cp` and hash it in Node (`node:crypto`) so the image does not need `sh`/`sha256sum`/`readlink`; and verify the binary against a pinned SHA-256 constant (or `withPnpm` only in a network-gated test) rather than requiring live registry fetches for an I8 pin check.

#### 4. `packages/adapters/src/audit.ts:190-193`, `packages/api/src/nightly.ts:443-469` — **unclear** — **medium**
- **Issue**: Two unguarded surfaces remain on `PNPM_AUDITOR`:
  1. **Unfiltered `package.json` for `pnpm.*` config**: `nightly.ts:443-449` carefully filters `pnpm-workspace.yaml` via `installInput` because pnpm reads `auditConfig` (ignored advisories) from it, but copies `package.json` unfiltered. If pnpm 12.3.4 still honors `pnpm.auditConfig` (or `pnpm.configDependencies` / other `pnpm` keys) from `package.json`, an audited repo can bypass the `pnpm-workspace.yaml` filter. (Note: `countsNothing(parsed.metadata)` at `audit.ts:212` catches ignoring *all* advisories, but only when `findings.size === 0` — if a repo has 2 vulnerabilities and suppresses 1, `findings.size === 1` passes.)
  2. **No explicit update-notifier disable for pnpm**: `NPM_AUDITOR` explicitly passes `--no-update-notifier` (`audit.ts:139`), whereas `PNPM_AUDITOR` does not set `PNPM_CONFIG_UPDATE_NOTIFIER=false` (or `--config.update-notifier=false`). If pnpm's update check is currently quiet only because stdout is non-TTY or due to 12.3.4 defaults, a future version or TTY change can reintroduce a second request to `registry.npmjs.org`.
- **Confidence**: Medium (pnpm 10+ moved most settings to `pnpm-workspace.yaml`; needs verification against `pnpm 12.3.4` in `PNPM_AUDIT_IMAGE`).
- **Resolution**: Explicitly set `PNPM_CONFIG_UPDATE_NOTIFIER=false` in the audit env, and verify whether pnpm 12.3.4 reads any `pnpm.*` fields from `package.json` (and if so, strip them alongside `packageManager`).

#### 5. `packages/conformance/src/registry/audit-egress.ts:78-86` — **factually wrong** — **low**
- **Issue**: `PNPM_IMAGE_HOLDS_THE_INSTALLS_PNPM` claims the image "holds no way to fetch a pnpm", but:
  1. It only checks `for t in corepack npm node` (`audit-egress.ts:80`), ignoring other fetchers (`curl`, `wget`, `yarn`, `bun`, `deno`, `python3`, etc.). Because `PNPM_AUDITOR.invocation[0]` is `'pnpm'` and the `pnpm` binary is hash-verified, those tools are not directly invoked by the command, so the security impact is low — unless `pnpm` itself spawns them or the invocation changes.
  2. It overrides `--entrypoint sh` (`audit-egress.ts:79`), so it does not inspect the image's configured `ENTRYPOINT` or `ENV` (though `AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST` exercises the image through `LocalDockerProvider`, mitigating this).
- **Resolution**: Narrow the assertion title to what it actually proves (absence of Node/npm/corepack), or inspect `docker image inspect` for `Entrypoint`/`Env` if the image contract is meant to cover them.

#### 6. `packages/conformance/src/registry/nightly.ts:213` — **a tradeoff I would have made differently** — **low**
- **Issue**: `const declared = AUDITORS.find((a) => Object.hasOwn(options.tree ?? NPM_TREE, a.lockfile))?.image ?? DEPENDENCY_AUDIT_IMAGE;` inspects `options.tree ?? NPM_TREE`, ignoring `options.files` even though line 218 passes both `options.files` and `options.tree` to `checkout(...)`. Any scripted test that supplies a non-npm lockfile via `options.files` will get `DEPENDENCY_AUDIT_IMAGE` instead of that auditor's image.
- **Resolution**: Check `Object.hasOwn(options.files ?? {}, a.lockfile) || Object.hasOwn(options.tree ?? NPM_TREE, a.lockfile)` (matching `checkout`'s precedence).

---

### Checklist Coverage (Items 2–7)

- **2. Tautological checks**: None found. Each new check exercises real runtime behavior (`LocalDockerProvider` + proxy logs, or real `docker run` against `PNPM_AUDIT_IMAGE` and `withPnpm`), and `PNPM_AUDIT_IS_READ` checks concrete literals (`ran?.[0] !== 'pnpm'`, digest regex, env var presence/absence) rather than only comparing constants to themselves.
- **3. Anything that fails open**: None introduced. Note that the trailing `; true` in `audit-egress.ts:80` does *not* fail open: if `sha256sum` or `pnpm --version` fails, `&&` short-circuits and `lines[1] !== PNPM_AUDIT_VERSION` throws. In `nightly.ts:484-486`, an empty lockfile that makes zero connections fails closed (`advisory-unreachable`).
- **4. TypeScript escape hatches**: No exploitable escape hatches introduced. The `value as (...args: unknown[]) => unknown` cast in `refusing()` (`nightly.ts:239`) is confined to a test-rig `Proxy` wrapper and is guarded by `typeof value === 'function'`. `ATTEMPTS` (`audit-egress.ts:27`) is exhaustively typed over `AuditStack`, so adding a new auditor without an `ATTEMPTS` entry fails to compile.
- **5. Configuration satisfied without doing what it appears to do**: Covered in Findings 2 (count-preserving substitution and blind updates to `ATTEMPTS`) and 5 (`--entrypoint sh` + narrow `corepack npm node` check).
- **6. Mechanisms assessed as sound**:
  - **Moving `PNPM_AUDITOR` to a digest-pinned standalone pnpm image (`audit.ts:35,191-193`) and dropping `COREPACK_ENABLE_DOWNLOAD_PROMPT` / `NODE_USE_ENV_PROXY` (`nightly.ts:469`)**: directly eliminates the known corepack-download-on-advisory-host bypass.
  - **Adding `--no-update-notifier` to `NPM_AUDITOR` (`audit.ts:139`)**: removes npm's version-check request to `registry.npmjs.org`.
  - **Checking the tool's own refusal cause in `AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST` (`audit-egress.ts:48-50`)**: requiring `advisory-unreachable: the audit could not reach` ensures the refusal came from the tool's own failed advisory request rather than the proxy's `!reached` fallback or a pre-sandbox refusal.
  - **Tying `PNPM_INSTALLER.steps[0]` -> `PNPM_AUDIT_VERSION` -> `PNPM_AUDITOR.image` by binary SHA-256 (`audit-egress.ts:87-92`)**: ensures neither pin can drift without failing I8 (subject to the arch/libc/network caveats in Finding 3).
  - **`refusing()` wrapper (`nightly.ts:232-242`)**: cleanly redirects only `allowlist` sandboxes to an unmatchable `.invalid` host while leaving `deny-all` sandboxes untouched and binding methods to `target` for private-field safety.
- **7. Is the framing right?**
  - Mostly yes — given that proxy path logging is out of scope, auditing what each tool can send to its advisory host under repo-controlled inputs is the right threat model.
  - However, the framing focuses the conformance assertion on **refused-egress counting**, which only tests the *failing* path on *benign* fixtures. The sharper question to ask for the assertions is: *"Under adversarial repo manifests/lockfiles (e.g., `packageManager`, empty lockfiles, unusual config fields) and against a local stand-in advisory server that actually answers 200 OK, does every HTTP request leaving the sandbox target only the advisory endpoint?"* That tests the exact property under threat without needing path logging in the production proxy.
