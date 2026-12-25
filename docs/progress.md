# Progress

**M1 is complete.** The line runs end to end, from `intake` through
`integrate`: real sandboxes, a locked Vault, the Claude Code driver, verified
evidence, tamper detection, cost bounds, an enforcement record, and a merge
that is gated by all of them.

**M2 is in progress.** A merged run now enters `observe`, where it is watched
until its observation window closes. No run enters `learn`; the learning
loop is a scheduled job that reads every run and proposes policy changes
for a person to make.

What you can do today ([Getting started](guide/getting-started.md) has the steps):

- Start a run on your own repository with `olympus-ai create` and take it
  from `intake` to a merged pull request at `integrate`. The example policy
  caps a run at L1 (supervised): a person approves the spec, the acceptance
  tests, and the merge.
- Have the run draft its spec and acceptance tests from an intent you state
  (`create --draft-spec --draft-tests --intent`), read each draft with
  `draft`, and pass it with `approve` or send it back with `reject`.
- Follow a run with `status` and `events`, and read what it cost and what
  was decided with `report`.
- Read safety and throughput rates over every run with `outcomes`.
- Ask the highest autonomy level your repository supports with `readiness`.

- Read what the learning loop proposes to remove from the policy, and what
  denials it asks you to review, with `proposals`; dismiss one with
  `dismiss-proposal`.

Not yet: no run enters `learn`, and nothing applies a proposal without a
person.

For contributors: [docs/plan/STATUS.md](plan/STATUS.md) lists every unit
and whether it is done; it is generated, and a test fails when it falls
behind. `node scripts/unit-status.ts` prints the counts and the units ready
to start. [docs/plan/DECOMPOSITION.md](plan/DECOMPOSITION.md) defines
each unit.
