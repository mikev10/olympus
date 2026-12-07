# External review of R85, gemini, 2026-12-07

A review of R85 (a security scan's coverage is held to what the tree holds,
rule by rule and path by path) by the Gemini family, from the bundle alone.
Each finding is verified in the companion file
`2026-12-07-R85-scan-coverage-held-triage.md`. Everything below the rule is
the reviewer's reply as the runner wrote it, unedited.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools.
  `cleanRoom` is `null` because an API call loads no local configuration.
  This is the second run against this bundle. The first was `FAILED`: HTTP
  402, the key's prepaid balance was empty, and no reply came back. Its
  manifest is kept as
  `2026-12-07-R85-scan-coverage-held-review-gemini.attempt-1.run.json`.
- **Cross-family agreement:** gemini-4 was raised by Codex too (codex-2).
  gemini-1, 2, 3, 5, 6 and 7 were raised by Gemini alone. gemini-5 and
  codex-3 both concern links and are different mechanisms.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R85-scan-coverage-held-review-bundle.txt`, SHA-256
  `d8f41a0298aabc8914c95296206c4dae81426c7685b0467b0a9a6e13e75023d4`, base
  `26c825b` (`reviewed/R43`), head `33fa477` (the unit branch with v2 merged
  in). It held every new file in full and every modified file as a diff
  showing each changed function whole, 26 sections. The decision records,
  earlier reviews, the plan and the lockfile were excluded. Prompt:
  `2026-12-07-R85-scan-coverage-held-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no lookups. This is a self-report and cannot be checked.
- **Coverage, and any gap:** items 1 to 7 were each answered. Item 7 says
  the adversarial framing fits the agent and overstates the operator's side,
  where rule quality is out of scope.
- **Citations:** line numbers refer to positions in the bundle and are hints.
  Each finding was located by the function it names.
- **Ingestion and echo:** 80,536 input tokens reported by Google's API
  against a floor of 55,183; all four bundle markers echoed.

---

