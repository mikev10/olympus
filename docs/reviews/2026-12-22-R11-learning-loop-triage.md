# Triage of R11's external reviews, 2026-12-22

Both reviews of R11 (the learning loop) counted:

| Family | Model | Ingestion (floor 101,128) | Outcome |
|---|---|---|---|
| codex | gpt-6-astra | 144,792 | counted |
| gemini, first run | none reported | not reported | FAILED: HTTP 402, the prepaid balance was empty |
| gemini, second run | gemini-4-neon | 147,810 | counted |

The second Gemini run was made once the balance was topped up. Its first request, at the flex tier, ran out of time, and the standard-tier request after it is the one that counted. Codex was not rerun.

**Counts.**

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 11 | 7 | 3 | 1 |
| Gemini | 11 | 6 | 4 | 1 |

- **Raised by both:** the comparison's other side (codex-3, gemini-4), the Vault's nested shapes (codex-11, gemini-3), a refused firing nobody sees (codex-7, gemini-10), and an entry that never resumed (codex-9, gemini-9). Four more overlap in part.
- **How the findings were checked:** by the session that applied the fixes, against the code and by running each construction as a test. No fresh-context pass was made. Every fix has a test seen failing on the old code, and each conformance entry that changed was seen failing with the behaviour it covers removed.
- **Not applied:** the binomial bound over tasks that share a run (codex-3, gemini-4), and the sample's blindness to opportunity (gemini-1). Both are limits the spec states.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-7 | a run with a missing or undated admission is passed over | both (gemini-7: the date) | holds | fixed, 602405e0 |
| codex-2 | cancelled tasks leave the comparison | codex | does not hold | a test added with this triage |
| codex-3 / gemini-4 | the side without the denial may be one run | both | holds | fixed, 2db4d5ec; shared runs recorded, owner R127 |
| codex-4 | a review denial is named for every role that may review | codex | holds | fixed, 2db4d5ec |
| codex-5 / gemini-6 | tasks no call names vanish; unread sandboxes and other stations are not told apart | both | hold in part | fixed, 2db4d5ec |
| codex-6 | text reaches a person as a host name | codex (gemini-2 in part) | holds in part | narrowed, 75f4adbc; the rest is the spec's choice |
| gemini-2 | the host rule admits punctuation, controls and overrides | gemini | holds | fixed, 75f4adbc |
| codex-7 / gemini-10 | a refused firing is invisible beside the proposals | both | holds | fixed, 8d86a814 |
| codex-8 | a sample too small is silent | codex | holds | fixed, 2db4d5ec |
| codex-9 | the "resumed" entry never resumes | codex (gemini-9) | holds | fixed, 4885354b |
| codex-10 | the import scan misses globals and misreads `import { type X }` | codex (gemini-9) | holds in part | fixed, 4885354b; the export list kept |
| codex-11 | the Vault leaves `rate` and `window` open | codex (gemini-3) | holds | fixed, f12c6a5d |
| gemini-1 | runs in motion count as disuse | gemini | holds in part | fixed, 7dfc7e84; opportunity is a stated limit |
| gemini-3 | the same, and least samples and role text | gemini (codex-11) | holds in part | fixed, f12c6a5d; role text rejected |
| gemini-5 | a refused host a person grants never reads applied | gemini | holds | fixed, 898545c2 |
| gemini-8 | a reused install hides a registry's use | gemini | holds | fixed, 7dfc7e84 |
| gemini-9 | gaps in four entries and tests | gemini (codex-9, codex-10) | holds in part | fixed, 4885354b and 2db4d5ec; the export list kept |
| gemini-11 | an empty station list would read as a yield of 1 | gemini | does not hold | rejected |

## The findings

### codex-1 and gemini-7: an admission that is missing or undated

**Checked.** A run with a call and no admission file, and one whose `createdAt` is not a time, were each skipped, and the firing completed. A run refused at admission, or stopped before one was written, also has no admission record, and is rightly in no sample.

**Changed.** A run with no admission is passed over only where it holds no call, no state and no decision of a task. Otherwise the firing is refused `store-unreadable`, and so is one over an undated admission.

### codex-2: cancellation

**Checked.** No code in the repository sets a task `cancelled`. Cancelling a run records it on the run's state and leaves each task as it stood, so the six running tasks of the construction stay `running`, read as unsettled, and still count against the proposal. The spec also leaves a cancelled task out by name.

**Changed.** Nothing in the derivation. A test now holds that a cancelled run's running tasks count against a denial.

