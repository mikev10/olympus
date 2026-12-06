BASE: reviewed/R44a
HEAD: eba470f
scripts/review-runner/test/gemini.test.ts
72c11b23f636ec5ea2235a529ac3c0c1

I had no prior project context and performed no external lookups. This is a source review of the inline bundle; I did not execute tests or independently verify its SHA-256.

1. **packages/adapters/src/install.ts:115 — factually wrong — high — The dependency-name barrier trusts metadata the change can rewrite.**

   A base can legitimately contain a workspace named `is-number`, with its existing link at `node_modules/is-number`, and no registry package depending on that name. The change retains that link and adds the genuine, hash-pinned `is-odd` registry package, but omits `is-number` from its lockfile dependency metadata. For pnpm, omit that dependency from the relevant snapshot too.

   `depends()` consequently finds no conflict; the base-link comparison also passes. The registry tarball’s hash authenticates `is-odd`’s code, not the separately supplied dependency metadata. When that code calls `require('is-number')`, Node can reach the existing workspace link.

   **Resolution:** derive dependency metadata from authenticated package contents, and reject discrepancies before admitting links. Add real npm and pnpm installation tests using deliberately incomplete dependency metadata.

   **Confidence:** high in the trust-boundary defect; medium in the exact installation construction until tested against the pinned package-manager versions. The decisive check is whether their frozen installs accept the edited metadata without reconstructing the missing dependency.

2. **packages/adapters/src/install.ts:80; packages/api/src/install.ts:154 — factually wrong — high — Declared dependencies are not a boundary on what registry code can resolve.**

   Even authentic dependency metadata does not enumerate every name code can load. Registry packages can perform optional, dynamic, or configuration-selected imports.

   In npm, a registry package beneath root `node_modules` can resolve an admitted root workspace link by normal ancestor lookup. With pnpm, use a base whose root importer already depends on workspace `@w/a`. Disabling workspace hoisting does not remove the explicit `node_modules/@w/a` link. A package in `node_modules/.pnpm/.../node_modules/dep` can still search the root `node_modules` through its ancestors.

   Thus a hashed plugin loader accepting a package name from mutable configuration can load changed `@w/a` code without any dependency field naming `@w/a`. The link reader and `linkOut()` both accept the arrangement. The pnpm probe avoids this case: its root manifest depends on `dep`, but not on the workspace member.

   **Resolution:** add this root-importer case to the probe. Enforcing the stated universal property requires an execution/resolution boundary that prevents registry code from accessing workspace code, or a narrower property explicitly allowing selected plugin/application imports. A dependency-name denylist cannot establish the universal claim.

   **Confidence:** high in the resolution route. Whether a particular check exposes it depends on the pinned package’s loading behavior.

3. **packages/conformance/src/registry/workspace-install.ts:73 — factually wrong — medium — The script-sanitization integration assertion can pass without a base-run record.**

   `unstartedOnBase()` returns `''` when the base-run reference is missing, when the record is missing, or when the named check is absent. The member-script assertion ignores `startRun()`’s outcome and treats that empty string as success.

   A regression that stops the run before recording or executing this check therefore satisfies the assertion. The direct sanitizer and Docker probes do not establish that the runtime actually passed sanitized manifests through this integration path.

   **Resolution:** require a base-run record and a completed result for `LOADS_MEMBER`, as well as no matching unstarted entry. Assert that the guarded installer was invoked.

   **Confidence:** high; this follows directly from the null defaults and caller’s condition.

4. **packages/api/src/install.ts:367 — factually wrong — medium — Recorded links describe the plan, without verifying that those links were installed.**

   `links` comes from `plan.packages`. `linkOut()` rejects certain links it encounters but never requires every declared link to exist, or requires a declared link path to remain a symlink.

   An installer regression that omits a declared workspace link, while exiting successfully, can therefore produce evidence claiming that link. An empty installed-tree set also passes this particular validation. Checks unrelated to the omitted member need not discover the discrepancy.

   This does not require an attacker-selected installer: it is a gap in what the runtime measures and what its assertions prove.

   **Resolution:** inventory the actual installed links, compare them against the expected links, and record the verified inventory. Test an omitted link and a declared link replaced by a directory.

   **Confidence:** high.

5. **packages/adapters/src/install.ts:130 — a tradeoff I would have made differently — medium — The global name prohibition rejects isolated, sound workspaces.**

   Consider a workspace named `is-number`, alongside registry `is-odd` whose own nested `node_modules/is-number` contains the hash-pinned registry implementation. The registry package resolves its nested dependency; application code resolves the workspace. Nevertheless, `shadows()` rejects the workspace because it compares names globally, without considering the installed resolution paths.

   npm workspaces exposing a legitimate `bin` are also refused by `linkOut()` when npm creates their `.bin` symlinks—even if no verification command uses those executables.

   **Resolution:** either document these concrete compatibility restrictions prominently or validate actual resolution boundaries and command provenance. Do not describe name disjointness as equivalent to preventing registry-to-workspace resolution.

   **Confidence:** high.

6. **packages/sandbox/test/browse.test.ts:99 — unclear — low — Cleanup verification still depends on a mutable naming convention and a fixed observation window.**

   The UUID label correctly excludes unrelated checkouts. However, the query also requires `name=browse-`. A realistic cleanup refactor that renames a browser container before scheduling its removal can leave that container behind while the post-cleanup query returns empty. The active-container assertion can already have observed its original name, so it does not necessarily catch this regression.

   On a busy shared Docker host, browser creation can take longer than the running-call test’s approximately ten-second polling window. That harmless scheduling delay fails `seen` even if cleanup works. The Docker subprocess calls shown also have no explicit timeout; a stalled daemon can leave an individual command pending.

   **Resolution:** observe container IDs using the unique label without the name predicate, then inspect those IDs after cleanup. Bound Docker calls and coordinate the running-container observation with an explicit startup deadline.

   **Confidence:** high in the filtering and timing limitations; the rename construction depends on such a cleanup refactor.

The manifest sanitizer itself is sound for the JSON manifests handed to it: it rejects malformed/non-object input and removes top-level `scripts` through reconstruction. The script probe includes a useful positive control. The base comparison also correctly rejects a newly declared path/target pair, and the runner’s `realpath()` check rejects a direct workspace-backed runner. None independently establishes the broader dependency-provenance claim.

I found no demonstrated TypeScript escape hatch under the stated trust model. The test casts inject fixtures into trusted runtime interfaces; they are not capabilities available to the tree-writing party. Exceptions shown in the install path generally abort or refuse, rather than produce success.

For the review runner, the supplied executable change is `low` to `medium`; the cost change is only a comment. The request test checks the actual serialized configuration and is not tautological. The bundle does not show response acceptance or cost-calculation implementations, so it cannot establish whether incomplete bundle intake counts as a review or whether billed thinking tokens are priced correctly. I would not invent either finding from these hunks.

The adversarial framing is appropriate. Its central ambiguity is whether intentional plugin/application loading by hashed code is forbidden too. Under the literal invariant supplied, it is—and the current dependency-name mechanism is insufficient.