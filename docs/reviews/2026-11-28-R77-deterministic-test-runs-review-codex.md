# External review of R77, codex, 2026-11-28

An external review of R77 (a tag-lock waiter that waits on an unreadable
holder, decisions listed in the order recorded, and an ownership label with a
sweep of what a killed run leaves), as the runner wrote it. What was done
about each finding is in `2026-11-28-R77-deterministic-test-runs-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded
  approval policy `never`, in an empty scratch working directory and a scratch
  config home holding only `auth.json`, with an environment of `CODEX_HOME`
  alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** one finding of five. codex-5 (an unreadable
  finish time falls back to the creation time) is about the same expression
  as gemini-1, which called the fallback safe and its reliance on a year-1
  date a coupling. Codex raised codex-1 to codex-4 alone. On the decision
  order the two disagree: Gemini judged it sound, and codex-1 found it was
  not.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R77-deterministic-test-runs-review-bundle.txt`,
  SHA-256 `07a450a2172fcd7c3dae73b0d66bc857fb065c56c55596281e6d3528cf52a02c`,
  base `95ec1c8` (`reviewed/R59`), head `ae52db5` (the unit's tip after
  merging `v2`, before the review files were committed). It held the 39
  changed files: new files in full, modified files as function-context diffs.
  Ten of them are documentation and contributor tooling that reached `v2`
  in the same range and are not this unit's work. `docs/decisions/`,
  `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml` were excluded. Prompt:
  `2026-11-28-R77-deterministic-test-runs-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context,
  performed no lookups, and ran no tests. That is its own report and cannot
  be checked independently.
- **Coverage, and any gap:** items 1 and 3 were answered with findings
  (codex-1 to codex-3 and codex-5 under item 1, codex-4 under item 3). Item 2
  was answered: no strictly tautological assertion, with two tests named as
  insufficient. Item 4 was answered: no reachable bypass through the casts
  shown. Item 5 was not answered under its own heading; codex-4's second half
  (a deleted `globalSetup` fails nothing) is the nearest. Item 6 lists four
  mechanisms judged sound within narrower bounds. Item 7 was answered: the
  framing is appropriate, and two properties need definitions.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  to the repository. Each finding was located by the construct it describes.

---

BASE: reviewed/R59  
HEAD: ae52db5  
scripts/test/local-check.test.ts  
ed2d31ad58e3eca8cb5154bf3477e53f

Prior context: none. Lookups: none. This is a source-only review of the supplied bundle; I did not execute tests.

1. **packages/vault/src/local/vault.ts:1135 — factually wrong — high — Reserving an order position does not atomically publish a decision.**

   Process A claims position 1 and pauses before storing its record. Process B claims position 2, stores B, and returns successfully. A reader returns `[B]`. A then stores A and returns; subsequent readers return `[A, B]`, although A was written last.

   This is more than ambiguous ordering between overlapping writers: readers observe a history into which an earlier entry subsequently appears. There is no single atomic ordering consistent with both reads and both records. With equal timestamps, B remains “latest” after A becomes visible.

   A crash creates another construction: A leaves its hash in position 1 without its record; B completes position 2; a retry of A completes position 3. `new Set(placed)` at line 1165 assigns A its abandoned first position, returning `[A, B]` rather than `[B, A]`.

   **Resolve:** serialize publication and reads with crash-safe coordination, or implement an atomic append protocol with an explicit committed frontier. Define the ordering point and retry semantics. Test controlled interleavings with reads between publications; the current concurrent test sorts the results before comparison and therefore checks completeness, not ordering. **Confidence: high.**

2. **packages/sandbox/src/local/sweep.ts:112 — factually wrong — high — Removal does not enforce the age that was inspected.**

   A labelled container exited an hour ago. The sweep inspects it and accepts its age. Another session starts it and then stops it before the sweep executes `rm`. The container is now freshly stopped and may have logs its live owner still needs. Removal without `--force` succeeds because it is stopped at removal time.

   The daemon’s running-container protection does not enforce the inspected `FinishedAt`. The construction requires neither an untrusted daemon nor removal of a running container.

   **Resolve:** coordinate container lifecycle changes and sweeping through an ownership protocol that excludes concurrent reuse during deletion. A second inspection only narrows the race; it does not close it. Add a test that restarts and stops the candidate between inspection and removal. **Confidence: high.**

3. **packages/sandbox/src/local/sweep.ts:107 and :142 — factually wrong — high — Thirty minutes of inactivity does not establish that the owning run ended.**

   A live process creates a network, then is delayed before attaching its first container. After thirty minutes, another package’s setup removes that network. Likewise, a live process can be delayed after stopping a container but before reading its logs; the sweep eventually deletes those logs with the container.

   Every check can succeed here: the label exists, the timestamps are readable, and the network has no members. None establishes that the owner abandoned the object. The constant ownership value identifies a provider class, not a particular run whose liveness can be established.

   **Resolve:** add identifiable run ownership and coordination that prevents deletion while that owner remains active, including provisioning and teardown. Alternatively, explicitly weaken the requirement to permit reclaiming resources from live runs after the grace period. Increasing the timeout cannot satisfy the stated invariant. **Confidence: high.**

4. **packages/sandbox/test/sweep-setup.ts:13 — factually wrong — medium — Setup failures deliberately yield successful setup completion.**

   If listing objects or reading the daemon clock fails, the catch prints a warning and resolves. If removals fail, `report.failed` is printed and setup also resolves. A transient sweep failure followed by working Docker commands lets the package’s tests pass without the required cleanup.

   Additionally, deleting a package’s `globalSetup` entry does not invalidate any shown assertion: the sweep tests invoke the functions directly. Thus the integration requirement can disappear while those tests remain green.

   **Resolve:** propagate sweep execution failures and actionable removal failures if successful housekeeping is a prerequisite. Keep uncertain objects untouched, but report that uncertainty explicitly rather than treating setup as successful cleanup. Add an integration assertion that exercises package startup and fails when its setup wiring is removed. **Confidence: high.**

5. **packages/sandbox/src/local/sweep.ts:107 — factually wrong — medium — An unreadable finish time becomes permission to remove.**

   `timeOf(finished) ?? madeAt` treats an invalid, absent, or zero finish timestamp as creation time for **all** eligible states. For an old `exited` or `dead` container whose finish time cannot be established, the sweep therefore uses its old creation date and deletes it. That contradicts the explicit requirement to preserve objects whose age cannot be read.

   Creation time is an appropriate fallback for a container verified never to have started; it does not establish how long an exited container has been stopped.

   **Resolve:** distinguish never-started containers from previously running ones. Require a valid finish timestamp for the latter and otherwise report `unreadable`. Add tests for missing and invalid finish timestamps. **Confidence: high about the branch; the supplied code does not establish which daemon failure states produce those timestamps.**

Several mechanisms are sound within narrower bounds:

- **Tag lock, image.ts:198–236:** exclusive directory creation arbitrates ownership. Unreadable or partial holder data neither releases nor steals the lock; persistent unreadability reaches refusal at the deadline. The empty and partial JSON tests would fail with the parsing fix removed. I found no in-scope construction producing a second holder through this change.
- **Caller labels, labels.ts:36–44:** runtime validation rejects the reserved ownership key before provider creation. Caller labels cannot override it through the shown argument construction.
- **Sweep selection:** label-filtered listings and removal by IDs avoid name-prefix selection. Omitting `--force` protects containers that are running when Docker processes removal. These properties do not establish owner death or protect freshly stopped containers.
- **Decision allocation:** `mkdir` prevents two writers claiming one number. Sequential distinct writes have the intended order. The defect is publication across operations, not exclusive allocation.

I found no strictly tautological new behavioral assertion. The concurrent decision test is insufficient for ordering, and the setup integration lacks a deletion-sensitive assertion. The shown `unknown`, casts, and type predicates do not create an additional reachable bypass under the stated trust boundary; invalid-input tests using `as never` deliberately exercise runtime checks.

The framing is appropriate, but two properties need explicit definitions: the atomic point at which a decision becomes recorded, and what executable evidence establishes that a resource’s owner is dead. Reservation order and elapsed time currently substitute for those properties without proving them.