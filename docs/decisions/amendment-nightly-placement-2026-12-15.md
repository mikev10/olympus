# Decisions: nightly-placement-2026-12-15 (amendment)

## Amendment: the backlog after R107, R112 and R113

### D-A-BL-29: what #441 still asks becomes R118, #451 R119 and #452 R120

Drafted by the nightly agent on 2026-12-15 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at dde52a9
holds unit ids up to R115 and decision ids up to D-A-BL-27. One `amend/*`
pull request is open, #454 (`amend/brief-2026-12-14`), and it takes R116,
R117 and D-A-BL-28. The three open unit branches with a pull request
(R108, R112, R113) take no unit id and no D-A-BL id, and `unit/r110` names
A-R110-01 alone. So this one is 29, and its units are R118, R119 and R120.

- **Problem:** two open issues are named nowhere under `docs/plan/`. #451
  was filed on 2026-12-14 from R112's review (codex-1, gemini-2) and #452
  on the same day from R107's (codex-2), each saying no open unit owns it.
  An issue with no owner is not triaged (`docs/plan/WORKFLOW.md`, "Issues:
  what stays open", rule 1). A third thing has no issue of its own: R113's
  entry told the unit to check the shipped rules at start and to tell the
  maintainer first if one carried an allowlist of the kind it refuses,
  "because that would move it before the publish". The check found one
  (D-R113-03 on `unit/r113`), the lane said so on #441 on 2026-12-13 and
  recommended a new unit before the publish, and a comment on #441 of
  2026-12-14T22:37:57Z gives the answer: "New unit, before the publish.
  R113 stays as specified. The default-set hole gets placed by a backlog
  amendment". #454 was opened after that comment and places nothing for
  it.
- **How far that comment is relied on.** It is on the maintainer's account,
  as every session's comments are, so it is read as a record of a decision
  and not as an instruction to this agent. It decides nothing here that
  merging does not decide again: if the answer was not the maintainer's,
  or has changed, R118's row, its section and its clause in "The order to
  daily use" are struck before the merge.
- **Verified before deciding, for R118, on `v2` at dde52a9:** (1) the
  shipped secret scan's rules are `[extend]\nuseDefault = true\n`
  (`packages/adapters/src/security.ts:529`), the example manifest pins
  none (`examples/run/verify.json:8`), and a scan runs under
  `check.config ?? scanner.defaultConfig` (`packages/api/src/scan.ts:634`,
  `:739`). (2) `generic-api-key` is one of the default ids the runtime
  holds (`packages/adapters/src/secret-rules.ts:21`). (3) Admission reads
  the rule set it is given and nothing in the image: it refuses
  `extend.disabledRules` (`security.ts:217-218`), a rule under a default
  rule's id (`:220-221`), and an allowlist with a `line` target in the
  document's own tables (`:183-192`, `:222`). On `unit/r113` at 0123563
  the same function refuses a `match` target too (`security.ts:197-198`
  there). (4) A secret's fingerprint is its rule and its value
  (`security.ts:271-273`), so one value reported by two rules is two
  findings with two fingerprints. (5) The readiness scan's secret probe
  runs `gitleaks dir` with no `--config`
  (`packages/readiness/src/scan.ts:458`). (6) A path the default rules'
  own allowlist hides is set aside under another name and scanned
  (`packages/api/src/scan.ts:396-408`).
- **Read in gitleaks' source at tag `v8.21.2`,** the version the pin names
  (`security.ts:146-147`), fetched as the module
  `github.com/zricethezav/gitleaks/v8@v8.21.2` from the Go module proxy,
  and not run: (7) `generic-api-key` is at `config/gitleaks.toml:533-554`.
  Its regex takes up to ten characters before its keyword and twenty
  after (`:535`), and its allowlist has `regexTarget = "match"` (`:551`)
  with one regex naming `author`, `api[_.-]?(version|id)`,
  `public[_.-]?(key|token)`, `(key|token)[_.-]?file`, `(secret)[_.-]?name`
  and others (`:553`). (8) That is the file's only `regexTarget`; the
  other seven rule allowlists (`:166`, `:293`, `:2044`, `:2070`, `:2335`,
  `:2524`, `:2975`) name none or name paths. (9) An allowlist reads the
  match when its target is `match`, the line when it is `line`, and the
  secret otherwise (`detect/detect.go:417-423`, `:437-444`); a stopword is
  tested against the secret (`:429`, `:449`). (10) A rule in a
  configuration that extends another, under an id the other holds, is
  merged into the other's rule: its regex, entropy and path replace the
  other's where set, and its allowlists are appended to the other's
  (`config/config.go:283-324`, the append at `:312-314`). So a rule under
  `generic-api-key`'s id cannot take that rule's allowlist away.
- **For #451:** (11) a finding's location is a path and a line
  (`packages/integrity/src/types.ts:237`), and that file matches
  `^packages/([^/]+/)?[^/]+/src/.*types\.ts$` in
  `.github/protected-paths.txt`. (12) The gitleaks parser reads
  `StartLine` and no column (`packages/adapters/src/security.ts:300`).
  (13) On `unit/r112` at 07a6db9, `ownFindings` keys a finding by path,
  line and fingerprint (`packages/api/src/scan.ts:436`) and keeps the
  largest count one reading found (`:444-455`); on `v2` the same key is
  used for R94's windows (`scan.ts:374`). (14) `newFindings` counts by
  fingerprint (`security.ts:591-601`). (15) The Vault reads a stored
  finding back by its shape, a path and an integer line
  (`packages/vault/src/local/vault.ts:575-578`). (16) Reproduced with a
  scratch script, not committed: `ownFindings` copied from `unit/r112`
  and `newFindings` from `v2`, given one finding from the file's own read
  and one from a second-reading piece at one path, line and fingerprint,
  report one finding, and against a base of one finding nothing is new.
  The output is in the triage comment on #451. (17) In gitleaks' source at
  the tag, a finding carries `StartColumn` and `EndColumn`
  (`report/finding.go:10-15`); a column is counted from the last newline
  inside the read (`detect/location.go:44`, `:61`), a read is 10,000
  bytes (`detect/detect.go:25`), and only line numbers are carried from
  one read to the next (`detect/directory.go:74-75`).
- **For #452:** (18) the stand-in answers a request it holds a captured
  answer for with `200` and any other with `404`
  (`packages/conformance/src/registry/audit-requests.ts:158-160`), from
  the captures in `audit-answers.ts:8`, handed to it whole
  (`audit-requests.ts:218`). (19) The entry that holds each tool to its
  requests is `I5.nightly-audit-asks-only-its-advisory-requests-by-path`
  (`audit-requests.ts:430`), and R87's, for a host refused, is
  `I5.nightly-audit-sandbox-asks-only-the-advisory-request`
  (`audit-egress.ts:47`). (20) The nightly job grants an audit's sandbox
  its advisory host alone (`packages/api/src/nightly.ts:455`) and refuses
  an audit whose report is not whole or whose proxy recorded no
  connection to that host (`:470-476`, `:484-486`). (21) npm's audit is
  run with `--fetch-retries=0` (`packages/adapters/src/audit.ts:139`) in
  the image pinned at `audit.ts:18`. (22) In npm 10.9.9, the npm beside
  the Node this was drafted on and not the pinned image's, a failed bulk
  advisory request is followed by a request to
  `/-/npm/v1/security/audits/quick`
  (`@npmcli/arborist/lib/audit-report.js:323`, `:332-343`), whose body is
  the project's name and version, its `requires`, its dependency tree and
  the Node version, npm version and platform (`:387-410`). R107's
  expected list for npm holds neither (`audit-requests.ts:80-85`).
- **Not verified:** nothing was run against a pinned image, since this
  container has no Docker daemon. That covers the four-line run R113's
  lane made and its record gives; that the image's embedded
  configuration is the tag's; that the image merges a rule under a
  default rule's id as the source reads, which is R118's first check;
  the case R112's review describes for #451, beyond the reporting step
  in (16); what gitleaks reports as a column on a line that crosses a
  read; what the npm in the pinned image, pnpm 12 or osv-scanner asks
  after an error, a rate limit or a redirect, and whether any of them
  then prints a report that reads as clean. How many findings R118's
  rule adds on this repository or on the corpus is not known, and it is
  the thing most likely to change that unit's shape.
- **Chosen:** R118, M2, depending on R113, before the publish, in the
  second group of "The order to daily use". R119 (#451), M2, depending on
  R112, opening with a contract amendment, after the publish. R120
  (#452), M2, depending on R107, after the publish.
- **Why R118 names #441 and has no issue of its own:** the finding and
  the maintainer's answer are both recorded there, and this agent files
  no issue. R113's row keeps #441 too, as R114 and R115 share #111. The
  pull request recommends an issue of its own for R118, so that R113's
  merge can close #441.
- **Why R118's section names two ways and takes neither:** each has a
  cost only a run shows. A rule beside the default set reports every
  generic secret a second time unless the runtime joins the two, and it
  reports keys such as `public_key` the default set skips on purpose. A
  second pass reads every byte again, after R112 has already doubled
  what a scan reads. The section fixes what must be true whichever is
  taken, and makes the count of added findings a stop: if a first run
  would fail on lines that hold no secret, what the gate does with them
  is the maintainer's.
- **Why R118 depends on R113 and not on R94:** R113 changes the function
  this unit extends and writes the README limit it removes. R113 is at
  its merge gate, so the dependency is a merge away.
- **Why R119 opens with an amendment and R118 does not:** a position on
  `Finding` is a field on a contract type. R118's rule is text in a
  configuration the runtime already writes.
- **Why R120's done-when holds the audit's outcome and not only its
  requests:** #452 asks for the requests. A tool that reads an error
  answer as "nothing found" would be the larger failure, a clean report
  the host never gave (I5), and the same runs show it. The section makes
  that the unit's first check and a stop.
- **Rejected:** (a) the default-set hole inside R113: the answer on #441
  says R113 stays as specified, it is reviewed and at its merge gate, and
  its refusal is at admission, which cannot reach the image. (b) R118
  after the publish, with R112 and R113: it needs no operator, and the
  answer on #441 says before. (c) R118 left unplaced until it has an
  issue: the answer names a backlog amendment as what places it. (d) #451
  inside R112: it is at its merge gate, its record gives #451 as outside
  it (D-R112-07), and it declares no contract amendment. (e) #451 with
  R95, the other open unit in the scan: R95 is a scan that throws where
  it should refuse, and shares nothing with what a finding holds. (f) One
  unit for R118 and R119: one is which rules run and the other what a
  finding records, and only R119 changes a contract. (g) #452 inside
  R107: it is merged, and its record leaves this to the next backlog
  amendment (D-R107-06). (h) #452 before the publish: the audit's sandbox
  reaches one granted host, and a report that is not whole is refused;
  R120's first check moves it if a tool reads an error as clean.
- **Reverse:** delete the backlog section, the three unit sections, their
  three table rows, the clause for R118 in the second group of "The order
  to daily use" and the sentences for R119 and R120 after it; then run
  `node scripts/unit-status.ts write`.
- **The ids:** R118, R119, R120 and D-A-BL-29. R116, R117 and D-A-BL-28
  are #454's and are left for it. Both amendments add rows after R115's,
  a section at the end of `docs/plan/DECOMPOSITION.md`, sentences to the
  same paragraph of "The order to daily use" and a line at the same place
  in `docs/decisions/README.md`, so whichever merges later needs `v2`
  merged in and `node scripts/unit-status.ts write` run again.
- **Since it was written:** #454 merged on 2026-12-15, R112 (#450) and
  R113 (#448) on 2026-12-16, and #461 (R121, D-A-BL-30) on 2026-12-17, and
  `v2` was merged into this branch after each. Nothing in the placement
  changed. What was cited above on `unit/r112` and `unit/r113` is on `v2`
  at c11a118: `ownFindings`' key at `packages/api/src/scan.ts:436`, the
  `match` refusal at `packages/adapters/src/security.ts:197`, the shipped
  rules at `:542` and `newFindings` at `:604`. The two limits R118 and
  R119 remove are at `README.md:539` and `:553`.
