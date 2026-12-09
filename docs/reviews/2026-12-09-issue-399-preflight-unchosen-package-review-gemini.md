993e979
aeab7d1
scripts/test/local-check.test.ts
58383c20bd4249f3991b476383d3c6a2

Prior context: none. Lookups performed: none.

---

### Findings

1. `scripts/local-check.ts:688-697` — **unclear** — **high** — `preflight`'s wiring to `chooseEntries` is completely untested, so realistic edits to `preflight` break the refusal, entry execution, or `unchosen` reporting while every test still passes. Specifically:
   - Passing `reachOf: {}` (silently accepted due to `?? [pkg]`) drops all transitive package dependents.
   - Passing the old flattened `dependents(named, workspace)` as every `reachOf[pkg]` entry silently suppresses `NONE CHOSEN for <pkg>` under `--reached` whenever any other changed package has a reached entry.
   - Dropping `affected.push(...decided.affected)` (line 694), changing `ok: decided.ok` to `ok: true` (line 695), or removing `if (!chosen) return;` (line 697) skips running chosen entries or bypasses refusal with zero test failures.
   - **Resolution**: Extract `reachOf` construction into an exported pure helper (e.g., `reachMap(named, workspace)`) and/or extract the choosing-step wiring into a small testable function with injected callbacks, so wiring is held by tests without needing a real git repo or registry run.

2. `scripts/local-check.ts:452,458` — **a tradeoff I would have made differently** — **high** — `reachOf[pkg] ?? [pkg]` fails open and has zero test coverage. If a caller omits a key from `reachOf` (or passes `{}`), `chooseEntries` silently degrades from `pkg` plus its dependents to `[pkg]` alone, dropping dependent-reached entries from `all`, under-counting `left`, and omitting them under `--reached` with no error. Conversely, if `reachOf[pkg]` is passed as `[]`, `?? [pkg]` does not trigger and `pkg` itself is dropped. None of the tests in `scripts/test/local-check.test.ts:382-424` omit a `named` package from `reachOf`.
   - **Resolution**: Fail closed by throwing when `!Object.hasOwn(reachOf, pkg)` (or pass `workspace` and compute `reachOf` inside `chooseEntries` so callers cannot pass an inconsistent `named`/`reachOf` pair).

3. `scripts/test/local-check.test.ts:364-425` (covering `scripts/local-check.ts:453`) — **factually wrong** — **medium** — Deleting `ownSources` from `const all = affectedIds(listed, sources, reach, ownSources)` (`scripts/local-check.ts:453`) leaves every test passing. Tests 1–6 and 8 have `own: []`, and test 7 (`scripts/test/local-check.test.ts:414-419`) has `reached: false` (where `direct` still includes `ownSources`, and `left` stays `0` either way). In production, `preflight --reached` on a conformance `src/` change would run zero entries for that file.
   - **Resolution**: Add a `chooseEntries` test with `own: ['src/kit/assert.ts']` and `reached: true` asserting `affected` includes `'I4.plain'`.

4. `scripts/test/local-check.test.ts:398-402` (covering `scripts/local-check.ts:458`) — **factually wrong** — **medium** — Mutating the `reached === false` branch of `unchosen` (`scripts/local-check.ts:458`) from `affectedIds(held, ownText(sources), [pkg])` to `affectedIds(held, ownText(sources), reachOf[pkg] ?? [pkg])` leaves every test passing. In test 4 (`scripts/test/local-check.test.ts:398-402`), `reachOf[ADAPTERS]` is `[ADAPTERS, API]`, and no entry's own text imports `API` (only `helpers/deeper.ts` does), so `ownText(SOURCES)` returns `[]` for both `[ADAPTERS]` and `[ADAPTERS, API]`. In production, if `ADAPTERS` is depended on by a package directly imported by an entry's own text, `preflight` without `--reached` would not run that entry for `ADAPTERS`, yet `unchosen` would omit `ADAPTERS` from the note.
   - **Resolution**: Add a test where a dependent in `reachOf[pkg]` is directly imported by an entry's own text (e.g., `reachOf: { [ADAPTERS]: [ADAPTERS, VAULT], ... }`), asserting `ADAPTERS` is still reported in `NONE CHOSEN` when `reached: false` and not when `reached: true`.

