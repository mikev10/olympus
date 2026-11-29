# External review of R78, codex, 2026-11-28

A review of R78, which splits the conformance registry's own entries across CI runners behind shard reports and gives each report-writing suite a job of its own. The triage is `2026-11-28-R78-registry-shards-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised two of these six too: codex-1 (application setup code runs in the evaluating process; gemini-1) and codex-3 (the workspace hash leaves out root files; gemini-3). codex-2, codex-4, codex-5, and codex-6 were raised by codex alone.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R78-registry-shards-review-bundle.txt`, SHA-256 `cdf59a10da14802da8eca0e37b29ebd353602bd8e05a6b3f407e68571f389bad`, base `d160cc7` (`reviewed/R60`), head `f8c64a2` (the unit branch after the unlabelled run was recorded). It held every new file in full and every modified file as a function-context diff, 28 sections. `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-28-R78-registry-shards-review-prompt.txt`.
- **Prior context and lookups:** it stated no prior project context and no external lookups, and that it ran no tests. A self-report, not independently verifiable.
- **Coverage, and any gap:** the reply is not laid out under the prompt's seven items. Items 1, 3, and 5 are answered by the six findings; item 2 by one sentence on the empty-group test; item 4 by a sentence saying it found no language escape hatch; items 6 and 7 by the closing three paragraphs.
- **Citations:** line numbers refer to the bundle's diffs, not located in the repository; each finding was checked against the construct it names.

---

BASE: reviewed/R60  
HEAD: f8c64a2  
scripts/test/local-check.test.ts  
0624bbc0fb9a92f4f8f4558e04047547

No prior project context. No external lookups. This is a source-only review of the inline bundle; I did not run tests.

1. **`packages/conformance/vitest.config.ts:14`, `packages/conformance/src/kit/reconcile.ts:216` — factually wrong — high — Application-owned setup can rewrite the evidence before reconciliation.**

   Both registry configurations execute `../sandbox/test/sweep-setup.ts`. Under the stated permissions, that is editable application test code, running in Vitest’s host process—not code inside the trusted runtime.

   Concrete construction: change that setup to read downloaded shard reports and replace a target entry’s failed/skipped state with `passed`. Preserve its ID, title, and hashes. The registry’s own setup executes before `registry.test.ts` evaluates those reports. All reconciliation conditions now hold, and the summary counts the entry as live despite its failure. This modifies generated evidence, not protected conformance source.

   A failed shard still makes the required gate fail; this construction specifically defeats the independently requested **summary** property.

   **Resolution:** protect all executable setup used by the verifier and isolate report production and verification from application-controlled filesystem writes. A matching content hash authenticates neither the report’s author nor its claimed execution.

2. **`.github/workflows/ci.yml:275–279` — a tradeoff I would have made differently — high — A paid authorization exposes the credential to editable test code.**

   The credential is supplied to the entire package test command. An added test can read `process.env.ANTHROPIC_API_KEY`. For example, it can register a synchronous process-exit handler that adds the value to `run.json` after the reporter writes it; subsequent cache and artifact steps preserve that file. The same issue applies to the other paid commands.

   This requires a secret-bearing, authorized paid run. I found no source-supported way to make an ordinary unlabelled invocation receive the secret directly. The important distinction is that approving a paid run also trusts the PR’s test code with the raw credential; the workflow does not separate those permissions.

   **Resolution:** either explicitly accept that trust grant or put the credential behind a trusted service that mediates model calls and enforces spending. Merely moving the environment variable to a narrower step does not isolate code executed by that step.

