96924abc
cf22b32a
scripts/test/release-tree.test.ts
cfaa34678d2b860fd55ed62d897be63b

**Prior context & lookups:** None. No prior context held and no external lookups performed; this review is solely from the provided bundle.

---

### Findings

1. **`scripts/release-tree.ts:369-390` — factually wrong — high** — `assertInstalledTree` (`--check-tree`) never inspects `node_modules/<onePackage>/node_modules/` and never checks dependency resolution from the one package itself.
   - **Concrete bypass:** A registry or mirror serving `olympus-ai` (or a package manager nesting a dependency) places an extra package at `install/node_modules/olympus-ai/node_modules/<evil>/`.
     - `assertInstalledTree` checks `readdirSync(join(install, 'node_modules'))` (line 372), sees only `olympus-ai`, `.bin`, and `.package-lock.json`, and passes.
     - `assertCarriedTree` (line 341) only inspects `packageDir/dist/node_modules`, and passes.
     - The resolution loop (lines 376–387) only iterates `packagesIn(carriedRoot)` (`dist/node_modules/*`), whose dependencies resolve inside `dist/node_modules` before walking up to `packageDir/node_modules`. It never checks `packageDir` itself (and the published `olympus-ai/package.json` no longer lists `dependencies` anyway).
   - **Resolution:** In `assertInstalledTree`, refuse any `node_modules` directory directly under `packageDir` (or enforce that `packageDir` contains only `ROOT_ENTRIES`), and check that the CLI's own third-party dependencies (from `treeRoots`) resolve from `join(packageDir, 'dist')` to `carriedRoot`.

2. **`scripts/release-tree.ts:342,377-387` — factually wrong — high** — `assertCarriedTree` skips the workspace scope (`@olympus-ai/*`) without checking for nested `node_modules` or stray scoped packages, and `assertInstalledTree` omits `optionalDependencies` from its resolution check.
   - **Concrete bypass:**
     1. In an installed tarball served by a registry/mirror, add an extra package at `dist/node_modules/@olympus-ai/<stray>/package.json` (with no `dependencies`), or nest an extra package / shadowed `optionalDependency` at `dist/node_modules/@olympus-ai/api/node_modules/<pkg>/`. `assertCarriedTree` filters out `!name.startsWith(scope)` (line 342), and `assertInstalledTree` only checks `manifest.dependencies` and `manifest.peerDependencies` (line 379).
     2. `lockedTree` walks `optionalDependencies` (line 229), so optional dependencies are part of the carried tree, yet `assertInstalledTree` does not verify that a carried package's `optionalDependencies` resolve to `carriedRoot`.
   - **Resolution:** In `assertInstalledTree`, check `optionalDependencies` (when carried) alongside `dependencies` and `peerDependencies`; forbid any `node_modules` directory inside any carried workspace package; and verify the set of `@olympus-ai/*` directories under `dist/node_modules` matches the expected released workspace packages.

3. **`packages/conformance/test/registry-install.test.ts:10-15` — factually wrong (tautological check) — high** — The test for the `--prefer-online` change only inspects the static string array `REGISTRY_INSTALL_ARGS` and proves nothing about runtime retry or cache-revalidation behavior.
   - **Concrete issue:** If `assertPublishedInstallRuns` stopped passing `REGISTRY_INSTALL_ARGS` to `npm(...)`, if an environment/config setting overrode caching, or if `--prefer-online` stopped revalidating `max-age=300` responses in a newer npm version, this test would still pass. It tests that a constant contains a string literal, not that retries actually ask the registry.
   - **Resolution:** Run a loopback HTTP registry stand-in that serves `Cache-Control: max-age=300`, omits the target version on request 1, and serves it on request 2; assert that `npm` invoked with `REGISTRY_INSTALL_ARGS` succeeds on retry (and fails without `--prefer-online`).

4. **`packages/conformance/src/registry/release.ts:598-625` — factually wrong — medium** — `I5.release-carries-the-locked-tree`'s seeded installs leave major parts of `assertCarriedTree` and `assertInstalledTree` unexercised, so realistic regressions in the checking code leave the assertion passing.
   - **Concrete regressions that still pass `I5.release-carries-the-locked-tree`:**
     1. Deleting the `stray` check in `assertCarriedTree` (`scripts/release-tree.ts:343-344`): none of the four seeded installs places an extra package inside `dist/node_modules/`.
     2. Deleting the entire Node resolution check in `assertInstalledTree` (`scripts/release-tree.ts:375-387`): none of the four seeded installs shadows a dependency with a nested `node_modules`.
     3. Changing `assertCarriedTree` to hash only `package.json` instead of all files: seeded install #2 (lines 610–614) only appends a newline to `package.json`, never modifying a `.js` file or adding an unexpected file.
     4. Shrinking `lockedTree`'s enumeration (e.g., dropping `optionalDependencies` or a root importer while still returning ≥4 packages): both `reported` (from `packRelease`) and `read` (from `checkInstalledTree`) call the same `lockedTree` function, so comparing them (line 593) passes when both shrink identically.
   - **Resolution:** Mutate a `.js` file (and/or add an extra file) for seeded install #2, add a seeded install with a stray package under `dist/node_modules/`, and add a seeded install with a nested `node_modules` copy inside a carried package to exercise `findPackageJSON`.

