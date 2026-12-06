---
"@olympus-ai/api": minor
"@olympus-ai/benchmark": minor
"@olympus-ai/conformance": minor
---

What the critic and the test drafter are told (R44b; #73, #103, D-R44a-04).

**Changes what `test-design` accepts:** a drafted observation plan may name only checks a run reported on the run's base commit, by app and name, byte for byte, whatever the run concluded. A plan naming any other goes back as the runtime problem `unreported`, and its drafter is told only that the draft did not hold over the repository. The check runs are read before the test drafter is called; a provider that cannot be read stops the run. A run that drafts its plan on a host with no check reader is refused at admission (`no-check-reader`), so `FACTORY_CHECKS_TOKEN` is needed to draft a plan. A check the change itself adds was never reported on the base: name it in a supplied plan.

**The shipped `test-design` rubric gains a point:** a test given a `command` exits with its failure code only for the behavior it checks, never for a file that failed to load or a step of setting up that failed. A rubric a person edited needs the same point.

- api: `GraphParts.checks` and `BuiltGraph.checks`; `HostConfig.checks`; `unreportedChecks`; the request problem code `no-check-reader`.
- benchmark: the critic arm records every finding's text, per repetition and attempt (`ItemOutcome.findings`, `CriticOutcome.findings`, `findingNotes`). A model-tier run can be held to named items and arms (`ModelTierOptions.only`, `BENCHMARK_ITEMS`, `BENCHMARK_ARMS`); it writes a file named for what it ran and says so in `run.only`.
- conformance: `I5.drafted-plan-names-only-reported-checks`, `I5.test-rubric-holds-a-commanded-test-to-its-behavior`.
