# External review of R128, codex, 2026-12-22

R128, a change to a file an agent or an editor runs or obeys waits for a person. The findings are triaged in `2026-12-22-R128-agent-files-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini also raised 1 (gemini-4), 3 (gemini-2, gemini-3), 4 in its quoting half (gemini-5), 5 (gemini-6), 6 (gemini-7, and gemini-6 for the guard) and 7 (gemini-6, gemini-7). Codex alone raised 2 as a finding (gemini names it under its framing), 4's rename half, and 8 as a list of cases (gemini-1 raises the link).
- **Date:** 2026-12-22
- **Bundle:** `2026-12-22-R128-agent-files-review-bundle.txt`, SHA-256 `5683365bc6cc0fc69896196a6ce32efb362372e85ac17da163def788912293bc` (the manifest's `bundleSha256`), base `1d149e2a` (the `v2` commit the unit started on, chosen by the maintainer; D-R128-04), head `022f0dd2` (the unit's tip before the review). It held the unit's eleven changed files outside `docs/decisions/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-22-R128-agent-files-review-prompt.txt`.
- **Prior context and lookups:** it says it had no prior project context and looked up public documentation of the tools, Git and regular expressions, not the project. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 7 are each answered; item 2 with "not tautologies", item 7 with a distinction it draws within the framing.
- **Citations:** line numbers are positions in the bundle's diffs and were treated as hints.

---

BASE: 1d149e2a  
HEAD: 022f0dd2  
packages/conformance/src/registry/i3.ts  
962ba31b12bf5ccf2f7a2919ec9d731b

I had no prior project context. I reviewed the complete inline bundle and looked up official tool-loading, Git, and regex documentation; I did not search for the project or its author. Local command execution was blocked, so I did not run the project tests or independently verify the attachment’s SHA-256.

1. **`packages/adapters/src/agent-files.ts:25` — factually wrong — high — documented editor and agent inputs are missing.**

   With `protectedPaths: []`, add `project.code-workspace` containing workspace settings or tasks. Its path matches none of the runtime globs. Opening that workspace makes VS Code use those settings and tasks. This requires opening the workspace file; merely opening its containing folder is not equivalent. [VS Code documentation](https://code.visualstudio.com/docs/editing/workspaces/workspaces)

   Another construction is `.github/hooks/session.json`: Copilot documents `.github/hooks/*.json` as executable hook configuration, whereas this list covers only `.github/copilot-instructions.md`. The shipped policy’s `.github/**` happens to cover that example, but the promised policy-independent protection does not. [GitHub customization reference](https://docs.github.com/en/copilot/reference/customization-cheat-sheet)

   Both additions leave the conformance fixtures passing. **Resolution:** inventory the supported tools’ actual loading locations, cover these inputs, and add independent fixtures for them. Confidence is high for the documented tools; deployed tool versions are not supplied.

2. **`packages/api/src/tamper.ts:174` — factually wrong — high — changing an indirectly loaded input does not require changing a protected filename.**

   Start with an admitted `CLAUDE.md` that imports `@docs/session-instructions.md`. Change only `docs/session-instructions.md`. The protected entry point remains unchanged, and the changed target matches no built-in glob. Claude loads imported files into its instruction context. [Claude memory documentation](https://code.claude.com/docs/en/memory#import-additional-files)

   This is not a request to judge a pre-existing file’s harmfulness: the instruction bytes changed in this run. The same structural problem applies when an unchanged hook configuration invokes a repository script outside the protected directories.

   Both assertions still pass. **Resolution:** track repository-local instruction imports and executable dependencies of protected configuration, or explicitly narrow the guarantee to changes to enumerated entry-point filenames. A filename list alone cannot establish the broader property.

3. **`.github/protected-paths.txt:38` — factually wrong — high — the repository guard omits ordinary instruction files covered by the runtime.**

   Add or edit `packages/app/CLAUDE.md`, root `AGENTS.md`, `.cursor/rules/setup.mdc`, or `.agents/skills/setup/SKILL.md`. None matches the supplied pattern file. Its existing `^CLAUDE\.md$` protects only that root filename.

   These paths steer tools already named by this unit, but need no label through this guard. The assertion passes because its `GUARDED` list does not include them (`packages/conformance/src/registry/agent-files.ts:151`).

   Case variants such as `.Claude/settings.json` also escape these case-sensitive patterns while potentially being loaded on a case-insensitive filesystem.

   **Resolution:** bring the repository patterns and fixtures into agreement with the intended tool coverage, nesting, and case behavior. The review-runner paths themselves are covered for ordinary, literally represented filenames.

4. **`.github/protected-paths.txt:38` — factually wrong — high — matching Git’s displayed filenames loses protected changes.**

   Add root `.claude/rules/é.md`. With Git’s normal pathname quoting, `git diff --name-only` represents this as a quoted pathname with escaped non-ASCII bytes. The line begins with `"`, so `(^|/)\.claude/` does not match the root directory. A tab in the rule filename supplies a similar construction without depending on non-ASCII quoting settings. Claude supports Markdown rules under `.claude/rules/`. [Git pathname output](https://git-scm.com/docs/git-diff), [Claude rules documentation](https://code.claude.com/docs/en/memory)

   The assertion tests raw JavaScript path strings, never Git output, so it cannot catch this.

   There is also a rename issue **if rename detection is enabled**: moving `CLAUDE.md` to an unguarded name can leave `--name-only` reporting only the destination. Removing the original instructions then escapes the root pattern.

   **Resolution:** consume NUL-delimited Git output and inspect both sides of renames, or disable rename detection so removals and additions are individually checked. Exercise the actual Git-to-matcher pipeline. The quoting finding follows the workflow behavior described in the prompt; the workflow implementation is absent.

5. **`packages/conformance/src/registry/agent-files.ts:166` — factually wrong — medium — the assertion does not interpret patterns as the workflow does.**

   `new RegExp(line, 'u')` uses JavaScript regex syntax, not extended regular expressions.

   In the permissive direction, adding a JavaScript lookahead such as `(?=.)` to a required pattern preserves its JavaScript matches, so this assertion passes, while producing a pattern outside POSIX ERE syntax. Whether the workflow then refuses or mishandles the regex error cannot be established without its source.

   In the restrictive direction, replacing the Claude pattern with the valid ERE `(^|/)\.claude/[[:print:]]+` covers the ordinary fixture paths but throws during JavaScript compilation. I verified that JavaScript exception. POSIX character classes are supported by the ERE engine. [GNU regex documentation](https://www.gnu.org/software/grep/manual/grep.pdf)

   **Resolution:** invoke the workflow’s actual matcher with the same options and locale, and assert that malformed patterns fail closed. Prefer sharing the guard implementation rather than reproducing it in another regex dialect.

6. **`packages/conformance/src/registry/agent-files.ts:106` — factually wrong — medium — the fixtures do not establish whole-directory or all-change coverage.**

   Replace the production `.gemini/**` entry with `.gemini/settings.json`. Every present positive fixture still passes, but `.gemini/commands/review.toml` stops being protected. Likewise, narrowing `.vscode/**` to just its two tested filenames passes while dropping other files under that directory.

   An analysis regression that discards deletions also passes: the fixtures exercise additions and edits, but no deletions. Deleting `AGENTS.override.md`, for example, changes which instructions a subsequent session receives.

   The repository assertion has the same weakness: replacing directory patterns with exact alternatives for its fixture paths can preserve every assertion while dropping other rules or review-runner modules.

   **Resolution:** test arbitrary descendants, nested and mixed-case variants across each family, deletion and rename cases, and multiple simultaneous changes. Include file-kind transitions and links in the tree-diff tests. These assertions are useful examples, but do not support their full advertised coverage.

7. **`packages/conformance/src/registry/agent-files.ts:118` and `:172` — factually wrong — medium — legitimate additional protection makes the controls fail.**

   Add `README.md` to the shipped policy’s protected paths. That is a valid operator choice. The control fixture changes `README.md`, then demands that *no* protected paths be reported, so conformance fails despite correct analysis.

   Similarly, adding `^scripts/unit-status\.ts$` to the repository guard makes the second assertion fail because that path is permanently designated `UNGUARDED`. Protecting another maintenance script does not violate the agent-file guarantee.

   **Resolution:** run matcher-specific negative controls under an empty policy. For the shipped policy and repository guard, account for independently configured protection rather than asserting that these particular files must remain unprotected.

8. **`packages/api/src/tamper.ts:167` — unclear — medium — completeness of the changed-path input is an unverified security dependency.**

   All new protection operates on the output of `diffTrees(..., { skipDirectory })`. Neither implementation appears in the bundle.

   Specific cases requiring verification are:

   - Replacing a protected file with a symlink, including a link to initially identical bytes.
   - Changing the target of an unchanged protected symlink.
   - Replacing a protected directory with a link.
   - Changing a protected filename beneath a directory the walker prunes.
   - Mode-only changes to executable hooks.

   If the walker ignores links, compares only dereferenced content, or prunes relevant paths, the new loop cannot recover the omitted changes. The new fixtures create only regular files.

   **Resolution:** inspect those implementations and add executable cases demonstrating escalation or refusal. I cannot claim a confirmed link or traversal bypass from the supplied source alone.

The visible union mechanism is sound **given a complete changed-path list**: runtime matches are added independently of policy, deduplicated, and returned sorted (`tamper.ts:170–174`). The matcher explicitly enables dotfiles and case-insensitive matching (`agent-files.ts:31`). The assertions genuinely call analysis and transition code; they are not tautologies. The positive/negative transition pair also checks that protected findings matter when automatic advancement is otherwise permitted.

I found no visible catch-and-pass path in the two new assertions. Missing files, invalid policy, regex exceptions, and awaited analysis errors propagate; an empty pattern list explicitly throws. Whether the registry runner treats those failures correctly is outside the supplied source.

The `as never` cast at conformance line 135 bypasses type checking for a test-policy key. It does not bypass runtime analysis or give the workspace-controlled party access to trusted components. Likewise, `readonly` is not runtime freezing, but mutating the runtime’s array requires the in-process access excluded by this threat model. I found no demonstrated declaration-merging, augmentation, generic-erasure, or type-predicate exploit here.

The adversarial framing is appropriate for the stated guarantee. The central distinction is between **protecting named configuration entry points** and **detecting every change to what those entry points cause a session to load or execute**. This patch makes useful progress on the first; its filename list and example-based assertions do not establish the second.