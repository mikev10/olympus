---
"@olympus-ai/core": minor
"@olympus-ai/integrity": minor
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A test check now passes only on the test framework's own report that every
test it was made to run passed (R50). An exit of 0 with no report, a
report missing a test, naming one the check did not, or that cannot be
read fails the check as `not-reported`, and every unit check now records
what its report held. The test framework's own packages, the packages they
depend on, and the packages its configuration names for its own process
must be pinned as the base pins them: a change that pins one differently
has its test checks left unstarted at `verify`. A file that configuration
names for the framework's own process, such as a vitest or jest
`globalSetup` file or a reporter named by path, is a protected path, and a
setting the runtime cannot read refuses the check at admission. vitest now
loads its configuration in memory (`--configLoader runner`), so it runs
over a read-only tree. Every adapter set names the control `suite-verdict`
unavailable, so no run is admitted at L3 on a test verdict: the report is
still written by the process the change's code runs in (#216).