3. **`packages/conformance/src/kit/run-report.ts:131` — factually wrong — medium — The workspace hash omits root execution inputs.**

   `workspaceTreeHash()` hashes package roots only. It does not include the root lockfile, shared compiler configuration, or other root inputs. Unlike `packageTreeHash()`, it never obtains roots through `executionInputs()`.

   Concrete construction: run the entries locally, change only `tsconfig.base.json` or `pnpm-lock.yaml`, then run the registry meta-test directly. The shard hash remains equal, so previous results count against the changed workspace. A shared compiler-option change can alter a type assertion’s outcome without changing any package file.

   This establishes stale local acceptance; it does not, by itself, demonstrate cross-checkout artifact substitution in CI.

   **Resolution:** include shared execution inputs and the repository files inspected by assertions, with tests showing that changes invalidate reports.

4. **`.github/workflows/ci.yml:291–301` — factually wrong — medium — Cache recovery can permanently omit the merge artifact and cause another paid run.**

   Concrete sequence:

   - A labelled PR’s paid suite succeeds and its cache save completes.
   - Cancel the job before the merge-artifact upload.
   - Re-run it. The cache hits, so the paid suite is skipped—but the merge-artifact upload is also skipped because it requires a cache miss.
   - The ordinary registry handoff can succeed and the PR can become green.
   - Merge with no other matching artifact available. The push cannot access the PR cache; artifact lookup finds nothing, so the paid suite runs again.

   The successful paid execution was recoverable, but the recovered run never repaired its missing merge handoff. The same conditional pattern appears in all three paid jobs.

   **Resolution:** publish the merge artifact whenever an eligible PR has a usable report, including cache hits. Make repeated uploads safe.

5. **`packages/conformance/src/kit/registry.ts:215`, `packages/conformance/test/kit/shard-report.test.ts:127` — factually wrong — medium — Execution reconciliation remains opt-in for the evaluation API.**

   `evaluateRegistry(registry)` counts local assertions as live without executing them or reading reports. Consequently, `formatReport(evaluateRegistry(registry))` can print asserted invariants even when every local `run()` would throw. The added test deliberately confirms that behavior.

   The protected CI meta-test supplies the reconciler, so this is **not** a demonstrated bypass of that job. It is a fail-open API and summary path. Calling this evaluation from inside an assertion does not prove the other assertions ran.

   **Resolution:** default execution evaluation to real reconciliation. Give structural-only inspection a separate API whose output does not describe unexecuted assertions as live.

6. **`scripts/local-check.ts:147–148` — factually wrong — medium — Any failure of `I8.registry-complete` can be excused by an unrelated missing paid report.**

   The classifier discards that entry’s `test-failed` shard problem without retaining its actual failure reason.

   Concrete construction: `I8.registry-complete` throws an unrelated exception, while a paid report is unavailable. The later evaluation reports the paid reconciliation problem and the failed aggregate’s shard problem. `classify()` removes both from `unexplained` and excuses the aggregate failures because a paid entry is `notRunHere`. The local checker can therefore succeed despite the unrelated exception.

   This affects the local acceptance script; CI does not use this exception classification.

   **Resolution:** preserve structured failure causes and excuse only the specific paid-report refusals. A generic failed aggregate is insufficient evidence that its failure was expected.

The **reconciliation predicates themselves are sound for trustworthy reports**: missing carriers, duplicate carriers—including duplicates within one report—wrong versions/packages, hash mismatches, changed endpoint hashes, non-passing states, and wrong titles are refused. Malformed report files throw rather than become passes. The reporter’s result cast defaults an absent result to `pending`; it does not manufacture success.

The **required gate’s explicit dependency checks** also reject failed, cancelled, and skipped dependencies. Tolerating artifact-download errors is reasonable when the subsequent verifier reliably refuses missing evidence. I found no independent cast, declaration-merging, generic-erasure, or type-predicate bypass in the supplied changes. The empty-group test in `entries.ts:35` is tautological, but carries no assertion ID and does not itself establish coverage.

The adversarial framing is appropriate, but its central question should be **who controls the producer, storage, and consumer of execution evidence**. These reports are useful consistency records; they are not attestations against application-controlled host test code. Likewise, step-scoped credentials reduce accidental exposure but do not protect secrets from tests deliberately executed in that step.