5. **`scripts/release-pack.ts:201,324,398-401` — factually wrong — medium** — `assertPublishedManifest` was not updated to forbid third-party `dependencies` (or `optionalDependencies` / `peerDependencies` / `bundleDependencies`) on the published manifest. *(Confidence: medium — `assertPublishedManifest`'s body is outside the diff, inferred from its absence in the diff and line 399 still printing `names no dependency in the workspace's scope`; check `assertPublishedManifest` in `scripts/release-pack.ts` to confirm.)*
   - **Concrete issue:** `--check-manifest` (run by `drivePackagedInstall`) still passes a manifest that declares third-party dependencies. If `publishedManifest` were changed to emit `optionalDependencies` or `peerDependencies` (or `dependencies`), `--check-manifest` would not refuse it.
   - **Resolution:** Update `assertPublishedManifest` to refuse any `dependencies`, `optionalDependencies`, `peerDependencies`, or `bundleDependencies` field on the published manifest.

6. **`packages/conformance/src/registry/release.ts:199-200,224-229` — a tradeoff I would have made differently — medium** — The `assertPublishedInstallRuns` retry loop can still fail for caching/state reasons other than the local npm cache.
   - **Concrete issues:**
     1. **Retry window shorter than `max-age=300`:** `REGISTRY_TRIES = 10` with `REGISTRY_WAIT_MS = 30_000` gives 9 waits = 270 seconds (< 300s). If an upstream CDN/registry edge cache serves a stale `304 Not Modified` for up to 300 seconds, `--prefer-online` still receives the stale response and the loop gives up before the TTL expires.
     2. **Dirty retry directory & unisolated npm config:** Retries reuse the same `install` directory without clearing partial `node_modules`/`package-lock.json`, and do not pass `--cache` or `--userconfig` (unlike `assertReleaseCarriesTheLockedTree`), so `offline=true` in a runner's `.npmrc` or env would still override `--prefer-online`.
   - **Resolution:** Extend the retry window past 300s (e.g., 12 tries × 30s = 330s), clean `node_modules` and `package-lock.json` before each retry, and isolate `--cache` and `--userconfig`.

7. **`packages/conformance/src/registry/release.ts:490-504,545,591,601` — a tradeoff I would have made differently — medium** — `I5.release-carries-the-locked-tree` makes ~61 live registry requests per run and executes an unverified `npm` tarball from the registry.
   - **Concrete issues:**
     1. **Flakiness / pressure to weaken:** `packRelease` fetches all 10 tree tarballs, `pinnedNpm` fetches `npm@<version>`, and each of the 5 `checkInstalledTree` calls creates a fresh temp dir and re-fetches all 10 tarballs from the live registry (hence the 20-minute timeout). Any transient registry 5xx/429 fails the conformance assertion, making weakening or skipping it the easy path.
     2. **Brittle workflow regex:** `pinnedNpm` (line 492) matches `/npm install --global npm@(\d+\.\d+\.\d+)\b/gu` against `.github/workflows/release.yml`; a harmless change (`-g` instead of `--global`, or a prerelease npm version) breaks the test.
     3. **Unverified execution:** Under the stated threat model (adversary controls what a registry serves for any name/version), `pinnedNpm` downloads `npm@<version>` with `npm pack` and runs `node .../npm-cli.js` without checking a pinned integrity hash.
   - **Resolution:** Share a local tarball cache across the 5 `checkInstalledTree` runs (or allow `checkInstalledTree` to accept an npm `--cache` directory), and pin `npm`'s expected SHA-512 integrity alongside its version if registry-level trust is in scope for CI.

8. **`scripts/release-tree.ts:375,381-385` — unclear (platform portability) — medium** — `assertInstalledTree` compares `resolve(findPackageJSON(...))` against non-realpath `resolve(packageDir, 'dist', 'node_modules', ...)`. *(Confidence: medium — depends on whether Node's `module.findPackageJSON` canonicalizes symlinks in the target Node version; check on macOS where `tmpdir()` is `/var/folders/...` -> `/private/var/folders/...`, or with a symlinked `install` dir in a unit test.)*
   - **Concrete issue:** If `install` lives under a symlinked path (such as macOS `/var/folders`) and `findPackageJSON` returns the canonical `/private/var/folders/...` path, `resolve(resolved) !== expected` will fail on a valid install.
   - **Resolution:** Canonicalize `carriedRoot` (and `resolved`) with `realpathSync`.

9. **`scripts/release-pack.ts:246-254,304` — a tradeoff I would have made differently — low** — `treeRoots(root)` reads workspace `package.json` files from the source checkout rather than the packed tarballs (`cli` and `carried`) that `packRelease` actually stages, and ignores `optionalDependencies`.
   - **Concrete issue:** If a workspace package's `publishConfig` or `prepack` script alters `dependencies`, `treeRoots` and `publishedManifest` read different manifests.
   - **Resolution:** Derive `treeRoots` from the unpacked `cli` and `carried` manifests during `packRelease` (or assert they agree), and explicitly refuse `optionalDependencies` on workspace packages if unsupported.

10. **`scripts/release-tree.ts:303-314` — unclear — low** — `carryTree` copies files with `writeFileSync(to, readFileSync(...))`, which strips executable permission bits (`+x`) from files inside carried third-party packages (e.g., `typescript/bin/tsc`).
    - **Resolution:** Use `copyFileSync` or preserve file mode bits from the unpacked tarball.

11. **`scripts/release-tree.ts:188,363,379` & `packages/conformance/src/registry/release.ts:585` — low** — Minor fail-open / brittleness edges:
    - `lockedTree` (line 188): if `roots` is an empty `Map`, `[...roots.keys()].every(...)` is vacuously `true`, returning `[]` on a single-document lockfile (mitigated in `packRelease`/`checkInstalledTree` by requiring one unscoped CLI package, but `lockedTree` itself does not refuse an empty `roots`).
    - `assertInstalledTree` (line 363): `NPM_BOOKKEEPING` hardcodes `{'.bin', '.package-lock.json'}`, so a harmless new npm dotfile or running `--check-tree` on a `pnpm`/`yarn` install (which the README says is supported) fails.
    - `assertInstalledTree` (line 379): `peerDependencies` not present in `carriedRoot` are silently filtered out rather than checked against `peerDependenciesMeta.*.optional`.
    - `assertReleaseCarriesTheLockedTree` (line 585): `--userconfig` is emptied, but `--globalconfig` and inherited `npm_config_*` environment variables (e.g., scoped registries) are not cleared.
    - `readLockfile` (`scripts/release-tree.ts:100-115`): handles single-quoted keys but not double-quoted keys (fails closed, not a bypass, but brittle if pnpm ever emits double-quoted keys).

---

### Mechanisms Assessed as Sound

- **Integrity verification and unpack (`verifiedEntry`, `filesUnder` in `scripts/release-tree.ts:48-56,269-286`):** Sound. Reads the fetched tarball into a `Buffer`, verifies SHA-512 against the lockfile's strict `SHA512` integrity string, writes those exact verified bytes to `checked.tgz`, unpacks with relative paths (avoiding Windows `tar` drive-letter issues), enforces a single top-level directory, checks `package.json` `name` and `version`, and hashes every unpacked file while refusing symlinks and non-regular files. No TOCTOU between hash and extraction.
- **Narrow YAML lockfile reader and tree walk (`readLockfile`, `lockedTree` in `scripts/release-tree.ts:60-240`):** Largely sound and fail-closed. Refuses unsupported YAML features (block scalars, anchors, aliases, tags, nested flow, tabs, duplicate keys), pins `lockfileVersion: '9.0'`, requires exactly one document holding all workspace importers, refuses manifest/lockfile version drift, refuses non-registry refs (`link:`, `file:`, aliases), requires `resolution` to contain `integrity` alone (SHA-512), and refuses multiple versions of the same package name.
- **Pack read-back (`packRelease` in `scripts/release-pack.ts:318-327`):** Sound for ensuring `npm pack` actually includes every staged file and carried third-party package in the output tarball without alteration or omission.
- **Stand-in registry decoy strategy (`assertReleaseCarriesTheLockedTree` in `packages/conformance/src/registry/release.ts:555-589`):** Sound in design. Offering only later patch versions of every tree package and asserting `standIn.asked` contains only the one package's document and tarball directly proves that `npm install` resolves nothing from the registry.

---

### Assessment of the Framing

The adversarial framing is **mostly right for `--check-tree` and `packRelease`, but misses two important realities**:

1. **Where the registry adversary actually has leverage:** During `packRelease`, SHA-512 integrity checking against `pnpm-lock.yaml` already closes the door on a malicious registry substituting third-party tarballs. Where a registry-controlling adversary *can* still get through is (a) serving a tampered `olympus-ai` tarball with extra packages in `node_modules/olympus-ai/node_modules/` or `dist/node_modules/@olympus-ai/*`, where `--check-tree` is blind (Findings 1–2), and (b) serving a tampered `npm@<version>` tarball to `pinnedNpm` in CI, which executes it without an integrity check (Finding 7).
2. **Operational fragility vs. cryptographic bypass:** For `I5.release-carries-the-locked-tree`, the most likely failure mode isn't a clever bypass — it's that 61 live registry downloads per run make the check slow and flaky, creating pressure to skip or weaken it. And for the second change (`REGISTRY_INSTALL_ARGS`), the adversarial framing doesn't fit: it is a cache-revalidation reliability fix where the right questions are whether the test actually exercises HTTP caching (it doesn't — Finding 3) and whether the 270-second retry window even outlasts the 300-second `max-age` (it doesn't — Finding 6).
