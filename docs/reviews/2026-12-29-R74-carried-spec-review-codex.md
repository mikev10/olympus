# External review of R74, codex, 2026-12-29

The OpenAI family's review of R74 (a run can start from a spec a person already approved) and of the D-TOOLING-48 paid-run hold change that rode in the range. Triage: `2026-12-29-R74-carried-spec-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run (CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** raised by both: the unauthenticated `release --approved` (codex-1, gemini-5), the moved-stack check passing over facts a base no longer derives (codex-2, gemini-8), the held-to-the-lock entry not reaching the inner hash checks (codex-7, gemini-1), the admission record read without a local hash check (codex-8, gemini-6). Codex alone: the byte test refusing equal values (codex-3), the registry's `exists` helper (codex-4), the stale `paid-run-lock` (codex-5), the framing (codex-6).
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R74-carried-spec-review-bundle.txt`, SHA-256 `261f64cb0165498949594dad67646813c470d781e744b657684e48887950a4c6` (the manifest's `bundleSha256`), base `reviewed/R50`, head `be01a2d4` (the unit branch after its lint fix, with v2's D-TOOLING-48 merged in). It held every new file whole and every modified file as a function-context diff, R74's code and tests and the tooling change `scripts/paid-run.ts` with its test and two skill documents; `docs/decisions/` and `docs/plan/STATUS.md` were left out by construction. Prompt: `2026-12-29-R74-carried-spec-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle, not the repository; each was located by its construct during triage.
- **Prior context and lookups:** the reviewer said it used no prior context, that an attempted local file check was blocked by its environment, and that it made no project, author or external lookup. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 (a tautological subcheck), 3, 6 and 7 answered; item 4 answered briefly (the casts give no request-side escape); item 5 not addressed separately. Its findings are unnumbered; the triage numbers them codex-1 to codex-8 in the order written, the registry-coverage subcheck as codex-7 and the closing admission-record note as codex-8.

---

BASE: reviewed/R50  
HEAD: be01a2d4  
scripts/test/paid-run.test.ts  
0f33abfeb518455e10296fd1de468b29

Prior context used: none. Lookups: I attempted a local file check, but the environment blocked it. I used only the complete bundle in the prompt; I made no project, author, or external lookup.

### Findings

- [scripts/paid-run.ts:200](scripts/paid-run.ts) — **factually wrong — high** — Any session that knows the pull request number can run `release --pr <n> --approved "ok"`. The code treats any nonblank words as approval and never verifies who supplied them. That session can release the holder’s token-protected hold, then reserve its own. Resolve this by authenticating the override through a maintainer-controlled channel, or describe it explicitly as an unauthenticated manual override rather than holder-only release.

- [packages/api/src/carried-spec.ts:196](packages/api/src/carried-spec.ts) — **factually wrong — medium** — `stackMovedProblems` accepts a new base when `stackFacts` returns `null` for a fact: it compares only non-null facts, and `NO_STACK_FACTS` is explicitly tested as an empty refusal. A base whose test configuration has become unrecognizable can therefore pass this moved-stack check even though the approved framework, command, or directory can no longer be derived. Other admission checks might refuse a particular manifest, but this check does not fail closed. Refuse an unavailable fact that the approved requirements name. Confidence: high in the check’s behavior; whether a particular such base reaches build depends on the other suite checks.

- [packages/api/src/carried-spec.ts:196](packages/api/src/carried-spec.ts) — **factually wrong — low** — The converse also occurs: unchanged derived facts can be refused because the check compares the SHA-256 of reserialized run-requirements bytes. The unit test deliberately expects a differently formatted JSON part with the same three values to be called moved. Compare the three parsed values for movement; validate the part’s shape separately.

- [packages/conformance/src/registry/carried-spec.ts:92](packages/conformance/src/registry/carried-spec.ts) — **factually wrong — medium** — The registry’s `exists` helper converts *every* `stat` error to “absent.” If checking a refused run’s base fails with an access or I/O error, `leftNothing` can pass while that base remains. Catch only `ENOENT`; let other errors fail the assertion.

