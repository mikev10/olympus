# External review of R124, gemini, 2027-01-02

The Gemini family's review of R124, which counts what merged units let through, what triage rejected, and what sessions decided without asking. The triage of this review and its Codex companion is `2027-01-02-R124-merged-unit-counts-triage.md`.

## Source

- **Reviewer:** `gemini-4-neon-medium` (the manifest's `modelReported`, equal to `modelRequested`). Family: `gemini`. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported. Nothing was billed. Outcome `counted`: 48,652 input tokens against a floor of 27,039, and all four bundle markers echoed.
- **Cross-family agreement:** raised by Codex too: gemini-1 (codex-1), gemini-2 (codex-2), gemini-3 (codex-9), gemini-4 (codex-4), gemini-5 (codex-7), gemini-6 (codex-8, and codex-3 for issue text), gemini-7 (codex-5), gemini-8 (codex-6), gemini-9 (codex-10), gemini-10 (codex-7), gemini-12 (codex-11), gemini-13 in part (codex-3 for the rate's pending picks, codex-2). Raised by Gemini alone: gemini-11 (reverts), gemini-14 (unchecked JSON from `gh`), gemini-15 (unknown keys in the judgments file), and gemini-13's distinct-issue counts.
- **Date:** 2027-01-02
- **Bundle:** `2027-01-02-R124-merged-unit-counts-review-bundle.txt`, SHA-256 `5aad892020f533635ad6d1f3d138a4c90d6413e8f704d542a61af9a220549773` (the manifest's `bundleSha256`), base `aea4a619` (`reviewed/R135`), head `e7984f8e` (the unit's tip when it shipped). It held every new file in full (the counting script under `scripts/merged-unit-counts/`, its tests, `docs/counts/`) and each modified file as a function-context diff. Left out by construction and named in its header: `docs/decisions/`, `docs/reviews/`, `docs/plan/`. Prompt: `2027-01-02-R124-merged-unit-counts-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle's new-side files, not located in the repository; each was treated as a hint and the construct it names was read instead.
- **Prior context and lookups:** the reply says it had none and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 5 are answered in the fifteen findings; item 6 has a section of mechanisms assessed as sound, and item 7 a section on the framing, which it calls "partially mismatched" and answers with two questions of its own. No numbered item came back empty.

---

reviewed/R135
e7984f8e
scripts/merged-unit-counts/triage-table.ts
dffae3c5cf2d148aad4588428405d6c2

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

1. **`scripts/merged-unit-counts.ts:34`, `scripts/merged-unit-counts/judgments.ts:89-112`, `docs/counts/judgments.json:1-355` — factually wrong — high**
   - **Issue:** Directly violates the invariant *"An agent may not be judged by an artifact it can write."* `judgments.json` is read from the working tree with no provenance or author verification, and in the bundle itself all 19 `rereads`, 16 `comments`, and 39 `reversals` were written by sessions (`docs/counts/README.md:107-125`), while `escapeChecks` is empty (0 of 5 checked). A session writing `judgments.json` can set `holds: "does-not-hold"`, `kind: "status"` (removing stops from the `questions` denominator), `by: "not-a-reversal"`, or `verdict: "not-caused"` with `by: "maintainer"`. Additionally, `judgments.ts:91-96` and `count.ts:127-130` never verify that `rereads[k].commit` matches the unit's actual squash commit, so a re-read against a later post-fix commit (or any non-empty string) is accepted.
   - **Resolution:** Require maintainer-authored judgments (e.g., separate human-verified judgments from session-drafted ones, or verify git commit signature/author on `judgments.json` read from `--ref` rather than the working tree) and validate `rereads[k].commit === unit.commit` in `count.ts`.

2. **`scripts/merged-unit-counts/sample.ts:10-22`, `scripts/merged-unit-counts/count.ts:118-126` — factually wrong — high**
   - **Issue:** Sample picks for rejected findings can be steered trivially before committing a triage file. `SALT` (`"merged-unit-counts/1"`) and `RATES.rejected` (`1 / 8`) are public constants in the repo, and the hash key is `rejected:${table.file}#${row.finding}` — where the session chooses both the triage filename slug (`table.file`) and the first cell text (`row.finding`, which is free-form; e.g. `codex-2, gemini-1 (step 5)` in `docs/counts/judgments.json:45`). A session can vary the finding label or filename slug until `picked()` returns `false` for dubious rejections (87.5% chance per try) and `true` for trivially invalid findings (~8 tries), driving the re-read hold rate toward 0%.
   - **Resolution:** Keep the sampling salt secret until after the commit is tagged (e.g., derive it from a maintainer-supplied seed or the hash of a later maintainer-signed tag/commit), and normalize/constrain the finding key format.

3. **`scripts/merged-unit-counts/triage-table.ts:57-62, 98` — factually wrong — high**
   - **Issue:** `outcomeClass` only classifies a row as rejected if the `Outcome` cell contains the exact word `reject` or `rejected` (`/\breject(ed)?\b/i`). Any natural synonym (`declined`, `dismissed`, `won't fix`, `no change`, `out of scope`, `documented limit`, `not a defect`, `false positive`, `deferred`, `rejects`, `rejection`) is silently classed as `'other'` and disappears from the rejection count. Meanwhile, `readTriage` parses the `Verdict` column (`triage-table.ts:98`) and never uses it anywhere — so `Verdict: does not hold | Outcome: no change` silently passes as `'other'`. Conversely, a fixed finding whose outcome mentions the word `reject` (e.g., `fixed: reject invalid input`) is falsely counted as `rejected-in-part`.
   - **Resolution:** Require an explicit, closed vocabulary for `Outcome` (and/or cross-check against `Verdict`), and send any row whose `Outcome` is not recognized as fixed/accepted/issue-filed/rejected to `unread` rather than defaulting to `'other'`.

4. **`scripts/merged-unit-counts/triage-table.ts:71-79, 90-92` — factually wrong — high**
   - **Issue:** Silent truncation and dropped tables (fails open):
     - `readTriage` breaks on the **first** table containing `Verdict` and `Outcome` (`triage-table.ts:77`). If a triage record has separate tables per review family (e.g. one for Codex, one for Gemini), every table after the first is silently ignored with no entry in `unread`.
     - Inside the table loop (`triage-table.ts:90-92`), `if (row === null) break;` silently stops reading at the first blank line, comment, or row missing a leading `|`. Every subsequent row is dropped without being listed in `unread`.
     - Line `header + 1` is blindly skipped (`triage-table.ts:90`) without checking that it is a Markdown separator row (`|---|`).
   - **Resolution:** Scan all tables in the file with `Verdict`/`Outcome` columns, verify `lines[header + 1]` is a separator row, and record unexpected non-table interruptions or extra tables as `unread` (or parse all of them).

5. **`scripts/merged-unit-counts/asked.ts:19-33` — factually wrong — high**
   - **Issue:** Reversal detection fails open on ordinary Markdown prose:
     - Both `ENTRY_ID` and `REVERSAL` must appear on the **same physical line** (`asked.ts:27`). Because decision records are hard-wrapped at ~80 columns, any sentence where the reversal verb and the `D-...` ID land on adjacent lines is silently missed.
     - `ENTRY_ID` (`asked.ts:19`) only matches `D-...-\d{2}` (two digits only, and never `A-...` amendment IDs), even though `decisionEntries` (`asked.ts:41`) allows `\d+` and `docs/counts/judgments.json` contains `A-*` entries.
     - `REVERSAL` (`asked.ts:20`) misses common phrasing (`replaces`, `reverted`, `amended`, `changed`, `overridden`, `overriding`, `reversing`, `superseding`, `undone`).
     - Any reversal written on a `- **Reverse:**` line is skipped by `REVERSE_LINE` (`asked.ts:22`).
   - **Resolution:** Match across paragraphs/sentences rather than single wrapped lines, align the ID pattern with `decisionEntries` (including `A-*` if amendments count), and expand the verb set or require structured reversal metadata.

6. **`scripts/merged-unit-counts/collect.ts:92-108`, `scripts/merged-unit-counts/escapes.ts:42-59, 81-101` — factually wrong — high**
   - **Issue:** Multiple fail-open paths in escape attribution:
     - `collect.ts:103` calls `run('git', ['blame', ...], true)` (`allowFail = true`). If `git blame` fails (renamed/deleted file, out-of-range line, unreferenced commit SHA), the error is silently swallowed (`blamedTo: null`) and never listed as an unread/failed blame.
     - `LINK` (`escapes.ts:42`) only matches 40-char full lowercase SHAs (`/blob/[0-9a-f]{40}/...#L\d+`). GitHub links using a branch (`/blob/v2/...#L12`), tag (`/blob/reviewed/R15/...#L12`), or short SHA are silently ignored (and do not match `BARE` either because they use `#L` instead of `:`).
     - `escapesOf` (`escapes.ts:87`) and `blames` (`collect.ts:99`) only scan `issue.title` and `issue.body`, ignoring issue comments — where root-cause unit IDs and blamed lines are frequently identified after filing.
     - An issue labelled `enhancement`, `documentation`, or `question` (without `bug`) is silently dropped from both `escapes` and `notClassed` (`escapes.ts:90-95`); a session filing a defect under `enhancement` hides it completely.
   - **Resolution:** Surface failed `git blame` invocations in an unread/unblamed list; match branch/tag/short-SHA GitHub blob links (blaming branch links at the pre-issue `v2` commit); consider scanning issue comments or documenting the body-only scope explicitly.

7. **`scripts/merged-unit-counts/collect.ts:42, 49-55, 138-144`, `scripts/merged-unit-counts/escapes.ts:77-79` — factually wrong — medium**
   - **Issue:** Missing or slightly misformatted records are silently skipped (violates fail-closed):
     - `mergedUnits` (`collect.ts:42`) silently drops any reachable `reviewed/<id>` tag whose ID is not matched by `statusIds` (`/^\| ([A-Z][0-9]+[a-z]?) \|/gm`, `escapes.ts:78`). Adding bolding (`| **R50** |`), extra spaces, or omitting a row in `docs/plan/STATUS.md` (which a session can edit) drops the unit from all counts with no warning.
     - `files()` (`collect.ts:49-55`) uses non-recursive `git ls-tree --name-only` and filters `docs/reviews` to `/-triage\.md$/` (`collect.ts:138`). A triage record in a subdirectory or named differently is silently ignored, and the script never checks that each merged unit has a triage record or decision record (`docs/counts/merged-units.md:22` silently has 126 decision records for 128 merged units).
   - **Resolution:** List reachable `reviewed/*` tags absent from `STATUS.md`, merged units lacking a triage or decision file, and non-matching files under `docs/reviews/` in the report's gaps section.

8. **`scripts/merged-unit-counts/collect.ts:16, 128-132` — factually wrong — medium**
   - **Issue:** Overnight stop detection (`select(.body | startswith("Overnight"))`) is trivially bypassed by leading whitespace, Markdown formatting (`**Overnight:**`, `## Overnight:`), lowercase (`overnight:`), or different phrasing (`Lane 1 stopped:`). It also queries only `repos/${repo}/issues/comments`, missing stop questions written in PR bodies or PR review bodies.
   - **Resolution:** Normalize leading whitespace/Markdown and match case-insensitively (e.g., `/^\s*[#*_>-]*\s*overnight\b/i`), and check PR descriptions / review bodies or enforce a structured label/marker.

9. **`scripts/merged-unit-counts/escapes.ts:106-114`, `scripts/merged-unit-counts/collect.ts:110-117` — factually wrong — medium**
   - **Issue:** `runClass` treats `skipped` and `neutral` as `PASSED` (`escapes.ts:106`). A merge commit whose CI workflows were all `skipped` (e.g., via path filters or `[skip ci]`) is counted as `passed` rather than `unfinished` or `skipped`, violating fail-closed. In addition, `collect.ts:113` hardcodes `.head_branch == "v2"` and omits `--paginate` (truncating silently if >100 runs exist for a SHA).
   - **Resolution:** Require at least one `success` run for `'passed'` (treating all-`skipped`/`neutral` as its own class or `'unfinished'`), add `--paginate`, and parameterize the branch name.

10. **`scripts/merged-unit-counts/count.ts:86-90, 143` — factually wrong — medium**
    - **Issue:** `atGateAfterCutoff` checks `mergedAfter.has(candidateUnit(r.file) ?? '')`. Any merge-gate reversal recorded in `docs/decisions/amendment-*.md` (or any file not matching `docs/decisions/<id>.md` or `docs/reviews/<date>-<id>-...-triage.md`) yields `candidateUnit(...) === null` and is silently excluded from `atGateAfterCutoff`. Furthermore, `asked.ts:28-30` counts **matching lines**, not distinct reversals: in `docs/counts/merged-units.md:23, 245-283`, 6 of the 7 `maintainer-at-gate` counts are actually 3 reversals counted twice each (`F2.md:64,170`, `F3.md:19,93`, `R20.md:103,143`), and two identical lines in the same file collide on the same `${file}#${digest}` key.
    - **Resolution:** Associate reversals with the reversed entry's unit ID (or record the date/unit in `judgments.json`) rather than only the file's basename, deduplicate by reversal event rather than line, and include an occurrence index in the key if identical lines can occur.

11. **`scripts/merged-unit-counts/escapes.ts:117-126` — unclear / tradeoff I would have made differently — medium**
    - **Issue:** `revertsOf` only detects reverts whose commit body contains `This reverts commit <full-40-char-sha>` or whose subject starts with `Revert "<exact original subject>"`. GitHub's "Revert" PR button writes `Reverts owner/repo#NNN` in the body, and any minor edit to the revert PR title (or subject truncation) causes `revertsOf` to miss the revert. Also, filtering by `ms(c.date) > ms(unit.mergedAt)` can fail on same-second commits or clock skew when `commits` is already in first-parent ancestry order.
    - **Resolution:** Use commit position in the first-parent log instead of timestamps, and also match `Reverts <repo>#<pr>` (using the PR number from the squash commit's `(#NNN)` suffix) or flag any commit whose subject starts with `Revert` for hand-checking.

12. **`scripts/merged-unit-counts/test/counts.test.ts:161-162` — factually wrong (tautological test) — medium**
    - **Issue:** The test for sample-gated rereads asserts:
      `expect(reread === undefined ? 'not picked' : reread.holds).toBe(result.rejected.sample.includes('2026-10-01-R1-one-triage.md#codex-1') ? 'holds' : 'not picked');`
      It never pins whether the key is in or out of the sample (7/8 chance it is not picked), so it only exercises one branch and would pass even if `count()` returned `sample: []` and `rereads: []` unconditionally. In addition, `collect.ts`, `wilson()`, `cells()`, `candidateUnit()`, and `offSample` have no tests.
    - **Resolution:** Construct two explicit keys—one verified to be `picked === true` and one `picked === false`—and assert directly that the picked one appears in `rereads` and the unpicked one appears in `offSample` (and not `rereads`). Add integration tests against a temporary git repo for `collect.ts`.

13. **`scripts/merged-unit-counts/render.ts:43-44, 61-62, 68` — factually wrong — low**
    - **Issue:**
      - `render.ts:62` labels `notClassed.length` as *"Issues naming a unit with no type label, in no count | 39"*, but `notClassed` is flattened across units (`render.ts:44`), so it counts `(unit, issue)` pairs rather than distinct issues (e.g., `#30`, `#78`, `#109`, `#169` are each counted 3–5 times in `docs/counts/merged-units.md`). Similarly, `Escapes | 26` counts `(unit, issue)` pairs across fewer distinct issues (`#365` is counted 3 times; `#93`, `#259`, `#264`, `#273` twice each).
      - `render.ts:68` computes the Wilson interval for rejected findings over `rj.rereads.length` instead of flagging when `rj.rereads.length < rj.sample.length`; if a rerun adds unread picks (or only favorable picks are judged), the rate hides selection bias in the headline figure.
    - **Resolution:** Report distinct issue counts alongside `(unit, issue)` attribution counts, and display the re-read rate as incomplete (or give worst/best-case bounds) when `rereads.length < sample.length`.

14. **`scripts/merged-unit-counts/collect.ts:82, 114, 131` — a tradeoff I would have made differently (TypeScript escape hatches) — low**
    - **Issue:** External JSON from `gh api` is cast directly with `JSON.parse(l) as IssueNode`, `as RunRecord`, and `as CommentRecord` without runtime validation. If GitHub's API returns an unexpected shape or `null` field (or if `comments(last: 1)` in `collect.ts:64` is followed by a non-closing comment like "Thanks!", hiding the real closing comment), the script either crashes later with an opaque error or silently misclassifies `closer`.
    - **Resolution:** Validate parsed `gh` records with small runtime guards (matching the style in `judgments.ts`), and inspect the last few comments (or comments near the `CLOSED_EVENT` timestamp) for `closingNamed`.

15. **`scripts/merged-unit-counts/judgments.ts:89-112` — unclear — low**
    - **Issue:** The file header (`judgments.ts:4-5`) claims *"a file that holds anything else is refused whole,"* but `parseJudgments` silently ignores unknown top-level sections and unknown properties on entries (including a stray `outcome` on a `status` comment). A typo like `reread` or `escapeCheck` at the top level, or `hold` on an entry, is caught only if a required key is missing.
    - **Resolution:** Reject unexpected keys on the root object and on each judgment entry.

---

### Assessment of Mechanisms (Item 6)

Mechanisms assessed as **sound**:
- **Git-object reads at `--ref` (`collect.ts:34-55, 134`):** Reading repository files from git objects at a resolved commit SHA (`head`) rather than the working tree prevents uncommitted local edits from silently altering historical record reads, and pins the commit in the rendered output.
- **Boundary matching in `namesUnit` (`escapes.ts:30-32`):** Using `(?<![A-Za-z0-9])` and `(?![A-Za-z0-9])` accurately avoids substring collisions (`R5` vs `R5a`, `R50`, `XR5`).
- **Enum and non-empty string validation in `parseJudgments` (`judgments.ts:53-112`):** Required fields are strictly validated against closed string unions and fail closed by throwing on invalid values or missing sections.
- **Orphan judgment detection (`count.ts:145-152`):** Judgments whose keys do not match any read record are excluded from all counts and explicitly listed under `Judgments that name no record`.
- **Append-stability math in `sample.ts` (`picked`) and `wilson()` (`render.ts:11-19`):** Hashing each key independently preserves earlier picks when new records are added, and `rate * 2 ** 32` is exact for `1/4` and `1/8`. The vulnerability is public salt + agent-chosen keys (Finding 2), not the hashing or interval math.
- **Greek-name invariant:** No Greek names appear in code, type names, file paths, config keys, or string literals; `repoName()` resolves the repository name dynamically via `gh repo view`.

---

### Assessment of the Framing (Item 7)

**The adversarial framing is partially mismatched to the architecture of this script.**

The prompt pairs two premises:
1. Invariant: *"An agent may not be judged by an artifact it can write."*
2. Threat model: the session writes the triage tables, decision records, overnight comments, issue bodies/closing comments, **and** `docs/counts/judgments.json`.

If the party being measured authors almost every input the script parses—plus the judgment file that overrides rule limitations—no parsing rule inside `scripts/merged-unit-counts/` can enforce that invariant. Treating this as a script-hardening problem alone misses the structural issue: **the trust boundary is outside the script.**

The better questions to ask for deciding whether a session may merge a low-risk unit on its own are:
1. **Separation of untrusted vs. unforgeable evidence:** Which figures come strictly from artifacts the session cannot write (CI runs on `v2`, reverts, maintainer-labelled `bug` issues, maintainer-written `escapeChecks`), and are they kept visibly separate from figures derived from session-authored prose and session-authored judgments? Right now, the only human-verified check (`escapeChecks`) is at 0 of 5, while all 74 other judgments were written by sessions of the same model family being evaluated.
2. **Survivorship and silent-omission bias ("the easiest path"):** Rather than a session grinding SHA-256 hashes, the realistic failure mode is convenience drift—unlabelled issues, defects fixed in later units without opening a `bug` issue, merge-gate pushback given verbally and never written into `docs/decisions/`, non-standard `Outcome` wording in triage tables, and hard-wrapped reversal sentences. The script should aggressively surface *missing expected records* (merged units without triage/decision files, failed blames, skipped CI runs, non-standard triage outcomes) so that format drift fails closed instead of reading clean.
