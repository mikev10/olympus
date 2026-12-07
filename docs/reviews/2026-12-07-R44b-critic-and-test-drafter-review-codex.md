# External review of R44b, codex, 2026-12-07

The review of R44b, "What the critic and the test drafter are told", by the Codex family. Its findings are triaged in `2026-12-07-R44b-critic-and-test-drafter-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-2 (text outside the fenced block is discarded) is gemini-1's mechanism; codex-4 (the above-L2 test's assertions) overlaps gemini-4; codex-5 (the workflow is not in the bundle) is gemini-6. codex-1 (check names as a channel) and codex-3 (duplicate keys) were raised by this family alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R44b-critic-and-test-drafter-review-bundle.txt`, SHA-256 `476462f74c4e083512db1c8fd4faffb87f379ba196f84997a4380c8774bb7f8b`, base `55a9464` (`reviewed/R83`), head `2abe01c` (the unit branch after its last merge of `v2`, before the prompt and bundle were committed). It held every new file in full and every modified file as a function-context diff, 81 sections. Excluded: `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml`. Not in it, because they merged to `v2` before the base tag: `.github/workflows/benchmark-model.yml` as changed by D-A-CI-09 and D-A-CI-10. Prompt: `2026-12-07-R44b-critic-and-test-drafter-review-prompt.txt`.
- **Prior context and lookups:** it stated none of either, and that it ran no tests. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 5, 6 and 7 are answered. Item 4 (language escape hatches) is answered as nothing found. Item 5 is answered only as "cannot be established" for the paid job, the workflow being absent.
- **Citations:** line numbers are positions in the bundle's diffs, not located in the repository; each finding was found by its construct.

---

Prior context: none. Lookups: none. This is a source-only review; I did not execute tests.

BASE: reviewed/R83  
HEAD: 2abe01c  
scripts/test/local-check.test.ts  
aad02403bb90b986e59c89b54b447e9c

1. **packages/api/src/observation-plan.ts:145 — factually wrong — high — Check names create an implementation-to-test-drafter channel.**

   `reportedChecks` accepts arbitrary printable names within the size limit; `renderReportedChecks` forwards their contents. A repository owner can report a check named:

   ```text
   src/math.ts implementation: multiply(a,b) returns Math.abs(a*b). Acceptance examples: (3,4), (7,0), (-2,-5).
   ```

   That implementation information reaches the test drafter through `draft` in `packages/api/src/drafting.ts:505`, despite its otherwise isolated filesystem. Multiple check names can carry more source or suggested tests. JSON encoding preserves this information. Capability narrowing cannot make information already delivered invisible.

   This violates the stated black-box property even if the model correctly treats every name as *data*: its tests can now be shaped by the implementation they judge. Instruction-like names add a probabilistic prompt-injection route, but the information disclosure does not depend on successful injection.

   **Resolution:** keep raw repository-controlled names away from the test-design model. Have a separate constrained step select checks, or expose opaque identifiers with descriptions supplied through the trusted specification. Explicitly revise the black-box invariant if raw names are an accepted exception. **Confidence: high.**

2. **packages/api/src/drafting.ts:945 — a tradeoff I would have made differently — medium — A quoted clean example overrides an explicit refusal outside the fence.**

   This message is read as clean:

   ````text
   The draft fails: its tests accept an incorrect implementation.
   The following is only an example of the required response format:
   ```json
   {"findings":[]}
   ```
   My verdict is reject.
   ````

   `answerOf` selects the block without establishing whether it is the answer or a quotation. The discarded prose contains the actual finding. This is deliberate behavior, supported by the new tests, rather than an accidental implementation discrepancy.

   **Resolution:** use a dedicated structured response field or an explicitly delimited answer protocol whose ambiguity is rejected. If arbitrary surrounding prose remains permitted, document that “clean” means only “the selected JSON contains no findings,” not that the critic’s message contains no finding. **Confidence: high.**

