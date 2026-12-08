# Triage of R85's external reviews, 2026-12-07

Two reviews counted: Codex (gpt-6-astra) and Gemini (gemini-4-neon), each
from the same bundle, SHA-256
`d8f41a0298aabc8914c95296206c4dae81426c7685b0467b0a9a6e13e75023d4`. Gemini's
first run was `FAILED` (HTTP 402, the key's prepaid balance was empty, no
reply); its second run counted and is the one triaged here. Each reply's
SHA-256 matched its manifest's `replySha256` before a header was prepended.

## Counts

| Family | Findings | Holds | Holds in part | Does not hold |
|---|---|---|---|---|
| codex | 3 | 2 | 1 | 0 |
| gemini | 7 | 3 | 3 | 1 |

One finding was raised by both families: codex-2 and gemini-4. Agreement
raised its priority and was not taken as evidence; it was run like the rest.

Every finding that predicts scanner behaviour was run against the pinned
images, gitleaks 8.21.2 and Semgrep 1.95.0, before any change. A subagent
with no knowledge of who wrote the code read each cited function against the
finding's text; where its reading and a run differ, the run stands.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A source file no language rule reads under its own name passes on a text rule alone | codex | Holds; it is the recorded choice D-R85-02 | Known limit, #374 |
| codex-2, gemini-4 | `env -S -u FOO node` is not read as naming node | both | Holds | Fixed |
| codex-3 | A link is not proved, and its target text is never scanned | codex | Holds in part | Known limit, #375 |
| gemini-1 | gitleaks reads keys in any case; `[[RULES]]` gets past the refusal | gemini | Holds for `[[RULES]]`; `disabledrules` does nothing in this image | Fixed |
| gemini-2 | The proof is a fixed line at a path, so a line allowlist or a binary header hides a real secret | gemini | Holds in part | Known limit, #375 |
| gemini-3 | A rule mixing a text language with a parsed one may load and defeat the split | gemini | Does not hold | Rejected |
| gemini-5 | An extensionless link to a `.dat` script escapes coverage | gemini | Holds in part: the link adds nothing, the `.dat` script is the gap | Fixed |
| gemini-6 | No case holds a `.py` file read only by a text rule | gemini | Holds | Case added |
| gemini-7 | A read-only directory makes the scan throw | gemini | Holds in part: read from the code, not reproduced | Recorded, #376 |

## codex-1: text coverage where no language rule can read the file

Checked: `uncovered` (`packages/api/src/scan.ts`) refuses a file the text
rules alone read only when the runtime's own probe lists it. A file on
neither list, `.mts`, `.cts`, `UP.TS`, or a script that is not executable, is
accepted on the text rule. The subagent confirmed the path and corrected one
detail: the runtime never reads the executable bit; Semgrep does.

This is what D-R85-02 chose and the README states. With no text rule the same
file is refused as unread. The reviewer's remedy, scanning the file under a
name a language rule reads, is sound and is new work: it changes what the
copy holds for static analysis. Recorded as #374, D-R85-19. Nothing changed.

## codex-2 and gemini-4: `env` options that take a word

Run: an executable `bin/task` beginning `#!/usr/bin/env -S -u FOO node` is
listed and matched by the pinned Semgrep under a JavaScript rule. The runtime
took `FOO` for the command and did not call the file source, so TypeScript
rules alone were read as a whole scan.

Fixed in `namesSourceInterpreter` (`packages/adapters/src/security.ts`): a
line through `env` is source where any word but an assignment names an
interpreter. Parsing `env`'s options was rejected: a table of them goes stale
and admits what it does not list. The chosen reading over-refuses
(`env -u node sh`) and never admits. Tests: `packages/adapters/test/source.test.ts`,
and two cases in `I5.static-analysis-holds-each-source-file-to-a-rule-of-its-language`,
which failed against the old code ("was read as a scan"). D-R85-17.

## codex-3: links and the secret scan

Checked: `proveEveryPath` drops links before it lays the proof, and the copy
keeps a link as a link (D-R85-09). A link's target inside the tree is a file
of the tree and is proved where it sits, so the reviewer's `credentials.json`
link hides nothing the tree holds. What does hold: the link's own target
text, which git stores as its content, is never scanned. A token placed
there is a deliberate encoding, which no secret scanner here holds against.
Recorded with gemini-2 as #375, D-R85-19. Nothing changed.

