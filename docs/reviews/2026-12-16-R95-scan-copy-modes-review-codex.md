# External review of R95, codex, 2026-12-16

The Codex family's review of R95, how a security scan handles the file modes of the tree it scans. Its triage is `2026-12-16-R95-scan-copy-modes-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 was raised by Gemini too, as the framing point in its item 7 (a file or directory the runtime cannot read stops the copy). codex-2 pairs with gemini-4 (the per-site refusals and "before any sandbox" untested). codex-3 pairs with gemini-2 (every new test skipped as root or on Windows). codex-4 pairs with gemini-5 (exact text matching). None was raised by Codex alone.
- **Date:** 2026-12-16
- **Bundle:** `2026-12-16-R95-scan-copy-modes-review-bundle.txt`, SHA-256 `bfa4aff63f895698ef471f7b4c64b15fcf522844536baf6b339f4159391059e5` (the manifest's `bundleSha256`), base `a99a084c` (`reviewed/R108`), head `be8ee1fd` (the unit branch as shipped: the boundary record, the fix and its tests, and STATUS.md marking R95 done). It held the changeset, `packages/api/src/scan.ts` as a function-context diff, and both test files (one new in full, one as a diff); `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-16-R95-scan-copy-modes-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project context, performed no lookups, and did not execute tests. This is a self-report and not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3 and 6 were answered with findings or assessments; items 4 (language escape hatches) and 5 (configuration) were answered as "none found" in one sentence; item 7 was answered.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository, and were treated as hints and located by construct.

---

BASE: a99a084c  
HEAD: be8ee1fd  
packages/api/test/scan.test.ts  
c7e08a73c0666cf6d1e723c99bfa500d

I have no prior project context and performed no lookups. This review uses only the supplied bundle; I did not execute tests.

1. **packages/api/src/scan.ts:727 — factually wrong — medium — Unreadable workspace entries can still produce a raw exception instead of a refusal.**  
   Under a non-root runtime, create a regular file containing a secret and set its mode to `000`. Copying it requires reading it, so `copyScanned` can fail before `ownDirectories` runs. The new catch converts only `CopyRefused`; an ordinary copying `EACCES` escapes. Making directories writable afterward cannot fix this.

   This is a refusal-contract gap, not evidence of a clean-result bypass, and appears to predate this patch. **Resolve:** translate workspace-caused copy/read failures into path-specific refusals and test an unreadable file and an inaccessible directory. Confidence is medium because `copyScanned`’s implementation is omitted; check whether it already translates these errors.

2. **packages/api/test/scan-copy-refused.test.ts:68; packages/api/test/scan.test.ts:604 — factually wrong — medium — The tests do not establish refusal behavior for failed copy mutations.**  
   Remove `changing` from the configuration rename, link-text write, hidden-file move, and window write: all four new tests can still pass. The successful scan exercises mutations that succeed after directory permissions are repaired; the refusal test injects failure only into `chmod`. Consequently, a later failed mutation could throw raw while this suite remains green.

   **Resolve:** inject failures into the actual rename and write paths and assert a refusal naming the affected path, plus scratch removal. The first test also promises “before any sandbox” without asserting sandbox invocation count; add that assertion.

3. **packages/api/test/scan-copy-refused.test.ts:38,68,81; packages/api/test/scan.test.ts:597 — factually wrong — medium — Every new assertion disappears on root or Windows runs.**  
   A root-based CI job can delete directory normalization and refusal conversion without these tests detecting it. Root genuinely prevents ordinary permission-denial reproduction, but the injected `chmod` and `rm` failures do not depend on kernel permission enforcement.

   **Resolve:** run the injected-failure tests independently of the mode gate, and require a non-root POSIX job for the real permission tests. The bundle provides no evidence that such a job is enforced. A skipped test is missing evidence, not a demonstrated runtime pass.

4. **packages/api/test/scan-copy-refused.test.ts:75 — a tradeoff I would have made differently — low — Exact prose matching makes harmless diagnostic improvements fail.**  
   Adding an operation name or clearer explanation to the refusal breaks this assertion even if the path, error code, refusal classification, and host-path protection remain correct. That creates avoidable pressure to weaken the test.

   **Resolve:** assert those properties separately, preferably through structured refusal fields; keep exact text matching only if the wording is an intentional public contract.

The mechanisms I assess as sound within the stated boundary are:

- `changing` awaits the operation and converts its rejection; `scanTree` handles that specific error as a refusal.
- The directory walk descends only through directory entries, so ordinary copied symlinks are not traversed. Its pathname-based operations are not intrinsically race-proof, but the supplied threat model does not give the attacker a way to replace entries inside the runtime-owned copy. A workspace symlink alone does not establish that race.
- Cleanup retries after repairing directory modes and reports persistent failure. A cleanup exception overrides a pending success, so this path does not silently return clean.

I found no demonstrated outside-copy mutation, clean-result bypass, tautological assertion, TypeScript escape hatch, or configuration bypass in the shown changes. Several relevant helpers are omitted, so that conclusion is limited to the supplied code.

The framing is mostly appropriate. Two distinctions matter: raw exceptions violate the requested refusal behavior but do not inherently yield a pass; and genuinely unremovable scratch is explicitly specified here to throw. For this unit, the strongest question is whether every workspace-induced permission failure becomes an attributable refusal, with cleanup attempted and its failure surfaced. The current tests establish only part of that property.