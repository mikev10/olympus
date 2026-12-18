# Triage of R93's external reviews, 2026-12-09

Two reviews, both `counted`, each on its first run:
`2026-12-09-R93-static-analysis-names-review-codex.md` (gpt-6-astra, 56,267
input tokens against a floor of 31,594) and
`2026-12-09-R93-static-analysis-names-review-gemini.md`
(gemini-4-neon-medium, through the subscription, 47,651 against the same
floor). Each reply's SHA-256 matched its manifest's `replySha256` before its
header was prepended (codex `b726cc1c…`, gemini `efddd47d…`).

**Counts.** Codex: 6 findings. 5 hold, 1 holds in part, 0 do not hold.
Gemini: 7 findings. 5 hold, 1 holds in part, 1 holds only as a latent gap.
Both families raised 4 mechanisms: an `env` operand that picks the wrong
language, an extension and a first line of different languages, the
assertion's Python fixture, and the weekly cap. Verification went to three
fresh-context verifiers. The shebang claims were also run through
`sourceInterpreter` and `semgrepParsedAs` directly, and the assertion was run
against the pinned image before and after the fix.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | Under `env`, an option's operand (`-u node`) is taken as the interpreter, so a Python script is named `.js` and judged by JavaScript rules | both | holds | fixed |
| codex-2, gemini-3 | A file with a source extension and a first line of another language (`tool.js` with `#!…python3`) is judged by the extension's language | both | holds | fixed |
| gemini-2 | `--split-string=python3` and `-iSnode` are not read as naming an interpreter, so the script is not source at all | gemini | holds (since R85) | fixed |
| gemini-7 | The clash check looks in the directory of the file's path, not of the name given | gemini | holds as a latent gap: `semgrepParsedAs` never leaves the directory | fixed (refused) |
| codex-5, gemini-4 (1) | The Python fixture is valid JavaScript, so naming Python as `.js` would still pass the assertion | both | holds | fixed |
| gemini-4 (2) | No conformance case has two renamed files given one name | gemini | holds for the assertion; the unit test `scan.test.ts` refuses that case and fails with the check deleted | rejected for the assertion |
| codex-6, gemini-4 (3) | The assertion hardcodes the given names, and matches refusal wording | both | names: holds; wording: holds, as every scan assertion in the directory does | names fixed; wording rejected |
| codex-3, codex-4, gemini-5 | `merge-unit`'s weekly cap: no lock, label left on after a failure, re-trigger before the check, malformed ledger, per-clone ledger | both | holds | owned by a tooling change: #424 (commented with the two new points) |
| gemini-6 | `local-check`: root-level changes choose no entry with no note; non-ASCII paths are quoted | gemini | holds in part: the full run still checks everything | owned by a tooling change: filed #426 |

## codex-1, gemini-1: an `env` operand picks the language

**Checked.** `sourceInterpreter('#!/usr/bin/env -S -u node python3')` returned
`node`, and `semgrepParsedAs('bin/tool', …)` returned `bin/tool.js`. The
reverse line returned `bin/tool.py`. `uncovered` holds a file only to being in
the language scan's list, not to the language it runs as. The word-picking
loop is R85's, and it is deliberately loose, so that more files count as
source. R93 is what made the first such word decide the language.

**Changed.** `sourceInterpreters` returns every word that names an interpreter.
`semgrepParsedAs` returns `null` where they name two languages (Python, or
JavaScript and TypeScript), and `nameForLanguage` refuses such a file, naming
it. Two runners of one language name it `.ts` where either takes TypeScript,
since the TypeScript parser reads JavaScript too. Working out which word `env`
runs was rejected: GNU and BSD `env` differ in which options take an operand,
and a parser that guesses wrong fails open. The refusal fails closed. To
reverse it, return the first word's language.

## codex-2, gemini-3: an extension and a first line of different languages

**Checked.** `semgrepParsedAs('bin/tool.js', '#!/usr/bin/env python3')`
returned `undefined`, and `nameForLanguage` did not read the first line of a
file with a source extension. Run against the pre-fix code, the new assertion
row was scanned and accepted. Semgrep on this host reported the Python rule at
`bin/tool.js` there, so the pinned Semgrep itself followed the first line of
an executable file. On a host that keeps modes it would read the file as
JavaScript.

