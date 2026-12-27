# Decisions

Calls made while executing a unit where the spec was silent, ambiguous, or in
tension with the environment, and calls taken outside any unit where what
changed was the gates or the tooling that runs them. Each entry records what was
unclear, what was chosen, why, and how to reverse it.

One file per unit, so two open branches do not append to the same tail. Within a
file, newest sections are at the bottom.

## Where an entry goes

- **A unit's record** goes in `<ID>.md`, named for the unit exactly as
  `docs/plan/DECOMPOSITION.md` names it (`P3.md`, `R13a.md`). The unit creates
  the file with its first entry and adds its row to the table below, in id
  order rather than at the end.
- **An amendment to one unit**, before or after that unit ships, is appended to
  that unit's file. A unit that was split keeps the split in the parent's file
  (`R13.md`) and each half's record in its own (`R13a.md`, `R13b.md`).
- **An amendment that belongs to no single unit** gets its own file,
  `amendment-<slug>.md`, and a row below. Gate and workflow amendments in the
  `D-A-CI` series are appended to `amendment-ci.md`.
- **Tooling decisions** (`D-TOOLING-nn`) are appended to `tooling.md`.

Ids are unchanged by the split and stay unique across the directory. To find an
entry by id:

```
git grep -n "D-P3-06" -- docs/decisions
```

## Files

