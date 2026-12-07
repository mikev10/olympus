# External review of R62, gemini, 2026-12-07

A review of R62, the store that lets a later run reuse an install an earlier
run made, and the four registry assertions that claim to prove it. What was
done with each finding is in `2026-12-07-R62-install-reuse-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to the requested model, offering no
  tools. `cleanRoom` is `null` because an API call loads no local
  configuration.
- **Cross-family agreement:** gemini-1, gemini-2 and gemini-3 were each
  raised by codex too, as rows of codex-2. gemini-5 overlaps codex-2's
  fourth row in part. gemini-4 (an entry with no record is never replaced),
  gemini-6 (registries are not in the key) and gemini-7 (an unchecked cast)
  were raised by gemini alone; codex mentioned the cast and did not call it
  a finding.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R62-install-reuse-review-bundle.txt`, SHA-256
  `f8b5eb913925204c712ee5c05cc2881a98644758ab5dc7de1e5b8b55f2c61f9b`, base
  `reviewed/R43`, head `c12b318` (the unit as shipped, before any review
  fix). Twelve changed files: new files in full, modified files as diffs
  showing each changed function whole. `docs/decisions/`, `docs/plan/`,
  `docs/reviews/` and `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-07-R62-install-reuse-review-prompt.txt`.
- **Prior context and lookups:** it said none and none. That is its own
  report and cannot be checked from here.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered. Item 5,
  configuration satisfied without doing what it appears to, has no finding
  and no statement that none was found.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each finding was located by the function it describes.

---

reviewed/R43
c12b318
packages/vault/test/local.test.ts
cc81d374a784abf0e6bab9fd8a4c72d9

Prior context: none. Lookups performed: none.

---

### Findings