reviewed/R43
33fa477
packages/conformance/src/registry/security.ts
3da40004616097e47b37fca7d5ca3f55

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/adapters/src/security.ts:174-178` — factually wrong — high**
   - **Bypass (operator)**: `gitleaksRulesProblem` reads `document.extend.disabledRules` and `document.rules` with exact-case property lookups on the object returned by `smol-toml` (which preserves TOML key casing). Gitleaks 8.21.2 loads TOML through `spf13/viper` + `mapstructure`, which matches TOML keys case-insensitively (Viper lowercases all keys internally).
     - Writing `[extend]\nuseDefault = true\ndisabledrules = ["aws-access-token", "private-key", ...]` (every default rule except `github-pat`) leaves `document.extend.disabledRules` as `undefined`, so `gitleaksRulesProblem` returns `null`, `proveEveryPath` passes because `github-pat` still fires on the proof secret, and 194 of 195 default rules are turned off.
     - Writing `[extend]\nuseDefault = true\n\n[[RULES]]\nid = "aws-access-token"\nregex = '''zzzneverzzz'''\n` leaves `document.rules` as `undefined`, so `gitleaksRulesProblem` returns `null`, while gitleaks loads `[[RULES]]` and replaces the `aws-access-token` default rule.
   - **Confidence**: High (Viper's case-insensitive key loading is standard in gitleaks 8.x; verify by running both configs through the pinned 8.21.2 image in `DEFAULT_RULE_REPLACED`).
   - **Resolution**: Inspect TOML keys case-insensitively (or reject any table with keys whose lowercased form matches `extend`, `disabledrules`, `rules`, or `id` in non-canonical casing) in `gitleaksRulesProblem`, and add conformance cases for `disabledrules` and `[[RULES]]` against the pinned gitleaks image in `packages/conformance/src/registry/scan-held.ts:168-216`.

2. **`packages/api/src/scan.ts:236-275` (`proveEveryPath`) — factually wrong — high**
   - **Bypass (operator & agent)**: `proveEveryPath` probes every path in the tree by writing a fixed plain-text line (`TOKEN=ghp_...\n`) to a synthetic proof tree, rather than testing the real file's bytes or restricting conditional allowlists. This creates two distinct bypasses:
     - **Operator bypass via `[[allowlists]]` with `condition = "AND"`**: Gitleaks 8.21.2 supports `[[allowlists]]` with `condition = "AND"`, `paths`, `regexTarget = "line"`, and RE2 `regexes`. An operator can hide any directory or the entire tree while passing `proveEveryPath`:
       ```toml
       [extend]
       useDefault = true

       [[allowlists]]
       condition = "AND"
       paths = ['''^fixtures/''']
       regexTarget = "line"
       regexes = ['''^([^T]|T[^O]|TO[^K]|TOK[^E]|TOKE[^N]|TOKEN[^=])''']
       ```
       In the proof tree, every line starts with `TOKEN=`, so the `AND` condition is false and the proof secret is reported at every path; in the real tree, every finding under `fixtures/` (or `.*`) on a line not starting with `TOKEN=` is silently suppressed.
     - **Agent bypass via binary file detection (`application/octet-stream`)**: Gitleaks 8.21.2 `dir` mode inspects file content with `gabriel-vasile/mimetype` and skips files detected as `application/octet-stream`. An agent can place leading NUL bytes (e.g., `\x00\x00\x00\x00` in a data/text file, or `/* \x00\x00\x00\x00 */` in a `.js` file) before a real secret. `proveEveryPath` writes ASCII `proof.text` (`text/plain`) at that path and succeeds, while the actual scan of `scratch.tree` skips the file and reports clean.
   - **Confidence**: High on both (verify both against the pinned 8.21.2 image: the `[[allowlists]]` config above, and a file starting with `\x00\x00\x00\x00\nTOKEN=<PAT>\n`).
   - **Resolution**: For the operator bypass, reject `allowlist`/`allowlists` entries that combine `paths` with `condition = "AND"` (or refuse path-scoped allowlists in `gitleaksRulesProblem` altogether, since the README already notes fixtures need no path allowlist because base findings do not fail a run). For the agent bypass, verify whether the pinned gitleaks skips `application/octet-stream` files; if so, either prove by appending the proof secret to a copy of the file's actual bytes (so binary-skipped files are detected as unproved and refused or handled) or refuse files in the tree whose content gitleaks' MIME detector classifies as binary.

3. **`packages/adapters/src/security.ts:327-344` (`semgrepParts`) — unclear — medium**
   - **Potential bypass (operator)**: `semgrepParts` classifies a rule as `text` only when `named.every(...)` is in `TEXT_LANGUAGES`, and routes any rule that mixes a text language with a parsed language (e.g., `languages: [typescript, generic]` or `languages: [typescript, regex]` with `pattern-regex: zzzneverzzz`) into the `language` scan. This relies on an untested assumption in the comment (`security.ts:322`) that Semgrep 1.95.0 refuses to load any mixed rule. If Semgrep 1.95.0 accepts a `pattern-regex` rule with mixed `[typescript, generic]` or `[typescript, regex]`, the `language` scan will list every file in the tree as scanned and completely defeat the language/text split. Neither `source.test.ts` nor `scan-held.ts` runs a mixed rule through the pinned Semgrep image to prove it is refused.
   - **Confidence**: Medium — Semgrep 1.95.0 may reject mixed `languages` at rule-parse time even for `pattern-regex`; check by running a `pattern-regex` rule with `languages: [typescript, generic]` and `[typescript, regex]` in the pinned 1.95.0 image.
   - **Resolution**: Have `semgrepParts` return `undefined` (refuse) whenever a rule mixes `TEXT_LANGUAGES` with any other language or has an empty/missing `languages` list, instead of forwarding it to the `language` scan; add a conformance test in `HELD_TO_ITS_LANGUAGE` verifying the refusal.

4. **`packages/adapters/src/security.ts:364-371` (`namesSourceInterpreter`) — factually wrong — medium**
   - **Bypass (agent)**: When a `#!` line invokes `env`, `namesSourceInterpreter` skips tokens starting with `-` or containing `=` and treats the first remaining token as the interpreter. It does not account for `env` options that take a separate argument (`-u NAME`, `--unset NAME`, `-C DIR`, `--chdir DIR`, `-a ARG0`).
     - An agent can create an executable extensionless script `bin/cli` (mode `0o755`) starting with `#!/usr/bin/env -S -u FOO node` (or `python3`). `namesSourceInterpreter` skips `-S` and `-u`, picks `FOO` as `command`, evaluates `SOURCE_INTERPRETER.test('FOO')` as `false`, and excludes `bin/cli` from `sourceIn`. Under rules that do not cover JavaScript/Python, the scan passes as clean while `./bin/cli` executes as Node.js/Python.
   - **Confidence**: High.
   - **Resolution**: Account for `env` flags that consume a following argument (e.g. `-u`, `-C`, `-P`, `-a`, `--unset`, `--chdir`, `--argv0`) when finding the command, or fail closed by treating any `env` shebang containing a known source interpreter token (or any unrecognized flag form) as source.

