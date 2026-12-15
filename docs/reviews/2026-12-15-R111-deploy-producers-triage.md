# Triage of R111's external reviews, 2026-12-15

Two reviews, both `counted`: Codex (gpt-6-astra, 75,069 input tokens against a
floor of 45,873) and Gemini (gemini-4-neon, 69,869 tokens; three flex requests
refused with HTTP 503, the standard request answered). No family was rerun.
Each reply's SHA-256 matched its manifest's `replySha256` before its header was
prepended; the untouched replies are in 2f606096.

**Counts.** Codex: 4 findings. 4 hold, 1 of them (codex-1) as a limit outside
what the code can enforce. Gemini: 8 findings plus an answer to item 7. 7 hold,
1 (gemini-7) in part; gemini-8 holds and was already recorded. Not holding: 0
from either family. Raised by both families: 3 (codex-1 with gemini's item 7,
codex-3 with gemini-3, codex-4 with gemini-4).

Every finding was checked by a subagent with fresh context against the
repository, and the ones that predict an assertion passing on broken code were
then run: the rule was changed as the reviewer described and the entry was run
against it.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini item 7 | A listed producer whose token or key a workflow can read is one the change can post as | both | holds; outside what a signed body can show | stated as a prerequisite in the policy type and R22's spec; known limit |
| codex-2 | Every unlisted case crosses app/user, so namespace-only membership passes | codex | holds (run) | fixed: same-kind unlisted cases |
| codex-3 / gemini-3 | The store's refusal and its length boundary are not held by the registry | both | holds | fixed: the store and `recordSignal` in I5, boundaries in the vault tests |
| codex-4 / gemini-4 | I3 requires the extractor to accept the workflow's app under a list naming it | both | holds | fixed: the extractor ignores the workflow's app whatever a list names |
| gemini-1 | No assertion gives the extractor an empty list | gemini | holds (run) | fixed |
| gemini-2 | Producer comparisons are case-sensitive; `app:GitHub-Actions` validates | gemini | holds | fixed: every comparison is made without regard to case |
| gemini-5 | The validated list is compared in order | gemini | holds | fixed: compared as a set |
| gemini-6 | No malformed creator on an unfinished status | gemini | holds (run) | fixed |
| gemini-7 | Two regex literals for one class; `_` (Enterprise Managed User logins) excluded | gemini | holds in part | one class fixed; `_` rejected with a reason |
| gemini-8 | No real third-party app delivery captured | gemini | holds | already recorded in D-R111-02; no change |

---

## codex-1, and Gemini's answer to item 7: a listed producer's credentials

**Checked.** The code excludes `app:github-actions` and nothing else
(`packages/core/src/policy/validation.ts`, `validateSubscription`). R30's spec
already stated the limit (`docs/plan/R30-deploy-signals.md`, the producer
paragraph). The `TriggerSubscription` doc comment did not.

**Verdict.** It holds. A workflow that can read a person's token or an app's
private key posts as that person or app. The signed body carries the same
creator either way, so no rule in the extractor can tell them apart. Gemini's
narrower version is a listed producer posting a status on a deployment a
workflow created. That is the same case: the status is the listed producer's
report, and whether that producer can be steered by the change is outside the
body.

**Outcome.** Not a code fix: nothing the runtime reads can enforce it. It is
stated where a policy author meets the key, in the `TriggerSubscription.producers`
doc comment and in `docs/plan/R22-triggers.md`. The README names no
`deploy-status` key today. Recorded as a known limit in D-R111-03 with no owner,
since no open unit's scope can reach a hosting platform's credential handling.
The maintainer is asked at the merge gate whether the README should state it
once it documents deploy signals.

## codex-2: unlisted producers of the same kind

**Checked and run.** Changing the membership check to compare only the
`app:`/`user:` kind left `I3.deploy-status-from-a-listed-producer` passing.

**Fixed** (6b1fae22). The extractor is now given the workflow's success under
a list naming another app, and the person's status under a list naming another
person; through the intake, the workflow's failure under `['app:vercel']`
records nothing. The same change now fails the entry with "the person's status,
under a subscription that lists another person was {ok: true…}".

## codex-3 and gemini-3: the store's refusal

**Checked.** The vault test held `STORED_PRODUCER` equal to `PRODUCER_CLASS` by
source and refused four malformed producers, but no producer at or one past its
length. No registry entry reached the store or `recordSignal`.

**Fixed** (9886a4ee, 6b1fae22). The vault tests write the longest producer of
each kind and refuse one character more. `I5.deploy-status-producer-read-or-refused`
now calls `recordSignal` with no producer, one that does not say app or user,
and one over its length, and requires each to throw. It calls the store with
those and an app named by its bot login, requires each to refuse, and writes
the longest of each kind. Deleting the store's check now fails the entry
("the store wrote a deploy observation with no producer").

