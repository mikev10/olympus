---
"@olympus-ai/integrity": minor
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/compiler": minor
"@olympus-ai/conformance": minor
---

What code can derive from a draft, code writes and checks (R60, A-R60-01; #195, #210).

**Breaking for a policy written before this:** a run that drafts its acceptance tests is refused at admission until the policy holds `draftedChecks: { timeoutMs, propertyRuns }`. The policy `init` writes has it.

**Breaking for a test drafter's role:** the drafter no longer writes `acceptance.json`. It writes `.drafts/<run id>/declarations.json`, `{ "tests": [{ "path", "onBase", "deniesRule"?, "reproduces"?, "property"?, "command"? }] }`, one entry per test file, and the runtime builds the manifest: each check's `id`, `kind`, `required`, `timeoutMs`, `tests`, and a property check's `seed` and `numRuns`. A manifest the drafter writes is discarded unread. The shipped roles say so; a role a person edited needs the same change.

**Changes what the base accepts:** an acceptance check declared `'fails'` is accepted on the base only when every test it names loaded and failed a case there, and one declared `'passes'` only when every test it names loaded and passed; an exit code with no report the runtime could read is refused either way. A test that did not load, as when an import does not resolve, is a mismatch with the cause `did-not-load`, for a manifest a run was admitted with as for a drafted one. A test that imports a module the change will create at the top of its file no longer counts as failing on the base; reach it from inside a test.

- integrity: `CheckResult` gains `tests: TestOutcome[] | null`, each named test's outcome as the runner reported it: `passed`, `assertion-failed` or `did-not-load`.
- core: `BaseMismatch.cause` and `BaseRefusalPart.cause` gain `did-not-load`. `PolicyDocument` gains `draftedChecks?: { timeoutMs, propertyRuns }`, and the resolved `Policy.draftedChecks` is that or `null`.
- vault: a base record's check result must carry `tests`, a list of outcomes or `null`.
- adapters: `testReporter(adapter)` gives a framework's reporter: the invocation that writes the runner's own report (vitest's and jest's JSON, pytest's JUnit XML) to a file the runtime names, and the reader of each named test's outcome from it.
- api: an acceptance check runs with that report, in the sandbox's temporary directory, read back by a second command. At a drafted `spec` the runtime reads the framework, the test command and the test directory from the base and writes them into `run-requirements.json` over the drafter's; the drafter is told which fields it owes. `status` shows a test draft's base mismatches, with their causes, in `draft.base`.
- compiler: the test drafter's and the spec drafter's roles describe the declarations and the fields the runtime writes.
- conformance: three assertions, one per deliverable. The rig's stand-in vitest registers cases and writes vitest's JSON report.
