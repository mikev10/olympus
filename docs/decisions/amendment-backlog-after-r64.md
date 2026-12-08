# Decisions: backlog-after-r64 (amendment)

## Amendment: the backlog after R64

### D-A-BL-15: #256 becomes R90, admission's reading of artifacts becomes R97, and the commit identity becomes R92

Confirmed by the maintainer on 2026-12-07, in R64's session. R64's report at
its merge gate (#363) put four open decisions with a recommendation each,
and the maintainer asked for all four as recommended. Three are placed
here. The fourth, preflight's choice of registry entries (#364), is a
tooling change with a pull request of its own. D-A-BL-14 is the id of an
amendment open at the same time (pull request #368), so this one is 15. Its
units were first numbered R88 to R90; D-A-BL-16 (pull request #371) merged
first and took R88 and R89, so they became R90, R91 and R92; pull request
#379 (D-A-BL-17) names an R91 of its own, so the admission unit is R97, past
every id an open amendment holds. The three are R90, R92 and R97.

- **Problem.** (a) The backlog after R3 said #256 "joins R64", and R64's
  entry gave it no deliverable, so R64 did not deliver it and the issue had
  an owner in name only. (b) Both external reviews of R64 found that the
  manifest path its pre-check read was checked as spelled and then followed
  through any link. R64 fixed its own reading; admission reads a run's
  artifacts the same way, in code older than R64 and on a gate path R64 did
  not declare. (c) #200 said a preview host refuses the factory's commits
  unless the token's account is allowed. The commits are not the token
  account's: the identity is fixed in code, in a domain nobody owns, so no
  setting on a preview host can allow it. R64 documented a workaround, and
  its out-of-scope list holds the identity itself.
- **Verified before deciding.** `artifactProblems`
  (`packages/api/src/validate.ts`) refuses an empty path, an absolute one,
  and a `..` segment, with `posix.isAbsolute` and `win32.isAbsolute`; the
  second is false for `C:name`. `readArtifact` and `overlayArtifacts`
  (`packages/api/src/run.ts`) call `readFile(resolve(workspace, path))` with
  no `realpath`, no `stat`, and no limit, and `overlayArtifacts` writes the
  bytes into the run's base. `integrate.ts` sets
  `{ name: 'Factory runtime', email: 'runtime@factory.invalid' }` for the
  commits it makes, from no setting. `examples/policy.yaml` and
  `packages/api/setup/policy.yaml` hold no `planning` key (#256, and R64's
  record D-R64-03). R64's own test showed the pre-check, before its fix,
  reading a file outside the workspace through a link; the same test has not
  been run against admission.
- **Not verified.** How far an admitted file's bytes travel after admission:
  into which prompts, and whether into the tests commit of the pull request.
  It decides how much a link could carry out, and is R97's first step. Which
  bound on planning admits the README's example, which is R90's.
- **Chosen.** Three units, all M2. R90 owns #256, depends on R5a and R64,
  and is before the publish in the fourth group, beside `init`. R97 owns
  #369, depends on R64 (it shares the function R64 wrote), and is before the
  publish in the second group, with the units that guard what a run may be
  judged by. R92 owns #370, depends on R64, and is after the publish. The
  line in the backlog after R3 that gave #256 to R64 now says what happened.
- **Rejected.** (a) Delivering #256 inside R64: its entry declared no such
  deliverable, and the choice of bound is the maintainer's. (b) Closing #256
  as documented: the README says how to edit the policy by hand, and the
  issue is that a first run needs to. (c) Fixing admission inside R64's
  review fixes: `run.ts` and `validate.ts` are admission's gate, R64
  declared only `packages/conformance/`, and a change to a gate the unit did
  not declare is a stop condition. (d) R97 after the publish: it is the
  only one of the three that touches what a run is judged by, and the
  publish claims evidence that is tamper-resistant. (e) R92 before the
  publish: nothing is wrong or refused without it, and each unit before the
  publish moves the publish. (f) No issue for the finding, as rule 4 of
  "Issues: what stays open" allows: no open unit could take it, so a unit
  and an issue are both new, as with R85 and R87.
- **Cost.** Two more units before the publish.
- **Reverse:** remove the three rows and sections, their mentions in the
  order to daily use, and the backlog section, and restore the line about
  #256. #256, #369 and #370 return to having no unit. To move R97 or R90
  after the publish, move its mention between the lists and change its "why"
  paragraph; #256 and #369 are labelled bugs, so the publish's release notes
  would then name them.