### codex-3 and gemini-4: the side that did not meet the denial

**Checked.** Five failed runs against 100 passing tasks of one run were proposed. Gemini's figures are right too: 60 of 60 is bounded below at 0.9513, above the 0.95 of 0 of 1.

**Changed.** Both sides need the least sample of distinct runs, and each side publishes its `runs`.

**Not applied.** Tasks that share a run are still counted one by one. The spec defines the rates over tasks, and its known limits say the bounds are narrower than the truth for that reason. A rule at the run's level would be a second statistic. Recorded for R127, the next unit to read these rates (D-R11-22).

### codex-4: review denials and roles

**Checked.** With two roles allowed at `review`, a denial met by one seat was proposed for both.

**Changed.** A denial at `review` is named for a role only where the run's policy lets one role act there. Otherwise nothing is proposed, and the record counts the tasks under `role-not-recorded`. Uses are still attributed to every such role, which errs towards proposing nothing.

### codex-5 and gemini-6: tasks and verdicts the record does not place

**Checked.** Three parts hold: a task no call names was dropped without a count; a sandbox that never closed stopped a removal and not a denial; and a refusal recorded at `verify`, in a check's own sandbox, was attributed to the builder at `build`. The hash order of `readUsage` changes nothing: a task's calls are all at one station.

**Changed.** Uncalled tasks are counted as `unattributedTasks`. A task whose proxy never closed, or whose call was lost, stops the comparison and is listed. A refusal counts only at the task's own station.

**Not applied.** An uncalled task is not counted against a denial: no record gives its role, and every task still waiting in a stopped run is one, so counting them would silence every denial.

### codex-6 and gemini-2: a refused host as text

**Checked.** The policy's rule passed a NUL, a direction override and `ignore_previous:_grant!`. With a NUL the denial's key was cut and the denial dropped. The Vault had no length limit.

**Changed.** A refused host is named only where it is a DNS name or an IP address, in the package and at the Vault. Anything else is counted under no name.

**Not applied.** A valid DNS name can still hold words. The spec names a refused host on purpose, since a person cannot review a denial of nothing, and it enters no prompt.

### codex-7 and gemini-10: a refused firing

**Changed.** The proposals a person reads carry `refusedSince`: the latest firing, where it was refused after the one shown, with its causes and no text.

### codex-8: a sample too small

**Changed.** Each kind of grant, and each role's denials, that fell short of the least sample is listed under `notMeasured` with how many did.

### codex-9, codex-10 and gemini-9: the entries

**Changed.**
- `I4.policy-edit-governs-later-admissions-only` resumes both runs over a gate that always fails. The earlier one escalates and the later one never does. It fails when the resume drops the grant.
- `I4.loop-proposes-and-a-person-applies` reads imports from the syntax tree, refuses globals such as `fetch` and `process`, and covers the API's half of the job.
- The refused relay, a missing admission, a reused install and runs in motion are each covered.

**Rejected:** dropping the exact list of the package's exports. It is what shows that nothing the package hands out takes a store, and a new export changes one line of it.

### codex-11 and gemini-3: the Vault's shapes

**Changed.** `window` and each `rate` are held to their exact keys, and a rate to its own counts. The least sample has the floor in code, and a proposal's sample and runs are at least it.

**Rejected:** a rule for the text of a role id. It is the policy's own key, a person's text, and policy validation accepts any that is not empty.

### gemini-1: runs in motion

**Checked.** Five runs admitted a minute before a firing, with no call yet, proposed the removal of every grant.

**Changed.** A run still in motion is in no grant's sample. A use in it still counts. This narrows the spec's sentence that the sample is every run in the window that held the grant (D-R11-24).

**Not applied.** A run that ended before it could need a grant still counts as not using it. The spec states that disuse is not proof, which is why a person decides.

### gemini-5: a host granted since

**Checked.** With the host granted, the denial was proposed again.

**Changed.** It reads `applied` once the policy reaches the host, unless a run admitted under a policy that already reached it was refused too.

### gemini-8: reused installs

**Checked.** A run that takes an earlier run's install records no connection. Its install record names the run that made it.

**Changed.** Where a run's base or evidence names another run's install, no registry is proposed, and the record says `install-reused`.

### gemini-11: an empty station list

**Checked.** The list is a frozen constant of `build`, and `I2.rolled-yield-names-its-stations` fails unless it is exactly that. Nothing can make it empty without failing that entry.
