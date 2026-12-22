# Amendment: `5.0.0` was published without R128, and `5.0.1` carries it

### D-A-BL-37: R128 is the next unit merged, and `5.0.1` follows it

Recorded on 2026-12-22, on the maintainer's word.

- **Problem.** D-A-BL-35 put R128 before `5.0.0`'s version pull request. That
  pull request (#499, c3030df) merged on 2026-12-22 while R128 (#498) was
  still in review, and `v5.0.0` was published from it. Several sessions were
  at work that day, and #499 does not mention R128. The order in
  `DECOMPOSITION.md` still said R128 comes first.
- **What it means for an operator on `5.0.0`.** A change that adds or edits a
  file an agent or an editor obeys, such as `.claude/settings.json`, is not
  pointed out to the person approving the merge, unless their policy lists
  the path. A person still approves every merge.
- **Decided.**
  1. R128 is the next unit merged.
  2. `5.0.1` is published once it is, by R46a's workflow: a version pull
     request holding only what the release tool writes, then the tag, which
     the maintainer pushes. R128's changeset is a patch.
  3. Every other changeset on `v2` when the version is made goes out with it.
     A minor among them makes the tool write `5.1.0` and not `5.0.1`, and
     R11, R51 and R92, which wait at the merge gate beside R128, each carry
     one. So `5.0.1`'s version pull request merges before those three do.
- **Rejected.**
  - *Wait for a later release.* The gap is in what is on npm now, and the fix
    is ready.
  - *Deprecate `5.0.0`.* No merge goes through without a person, and there is
    nothing better to point to until `5.0.1` is out.
  - *Hold `5.0.1` for R46b's fix to the install check's retry window
    (D-R46b-06, on that unit's branch).* That fault makes the last job of a release fail until it is
    run again; it does not touch what is published.
- **Left as it is.** R128's own section, which its pull request corrects
  (D-R128-07).
- **Reverse.** Restore the clause on R128 in "The order to daily use", and
  delete this file and its index row.
