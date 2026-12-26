# External review of R132, gemini, 2026-12-25

R132, an invariant's registry entries run from more than one file. The findings are triaged in `2026-12-25-R132-registry-parts-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`; `toolSteps` is 0 and `streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** codex also raised 1 (codex-3). 2's second part, the claims file left untried, meets codex-2. Gemini alone raised 3, 4, 5 and the rest of 2.
- **Date:** 2026-12-25
- **Bundle:** `2026-12-25-R132-registry-parts-review-bundle.txt`, SHA-256 `de7ecaaedff23c36e965b5aab461e86b350ead06ec4789a6f685b05512b559eb` (the manifest's `bundleSha256`), base `0ce28755` (`reviewed/R11`), head `d1a8896c` (the unit's tip before the review). It held the unit's twelve changed files outside `docs/decisions/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-25-R132-registry-parts-review-prompt.txt`.
- **Prior context and lookups:** it says none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 7 are each answered. It says where it reasoned about code the bundle did not hold: `shardAssignment` and the shard reporter.
- **Citations:** line numbers are positions in the bundle's diffs and were treated as hints.

---

0ce28755
d1a8896c
packages/conformance/test/registry/entries.ts
bd9e682f6fa814a9972c806de9a65e5c

Prior context: none. Lookups performed: none.

---

### Findings

1. `packages/conformance/src/registry/report-binding.ts:132-133` — **a tradeoff I would have made differently** — **medium**
   - **Issue:** `I8.registry-refuses-entry-outside-its-shard` hard-requires `within = pairOf(placed, (a, b) => a.invariant === b.invariant)` to exist in the real `.github/workflows/ci.yml`. Any harmless operational change that removes the need to split an invariant across shards — e.g., making `I5` faster and clearing `ENTRY_PARTS`, or repacking a 2-part invariant onto a single shard — makes this I8 assertion fail even though the shard-isolation property still holds. That couples a permanent I8 invariant check to a temporary performance split and makes weakening `I8` the easiest path.
   - **Resolution:** Run the `within` check against the real workflow when `ENTRY_PARTS` has an invariant split across shards, and fall back to a synthetic multi-part `assignment` (or skip only the real-workflow `within` pairing when `Object.keys(ENTRY_PARTS).length === 0`) so un-splitting an invariant does not break `I8`.

2. `packages/conformance/src/registry/report-binding.ts:114-121, 130-133` — **unclear** — **medium**
   - **Issue:** `I8.registry-refuses-entry-outside-its-shard` checks `files ⊆ given` (`ungiven`) and `entryFilesOf(INVARIANT_IDS) ⊆ given` (`unrun`), but does not check:
     1. That no file is assigned to *more than one* shard in `.github/workflows/ci.yml`. Because `across` and `within` test only the first pair returned by `pairOf`, duplicating a non-first file (e.g., listing `test/registry/I5.part-1.test.ts` or `test/registry/I4.test.ts` in two shards) passes `I8` while permitting either shard to vouch for that file's entries (if the other shard omits them, `id-ran-twice` does not fire). *Confidence: medium — `shardAssignment` in `packages/conformance/src/kit/provenance.ts` is not in this bundle; check whether `shardAssignment` already flags duplicate file assignments in `problems`.*
     2. That `entryFilesOf(INVARIANT_IDS) ⊆ files` (each part file actually exists on disk) and that `test/registry/claims.test.ts` is in `unrun` (currently `unrun` only iterates `INVARIANT_IDS`, and no capability-claim id is exercised in the loop). These fail closed in CI (`id-not-run` or vitest failing on a missing file), so they are not silent-green bypasses, only gaps in what `I8` catches locally.
   - **Resolution:** Assert in `report-binding.ts` (or verify in `shardAssignment`) that `given` contains no duplicates, include `'test/registry/claims.test.ts'` in `unrun`, and check that every file in `unrun`'s source list exists in `files`.

3. `packages/conformance/src/kit/reconcile.ts:218, 221-223, 246-250` — **a tradeoff I would have made differently** — **low**
   - **Issue:** `ENTRY_PARTS` is typed as `Readonly<Partial<Record<InvariantId, number>>>` with no runtime validation that values are integers ≥ 2. Setting `{ I5: 0 }` makes `entryFilesOf('I5')` return `[]` (silently passing `unrun` in `report-binding.ts`) and `partOf` compute `% 0 = NaN` (`test/registry/I5.part-NaN.test.ts`); setting a non-integer like `1.5` produces fractional filenames (`I5.part-1.5.test.ts`). This still fails closed in CI (`id-not-run`), so it is not a bypass, but it degrades into confusing errors.
   - **Resolution:** Validate every configured `ENTRY_PARTS` value (`Number.isInteger(n) && n >= 2`) in `entryFileOf`/`entryFilesOf` or at module load.

