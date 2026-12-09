# External review of R42, gemini, 2026-12-08

The review of R42, getting-started docs and readable readiness, by the Gemini family, as the runner wrote
it. The header above the rule is the only text added. The verdict on each finding is in
`2026-12-08-R42-getting-started-readable-readiness-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`,
  offering no tools. `cleanRoom` is `null` because an API call loads no local configuration. One request
  was sent, at the flex tier.
- **Cross-family agreement:** codex raised the same mechanism as gemini-1 (codex-1), gemini-2 (codex-3),
  gemini-3 (codex-4), gemini-4's claims beyond the record (codex-7), gemini-5 (codex-8 for the format
  characters, codex-5 for the entry's coverage), and gemini-9 (codex-6). gemini-4's duplicated passage,
  gemini-7, and gemini-8 were raised by gemini alone. gemini-6 is named in codex's closing paragraph, not
  as a finding.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R42-getting-started-readable-readiness-review-bundle.txt`, SHA-256 `827183a42851d1b91fd8816bea9309c3db1c7ef393254771ed49a1eeacd2e3f1` (the
  manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `ba7fcc9` (the unit's tip when the
  bundle was built, before the review files were committed). It held 20 files: every new file in full and
  every modified file as a diff showing each changed function whole. `docs/decisions/`, `docs/reviews/`,
  `docs/plan/`, and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-08-R42-getting-started-readable-readiness-review-prompt.txt`.
- **Prior context and lookups:** it stated "Prior context: none. Lookups performed: none." That is a
  self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 5, 6, and 7 were answered. Item 4, language escape hatches,
  came back empty: nothing was reported and nothing was said to have been looked for. Item 2, tautological
  checks, was answered only through the test-gap findings.
- **Citations:** line numbers refer to positions in the bundle, not the repository. Each was treated as a
  hint to the construct it describes, and the construct was read.

---

Prior context: none. Lookups performed: none.

reviewed/R97
ba7fcc9
packages/readiness/test/derive.test.ts
4845460653281a4f66683aa7ed43d628

---

### Findings

1. **`packages/cli/src/cli.ts:511-524`, `packages/cli/src/cli.ts:615-624` — factually wrong — high**
   - **Issue / bypass**: When a host sends a `summary` event that does not match the `report` event that follows, the client only checks `summary.commit === fields.commit` (`cli.ts:619`). It never checks `summary.level` or `summary.heldBy` against `fields.ceiling`. A host sending `{ commit: 'c0ffee', level: 2, heldBy: { kind: 'scan-limit' }, gaps: [], advisory: [] }` followed by a `report` whose `ceiling` is `{ kind: 'scanned', level: 0, heldBy: { kind: 'probe', probe: 'build.install' } }` causes the CLI to print `readiness of c0ffee: ceiling L2, every probe the ceiling reads is supported, and no scan grants L3` — contradicting `--json` on the same report.
   - `summaryLines()` (`cli.ts:511-524`) also accepts internally contradictory summaries:
     - `level: 0` (or `1`) with `heldBy: { kind: 'scan-limit' }` and a gap at `holdsBelow: 1` (prints "every probe the ceiling reads is supported, and no scan grants L3" above a list of gaps to fix).
     - `level: 2` with `heldBy: { kind: 'probe', probe: 'build.install' }` and `gaps: []` (prints "ceiling L2, held by build.install" with no gaps).
     - `level < 2` with `heldBy: { kind: 'probe', probe: 'fake.probe' }` where `'fake.probe'` is not in `gaps` at `holdsBelow === level + 1`.
   - **Resolution**:
     - In `summaryLines()`, require `level === 2` iff `held.kind === 'scan-limit'`, and when `level < 2`, require `held.kind === 'probe'` with a matching entry in `bearing` at `g.probe === held.probe && g.holdsBelow === level + 1`.
     - In `readiness()`, verify `summary.level` and `summary.heldBy` match `fields.ceiling.level` and `fields.ceiling.heldBy` before printing the summary; otherwise fall back to printing the full report.

