# Decisions: nightly-placement-2026-12-09 (amendment)

## Amendment: the backlog after R42 and R87

### D-A-BL-24: #410 becomes R106, #412 R107 and #413 R108, and #399 and #408 need no unit

Drafted by the nightly agent on 2026-12-09 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 993e979
holds unit ids up to R105 and decision ids up to D-A-BL-23. One `amend/*`
pull request is open, #415 (`amend/r46-version-line`): it takes A-R46-01
in `docs/decisions/R46.md`, no unit id and no D-A-BL id. The two open unit
branches (R81, R103) take neither. So this one is 24, and its units are
R106, R107 and R108.

- **Problem:** five open issues are named nowhere under `docs/plan/`.
  #410 was filed from R42's review, #412 from R87's (D-R87-04) and #413
  from R81's (D-R81-07, D-R81-09), each for the next backlog amendment.
  #399 lists two things the review of #398 found in
  `scripts/local-check.ts`. #408 is R42's follow-up on the refusal
  `integrate` gives when GitHub refuses a workflow file. An issue with no
  owner is not triaged (`docs/plan/WORKFLOW.md`, "Issues: what stays
  open", rule 1).
- **Verified before deciding, on `v2` at 993e979, for #410:** (1)
  `parseGraph` holds an id to a non-empty string, two reserved forms and
  no duplicate (`packages/api/src/validate.ts:657-660`) and a role to a
  non-empty string that is not a reviewing role on a build task
  (`:668-672`); it is given a run id, a commit and a workspace, and no
  policy (`:628-632`). (2) It is called at admission
  (`packages/api/src/run.ts:579`), on resume (`run.ts:1841`) and by
  `parseDraftedGraph` (`packages/api/src/planning.ts:80`), which adds for
  a drafted task's id only that it is not the derived review's
  (`planning.ts:67-69`). (3) The planner's role text says of an id "a
  short name, unique in the graph" (`packages/compiler/roles/planner.md:26-27`).
  (4) The runtime's own ids are `<station>.<seat>`
  (`packages/core/src/station/contracts.ts:88-90`), an id with the suffix
  `.security` (`:103`) and `review` (`:138`); the example graph's are
  `hello` and `hello-review` (`examples/run/graph.json:3-4`). (5) Admission
  refuses a role the policy does not define and returns the names
  (`run.ts:870`, `:1206-1207`). (6) The CLI filters a task's id and role on
  the cost line (`packages/cli/src/cli.ts:290`) and prints a refusal as
  JSON (`cli.ts:249`). (7) Reproduced with a scratch test, not committed:
  `parseGraph` accepts a build task whose id is `t1`, ESC `[2J`, a line
  break, U+202E and `evil`, and keeps it whole, also as the start of the
  security seat's id.
- **For #412:** (8) the proxy writes a verdict, a host and a time for each
  connection (`packages/sandbox/src/local/proxy.ts:134-138`), and
  `EgressConnection` holds those three (`packages/sandbox/src/types.ts:206-210`).
  (9) A `CONNECT` is joined as a tunnel whose bytes are copied and never
  read (`proxy.ts:196-198`). (10) The nightly check reads a connection's
  verdict and host (`packages/api/src/nightly.ts:484`). (11) The four
  auditors are npm, pnpm, and osv-scanner for uv and for pip
  (`packages/adapters/src/audit.ts:133`, `:187`, `:326`, `:337`), with the
  advisory hosts `registry.npmjs.org` and `api.osv.dev` (`:21`, `:27`).
  (12) R87's assertion states its limit in its title
  (`packages/conformance/src/registry/audit-egress.ts:49`).
- **For #413:** (13) a shard job runs its entries and then uploads
  `registry-shard-<name>` itself (`.github/workflows/ci.yml:712`,
  `:716-720`); the Claude Code, Codex, line and openai-compatible suites
  do the same with `registry-input-<name>` (`:275` and `:318-322`, `:418`
  and `:461-465`, `:546` and `:579-583`, `:633` and `:645-649`); the
  registry job downloads them (`:768-771`). (14) R81's record names both
  gaps as outside its three routes (`docs/decisions/R81.md` on `unit/r81`,
  D-R81-07 and D-R81-09).
- **For #399 and #408:** (15) `choiceNote` reads `named` only where
  nothing was chosen (`scripts/local-check.ts:390`, `:394-397`), and the
  step's decision is inline in `preflight`, which is not exported
  (`:623`, `:645-658`). Run on `v2`: a mixed change's note is
  `4 of 431 chosen`. (16) `integrate` creates the change's tree at
  `packages/api/src/integrate.ts:264` and throws GitHub's answer as text
  (`:364`); the `403` is R42's measurement
  (`docs/proof/r42/github-answers.md:21-24`). Neither file matches a
  pattern in `.github/protected-paths.txt`.
- **Not verified:** that each audit tool asks its host over https, which
  is the tools' own default and was not run here (this container has no
  Docker daemon); whether npm, pnpm and osv-scanner can each be pointed at
  a stand-in server; what GitHub's runners allow for R108's three routes.
  Each is the first check of its unit.
- **Chosen:** R106 (#410), M2, depending on R5a, before the publish. R107
  (#412), M2, depending on R87, after the publish. R108 (#413), M3,
  depending on R81. #399 gets no unit: it is maintainer tooling, as #385
  was (D-A-BL-22). #408 gets no unit: its first point is a small fix to
  one file, and its second is the maintainer's decision.
- **Why R106 is before the publish:** "The order to daily use" keeps what
  guards the gate, the Vault, or a person's tree out of the units that
  wait. A task's id comes from a workspace file or a planner's draft, and
  the runtime uses it as more than text it prints. The triage found one
  such use and reported it to the maintainer and not on the issue, as
  `SECURITY.md` asks. The maintainer may order it otherwise on reading
  that report.
- **Why R107 names a stand-in server and not the proxy:** by (9), a path
  inside a tunnel is not the proxy's to read, and reading it would end the
  no-interception rule the grant-by-host design rests on. #412's first
  way, the proxy recording each request's path, would record paths only
  for plain `http://` requests.
- **Rejected:** (a) #410 inside R103 or R104: both change how admission
  reads artifacts and neither touches the graph. (b) #410 after the
  publish, as hardening: see above. (c) #412 inside R88: it grants hosts
  and records nothing new. (d) #413 inside R81: its out-of-scope list
  excludes what the registry asserts, and it is reviewed and at its merge
  gate. (e) #413 inside R50: that is the product's runner; whether CI can
  use the same is one of R108's routes, not a reason to merge the units.
  (f) A unit for #399 or for #408's first point: each is one file and its
  test. (g) Placing #408's second point: a warning at a gate is a change
  to what a gate shows, and a refusal before `integrate` would also stop a
  host whose token holds Workflows.
- **Reverse:** delete the backlog section, the three unit sections, their
  three table rows, and the two sentences in "The order to daily use",
  then run `node scripts/unit-status.ts write`.
- **The ids:** R106, R107, R108 and D-A-BL-24. An amendment that merges
  after this one and took any of them needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
