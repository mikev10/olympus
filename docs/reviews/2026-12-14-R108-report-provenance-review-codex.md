# External review of R108, codex, 2026-12-14

The Codex family's adversarial review of R108 (a registry report is evidence
that the change it judges did not write), from the prompt and bundle below.
The reply follows the line, as the runner wrote it. Triage:
`2026-12-14-R108-report-provenance-triage.md`.

## Source

- **Reviewer:** gpt-6-astra (the manifest's `modelReported`, from Codex's
  rollout log). Family: codex. A headless `codex exec` run under a read-only
  sandbox, with recorded approval policy `never`, in an empty scratch working
  directory and a scratch config home holding only `auth.json`, with an
  environment of `CODEX_HOME` alone; the pre-run listing of both is the
  manifest's `cleanRoom`. Outcome `counted`: 67,430 input tokens against a
  floor of 40,938, and all four bundle markers echoed.
- **Cross-family agreement:** gemini raised codex-2 (gemini-1), codex-3 and
  codex-6 (gemini-5), and codex-5 (gemini-2). Codex alone raised codex-1 and
  codex-4.
- **Date:** 2026-12-14
- **Bundle:** `2026-12-14-R108-report-provenance-review-bundle.txt`, SHA-256
  `3093537d3de273d6ce4f3305d499852bc9a5d2e88a7f655acfb271e5eb977141`, base
  `9a6d66e7` (`reviewed/R109`), head `f92adc45` (the unit's last code commit
  before review). Every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/`
  and `pnpm-lock.yaml` excluded. Prompt:
  `2026-12-14-R108-report-provenance-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and consulted GitHub's official workflow-job API documentation, not the
  project or its author, and that local command execution was blocked. A
  self-report, not independently verifiable.
- **Coverage, and any gap:** all seven items answered: findings for 1, 3
  and 5; item 2 answered that the provenance fixtures are not tautological;
  item 4 found no bypass through declaration merging, generic erasure, or
  type predicates and named the `as JobRecords` cast; item 6 lists the
  sound mechanisms; item 7 accepts the framing and narrows it.
- **Citations:** line numbers are positions in the bundle's new-side diff
  hunks, not the repository; each finding was located by its construct.

---

BASE: 9a6d66e7  
HEAD: f92adc45  
packages/conformance/test/registry.test.ts  
0d813fbe3248771fc8b2aabaadc6a2ca

I had no prior project context. I reviewed the inline bundle and consulted only GitHub’s official workflow-job API documentation, not the project or author. Local command execution was blocked, so I did not run tests or independently verify the attachment’s SHA-256.

1. **packages/conformance/src/kit/provenance.ts:170 — factually wrong — high — Authenticating the producing job does not establish assertion execution.**

   In the expected producer job, change the package’s test command to write a fabricated report and exit successfully. Populate the registered IDs, titles, modules, current hashes, and current `producedBy`. The protected workflow’s subsequent recording step hashes that fabricated file and uploads it.

   All checks pass: the expected job completed, the named step succeeded, both digest bindings match, and reconciliation sees passing tests against matching hashes. No assertion need execute. A process with the stipulated runner access can do the equivalent for a protected shard reporter by modifying its local files or output.

   This limitation is acknowledged by `OWN_WORD`, but the summary still counts these entries as having run and passed. It violates the stated invariant that an agent cannot be judged by an artifact it can write.

   **Resolution:** run the assertion harness and collect results outside the change’s writable execution boundary, with application code isolated beneath it. Otherwise narrow the advertised property to authenticated job attribution. **Confidence: high.**

2. **packages/conformance/src/kit/reconcile.ts:271 — factually wrong — high — A shard can impersonate another shard’s entry by changing its reported module.**

   The assignment check validates `c.test.module`, which the report supplies. It never establishes which protected entry file actually owns `assertion.id`.

   Concrete construction: shard-1 reports an assertion registered by `I3.test.ts`, using its exact ID and title, but sets `module: "test/registry/I4.test.ts"`, a shard-1 file. Omit that ID from shard-4’s report so there is no duplicate carrier. With matching hashes and valid shard-1 provenance, reconciliation accepts it.

   The existing negative fixture retains the other shard’s truthful module name. It therefore misses the bypass.

   **Resolution:** derive an authoritative ID-to-entry-file mapping from protected registry definitions, compare the reported module against it, and enforce shard ownership against that authoritative file. Add the relabelled-module negative case. **Confidence: high.**