Deleting `recordSignal`'s own schema check does **not** fail the entry: the
store refuses the same record behind it, so the assertion sees a throw either
way. Isolating that layer needs a permissive Vault, and the Vault is a trusted
component in this threat model. Recorded in D-R111-03, not hidden. The source
equality test is kept as a maintenance constraint, as codex-3 suggests.

## codex-4 and gemini-4: the assertion that accepted the workflow's app

**Checked.** `LISTED_PRODUCER` required the extractor to return the workflow's
status as `app:github-actions` under a list naming it, a list the validator
refuses.

**Options.** (a) Keep the extractor as it was and prove the bot derivation on
a synthetic app. (b) Make the extractor ignore the workflow's app whatever a
list names, so a subscription that was never validated cannot let it through,
and assert that. (b) is stronger: the invariant that an agent is not judged by
what it can write no longer rests on the validator having run. The bot
derivation is already proven on the captured body with only its creator
changed (`app:vercel`).

**Fixed** (behaviour in b7e9a180, assertion in 6b1fae22). The extractor ignores
`app:github-actions` before it reads the list, in any case. Against the old
extractor the entry fails with "the workflow's success, under a subscription
that lists the workflow's app was {ok: true…}".

## gemini-1: an empty list

**Run.** `if (producers.length > 0 && !…includes(…))` passed every entry.

**Fixed** (6b1fae22). The extractor is given the person's status and the
workflow's success under `listing([])`, and both must be ignored. The empty-list
mutant now fails the entry.

## gemini-2: case

**Checked.** `PRODUCER_CLASS` admits upper case. The workflow-app refusal, the
duplicate check and the membership check compared case-sensitively.
`app:GitHub-Actions` validated, and `['user:Mikev10', 'user:mikev10']` passed
the duplicate check. Neither let anything through at the time: GitHub writes the
bot as `github-actions[bot]`, and a miscased login matched nothing. But a
miscased login silently ignored every real delivery from that person.

**Options.** (a) Restrict app slugs to lower case and leave persons exact.
(b) Compare every producer without regard to case. GitHub holds logins and app
slugs unique that way, so two spellings name one account. (b) is correct
identity semantics, closes the duplicate and the ban together, and refuses no
real body. (a) would refuse a body on an unverified claim about slug case.

**Fixed** (b7e9a180). `producerKey` in `packages/core/src/trigger/schemas.ts`
lowercases, and the validator's ban and duplicate check and the extractor's ban
and membership use it. The recorded producer is still as GitHub wrote it. New
cases: the person listed as `user:MikeV10` is recorded as `user:mikev10`;
`app:GitHub-Actions` does not validate and is ignored by the extractor;
`['user:Mikev10', 'user:mikev10']` does not validate. Against the old code
both I3 and I4 fail.

## gemini-5: order

**Fixed** (6b1fae22). The validated list is compared sorted.

## gemini-6: an unfinished status with a malformed creator

**Run.** Moving the unfinished-state check ahead of the producer passed every
entry.

**Fixed** (6b1fae22). A case built from the captured `in_progress` delivery,
with an organization as creator, must be refused as a schema defect. The
reordered extractor now fails the entry.

## gemini-7: the class, and `_`

**Checked.** `CHAR_CLASSES['deploy-producer']` and `PRODUCER_CLASS` were two
identical literals, and nothing held them equal.

**Fixed** (b7e9a180): the char class is `PRODUCER_CLASS` itself.

**Rejected:** widening for `_`. Enterprise Managed User logins carry one.
Today such a person's status on a granted environment is refused as a schema
defect, recorded and counted: fail closed, with nothing let through. No capture
or account of that kind was available to fix the rule against. To reverse:
widen the person part of the class in `schemas.ts` and in the store's copy,
which a test holds equal.

## gemini-8: no third-party app capture

Holds, and D-R111-02 already says it: the `app:vercel` cases are a captured
workflow body with its creator replaced and nothing else touched, and a
platform's shape rests on public REST reads. No change. The reviewer rates the
evidence "reasonable and honestly documented".

---

## Fixes and their checks

The fixes share files, so they landed in four commits, not one per finding:
b7e9a180 (behaviour and the stated limit), 6b1fae22 (assertions), 9886a4ee
(vault tests), aa9d47f6 (changeset and R30's spec). Each was checked by running
the entries it touches alone, against the old behaviour and then the new. The
preflight and full runs follow on the last commit, once rather than per commit.

The first full run after the fixes failed one entry, `I10.no-greek-names-in-code`:
the new `recordSignal` check named its repository with the scratch
repository's name, which holds a Greek name. CI's shard-2 failed on the same
entry. The literal is now `octo/probe` (fix commit after 84a53735), and the full
run was repeated on it.
