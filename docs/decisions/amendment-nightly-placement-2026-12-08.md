# Decisions: nightly-placement-2026-12-08 (amendment)

## Amendment: the backlog after R97

### D-A-BL-22: #395 becomes R103, and #385 is tooling with no unit

Drafted by the nightly agent on 2026-12-08 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 628b793
holds unit ids up to R102 and decision ids up to D-A-BL-21, and no
`amend/*` pull request is open, so this one is 22 and its unit is R103.
The four open unit branches (R67, R90, R96, R97) take no unit id and no
D-A-BL id.

- **Problem:** two open issues are named nowhere under `docs/plan/`. #395
  was filed by R97's review triage (codex-3, gemini-1) "to be placed by
  the next backlog amendment" (`docs/decisions/R97.md` on `unit/r97`,
  #394). #385 lists three small things left in `scripts/local-check.ts`
  after #373. An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1).
- **Verified before deciding, on `v2` at 628b793:** (1) `artifactProblems`
  walks each list with no limit on its length and finds a duplicate with
  `seen.has(path)`, the path as text (`packages/api/src/validate.ts:220-244`),
  and refuses only an absolute path and a `..` segment (`:226-227`), so
  `a.md` and `./a.md` both pass. (2) `admitArtifacts` reads a list with
  `Promise.all` (`packages/api/src/run.ts:537`) and keeps each file's
  bytes in a `ReadArtifact` (`:465-468`); the spec's and the tests' are
  used only for `f.admitted`, their path and hash (`:594`). (3)
  `overlayArtifacts` reads every artifact again into `files` and writes
  the base after the loop (`run.ts:1012-1031`). (4) A request body is held
  to 64 KiB (`packages/api/src/http/server.ts:88`, `:141`). (5) `admitRun`
  is called from the create route alone (`server.ts:497`) and from
  `startRun` in process (`run.ts:1115`), and the create route is behind
  the local token (`server.ts:698`); a delivery to `POST /events` admits
  no run. (6) On `unit/r97`, `readWorkspaceFile` holds one file to the
  workspace, to a regular file and to `WORKSPACE_FILE_MAX_BYTES`, 1 MiB
  (`packages/api/src/workspace-file.ts`), and nothing there counts files
  or bytes across a request. (7) No open unit's section owns admission's
  reading but R97, whose entry bounds one file. (8) For #385:
  `scripts/local-check.ts:610` builds its note from `named.join(', ')`,
  which is empty for a conformance-only change (`:591`); the comment at
  `:432` describes `CMD_META` at `:443` with `wholeRunEnv` between them;
  and `:602` refuses an unplaced change only when no id was named.
  `scripts/` matches nothing in `.github/protected-paths.txt`.
- **Not verified:** how much memory a real request of several thousand
  paths takes; nothing was run. Whether a bound on the count should also
  cover a drafted run's files, which admission does not read. R103 settles
  both at start.
- **Chosen:** one new unit, R103, M2, depending on R97, after the publish,
  owning #395. #385 gets no unit: it is maintainer tooling in
  `scripts/local-check.ts`, as #289 was (D-A-BL-01's backlog, "Already
  placed outside these tables"), and goes through a tooling pull request
  of its own.
- **Why after the publish:** nothing is admitted that should not be, and
  nothing leaves the workspace. The caller who can spend the host's memory
  this way already bears the local token and can already spend its budget,
  as R86's fault is reachable only by a person with write access
  (D-A-BL-11). R97, which guards what a run is judged by, is before the
  publish and is not changed by this.
- **Rejected:** (a) #395 inside R97: its triage recorded the bound as a
  new refusal with its own criteria, and R97 is reviewed and at its merge
  gate. (b) #395 with R98 or R58: neither touches admission's reading. (c)
  A unit for #385: three edits to one script that change nothing preflight
  runs for a package change are not a unit, and the issue itself asks for
  one tooling pull request. (d) Before the publish: #395 is labelled an
  enhancement, not a bug, and the issue policy's rule 2 does not hold the
  publish for it.
- **Reverse:** delete the backlog section, R103's section and table row,
  and its sentence in "The order to daily use", then run
  `node scripts/unit-status.ts write`.
- **The ids:** R103 and D-A-BL-22. An amendment that merges after this one
  and took either needs `v2` merged in and
  `node scripts/unit-status.ts write` run again. D-A-BL-23 (#402) merged
  first, later the same day, and took R104 and R105, leaving these two;
  `v2` at c434272 was then merged into this branch and the status
  regenerated. R67, R90 and R96 merged in between, and the lines cited
  above are as they stood at 628b793.