3. **packages/conformance/src/registry/evaluation.ts:249 — factually wrong — medium — The records-script import check ignores computed imports inside functions.**

   `loadsOf()` reports a nonliteral `import()` only when `runsAtLoad()` considers it load-time code. `recordsScriptProblems()` reuses that weaker analysis despite promising to check imports “at load or later.”

   For example:

   ```ts
   async function loadApplication(path: string) {
     return import(path);
   }
   await loadApplication('../../../api/src/index.ts');
   ```

   The import inside the function contributes neither a literal load nor an unreadable-load problem. The records-script check passes while the script loads application code.

   This requires a protected-file change, so it is a defective regression guard rather than an attack available through the current application-only permissions.

   **Resolution:** reject every nonliteral dynamic import in the records script, irrespective of syntactic nesting. Add this fixture. **Confidence: high.**

4. **packages/conformance/src/kit/provenance.ts:337 — factually wrong — medium — The producer-workflow check accepts a named step that performs no assertions.**

   `producerWorkflowProblems()` checks that a step with the expected name exists and that some run line starts with the recording-command prefix. Replace a producer step’s command with `true`, retaining its name and the recording step: this check still passes. Given a fabricated report, the API also records a successful step with the expected name.

   Thus the new check does not protect against removal of the command that actually invokes the suite. Its negative fixtures exercise digest mismatch and skipped-step rejection, not this configuration failure.

   **Resolution:** validate the producing step’s executable command and relevant configuration, and mutation-test replacing that command with `true`. This improves drift detection; it cannot resolve finding 1’s runner-control problem. **Confidence: high.**

5. **packages/conformance/src/kit/job-records.ts:256 — a tradeoff I would have made differently — medium — An otherwise reusable cache becomes unusable when its producer records disappear, without triggering a fresh suite run.**

   Consider an unchanged tree whose cached report remains available after its producing workflow run is deleted. The paid job sees a cache hit and skips execution. The records script then requests the deleted producer run; its HTTP error aborts collection before writing the records file. The evaluation refuses reports, including unrelated valid ones.

   Re-running repeats the cache hit and refusal. The workflow provides no automatic path from “cached report lacks retrievable provenance” to “run the suite again.”

   **Resolution:** validate cached provenance before deciding to skip execution, treating unavailable provenance as a cache miss. Keep final evaluation fail-closed, and provide a supported cache-refresh path. **Confidence: high for this construction; occurrence depends on run/cache retention practices.**

6. **packages/conformance/src/registry/evaluation.ts:410 — factually wrong — low — The supposedly exact permissions check accepts missing permissions.**

   The loop checks only permissions present in the parsed map. Removing `checks: read`, or the entire job-level permissions block, produces no permissions problem. The check therefore passes despite losing an explicitly required permission or inheriting permissions it never examines.

   **Resolution:** compare the complete permission map against `PERMISSIONS`, including missing keys. Test deletion as well as addition and escalation. **Confidence: high.**

The following mechanisms are sound within narrower boundaries:

- Digest comparison rejects substitution of bytes the expected job never recorded, assuming the records file remains evaluator-controlled.
- Requiring both current hand-over and original producer records prevents a cache-consuming job from laundering an otherwise unbound report merely by hashing it.
- Missing records, absent producers, skipped producing steps, malformed reports, and digest conflicts lead to refusal or exceptions—not acceptance.
- The provenance fixtures are meaningful tests of those predicates, not tautologies. Their coverage does not establish the stronger execution claim or all integration wiring.

I found no demonstrated acceptance bypass specifically using declaration merging, generic erasure, or type predicates. The `as JobRecords` cast validates little beyond the outer shape, but the stated evaluator isolation makes direct attacker control of that file unavailable; malformed nested data can throw, rather than establish a pass.

The adversarial framing is appropriate. The essential distinction is **who authenticated these bytes versus whether the assertions executed**. This change improves the former, incompletely enforces shard ownership, and cannot establish the latter under the supplied runner-control assumptions.