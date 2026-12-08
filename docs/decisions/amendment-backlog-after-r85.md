# Decisions: backlog-after-r85 (amendment)

## Amendment: the backlog after R85

### D-A-BL-18: #374 becomes R93, #375 becomes R94, #376 becomes R95, and #366 becomes R96

Confirmed by the maintainer on 2026-12-07, in R85's session: the triage
report recommended one backlog amendment giving #366, #374, #375 and #376
each a unit, and the maintainer answered "do what you recommend for the
open decision".

- **Problem:** R85's triage recorded three review findings as limits with
  an issue and no owner (D-R85-19), and its first acceptance run failed
  once on an assertion the unit does not touch (#366). An issue is not
  left without a unit.
- **Verified before deciding:** each of #374 and #375 was run against the
  pinned Semgrep 1.95.0 and gitleaks 8.21.2 at R85's triage
  (`docs/reviews/2026-12-07-R85-scan-coverage-held-triage.md` on R85's
  branch, #367). `git grep` on `v2` at 1a76f8c finds no open unit's
  section that owns the scanned copy, the secret scan's proof, or the
  delivery receiver's refusal. #366's assertion passed three times of
  three alone and in the second full run.
- **Not verified:** #376 was read from the code and not run; this host is
  Windows. #366's cause is not known. Each is its unit's first check, and
  R95 ends there if the fault does not reproduce.
- **Chosen:** R93 (#374), R94 (#375) and R95 (#376), each M2, depending on
  R85, after the publish. R96 (#366), M2, depending on nothing open, before
  the publish, in the first group.
- **Why three are after the publish:** D-A-BL-11's reasoning. #374 fails
  closed where no text rule is pinned and is a stated limit; #375 is a
  secret hidden on purpose, which no scanner here is claimed to hold
  against; #376 fails closed, as #365 does (D-A-BL-16).
- **Why R96 is before it:** an intermittent failure is met by every later
  unit's acceptance run and CI, and the issue policy asks for no open bug
  at a publish. If the receiver is at fault, it is also a product defect.
- **Rejected:** (a) one unit for #374 and #375: they change two scanners'
  copies in two ways and share no code but the copy. (b) #376 inside R93:
  it is a fault to reproduce, and R93 is new behaviour; one must not wait
  on the other. (c) Any of the four as a review fix in R85: #374 and #375
  change what the unit was confirmed to build, #376 rests on a fact not
  verified from this host, and #366 is not the unit's code. (d) #366 on
  `merge-unit`'s intermittent list alone: that list reruns paid failures,
  and each entry there needs an owning unit anyway.
- **Reverse:** delete the backlog section, the four table rows, and the
  additions in "The order to daily use", then run
  `node scripts/unit-status.ts write`.
- **The ids:** #372 holds R90 to R92 and D-A-BL-15, and #379 holds R91 and
  D-A-BL-17, both open on this date, so this amendment takes R93 to R96 and
  D-A-BL-18. R85 is not merged yet; its row is on `v2` and the three units
  that depend on it wait for it as the table says.
