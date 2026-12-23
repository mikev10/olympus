# Triage of R128's external reviews, 2026-12-22

Both reviews counted, on the first run of each:

| Family | Model | Ingestion (floor 14,654) | Outcome |
|---|---|---|---|
| codex | gpt-6-astra | 33,170 | counted |
| gemini | gemini-4-neon-medium (subscription, nothing billed) | 22,297 | counted |

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 8 | 4 | 4 | 0 |
| Gemini | 8 | 4 | 3 | 1 |

**How they were checked:** by running each construction, not by a second reader: the guard's cases through the workflow's own shell loop, `git` and `grep -E` in a scratch repository; the runtime's through `analyzeTamper` and `isAgentFile`; the tools' files against the tools' own documentation. No fresh-context pass was made, so a finding settled by reading alone (codex-8, gemini-8) has had one reader.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-4 | other files the listed tools load are not on the list | both | codex holds; gemini in part | fixed, d524b852 |
| codex-2 | a file that an unchanged listed file imports or runs is not caught | codex (gemini, framing) | holds | the limit stated, d524b852; not followed (D-R128-05, 3) |
| codex-3 / gemini-2, gemini-3 | the repository's guard misses instruction files, nested copies, and case | both | codex-3 and gemini-3 hold; gemini-2 in part | fixed, b8f2954d |
| codex-4 / gemini-5 | a name git quotes passes the guard; so does a rename | both (rename: codex) | holds | quoting fixed for the unit's patterns, b8f2954d; the rename, and quoting for the older patterns, owner R125 (D-R128-06) |
| codex-5 / gemini-6 | the entry reads the patterns in another dialect than the workflow | both | codex in part; gemini holds | fixed, b8f2954d |
| codex-6 / gemini-7 | the fixtures leave a narrowed directory, a deletion, depth and case unshown | both | holds | fixed, d524b852, b8f2954d |
| codex-7 | a control fails when an operator or this repository protects more | codex (gemini-6, gemini-7) | holds in part | fixed, d524b852, b8f2954d |
| codex-8 | links, mode changes and pruned directories may be lost before the list is read | codex | holds in part | cases added, d524b852; no defect found |
| gemini-1 | a link in a directory's place matches nothing | gemini | holds in part | guard fixed, b8f2954d; the runtime already matched it, and is now shown to |
| gemini-8 | `as never` hides a change to the policy key's type | gemini | does not hold as a defect | rejected |

## The findings

### codex-1 and gemini-4: files the list left out

**Checked.** VS Code's documentation gives a `.code-workspace` file settings and tasks of its own; the development-container reference says `initializeCommand` runs on the host; GitHub's and VS Code's Copilot pages name `.github/instructions/`, `prompts/`, `agents/`, `skills/`, `hooks/` and `copilot/`. None matched the list. Two of gemini's paths are not in the pages read: `.github/chatmodes/`, and `.github/copilot-setup-steps.yml`, which is under `.github/workflows/`.

**Changed.** The list, the policy's comment, the README and the entry. The entry failed first, naming each.

### codex-2: imports, and scripts a hook runs

**Checked.** Claude Code's documentation says `@path` in a `CLAUDE.md` loads that file. The list compares names, so a change to the imported file alone is not reported.

**Changed.** The module's comment, the README and the policy's comment say it is not followed and tell an operator to add the path. Following imports would mean reading such a file, which the unit excludes.

### codex-3, gemini-2 and gemini-3: the guard's files, depth and case

**Checked.** `AGENTS.md`, `packages/app/CLAUDE.md` and `.Claude/settings.json` each passed the workflow's loop. gemini-2's reason, that `AGENTS.md` steers the review runner, does not hold: the runner starts each reviewer in an empty scratch directory. It steers a session opened here, which is reason enough.

**Changed.** The guard holds every file the line escalates, with each letter in both cases. Of the files tracked today the new patterns match `.claude/skills/`, `CLAUDE.md` and the review runner, and nothing else.

### codex-4 and gemini-5: quoted names and renames

**Checked.** `.claude/rules/é.md` is printed as `".claude/rules/\303\251.md"` and passed. Moving a skill, `CLAUDE.md` or a file under `packages/conformance/` elsewhere listed only the new name, and passed; `--no-renames` lists both.

**Changed.** The unit's patterns accept a quote at either end. The rename cannot be closed by a pattern, and the older patterns' quoting is not the unit's: both are in the workflow, a gate path R128 does not declare. Recorded with R125 as the owner, with a recommendation to take them sooner.

### codex-5 and gemini-6: two dialects

**Checked.** A pattern with `(?=.)` or `\d` compiles in JavaScript and means something else, or nothing, to `grep -E`. A POSIX class such as `[[:print:]]` throws in JavaScript under the `u` flag, which fails the entry and is the safe direction. gemini-6's carriage return cannot reach the file: `.gitattributes` keeps it LF in every checkout.

**Changed.** The entry refuses a pattern holding a construct the two read differently, a carriage return and an outer space among them, and shows that refusal on seven examples. It does not read the workflow: a change to that file already needs the label.

### codex-6 and gemini-7: what the fixtures left unshown

**Checked.** With `.gemini/**` narrowed to `.gemini/settings.json`, and separately with deletions dropped before the list is read, the old entry's fixtures held nothing that would fail.

**Changed.** Each directory is tried with two files of no particular kind, each name as it is, all of them at the root, below it and in upper case, added, edited and deleted together, under both policies. Both mutations now fail the entry.

### codex-7: controls tied to today's configuration

**Checked.** The coupling is real: adding `docs/**` to the example policy, or `^scripts/` to the guard, would have failed an entry with nothing wrong. The example given is not: the control's `README.md` is the same in both trees.

**Changed.** The runtime's control runs only under a policy that lists nothing. The guard's control uses paths no gate has a reason to hold.

### codex-8: the changed paths the list is given

**Checked by reading** `packages/adapters/src/files.ts`: the walk records a link as an entry and never follows it, compares links by their target text, and reports a change of kind. The directories it does not enter are dependency trees and version-control directories, whose writes a change does not carry. `integrate` takes a file's mode from the base, so a mode change alone is not merged.

**Changed.** A link in the place of each listed directory joined the entry.

### gemini-1: a link in a directory's place

**Checked.** The guard's half holds: git lists `packages/app/.claude` with no slash, and no pattern matched. The runtime's half does not: picomatch matches `.claude` against `**/.claude/**`.

**Changed.** The guard's patterns end a directory at a slash, a quote or the end of the line.

### gemini-8: the cast in a test

**Checked.** The cast names a policy cell in a test helper's argument, as two other entries do (`judged-checks.ts`, `tamper.ts`). If the key stopped meaning anything, the exit would stay `human-required` and the control beside it, which must pass with nobody asked, would fail.

### Found while checking, raised by neither

A glob's wildcard stops at a line break, so `.claude/rules/a<newline>b.md` was not on the list. Fixed, d524b852. The policy's own globs keep the gap (D-R128-05, 2).

### The framing

Both families accept it, and both draw the same line: a list of names protects the named entry points, not everything they load. That is what the documents now say. Gemini adds that no fixed list holds every tool; the module's comment says which tools it holds.
