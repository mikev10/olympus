# Amendment: R88 is taken after R133, and the next version is `5.1.0`

### D-A-BL-38: a common kind of application is refused, so R88 moves up

Recorded on 2026-12-24, on the maintainer's word.

- **Problem.** The maintainer is about to use the published product on a real
  repository (D-A-PB-02), and chose a Next.js application with Prisma and
  `next/font/google`. The readiness scan of its main branch, run with the
  published `5.0.0`, gives L0, held by `build.clean`, so no run is admitted.
  Its 350 tests pass. The build failed because the Prisma client is made by an
  install script, which the install does not run, and because the fonts are
  fetched while it builds, which a sandbox with no network refuses.
- **What it took to pass.** A change to the repository: the fonts as files in
  it, and a script that makes the client before the build. The same scan then
  gives L1. An operator has no setting that would have done it.
- **Verified in the code.** `packages/readiness/src/scan.ts` gives every
  step but the install `DENY_ALL`, and the policy has `installRegistries` and
  no field for a build. R43 and R34, which R88 depends on, are done.
- **Decided.**
  1. R88 is taken after R133, which D-A-BL-39 builds next, and before the
     other units after the publish. Its scope, milestone and dependencies
     are as they were; what was seen about `prisma generate` is added to its
     section as something to check at the start.
  2. The next version is `5.1.0`. `5.0.1`'s version pull request (#505) merged
     and was never tagged, and R92 and R51 have merged since, each with a
     minor changeset. D-A-BL-37's order is done: R128 merged first.
- **Rejected.**
  - *R88 before R133.* The maintainer asked for R133 next. The repository
    that showed the gap has a change of its own that passes the scan, and
    R133 makes the product easier to use there.
  - *Holding `5.1.0` for R88.* The maintainer's repository can be used now,
    and what that use finds is wanted sooner than the grant is.
  - *Granting the two hosts by default.* A capability not granted in policy
    is unavailable, and R88 rules out a default list.
  - *Leaving R88 in its place.* The scan does name the refused host, but the
    only way past it is to change the application, and this is a common stack.
- **Reverse.** Restore the clause on `5.0.1` in "The order to daily use",
  delete the paragraph on R88 there and the two additions that cite this
  entry, and delete this file and its index row.
