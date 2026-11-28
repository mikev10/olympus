# External review of R77, gemini, 2026-11-28

An external review of R77 (a tag-lock waiter that waits on an unreadable
holder, decisions listed in the order recorded, and an ownership label with a
sweep of what a killed run leaves), as the runner wrote it. What was done
about each finding is in `2026-11-28-R77-deterministic-test-runs-triage.md`.

## Source

- **Reviewer:** gemini-3.1-pro-preview. Family: gemini.
  A direct `generateContent` API call to `gemini-3.1-pro-preview`, offering no
  tools. `cleanRoom` is `null` because an API call loads no local
  configuration.
- **Cross-family agreement:** one finding of two. gemini-1 (the age of a
  `created` container rests on a year-1 date parsing as no time) is about the
  same expression as codex-5, which found the same fallback removes a
  container whose end is unknown. Gemini raised gemini-2 alone. It judged the
  decision order and the sweep sound; Codex's codex-1 to codex-4 found
  otherwise, and codex-1 held when checked.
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
- **Prior context and lookups:** the reviewer said it had no prior context
  and performed no external lookups. That is its own report and cannot be
  checked independently.
- **Coverage, and any gap:** items 6 and 7 were answered together: three
  mechanisms judged sound, and the framing called the right one. Its two
  findings are labelled a tradeoff and unclear, and belong to no numbered
  item. Items 1, 2, 3, 4 and 5 came back empty; the reply says it found no
  bypass, which is not the same as an answer to each. The silence on item 1
  is the one that mattered: codex-1 is an item-1 finding in a mechanism this
  review called sound.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  to the repository. Each finding was located by the construct it describes.

---

I had no prior context about this project, and I performed no external lookups.

BASE: reviewed/R59
HEAD: ae52db5
===== scripts/test/local-check.test.ts =====
ed2d31ad58e3eca8cb5154bf3477e53f

### Assessment of Mechanisms (Question 6 & 7)

The framing of the adversarial question is the right one for this code, and the mechanisms implemented here are exceptionally sound against it. I found no bypasses that allow a lock to be double-held, a decision order to be manipulated, or a live run's resources to be swept. 

**Why the mechanisms are sound:**

1. **`withTagLock` (Image locking)**
   It uses the filesystem's `mkdir` for atomic mutual exclusion. A second process is mathematically guaranteed to receive `EEXIST` and loop. The fix for #253 handles partial or missing `holder` files correctly: `parsedHolder` catches the JSON exception and returns `null`, causing the waiter to bypass the immediate `refuse` and fall back to waiting on the clock. If the file never becomes valid or the build legitimately takes longer than `waitMs`, it fails closed at the deadline, strictly meeting the invariant that a lock must never be taken over automatically or held by two processes.

2. **`LocalVault` (Decision ordering)**
   The total order is derived from the atomicity of `mkdir` inside `decisionOrderDir`. Competing writers find the maximum `n` and attempt to create the next directory; the filesystem guarantees exactly one succeeds, while the rest catch `EEXIST` and increment.
   - If a writer crashes after claiming a place but before writing the hash file, `names[0] ?? null` returns `null`, and the place is safely filtered out. 
   - `[...new Set(placed)]` perfectly handles a decision recorded twice: since `Set` preserves insertion order, it keeps the decision at its *first* acquired place and drops the duplicate, which intentionally aligns with the test case expectation.
   - Unplaced (legacy) decisions are correctly prepended via the `!known.has(ref.hash)` filter.

3. **`sweepLabelled` (Sandbox sweep)**
   The sweep strictly fails closed. 
   - **Age protection:** By waiting for `staleMs` (30 minutes) using the daemon's clock, it safely skips containers and networks that were just created by another session but haven't started yet (their state is `created` and `now - madeAt` < 30m).
   - **Running containers:** It explicitly filters out anything not `exited`, `dead`, or `created`, and never passes `--force` to `docker rm`. A container that starts between the inspect and the `rm` will cause the `rm` to fail. 
   - **Networks:** It relies on Docker's native active-endpoint protections. A network cannot be removed if a container (running or stopped) is still attached to it. The sweep removes dead containers first, safely clearing the way for the network to be removed in the same pass.

### Findings

Here are a few minor observations regarding edge cases and tradeoffs.

**packages/sandbox/src/local/sweep.ts:98** — a tradeoff I would have made differently — low
**Issue:** `timeOf(finished)` evaluates to `null` for a container in `created` status because Docker reports the finish time as `0001-01-01T00:00:00Z`, which `Date.parse` parses as a negative timestamp, resulting in `timeOf` returning `null`.
**Consequence:** The calculation `Math.max(madeAt, timeOf(finished) ?? madeAt)` gracefully degrades to `madeAt`. This works perfectly in context (a created container's age becomes its creation time), but relying on the year-1 timestamp parsing to negative and being excluded by `at > 0` is a subtle coupling to JavaScript's epoch math.
**Resolution:** This is functionally safe, but explicitly checking for `0001-01-01` or recognizing `created` state to bypass the `finished` time read would make the intent more explicit.

**packages/sandbox/src/local/sweep.ts:133** — unclear — low
**Issue:** `members.stdout.trim() !== ''` relies on any non-empty output from `docker ps` to determine that a network is in use. 
**Consequence:** If the Docker daemon emits a warning to `stdout` (e.g., about deprecated features or client/server version mismatches) even when no containers match the filter, this check will evaluate to `true` and the network will be kept as `in-use`. 
**Resolution:** This is a safe "fail closed" behavior, but parsing the output strictly (e.g., checking if the output contains a 64-character hex ID) would prevent spurious warnings from leaving stale networks behind indefinitely.