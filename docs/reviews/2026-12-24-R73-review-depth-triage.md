# Triage of R73's external reviews, 2026-12-26

Both reviews of R73 (review depth by risk class) counted:

| Family | Model | Ingestion (floor 57,293) | Outcome |
|---|---|---|---|
| codex, attempts 1 and 2 | gpt-6-astra | not reported | FAILED: exit code 1, no reply |
| codex, attempt 3 | gpt-6.2-sol | not reported | FAILED: exit code 1, no reply; the model is not offered to this account |
| codex, the run that counted | gpt-6-sol | 85,950 | counted |
| gemini | gemini-4-neon | 80,589 | counted |

Each reply's SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.**

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 6 | 0 | 5 | 1 |
| Gemini | 7 | 4 | 3 | 0 |

- **Raised by both:** the optional `riskClasses` at the review exit (codex-5, gemini-2), and what rule 8 names (codex-6, gemini-6).
- **One finding was a fault a run could meet:** gemini-1. The rest that hold are inputs nothing passes today, entries that proved less than they said, and sentences that claimed too much.
- **How the findings were checked:** three fresh-context passes, each given the quoted claims and the files and not told who wrote either; then by running the construction where it could be run.
- **Every new assertion was seen failing**, against the old code or against the behaviour it covers removed. Each finding below says which.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | a resume checks a pending seat at the starting tier only | gemini | holds | fixed, 31ed5fd3 |
| codex-5 / gemini-2 | an exit not told the touched classes advances | both | holds in part | fixed, 9d5b766e |
| codex-2 | no accepted bundle is read as an empty change | codex | holds in part | fixed, 1e8aaa40 |
| codex-3 | the hash assertion compares a field with itself | codex | holds in part | fixed, 8205e344 |
| codex-4 | controls pass a run that never left review; no rename is driven | codex | holds in part | fixed, 8205e344 |
| gemini-3 | nothing in the registry holds "the strictest applies" | gemini | holds | fixed, 8205e344 |
| gemini-4 | the resume in the "recorded once" entry never classifies again | gemini | holds | fixed, 8205e344 |
| gemini-5 | the guide says a class that would lower a tier is refused | gemini | holds | fixed, 538a6eb3 |
| gemini-7 | globs count case, and `!` excludes nothing | gemini | holds in part | documented, 538a6eb3 |
| codex-1 | a rebuild after review keeps an old judgment | codex | does not hold | recorded, D-R73-16 |
| codex-6 / gemini-6 | rule 8 leaves publishing commands unnamed | both | holds in part | not this unit's; issue #526 |

## The findings

### gemini-1: the reviewer that already sat

**Checked.** Run, not only read. A panel of two seats of one family; seat one ran on driver A at the class's `deep`; the run stopped before seat two; the resume named another driver for seat one and A for seat two. The resume was admitted and seat two ran on A at `deep`, so one reviewer filled both seats. Nothing later catches it: a seat is compared with the authors and never with another seat.

**Changed.** The check over seats that ran asks at the starting tier and at every tier a class can raise the seat to, as admission does. `I5.risk-class-the-host-cannot-fill-is-refused-at-admission` holds the construction, seen failing on the old code.

**The other fix.** Checking only the tier the accepted diff calls for would refuse less, and needs the diff inside a check that admission also runs before any diff exists. Asking at every tier is the rule admission already has.

### codex-5 and gemini-2: an exit not told which classes are touched

**Checked.** The field is optional and an absent one raised nothing, while the panel field beside it refuses when absent. The consequence is not reachable: the line and the standing are the only callers outside tests, and both pass it.

**Changed.** Absent, the exit is raised as though the change touched every class that requires a person, and says the classes were not checked. A unit test and `I5.review-exit-waits-for-a-class-that-requires-a-person` hold it, both seen failing on the old code.

**The other fix.** Making the field required would put it on every caller at every station. This is the shape the panel field has.

### codex-2: no accepted bundle

**Checked.** `reviewDepthOf` read a run with no passed bundle as a change touching nothing, and gave the default. No run reaches `review` that way: a graph needs a build task, `verify` exits only when every build passed, and a build's pass and its evidence are one commit. Only a record that does not hold together could.

