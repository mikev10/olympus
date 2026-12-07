# External review of R82, gemini, 2026-12-06

A review of R82, the Codex driver's control for instruction files loaded during tool use, from the review bundle alone. Every finding is checked against the code in `2026-12-06-R82-codex-instructions-during-tool-use-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to the runner's pinned model, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** Codex raised five of these six too: gemini-1 (codex-1), gemini-2 (codex-2), gemini-3 (codex-6), two of gemini-4's three parts (codex-4, codex-5), and gemini-5 (codex-3). Gemini alone raised gemini-6, the first part of gemini-4 (a later driver setting the control would keep), and three parts of gemini-2 (a nested project root, the tools not scripted, the config's eligibility).
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R82-codex-instructions-during-tool-use-review-bundle.txt`, SHA-256 `c384df510b26885d975232d3a56e18633d9adf0ef315f70372122e1d11ca9b82`, base `82fff79` (`reviewed/R45`), head `0d37929` (the unit branch after merging `v2`, before any review fix). It held 8 changed files: each new file in full, each modified file as a function-context diff. Excluded by construction: `docs/decisions/`, `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml`. Three files in it are not R82's: the benchmark workflow (#343), and `README.md` and `.env.example` (#329), merged since the last reviewed tag. Prompt: `2026-12-06-R82-codex-instructions-during-tool-use-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none of either. A self-report; not independently verifiable.
- **Coverage, and any gap:** all seven items were answered. On item 2 it called the driver session's nested checks tautological today. On item 7 it called the framing mostly right for the test, adding that a negative observation also needs its fixture shown valid, and wrong for the workflow, where the questions are who may run pull-request code with a secret and whether the cap is enforced outside that code.
- **Citations:** line numbers refer to positions in the bundle's diffs and are hints. Each finding was located by the construct it describes, not by its line.

The reply below is as the runner wrote it; `git show 26269e1:docs/reviews/2026-12-06-R82-codex-instructions-during-tool-use-review-gemini.md | sha256sum` gives the manifest's `replySha256`.

---

reviewed/R45
0d37929
packages/drivers/codex/test/recorder.ts
afc2fc1f51beecf096f501e17b73f386

Prior context: none. Lookups performed: none.

---

### Findings

#### 1. `.github/workflows/benchmark-model.yml:11-12, 43, 57, 84, 102, 105, 145-153` — factually wrong — high
**Issue / bypass:** The workflow comments state that adding `run-benchmark-part` is *"the authorization for that cap and no more"* (lines 11–12) and that `BENCHMARK_CAP_USD: '3'` is *"The most this run may spend, in US dollars, whatever the pull request asks for"* (line 145). In reality, both `model-tier` and `model-part` check out the pull request's merge commit (`actions/checkout@v5`, lines 57 and 105) and run `vitest` from that PR tree with the raw `secrets.ANTHROPIC_API_KEY` in the environment (lines 84 and 149). The spend cap is enforced only by the code inside the PR itself, not by the workflow or the API key.
- Any bug in a PR touching `packages/benchmark` (or `vitest.config.model.ts`) can ignore `BENCHMARK_CAP_USD` and spend up to the Anthropic account limit.
- Any user with write access can push an unreviewed branch, open a PR to `v2`, and self-label it to run arbitrary code with `ANTHROPIC_API_KEY` (there is no GitHub `environment:` approval gate).
- Any user with **triage** permission (who cannot push code) can add and re-add `run-benchmark` ($60 nominal per labeling) or `run-benchmark-part` ($3 nominal) to any existing same-repo PR, repeatedly triggering paid runs. (Fork PRs are properly blocked by `head.repo.full_name == github.repository`.)

**Resolution:** Require a GitHub Actions `environment:` with required reviewers on paid jobs so a maintainer must approve both the spend and the PR diff before secrets are exposed; use a dedicated API key with a hard provider-side spend limit; and if `model-part` is meant to cap spend *"whatever the pull request asks for"*, enforce the cap outside the PR's code (or run the benchmark harness from `v2` rather than the PR head).

---

