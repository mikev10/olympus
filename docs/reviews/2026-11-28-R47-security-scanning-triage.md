# Triage of the external reviews of R47, 2026-11-28

Both families' runs counted on the first attempt; no run was rerun. Each reply's
SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.** Codex raised 2 findings: both hold as descriptions of the code, and
neither is a defect this unit fixes. Gemini raised 0. No finding was raised by
both families. No finding failed to hold. No code changed.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A gitleaks configuration that holds rules and a catch-all allowlist is accepted, and its scan reports nothing | codex | holds | known limit, issue #297; outside the unit's confirmed boundary |
| codex-2 | A policy's nightly block may select the secret scan alone, so static analysis does not run | codex | holds as a description; belongs to R13a's design | rejected as a defect of R47 |

Each finding was checked by a reader with fresh context, given the finding's
text and the files it cites and nothing about who wrote the code, and codex-1
was then run.

## codex-1: a catch-all allowlist

**Checked.** `gitleaksRulesProblem` (`packages/adapters/src/security.ts`) reads
`rules` and `extend.useDefault` and nothing else; none of its three callers
reads an `allowlist`. The scanner's arguments carry `--ignore-gitleaks-allow`,
which covers inline `gitleaks:allow` comments and not a configuration's
allowlist.

**Run.** The pinned gitleaks 8.21.2, with the runtime's arguments, over a tree
holding a GitHub token:

| Configuration | Exit | Report |
|---|---|---|
| `[extend] useDefault = true` | 0 | the token, twice |
| the same with `[allowlist] regexes = ['''.*''']` | 0 | `[]` |
| the same with `[allowlist] paths = ['''.*''']` | 0 | `[]` |
| one `[[rules]]` entry with `[rules.allowlist] regexes = ['''.*''']` | 0 | `[]` |

The finding holds as written.

**The consequence, separately.** The configuration is text in the verification
manifest or the policy, both locked in the Vault. A repository under scan
cannot supply it: the runtime removes `.gitleaks.toml` and `.gitleaksignore`
from the copy it scans. So this is a manifest or policy author obtaining a scan
that cannot find anything, not a change hiding its own secret.

**Why it is not fixed here.** A-R47-01 fixed "no effective content" as zero
rules and put what a rule matches out of scope. Each closure changes which
configurations are admitted: refusing every allowlist removes path allowlists
for fixtures; a canary at admission works only for a configuration that
extends the default set; requiring every configuration to extend it makes the
canary cover all of them. That choice is a contract decision about admitted
configurations, not a review fix. Filed as #297 with the three options and a
recommendation, and recorded as D-R47-06. #294 is the same shape for Semgrep.

## codex-2: static analysis may be left out of the nightly selection

**Checked.** `validateNightly` (`packages/core/src/policy/validation.ts`)
refuses an empty scanner list and a repeated kind, and does not require both
kinds. The sweep runs the scanners the policy selects
(`packages/api/src/nightly.ts`). The description holds.

**Why it is rejected for this unit.** The selection rule is A-R13a-06's, stated
in the comment above `validateNightly`, and R47 did not change it:
`emptyNightlyRules` and the sweep's new check read the rules of the scanners
selected and do not change which are required. A policy is written by a
person and is where the sweep's coverage is chosen; the record lists what ran
and never reports a scanner that was not selected as having run. The
assertion the reviewer cites selects the secret scan alone because the audit
is what it tests. Whether a nightly sweep should refuse a policy that omits
static analysis on a stack that has a scanner is a question for the
maintainer, named in the report; it is not a defect in the code under review.

## What the reviews did not cover

Codex did not answer item 3 (anything that fails open) under its own heading.
Gemini reported no finding and assessed every mechanism as sound; codex-1 is a
construction Gemini's reply did not consider, so that reply is not read as
clearing the rules check.

## Acceptance criteria after triage

No code changed after `node scripts/local-check.ts full` passed on 49aa586.
The commits since hold documents, the review files, and `v2`'s one
documentation commit.