5. **`packages/api/src/scan.ts:150-159` (`sourceIn`) — factually wrong — medium**
   - **Bypass (agent)**: `sourceIn` includes symlinks that carry a source extension (so Semgrep's non-following causes a refusal), but skips extensionless symlinks (`extension === '' && !entry.link`). An agent can write executable Node.js/Python code into `data/payload.dat` (`#!/usr/bin/env node\neval(x)\n`, mode `0o755`) and create a symlink `bin/cli -> ../data/payload.dat`. `data/payload.dat` is not a known extension and `bin/cli` is skipped because `entry.link` is `true`, so neither file is held to static-analysis coverage while `./bin/cli` executes as Node.js.
   - **Confidence**: High.
   - **Resolution**: Include extensionless symlinks in `sourceIn` (or resolve symlinks within the tree to inspect their target's first line and still include the link path so Semgrep's refusal triggers).

6. **`packages/conformance/src/registry/scan-held.ts:62-115` (`HELD_TO_ITS_LANGUAGE`) — unclear — low**
   - **Assertion gap**: `HELD_TO_ITS_LANGUAGE` tests `stray` (a `.py` file with no Python manifest) only under `NODE_LANGUAGES` (unread) and `initRules` (found), never under `rules(NODE_LANGUAGES, TEXT_ALL)` (read only by a text rule). Because `EVERY_SOURCE_LANGUAGE` (`packages/adapters/src/security.ts:347`) combines `[javascript, typescript, python]` in a single rule — a combination `packages/api/src/init.ts:138-140` explicitly notes behaves anomalously on `.py` in Semgrep 1.95.0 — a regression where `EVERY_SOURCE_LANGUAGE` stopped listing `.py` files in `paths.scanned` would leave `HELD_TO_ITS_LANGUAGE` passing while allowing text rules to stand in for Python language rules.
   - **Resolution**: Add a case in `HELD_TO_ITS_LANGUAGE` running `rules(NODE_LANGUAGES, TEXT_ALL)` over `stray` expecting `{ text: 'scripts/task.py' }`.

7. **`packages/api/src/scan.ts:251-256` (`proveEveryPath`) — a tradeoff I would have made differently — low**
   - **Issue (fails closed, unhandled throw)**: If an agent creates a default-hidden file inside a read-only directory (e.g., `node_modules/pkg` with mode `0o555` holding `index.js`), `copyScanned` preserves directory permissions, causing `rename` in `proveEveryPath` to throw `EACCES` and the `finally` block's `rm(scratch.dir, { recursive: true, force: true })` to also fail with `EACCES`, leaving the scratch directory on disk and rejecting with an unhandled error rather than returning a structured refusal.
   - **Resolution**: Make copied directories writable by the runtime user before mutating or removing `scratch.tree`.

---

### Assessment of Mechanisms & Conformance Edits (Questions 4, 6, 7)

- **TypeScript escape hatches (Question 4)**: No exploitable TypeScript escape hatches (`any`, unsafe casts, declaration merging, module augmentation, type predicates) were found in the production code under review. `document.rules as unknown[]` (`security.ts:338`) narrows safely after `Array.isArray`.
- **Earlier conformance files (`decisions.ts`, `nightly.ts`, `scan-coverage.ts`, `scanning.ts`)**: None of the edits weaken what the assertions check or cause them to accept something they previously rejected. Updating `DRIVER_CALL` from `3` to `4` in `decisions.ts`, checking both proof and scan sandboxes in `SCAN_DENY_ALL` in `nightly.ts`, updating `ScriptedProvider.#withProof` to inspect actual proof files, and dropping the obsolete `stack` parameter in `scan-coverage.ts` and `scanning.ts` all preserve the original invariants.
- **Mechanisms assessed as sound (Question 6)**:
  - **Language/text rule splitting + runtime probe (`uncovered`)**: Running language and text rules as separate scans and querying `coverage.every` on the real tree (only when a source file was read solely by text rules) is structurally sound (once `semgrepParts` refuses mixed rules). Because `paths.scanned` is read from Semgrep's actual run over the real tree, it also fails closed if Semgrep skips a file as minified or unreadable.
  - **File-based source discovery (`SOURCE_EXTENSIONS`, `sourceIn`)**: Removing manifest-based stack detection eliminates the entire class of stray-language and dropped-manifest bypasses.
  - **Separate proof tree + set-aside remapping (`layProof`, `rootClash`, `SCAN_SET_ASIDE_DIR`)**: Keeping proof files out of `scratch.tree` guarantees that no seeded secret or proof path enters the scanned copy or its results; case-insensitive `rootClash` prevents collisions; moving default-allowlisted files (like `go.sum` and `node_modules/**`) to `runtime-scan-set-aside/<n>`, re-proving them under the pinned rules, and remapping findings back to original paths without leaking internal names is clean and effective against path-name hiding.
  - **Pinning `SECRET_SCAN_DEFAULT_RULES` to the image binary**: Extracting the rule IDs from `/usr/bin/gitleaks` in `DEFAULT_RULE_REPLACED` keeps the list honest as the image pin moves.
- **Framing critique (Question 7)**: The adversarial framing is right for the **agent**, who controls only the tree and not the rules: smuggling code or secrets past locked, well-intentioned rules (via binary headers, `env` shebang flags, or symlinks) is a real security boundary. For the **operator**, however, treating these checks as holding against a "capable, motivated" adversary while explicitly placing rule quality and value allowlists out of scope is internally inconsistent: an operator who wants a green run with minimal effort can trivially satisfy every coverage check with a no-op language rule (`pattern: zzz_never_matches(...)`) or a value allowlist matching everything except `ghp_`. The right question for the operator side is whether these checks reliably catch *accidental misconfiguration and lazy broad exclusions* (which they mostly do, aside from the Viper key-casing and `condition = "AND"` gaps), while reserving the true adversarial bar for the agent's control over the tree.