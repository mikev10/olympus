# Triage of R46b's external reviews

Reviews: `2026-12-24-R46b-first-v2-publish-review-codex.md` (gpt-6-astra, counted on its third run; the first two failed on the ChatGPT account's usage limit) and `2026-12-24-R46b-first-v2-publish-review-gemini.md` (gemini-4-neon-medium, counted on its first). Bundle SHA-256 `0279dfb9d6769909ab9ed939f0f80c7df3a4b218feebadde889a14120056372f`, base `reviewed/R128`, head `c6dffc31`.

**Counts.** Codex: 4 findings. 3 hold in full or in part, and 1 is rejected (codex-4). Gemini: 7 findings. 5 hold in full or in part, 1 holds only in part and is otherwise rejected (gemini-4), and 1 holds in part (gemini-5). Both families raised 3 of these. Every finding held at least in part. The only ones rejected outright, in whole or in part, are tradeoffs against a policy the unit chose on purpose.

Verification: a subagent with fresh context checked findings A–F against the cited code. I ran the test the findings predict and three mutations of the loop, and reproduced the bundle fault named in gemini-5.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3, gemini-3 | The window test measures the constants, not the loop that uses them | both | holds in part: the code is right today, and the test would not catch it going wrong | fixed, c3eb7a83 |
| codex-1, gemini-1 | The `CHANGELOG.md` exclusion matches at any depth, so code under that name reaches no reviewer while the counts agree | both | holds | owned by a tooling PR (D-R46b-08) |
| codex-2, gemini-2 | Deleted and type-changed files get no section and are not counted | both | holds (predates this range) | owned by a tooling PR |
| gemini-5 | The loop is not in the bundle; SKILL.md went in whole, not as a diff; the timeout budget is unasked | gemini | holds in part | the SKILL.md fault goes to the tooling PR; the rest is recorded below |
| gemini-6 | A file new at the base is read from the working tree, not from HEAD | gemini | holds | owned by a tooling PR |
| gemini-7 | The self-checks only echo, and compare counts, not paths | gemini | holds in part: the skill makes a mismatch a stop, but by instruction only | owned by a tooling PR |
| gemini-4 | The inequality has no upper or lower bound, and fails some harmless schedules | gemini | holds in part | partly met by c3eb7a83; the rest rejected |
| codex-4 | The margin of two extra tries rejects schedules that already outlast 300 s | codex | holds as described, rejected | rejected: the margin is the policy |

## codex-3, gemini-3: the window test measured constants

**Checked.** In `release.ts`, the loop throws when the tries run out (`:243`) and waits between tries (`:244`). The published drive passed `REGISTRY_TRIES` and `REGISTRY_WAIT_MS` (`:263`), so the code was right. No test ever ran the loop until the tries ran out. With the loop capped at ten tries, or with exhaustion returning success, the constants-only test passed. Both mutations were run.

**Changed (c3eb7a83).** `installFromRegistry` now uses those two constants when the caller gives no schedule, and the published drive gives none. It also takes the pause function as an argument, so a test can record the pauses without waiting them out. The test runs the loop with its defaults against a stand-in registry that never serves the version. It expects 20 asks, 19 pauses of 30 s, pauses that add up to more than 300 s plus two pauses, and the refusal message. It fails with the tries set to 10, with the loop capped at ten, and with exhaustion returning success.

**Fixes considered:**
- Keep the explicit arguments and add a separate test of what happens when the tries run out. Rejected, because the published drive could still pass a different schedule from the one the test drives.
- Have the test read the schedule from the source text. Rejected as weaker than running the loop.

**Still open.** Someone could again add an explicit schedule to the published drive's call. That would show in its diff, and only a run against the real registry could catch it.

## codex-1, gemini-1: the changelog exclusion matches by name, at any depth

**Checked.** `SKILL.md` excludes `CHANGELOG.md|*/CHANGELOG.md` by name only, and the pattern matches at any depth. The section count uses the same list, so the two counts agree. Nothing in this bundle used that name for anything else, so this was a gap that could be used, not one that was.

**Not fixed here.** This file is session tooling, and tooling reaches v2 only through a `tooling/` PR (D-TOOLING-41's own route). The strongest fix is to exclude only the exact paths changesets writes (the root file and each package's root file), and to list every excluded path in the bundle header.

## codex-2, gemini-2: deletions are invisible

**Checked.** Both loops use `--diff-filter=ACMR`, at `:95` and `:178`. A deleted test file appears only in the diff stat (`:94`). This predates the range. **Owned by the same tooling PR:** emit a section for every `D` and `T` path, holding the base side of the deleted file.

## gemini-5: framing, in part

**What holds.** First, the loop wasn't shown: `-W` widens a diff only to the function around the change, and the constants sit outside `installFromRegistry`. That is how the generator is designed, and it was recorded when `-W` was chosen. The prompt asked about the loop without supplying it, which was a framing fault of this prompt.

Second, `SKILL.md` went in whole and not as a diff. That holds, and the cause was found while verifying this finding. Under Git Bash, `git cat-file -e "reviewed/R128:.claude/..."` fails, because MSYS rewrites an argument whose path part starts with a dot into a Windows path list (reproduced). The generator then treats the file as new and copies it whole from the working tree. Any modified file under `.claude/`, `.github/` or `.changeset/` meets the same fate, so a workflow change would reach reviewers with no diff to show what changed. **Owned by the tooling PR:** test whether the file existed at the base with `git ls-tree "$B" -- "$f"`, or run the generator with `MSYS_NO_PATHCONV=1`.

**What does not hold.** The concern about time limits: the job running the published drive allows 45 minutes (`release.yml:158`), its test allows 30 (`published-install.test.ts:14`), and the pauses add up to 570 s.

## gemini-6: a file new at the base is read from the working tree

Holds (`:102`, `cat "$f"`). This session's bundle was built from a clean tree (`git status` empty), so nothing leaked into it. **Owned by the tooling PR:** use `git show "HEAD:$f"`.

## gemini-7: the checks only echo

Holds in part. The checks print FAIL and exit 0. The skill makes a mismatch a stop, but only by instruction. The comparison is count against count, so a dropped file and a stray `=====` line can cancel each other out. **Owned by the tooling PR:** move the generator and its checks into a committed script that exits non-zero, and compare path lists rather than counts.

## gemini-4: the inequality's bounds

**What holds.** There is no upper bound. Against the real limits (45 minutes for the job, 30 for the test, 570 s of pauses), the schedule fits with room to spare. Running the loop (c3eb7a83) now also pins the exact pauses, so the extreme values the reviewer constructed fail the new test's equality check.

**Rejected.**
- Negative constants: not a realistic edit.
- The suggestion that a longer pause interval should pass: the policy is at least two tries after the cache expires, and the test keeps that policy.
- Exponential backoff: not what this code does.

## codex-4: the margin

The reviewer itself says the assertion implements the stated policy correctly. The margin of two tries to spare is deliberate (D-R46b-06): a try that lands just as the cache expires may still read the cached list. **Rejected.**

## Merge conditions

See the report at the end of the session. The triage and the fix are committed on `unit/r46b`, and the acceptance run follows the last fix.
