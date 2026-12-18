# External review of R93, gemini, 2026-12-09

The external review of R93 (static analysis reads each source file under a name its language rule parses) by the Google family. The companion triage is `2026-12-09-R93-static-analysis-names-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 is codex-1; gemini-3 is codex-2; gemini-4 holds codex-5 and codex-6 in its first and third parts, and its second part (no two-file clash case) is its own; gemini-5 holds codex-3 and codex-4, and its stale-`v2` re-trigger and malformed-ledger parts are its own. Raised by Gemini alone: gemini-2 (`--split-string=` and clustered `-S`), gemini-6 (`local-check` and root-level changes, quoted paths), gemini-7 (the clash check's directory).
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R93-static-analysis-names-review-bundle.txt`, SHA-256 `60fcbcf6be9c7c9dca47cbb2d72f4074b37743083321d53c41bf011ac3b93a60` (the manifest's `bundleSha256`), base `993e979` (`reviewed/R42`), head `583842b` (the R93 branch after `v2` was merged in). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`: R93's code, tests, assertions, README and changeset, plus the two changes that rode in the range, the `merge-unit` skill's weekly cap (#420) and `scripts/local-check.ts`'s preflight note (#418). Prompt: `2026-12-09-R93-static-analysis-names-review-prompt.txt`.
- **Prior context and lookups:** it said "Prior context: none. Lookups performed: none." A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are in its numbered findings; item 4 in "Language Escape Hatches"; item 6 in "Mechanisms Assessed as Sound"; item 7 in "Framing Assessment". None was left empty. Its four echo lines carry the values without the `BASE:`/`HEAD:` labels.
- **Citations:** line numbers are positions in the bundle's new-side diffs, treated as hints and located by construct in the triage.

---

reviewed/R42
583842b
scripts/test/local-check.test.ts
2d2de267d8dfdd6faeab8ec1725cd75f

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/adapters/src/security.ts:391-431` — factually wrong — high**
   **Concrete bypass (wrong-language scanning via `env` option arguments):** `sourceInterpreter` returns the *first* word after `env` that does not contain `=` and matches `SOURCE_INTERPRETER`. Under `env -S` (supported on GNU coreutils and macOS/BSD), option arguments such as `-u <VAR>` or `-C <DIR>` precede the actual command.
   - A Python script `bin/tool` starting with `#!/usr/bin/env -S -u node python3` executes under `python3` (unsetting env var `node`), but `sourceInterpreter` returns `'node'` and `semgrepParsedAs` renames it to `bin/tool.js`.
   - A Node.js script starting with `#!/usr/bin/env -S -u python3 node` executes under `node`, but `sourceInterpreter` returns `'python3'` and `semgrepParsedAs` renames it to `bin/tool.py`.
   - A Deno/TSX script starting with `#!/usr/bin/env -S -u node tsx` is renamed to `.js`.
   Because `uncovered` (`packages/api/src/scan.ts:369-380`) only checks that the file was scanned by *some* language rule (`language.has(file)`), a polyglot-valid payload — e.g., `__import__("os").system(cmd)` in the Python-as-`.js` case, or `require("child_process").execSync(cmd)` in the Node-as-`.py` case — parses cleanly under the wrong language with zero parse errors, appears in `paths.scanned`, passes `uncovered`, and is never inspected by any rule of its actual language.
   **Resolution:** Parse `env` options properly (recognizing `-u`/`-C`/`-S` and their arguments, stopping at `--` or the first non-option, non-`KEY=VAL` token), or fail closed by refusing any `#!` line under `env` whose option structure is ambiguous or mentions more than one interpreter family.

2. **`packages/adapters/src/security.ts:391-403` — factually wrong — high**
   **Concrete bypass (hiding a script from source detection via `env` flags):** `sourceInterpreter` only strips a leading `-S` (`word.replace(/^-S/, '')`) and skips any word containing `=`.
   - `#!/usr/bin/env --split-string=python3` or `#!/usr/bin/env --split-string=node` contains `=`, so `!bare.includes('=')` is false and `sourceInterpreter` returns `undefined`.
   - Combined short flags in GNU `env` such as `#!/usr/bin/env -iSnode` or `#!/usr/bin/env -vSpython3` do not start with `-S`, so `bare` is `'-iSnode'` and fails `SOURCE_INTERPRETER.test`.
   In both cases, `namesSourceInterpreter` returns `false`, the script is omitted from `source` (`sourceIn`), `semgrepParsedAs` returns `undefined`, and `uncovered` does not require it to be scanned at all.
   **Resolution:** Parse `env` short-flag clusters (where `S` consumes the rest of the token or next token) and `--split-string=...`, and fail closed (refuse the scan) on unrecognized `env` flags when `#!` invokes `env`.

3. **`packages/api/src/scan.ts:408` and `packages/adapters/src/security.ts:420-431` — factually wrong — medium**
   **Concrete bypass (conflicting extension and shebang):** `nameForLanguage` skips reading `firstLine` whenever `extname(path).toLowerCase()` is in `SOURCE_EXTENSIONS`, and `semgrepParsedAs` short-circuits on `SOURCE_EXTENSIONS` before checking `sourceInterpreter`. An executable file named `bin/tool.js` with `#!/usr/bin/env python3` (or `bin/tool.py` with `#!/usr/bin/env node`) is executed by the kernel under the shebang's interpreter, but scanned exclusively by the extension's language rules and accepted by `uncovered`.
   **Resolution:** For regular files with a source extension, either read `firstLine` and refuse when its shebang names a different language family than the extension, or run the scan under both languages when they disagree.

4. **`packages/conformance/src/registry/scan-named.ts:27,52-58,70-76` — factually wrong — medium**
   **Tautological Python check and brittle/incomplete assertions:**
   - **Passes when broken (Python-as-JS):** `PYTHON_SCRIPT` (`#!/usr/bin/env python3\neval(input())\n`) is valid JavaScript syntax as well as Python. Because `LANGUAGE_RULES` runs `javascript, typescript` and `python` rules together, if `semgrepParsedAs` erroneously renamed Python scripts to `.js` or `.ts`, the JS/TS `eval(...)` rule would still match `eval(input())`, `found.paths` would still include `'bin/tool'`, and `found.stored` would not contain `'bin/tool.py'` — so the assertion would still pass.
   - **Passes when broken (same-target collision):** Lines 70-76 only test a clash against a pre-existing file (`src/mod.mts.ts`, `src/MOD.MTS.TS`). Deleting `names.set(base.toLowerCase(), { name: base, to: path })` in `nameForLanguage` (`packages/api/src/scan.ts:421`) breaks collision detection between two renamed files (e.g. `src/mod.mts` and `src/MOD.MTS` on Linux) while leaving `scan-named.ts` passing.
   - **Fails on harmless changes:** Hardcoding the exact temporary names (`mod.mts.ts`, `src/MOD.MTS.TS`, etc.) in lines 56 and 70 and exact refusal phrases (`already holds`, `ran no rule of its own language over`) in lines 66 and 73 means any harmless change to the temporary naming scheme or refusal wording fails the assertion (and if the naming scheme changes, the leak check at line 56 silently becomes tautological).
   **Resolution:** Give `PYTHON_SCRIPT` Python-only syntax (e.g., `def run():\n    eval(input())\n`), add a two-file collision case (`src/mod.mts` + `src/MOD.MTS` on case-sensitive filesystems), and compute expected clash names from `semgrepParsedAs` or assert the behavioral invariant without pinning prose.

5. **`.claude/skills/merge-unit/SKILL.md:84-87,101-149` — factually wrong — medium**
   **Weekly $8.00 cap can be exceeded by following the skill literally:**
   - **Stuck `run-driver` label on failure (lines 125-149):** The skill adds `run-driver` (line 125), watches the run, and on a non-intermittent failure (or second intermittent failure) stops immediately (line 135). Label removal (line 148) is only instructed "When every newest check is green". Leaving `run-driver` on the PR causes every subsequent push to that branch to trigger paid CI runs with no ledger entry and no cap check.
   - **Cap check omitted in the stale-`v2` re-trigger path (lines 84-87):** "Where the label is already on the pull request and neither line holds, remove it and add it again, writing a ledger line first" appears before the cap check (lines 116-120) and does not instruct checking the cap first.
   - **Concurrent session race (lines 105-120):** The skill explicitly anticipates parallel worktree sessions sharing one ledger file, but specifies no lock or atomic check-and-append; two sessions reading `$7.60` concurrently both conclude `+$0.40 <= $8.00` and start paid runs, reaching `$8.40`.
   - **Malformed ledger fails open (lines 116-120):** No instruction is given to refuse/stop if the ledger file is unreadable or contains malformed JSON lines or invalid timestamps/`usd` values.
   **Resolution:** Remove `run-driver` on failure as well as success (before stopping); explicitly route the stale-`v2` re-trigger through the cap check; acquire a lockfile (or use a single helper script with `O_EXCL` lock) around read-check-append; and instruct stopping if any ledger line cannot be parsed.

6. **`scripts/local-check.ts:680-696` — unclear — low**
   **Root-level changes bypass the choosing step with no note:** If a branch changes files outside any workspace package (e.g., root `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, or `scripts/` files invoked by conformance tests), `changedPackages` returns `[]`, so `named.length === 0 && !gate`. The choosing step is skipped entirely and only `ALWAYS_IDS` and explicitly passed `ids` run, with no note indicating that root-level changes were not mapped to conformance entries. Additionally, `git diff --name-only` without `-c core.quotepath=false` quotes paths containing non-ASCII or special characters, which would silently fail `startsWith` prefix checks.
   **Resolution:** Note (or refuse unless ids are named) when root-level build/config files change outside workspace packages, and pass `-c core.quotepath=false` to `git diff` / `git ls-files`.

7. **`packages/api/src/scan.ts:411-413` — unclear — low**
   **`nameForLanguage` checks clashes in `path`'s directory rather than `name`'s directory:** `dir` is derived from `path` while `base` is derived from `name`. This holds for `semgrepParsedAs` (which only appends an extension), but violates the general `SecurityScanner.coverage.parsedAs` contract if another scanner returns a path in a different directory (as `packages/api/test/scan.test.ts:392` already constructs).
   **Resolution:** Derive `dir` from `name` (or assert that `name` stays in `path`'s directory and refuse otherwise).

---

### Language Escape Hatches (Item 4)

No new unsafe TypeScript escape hatches (`any`, unsound casts, declaration merging, module augmentation, or unsound type predicates) were introduced in this diff. Existing casts (`(error as NodeJS.ErrnoException).code` in `init.ts`, `document.rules as unknown[]` in `security.ts`, `stackManifest().checks as ...` in `scan-coverage.ts`/`scan-held.ts`) are runtime-guarded.

---

### Mechanisms Assessed as Sound (Item 6)

- **`uncovered` (`packages/api/src/scan.ts:369-380`):** Removing the `every` probe and refusing any file in `source` absent from the language pass (`lists[0]`) cleanly closes the text-rule fallback and fails closed.
- **`nameForLanguage` clash check & `renamed` error handling (`packages/api/src/scan.ts:396-438`):** Checking all target names against existing directory entries and against each other in lower case before performing any rename, refusing on any `rename()` failure without proceeding to the scan, renaming back before the text pass, and removing `scratch.dir` in `finally` are sound against pre-existing/cross-file collisions and partial-rename leaks.
- **Finding and scanned-list path remapping (`packages/api/src/scan.ts:510-520`):** Because `given`'s domain is verified disjoint from existing paths in `scratch.tree`, mapping both findings and `scanned` paths back via `given` prevents findings from being misattributed to another file.
- **`chooseEntries` (`scripts/local-check.ts:445-466`):** Filtering `held` IDs so unheld/computed IDs do not mask an unchosen package, refusing missing `reachOf` keys via `Object.hasOwn`, and refusing unplaced conformance changes when no IDs are named are sound.

---

### Framing Assessment (Item 7)

The adversarial framing is the right one for this code — it directly exposes the `env` shebang parsing and language-confusion bypasses. One refinement to add to the framing: `uncovered` currently checks only that each source file was read by *some* language rule (`lists[0]` is a single untyped set), not that it was read by a rule of the language that will actually execute it. The right companion question is: **can a party cause a file to be executed under language A while Semgrep scans it only under language B?** Findings 1 and 3 show that the answer is currently yes.

*Note on `README.md` / `paths.include` tradeoff:* As `README.md` documents, language rules scoped via `paths.include` to `*.mts`, `*.cts`, upper-case extensions, or shebang script paths will silently skip those files during the language pass whenever a broader language rule also scans them. That is a documented tradeoff rather than an unacknowledged defect, though worth keeping in mind if operators write path-scoped language rules.