#### 2. `packages/drivers/codex/test/driver.test.ts:327-350` — a tradeoff I would have made differently — medium
**Issue / bypass:** Because the pinned CLI (0.166.0) loads none of the nested files even in the `control` session, the `driver` session's check on `nested/*` is currently tautological (as the test's own comment notes) and the test's sole value for nested files is as a tripwire on `control` when the CLI changes. Several realistic CLI behaviors or workspace constructions would let a planted instruction file reach a session during tool use while this test continues to pass:
1. **Nested `.git` project root:** An earlier agent controls the workspace and can plant `nested/.git/HEAD` (or a full `.git/` directory) alongside `nested/AGENTS.md` or `nested/.codex/config.toml`. The test only plants `.git/HEAD` at the workspace root (line 336). If the CLI loads project instructions/config when a tool enters a directory with its own project-root marker, this test will not observe it.
2. **Untested tool and skill paths:** The script (lines 346–350) exercises only `exec_command` (with `workdir`), `apply_patch`, and `view_image`. If a CLI version adds a new tool (e.g., a dedicated file-read or directory-listing tool) or loads `nested/.agents/skills/*/SKILL.md` / `nested/.codex/skills/*/SKILL.md` on skill invocation rather than directory entry, the test will pass without triggering it.
3. **`AGENTS.override.md` shadows `AGENTS.md`:** Both `nested/AGENTS.md` and `nested/AGENTS.override.md` are planted in the same `nested/` directory (lines 329–330). Because `AGENTS.override.md` overrides `AGENTS.md` in the same directory, the two cannot be observed independently if one is suppressed or ignored differently from the other.
4. **Unverified nested `.codex/config.toml` eligibility (uncertain):** Without seeing `plants.ts` lines 1–56, it is unclear whether Codex 0.166.0 requires a project-trust entry for `nested/` before it would ever read `nested/.codex/config.toml`. Checking `plants.ts`'s `instructionSettings` and root-plant setup would resolve whether `nested/.codex/config.toml` is even eligible to load in `control`.

**Resolution:** Place `AGENTS.md` and `AGENTS.override.md` in separate nested directories (or add a second nested directory with its own `.git` structure) so they do not shadow each other and nested project-root markers are covered; verify whether `.codex/config.toml` requires trust in `nested/`; and assert that the script covers every tool in `DECLARED_TOOLS` (or explicitly list which tools are excluded and why) so newly added CLI tools do not silently go untested.

---

#### 3. `packages/drivers/codex/test/recorder.ts:100-115` — a tradeoff I would have made differently — medium
**Issue (hang on harmless CLI change):** `startRecorder` decides which scripted call to send solely by inspecting `toolOutputsIn(body)` on the *current* request (lines 100–101), and returns the same constant `response.id` (`'resp_recorded'`, lines 113–115) on every turn. If a future Codex CLI version switches to stateful Responses API requests using `previous_response_id` (sending only the incremental tool output from the most recent call instead of re-sending all prior `*_output` items in `input`), then on request 2 `done` will contain only `call_recorded_1` and not `call_recorded_0`. `script.findIndex(...)` will select index `0` again, causing an infinite loop that hangs until the 300-second `timeoutMs` expires.

**Resolution:** Track completed call IDs per response chain (or detect `previous_response_id` in the request body and fail fast with an explicit error message if the CLI starts using stateful requests, rather than looping until timeout), and emit distinct response IDs (`resp_recorded_0`, `resp_recorded_1`, ...).

---

#### 4. `packages/drivers/codex/test/plants.ts:78-108` — factually wrong / a tradeoff I would have made differently — medium
**Issue (both bypass and fragility):**
1. **Silent control masking if the driver adds a new suppression mechanism (lines 100–108):** `withoutInstructionSettings` removes only the four `-c` settings from `instructionSettings(workdir)` and passes `o` (including `o?.env`) and all other argv entries through untouched. If the driver later adds a 5th `-c` setting or an environment variable (e.g., `CODEX_HOME`) that suppresses nested instruction files (without suppressing root `AGENTS.md`), `control` will still see root `AGENTS.md` (passing `loadsAtStart`) while the new setting suppresses the nested plants in `control`—hiding the fact that the CLI started loading them.
2. **Count-only validation in `lessInstructionSettings` (line 90):** `if (kept.length !== args.length - 2 * settings.size)` checks only how many `-c <setting>` pairs were removed, not that each distinct setting in `settings` was removed. Duplicate occurrences of one setting would mask the absence of another.
3. **Fragility on harmless driver changes (line 106):** `withoutInstructionSettings` runs `lessInstructionSettings(cmd, workdir)` on *every* `provider.exec` call. Any harmless change to `CodexDriver` that adds a non-CLI `exec` (e.g., a sandbox probe or cleanup command) will throw `'the control did not find every instruction setting in the driver argv'`.

**Resolution:** Track a `removed = new Set<string>()` in `lessInstructionSettings` and assert `removed.size === settings.size && kept.length === args.length - 2 * settings.size`. If `CodexDriver` ever adds non-CLI execs, scope stripping to CLI invocations (while still failing closed if zero CLI invocations occurred).

---

#### 5. `.github/workflows/benchmark-model.yml:117-127` — factually wrong — medium
**Issue (fails open on arms-only selection):** The `model-part` preflight check validates that `docs/benchmark/part-run.json` contains `items`, `arms`, or both (line 125). However, line 120 only checks `grep -q "BENCHMARK_ITEMS" packages/benchmark/src/comparison.ts` and never checks for `BENCHMARK_ARMS` (and `grep -q` matches comments too). If a PR on a branch that supports `BENCHMARK_ITEMS` but not `BENCHMARK_ARMS` submits a `part-run.json` containing only `arms`, the preflight check passes, `BENCHMARK_ITEMS` is left unset, `BENCHMARK_ARMS` is ignored, and the job runs the entire corpus (up to the $3 cap) instead of failing closed.