2. **`packages/conformance/src/registry/readable-first-run.ts:124-169`, `packages/api/test/examples.test.ts:81-93` — factually wrong (test gap) — medium**
   - **Issue / bypass**: `I9.refused-create-names-each-starting-model` claims to prove that each task names the model "as the driver seated for that task resolves its role's tier", but it only checks the driver family (`split('/')[1]`) for `spec-drafter` and `spec-critic`, and only checks `split('/').length === 3` for every other task (`readable-first-run.ts:138-143`). It never checks the resolved model name (the third segment) or that roles at different tiers (`fast`, `standard`, `deep`) resolve to different models. Likewise, `examples.test.ts:88-90` runs with `StubDriver`, which resolves every tier to the same model string.
   - **Concrete bypass**: Replacing `tierFor(resolved.scope, task.station, ...)` in `packages/api/src/run.ts:913` with a hardcoded `'standard'` breaks `startingModel` for every `deep` (e.g., `reviewer`) and `fast` role while leaving both `I9.refused-create-names-each-starting-model` and `examples.test.ts` passing.
   - Additionally, `I9.refused-create-names-each-starting-model` calls `admitRun()` in-process and feeds a hand-built `fetch` response to `runCli()`, bypassing `createApiServer`; dropping `startingModel` in the HTTP route's refusal serialization would still pass this entry.
   - **Harmless-change fragility**: Line 163 asserts exact task-line punctuation/formatting (including `×` and `, starts on `), and line 166 asserts exact prefixes for the typical-cost line; minor copy or formatting edits break the assertion.
   - **Resolution**: Configure the conformance test's driver(s) to return distinct model names per tier, assert the resolved model for at least two distinct tiers (e.g., `standard` for `builder` and `deep` for `reviewer`), and run the `create` refusal through `createApiServer` over HTTP.

3. **`packages/conformance/src/registry/readable-first-run.ts:58-94` — unclear (test gap and brittleness) — medium**
   - **Issue / bypass**:
     - `I9.readiness-prints-what-the-host-derived` is registered under I9 (client does not decide what the runtime decides), but it only runs the real server against the real CLI. Deleting `res.write('event: summary...')` in `packages/api/src/http/server.ts:751` and computing `summarize(report)` inside the CLI would still pass this entry.
     - It only tests an L0 ceiling (`build.install`, `testing.coverage`, `style.lint`) and L2 (all supported). It never tests an L1 ceiling or a missing probe; dropping `L1_PROBES` (or `L2_PROBES`, depending on which contains `testing.coverage`) from `HOLDS_BELOW` in `packages/readiness/src/summary.ts:39-42` would leave this entry passing.
     - The title claims `--json` prints the report "byte for byte what the scan returned", while line 85 compares `JSON.stringify(JSON.parse(whole.stdout)) !== JSON.stringify(report)` (which ignores whitespace rather than checking byte-for-byte, and depends on object key order).
   - **Harmless-change fragility**: Lines 72–81 and 90 hardcode exact prose headings (`to reach L1, fix:`, `to reach L2, fix those and:`, `above L0 is refused at admission`, `every probe the ceiling reads is supported, and no scan grants L3`) and exact 2-space indentation. Any harmless wording adjustment breaks conformance and encourages weakening the entry.
   - **Resolution**: Add a case where the server omits (or mismatches) the `summary` event and assert the CLI falls back to the raw report rather than deriving a summary locally, add an L1-ceiling case, and assert structure/ordering without locking every phrase of prose.

4. **`README.md:266-293` — factually wrong — medium**
   - **Issue (a — duplicated/spliced paragraph, `README.md:289-293`)**: At the end of the Workflows paragraph, leftover text from the previous version was not removed: `...a token that holds it can rewrite the repository's CI. The repository must allow merge commits, and the base branch must not require linear history, because integration uses a two-parent merge commit. For a first trial, create a throwaway olympus-trial branch, push it to GitHub, and use it as the base instead of an important main branch. Check out that branch before...` — duplicating `README.md:269-281`.
   - **Issue (b — claims exceeding `docs/proof/r42/github-answers.md`)**:
     - `README.md:266-269`: *"Creating the run branch is governed by the rules whose pattern matches `factory/<run-id>`, and by no other: a rule on the base branch alone does not stop it, and a rule that restricts creating `factory/**` branches does."* `github-answers.md:34-36` explicitly notes that classic branch protection rules, ruleset bypass lists, and organization-owned repositories were **not measured** — only repository rulesets on a personal private repository were tested.
     - `README.md:287-288`: *"Removing a workflow file, and changing any other file under `.github/`, need no more than Contents."* The probe (`docs/proof/r42/github-probe.mjs.txt:68-73`, `github-answers.md:22-23`) only tested **adding** `.github/olympus-probe.txt` (not editing or removing other `.github/` files) and only tested branch creation via the Git Data API (`POST /git/blobs`, `/trees`, `/commits`, `/refs`). It **never tested opening or merging a pull request** (`github-answers.md:36`), which `integrate` also requires. Similarly, it did not test with Workflows enabled to confirm Workflows is sufficient through merge.
   - **Resolution**: Delete the duplicated sentences at `README.md:289-293`. Scope the branch-rule sentence to rulesets (or measure classic branch protection), and qualify the `.github/` and workflow-removal sentences to what the probe actually measured (or extend the probe through PR creation and merge).