5. `scripts/test/local-check.test.ts:382-424` — **a tradeoff I would have made differently** — **medium** — All `chooseEntries` tests assert exact full-string equality on `note`, duplicating the prose checks already in `choiceNote` tests (`scripts/test/local-check.test.ts:298-362`). A harmless copy or grammar edit—such as fixing `"1 more reach"` to `"1 more reaches"` on `scripts/local-check.ts:391`, or rewording a clause—breaks 3–12 tests across both suites, making weakening assertions the easy path.
   - **Resolution**: Return structured `Choice` fields from `chooseEntries` (e.g., `{ ok, affected, choice, note }`) so `chooseEntries` tests assert on structured data (`unchosen`, `left`, `unplaced`, `affected`, `ok`) and only `choiceNote` tests pin exact prose.

6. `scripts/test/local-check.test.ts:387-390,409-412` — **unclear** — **low** — Two small gaps in `chooseEntries` test coverage:
   - The unheld-id test (`'I3.computed'`, lines 387–390) only runs with `reached: false`; replacing `held` with `listed` in the `reached: true` branch of `scripts/local-check.ts:458` still passes all tests.
   - The refusal test (lines 409–412) only runs with non-empty `named: [VAULT]`, never with a conformance-only change (`named: []`).
   - **Resolution**: Add a `reached: true` assertion to the unheld-id test and a `named: []` refusal assertion.

7. `scripts/test/local-check.test.ts:347-378` — **factually wrong** — **low** — The new test fixtures repeat the `@olympus-ai/...` package scope (Mount Olympus), which conflicts with the invariant "No Greek mythological names appear in code." This is pre-existing across the test file (`scripts/test/local-check.test.ts:229-324`) rather than newly introduced by this change.

---

### Checks & Assessment

- **Tautological checks**: None found in the new tests; each test exercises real functions and asserts concrete outputs.
- **TypeScript escape hatches**: Clean. No `any`, `unknown`, non-null assertions, type predicates, or unsound casts (`[] as string[]` at `scripts/test/local-check.test.ts:380` only widens empty array literals). The only type-level looseness is `Record<string, readonly string[]>` on `ChoiceInputs.reachOf` (`scripts/local-check.ts:427`), which cannot enforce that every `named` package has a key in `reachOf`.
- **Sound mechanisms**:
  - `choiceNote` (`scripts/local-check.ts:390-402`): Every branch (`chosen > 0` with/without `unchosen`, `chosen === 0` with/without `named`, plus `left` and `unplaced`) accurately reports what was not run. Even when `chosen > 0` solely because of an unheld id (`I3.computed`), `unchosen` still names the packages that chose nothing.
  - `reach` equivalence (`scripts/local-check.ts:452,688`): Taking the union of per-package `dependents([pkg], workspace).filter((name) => name !== CONFORMANCE)` is set-equivalent to `dependents(named, workspace).filter((name) => name !== CONFORMANCE)`, assuming `dependents` is reflexive-transitive closure over `dependsOn` (medium confidence — `dependents` is outside the diff; inspect `dependents` in `scripts/local-check.ts` to confirm).
  - `held` filtering (`scripts/local-check.ts:457-458`): Correctly prevents unheld ids from masking an unchosen package (medium confidence — `affectedIds` and `holds` are outside the diff; inspect both in `scripts/local-check.ts` to confirm `affectedIds` uses the same `holds(source.text, id)` predicate and excludes `I8.registry-complete` identically over `held`).
- **Framing critique (Question 7)**: The adversarial "fail closed, never warn-and-continue / how do I get preflight to pass without running defect-catching entries?" framing is a poor fit for *this* diff. By design (and explicitly scoped as unchanged here), `chooseEntries` is warn-and-continue for every case except unplaced conformance files with `ids.length === 0`: changing a workspace package with zero direct entries, or with reached entries while omitting `--reached`, already returns `ok: true` and passes preflight on the normal path. For this change, the right questions are: (1) whether `choiceNote` can ever *fail to warn* about an uncovered package/file/entry, (2) whether `chooseEntries` + `reachOf` is behaviorally equivalent to the inline `preflight` code it replaced, and (3) whether the new tests catch realistic mutations to `chooseEntries` and `preflight` without breaking on harmless copy edits.