## gemini-1: key case in a gitleaks configuration

Run: with `[extend] useDefault = true` and `[[RULES]] id = "github-pat"` with
a pattern that never matches, the pinned gitleaks reports no `github-pat`
finding; the token is reported by `generic-api-key`. So the upper-case table
replaces the default rule, and `gitleaksRulesProblem` admitted it.
`disabledrules = [...]` changes nothing, as `disabledRules` does not in this
image (D-R85-06).

Fixed: the document's keys, `extend`'s and each rule's are folded to lower
case for both refusals, and two keys that differ only in case are refused.
Tests: `source.test.ts`, and `[[RULES]]` and `disabledrules` added to
`I5.secret-scan-rules-that-replace-a-default-rule-are-refused`, which failed
against the old code ("admission said []"). D-R85-18.

## gemini-2: the proof is a fixed line at each path

Two constructions.

Line allowlist. Run: `[[allowlists]]` is ignored by 8.21.2, so the
reviewer's configuration as written does nothing. The singular `[allowlist]`
with `regexTarget = "line"` and a pattern matching every line that does not
begin `TO` hides a token on a `key:` line and reports the one on a `TOKEN=`
line, with or without `paths` and `condition`. So the proof passes and other
lines are hidden. The path adds nothing: this is the value allowlist D-R85-03
and the README already name, and judging an allowlist of values is out of the
unit's scope. Not fixed.

Binary header. Run: a file beginning with four NUL bytes is scanned and its
token reported, so the construction as given does not hold. A file beginning
`PK\x03\x04` or `%PDF-1.4` is skipped whatever its name, so the mechanism
holds with other bytes. Proving by content would refuse every repository
that holds an image or an archive. Recorded as #375, D-R85-19, and in the
README. Nothing changed.

## gemini-3: a rule mixing text and parsed languages

Run: a `pattern-regex` rule with `languages: [typescript, generic]`, and one
with `[typescript, none]`, each exit 2 with "Rule parse error" under the
pinned Semgrep, as `[regex, typescript]` did at the start of the unit. The
scanner's completed codes are `[0]`, so the runtime reads exit 2 as no report
and refuses. The split is not defeated. Does not hold; nothing changed.

## gemini-5: a script with an extension the runtime does not know

Checked and run: `sourceIn` read a first line only for a file with no
extension. The link in the reviewer's construction is not needed:
`data/payload.dat`, executable, beginning `#!/usr/bin/env node`, was not
source, and the pinned Semgrep lists and matches it under a JavaScript rule.

Fixed: every file that is not a link and has no source extension is read for
its first line. A link is still left out here: its target in the tree is
itself read. Tests: `packages/api/test/scan.test.ts`, where a `notes.txt`
naming node is now source, and the two conformance cases above. D-R85-17.

## gemini-6: a missing case

Checked: the assertion ran Node.js rules alone, and `init`'s rules, over the
tree with a stray `.py` file, and never Node.js rules beside a text rule.
Added; it expects the refusal that names `scripts/task.py` as read by no
rule of its language. It passes against the old code too: it is a case that
was missing, not a defect.

## gemini-7: a read-only directory

Read from the code: the renames in `setAsideNamed` and `proveEveryPath` and
the final `rm` are not wrapped, and `copyScanned` sets no mode. Whether
`fs.cp` keeps a `0555` directory mode was not run: this host is Windows. If
it does, the scan rejects with a raw error. That is closed, not open, and
the first rename predates R85. A fix here would rest on a fact not verified
from this host, so none was applied. #376.

## The framing (gemini, item 7)

Gemini says the adversarial bar fits the agent, who controls the tree, and
overstates the operator's side, since a rule that matches nothing satisfies
every check. That is the unit's stated boundary: it holds a scan to what the
tree holds and does not judge a rule. No change.

## What changed

- `packages/adapters/src/security.ts`: `namesSourceInterpreter`, `gitleaksRulesProblem`
- `packages/api/src/scan.ts`: `sourceIn`
- Tests and conformance cases as named above; README limits; the changeset;
  `docs/decisions/R85.md` D-R85-17 to 19.