- [scripts/paid-run.ts:128](scripts/paid-run.ts) — **a tradeoff I would have made differently — medium** — A process killed after creating `paid-run-lock` leaves it permanently. Even `release --approved` cannot run because it first needs that lock. Likewise, a hold taken before its token reaches stdout needs manual recovery. The code intentionally requires a maintainer to remove a stale lock; make that recovery an explicit, verified operation if unattended progress matters.

- [packages/api/src/run.ts:1520](packages/api/src/run.ts) — **unclear — medium** — The adversarial question is too broad if it means *any* run: the request can supply a spec, and the new run’s spec gate follows policy, which may approve it without a person. The meaningful question for this change is whether a request using `{ from }` is bound to a prior principal-approved lock and its four bytes, and whether it carries any other prior-run data. On the shown path, the lock and draft are hash-checked, carried bytes are overlaid from the Vault, and the new run gets its own policy gate; those mechanisms look sound under the stated trust boundary.

### Registry coverage

No entire entry is tautological, and the shown assertion callbacks throw on unexpected outcomes. There is, however, a **tautological subcheck**: [the changed-draft-record case](packages/conformance/src/registry/carried-spec.ts:300) alters the outer record without updating its ref. The outer hash rejects it before the per-file byte-hash or draft-digest checks run. Removing either inner check would leave that case passing.

| Registry entry | A realistic regression it misses | A harmless change that makes it fail |
|---|---|---|
| [approved bytes](packages/conformance/src/registry/carried-spec.ts:155) | Add an extra earlier-run file to B’s base while retaining the four checked files; the assertion never checks the directory is exhaustive. | Change an unrelated downstream `integrate:1` stop used by the fixture. |
| [no drafter](packages/conformance/src/registry/carried-spec.ts:203) | Send a spec critic request through a newly added seat that the fixed `seats` list does not observe. | Make the spec drafting seat free; the assertion’s `supplied < drafted` control fails although no drafter is called for B. |
| [person-approved lock](packages/conformance/src/registry/carried-spec.ts:247) | Drop the missing-fourth-file refusal; its malformed-draft case adds a fifth file but does not remove one. | Keep refusing for the same reason with a more specific problem code or changed wording. |
| [held to lock](packages/conformance/src/registry/carried-spec.ts:297) | Remove the inner file-hash or `draftDigest` check; its in-place rewrite still fails the outer record hash. | Report a corrupt record with a distinct refusal code while still refusing it. |
| [moved stack](packages/conformance/src/registry/carried-spec.ts:346) | Stop comparing framework or test command; the changed-base case moves only `testDirectory`. | Rename the fixture’s test directory while retaining equivalent test behavior; its control requires literal `tests`. |
| [policy cell](packages/conformance/src/registry/carried-spec.ts:383) | Mishandle a spec gate at another level; it exercises `spec:1` only. | Change an unrelated later integration gate key or fixture policy. |
| [nothing but spec](packages/conformance/src/registry/carried-spec.ts:424) | Carry prior approval metadata or an unmarked summary of prior notes into a seat request; it searches only three literal markers. | Put one marker into the *approved spec itself*; correctly carrying that spec then trips the marker search. |
| [names source](packages/conformance/src/registry/carried-spec.ts:465) | Copy other prior-run fields as well as the checked source metadata; it checks the named fields, drafter usage, and resume, not an allowlist of carried data. | Change the fake integration workflow while preserving source binding; the end-to-end merge requirement fails. |

The casts around parsed Vault records and `RunId` do not themselves provide an evident request-side escape: the carried request is shape-checked, and the lock, draft, and files receive runtime checks. The bundle does not show whether `Vault.read` verifies the **admission** record against `state.admission.hash`; `readCarriedSpec` does not do that comparison locally at [carried-spec.ts:105](packages/api/src/carried-spec.ts). I would inspect that implementation or test an in-place admission-record rewrite before calling this a bypass.