5. **`packages/cli/src/cli.ts:457-465`, `packages/cli/src/cli.ts:526-529`, `packages/conformance/src/registry/readable-first-run.ts:96-122` — a tradeoff I would have made differently — low**
   - **Issue**: `printable()` strips 7-bit escape sequences and all `\p{Cc}` control characters except `\n`, which stops ANSI/VT100 terminal control sequences. However, it leaves Unicode format characters (`\p{Cf}`, including Bidi overrides such as `U+202E` RIGHT-TO-LEFT OVERRIDE) and Unicode line/paragraph separators (`U+2028`, `U+2029`) intact. A scanned repository's tool output in `probe.detail` can use `U+202E` to visually reorder text on its line, or `U+2028`/`U+2029` to break lines in terminals that render them as line breaks without passing through `gapText`'s `.split('\n')` (bypassing the 4-space continuation indent so a line can start at column 0 like a runtime heading).
   - In `I7.readiness-summary-carries-no-control-sequence` (`readable-first-run.ts:96-122`), `HOSTILE_DETAIL` only tests BEL-terminated OSC (not ST-terminated `ESC \` or unterminated OSC), no C1 controls (`\x9b`), and no advisory/security-check fields; replacing `\p{Cc}` with a C0-only regex would still pass the conformance entry. Meanwhile, lines 112–115 hardcode exact indentation and tab-to-space expansion, so changing tab handling or indentation breaks the entry.
   - **Resolution**: In `printable()`, normalize `[\u2028\u2029]` to `\n` and strip Bidi/format controls (`\p{Cf}`, or at least `[\u200e\u200f\u202a-\u202e\u2066-\u2069]`). Expand `HOSTILE_DETAIL` in the I7 conformance entry to include an ST-terminated OSC and a C1 control.

6. **`packages/cli/src/cli.ts:286-289` — unclear — low** *(medium if task IDs are unvalidated)*
   - **Issue**: `taskLine()` interpolates `task.task` directly into stderr without `printable()`. `task.task` originates from the task graph (`--graph`), which lives in the run's workspace (controlled by the untrusted party in the threat model).
   - **Confidence & what to check**: Uncertain because task-ID validation in `@olympus-ai/core` / `admitArtifacts` is not in the review bundle. If task IDs are restricted to a safe alphabet (e.g. `[a-zA-Z0-9._-]+`), there is no bypass; if arbitrary strings are permitted, a workspace's `graph.json` can inject escape sequences, `\r`, or `\n` into `create`'s cost-refusal output to overwrite or spoof the printed model or cost.
   - **Resolution**: Verify task-ID character restrictions in the graph validator, and pass `task.task` through `printable()` in `taskLine()` as defense in depth.

7. **`README.md:751-756` vs `packages/cli/src/cli.ts:548-555` — factually wrong — low**
   - **Issue**: `README.md:752-756` states that `--manifest` prints a line for each security check in the summary and under `securityChecks` with `--json`: "`finished` with how long it took and how many findings the commit already holds, `unreadable` for a report the runtime could not read, or `no-result` with the reason for a scan that was stopped at its timeout or could not run." In `packages/cli/src/cli.ts:554`, the summary line on stdout collapses both `unreadable` and `no-result` into `  ${id}: did not finish with a readable report` — neither the outcome name nor the reason is printed in the summary (they appear on stderr via `precheckProblem` and in `--json`).
   - **Resolution**: Either print the outcome and sanitized reason in `summaryText()` or clarify in `README.md` that `unreadable`/`no-result` and the reason are printed on stderr and in `--json`.

8. **`packages/cli/src/cli.ts:613-615` — a tradeoff I would have made differently — low**
   - **Issue**: If a host sends a `summary` SSE event whose `data` is not valid JSON, `JSON.parse(data)` throws out of the stream handler into `runCli`'s top-level `catch` (`cli.ts:838`), printing `could not reach the API: ...` and exiting `2`, instead of treating the summary as unreadable and falling back to printing the `report` in full as documented at `cli.ts:569-571`.
   - **Resolution**: Guard `JSON.parse(data)` on `summary` events with `try/catch` and leave `seen.summary = undefined` on parse failure so the fallback path runs.

9. **`packages/api/test/readme.test.ts:29-46`, `packages/api/test/readme.test.ts:68-103` — a tradeoff I would have made differently — low**
   - **Bypasses**:
     - `fencedBlocks()` only matches column-0 fences (`/^```(.*)$/u`), silently ignoring indented fences inside list items and silently dropping an unclosed fence.
     - `bashOnly` (`readme.test.ts:73`) checks `/\$[A-Z_]+\b/u`, which does not match `${VAR}`, `&&`, `FOO=bar cmd`, or `$(...)` in `sh` blocks.
     - The tier-table check (`readme.test.ts:90-103`) never inspects the header row, so swapping the `Claude Code driver` and `Codex driver` column headers while keeping the cell values in place still passes.
   - **Harmless-change fragility**: Adding a fenced block with any tag outside `['bash', 'powershell', 'sh', 'text', 'yaml', 'json']` (e.g. `ts`, `diff`), wrapping the prose between a `bash` and `powershell` block onto two physical lines (`prose.length <= 1`), or adding a fourth column to the tier table fails the test.
   - **Resolution**: Verify the tier table's header row explicitly, count paragraphs rather than physical lines between `bash` and `powershell` blocks, and fail on unclosed fences.