4. `packages/conformance/src/registry/report-binding.ts:157-158` — **a tradeoff I would have made differently** — **low**
   - **Issue:** The unknown-shard check (`const local = reconcile([shardReport('local', ownId, first.file)], ownId)`) only asserts `if (local.ok) throw ...`, without asserting `local.refusal !== 'entry-outside-shard'`. Unlike the other checks in the same loop, a regression that caused `'local'` to be refused for an unrelated reason (e.g., `tree-changed` or `id-not-run`) would still pass.
   - **Resolution:** Assert `if (local.ok || local.refusal !== 'entry-outside-shard')`.

5. `packages/conformance/test/kit/provenance.test.ts:202` — **a tradeoff I would have made differently** — **low**
   - **Issue:** Minor TypeScript cast (`id as \`I5.${string}\``) in the test helper `entryOf`. Benign because `idInPart` always constructs `I5.*`, and the only cast/escape hatch introduced in the diff.
   - **Resolution:** Type `idInPart`'s return value as `` `I5.${string}` `` so no cast is needed.

---

### Answers to Specific Questions

1. **Can the mechanism succeed while the property is violated?**
   - Under the stated threat model (trusted final evaluation job, untrusted shard runners), no bypass was found in `entryFileOf` or `localReconciler`:
     - A part file calling `invariantEntries('I5', 2)` from `I5.part-1.test.ts` is not blocked by `invariantEntries` itself (it does not inspect its caller's filename), but `localReconciler` refuses the resulting report as `id-ran-twice` (if `part-2` also ran) or `entry-outside-shard` (if it did not), assuming `RegistryShardReporter` (not in this bundle) records the real test file path.
     - No report can choose which file an assertion is credited to: `localReconciler` computes `entryFileOf(assertion.id)` from the id alone and refuses any report whose `test.module` differs (`relabelled`), then checks `assignment.get(shard.name)?.includes(test.module)` (`outside`).
     - An assertion cannot end up run by no file without a refusal: `partOf` partitions all ids for a split invariant into `{1..parts}`, and any unrun assertion is refused as `id-not-run`.
   - The only configuration gap is duplicate file assignment across shards in `.github/workflows/ci.yml` (Finding 2, conditional on what `shardAssignment` in `provenance.ts` checks).

2. **Tautological checks:** None found. `I8.registry-refuses-entry-outside-its-shard` genuinely exercises `relabelled`, `outside`, `id-ran-twice` precedence over `relabelled`, and unknown shard names; `provenance.test.ts` independently recomputes the SHA-256 modulo without calling `entryFileOf`.

3. **Fail-open paths:** None found. A timed-out shard at `timeout-minutes: 15` skips report upload (`if: ${{ !cancelled() }}`), leaving its entries `id-not-run` and failing `gate`. An empty part registers a dummy vitest test (`nothingLocal`) whose name carries no assertion id.

4. **Language escape hatches:** Only the benign test-only cast at `packages/conformance/test/kit/provenance.test.ts:202` (Finding 5). `assignment` is a `Map` (safe against prototype keys) and `ENTRY_PARTS` is indexed only by `INVARIANT_IDS.find(...)`.

5. **Configuration satisfied without doing what it appears to do:** Duplicate shard file assignments in `ci.yml` (Finding 2) and invalid `ENTRY_PARTS` numbers like `0` (Finding 3).

6. **Mechanisms assessed as sound:**
   - `entryFileOf` / `partOf` (`packages/conformance/src/kit/reconcile.ts:221-244`): deterministic SHA-256 prefix modulo `parts`, with `${i}.` avoiding any `I1.`/`I10.` prefix collision.
   - `localReconciler` refusal order (`packages/conformance/src/kit/reconcile.ts:314-354`): checking `id-ran-twice` before `relabelled` and `outside` ensures a duplicate across parts/shards cannot mask a failing or relabelled copy, and checking `relabelled` before `outside` enforces file binding even when `assignment` is omitted locally.
   - `invariantEntries` guard (`packages/conformance/test/registry/entries.ts:48-55`): rejects missing/unexpected/out-of-range/non-integer part numbers synchronously at load time.
   - `ci.yml` `timeout-minutes: 15` with `if: ${{ !cancelled() }}`: fails closed on timeout.

7. **Is the adversarial framing right?**
   - **Partially.** Modeling the final `registry` job as trusted and shard runners as untrusted correctly motivates binding each entry id to a single file and shard, including across parts of `I5`.
   - However, two things deserve a different question:
     - **Intra-shard co-location:** `.github/workflows/ci.yml` (`registry-shards` matrix) assigns *both* `I5.part-2.test.ts` and `I5.part-3.test.ts` to `shard-3`. There is no runner-level isolation between those two parts; `shard-3` can legitimately emit results for both. (Consistent with multi-file shards generally, just worth being explicit that splitting an invariant does not isolate co-located parts.)
     - **Operational fragility ("easiest path"):** Given "no deceptive intent — only that the easiest path gets taken", the more likely failure mode of this change is not cross-shard forgery, but hash-skew and maintenance friction: `SHA-256 % 4` does not balance runtime (already visible in `shard-3` taking two parts while `shard-1` and `shard-4` take one each), and combining a tighter 15-minute timeout with an `I8` check that fails if no invariant is split across shards creates pressure to weaken either the timeout or `I8` as test timings evolve.
