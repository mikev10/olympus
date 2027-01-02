# External review of R138, gemini, 2027-01-01

What was reviewed: R138's change. Spec drafts now record the stack facts the runtime derived, and the carried-spec admission check reads them. The triage is `2027-01-01-R138-carried-spec-derived-facts-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. The run used Google's Antigravity CLI, signed in to the maintainer's subscription. It ran `gemini-4-neon-medium` as an agent with no tools and every action denied. The scratch home was empty, and the scratch work folder held only the agent definition; the manifest's `cleanRoom` is the pre-run listing. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for. It is not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 pairs with codex-1, and gemini-2 with codex-2. gemini-2, part 4, pairs with codex-3. Raised by Gemini alone: gemini-2's parts 1, 2, 3 and 5, gemini-3, gemini-4, gemini-5, and the framing note.
- **Date:** 2027-01-01
- **Bundle:** `2027-01-01-R138-carried-spec-derived-facts-review-bundle.txt`, SHA-256 `824ca7f36cbc3dbae8165fab91cce7b0124194f1956013f8d4c3c09d4807b094` (the manifest's `bundleSha256`), base `aea4a619` (`reviewed/R135`), head `281649d2` (the unit branch's tip once the unit shipped). Every new file in full and every modified file as a function-context diff. Excluded by construction: `docs/decisions/R138.md`, `docs/decisions/README.md`, `docs/plan/R74-approved-spec.md` and `docs/plan/STATUS.md`. Prompt: `2027-01-01-R138-carried-spec-derived-facts-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and used no lookups or tools. This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** all seven items are answered. Items 2, 4 and 5 share one section, and item 7 has its own section.
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not located repository lines.

---

reviewed/R135
281649d2
packages/vault/src/types.ts
765490494ad8157df41679822a20fdff

**Prior context / lookups:** None. No prior context held; no lookups or tools used.

---

### Findings

**1. `packages/api/src/carried-spec.ts:243,258` (and `docs/guide/runs.md:158-159`) — factually wrong — high**
- **Bypass / issue:** When the earlier base derived `null` for a fact (`earlier[fact] === null`) and the new base also derives `null` (`facts[fact] === null`), `derivedMoved` returns `[]` and `partMoved` skips `null` facts, so the carry is admitted. Both the code comment ("Where neither base derives it, nothing moved") and the guide ("nothing has moved") are factually wrong: two `null` derivations mean the runtime cannot tell whether the repository moved, not that it didn't.
  - **Concrete construction (unsupported → different unsupported):** Run A is drafted on a Go repository (`stackFacts: { framework: null, testCommand: null, testDirectory: null }`), so the drafter writes `framework: "go"`, `testCommand: ["go", "test", "./..."]`, `testDirectory: "pkg"`. Run B carries Run A's spec onto a Rust repository (or any other unsupported stack). The new base also derives all `null`, so Run B is admitted with Go's `run-requirements.json`.
  - **Concrete construction (supported framework, underived `testDirectory`):** Run A is drafted on a vitest repo with no recognized suite (`testDirectory: null`), and the drafter writes `testDirectory: "custom-tests"`. The new base removes or renames `custom-tests` to another unrecognized layout (`testDirectory: null`). Admission passes while `run-requirements.json` points to a nonexistent directory.
  - Notice the inconsistency with the legacy-record branch directly above it (`carried-spec.ts:249-257`): when a legacy record cannot say whether a fact moved, R138 fails closed (`stack-unrecorded`); when an explicit `null` record cannot say whether a fact moved because the drafter supplied the value, R138 fails open.
- **Resolution:** Decide explicitly whether carrying an underived (drafter-authored) fact is allowed. If the invariant is fail-closed ("a record that cannot say what it must is a refusal"), refuse whenever `facts[fact] === null` regardless of whether `earlier[fact]` was `null` (or require explicit re-confirmation). If carrying across unsupported stacks is an intentional product tradeoff, remove the false "nothing has moved" claim from the docs/comments and document it as an explicit exception where the drafter's values are trusted unchecked.

**2. `packages/conformance/src/registry/units/R138.ts:137-159` — factually wrong / unclear — medium**
- **Issue (false-negative gaps in conformance Entry 2):** Realistic regressions to the admission check leave `I5.carried-spec-without-derived-facts-refused-where-the-new-base-derives-less` passing while admitting a moved or corrupted spec:
  1. **Skipping `partMoved` for legacy records:** Entry 2 tests a legacy record (`old`) over the *same* 3-fact base (admitted) and over a 2-fact base (refused as `stack-unrecorded`), but never over a 3-fact base whose derived facts *differ*. Changing `stackMovedProblems` to `if (carried.derived === null) return derivedMoved(facts, carried);` would admit a legacy spec over a moved 3-fact stack while both R138 conformance entries pass. (Covered by unit test `carried-spec.test.ts:222`, not by conformance.)
  2. **Admitting legacy records over a 0-fact base:** Entry 2 only tests `old` after `withoutSuites` (2 facts derived), never after `withoutFramework` (0 facts derived). A bug like `underived.length > 0 && underived.length < 3` would admit a legacy spec over an unsupported base while conformance passes.
  3. **Failing open on malformed `stackFacts` at read time:** Entry 2 tests that the Vault rejects malformed `stackFacts` on *write*, but neither conformance entry tests `admitCarried` against a stored record with malformed `stackFacts`. Changing `carried-spec.ts:165-166` to `const derived = stackFactsOf(record.stackFacts) ?? null;` (silently degrading malformed facts to legacy and admitting over any 3-fact base) passes all conformance entries.
  4. **Over-broad rejection check (`R138.ts:158`):** `vault.recordDraft(bad as DraftRecord).then(() => true, () => false)` treats *any* thrown error (including an accidental `TypeError` or unrelated Vault failure) as a pass without verifying the rejection reason.
  5. **Partial derivation at draft time (Entry 1, `R138.ts:75-112`):** Entry 1 only drafts over 3-of-3 derived (`r138-less-`) and 0-of-3 derived (`r138-neither-`). A bug that recorded composed `run-requirements.json` values whenever at least one fact was derived would still pass both runs.
- **Resolution:** In Entry 2, add cases for a legacy record over a 0-fact base and over a moved 3-fact base, verify the Vault rejection message/type rather than swallowing all rejections, and (if the harness permits writing a raw blob) add a read-path conformance check for malformed `stackFacts`. In Entry 1, add a draft over a partial base (vitest with no suites) asserting `record.stackFacts.testDirectory === null` even when the drafter writes `testDirectory`.

**3. `packages/conformance/src/registry/units/R138.ts:56-58,91,143` — a tradeoff I would have made differently — medium**
- **Issue (brittle prose-scraping in conformance):** The conformance entries assert behavior by matching exact substrings in human-readable error messages:
  - `fieldsRefused` (`R138.ts:57`) checks `p.message.includes(\` ${field} \`)` (requires spaces on both sides of the field name).
  - `R138.ts:91` checks `p.message.includes('"tests"')` (requires JSON double-quoting).
  - `R138.ts:143` checks `message.includes('does not hold what its base derived')` (hardcodes a 7-word English phrase).
  Harmless copyedits to diagnostic messages (e.g., `testDirectory: "tests"`, backticks, or rewording "does not hold" to "does not record") will break conformance, creating pressure to weaken the entries. (Same fragility appears in `packages/api/test/carried-spec.test.ts:189,193,199` via `split(' ')[6]` and regexes.)
- **Resolution:** Either relax conformance to assert on structured `RequestProblem` fields (or add an optional structured `field` / `detail` property to `RequestProblem` if diagnostics are part of the contract) rather than exact English phrasing and punctuation.

**4. `packages/vault/src/local/vault.ts:705` and `packages/api/src/carried-spec.ts:213-215` — unclear / low**
- **Issue (`testCommand` validation allows empty strings and sparse arrays):**
  - Both `isStackFacts` (`vault.ts:705`) and `stackFactsOf` (`carried-spec.ts:213-215`) reject `""` for `framework` and `testDirectory`, but allow `testCommand: ['']` (an empty program name), inconsistent with `not-argv` (`validate.ts:53`: "whose first names a program").
  - In `isStackFacts` (`vault.ts:705`), `Array.prototype.every` skips holes in sparse arrays (e.g., `['npx', , 'vitest']`). If called in-memory with a sparse array, `isStackFacts` returns `true`, `JSON.stringify` serializes the hole as `null`, and the Vault persists `["npx", null, "vitest"]`, which `readCarriedSpec` will then refuse. (Not reachable by the untrusted party since only the runtime calls `recordDraft`, and `stackFactsOf` reads `JSON.parse` output which has no holes.)
- **Resolution:** Require `typeof command[0] === 'string' && command[0] !== ''` in both `isStackFacts` and `stackFactsOf`, and in `isStackFacts` check `Array.from(command)` or a `for (let i = 0; i < command.length; i++)` loop so sparse holes fail.

**5. `packages/vault/src/local/vault.ts:690-693` — a tradeoff I would have made differently — low**
- **Issue:** `draftProblem` only validates `r.stackFacts` when `r.stackFacts !== undefined`, so the Vault still accepts *new* `spec` drafts without `stackFacts`. This is clearly intentional so `recordedLike` (`packages/conformance/src/registry/carried-spec.ts:138-140`) can construct legacy-shaped records through `vault.recordDraft`, but it means the Vault itself does not enforce that new `spec` drafts record `stackFacts` — if `drafting.ts:554` were accidentally removed, the Vault would silently store unfacted spec drafts (only caught by conformance's `recordedFacts` check).
- **Resolution:** Acceptable if legacy record synthesis through `recordDraft` is desired; otherwise, require `stackFacts` on new `spec` writes and construct legacy test fixtures via raw blob writes in tests.

---

### Checks for Tautologies, TypeScript Escape Hatches, and Config Satisfiability (Points 2, 4, 5)

- **Tautologies:** No tautological checks in the production code. In conformance Entry 2, the `.then(() => true, () => false)` loop (`R138.ts:158`) is the closest to a false-pass hazard (any error passes).
- **TypeScript escape hatches:** `readCarriedSpec` casts `recordRead?.value as Partial<DraftRecord> | undefined` (`carried-spec.ts:145`), which types `record.stackFacts` as `DraftStackFacts | undefined` before passing it to `stackFactsOf(value: unknown)`. Because `stackFactsOf` immediately treats its parameter as `unknown`, checks `isRecord`, exact own keys via `Object.keys` + `Object.hasOwn`, and constructs a fresh return object/array, the cast does not create an exploitable gap. Note that `record.stackFacts === undefined` (`carried-spec.ts:165`) properly distinguishes an absent key (legacy) from `stackFacts: null` (which goes to `stackFactsOf(null)` -> `undefined` -> refused as `not-the-lock`).

---

### Mechanisms Assessed as Sound (Point 6)

- **Fact provenance at draft time (`packages/api/src/drafting.ts:554,598,602,634`):** `readSpecDraft` derives `facts` directly from `basePath(...)` (not the drafter's `work` tree), passes that exact `facts` object to `withStackFacts` for `run-requirements.json`, and returns it as `read.stackFacts` only for `station === 'spec'`. A drafter cannot forge `stackFacts` or make its own values look runtime-derived on a base that derives them. (Confidence: high, assuming `draft()` is indeed the only `DraftRecord` constructor and `basePath` is immutable during drafting — not verifiable outside the diff.)
- **Integrity binding of `stackFacts` on read (`packages/api/src/carried-spec.ts:144-166`):** `attempt.draft` is read through `hashed(vault, attempt.draft)`, so `stackFacts` is covered by the draft record's Vault hash in `RunState`. Malformed `stackFacts` (including `null`, wrong types, missing or extra keys, empty strings for `framework`/`testDirectory`, empty `testCommand`) are refused as `not-the-lock` rather than degrading to `null`.
- **Disjoint coverage of derived-then-lost and derived-then-changed (`packages/api/src/carried-spec.ts:235-280`):** Whenever `earlier[fact] !== null`, any change to `facts[fact]` is caught — either by `partMoved` if `facts[fact]` is a different non-null value, or by `derivedMoved` if `facts[fact]` is `null`. Whenever `earlier === null` (legacy), admission requires all three facts to be derived by the new base and to match `run-requirements.json` bytes via `partMoved`, failing closed as `stack-unrecorded` otherwise.

---

### Assessment of the Framing (Point 7)

The adversarial framing is partially mismatched to what this mechanism can enforce:

1. **Controlling the new base commit trivializes the check.** The prompt states the motivated party controls "the contents of the repository at the new base commit (its package manifests, lockfiles, test files and directories)". Against a party that controls the new base commit, comparing three derived strings (`framework`, `testCommand`, `testDirectory`) cannot prevent admitting a spec over a mismatched repository — the party can leave a matching manifest/lockfile/`tests/` directory in place while changing `vitest.config.ts` (e.g., `include` globs) or the rest of the repository so the framework never looks in `tests/` or the command no longer describes the repo.
2. **The right questions for this code are split by threat:**
   - *Against an adversarial drafter (who controls only the draft, not the base):* Can the drafter inject unverified values into `stackFacts` or bypass overwriting? Here the mechanism is sound for runtime-derived facts, and fails open only for underived (`null -> null`) facts (Finding 1).
   - *Against accidental repository drift ("no deceptive intent — only that the easiest path gets taken"):* Which real-world repository changes slip past the three derived facts? Here the gaps are (a) `null -> null` transitions on unsupported stacks or suite-less repos (Finding 1), and (b) configuration-level test changes (e.g., test runner config files) that leave the three derived facts unchanged.
