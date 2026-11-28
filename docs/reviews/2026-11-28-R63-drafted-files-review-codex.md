# External review of R63, codex, 2026-11-28

An external review of R63 (a run's locked artifacts held and verified in its
own base and never written into the working copy, and drafted acceptance tests
pushed with the change as a commit of their own), as the runner wrote it. What
was done about each finding is in `2026-11-28-R63-drafted-files-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded
  approval policy `never`, in an empty scratch working directory and a scratch
  config home holding only `auth.json`, with an environment of `CODEX_HOME`
  alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 was raised by Gemini too, as gemini-1:
  the collision check in `lockApproved` ran after the draft lock was recorded.
  codex-2 was raised by Codex alone.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R63-drafted-files-review-bundle.txt`, SHA-256
  `381e8ac8bc9bfbcac9a6bf36e3aaef5c8f0f1b36a4599090a3f45f84ef62b848`, base
  `reviewed/R60`, head `db37bd1` (the unit branch after `v2` was merged into
  it, before any review fix). It held every changed file outside
  `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml`: new
  files in full, modified files as diffs with each changed function whole.
  Prompt: `2026-11-28-R63-drafted-files-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context and performed no external lookups, and that it could not read the
  local filesystem. That is its own report and cannot be checked.
- **Coverage, and any gap:** items 1 and 2 were answered with a finding each.
  Item 4 was answered (no actionable escape hatch), item 6 (four mechanisms
  judged sound, and one it said the bundle did not let it judge: whether
  `contains` and `artifactRoot` treat symlink and junction aliases), and item
  7 (the framing fits, with a question it would add). Items 3 and 5 were not
  answered under their own numbers.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  to the repository, and were treated as hints to the function named.

BASE: reviewed/R60  
HEAD: db37bd1  
packages/vault/test/local.test.ts  
9134e0dd1fb91a59c22a609c7ae4d45c

I had no prior project context and performed no external lookups. I reviewed the inline bundle. Local filesystem access was rejected, so I did not verify its SHA-256 or run tests.

I found no demonstrated end-to-end merge bypass under the stated attacker permissions. Two issues merit attention:

1. **packages/api/src/drafting.ts:1189 — unclear — medium — Recovery bypasses the normal collision refusal.**  
   `lockApproved` commits the draft-lock reference before checking whether an unlocked destination already contains different bytes. Stop after that commit. On resume, `settleBase` overwrites every draft destination absent from the lock manifest, without the collision check. The later check now sees the approved bytes and succeeds.

   The concrete construction is an approved test draft targeting an existing, not-yet-locked base file with different bytes. Normal execution refuses it; interrupted execution replaces it. This does **not** establish modification of an already-locked file: those paths are excluded. Nor does it establish a merge bypass: a changed tracked base file should subsequently fail `baseMismatches`.

   **Resolution:** Validate collisions before committing the recovery record, and define recovery so it can distinguish an authorized incomplete write from a pre-existing conflicting file. Add an interruption test using a conflicting destination. Confidence is high about the recovery discrepancy; whether draft collection permits this construction requires inspecting its omitted path/collision validation.

2. **packages/conformance/src/registry/decisions.ts:999 — factually wrong — medium — The approval fail-closed assertion can pass without exercising the refused decision write.**  
   The approval scenario converts **any** exception into `{ ok: false, error }`, then checks only that approval failed and grants remain empty. An unrelated exception in `loadLine`, admission loading, or workspace resolution satisfies both assertions. Consequently, this scenario can remain green even when it never reaches the capability it claims to test.

   **Resolution:** Count calls to the refusing `recordDecision`, require the expected call, and require the exact injected exception. The preceding line scenario already checks that a decision write was attempted. This is a test false positive, not evidence that production grants approval after an exception.

Several mechanisms are sound within the supplied code and trust boundary:

- **Checkout isolation:** `lockApproved` writes to the base; `readText` and `loadLine` read that base. The changed paths show no remaining direct draft write to `run.repo`. See `drafting.ts:1049`, `line.ts:920`, and `run.ts:1749`.
- **Preserving existing locks during recovery:** `settleBase` excludes paths already in the manifest. It therefore does not repair a changed locked file before verification. `resumeRun` subsequently checks locks and routes discovered changes into the line’s tamper handling. See `drafting.ts:1181` and `run.ts:1858`.
- **Tests shipping:** `GitHubIntegrator.open` checks every supplied locked test for presence, regular-file status, SHA-256 equality, and exact-path overlap with the accepted diff before remote writes. It retains those checked bytes for upload. See `integrate.ts:207`. The shipping assertions exercise actual commit contents and parent relationships; they are not tautologies.
- **Runtime provenance:** `draftedTests` derives hashes from the trusted Vault and throws when a named test lacks a lock entry. See `line.ts:1468`.

The supplied material does not establish the full physical-directory separation guarantee. `LocalVault.#apart` supplies resolved paths to `contains`, but the implementations of `contains` and `artifactRoot` are omitted. I would inspect their treatment of symlink/junction aliases before certifying separation. `StubVault` stores records in memory, so it has no filesystem store directory to overlap.

I found no actionable TypeScript escape hatch under this threat model. Casts on trusted runtime records and generic GitHub responses are not runtime validation, but exploiting them by substituting components or executing code inside the host would exceed the stated permissions. An agent adding declaration merging or casts to its repository does not thereby modify the running host.

The framing is appropriate for **approved-byte preservation and publication**. It cannot by itself establish that unchanged test bytes actually judge the change: their imported code and execution environment also matter. For this unit, I would retain your question and explicitly add: **Does every interruption preserve the same collision decisions and approved bytes as uninterrupted execution?**