**Changed.** Where the policy names a class, that is now an error and not the default. A policy with no class asks for no diff and is unchanged. The test was seen failing on the old code.

### codex-3: the hash

**Checked.** The entry compared the decision's hash with the bundle field it is copied from. "A constant would pass" is wrong for the registry as a whole: the trees a run builds on are named by that hash, and opening a preview checks it.

**Changed.** The entry now holds the bundle's hash to the digest of the diff it carries, and to the tree each seat's findings record says the seat was shown. That binds what was classified to what was reviewed. It was seen failing with the seats' records naming another diff.

### codex-4: the controls, and a rename

**Checked.** The control in the review-exit entry passed a run that failed before `review`. The one in the depth entry did not, since it also asks which seats were called. The producer's report of a removed path is tested in `packages/api/test/verification.test.ts`; no R73 entry drove one.

**Changed.** Both controls ask that the run left `review` and stopped at `integrate`. A run whose builder moves a file out of a class is now driven through the line, and must be classified by the path removed. It was seen failing with removed paths dropped.

### gemini-3: the strictest applies

**Checked.** The generated loop held bounds only, and every other entry configures one class. Only a unit test in `api` held the rule.

**Changed.** The loop works out the expected depth from a written table of which glob matches which path, sharing no matcher with the code, and asks for equality. A control holds that enough generated changes touch more than one class. It was seen failing with "strictest" changed to "first".

### gemini-4: once, across a resume

**Checked.** The entry stopped at the `review` exit, after both seats. A resume from there does not classify again, so a record kept in memory would have passed.

**Changed.** A second run stops between the two seats and is resumed, and the diff must still be recorded once. It was seen failing with the Vault lookup replaced by one held in memory.

### gemini-5: a class tier below the role's

**Checked.** `reviewTier: fast` under a role at `deep` loads and changes nothing. The spec asks for no refusal there: it lists what validation refuses, and a tier is a floor. No review is lowered. The guide and the changeset said otherwise.

**Changed.** Both now say what is refused, and that such a tier leaves the role's as it is. Refusing it at load was rejected: a policy can seat several roles at different tiers, and a floor that binds one need not bind another.

### gemini-7: case and `!`

**Checked.** Run against the installed picomatch. `src/billing/**` does not match `src/Billing/pay.ts`. With `!src/billing/README.md` beside it, every path matches, which gives more review and never less. Protected paths behave the same, and the spec asks for one matcher so that one glob means one thing in a policy.

**Changed.** The guide says both. The matcher is unchanged: ignoring case for a class alone would give one glob two meanings.

### codex-1: a rebuild after review

**Checked.** The code is as described: a seat that passed stays passed, and a panel record that exists is taken as it is. There is no rebuild for it to matter to. Builds are issued only at `build`; the one move back up the line is `verify` to `build`, before any seat runs.

**Not changed.** D-R73-16 records what a unit that adds a send-back from `review` must do first.

### codex-6 and gemini-6: rule 8

**Checked.** Rule 8 names the `npm` commands, the tag and the approval, and does not name `pnpm publish`, `changeset publish` or `gh release create`. Its first sentence is general, and `docs/plan/WORKFLOW.md`, "Publishing", gives the act to the maintainer whatever the command. `gh workflow run` is not a route: the release workflow starts on a pushed `v*` tag and nothing else.

**Not applied here.** The rule came in with #507, which this range carries and R73 does not own. A working rule changes by an amendment. No open unit is about publishing, R46b being done, so it is issue #526. Recommended: one clause, "or publishes by any other command or workflow".

## What was run

The local preflight passed once, over the five fixes together, before they were split into a commit each; the tree the last commit leaves is the one it passed on. It was not run again between the commits: it takes 30 minutes. The full acceptance run comes after the last fix.

## The bundle

Tracked beside this file. Its SHA-256 is `58576ceee7372f742be7240a4342439240c27a084f3c395d85f81c0aef1bc5b1`, as the prompt's first paragraph and both manifests name it.