**Changed.** Every source file that is not a link is asked with its first
line. A first line naming a language other than the extension's is `null`, a
refusal naming the file. Running both languages was rejected: it would need a
third scan, and a file run directly has one language. A first line that cannot
be read is a refusal, not a throw. To reverse it, stop passing the first line
for a file with a source extension.

## gemini-2: `--split-string=` and clustered `-S`

**Checked.** `--split-string=python3`, `-iSnode` and `-vSpython3` each
returned `undefined` and `namesSourceInterpreter` false, so the script was not
source and nothing required a language rule to read it. This was so since
R85, and R93 reads the same function.

**Changed.** A word is read after stripping quotes, `--split-string=`, and any
short options up to and including `S`. This only adds source files. To reverse
it, restore `replace(/^-S/, '')`.

## gemini-7: the clash check's directory

**Checked.** The verifier found the mismatch real and latent: `semgrepParsedAs`
only appends an extension, so its names never leave the directory.

**Changed.** A name outside the file's own directory is refused, naming the
file, so the contract on `parsedAs` is enforced rather than assumed. The unit
test that relied on such a name to make a rename fail now uses a name
longer than any file system takes.

## codex-5, gemini-4 (1): the Python fixture

**Checked.** `eval(input())` after a Python first line is valid
JavaScript, and the JavaScript rule matched `eval`, so a regression that named
Python scripts `.js` would still have passed.

**Changed.** The Python rule matches `exec(...)` and the JavaScript and
TypeScript rule `eval(...)`. The Python fixture calls `exec`, so a file parsed
as the wrong language reports nothing. Two refusal rows were added: a `.js`
file whose first line names `python3`, and a script whose first line names
`node` as an operand before `python3`. Against the pre-fix source the
assertion failed ("a .js file whose first line names python3 was not
refused"). After the fix it passed.

## gemini-4 (2): two renamed files on one name

**Checked.** The conformance assertion has no such case. On this Windows host
it cannot have one: the only construction under `semgrepParsedAs` is
`mod.mts` beside `MOD.MTS`, which one directory cannot hold here. The unit
test `a name the copy already holds … or that two files would both be given`
refuses `src/x.cts` and `src/x.mts` under a stand-in that names both
`src/x.ts`, and it fails with `names.set` deleted. **Rejected** for the
assertion. The deletion it describes is caught by the unit test.

## codex-6, gemini-4 (3): hardcoded names and refusal wording

**Names: changed.** The check that no given name reaches the stored result
now asks `semgrepParsedAs` for each name, and refuses when it gives other
than six. **Wording: rejected.** Every scan assertion in
`packages/conformance/src/registry/` matches the runtime's refusal text with
`includes` (scan-held.ts, scan-coverage.ts, scan-reach.ts). The reason is the
outcome's only field, so the text is the interface. Structured refusal codes
would be a contract change for every scanner.

## codex-3, codex-4, gemini-5: the weekly cap (#420, riding in the range)

**Checked.** The lock, the label left on after a failure, and the re-trigger
order hold as #424 describes. That issue was filed from R89's review earlier
the same day. Two points were new: no rule for an unreadable or malformed
ledger, and the ledger being per clone. Both hold. **Owner:** a tooling
change. Both new points were added to #424. Not fixed on this branch, because
session tooling goes through its own pull request.

## gemini-6: `local-check` (#418, riding in the range)

**Checked.** A root-only change yields no package and skips the choosing step
with no note, and `git diff --name-only` runs without `-z` or
`core.quotepath=false`. The consequence is smaller than stated: preflight
still runs its fixed entries and the named ones, and the full run checks
everything. **Owner:** a tooling change, filed as #426.

## Item 7, framing

Both families called the framing right. Both sharpened it: being listed by
some language rule is not coverage by the language the file runs as. That is
what codex-1, codex-2, gemini-1 and gemini-3 found, and the fixes above answer
it.

## Fix commits, and how they were checked

The runtime fixes (codex-1, codex-2, gemini-1, gemini-2, gemini-3,
gemini-7) change the same two functions, `semgrepParsedAs` and
`nameForLanguage`, so they are one commit with their unit tests. The
assertion fix (codex-5, gemini-4, codex-6) is a second commit. Each new unit
test was seen failing on the old code first. The new assertion rows failed
against the pre-fix source and passed after the fix. All 13 scan
assertions in the registry passed against the pinned images.
`node scripts/local-check.ts full` ran once, after the last fix, in place of
a preflight per commit: on these packages the preflight reaches 410 entries,
which is the full run.
