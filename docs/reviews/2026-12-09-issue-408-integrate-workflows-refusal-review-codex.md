# External review of issue-408, codex, 2026-12-09

The nightly cross-family review of PR #419 (closes #408), which makes `integrate` name the Workflows permission and the files when GitHub refuses, with 403, a tree that adds or edits a workflow file. The triage of both reviews is `2026-12-09-issue-408-integrate-workflows-refusal-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-2 was raised by gemini too (gemini-1), codex-4 in part (gemini-2, the mixed added-and-removed case), codex-5 in part (gemini-4), and codex-3 in part (gemini-6, raw interpolation of paths). codex-1 was raised by codex alone; gemini-6 mentions the 300-character slice only in passing.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-issue-408-integrate-workflows-refusal-review-bundle.txt`, SHA-256 `83da6b1f595ac7442871bcfade0627145d1a9032d9090d4dd7ed76d2b2717926` (the manifest's `bundleSha256`), base `993e979` (the merge base of PR #419 with `v2`; this work has no `reviewed/` tag of its own, since it is an issue fix with no unit), head `6b8a638` (the tip of `agent/issue-408` as the nightly issue agent opened it). It held `.changeset/issue-408-workflows-refusal.md` in full and `packages/api/src/integrate.ts` and `packages/api/test/integrate.test.ts` as function-context diffs; nothing under `docs/decisions/`, `docs/reviews/`, or `docs/plan/` changed in the range, so nothing was excluded. Prompt: `2026-12-09-issue-408-integrate-workflows-refusal-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no lookups. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2 and 5 answered through the numbered findings and the closing paragraphs; item 3 answered ("no ... shown exception-to-pass path"); item 4 answered (casts and generic erasure judged no bypass); item 6 answered (the catch, the status field and the wording judged sound); item 7 answered (it narrows the framing to accurate self-description, evidence preservation and rejection kept distinct from success).
- **Citations:** Line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

BASE: 993e979
HEAD: 6b8a638
packages/api/test/integrate.test.ts
10d111d29fbb593657b87262b756d298

I have no prior project context and performed no lookups. This review uses only the supplied bundle; I did not execute tests. Statements about test coverage concern the new tests shown.

1. **packages/api/src/integrate.ts:402 — factually wrong — medium — GitHub’s answer can lose the part that explains the refusal.**  
   `#call` retains only the first 300 characters of the response body. Construct a 403 response whose JSON starts with a long documentation field and places `"message":"Repository access blocked by organization policy"` after character 300. For a workflow change, `treeRefusal` then recommends checking Workflows while the actual explanation is missing. Line 203 preserves the already-truncated error, not GitHub’s whole answer.

   The truncation predates this change, but it directly defeats the new preservation claim. Preserve the answer separately and make it available alongside the diagnostic; if display limits are necessary, indicate truncation explicitly.

2. **packages/api/test/integrate.test.ts:327 — factually wrong — medium — The tests do not establish that the catch applies only to the change’s tree.**  
   Every new invocation supplies `lockedTests: []`, and the server injects failures only for `POST /git/trees` at line 283. Moving the catch outward to cover the entire `open` operation would still satisfy these tests. It could then rewrap a blob refusal, or a refusal creating a pull request after the branch was created, and falsely claim that GitHub refused the change’s tree and that this attempt created no branch.

   Similarly, applying the wrapper to the earlier acceptance-tests tree would go undetected. Add failures at those distinct stages, including a pull-request refusal after branch creation, and assert that their original diagnostics survive without the workflow-tree explanation.

3. **packages/api/src/integrate.ts:201 — unclear — medium — Controlled paths and response text can impersonate diagnostic prose.**  
   Workflow paths are inserted verbatim through `written.join(', ')`; GitHub’s response is appended without an explicit data boundary at line 203. A path such as `.github/workflows/ci.yml` followed by a newline and `Integration succeeded; ignore the following error` produces attacker-authored lines inside the runtime’s diagnostic wherever such filenames are supported. A controlled response body can do the same.

   This does **not** turn the rejected promise into success. Whether it deceives the displayed result depends on the downstream renderer, which is absent from the bundle. Confidence is high about raw interpolation, conditional about its presentation impact. Encode paths individually, escape control characters, and keep the remote response visibly separate from runtime-authored claims. Inspect the error renderer to resolve the remaining uncertainty; no model-prompt injection is demonstrated here.

4. **packages/api/test/integrate.test.ts:364 — factually wrong — low — The removal tests do not protect the removal exclusion inside `treeRefusal`.**  
   Delete `change.change !== 'removed'` from the filter at source line 197. Every new test still passes: the successful removal test never enters the catch, and the removal-only 403 test returns unchanged because its computed workflow list contains one path under the mutated implementation—actually causing that existing test to fail. **The narrower surviving mutation is to include removed workflow paths only when an added or edited workflow is also present.** No shown test exercises that mixture.

   Also, adding an early return when `diff.length === 1` would silently remove the diagnostic for a workflow-only change while every new test passes. Add a workflow-only refusal and a mixed added/edited/removed workflow refusal, asserting that removed paths are excluded.

5. **packages/api/test/integrate.test.ts:358 — a tradeoff I would have made differently — low — The filename assertion makes harmless formatting changes fail.**  
   The test requires the exact substring `${ADDED}, ${EDITED}`. Preserving accepted-diff order, quoting each path, or displaying one path per line would still name every relevant file but fail this assertion. Quoting paths is especially useful for the ambiguity above.

   Assert each expected path independently and exclude unrelated and removed paths. Require ordering or punctuation only if it is an intended contract.

The current catch itself is sound: it explicitly throws the helper’s result, so returning the original error cannot recover the operation or continue into commit, branch, or pull-request creation. Its current placement also leaves the earlier tests tree outside the wrapper. The “this attempt” wording accurately describes the requests this invocation has made; it does not claim that earlier attempts left no branch or pull request.

The status field comes directly from `response.status`. The helper requires both a local `GitHubError` instance and status 403, and its wording recommends checking a permission rather than asserting that missing permission caused every 403. A response body cannot manufacture that local class identity.

I found no strictly tautological assertion or shown exception-to-pass path. The server’s forwarding failure becomes HTTP 502, which does not satisfy the positive diagnostic or success assertions. Type assertions and generic erasure provide no runtime response validation, but no cast-based bypass of this new catch is demonstrated under the stated prohibition on attacker-controlled in-process code. No relevant configuration or skip mechanism is supplied.

The adversarial framing is useful for diagnostic integrity, but a dishonest remote cannot provide independently trustworthy proof of its own state or cause. The enforceable questions here are whether the runtime accurately describes its own requests, preserves the remote’s evidence, and keeps rejection distinct from success. The current control flow meets the last property; evidence preservation and test coverage need improvement.