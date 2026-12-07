# Decisions: backlog-after-r43 (amendment)

## Amendment: the backlog after R43

### D-A-BL-16: #141's remainder becomes R88, #365 becomes R89, and #160's remainder joins R50

Confirmed by the maintainer on 2026-12-07, in R43's session: after the
merge the report recommended one backlog amendment that closes #160 in
favour of #42 and gives #141's build-time hosts and #365 each a unit, and
the maintainer answered "do what you recommend for open decisions".

- **Problem:** R43 merged with two issues partly delivered and one new
  one. #160's third point, a report the suite's own process writes, was
  recorded as a limit (A-R43-01). #141's hosts at build and generation
  steps were left to this amendment (A-R43-01). #365 was filed at R43's
  triage: the finding holds, and the line's side of it is not R43's.
- **Verified before deciding:** `git grep` on `v2` at 26c825b finds three
  places that give a sandbox network: the line's own grant
  (`packages/api/src/line.ts`), the nightly audit, and the shared install
  (`packages/adapters/src/dependency-install.ts`). No sandbox of a scan
  but the install's is given any. R50's section owns #42 and the pending
  entry `I3.runner-process-loads-only-base-code`. No open unit's section
  owns the install or the scan's network. The thrown error in #365 was
  reproduced through the scan before R43's fix
  (`docs/reviews/2026-12-07-R43-readiness-install-triage.md`, gemini-5).
- **Not verified:** #365's path through the line was read, not run. How a
  generation step can run with install scripts off, and what the line's
  own grant already covers at `build`. Each is the owning unit's first
  check.
- **Chosen:** R88, M2, depending on R43 and R34, after the publish, owning
  #141. R89, M2, depending on R43, after the publish, owning #365. #160 is
  closed, and R50's section and row take what remains of it.
- **Why #160 closes:** its remaining point is the limit #42 already
  states for the `verify` gate, with a pending registry entry and an
  owner. Two open issues for one limit would be counted twice and fixed
  once.
- **Why both are after the publish:** D-A-BL-11's reasoning. Each fails
  closed today, and since R43 a refused host is named in the report. R88
  is a new grant of network to a repository's own code, which deserves a
  start of its own.
- **Rejected:** (a) R88's grant for the scan alone: the ceiling would
  describe a build no run can repeat (A-R43-01). (b) #365 inside R88: it
  changes what the install accepts, not what a step may reach. (c) #365
  as a review fix in R43: it changes the line's behaviour, which R43 did
  not declare. (d) Leaving #160 open under R43: an issue is not left
  under a merged unit.
- **Reverse:** delete the backlog section, R88's and R89's table rows,
  the two additions in "The order to daily use", and the paragraph and
  the #160 link in R50's section and row, reopen #160, then run
  `node scripts/unit-status.ts write`.
- **The id:** written as D-A-BL-14 and renumbered the same day. Pull
  request #368 holds D-A-BL-14 and marks R44b done, and a backlog
  amendment after R64 was open in another session, so this one takes 16.
  A commit here that marked R44b done was reverted for the same reason.
