# External review of R131, gemini, 2026-12-29

The external review of R131 (a run refused before build fails the deterministic tier) and of D-TOOLING-48, which rode in its range. Triaged in `2026-12-29-R131-refused-before-build-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini (the manifest's `family`). `invocation.toolSteps` 0, `invocation.streamFaults` empty. Google's Antigravity CLI, signed in to the maintainer's subscription, running the requested model as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported. 22,920 input tokens ingested against a floor of 13,763. Nothing billed.
- **Cross-family agreement:** gemini-1 (= codex-1), gemini-2 (= codex-5), gemini-4 (= codex-2) and gemini-5 (with codex-4, in part) were raised by both; gemini-3, gemini-6, gemini-7 and gemini-8 by this family alone.
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R131-refused-before-build-review-bundle.txt`, SHA-256 `f8ed4931c14f782b5c819dc9f6f24d36054484214e6e011a72241515576e96e5`, base `9a0e97e1` (`reviewed/R50`), head `276ce764` (the unit's tip as shipped). It held `packages/benchmark/src/line.ts` as a diff, `test/classify.test.ts` and `test/tiers/base.tier.ts` in full, the changeset, and D-TOOLING-48's change to `scripts/paid-run.ts`, its test and two skills, which rode in the range. Left out: `docs/decisions/` and `docs/plan/STATUS.md`. Prompt: `2026-12-29-R131-refused-before-build-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle's new side, not located in the repository; each was found again by its construct.
- **Prior context and lookups:** it said none and none; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 answered; item 5 not addressed on its own.

---

reviewed/R50
276ce764
scripts/test/paid-run.test.ts
838d9aedbc172a0cf9b573d32bd330be

Prior context: none. Lookups performed: none.

---

### Findings

1. `scripts/paid-run.ts:182, 205, 238` — a tradeoff I would have made differently — **high** — `--approved` is completely self-asserted (`(values.approved ?? '').trim() !== ''`), and `paid-run.ts` itself is advisory. Any second session without the hold's token can run `paid-run.ts status` to read the holding PR number, run `paid-run.ts release --pr <n> --approved "ok"` to clear the hold (and unlike `reserve`, `release --approved` leaves no record in the ledger or any audit log), and then take the hold itself. Likewise, any session can spend past the $8.00 weekly cap by passing any non-whitespace string to `reserve --approved "..."`, or bypass `paid-run.ts` entirely by calling `gh pr edit --add-label run-driver` / `gh pr merge` directly. — Record every `--approved` release (timestamp, PR, unit, approval text) in the ledger or a dedicated audit log so overrides are not silent; if `--approved` is meant to resist an agent taking the easiest path, gate it on an out-of-band maintainer mechanism (e.g., an environment variable or interactive confirmation) rather than a plain CLI string.

2. `packages/benchmark/src/line.ts:343, 355-357` — factually wrong — **high** — `beforeBuild(station)` computes `M1_STATIONS.indexOf(station) < M1_STATIONS.indexOf('build')` without checking for `-1`. If the line ever stops at a station not in `M1_STATIONS` (for example, a post-`build` station added in a later milestone), `indexOf(station)` returns `-1`, `-1 < 4` is `true`, and `classify` throws a harness failure falsely claiming the run stopped "before build", turning a real result into a harness failure. Conversely, if `'build'` were ever absent or renamed in `M1_STATIONS`, `indexOf('build')` would return `-1` and `indexOf(station) < -1` would be `false` for every station, failing open and counting every pre-build refusal as `caught`. — Resolve both indices explicitly: throw a dedicated internal error if `buildIndex === -1` or `stationIndex === -1`, then return `stationIndex < buildIndex`.

3. `packages/benchmark/src/line.ts:343-352` — a tradeoff I would have made differently — **medium** — `classify` only throws for stops strictly before `build` and turns every non-`integrate:approval-required` refusal at `build` or later into `verdict: 'caught'`. Because the host (Docker daemon speed, load, network) is in the threat model, a host or environment failure during `build` or `verify` (e.g., sandbox timeout, install failure, or `base-mismatch` if base checks ever move into `build` entry) is still silently counted as a catch rather than a harness failure. (How `packages/api` represents install/limit failures is out of scope here, so this is bounded by what `StationRefusal` exposes, but `classify` doesn't even guard `transition.reason === 'base-mismatch'` independently of `at`.) — In addition to `beforeBuild(at)`, throw on refusal reasons that are inherently harness/base faults (such as `base-mismatch`) regardless of `at`.

4. `scripts/paid-run.ts:232-234` — factually wrong — **medium** — `reserve --pr <n> --unit <id> --kind rerun` without `--token` is documented as requiring `--token` (`scripts/paid-run.ts:7`, `.claude/skills/merge-unit/SKILL.md:218`), but when no hold is present, `continues` evaluates to `false` and `take()` succeeds with exit 0, minting a new hold and token. By contrast, passing a released token (`--token <old>`) fails with exit 3 (`own()` rejects it). A session that lost or never took a hold for a rerun can thus silently open a new hold by omitting `--token`. — Reject `kind === 'rerun'` when `values.token === undefined` with `new Refusal(1, USAGE)` (unless `--kind rerun` without a hold is intentionally supported, in which case the CLI usage and `SKILL.md` should state that). Add a test for `reserve --kind rerun` without `--token` on a free hold.

5. `packages/benchmark/test/classify.test.ts:13-139` & `packages/benchmark/src/line.ts:288-295, 339` — unclear — **medium** — All tests in `classify.test.ts` construct `RunOutcome` and `BaseRunRecord` by hand and invoke `classify()` directly, leaving several paths untested and vulnerable to silent drift:
   - `baseRecordOf()` is not tested at all (valid decode, `{ unread }` on vault/JSON error, `null` on non-`base-mismatch`).
   - `refusedBeforeBuild()`'s `{ unread: string }` branch (`line.ts:372, 383`) and the "no result and no reason" branch (`line.ts:380`) are untested.
   - `classify()`'s `outcome.ok === true` branch (`line.ts:340`) is untested.
   - Realistic changes that leave these tests passing while the rule breaks: (a) `throughTheLine` dropping the optional third argument `base` (defaults to `null` at `line.ts:339`); (b) the line reporting `base-mismatch` at `at: 'build'` instead of `'test-design'`; (c) a schema/encoding change in `Vault.read` or `BaseRunRecord` breaking `baseRecordOf` without failing any test. — Add unit tests covering `baseRecordOf` (success, unread error, non-`base-mismatch`), `refusedBeforeBuild` with `{ unread }` and missing check entries, and `classify` with `outcome.ok === true`.

6. `packages/benchmark/src/line.ts:291` — unclear — **low** — `JSON.parse(new TextDecoder().decode(await vault.read(outcome.transition.baseRun))) as BaseRunRecord` is an unchecked type assertion (language escape hatch). If the decoded JSON is `null` or lacks `unstarted`/`checks` arrays (e.g., due to schema drift or a corrupted record), `baseRecordOf` returns it as `BaseRunRecord` and `refusedBeforeBuild` throws an unhandled `TypeError` at `base.unstarted.find(...)` (`line.ts:373`), losing the formatted `refusedBeforeBuild` message (it still fails closed by throwing). — Validate that the parsed value is a non-null object with `Array.isArray(v.unstarted)` and `Array.isArray(v.checks)`, returning `{ unread: ... }` otherwise.

7. `.claude/skills/merge-unit/SKILL.md:111-115` — unclear — **low** — When `run-driver` is already on the PR and trees differ, the skill instructs the session to remove the label, skip releasing the hold if it has no token, merge `origin/v2`, push, and only then call `reserve`. If another session holds the lock for that PR (which is why this session has no token), this session will strip the label and push to the branch while the other session's paid run or merge is still active, before `reserve` catches the conflict. — Require checking `paid-run.ts status` (and stopping if another session holds the PR, as stated at lines 161–162) before removing the label or pushing.

8. `packages/benchmark/test/tiers/base.tier.ts:40-43` — a tradeoff I would have made differently — **low** — `corpus.items.find((i) => i.tier === 'deterministic' && i.seat === 'build')` picks a single item, so it only exercises one `item.repo`. If a second repository is later added to `corpus.repos`, `base.tier.ts` will silently skip it. Also, if `corpus.arms` were ever empty, `TIMEOUT_MS` would be `0` and `expect(faults).toEqual([])` would pass vacuously. — Assert `Object.keys(corpus.arms).length > 0`, and either iterate over one representative item per distinct `repo` among deterministic build items or assert that all deterministic build items share one `repo`.

---

### Mechanisms Assessed as Sound

- **`classify` ordering for M1 stations (`packages/benchmark/src/line.ts:339-353`):** `outcome.ok` throws, non-`'refused'` throws, pre-build refusal throws, `integrate:approval-required` distinguishes `passed` vs `caught` by escalations, and other post-build refusals return `caught`. No pre-build M1 station can slip through as `passed` or `caught`.
- **`baseRecordOf` error containment (`packages/benchmark/src/line.ts:288-295`) and `refusedBeforeBuild` formatting (`line.ts:364-386`):** A failed vault read returns `{ unread }` rather than aborting before `classify` formats the mismatched checks, and `OUTPUT_TAIL` (2000 chars) bounds stdout/stderr in error messages.
- **`scripts/paid-run.ts` concurrency, token storage, and fail-closed ledger parsing:**
  - `locked()` (`line 132-152`) uses `writeFileSync(..., { flag: 'wx' })`, waits up to 5s without stealing stale locks, and releases in `finally`; an interrupted process leaves `paid-run-lock` behind, which fails closed.
  - `take()` (`line 155-169`) writes the SHA-256 hash of a `randomUUID()` token to a temp file, atomically links it with `linkSync`, and unlinks the temp file in `finally`, so readers never see a half-written hold or the plaintext token.
  - `own()` (`line 121-129`) rejects missing holds, mismatched PRs, missing tokens, wrong tokens, and legacy holds without a `token` field.
  - `week()` (`line 79-97`) refuses with exit 1 on malformed JSON, invalid dates, unknown `kind`, or non-finite/negative `usd`, preventing a corrupt ledger line from under-reporting spend.
  - `reserve` rollback (`line 244-246`) unlinks the hold only when this call created it (`token !== undefined`), leaving an existing hold intact if a `rerun` hits the cap.
- **Test non-tautology:** None of the tests in `classify.test.ts` or `paid-run.test.ts` are tautological; `paid-run.test.ts`'s `together()` harness genuinely exercises multi-process races on both `reserve` and concurrent `rerun` cap enforcement.

---

### Assessment of the Framing

- **For `packages/benchmark/src/line.ts`:** The adversarial framing is mostly right for pre-build stops, because host/network/Docker failures at `test-design` previously looked identical to catches. However, framing the invariant purely as "stopped before `build` vs at/after `build`" misses that the same host/Docker/network failure modes also occur at `build` and `verify`, where `classify` still counts them as `caught`. The deeper question is not just *which station* stopped the run, but *whether the refusal reason is a harness/environment fault rather than an item fault* (acknowledging that `packages/api`'s refusal taxonomy is out of scope for R131).
- **For `scripts/paid-run.ts`:** Framing it as an adversarial security boundary ("how would a session start a paid run, or merge, without holding the hold, or spend past the weekly cap?") is the wrong question for an advisory local script with no server-side/GitHub enforcement and an unauthenticated `--approved` flag. The script cannot stop a motivated party from running `gh` directly or passing `--approved`. The right question is whether it prevents **accidental** cross-session interference, lost-token mistakes, and concurrent cap races among cooperative sessions, and whether its escape hatch (`--approved`) is hard to trigger by accident and leaves an audit trail when used. Under that framing, the core locking and token design is solid, while Findings 1, 4, and 7 are the real gaps.