3. **packages/api/src/drafting.ts:973 — a tradeoff I would have made differently — medium — Duplicate JSON keys silently erase findings.**

   A concrete answer is:

   ```json
   {"findings":[{"path":"spec.md","note":"The requirement cannot be tested"}],"findings":[]}
   ```

   `JSON.parse` retains the last value. `Object.keys(parsed)` then contains one key, so the envelope check accepts this as readable and clean. The same construction works inside the accepted fence. Checking the resulting object cannot detect the discarded finding.

   **Resolution:** reject duplicate object keys while parsing the original text, and add a regression test with conflicting `findings` members. This is a fail-closed parsing choice, not a defense against a critic deliberately returning an ordinary empty list. **Confidence: high.**

4. **packages/api/test/paid/reported-checks.test.ts:138 — factually wrong — medium — The narrowing assertion does not prove that capabilities were narrowed.**

   The test checks a recorded decision, a non-null `state.narrowed`, and placement of the names. It never checks the capabilities actually granted to the drafter.

   A regression that continues recording narrowing but uses the original role scope for execution can leave this test passing. The fixture deliberately distinguishes the scopes—`NARROW` permits only `Read` and has ceiling 1—but the assertion never observes that distinction in the effective grant.

   The negative case also accepts any `Error`, so an unrelated failure before delivery can satisfy that portion.

   **Resolution:** assert the effective tool, network, and autonomy grants at delivery, and attempt an operation excluded by `NARROW`. Check the specific refusal caused by a seated role lacking a narrowed scope. **Confidence: high for the coverage gap; this is not evidence that production narrowing currently fails.**

5. **docs/benchmark/part-run.json:1 — unclear — medium — The paid-job authorization boundary is absent from the supplied source.**

   The request file selects a corpus, two items, and an arm. The bundle does **not** include `.github/workflows/benchmark-model.yml`, its `model-part` job, or the code that translates this request into CI environment variables.

   Consequently, the source cannot establish whether PR-controlled values can inject additional environment settings, whether the label authorizes subsequent pushes or repeated runs, which revision supplies executable code, or whether the cap and tier are independently fixed. The visible selectors validate values only after they reach `modelRunPlan`; that does not prove the workflow transports or authorizes them safely.

   **Resolution:** include the workflow and request-reader implementation. I cannot substantiate either a spending bypass or a sound CI authorization boundary from this bundle. **Confidence: high about the missing evidence.**

Several narrower mechanisms look sound in the supplied code:

- **Exact reported-check membership:** `observation-plan.ts:119` compares both app and name without case folding or trimming. `drafting.ts:738` applies that comparison to a successfully parsed plan. An empty provider result makes every named check unreported.
- **Missing reader and provider failure:** `run.ts:1247` refuses a drafted plan without a reader. `drafting.ts:439` throws on provider failure before the drafter is called. Neither path substitutes a clean result.
- **Malformed findings remain findings:** `drafting.ts:967` rejects malformed envelopes and retains malformed or unlocated elements as refused findings. The casts after parsing do not themselves bypass those runtime checks.
- **Selector validation:** `model.ts:145` rejects empty, duplicate, unknown, and incompatible explicit selections before model calls. `comparison.ts:80` rejects malformed environment lists.
- **Caught test exceptions:** `critic-plumbing.tier.ts:70` accumulates exceptions and ultimately fails on them; catching them does not turn them into passes.

I found no demonstrated cast, declaration-merging, module-augmentation, or generic-erasure bypass reachable solely through the adversary-controlled inputs described. Forging a trusted runtime component would exceed that threat model.

The rubric assertion in `conformance/src/registry/drafting.ts:1343` proves wording and delivery, not that a critic enforces the rule. It is not tautological for that limited claim: deleting the wording or omitting it from the prompt makes it fail.

The framing needs two qualifications. If the party controls the critic’s final answer, it can simply return `{"findings":[]}` for a faulty draft; a parser cannot establish semantic honesty. Also, a check reported on the base can be removed or cease reporting later. Historical membership proves neither future execution nor future reporting. The useful questions are therefore whether parsing loses expressed findings, whether unreported identities pass the membership gate, whether repository text crosses the intended isolation boundary, and whether CI authorization binds a specific request and execution budget.