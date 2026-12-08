# Decisions: backlog-after-r62 (amendment)

## Amendment: the backlog after R62

### D-A-BL-19: pruning the install store becomes R98

Confirmed by the maintainer on 2026-12-07, in R62's session. R62's triage
report recommended one small unit for the two things R62 left without an
owner, and the maintainer asked for it as recommended. Open amendments
hold unit ids up to R97 and decision ids up to D-A-BL-18 (pull request
#372, and the branches `amend/place-378` and `amend/backlog-after-r85`),
so this one is 19 and its unit is R98.

- **Problem:** R62 (`reviewed/R62`, fee34ce) put eviction out of scope, and
  its review fix left a second thing: a publish or a removal that stops
  half way leaves a directory in the store that nothing reads and nothing
  removes (`docs/decisions/R62.md`, D-R62-07, "Limits").
- **Verified before deciding:** `publish` in `packages/api/src/install.ts`
  builds under `<name>.building` and renames to `<name>`; `discard` renames
  to `<name>.<id>.gone` and then removes it; `publications` lists only
  names with no dot. Nothing in `packages/` removes a publication except
  `discard`, which is called only for one that failed to verify. A run
  whose copy of a publication fails installs afresh (`adopt`, `copied`),
  and `I5.stored-install-that-does-not-verify-installs-afresh` holds that.
- **Not verified:** how large the store gets on a real repository, and how
  long a copy takes there. R62 timed neither. The unit measures before it
  picks a bound.
- **Chosen:** one new unit, R98, M2, depending on R62, after the publish.
  It owns no issue: a review finding that is out of the reviewed unit's
  scope joins a unit and opens none (`docs/plan/WORKFLOW.md`, "Issues: what
  stays open", rule 4). Its outcomes are fixed in its entry; what the bound
  counts and when pruning runs are the unit's to decide against the code.
- **Rejected:** *two units,* one for eviction and one for the leftovers:
  both are "what may be removed from the store, and when is it safe", and
  the second is a few lines once the first has answered that. *Before the
  publish:* a run is not wrong today, the growth is one install for each
  distinct set of inputs, and deleting the directory by hand is safe, which
  the README says.
- **Reverse:** remove R98's row, its section and its mention in "The order
  to daily use", and run `node scripts/unit-status.ts write`.
