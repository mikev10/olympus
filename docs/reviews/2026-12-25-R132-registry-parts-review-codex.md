# External review of R132, codex, 2026-12-26

R132, an invariant's registry entries run from more than one file. The findings are triaged in `2026-12-25-R132-registry-parts-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. This is the second run: the first, on 2026-12-25, exited 1 after three seconds with no reply (`FAILED`; its records are the `attempt-1` files).
- **Cross-family agreement:** gemini also raised the third finding (gemini-1). Its second, which leaves the claims file untried, meets gemini-2's second part. Codex alone raised the first as a finding.
- **Date:** 2026-12-26
- **Bundle:** `2026-12-25-R132-registry-parts-review-bundle.txt`, SHA-256 `de7ecaaedff23c36e965b5aab461e86b350ead06ec4789a6f685b05512b559eb` (the manifest's `bundleSha256`), base `0ce28755` (`reviewed/R11`), head `d1a8896c` (the unit's tip before the review). It held the unit's twelve changed files outside `docs/decisions/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-25-R132-registry-parts-review-prompt.txt`.
- **Prior context and lookups:** it says none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** the reply does not number its answers. Items 1, 5 and 7 are answered through the findings, and 2, 3, 4 and 6 in its closing paragraphs. Item 7 is answered inside the first finding: the question is right, and file and shard checks alone cannot answer it.
- **Citations:** the findings carry no numbers; the triage numbers them in the order given. Line numbers are positions in the bundle's diffs and were treated as hints.

---

BASE: 0ce28755  
HEAD: d1a8896c  
packages/conformance/test/registry/entries.ts  
bd9e682f6fa814a9972c806de9a65e5c

Prior context: none used. Lookups: none; I reviewed only the supplied bundle.

- [packages/conformance/src/kit/reconcile.ts:385](packages/conformance/src/kit/reconcile.ts:385) — **factually wrong** — **high** — Under the stated threat model, a shard can write a report with an assigned file, the exact registered title, `passed`, and the current tree hash without executing the assertion. The reconciler checks those reported fields and accepts them; binding the report to its GitHub job does not establish that its contents are true. Resolving this requires a trusted source of execution evidence or a narrower claim: reconciliation proves consistency of reports, not execution against a party that controls them. The adversarial question is therefore right to ask about forged evidence, but cannot be answered by file and shard checks alone.

- [packages/conformance/src/registry/report-binding.ts:133](packages/conformance/src/registry/report-binding.ts:133) — **factually wrong** — **medium** — The widened I8 check samples one pair of different invariants and one pair of parts. A plausible reconciler regression that exempts `claims.test.ts` from the assignment check would leave every sampled refusal passing, while a different shard could claim a capability entry from that file. Resolve by exercising every assigned file, including claims, against every disallowed shard, with the expected file named in the forged report.

- [packages/conformance/src/registry/report-binding.ts:135](packages/conformance/src/registry/report-binding.ts:135) — **a tradeoff I would have made differently** — **low** — Moving all parts of a split invariant onto one shard would preserve the stated file assignment property, yet `within` becomes absent and I8 throws. That makes weakening the check an attractive response to a harmless repack. Resolve by requiring a cross-shard part pair only when the workflow actually places parts across shards; test canonical file matching separately.

Within the shown mechanism, [the part filter](packages/conformance/test/registry/entries.ts:53) selects assertions by the registry’s computed file, and [the reconciler](packages/conformance/src/kit/reconcile.ts:313) refuses duplicate IDs before checking file and shard. An absent ID is refused, and a report cannot change its credited file merely by changing `module`. These checks are sound **as checks on report contents**, assuming the final evaluation uses the shown reconciler and workflow assignment.

I found no check that passes regardless of the code under test, and no shown missing-file, empty-result, skipped-test, or thrown-exception path that yields a pass. The synthetic I8 IDs adapt to `entryFileOf`, which limits coverage but is not a tautology. I found no cast, `any`, `unknown`, declaration merging, module augmentation, generic erasure, or type predicate creating a bypass in the changed code.