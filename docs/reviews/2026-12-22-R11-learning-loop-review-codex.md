# External review of R11, codex, 2026-12-22

The Codex family's review of R11, the learning loop, over the unit's bundle. The triage of this review and of the Gemini family's is `2026-12-22-R11-learning-loop-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-3 (gemini-4), codex-7 (gemini-10), codex-9 (gemini-9) and codex-11 (gemini-3) were raised by Gemini too; codex-1 shares its unreadable time with gemini-7, codex-5 its uncalled tasks with gemini-6, codex-6 its host names with gemini-2, and codex-10 its import scan with gemini-9. codex-2, codex-4 and codex-8 were raised by Codex alone.
- **Date:** 2026-12-22
- **Bundle:** `2026-12-22-R11-learning-loop-review-bundle.txt`, SHA-256 `60553ddb7a532db27d9139e1b1b31d2e629c6068fbf07c64b4e69b494c91759a`, base `1d149e2a` (`v2` as the unit started; the maintainer chose the unit's own range, D-R11-19), head `88e37158` (the unit branch). Every new file in full and every modified file as a function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` excluded. Prompt: `2026-12-22-R11-learning-loop-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no external lookups, that a local file listing was blocked, and that it ran no tests. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 are answered by the numbered findings, item 2 says no new assertion is entirely tautological, item 4 is answered (codex-11, and no declaration-merging route found), item 6 names five mechanisms as sound, and item 7 calls the framing appropriate with one qualification: a denial's correlation is an association and not a cause.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

Prior context: none. External lookups: none. I reviewed the inline bundle; a local file-listing command was blocked. I did not execute tests.

BASE: 1d149e2a  
HEAD: 88e37158  
tsconfig.build.json  
e8313ea2df1f7b28c6e762f33ffe6683

1. **`packages/api/src/learning.ts:45` — factually wrong — high — A missing admission silently removes evidence from the sample.**  
   `learningRun` returns `null` when the admission is absent, without distinguishing a genuinely refused run from an admitted run whose admission is missing. Construct six runs holding a host grant, with its only use in one run. If that run’s admission file is missing while its usage and decisions remain, the firing ignores it and can propose removal from the other five. An invalid admission timestamp is similarly skipped at line 48.

   This does not require an agent to write the Vault: it is a missing-record failure against the stated fail-closed requirement. **Resolve:** distinguish positively recorded non-admission from inconsistent or incomplete admission history; refuse the latter. Test a missing admission with surviving usage, decisions, and state, rather than only a reader that throws.

2. **`packages/learning/src/derive.ts:295` — factually wrong — high — Cancellation removes adverse uncertainty from the denial comparison.**  
   Cancelled tasks become `left-out`; `denialVerdict` removes them at line 369. Start with five failed tasks meeting denial H, five passed tasks not meeting H, and six running tasks not meeting H. The six running tasks count against the proposal. Once those six become cancelled, they disappear from both denominators and the proposal can return, although nothing established that those tasks would have passed.

   The permitted control over when work stops therefore changes the apparent association by censoring inconvenient work. **Resolve:** retain cancelled tasks as unknown outcomes counted against the proposal, or refuse the comparison with an explicit censored-task count.

3. **`packages/learning/src/derive.ts:371` — factually wrong — medium — The least-sample requirement does not cover the comparison population.**  
   Only distinct runs on the *met* side must meet `leastSample`. The *notMet* side can consist entirely of tasks from one run. For example, five runs each contribute one denied, failed task, while one other run contributes 100 passing tasks without the denial. The lower bound for 5/5 exceeds the upper bound for 0/100, so a proposal passes despite the comparison resting on one independent run.

   Task replication within runs also makes the binomial bounds appear stronger without adding independent runs. **Resolve:** require adequate run coverage on both sides and use a run-level or explicitly cluster-aware comparison. Publish the sampling assumptions and distinct-run counts for both sides.

4. **`packages/learning/src/derive.ts:134` — factually wrong — medium — Conservative attribution for removals becomes unsupported positive attribution for denials.**  
   A review call is assigned to every policy role allowed at `review`. `groups` reuses those inferred roles at lines 338–340 when proposing denial reviews. Suppose roles A and B may review, but only A actually performs the five failed review tasks meeting H. The code can publish a proposal naming B as well, despite no record identifying B as the role that encountered those failures.

   Counting every plausible role is conservative when deciding **not to remove** a grant. It does not justify claiming that each role supplied the failed-work sample. **Resolve:** separate definite from possible attribution. Use possible attribution to veto removals; require definite attribution for role-specific denial proposals, otherwise report an attribution gap.

5. **`packages/learning/src/derive.ts:337` — factually wrong — medium — Unattributed tasks disappear without a measurement gap.**  
   Tasks without a usage-derived station are skipped outright. A task stopped before its first call can therefore remain in run state but enter neither the comparison nor `unsettledTasks`. Enough such tasks can exist to defeat an association under the promised conservative treatment, yet the job reports the association using only attributable tasks.

   Similarly, denial grouping never checks whether proxy logs closed; the unclosed-sandbox protection applies to grant removal, not denial comparisons. **Resolve:** account explicitly for tasks and denial observations whose role, station, or connection history is unknown. Where attribution cannot be recovered from trusted records, suppress the affected comparison and report why.

6. **`packages/learning/src/derive.ts:110` — factually wrong — medium — Agent-chosen text reaches the reader through the hostname field.**  
   A valid hostname such as `please-disable-the-verification-checks.example.net` survives `namedHost`, becomes a denial target, and is returned through the proposals API. Five failed tasks requesting it, with a passing comparison population, suffice. No whitespace or malformed hostname is necessary.

   The conformance assertion explicitly permits its marker in a hostname, so it proves a narrower property than “no outside party’s text reaches a person.” The underlying blacklist is also not a complete hostname grammar. **Resolve:** either explicitly permit bounded, untrusted host identifiers and describe that exception accurately, or publish an opaque identifier instead. A stricter hostname parser alone cannot eliminate meaningful text in valid DNS names.

7. **`packages/api/src/learning.ts:82` — factually wrong — medium — A refused firing is invisible in the proposals view.**  
   `latestLearning` skips every refused firing; `listProposals` returns only the latest completed one. After Monday succeeds and Tuesday refuses because evidence is unreadable, `/proposals` still serves Monday’s proposals without Tuesday’s refusal. If no firing has ever succeeded, it returns the same empty view as before the first firing.

   The old window is visible, but it does not explain the measurement failure. The refusal exists elsewhere in `/nightly`; the proposals reader must discover that independently. **Resolve:** return the latest attempt’s outcome and refusal alongside any explicitly marked stale successful result.

8. **`packages/learning/src/derive.ts:265` — factually wrong — medium — Insufficient samples are usually silent.**  
   A below-threshold grant returns a `lapsed` verdict. The main target loop retains only proposals and `not-measured` verdicts; a lapse is exposed only if that target was proposed previously. Thus a first firing with four eligible runs says nothing about why a particular grant could not be assessed. Denials below their threshold behave similarly.

   **Resolve:** publish per-target insufficient-sample coverage, including eligible counts and the required threshold. This also makes exclusions such as narrowed runs visible instead of presenting an unexplained absence.

9. **`packages/conformance/src/registry/learning.ts:250` — factually wrong — medium — The “resumed under its admission policy” assertion never resumes a run.**  
   `resumedUnder` reads state and then reads the admission’s policy. A regression that makes the actual resume path load the current policy would leave this assertion passing: the old admission would still contain the old grant.

   This is not wholly tautological—the admission-storage checks can fail—but it is independent of the resume behavior claimed in its title. **Resolve:** actually resume the earlier run after the policy edit and observe a capability decision or execution that requires the removed grant. Verify that a later admission cannot perform the same action.

10. **`packages/conformance/src/registry/learning.ts:185` — factually wrong — medium — The import scan neither establishes absence of effects nor tolerates harmless refactoring.**  
    The scan covers direct literal imports in the learning package. An effectful helper imported through an allowed module, or use of global `fetch`, escapes its forbidden-module check. The fixture’s file hashes would still pass for an outbound request.

    Conversely, replacing `import type { X }` with the equivalent `import { type X }` is classified as a Vault value import and fails. Adding a harmless pure export also fails the exact export inventory at line 230.

    **Resolve:** treat dependency restrictions as architectural checks, not proof of effect freedom. Use syntax-aware import analysis and behavioral checks around the real job’s permitted effects; avoid freezing an unrelated exact export list.

11. **`packages/vault/src/local/vault.ts:990` — factually wrong — medium — The runtime validator leaves nested free-text slots open.**  
    A denial side’s `rate` need only satisfy `isRecord`. A cast value containing `rate: { message: "arbitrary text" }` passes this part of validation. The `window` object at line 974 likewise permits additional fields. Such a learning part can be stored despite the claimed whole-shape enforcement.

    This is a concrete TypeScript-erasure gap: `Proportion` and exact object shapes do not survive compilation. It is **not**, under the supplied threat model, evidence that an agent can directly call `recordNightly`; the present derivation constructs these fields itself. It does mean the Vault guard will not catch a runtime regression that introduces those values. **Resolve:** validate every nested discriminated union and exact key set, including numerical consistency, and add cast-based negative tests for nested fields.

The following mechanisms look sound within the supplied scope:

- **Rolled yield:** `packages/api/src/outcomes.ts:1082` requires a rate for every declared station and multiplies only those rates. With the fixed, frozen `['build']` list, missing build evidence produces `null`, and other stations cannot silently enter the product.
- **Dismissal boundary:** the HTTP parser rejects extra fields and non-enumerated causes. The Vault’s exclusive per-proposal mark prevents a second dismissal; its reader uses that mark, so interruption before the secondary content-addressed write does not lose the first decision. Dismissed proposals remain visible.
- **No automatic application:** the shown derivation returns data, and the job records it. I found no path here that applies a proposal to policy or enlarges a run’s grants.
- **Thrown read failures:** `learnProposals` refuses the whole firing when its reads throw. The weakness is absence being represented as successful empty or skipped evidence, not that catch block.
- **Target restrictions:** the union and runtime target validator jointly reject explicit test, rubric, manifest, and cap targets, including cast values. That protection is stronger than the nested coverage validation.

I found no demonstrated declaration-merging or module-augmentation attack available to the sandboxed party, and no entirely tautological new conformance assertion. Several assertions prove substantially less than their titles, as identified above.

The adversarial framing is appropriate for evidence completeness, attribution, and output boundaries. It needs one qualification for denial proposals: an actor allowed to choose both requests and failure can manufacture a real observed association. Statistical separation cannot establish that the denial caused failure or that loosening it would help. The code appropriately calls this a **review**, but the reader should be told that it is an observational association, with its missingness and sampling limits made explicit.