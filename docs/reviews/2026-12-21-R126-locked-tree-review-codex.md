# External review of R126, codex, 2026-12-21

The Codex family's review of R126 (the published package carries the lockfile's third-party tree). The triage of both reviews is `2026-12-21-R126-locked-tree-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run (Codex CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (the resolution check skips optional dependencies and absent peers) was raised by gemini too (gemini-2, gemini-11); codex-4 (the `--prefer-online` test proves membership only) was raised by gemini too (gemini-3). codex-2 and codex-3 were raised by codex alone.
- **Date:** 2026-12-21
- **Bundle:** `2026-12-21-R126-locked-tree-review-bundle.txt`, SHA-256 `1177aa956775d42bc80a75a5b8d7023be4b22a195709c5608d03f18caa7ae4cf` (the manifest's `bundleSha256`), base `96924abc` (`reviewed/R32`), head `cf22b32a` (the unit branch after R126 was marked done). It held every new file in full and every modified file as a function-context diff: the two changesets, README.md, the conformance registry's `i5.ts` and `release.ts`, `packages/conformance/test/registry-install.test.ts` (from #483, which rides in the range), `scripts/release-pack.ts`, `scripts/release-tree.ts` and their tests. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded by construction. Prompt: `2026-12-21-R126-locked-tree-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project context and performed no external lookups, and that local filesystem access was denied, so it ran nothing. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 and 5 are answered through the four findings; item 3 (fail-open) is not addressed as its own item; item 4 is answered (no language escape found); item 6 (sound mechanisms) and item 7 (framing) are answered.
- **Citations:** line numbers are positions in the bundle's new-side diff, not in the repository, and are treated as hints.

---

BASE: 96924abc
HEAD: cf22b32a
scripts/test/release-tree.test.ts
cfaa34678d2b860fd55ed62d897be63b

I had no prior project context and performed no external lookups. I reviewed the inline bundle. Local filesystem access was denied, so I did not execute tests or independently verify the attachment’s hash.

1. **scripts/release-tree.ts:398 — factually wrong — medium — The resolution check omits declared dependencies.**  
   `optionalDependencies` are never checked. Peers are checked only when a corresponding directory already exists, so a missing *required* peer is silently excluded.

   A concrete construction is a locked package declaring required peer `b`, with no carried `b`: its files can match perfectly and this check passes without attempting resolution. An optional dependency can likewise resolve to a nested bundled copy without this loop detecting it. These constructions require compatible contents already covered by the locked archive; they do **not** let a registry replace an existing archive’s bytes.

   Resolve this by checking optional dependency resolution when present, distinguishing optional peers through `peerDependenciesMeta`, and refusing absent required peers. Add negative fixtures for each. Confidence is high about the omission; the bundle does not establish whether today’s ten packages exercise it.

2. **packages/conformance/src/registry/release.ts:590 — factually wrong — medium — The conformance assertion does not independently establish integrity enforcement.**  
   Delete the digest-mismatch refusal in `verifiedEntry`: this assertion still passes against ordinary registry responses. Its decoys affect the subsequent installation, whereas reference tarballs are fetched separately. The seeded changed-file case still fails because it compares the changed installation against those reference files.

   Consequently, after that mutation, a registry can supply altered archives consistently to packing and checking, and the pack, read-back, and install check accept them. Comparing their `carries` lines also passes: both report the lockfile’s integrity string, rather than independently proving enforcement.

   Introduce a controlled wrong-byte response during reference fetching and require refusal through the production packing/checking path. The existing `verifiedEntry` unit test **does** detect deletion of the digest check; this finding concerns the claimed coverage of the conformance assertion, not the entire test suite.

3. **packages/conformance/src/registry/release.ts:310 — factually wrong — medium — The runtime drive still depends on the checkout.**  
   `FACTORY_POLICY_FILE` points directly into `root/examples/policy.yaml`; roles are also copied from the checkout at line 302. An installed package missing its usable shipped configuration can therefore pass this drive. Checking that a shipped directory is nonempty does not establish that its contents work.

   Configure the host using the installed examples and make the checkout unavailable to the host process. This is a gap in the claimed install-alone proof, not evidence that the installed JavaScript currently imports checkout code.

4. **packages/conformance/test/registry-install.test.ts:10 — factually wrong — low — The test proves argument membership, not retry freshness.**  
   Removing `--prefer-online` from the exported array breaks the test, so it is not wholly tautological. But changing the retry loop to use another argument array leaves the test green, as does any npm behavior under which the flag fails to produce the intended retry.

   Exercise the actual retry path against a registry that initially omits the requested version, advertises cache freshness, and subsequently serves it. Assert the later request and successful installation; demonstrate failure without the flag.

   Separately, the loop retries every nonzero installation result. Persistent authentication, integrity, or lifecycle failures therefore consume all retries regardless of metadata freshness. The flag does not address those failures; preserve their diagnostics and test their treatment.

The strongest mechanism is the integrity-to-extraction connection: `verifiedEntry` hashes the downloaded buffer and writes that same buffer for extraction. Subsequent file comparisons check missing, added, and changed regular files; filesystem errors and unsupported filesystem entries throw. Document selection, missing snapshots, conflicting versions, and unsupported registry references also have explicit refusals. I found no demonstrated registry-only substitution of different bytes that passes the **unchanged** integrity mechanism.

The TypeScript casts do not themselves bypass these runtime comparisons. I found no relevant declaration-merging, augmentation, or generic-erasure escape in the supplied changes.

The adversarial framing is appropriate for registry substitution, but distinguish **locked archive contents** from **independently enumerated packages**: a locked archive can itself contain bundled packages. Also distinguish enforcing a property from testing that its enforcement remains wired. The conformance assertion supplies evidence about the latter; it adds no security boundary of its own.