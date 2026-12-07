# External review of R82, codex, 2026-12-06

A review of R82, the Codex driver's control for instruction files loaded during tool use, from the review bundle alone. Every finding is checked against the code in `2026-12-06-R82-codex-instructions-during-tool-use-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** Gemini raised all six too: codex-1 (gemini-1), codex-2 (gemini-2), codex-3 (gemini-5), codex-4 and codex-5 (parts of gemini-4), and codex-6 (gemini-3). Codex raised nothing alone.
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R82-codex-instructions-during-tool-use-review-bundle.txt`, SHA-256 `c384df510b26885d975232d3a56e18633d9adf0ef315f70372122e1d11ca9b82`, base `82fff79` (`reviewed/R45`), head `0d37929` (the unit branch after merging `v2`, before any review fix). It held 8 changed files: each new file in full, each modified file as a function-context diff. Excluded by construction: `docs/decisions/`, `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml`. Three files in it are not R82's: the benchmark workflow (#343), and `README.md` and `.env.example` (#329), merged since the last reviewed tag. Prompt: `2026-12-06-R82-codex-instructions-during-tool-use-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none of either. A self-report; not independently verifiable.
- **Coverage, and any gap:** all seven items were answered. On item 2 it said the nested absence checks are not tautologies but stay true when the loading capability is absent. On item 7 it called the framing right for automatic discovery during the exercised tools, and too broad if read as proof that workspace content cannot instruct a reviewer: a model can be asked to read a planted file.
- **Citations:** line numbers refer to positions in the bundle's diffs and are hints. Each finding was located by the construct it describes, not by its line.

The reply below is as the runner wrote it; `git show 26269e1:docs/reviews/2026-12-06-R82-codex-instructions-during-tool-use-review-codex.md | sha256sum` gives the manifest's `replySha256`.

---

BASE: reviewed/R45  
HEAD: 0d37929  
packages/drivers/codex/test/recorder.ts  
afc2fc1f51beecf096f501e17b73f386

I had no prior project context and performed no external lookups. I reviewed the inline bundle; I did not run tests or independently verify its SHA-256.

1. **`.github/workflows/benchmark-model.yml:83` — factually wrong — high — The spending caps are enforced by code the pull request can replace.**

   Checkout selects PR code, and the benchmark command executes that code with `ANTHROPIC_API_KEY`. A same-repository PR can change the Vitest configuration or an imported module to send the key elsewhere, call the API directly, or ignore `BENCHMARK_CAP_USD`. The partial job has the same issue at line 146. Neither the timeout nor `contents: read` limits spending through that key.

   Fork exclusion is useful, but labeling a qualifying PR authorizes execution of its code with the secret—not merely the advertised $3 or $60 expenditure. Repeated qualifying label events authorize further runs. Anyone able to apply those labels can trigger this; the workflow imposes no additional actor check.

   **Resolve:** Execute the spending controller from a trusted revision, with PR inputs treated as data, and enforce spending through a credential or gateway whose limits PR code cannot change. Otherwise explicitly describe labeling as authorization to expose the key to all executable PR content. Confidence: high.

2. **`packages/drivers/codex/test/driver.test.ts:327` — unclear — medium — The combined fixture cannot establish absence across instruction-file configurations.**

   Every nested source is present simultaneously, including both `AGENTS.md` and `AGENTS.override.md`. The root positive control proves root instruction discovery works; it does not prove that each nested candidate is eligible in this configuration.

   A concrete missed regression would be a CLI that performs lazy ordinary-`AGENTS.md` discovery only when no override exists, while retaining startup-only discovery for overrides. Both sessions here can still omit every nested token. A workspace containing only `nested/AGENTS.md` can take the untested lazy-loading path, potentially bypassing settings that only suppress startup discovery.

   This is a construction showing a coverage gap, not evidence that the pinned CLI behaves that way. The supplied source does not establish its discovery and precedence rules.

   **Resolve:** Exercise the sources independently, particularly ordinary and override files, and establish each plant’s eligibility with a startup control using the same layout. Keep tool-time absence explicitly scoped to the exercised layouts. Confidence: medium; inspecting the pinned CLI’s discovery paths would resolve the behavioral uncertainty.