| File | Sections, oldest first |
|---|---|
| [F2.md](F2.md) | F2: Contracts<br>F2 review gate: approved changes to the contract spec<br>F2 amendment: maintainer review of the nine files |
| [F3.md](F3.md) | F3: Conformance harness + repo scaffold<br>F3 amendment: maintainer review of the conformance kit<br>F3 amendment: external adversarial review<br>F3 amendment: planning documents tracked |
| [S1.md](S1.md) | S1: Walking skeleton<br>S1 amendment: external adversarial review<br>Amendments surfaced by S1 |
| [P1.md](P1.md) | P1: Vault<br>P1 amendment: external adversarial review |
| [P2.md](P2.md) | P2: Sandbox (local Docker)<br>P2 amendment: external adversarial review |
| [P3.md](P3.md) | P3: Policy engine<br>P3 amendment: external adversarial review<br>P3 amendment: second external review |
| [P4.md](P4.md) | P4: Station machine |
| [P5.md](P5.md) | P5 amendment: the egress allowlist becomes P10<br>P5: Driver: Claude Code<br>P5 amendments to the contracts<br>P5 amendment: external adversarial review |
| [P6.md](P6.md) | P6: Verification + evidence<br>P6 amendments to the contracts |
| [P7.md](P7.md) | P7: Tamper detection<br>P7 amendments to the contracts |
| [P8.md](P8.md) | P8: Adapters (TypeScript)<br>P8 amendments to the contracts |
| [P9.md](P9.md) | P9: API + CLI<br>P9 amendments to the contracts |
| [P10.md](P10.md) | P10: Sandbox egress allowlist<br>P10 amendment: external adversarial review |
| [P11.md](P11.md) | P11: Sandbox network probe + HTTP behavioral<br>P11 amendments to the contracts |
| [P12.md](P12.md) | P12: Credential at the egress layer<br>P12 amendments to the contracts |
| [P13.md](P13.md) | P13: Cost control<br>P13 amendments to the contracts |
| [P14.md](P14.md) | P14: Enforcement record<br>P14 amendments to the contracts |
| [I1.md](I1.md) | Amendment: I1 split into I1a and I1b |
| [I1a.md](I1a.md) | I1a: The real line<br>I1a amendments to the contracts |
| [I1b.md](I1b.md) | I1b: Integrate + M1 proof<br>I1b amendments to the contracts |
| [R1.md](R1.md) | R1 planning: readiness specified, not started<br>R1 amendment: the two open decisions, taken<br>R1: Readiness<br>R1 amendment: a negative fixture for every ceiling-bearing probe |
| [R2.md](R2.md) | R2: Outcome measurement<br>R2 amendments to the contracts |
| [R3.md](R3.md) | Amendment: behavioral breadth, browser (R3)<br>R3: Behavioral breadth (browser) |
| [R4.md](R4.md) | Amendment: parallel task execution (R4)<br>Unit: parallel task execution (R4)<br>Amendment: a park records its cause (issue #47) |
| [R5.md](R5.md) | Amendment: R5 splits, and drafting at `plan` gains its spec |
| [R5a.md](R5a.md) | R5a: Drafting at `plan` |
| [R5b.md](R5b.md) | Amendment: goal decomposition (R5b) gains its spec, and "goal" joins the spine<br>Unit: boundary, assumptions, and where it stops<br>A-R5b-07 to A-R5b-09: goal records for metering and the gate, the integrator's fetch, and a child's spec in four files |
| [R6.md](R6.md) | R6 — Driver: any OpenAI-compatible endpoint<br>R6 amendments to the contracts |
| [R7.md](R7.md) | R7: False-done benchmark<br>R7 amendments to the contracts |
| [R8.md](R8.md) | Amendment: post-merge observation (R8), split into R8a and R8b |
| [R8a.md](R8a.md) | R8a: Post-merge attribution and the baseline |
| [R8b.md](R8b.md) | Amendment: R8b's observation plan (D-A-OB-07 resolved)<br>R8b: The observation plan |
| [R9.md](R9.md) | Amendment: separation of duties (R9)<br>R9: Separation of duties across every seat |
| [R10.md](R10.md) | Amendment: trust ratchet (R10)<br>R10: Trust ratchet |
| [R11.md](R11.md) | A-R11-01: what R11 builds, and what proves it done<br>D-R11-01 to D-R11-16: the unit's start, its boundary and every assumption<br>D-R11-05 revised, D-R11-17, D-R11-18: corrections found while building |
| [R12.md](R12.md) | R12: Telemetry export (OpenTelemetry)<br>R12 amendments to the contracts |
| [R13.md](R13.md) | Amendment: nightly review (R13), split into R13a and R13b |
| [R13a.md](R13a.md) | Amendment: R13a's three undeclared contract changes (A-R13a-05 to A-R13a-07)<br>R13a: Nightly checks without a model |
| [R13b.md](R13b.md) | R13b: Nightly reviewers |
| [R14.md](R14.md) | R14 amendments to the contracts |
| [R16.md](R16.md) | Amendment: bug-fix intake (R16)<br>R16: Bug-fix intake |
| [R18.md](R18.md) | R18: Stack recorded per run<br>R18 amendments to the contracts |
| [R19.md](R19.md) | R19: Drafting at `spec` and `test-design`<br>R19 amendments to the contracts |
| [R20.md](R20.md) | Amendment: role compiler (R20)<br>R20: Role compiler |
| [R21.md](R21.md) | R21: Local model endpoint<br>R21 amendments to the contracts |
| [R22.md](R22.md) | Amendment: trigger framework (R22)<br>R22: Trigger framework |
| [R23.md](R23.md) | R23: Workspace skills and instruction discovery |
| [R24.md](R24.md) | Amendment: repository instructions (R24)<br>R24: Repository instructions as granted context |
| [R25.md](R25.md) | R25: Property checks<br>R25 amendment: external adversarial review |
| [R26.md](R26.md) | Amendment: Codex driver (R26)<br>Amendment: the Responses API meter (R26)<br>R26: Driver: Codex |
| [R28.md](R28.md) | R28: Finding outcomes, derived by the runtime<br>A-R28-02: a finding's outcome is named for what the runtime proves |
| [R29.md](R29.md) | Amendment: Python installs as a list of steps (R29)<br>R29: Adapter sets beyond TypeScript, Python first |
| [R30.md](R30.md) | A-R30-01: what R30 builds, and what proves it done; D-R30-01: the boundary and what it rests on; D-R30-02: what the work found; D-R30-03: what the review changed |
| [R31.md](R31.md) | A-R31-01: what R31 builds, and what proves it done; D-R31-01: the boundary and what it rests on; D-R31-02: the review fixes, and the limits recorded |
| [R32.md](R32.md) | A-R32-01: what R32 builds, and what proves it done |
| [R33.md](R33.md) | A-R33-01: what R33 builds, and what proves it done |
| [R34.md](R34.md) | R34: Dependencies installed by the runtime from the lockfile |
| [R35.md](R35.md) | R35: Runnable release and first-run docs |
| [R36a.md](R36a.md) | R36a: The shipped example runs on the real driver |
| [R36b.md](R36b.md) | R36b: `init`, and a real feature from a fresh clone |
| [R37.md](R37.md) | R37: A failed gate tells the retry, and the run, why |
| [R38.md](R38.md) | R38: Paid driver evidence that does not flake |
| [R39.md](R39.md) | R39: Tests that cannot pass by accident |
| [R40.md](R40.md) | R40: Admission enforces the readiness ceiling |
| [R41.md](R41.md) | A-R41-01: what R41 builds, and the contract changes it opens with<br>D-R41-01: the boundary, and every assumption, before any code<br>D-R41-02: an unreferenced bundle is unjudged, not failed<br>D-R41-03: what was decided while building<br>D-R41-04: what the external review changed<br>D-R41-05: the name scan is held to R80's proof<br>D-R41-06: the deterministic benchmark's committed result gains the two causes |
| [R42.md](R42.md) | A-R42-01: what R42 builds, and what proves it done<br>D-R42-01: the boundary, and every assumption, before any code<br>D-R42-02: the choices the entry left open<br>D-R42-03: what was decided while building<br>D-R42-04: what GitHub answered, and what the unit does with it<br>D-R42-05: each registry entry, shown failing with its behaviour removed<br>D-R42-06: what the external review changed |
| [R43.md](R43.md) | A-R43-01: what R43 builds, and what proves it done<br>D-R43-01: the boundary, and every assumption, before any code<br>D-R43-02: the choices the entry left open<br>D-R43-03: what was decided while building |
| [R44.md](R44.md) | A-R44-01: R44 splits, and what R44a opens with |
| [R44a.md](R44a.md) | R44a: What a drafted check may be judged by |
| [R44b.md](R44b.md) | R44b: What the critic and the test drafter are told |
| [R45.md](R45.md) | A-R45-01: what R45 builds, and the contract changes it opens with<br>D-R45-02: this repository's own lockfile is not R45's to install<br>D-R45-03: what was decided while building |
| [R46.md](R46.md) | A-R46-01: one version for everything published, and a rehearsal before `5.0.0`<br>A-R46-02: one public package, because the scope belongs to someone else<br>A-R46-03: R46 splits into the code and the publish<br>A-R46-04: R46b's settings decide who can publish, and come first<br>A-R46-05: R46b's documents come before `5.0.0`'s version |
| [R46a.md](R46a.md) | D-R46a-01: the unit's start as R46a<br>D-R46a-02: what the two reviews changed, and what they left with R46b<br>D-R46-01: the unit's start<br>D-R46-02: how the packages are carried<br>D-R46-03: what publishes, and when it refuses<br>D-R46-04: the version is not written by this pull request<br>D-R46-05: what was decided while building |
| [R46b.md](R46b.md) | D-R46b-01: the unit's start |
| [R47.md](R47.md) | A-R47-01: what R47 builds, and the contract changes it opens with |
| [R48.md](R48.md) | A-R48-01: what R48 builds, and what proves it done |
| [R49.md](R49.md) | A-R49-01: what R49 builds, and what proves it done |
| [R50.md](R50.md) | A-R50-01: what R50 builds, and what proves it done |
| [R51.md](R51.md) | A-R51-01: what R51 builds, and what proves it done |
| [R52.md](R52.md) | R52: The driver's CLI is current, and Code Mode is off |
| [R53.md](R53.md) | R53: Harness integrity: the agent CLI by content, the image in evidence<br>A-R53-02: one build of a tag at a time (#231) |
| [R54.md](R54.md) | R54: The `deep` tier's model, chosen by the benchmark |
| [R55.md](R55.md) | R55: An operator can read a draft, and the host refuses a rejected key |
| [R56.md](R56.md) | R56: The relay forwards only the tools a task was granted |
| [R57.md](R57.md) | R57: A build runs the locked acceptance tests in its own sandbox |
| [R58.md](R58.md) | A-R58-01: a spent budget is a park cause, and a station refusal names the state it was made at<br>R58: A refused run says so, and a spent budget parks at once |
| [R59.md](R59.md) | R59: Token efficiency is reported, and a regression fails the benchmark |
| [R60.md](R60.md) | A-R60-01: what R60 builds, and the contract changes it opens with |
| [R61.md](R61.md) | A-R61-01: R61's saving is measured in `report`, not in the benchmark<br>A-R61-02: what R61 builds, and what proves it done |
| [R63.md](R63.md) | R63: Drafted files stay out of the person's tree, and approved tests ship with the change |
| [R64.md](R64.md) | R64: `init` prepares the first run |
| [R65.md](R65.md) | R65: Start-up checks every key the host holds |
| [R66.md](R66.md) | R66 — The relay meters what it forwards, and starts on Windows |
| [R67.md](R67.md) | R67: Committed directories named like dependency trees are judged or refused |
| [R68.md](R68.md) | R68: Instruction files loaded during tool use are covered |
| [R69.md](R69.md) | D-R69-01: what R69 builds, and what proves it done<br>D-R69-02: assumptions, each verified<br>D-R69-04, D-R69-05: the choices the entry left open<br>D-R69-06: what was shown failing<br>D-R69-07: the libraries the copied interpreter links against |
| [R70.md](R70.md) | A-R70-01: what R70 builds, and what proves it done |
| [R71.md](R71.md) | A-R71-01: what R71 builds, and what proves it done |
| [R73.md](R73.md) | A-R73-01: what R73 builds, and what proves it done |
| [R74.md](R74.md) | A-R74-01: what R74 builds, and what proves it done |
| [R75.md](R75.md) | A-R75-01: what R75 builds, and what proves it done |
| [R76.md](R76.md) | A-R76-01: what R76 builds, and what proves it done |
| [R77.md](R77.md) | R77: Test runs are deterministic and leave nothing behind |
| [R78.md](R78.md) | R78: The registry shards across runners, and the paid suites run side by side |
| [R79.md](R79.md) | A-R79-01: what R79 builds, and what proves it done |
| [R80.md](R80.md) | A-R80-01: what R80 builds, and what proves it done |
| [R81.md](R81.md) | D-R81-01: what R81 builds, and what proves it done<br>D-R81-02 to D-R81-06: the choices the entry left to the start<br>D-R81-07: what stays open<br>D-R81-08: the sweep's wiring test exempts the evaluation<br>D-R81-09: the review's fixes, and the limits they leave |
| [R82.md](R82.md) | R82: The Codex driver's instruction files loaded during tool use are covered |
| [R83.md](R83.md) | A-R83-01: what R83 builds, and what proves it done<br>D-R83-01 to D-R83-08: the choices the entry left open<br>D-R83-09, D-R83-10: review fixes, and what the review left with an issue |
| [R84.md](R84.md) | A-R84-01: what R84 builds, and the contract changes it opens with |
| [R85.md](R85.md) | D-R85-01: what R85 builds, and what proves it done<br>D-R85-02 to D-R85-07: the choices the entry left to the start |
| [R86.md](R86.md) | A-R86-01: what R86 builds, and what proves it done |
| [R89.md](R89.md) | D-R89-01: what R89 builds, and what proves it done<br>D-R89-02: assumptions, each verified<br>D-R89-03: the choices the entry left open<br>D-R89-04: what was shown failing, and the rig's one installer<br>D-R89-05: review fixes, and what the review left with an issue |
| [R92.md](R92.md) | D-R92-01: what R92 builds, and what proves it done<br>D-R92-02 to D-R92-07: the choices the entry left open<br>D-R92-08: what was shown failing |
| [R93.md](R93.md) | D-R93-01: what R93 builds, and what proves it done<br>D-R93-02 to D-R93-05: the choices the entry left open<br>D-R93-06: what was shown failing<br>D-R93-07: review fixes |
| [R94.md](R94.md) | D-R94-01: what R94 builds, and what proves it done<br>D-R94-02 to D-R94-04: the choices the entry left open<br>D-R94-05: what was shown failing, and the rig the proof changed<br>D-R94-06: the review fixes |
| [R95.md](R95.md) | D-R95-01: what R95 builds, and what proves it done<br>D-R95-02 to D-R95-04: the choices the entry left open |
| [R97.md](R97.md) | D-R97-01: what R97 builds, and what proves it done<br>D-R97-02: how far an admitted file's bytes travel<br>D-R97-03 to D-R97-07: the choices the entry left open<br>D-R97-08: what was shown failing, and the one read no assertion reaches<br>D-R97-09: review fixes, and what the review left with an issue |
| [R103.md](R103.md) | D-R103-01: what R103 builds, and what proves it done<br>D-R103-02 to D-R103-06: the choices the entry left open<br>D-R103-07: R97's control names two files, not one<br>D-R103-08: what was shown failing, and what no assertion reaches<br>D-R103-09: review fixes, and what the review left with an owner |
| [R104.md](R104.md) | D-R104-01: what R104 builds, and what proves it done<br>D-R104-02: which reads throw on a base the runtime wrote<br>D-R104-03: the four reads the entry does not name<br>D-R104-04: what the refusal is<br>D-R104-05: what was shown failing, and what no assertion reaches<br>D-R104-06: review fixes, and what the review left with an owner |
| [R105.md](R105.md) | D-R105-01: the boundary, every assumption, and the stop before any code<br>A-R105-01: the report gains a field of its own, the gate paths, and the done-when |
| [R106.md](R106.md) | D-R106-01: what R106 builds, and what proves it done<br>D-R106-02 to D-R106-06: the alphabet, the length, case, device names, the role, and what a refusal says<br>D-R106-07: every place an id or a role is used as more than text |
| [R107.md](R107.md) | D-R107-01: what R107 builds, and what proves it done<br>D-R107-02: how each tool is pointed at the stand-in<br>D-R107-03: what the stand-in answers<br>D-R107-04: how a seeded request is made<br>D-R107-05: what was shown failing, and what no assertion reaches<br>D-R107-06: review fixes, and what the review left with an owner |
| [R108.md](R108.md) | D-R108-01: what R108 builds, and what proves it done<br>D-R108-02: the route<br>D-R108-03: a kept report names the run that produced it<br>D-R108-04: the shard assignment is read from the workflow<br>D-R108-05: what cannot be closed on GitHub's own runners<br>D-R108-06: what a fork's run and a same-repository run end as<br>D-R108-07: a re-run's copies are bound to the job that ran<br>D-R108-08: what the full run showed<br>D-R108-09: what the external reviews changed |
| [R109.md](R109.md) | D-R109-01: what R109 builds, and what proves it done<br>D-R109-02: every statement between taking the base and the record that can throw<br>D-R109-03: a Vault error before the record stays an error<br>D-R109-04: what removes a directory a removal could not<br>D-R109-05: how a removal that fails is named<br>D-R109-06: what was shown failing, and what no assertion reaches<br>D-R109-07: the start-up check reads no Vault<br>D-R109-08: a discard moves only the directory admission made |
| [R110.md](R110.md) | D-R110-01: what R110 builds, the routes weighed, and why it stops before code<br>A-R110-01: the reading names its cutoff, by one field on four records |
| [R111.md](R111.md) | D-R111-01: what R111 builds, and what proves it done<br>D-R111-02: what was shown failing, and what no assertion reaches<br>D-R111-03: what the review changed, and what it left with an owner |
| [R112.md](R112.md) | D-R112-01: what R112 builds, and what proves it done<br>D-R112-02 to D-R112-04: the choices the entry left open<br>D-R112-05: what the second reading adds that the first did not have<br>D-R112-06: what was shown failing, and the scan's time after<br>D-R112-07: the review fixes |
| [R113.md](R113.md) | D-R113-01: what R113 builds, and what proves it done<br>D-R113-02: the choices the entry left open<br>D-R113-03: the image's default set hides a generic secret by its key's name<br>D-R113-04: what was shown failing<br>D-R113-05: the review fixes |
| [R116.md](R116.md) | D-R116-01: what R116 builds, and what proves it done<br>D-R116-02: where a run's last station ends<br>D-R116-03: when a parked run's station ends<br>D-R116-04: one sample per run and station, waiting beside it<br>D-R116-05: the figures stay out of the nightly snapshot<br>D-R116-06: what was shown failing<br>D-R116-07: the review fixes |
| [R119.md](R119.md) | D-R119-01: what R119 builds, and what proves it done<br>A-R119-01: `column` on `Finding.location`<br>D-R119-02: where a match is, found in the bytes<br>D-R119-03: an occurrence is the place of the secret<br>D-R119-04: what does not change<br>D-R119-05: the stand-in scanner reads as gitleaks does<br>D-R119-06: a file named after its secret is at one redacted path<br>D-R119-07: what was shown failing<br>D-R119-08: what the bytes do not settle is refused |
| [R120.md](R120.md) | D-R120-01: what R120 builds, and what proves it done<br>D-R120-02: the choices the entry left open<br>D-R120-03: how the assertion runs, what was shown failing, and what is not explained<br>D-R120-04: what the maintainer is asked |
| [R126.md](R126.md) | D-R126-01: what R126 builds, and what proves it done<br>D-R126-02: the choices the entry left open<br>D-R126-03: what was shown failing<br>D-R126-04: the review fixes, and what goes to R46b |
| [R128.md](R128.md) | D-R128-01: what R128 builds, and what proves it done<br>D-R128-02: the choices the entry left open<br>D-R128-03: what was shown failing |
| [R132.md](R132.md) | D-R132-01: what R132 builds, and what proves it done<br>D-R132-02: how the registry says which file runs an entry<br>D-R132-03: an entry two files report is refused as run twice<br>D-R132-04: what was shown failing, the count, and each share's time<br>D-R132-05: each share's time in the pull request's run, and the limit<br>D-R132-06: the limit stays at 15 minutes, weighed against a slow runner<br>D-R132-07: what the external reviews changed |
| [R134.md](R134.md) | D-R134-01: what R134 builds, and what proves it done<br>D-R134-02 to D-R134-06: the choices the spec left open<br>D-R134-07, D-R134-08: the fail-first runs and the full check<br>D-R134-09: the review's fixes, and the limits they leave |
| [tooling.md](tooling.md) | Tooling: external review automation |
| [amendment-agent-run-delivery.md](amendment-agent-run-delivery.md) | Amendment: the line checked against an account of agent-run delivery |
| [amendment-backlog-after-r45.md](amendment-backlog-after-r45.md) | Amendment: the backlog after R45 |
| [amendment-backlog-after-r64.md](amendment-backlog-after-r64.md) | Amendment: the backlog after R64 |
| [amendment-backlog-after-r77.md](amendment-backlog-after-r77.md) | Amendment: the backlog after R77 |
| [amendment-backlog-after-r80.md](amendment-backlog-after-r80.md) | Amendment: the backlog after R80 |
| [amendment-backlog-after-r44b.md](amendment-backlog-after-r44b.md) | Amendment: the backlog after R44b |
| [amendment-backlog-after-r83.md](amendment-backlog-after-r83.md) | Amendment: the backlog after R83 |
| [amendment-backlog-after-r84.md](amendment-backlog-after-r84.md) | Amendment: the backlog after R84 |
| [amendment-backlog-after-r43.md](amendment-backlog-after-r43.md) | Amendment: the backlog after R43 |
| [amendment-backlog-after-r85.md](amendment-backlog-after-r85.md) | Amendment: the backlog after R85 |
| [amendment-backlog-after-r67.md](amendment-backlog-after-r67.md) | Amendment: the backlog after R67 |
| [amendment-nightly-placement-2026-12-08.md](amendment-nightly-placement-2026-12-08.md) | Amendment: the backlog after R97 |
| [amendment-nightly-placement-2026-12-09.md](amendment-nightly-placement-2026-12-09.md) | Amendment: the backlog after R42 and R87 |
| [amendment-nightly-placement-2026-12-10.md](amendment-nightly-placement-2026-12-10.md) | Amendment: the backlog after R89 and R93 |
| [amendment-nightly-placement-2026-12-11.md](amendment-nightly-placement-2026-12-11.md) | Amendment: the backlog after R104 and R30 |
| [amendment-placement-2026-12-12.md](amendment-placement-2026-12-12.md) | Amendment: the backlog after R94 and R30's merge |
| [amendment-placement-2026-12-14.md](amendment-placement-2026-12-14.md) | Amendment: two units from a reading of two weeks' outside work |
| [amendment-nightly-placement-2026-12-15.md](amendment-nightly-placement-2026-12-15.md) | Amendment: the backlog after R107, R112 and R113 |
| [amendment-nightly-placement-2026-12-19.md](amendment-nightly-placement-2026-12-19.md) | Amendment: the backlog after R46a |
| [amendment-placement-2026-12-19.md](amendment-placement-2026-12-19.md) | Amendment: two open bugs placed after the first publish |
| [amendment-learning-path.md](amendment-learning-path.md) | Amendment: R11 starts beside the publish, and the model-drafted half of the loop is R127 |
| [amendment-config-files-and-cost.md](amendment-config-files-and-cost.md) | Amendment: files an agent obeys, and what parallel work and a migration cost |
| [amendment-nightly-placement-2026-12-22.md](amendment-nightly-placement-2026-12-22.md) | Amendment: the backlog after two days of CI on `v2` |
| [amendment-operator-skills.md](amendment-operator-skills.md) | Amendment: skills a person's own assistant session drives the CLI with |
| [amendment-r128-after-publish.md](amendment-r128-after-publish.md) | Amendment: `5.0.0` was published without R128, and `5.0.1` carries it |
| [amendment-r88-first.md](amendment-r88-first.md) | Amendment: R88 is taken after R133, and the next version is `5.1.0` |
| [amendment-nightly-placement-2026-12-25.md](amendment-nightly-placement-2026-12-25.md) | Amendment: the backlog after a week of CI on `v2` |
| [amendment-nightly-placement-2026-12-27.md](amendment-nightly-placement-2026-12-27.md) | Amendment: the backlog after ten days of CI on `v2` |
| [amendment-base-and-bug-intake.md](amendment-base-and-bug-intake.md) | Amendment: the base before build, and bug-fix intake |
| [amendment-ci.md](amendment-ci.md) | Amendment: CI gets a credential, and the order the gate needs |
| [amendment-daily-use-order.md](amendment-daily-use-order.md) | Amendment: the order to daily use |
| [amendment-drafting-and-role-compiler.md](amendment-drafting-and-role-compiler.md) | Amendment: drafting at `spec` and `test-design`, and the role compiler |
| [amendment-host-refusal-and-script-scan.md](amendment-host-refusal-and-script-scan.md) | Amendment: the host prints its own refusal, and the name scan reads scripts |
| [amendment-issue-policy.md](amendment-issue-policy.md) | Amendment: what stays open on the Issues tab |
| [amendment-lockfile-install-and-python.md](amendment-lockfile-install-and-python.md) | Amendment: lockfile install (R34) and Python adapters (R29) |
| [amendment-publish-approval.md](amendment-publish-approval.md) | Amendment: publishing is the maintainer's own act, and comes after the maintainer's own use |
| [amendment-merge-decision-evals.md](amendment-merge-decision-evals.md) | Amendment: units that measure the decisions made while a unit is built and merged |
| [amendment-security-at-the-gate.md](amendment-security-at-the-gate.md) | Amendment: security at the gate, and two recorded constraints |
| [amendment-shared-lists.md](amendment-shared-lists.md) | Amendment: a unit for the three files every unit edits |
| [amendment-skills-instructions-properties.md](amendment-skills-instructions-properties.md) | Amendment: workspace skills, repository instructions, property checks, and reachability review |
| [amendment-tiers-and-paid-boundary.md](amendment-tiers-and-paid-boundary.md) | Amendment: tier per station, the observation plan, delivery measures, and the paid boundary<br>Amendment: a shared canvas is interface |
