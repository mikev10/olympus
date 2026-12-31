# Decisions: bundle-provenance (amendment)

## Amendment: who wrote what a run carries on from

### D-A-BL-45: R49's limit on a bundle's attempt becomes R139, and covers run state too

Asked for by the maintainer on 2026-12-30, after R49 merged (#545, c924e752).
Merging this amendment confirms what it says; nothing is built from it before
R139 has a spec.

- **Problem:** R49's external review (codex-4) found that a bundle's attempt
  guards against a replay and does not prove who wrote the bundle. The triage
  confirmed it and recorded it as a known limit that no unit owned
  (`docs/decisions/R49.md`). A limit nobody owns is lost.
- **Verified before deciding, on `v2` at c924e752:** (1) `storedBundle` adopts
  a bundle where its attempt equals the task's `starts` in run state
  (`packages/api/src/line.ts:2264-2265`). (2) Run state is a file in the same
  store, and `readRunState` checks its shape alone
  (`packages/vault/src/local/vault.ts:418-450`, `:2113-2119`). (3) Task status
  and approvals are fields of it (`packages/core/src/run/types.ts:341`,
  `:347`), and a station's exit reads the grants from it
  (`packages/api/src/line.ts:343`, `:361`). (4) `read` hashes the bytes again
  for `admission` and `base-run` and for no other kind
  (`packages/vault/src/local/vault.ts:1302-1304`). (5) R49's anchor is written
  once a night, and R49's spec puts anything more often out of its scope
  (`docs/plan/R49-store-history.md`, "Out of scope").
- **Run before deciding** (Windows 11, Node 24.19.0), with `LocalVault` from
  `v2` over a store made for it; the script is in no commit. A run state
  edited in place, from `failed` to `passed` and with a grant added, was read
  back as the run's state. A bundle's file rewritten under its old name was
  returned by `read` for the old reference. A new bundle file named by its
  true hash was listed by `readEvidence`.
- **Not verified:** a whole run driven past a gate with an edited store. It is
  read from (1) to (3), and R139's done-when asks for it.
- **Chosen:** a new M3 unit, R139, after R41 and R49, which waits for a spec.
  Its subject is every record a run's next step is decided from, and not the
  bundle alone: by (2) and (3), a party who can plant a bundle can change the
  task's status or add a grant instead, so a bundle that proved its writer
  would close nothing.
- **Rejected:** (a) Reopening R49. It has merged and delivers what its spec
  says. (b) R136. It is about a verdict forged inside the process that runs
  the change's code, by the builder's side; this is a process on the host, and
  neither fix helps the other. (c) The bundle alone, as the finding is worded:
  see above. (d) Accepting the limit with no unit. The guide could state it,
  and L3 would then rest on a store that anything on the host can edit without
  that ever having been decided. (e) Choosing the mechanism here. Each of the
  three candidates turns on what separates the runtime from the party it
  guards against, which needs the spec's reading. (f) The hash check on `read`
  as a change of its own, now. It is small, and it is on the way of every read
  a run makes, so what it costs and what a mismatch does to a run belong with
  the rest.
- **Reverse:** delete R139's section, its table row, and the paragraph in "The
  order to daily use" that begins "R139 (a run carries on", this file and its
  row in `docs/decisions/README.md`, and run
  `node scripts/unit-status.ts write`.
- **The ids:** D-A-BL-45 and R139. #554, open, takes D-A-BL-44 and R138. Both
  add a table row after R137, so whichever merges later needs `v2` merged in
  and `node scripts/unit-status.ts write` run again.