---

### Mechanisms Assessed as Sound

- **`printable()` against C0/C1 control characters and 7-bit ANSI/VT100 sequences (`packages/cli/src/cli.ts:457-475`)**: Because the final `.replace(/[^\P{Cc}\n]/gu, '')` removes every C0 and C1 control character except `\n`, no `ESC`, `BEL`, `BS`, `CR`, or 8-bit `CSI` (`\x9b`) can survive — including through nested or split escape sequences — while `OSC_SEQUENCE`, `CSI_SEQUENCE`, and `OTHER_ESCAPE` strip standard sequence bodies beforehand.
- **`summarize()` (`packages/readiness/src/summary.ts`)**: Derives gaps server-side from the canonical `PROBES`, `L0_PROBES`, `L1_PROBES`, and `L2_PROBES` lists, treats missing probe results as `missing` (fail closed), separates advisory probes from ceiling-bearing ones, and adds no new observations. `packages/readiness/test/derive.test.ts:84-91` exhaustively checks every `CEILING_BEARING` probe against `deriveCeiling`.
- **`startingModel()` and `withStartingModels()` (`packages/api/src/run.ts:893-936`)**: Shares the exact resolution path with `likelyCost()`, resolves from `engine.resolveCapabilities` + `tierFor` at zero iterations/retries + `driverOfTask`, and preserves `worstCase`'s USD totals and call counts unchanged.
- **SSE ordering (`packages/api/src/http/server.ts:750-753`)**: Computes `summarize(report)` from the exact `report` object and writes `summary` immediately before `report` on the same stream.

---

### Assessment of the Framing

The adversarial framing is **right for terminal sanitization and host-summary validation**, where repository tool output genuinely crosses into the operator's terminal and where checking the client's handling of a mismatched summary directly surfaced Finding 1.

It is **less suited to the cost-refusal and README parts of this change**: a scanned repository or workspace does not control `policy.yaml` or the seated drivers, so it cannot make the runtime derive a wrong `startingModel` (the only workspace-controlled input on that line is `task.task`, Finding 6). For those parts, the sharper question is **where the code, tests, and docs can silently drift out of sync**:
- Whether the tests actually distinguish tiers when resolving `startingModel` (Finding 2 — currently they do not),
- Whether `I9` assertions actually verify the client-vs-server boundary rather than hardcoding prose (Finding 3), and
- Whether the README's claims match both the code and the exact scope of the GitHub probe record (Findings 4 and 7).