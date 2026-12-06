# Decisions: backlog-after-r45 (amendment)

## Amendment: the backlog after R45

### D-A-BL-09: the install runs pnpm 12 as R84, taken next, and R84 takes #337

Confirmed by the maintainer on 2026-12-05 and 2026-12-06, in R45's session.
When R45 stopped on this repository's own lockfile, the maintainer chose a
unit of its own for pnpm 12, taken right after R45 (D-R45-02). At the merge
gate the triage report recommended that unit as the home of #337, and after
`/merge-unit R45` the maintainer asked for this amendment as recommended.
D-A-BL-08 is the id of an amendment open at the same time (pull request
#340, which gives #338 to R79), so this one is 09.

- **Problem:** R45 installs npm and pnpm workspaces with the pinned pnpm,
  10.18.3. This repository pins pnpm 12.3.4, whose lockfile the pinned pnpm
  refuses, so the line still cannot run on Olympus itself, which is why R45
  was taken first (D-A-DU-02). Moving the pin is not a version bump: two of
  the arguments the install's safety rests on do nothing under pnpm 12.
  Separately, R45's review found that `pnpm-workspace.yaml` reaches the
  install as written and pnpm reads settings from it (#337); the fix needs
  a contract change, so R45 could not make it as a review fix (D-R45-04).
- **Verified before deciding:** `package.json` line 8 pins `pnpm@12.3.4`.
  `packages/adapters/src/audit.ts` line 30 pins `PNPM_AUDIT_VERSION` at
  `10.18.3`. `pnpm-lock.yaml` on `v2` holds two YAML documents (two `---`
  lines). Run in the pinned image during R45 and recorded in
  `docs/decisions/R45.md`: pnpm 10.18.3 refuses that file
  (`ERR_PNPM_BROKEN_LOCKFILE`), and pnpm 12.3.4 does not honour
  `--ignore-pnpmfile` or `--config.hoist-workspace-packages=false`. For
  #337, run with pnpm 10.18.3: `nodeLinker: hoisted` and `modulesDir` are
  honoured from the file with no lockfile change; the settings that would
  run a script lose to the declared arguments.
- **Not verified:** what pnpm 12 offers in place of the two arguments, and
  whether pnpm 12 reads a lockfile pnpm 10 wrote. Both are the unit's first
  step, run in the pinned image before anything is built.
- **Chosen:** one new unit, R84, M2, depending on R45, in the third group
  of the order to daily use and named as the next unit started. It owns
  #337, because the unit that proves every pnpm setting again is the one
  that decides which keys of that file an install keeps, and it opens with
  the contract change that needs.
- **Rejected:** (a) moving the pin inside R45: it would have dropped two
  protections with nothing in their place, and the maintainer chose against
  it. (b) A unit for #337 alone: it would settle which settings are safe
  under pnpm 10 just before the pin moves and the answer changes. (c)
  Leaving the unit after the publish: the publish would then claim
  workspaces install while the project's own repository is refused.
- **Reverse:** remove R84's row and section, the sentence that names it
  next, and its mention in the third group; #337 returns to having no unit.