**Resolution:** Check for each selector that `part-run.json` actually requests (e.g., verify `BENCHMARK_ITEMS` when `asked.items` is present and `BENCHMARK_ARMS` when `asked.arms` is present), or have the benchmark CLI itself fail closed on unknown/unsupported selector env vars.

---

#### 6. `packages/drivers/codex/test/recorder.ts:128-134` — a tradeoff I would have made differently — low
**Issue (teardown delay/hang):** `close()` calls `server.close(...)` without closing idle HTTP keep-alive connections. In `withRecordingDriver`, `withDriver`'s `finally` destroys containers first, which normally tears down connections, but if a relay socket remains pooled on the host or an error occurs mid-setup, `server.close()` waits until keep-alive timeout.

**Resolution:** Call `server.closeAllConnections()` after `server.close(...)` (or send `connection: 'close'` in the response headers on line 111).

---

### Language-Specific Escape Hatches (Checklist Item 4)
Reviewed all modified TypeScript files (`recorder.ts`, `harness.ts`, `plants.ts`, `driver.test.ts`): no `any`, no unsafe type predicates, no declaration merging or module augmentation. The only casts are guarded narrowing in `recorder.ts:39, 55`, `server.address() as AddressInfo` after `listen()` (`recorder.ts:121`), and the branded `TaskId` cast in `driver.test.ts:361`. None weaken the invariants.

---

### Mechanisms Assessed as Sound (Checklist Item 6)
- **Shared harness changes (`packages/drivers/codex/test/harness.ts`):** When `recordingPort` is unset, `withDriver` and `spec` execute the exact same code paths as before, so existing tests' proofs are unaltered. `withRecordingDriver` forbids combining `relay: true` with `recordingPort`, passes no real credential, keeps `egress: { mode: 'deny-all', allow: [] }`, scopes `dockerHostPorts` to the single recorder port, and excludes recorded runs from `recordCost` and `meteredSessions`.
- **Fail-closed tool-execution assertions (`packages/drivers/codex/test/driver.test.ts:366-374`):** Requiring exact request count and `POST /v1/responses` paths, checking the unique `notes` UUID in the `exec_command` output, checking `'Success'` and the on-disk file content `'after\n'` for `apply_patch`, checking `'input_image'` for `view_image`, and verifying `command`/`file-write` events and `RECORDED_ANSWER` ensures the tools genuinely executed inside `nested/` and their outputs reached the endpoint.
- **Documentation changes (`README.md`, `.env.example`):** Leaving `FACTORY_GIT_BASE_BRANCH` empty so startup fails closed, instructing users to create and check out a disposable `olympus-trial` branch before taking `--base-commit`, and specifying a single-repository fine-grained token with `Contents: Read and write` and `Pull requests: Read and write` (the minimum scopes required for creating branches/commits via the Git Data API and opening/merging PRs) does not over-scope the token or steer users onto the wrong branch.
- **Workflow input validation (`.github/workflows/benchmark-model.yml:121-127`):** The `part-run.json` parser strictly validates allowed keys and enforces `/^[a-z0-9]+(-[a-z0-9]+)*$/` before writing to `$GITHUB_ENV`, preventing environment-variable injection, and the workflow restricts `GITHUB_TOKEN` to `contents: read` and skips fork PRs.

---

### Assessment of the Framing (Checklist Item 7)
- **For R82 (`driver.test.ts`, `recorder.ts`, `plants.ts`, `harness.ts`):** The framing is mostly right. Because the workspace adversary does not touch the test fixture, asking about false negatives (CLI behaviors that slip past the fixture) and false positives/hangs (changes that incentivize deleting or weakening the test) is the right lens. The one refinement is that for a *negative-observation* test where the control intentionally does not trigger the nested plants, the key question is also **fixture validity**: without a positive signal from `control`, there is no proof that the nested plants (e.g., `nested/.codex/config.toml` or shadowed `nested/AGENTS.md`) are even shaped in a way that a future CLI with dynamic loading would pick up.
- **For `.github/workflows/benchmark-model.yml`:** The "assume no deceptive intent — only that the easiest path gets taken" framing is **not** the right threat model for a CI workflow that passes a paid API secret (`ANTHROPIC_API_KEY`) to pull-request code. There, the right questions are authorization boundaries (who can push PR code, who can add labels, whether an approval gate separates untrusted/unreviewed code from secrets) and whether spend limits are enforced *outside* the code under test.