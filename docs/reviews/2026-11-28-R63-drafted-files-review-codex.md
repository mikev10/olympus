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