1. `packages/conformance/src/registry/install-reuse.ts:71-170` — factually wrong (missing assertion coverage) — **medium** — None of the four conformance assertions runs two runs with different base lockfiles over a shared install key, and none inspects `baseLockfileSha256` or `lockfileDiff`. If `adopt()` (`packages/api/src/install.ts:235`) were changed to read `baseLockfileSha256` and `lockfileDiff` from `StoredInstall` (the publisher's base) instead of recomputing them via `againstBase(plan, base)`, a later run with a different base would record false lockfile-diff evidence while all four assertions still pass. — Add an assertion (or extend `INSTALL_IS_REUSED_ACROSS_RUNS`) where Run 1 and Run 2 have different base lockfiles that converge on the same installed lockfile key, and assert both runs' `baseLockfileSha256` and `lockfileDiff`.

2. `packages/conformance/src/registry/install-reuse.ts:91-112` — factually wrong (weak check) — **medium** — `INSTALL_STORE_IS_NEVER_MOUNTED` claims to prove "no task can write what a later run installs from" by checking sandbox mount sources and asserting `treeDigest(stored) === before` after the second run. Because the second run executes the honest `HELLO_TASK` driver, which never writes under `node_modules`, this check would still pass if `adopt()` or `placeDependencyTrees()` used hardlinks instead of copying files — a realistic optimization that would let a malicious task overwrite files in `.installs` through its own writable build tree without mounting `.installs`. — Have the second run's builder overwrite a file under `node_modules` (as `DependencyWriter` does in `packages/api/test/line.test.ts`), or verify that files in the adopted copy have distinct inodes (`stat.ino` / `nlink === 1`) from the stored copy.

3. `packages/conformance/src/registry/install-reuse.ts:114-129` — unclear (narrow key-mismatch test) — **medium** — `INSTALL_KEY_MISMATCH_INSTALLS_AFRESH` only varies the lockfile (`[]` vs `[EXTRA]`). Because `storedFor()` (`packages/api/src/install.ts:194-208`) does not check `installer.stripped`, `installer.kept`, or non-lockfile input files (such as `package.json` or `pnpm-workspace.yaml`), accidentally omitting any of those from the key hash in `installInto()` (`packages/api/src/install.ts:133-134`) would cause silent cross-run reuse of the wrong install while all four assertions still pass. In addition, the assertion never checks that the first run populated the store, so it would also pass on its own if publication were broken. — Assert `storedInstall(rig)` exists after the first run, and add key-mismatch coverage for at least one non-lockfile input or installer setting (`package.json`, `kept`, `stripped`, `env`, or `steps`).

4. `packages/api/src/install.ts:223,285-296` — factually wrong — **low** — When a store entry `.installs/<key>` exists on disk without `install.json` (for example, a non-empty `root/` directory left behind with `install.json` missing, or a stray file at `.installs/<key>`), `adopt()` returns `null` at line 223 (`if (!(await isFile(join(stored, RECORD)))) return null;`) without calling `discard(stored)`. The run installs afresh and calls `publish()`, which also sees no `RECORD`, copies the entire dependency tree into `building`, and fails `rename(building, stored)` at line 294 with `ENOTEMPTY`/`EEXIST`/`ENOTDIR`, swallowing the error at line 295. Every future run for that key permanently repeats a full install, full copy, and failed rename. (This fails closed and does not compromise integrity, but permanently wedges reuse for that key.) — In `adopt()`, if `stored` exists on disk (e.g. `lstat(stored)` succeeds) while `join(stored, RECORD)` is not a file, call `discard(stored)` before returning `null`.

5. `packages/conformance/src/registry/install-reuse.ts:145-147,162-167` — factually wrong (tautological sub-check) — **low** — In the `r62-record-` sub-case of `STORED_INSTALL_THAT_DOES_NOT_VERIFY_IS_REPLACED`, `damage` corrupts `install.json` (`lockfileSha256: '0'.repeat(64)`) and leaves `root/node_modules/extra/index.js` untouched. The replacement check in `damaged()` (lines 146–147) only reads `root/node_modules/extra/index.js`, which was never modified in that sub-case. If `adopt()` failed to call `discard(stored)` when `storedFor()` returned `null`, the corrupted `install.json` would remain in the store and `r62-record-` would still pass. — In `damaged()`, also verify that `join(stored, 'install.json')` after the second run has `madeInRun === SECOND` and the expected `lockfileSha256` (or run a third run and assert `installs === 0`).

6. `packages/api/src/install.ts:132-135` — a tradeoff I would have made differently — **low** — `ctx.policy.installRegistries` is excluded from both the cache key and `StoredInstall`. If two runs on the same store have different `installRegistries` policies (e.g. Run 1 allows `registry.npmjs.org`, Run 2 allows only `corp-mirror.internal`) and `planInstall` does not reject the lockfile for Run 2, Run 2 will reuse an install fetched from a registry its policy did not grant. *(Confidence: medium — `planInstall` is not in this bundle; I would check whether `planInstall` validates every lockfile package's resolved host against `installRegistries`, particularly for `pnpm-lock.yaml` where tarball URLs are often omitted.)* — Include the sorted `ctx.policy.installRegistries` in the key, or document explicitly that lockfile content hashes make origin registry irrelevant.

7. `packages/api/src/install.ts:177,198-202` — unclear (TypeScript cast) — **low** — `storedFor()` casts `JSON.parse(text) as Partial<StoredInstall>` without checking `read !== null && typeof read === 'object'`. Valid JSON such as `"null"` causes destructuring at line 202 to throw `TypeError` instead of returning `null`; this is currently masked only because `adopt()` wraps the call in a broad `try/catch`. `ownRecord()` at line 177 similarly relies on an unchecked `as` cast over `JSON.parse`. — Guard `if (read === null || typeof read !== 'object') return null;` in `storedFor()`.

---

### Mechanisms Assessed as Sound

- **Copy-then-verify in `adopt()` (`packages/api/src/install.ts:227-245`):** `adopt()` copies `stored/root` into a private `building` directory (`${dir}.${randomUUID()}`) with `verbatimSymlinks: true`, computes `installedDigest` over the *copy*, and only then renames `building` to `dir`. This eliminates TOCTOU between verification and use of the store, and ensures the bytes checks load are the exact bytes verified.
- **Atomic publish and rename-aside discard (`packages/api/src/install.ts:259-298`):** `publish()` stages into `${stored}.${randomUUID()}` and atomically renames into `stored`; `discard()` renames `stored` aside before `rm`. Concurrent readers either see a complete install or fail `cp`, catch the error, and fall back to a fresh install (fail-closed).
- **Store isolation (`packages/api/src/workspace.ts:159-165`):** `.installs` starts with `.`, which `RUN_ID` rejects, preventing any run directory from colliding with the store; no sandbox mounts it.
- **Per-run base checks and `againstBase()` (`packages/api/src/install.ts:124-129,182-191,235`):** `linksTheBaseLacks` runs before `adopt()`, so a change cannot adopt a workspace-link install that its own base lacks; `baseLockfileSha256` and `lockfileDiff` are recomputed against each run's own `base`.
- **Key framing (`packages/api/src/install.ts:132-135`):** Each input entry is framed as `${path}\0${sha256}\n`. Because filenames cannot contain `\0`, `sha256` is fixed-width hex, and `JSON.stringify` escapes `\0` as `\u0000`, the framing is unambiguous.
- **Vault enforcement and egress ordering (`packages/vault/src/local/vault.ts:601-602`, `packages/api/src/install.ts:316-320`):** `isInstallRecord` requires `madeInRun` to match `RUN_ID`, and `runInstall` records egress decisions to the vault before `publish()` runs, so a published install's `madeInRun` already has its install-sandbox egress recorded.

---

### Assessment of the Framing

The adversarial question is largely the right one for this change: because `.installs` crosses the trust boundary between runs, key confusion, store tampering, TOCTOU, and evidence misattribution are the primary risks. One dimension the framing under-emphasizes is **liveness/operational wedging and cross-run policy isolation** on an unpruned shared directory: because `.installs` is shared across all runs on a host and never evicted, a non-malicious failure that leaves a partial entry (finding #4) permanently degrades every future run for that key, and policy differences that do not affect lockfile hashes (finding #6) are silently bridged across runs.