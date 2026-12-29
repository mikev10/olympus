# Triage of R118's external reviews, 2026-12-27

Two reviews, both `counted`, on bundle `2026-12-27-R118-generic-secret-any-name-review-bundle.txt`
(SHA-256 `78da6a6a…9759`, `reviewed/R134`..`26954110`): codex (gpt-6-sol, 48,252
input tokens against a floor of 24,349) and gemini (gemini-4-neon-medium through
the subscription, 38,828 against 24,349). No rerun. Each reply's SHA-256 matched
its manifest's `replySha256` before its header was prepended.

**Counts.** Codex: 9 findings; 3 hold, 3 hold in part, 3 do not hold. Gemini: 9
findings; 4 hold, 3 hold in part, 2 do not hold. Both families raised five of
them. The finding both put first, that a secret beside a GitHub token on one line
goes unreported, was refuted on the pinned image: what it rested on was a comment
in the code that was wrong. The scanner findings were run on the image. The
script and test findings were checked against the files by two verifiers with
fresh context, which ran the cases.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-1 | a generic secret on a line where another rule reports is dropped | both | holds in part: the bypass does not exist, the comment saying so was wrong | comment and entry fixed |
| codex-5 | the image entry holds isolated lines only, and pins rule ids | codex | holds in part | fixed for neighbours; ids kept |
| codex-6 / gemini-3 | the image's rule is read with text patterns that can miss a change | both | holds in part | fixed |
| gemini-6 | the entry would pass if the operator's own rules were lost | gemini | holds | fixed |
| gemini-9 | writing the rule set out again can throw | gemini | holds | fixed |
| codex-2 | an operator's allowlist of secret values hides them from the copy | codex | does not hold as a defect | rejected |
| codex-8 | `scan.test.ts` computes what it expects with the code under test | codex | does not hold | rejected |
| gemini-7 | the entry edits `examples/policy.yaml` by pattern, so CRLF breaks it | gemini | does not hold | rejected |
| codex-3 / gemini-2 | a rerun on one pull request sums and appends with no lock | both | holds | #540 |
| codex-4 | `release` checks the pull request alone | codex | holds | #540 |
| gemini-4 | `release` reads the hold, then deletes it | gemini | holds in part | #540 |
| codex-7 / gemini-5 | a hold names no process or session | both | holds | a limit D-TOOLING-47 already records |
| codex-9 / gemini-8 | working rule 8 does not name some publishing acts | both | does not hold | rejected |

## Scanner findings

**codex-1 / gemini-1.** Run on the pinned gitleaks 8.21.2 with the
configuration the runtime writes:

| The line | Reported |
|---|---|
| a GitHub token, then `public_key` or `service_token` with another value | both values |
| `service_token` with the value, then a GitHub token | both values |
| two different values under `public_key` and `author_token` | both values |
| a GitHub token, then `public_key` with a piece of that token | the token alone |
| `curl -u "user:<value>"`, then `public_key` with the same value | the `curl` rule's finding alone, whose secret holds the value |

So gitleaks drops a generic finding only where the other rule's secret on that
line contains it. The text dropped is inside a secret that is reported. Where
that other secret was already in the base, so was the text inside it, so a
change adds nothing that goes unseen. The remedy both proposed, an id without
`generic`, was run too: it reports a GitHub token under `author_token` twice,
and it takes `generic-api-key`'s findings away in favour of the copy's, which
would change the fingerprint of every such secret already known. Not taken.

What was wrong is the comment on `GENERIC_SECRET_RULE`, which said a finding is
dropped where another rule "reports the same line". Corrected, and the entry
now scans the three names beside a GitHub token, and one value under two names
on one line.

**codex-5.** The cases above answer its first half. Its second, that an image
whose default rule came to report `author_token` would fail the entry: it
would, and it should, since the copy would then be there for nothing. The image
is pinned by digest, so that is only ever read when the pin is changed.

**codex-6 / gemini-3.** The reader compared four fields and skipped what it
could not read. Nothing is missed on the pinned image: the rule holds only the
fields listed in the entry, and no default rule holds a `secretGroup` or a
second kind of allowlist. A later image could have slipped by. Now the entry
fails when the default rule holds any other key or table, when a line of a list
is not read, when a default rule's id is not in the text read, and for an
allowlist target in any quoting, spacing or case. Parsing with a TOML library
was weighed: `strings` marks no end to the configuration, and the conformance
package has no such library, so it would add a dependency to a protected file
this unit does not declare. An image with no `strings` or `awk` fails the
entry, which is the right answer for a check that could not look. codex-6's
older block left in the image would need the image to change under its digest;
the first entry also runs the scanner itself.

**gemini-6.** Shown by breaking it: with the operator's rules replaced and not
added to, the entry now fails, because the tree holds a value only the
operator's rule reports. The unit tests caught that already. The `[[RULES]]`
and inline forms stay with the unit tests, which hold the parsed result.

**gemini-9.** The verifier found an input that does it: a rule set with tables
nested 1,000 deep is read, is admitted, and cannot be written out again, so the
scan threw. It failed closed, but a nightly sweep lost its other results with
it. `gitleaksWithOwnRules` now gives none, and admission refuses the set.

**codex-2.** What it describes is the rule as decided. R113 and this unit's
entry admit an allowlist that reads the secret alone, since that is how a person
dismisses a value that is no secret, and `docs/guide/security-checks.md` says
under "What these checks do not show" that an allowlist of a real secret passes.
The change being scanned cannot write one.

**codex-8.** The line after the one it cites holds, with no call to that
function, that every rule set written has the copy's id, and
`packages/adapters/test/security.test.ts` pins the rule's whole content.

**gemini-7.** `.gitattributes` is `* text=auto eol=lf`, so a checkout has no
CRLF. A changed example makes the entry fail by name, not pass.

## Findings on what else the range carried

**codex-3, codex-4, gemini-2, gemini-4.** Reproduced in temporary repositories
and filed as #540. gemini-4 needs two releases of one pull request, not another
pull request's hold alone. The script is session tooling that no open unit
owns, so it is a tooling pull request and not a change to this one.

**codex-7 / gemini-5.** D-TOOLING-47 records it under "Limits": a hold left
behind waits for the maintainer and is never taken by age.

**codex-9 / gemini-8.** The rule already covers "every change to what is
published or to who may publish it", and closes its list with "never does the
same by any other command, tool, setting or workflow" (D-A-PB-03, D-A-PB-04).
Tokens, trusted publishers, approvers, tags and `pnpm publish` are inside that.
A longer list was weighed there and the general clause chosen.

## Each strengthened check, shown failing

| Broken on purpose | What failed |
|---|---|
| the operator's rules replaced, not added to | the entry on any key name, under the extending set |
| findings merged without reading the column | the same entry, one of two places on a line missing |
| the image's configuration cut at 2,000 lines | the entry on the image's rule, naming the rules not found |
| a field of the rule left out of the expected list | the same entry |
| the write left unguarded, as it was | the adapters' unit test, with the library's error |
