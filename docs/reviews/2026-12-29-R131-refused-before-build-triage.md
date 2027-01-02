# Triage: R131's external reviews, 2026-12-29

Both families counted: codex (gpt-6-sol, 33,274 tokens against a floor of 13,763) and gemini (gemini-4-neon-medium through the subscription, 22,920 tokens). There were no reruns. Bundle `2026-12-29-R131-refused-before-build-review-bundle.txt`, SHA-256 `f8ed4931…96e5`. Each reply's SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.** Codex: 5 findings. 2 hold, 1 holds in part, 2 hold but belong to tooling. Gemini: 8 findings. 3 hold, 1 holds in part, 1 holds in its narrow part, 1 does not hold as stated, 3 hold but belong to tooling. 4 defects were raised by both families. Nothing was fully rejected on the code: gemini-8's two claims are one tradeoff and one consequence that cannot happen.

Each finding was checked by a subagent with fresh context, given the finding's text and the cited files. The runnable ones were then checked again by the tests below. Codex-3 and gemini-7 were also read against the script and the skill directly.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-5, gemini-2 | `beforeBuild` takes `indexOf` -1 for a station not in `M1_STATIONS` as "before build" | both | holds in part: the defect holds, and `at: 'observe'` is reachable in the line only on a resumed merged run, which the bench never makes | fixed, f0ee1474 |
| codex-4, gemini-5 | the tests build `at` by hand; `baseRecordOf`, the `{unread}` branch, the no-result branch and `ok: true` are untested | both | holds in part: the untested branches hold. The `at` drift does not: the conformance registry pins a `base-mismatch` at `test-design` (`conformance/src/registry/base-run.ts:129`, `:302`) and `api/test/line.test.ts:491` pins a refusal on leaving `plan` | tests added, f0ee1474 |
| gemini-3 | `classify` does not throw on a `base-mismatch` independently of `at`; host faults at `build` and later are counted as catches | gemini | the narrow part holds (no guard, though no consequence today). The wider part is out of scope | narrow part fixed, f0ee1474. Wider part rejected as out of scope |
| gemini-6 | the base record is cast unchecked; a record without its lists throws a `TypeError` and loses the message | gemini | holds in part: holds for a record without lists. A `null` record is already named | fixed, f0ee1474 |
| gemini-8 | the base tier exercises one repository; an empty `arms` passes vacuously | gemini | does not hold as stated: an empty `arms` is refused by `loadCorpus`. The one-repository point is a tradeoff | rejected |
| codex-1, gemini-1 | `--approved` is self-asserted; `release --approved` leaves no record | both | holds; belongs to tooling | already on #550 (point 1) and recorded as a limit in D-TOOLING-48 |
| codex-2, gemini-4 | `reserve --kind rerun` without `--token` takes a new hold when none is held | both | holds; belongs to tooling | already on #550 (point 3) |
| codex-3 | a missing ledger reads as an empty one | codex | holds; belongs to tooling | added to #550 (point 4) |
| gemini-7 | merge-unit removes the `run-driver` label before it checks the hold | gemini | holds; belongs to tooling | added to #550 (point 5) |

The three fixes are one commit. They share one test file, whose new blocks import across them, so splitting them would have left intermediate commits red. Each finding is named in the commit message. All three new tests failed on the code before the fix: 3 failed and 14 passed, then 17 of 17 passed.

## codex-5, gemini-2: an unknown station

**Checked.** `beforeBuild` was `M1_STATIONS.indexOf(station) < M1_STATIONS.indexOf('build')` (`packages/benchmark/src/line.ts`). `StationId` includes `observe` and `learn`, which `M1_STATIONS` does not. `api/src/line.ts:276-288` can return a refusal at `observe` when a merged run is resumed. `runItem` only starts fresh runs, so the bench cannot meet that case today.

**Fix.** Options: (a) treat -1 as "not before build"; (b) order every station, `observe` and `learn` included, and throw on a station the order does not hold. Chosen: (b). It places every `StationId` correctly, and a station added later fails closed instead of being guessed. The core's own order (`machine.ts`, `orderOf`) is not exported, so the bench states the same order. Test: a `violation` at `observe` is classified `caught`, not thrown.

## codex-4, gemini-5: what the tests do not reach

**Checked.** `classify.test.ts` imported only `classify`. Nothing exercised `baseRecordOf`, `{unread}`, a check with no result and no reason, or `ok: true`. The claimed drift of `at` is already guarded outside this package: the registry entries pin `at === 'test-design'` for a base mismatch, and `api` pins `at` on leaving `plan`.

**Fix.** Added tests:

- `baseRecordOf` reads the record, reads nothing for any other stop, and names a failed read.
- `classify` names an unreadable record, a check the record holds nothing for, and a finished run.

To make `baseRecordOf` testable without a store, its parameter narrowed to `Pick<Vault, 'read'>`. No integration assertion was added: the registry already holds that boundary.

## gemini-3: a base-mismatch reported after build

**Checked.** `baseRefusal` is returned only at the `test-design` exit (`api/src/line.ts:558`) and in `judgeBase` (`api/src/drafting.ts:898`), and both carry `at: 'test-design'`. There is no consequence today.

**Fix, narrow part.** A `base-mismatch` throws wherever it is reported, since by definition it is about the base every item shares. The message then says "on the base" and not "before build". Test: a `base-mismatch` at `build` throws, naming the checks.

**Wider part rejected.** Treating a host fault at `build` or later as a harness failure would mean reading the line's failed install or a check at its limit. That is "how the line itself treats a failed install or a check at its limit", which is out of scope.

## gemini-6: an unchecked cast

**Checked.** `JSON.parse(...) as BaseRunRecord`. A value without `checks` or `unstarted` threw a `TypeError` in `refusedBeforeBuild`, which still failed closed but lost the message. A `null` value was already named "was not read".

**Fix.** `baseRecordOf` returns `{ unread }` for any value that is not an object holding both lists. Test: `null`, and a record with only `checks`.

## gemini-8: the base tier's coverage

**Does not hold as stated.** A manifest with no `arms` gets `DEFAULT_ARMS` (`corpus.ts:139`), and an empty `arms` is refused (`corpus.ts:227`), so `TIMEOUT_MS` cannot be 0. Corpus v3 has one repository, `calc`. The base tier is a diagnostic CI does not run, and a corpus that adds a repository is the change that extends it. Rejected.

## Tooling findings: codex-1, codex-2, codex-3, gemini-1, gemini-4, gemini-7

`scripts/paid-run.ts` and the merge-unit skill came into the range with D-TOOLING-48 (#548). No unit owns them, so they are tracked on issue #550, which R74's and R135's triages opened.

- codex-1, gemini-1 and codex-2, gemini-4 are already #550's points 1 and 3. The self-asserted `--approved` is a limit D-TOOLING-48 records.
- codex-3 (a missing ledger reads as empty, `paid-run.ts:82`) and gemini-7 (`merge-unit/SKILL.md:110-112` removes the label before any hold check) were each confirmed against the file and added to #550 as points 4 and 5 (issuecomment-8204488769).

## On the framing (item 7)

Codex judged the framing right, and added that it matters whether a real refusal's `at` names the station where it stopped. The registry pins that, as above.

Gemini said the station is the wrong axis: the refusal's kind, harness or item, is the real one. It also said the paid-run script is advisory, so the question for it is accidental interference among cooperative sessions, not an adversary. The first point is taken in its narrow part, `base-mismatch`; the rest of it is out of scope. The second matches what D-TOOLING-47 and D-TOOLING-48 say of the script.
