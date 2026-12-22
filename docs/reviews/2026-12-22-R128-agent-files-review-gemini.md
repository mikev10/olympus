# External review of R128, gemini, 2026-12-22

R128, a change to a file an agent or an editor runs or obeys waits for a person. The findings are triaged in `2026-12-22-R128-agent-files-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`; `toolSteps` is 0 and `streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** codex also raised 2 and 3 (codex-3), 4 (codex-1), 5 (codex-4), 6 (codex-5, codex-6, codex-7) and 7 (codex-6, codex-7); it lists 1's link among the cases it could not check (codex-8). Gemini alone raised 8 as a finding.
- **Date:** 2026-12-22
- **Bundle:** `2026-12-22-R128-agent-files-review-bundle.txt`, SHA-256 `5683365bc6cc0fc69896196a6ce32efb362372e85ac17da163def788912293bc` (the manifest's `bundleSha256`), base `1d149e2a` (the `v2` commit the unit started on, chosen by the maintainer; D-R128-04), head `022f0dd2` (the unit's tip before the review). It held the unit's eleven changed files outside `docs/decisions/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-22-R128-agent-files-review-prompt.txt`.
- **Prior context and lookups:** it says none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 7 are each answered, 2, 3, 6 and 7 in a closing section.
- **Citations:** line numbers are positions in the bundle's diffs and were treated as hints.

---

1d149e2a
022f0dd2
packages/conformance/src/registry/i3.ts
962ba31b12bf5ccf2f7a2919ec9d731b

Prior context: none. Lookups performed: none.

### Findings

1. **`.github/protected-paths.txt:38-40,43` and `packages/adapters/src/agent-files.ts:23,25` — factually wrong — high**
   - **Issue / bypass:** Every directory pattern requires a trailing `/` (`(^|/)\.claude/`, `(^|/)\.vscode/`, `^scripts/review-runner/` in `.github/protected-paths.txt`, and `**/.claude/**`, `**/.gemini/**`, `**/.cursor/**`, `**/.codex/**`, `**/.agents/**`, `**/.vscode/**` in `AGENT_FILE_GLOBS`). Creating a regular directory `config/settings.json` (or `config/tasks.json`) and a symlink `.vscode -> config` or `packages/app/.claude -> ../config` bypasses the guard:
     - In Git, `git diff --name-only` emits `.vscode` or `packages/app/.claude` with no trailing slash, so none of the directory regexes in `.github/protected-paths.txt` match.
     - In `isAgentFile`, `picomatch` does not match `.claude` against `**/.claude/**` (the `/` is required). If `diffTrees` records directory symlinks as single entries rather than recursing through them, `analyzeTamper` misses this completely. (Confidence on the `analyzeTamper` half is medium because `diffTrees` is not in the bundle; verify how `diffTrees` handles directory symlinks in `packages/adapters`.)
   - **Resolution:** Match the directory path itself as well as descendants: `(^|/)\.claude(/|$)`, `(^|/)\.vscode(/|$)`, `^scripts/review-runner(/|$)` in `.github/protected-paths.txt`, and add the bare directory names (`'.claude'`, `'.gemini'`, `'.cursor'`, `'.codex'`, `'.agents'`, `'.vscode'`) to `AGENT_FILE_GLOBS`. Add symlink test cases to both conformance assertions.

2. **`.github/protected-paths.txt:21,38-40` — factually wrong — high**
   - **Issue / bypass:** `.github/protected-paths.txt` misses files that steer this repository's own coding-agent sessions and external review runners:
     - `^CLAUDE\.md$` (line 21) only matches at the repository root. A PR adding `packages/api/CLAUDE.md` or `CLAUDE.local.md` (at root or nested) is loaded by Claude Code and merges without the `gate-change` label, contradicting the comment on line 37 ("A nested copy is loaded too").
     - The repository's own review runner invokes Codex and Gemini (`scripts/review-runner/codex.ts`, and `i3.ts` references Codex/Gemini reviews), yet `.github/protected-paths.txt` does not guard `AGENTS.md`, `AGENTS.override.md`, `.codex/`, `.agents/`, `GEMINI.md`, or `.gemini/` (nor `.cursor/`, `.cursorrules`, `.github/copilot-instructions.md`). A PR adding `AGENTS.md` or `.codex/config.toml` steers the review runner without matching any pattern.
   - **Resolution:** Replace `^CLAUDE\.md$` with `(^|/)CLAUDE(\.local)?\.md$` and add patterns for the remaining agent files (at minimum Codex and Gemini files, ideally matching `AGENT_FILE_GLOBS`), plus corresponding entries in `GUARDED`.

3. **`.github/protected-paths.txt:21,38-40,42-43` — factually wrong — high**
   - **Issue / bypass:** Patterns in `.github/protected-paths.txt` and `REPOSITORY_GUARD_COVERS_AGENT_FILES` (`packages/conformance/src/registry/agent-files.ts:166`, `new RegExp(line, 'u')`) are case-sensitive. As `packages/adapters/src/agent-files.ts:14-16` notes, case-insensitive filesystems (Windows/macOS, and `i3.ts` confirms Windows is used) serve `.Claude/settings.json` when a tool opens `.claude/settings.json`. A PR adding `.Claude/settings.json`, `.VSCode/tasks.json`, `.MCP.json`, or `Claude.md` passes the Linux CI `guard` check without `gate-change`, then loads when checked out on Windows or macOS.
   - **Resolution:** Match case-insensitively in the workflow (`grep -iE`) and in `REPOSITORY_GUARD_COVERS_AGENT_FILES` (`new RegExp(line, 'iu')`), and add case-variant paths to `GUARDED`.

4. **`packages/adapters/src/agent-files.ts:21-29` — factually wrong — high**
   - **Issue / bypass:** Files loaded or executed on open by tools **already on the list** (VS Code and GitHub Copilot) are omitted from `AGENT_FILE_GLOBS`:
     - **VS Code:** `.devcontainer/devcontainer.json` (and `.devcontainer/**`, `.devcontainer.json`) runs `initializeCommand` on the host and `postCreateCommand` / `postAttachCommand` on open; `*.code-workspace` defines `settings`, `tasks`, and `launch` just like `.vscode/settings.json` and `.vscode/tasks.json`. Neither matches `**/.vscode/**`.
     - **GitHub Copilot:** `.github/instructions/*.instructions.md`, `.github/prompts/*.prompt.md`, `.github/agents/*.agent.md` (and `.github/chatmodes/*.chatmode.md`), and `.github/copilot-setup-steps.yml` are official Copilot instruction/agent files. Under a policy that omits `.github/**` (the exact case R128 guards against, which is why `.github/copilot-instructions.md` is included), none of these escalate.
   - **Resolution:** Add `.devcontainer/**`, `.devcontainer.json`, `*.code-workspace`, `.github/instructions/**`, `.github/prompts/**`, `.github/agents/**`, `.github/chatmodes/**`, and `.github/copilot-setup-steps.yml` to `AGENT_FILE_GLOBS`.

5. **`.github/protected-paths.txt:38-40,43` — unclear — medium**
   - **Issue / bypass:** Under Git's default `core.quotePath=true`, `git diff --name-only` wraps paths containing non-ASCII bytes in double quotes (e.g., adding `.claude/rules/règle.md`, which Claude Code automatically loads, emits `".claude/r\303\250gle.md"`). Because the line starts with `"`, root-level `(^|/)\.claude/`, `(^|/)\.vscode/`, and `^scripts/review-runner/` fail to match. (Confidence: medium — the workflow file is not in the bundle; check `.github/workflows/` to see whether `git -c core.quotePath=false diff --name-only` is used.)
   - **Resolution:** Pass `-c core.quotePath=false` to `git diff` in the workflow, or strip C-quoting before matching.

6. **`packages/conformance/src/registry/agent-files.ts:151-174` — factually wrong — medium**
   - **Issue:** `REPOSITORY_GUARD_COVERS_AGENT_FILES` does not verify the workflow itself and diverges from POSIX ERE (`grep -E`):
     - Line 166 uses JS `new RegExp(line, 'u')`, which accepts JS-only syntax (`\d`, `\s`, `(?:...)`, lookarounds) that `grep -E` rejects or treats literally, strips `\r` via `/\r?\n/u` (masking CRLF breakage in `grep -E`), and compiles whitespace-only lines as regexes instead of skipping them.
     - It never inspects `.github/workflows/`, so a workflow change that stops reading `.github/protected-paths.txt` or drops `-E` still passes.
     - `GUARDED` (lines 151-155) omits nested `.mcp.json` and nested `.vscode/tasks.json`; changing those patterns to `^`-anchored root-only patterns leaves the assertion passing while breaking the "at any depth" property.
     - Conversely, `UNGUARDED` (line 158) contains `scripts/unit-status.ts` and `README.md`; a harmless tightening of `.github/protected-paths.txt` (e.g., guarding `^scripts/`) breaks the assertion.
   - **Resolution:** Execute `grep -E` (or validate POSIX ERE compatibility) and verify the workflow's invocation; add nested `.mcp.json`, nested `.vscode/tasks.json`, symlinks, and case variants to `GUARDED`; use synthetic non-gate paths in `UNGUARDED` that a harmless tightening would not cover.

7. **`packages/conformance/src/registry/agent-files.ts:94-148` — a tradeoff I would have made differently — medium**
   - **Issue:** `AGENT_FILES_ARE_PROTECTED_PATHS` leaves several regressions undetected and couples its negative control to `examples/policy.yaml`:
     - **Deletions are untested:** Deleting `.claude/settings.json` or `CLAUDE.md` (which can remove restrictions/hooks) is never exercised; if `analyzeTamper` dropped deleted paths before calling `isAgentFile`, this assertion would still pass.
     - **Nesting and case coverage are partial:** Nesting is tested on 4 of 14 entries and case-insensitivity on 2 of 14; dropping `**/` from `.mcp.json`, `.vscode/**`, or `.github/copilot-instructions.md` leaves the assertion passing.
     - **Harmless-change fragility:** Lines 113-116 assert that `BESIDE` (`docs/agents/overview.md`, `notes/AGENTS.txt`, etc.) produces zero matches under `examples/policy.yaml`. Tightening `examples/policy.yaml` (e.g., adding `docs/**`) would break the I3 assertion.
   - **Resolution:** Add a deletion case, test nested and mixed-case variants across every pattern in `AGENT_FILE_GLOBS`, and run the `BESIDE` control against `[]` (or paths clearly disjoint from any plausible example policy).

8. **`packages/conformance/src/registry/agent-files.ts:135` — a tradeoff I would have made differently — low**
   - **Issue (language escape hatch):** `linePolicy({ ['integrate:1' as never]: 'auto' }, { protectedPaths: [] })` uses `as never` to bypass type checking on the approval-override key. If `linePolicy`'s key schema changes, TypeScript will not catch it here (mitigated at runtime by the control check on line 144).
   - **Resolution:** Provide a typed test override helper or accept the needed key shape in `linePolicy`'s signature instead of casting with `as never`.

---

### Additional Requested Checks

- **Tautological checks (item 2):** None. Both assertions include negative controls (`BESIDE` / `UNGUARDED`), and `AGENT_FILES_ARE_PROTECTED_PATHS` exercises `analyzeTamper`, `startRun`, and `transition` end-to-end.
- **Fail-open paths (item 3):** No error-handling fail-opens in the new code (`shippedProtectedPaths` throws on load failure, `REPOSITORY_GUARD_COVERS_AGENT_FILES` throws on an empty pattern list, `integrateEscalations` throws on write failure or wrong refusal reason, and `analyzeTamper` runs `isAgentFile` unconditionally). The fail-open risks are the pattern/matching bypasses in findings 1–5. (Note: `packages/api/src/tamper.ts:167` passes `skipDirectory` to `diffTrees`; `skipDirectory` is not in the bundle, so verify it only skips directories that are also excluded from the merged output.)
- **Sound mechanisms (item 6):**
  - `packages/api/src/tamper.ts:174`: Unconditionally unioning `isAgentFile(path)` into `touched` regardless of `options.protectedPaths` or detected stack/adapters is structurally sound.
  - `packages/conformance/src/registry/agent-files.ts:131-146`: Lowering the `integrate` exit to `auto` and testing both a matching file and a control file soundly proves escalation does not merely ride on the current human-required floor for `integrate`.
  - `packages/adapters/src/agent-files.ts:31`: Using `picomatch` with `{ dot: true, nocase: true }` and `**/` prefixing is sound for regular files once directory symlinks and missing listed-tool files are added.
- **Framing assessment (item 7):** The framing has an internal tension: it asks the mechanism to hold against "a capable, motivated party" who controls the entire workspace while also saying "Assume no deceptive intent — only that the easiest path gets taken." Against a **capable, motivated party**, a static filename denylist cannot hold in principle: the set of files editors/agents execute or obey is open-ended (`.windsurf/`, `.clinerules`, `.idea/`, `.zed/`, `.envrc`, etc.), and any base-repo indirection (e.g., `CLAUDE.md` `@import`s, scripts invoked by an existing `.vscode/tasks.json` or `.claude/settings.json` hook, or pre-existing symlinks) steers future sessions without touching any path on the list. Against an **accidental / easiest-path** actor, a static denylist is a sensible tripwire, and the right review questions are the ones where the findings above landed: whether the denylist is complete for the tools it claims to cover, whether path matching handles symlinks/case/depth/quoting consistently, whether the repo's own guard matches the runtime's standard (especially for its own review runners), and whether the conformance assertions actually catch regressions in those properties.