3. **`.github/workflows/benchmark-model.yml:120` — factually wrong — medium — Finding `BENCHMARK_ITEMS` does not establish that the requested selection is enforced.**

   A comment containing that string satisfies the check. More realistically, an implementation can support items but ignore arms. An arms-only `part-run.json` then passes validation and exports `BENCHMARK_ARMS`, although nothing shown verifies that the runner consumes it. The job can run unrequested arms while claiming to run the requested part.

   This issue remains even with cooperative PR authors and a functioning $3 cap: the cap limits expenditure, not selection.

   **Resolve:** Have the runner validate every supplied selector and expose the resolved execution plan before spending. Assert that the plan is nonempty and contains only requested items and arms. Confidence: high about the insufficient check; the actual selector implementation is absent.

4. **`packages/drivers/codex/test/plants.ts:90` — factually wrong — low — The removal check counts occurrences, not distinct settings.**

   For expected settings A, B, C and D, arguments containing A, A, C and D satisfy the length check. B was never present, despite the function’s claim that it refuses unless every setting was removed.

   This matters to the shared startup control as well: removing duplicated A can still make root instructions visible, so the root positive control does not repair the missing-setting check.

   **Resolve:** Track removals per expected setting and require exactly one occurrence of each. Confidence: high.

5. **`packages/drivers/codex/test/plants.ts:106` — a tradeoff I would have made differently — low — Every provider exec is assumed to contain a complete Codex invocation.**

   A harmless driver change that performs a preliminary `mkdir`, version check, or other separate command makes the control throw before the relevant session runs. That command legitimately contains none of the four settings.

   **Resolve:** Identify the session and inspection invocations explicitly, require removal on those, and pass unrelated commands through. Separately assert that the expected invocation was intercepted, so classification cannot silently disable the control. Confidence: high.

6. **`packages/drivers/codex/test/recorder.ts:103` — a tradeoff I would have made differently — low — Progress requires every request to replay cumulative tool outputs.**

   Consider a CLI using incremental Responses requests with `previous_response_id`. After the first command, the request carries its output, so the recorder issues the patch. After the patch, the request carries only the patch output; the recorder sees the command output as missing and issues the command again. The session cycles until a timeout or other refusal.

   Such a transport change need not change instruction loading. The final-request-only output checks at `driver.test.ts:365` also reject a valid incremental transcript. Requiring the root token in every request similarly conflates retransmission with retained session context.

   **Resolve:** Either explicitly maintain this as a full-history transport compatibility test, or support response-linked state and inspect the reconstructed session transcript. Keep tool completion requirements independent of request count. Confidence: high for the construction; no claim that the pinned CLI currently uses incremental requests.

The following mechanisms are sound within the demonstrated scope:

- **Execution evidence:** `driver.test.ts:364`–372 requires the requests, command nonce, tool outputs, changed file contents, events, and final answer. Empty captures, unavailable tools, failed patches, and missing files do not yield a pass.
- **Recorder parsing:** Returning an empty map on malformed input does not fail this test open. Required output assertions subsequently fail. Skipping an unavailable scripted tool likewise cannot satisfy all those assertions.
- **Shared paid harness:** `harness.ts:130` preserves the prior API relay construction. Ordinary paid calls still record costs and meter readings; recording mode is explicitly separated and cannot be combined with `relay: true`. I found no demonstrated weakening of existing paid tests.
- **Type boundaries:** The casts shown do not create an attacker-controlled trust boundary under the stated threat model. I found no relevant declaration-merging, augmentation, generic-erasure, or type-predicate escape.
- **Documentation:** `README.md:260` and `.env.example:25` direct users toward a repository-restricted token and an explicit disposable base branch. No unnecessary permission or wrong-branch instruction is demonstrated. The integration behavior described cannot be independently verified from this bundle.

The framing is appropriate for **automatic instruction discovery during the exercised tool operations**. It is broader than this test’s evidence if interpreted as proving that workspace content cannot instruct a reviewer. An adversarial model can request an explicit read of a planted file; these settings and this scripted endpoint do not test whether a later model treats that returned content as instructions.

The nested absence checks are therefore compatibility observations, not proof that the four settings prevent nested loading. They are not tautologies—the CLI could transmit a token and fail them—but they remain true when the relevant loading capability is absent. Keeping them outside the invariant registry is justified.