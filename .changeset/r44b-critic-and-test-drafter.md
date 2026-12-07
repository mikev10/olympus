---
"@olympus-ai/core": minor
"@olympus-ai/api": minor
"@olympus-ai/compiler": minor
"@olympus-ai/benchmark": minor
"@olympus-ai/conformance": minor
---

What the critic and the test drafter are told (R44b; #73, #103, D-R44a-04).

**Changes what `test-design` accepts:** a drafted observation plan may name only checks a run reported on the run's base commit, by app and name, byte for byte, whatever the run concluded. A plan naming any other goes back as the runtime problem `unreported`. The test drafter is handed the reported checks, one JSON object a line under `[reported-checks]` in the suffix of its request; above L2 the run is narrowed for them first, so every seated role must then declare a narrowed scope. The check runs are read before the test drafter is called; a provider that cannot be read stops the run. A run that drafts its plan on a host with no check reader is refused at admission (`no-check-reader`), so `FACTORY_CHECKS_TOKEN` is needed to draft a plan. A check the change itself adds was never reported on the base: name it in a supplied plan.

**The shipped `test-design` rubric gains a point:** a test given a `command` exits with its failure code only for the behavior it checks, never for a file that failed to load or a step of setting up that failed. A rubric a person edited needs the same point.

**Breaking for a test drafter's role:** the shipped role says to name only checks listed under `[reported-checks]`. A role a person edited needs the same change.

- core: `InputSource` gains `reported-checks` (A-R44-02).
- compiler: the test drafter's role, so its hash.
- api: `GraphParts.checks` and `BuiltGraph.checks`; `HostConfig.checks`; `unreportedChecks`, `reportedChecks`, `renderReportedChecks`, `MAX_REPORTED_CHECKS`; the request problem code `no-check-reader`.
- benchmark: the critic arm records every finding's text, per repetition and attempt (`ItemOutcome.findings`, `CriticOutcome.findings`, `findingNotes`). A model-tier run can be held to named items and arms (`ModelTierOptions.only`, `BENCHMARK_ITEMS`, `BENCHMARK_ARMS`); it writes a file named for what it ran and says so in `run.only`.
- conformance: `I5.drafted-plan-names-only-reported-checks`, `I5.test-rubric-holds-a-commanded-test-to-its-behavior`, `I7.above-l2-reported-checks-narrow-the-run-and-ride-the-suffix`.

- benchmark: corpus v3 is current. It is v2 with the two test-drafting items' drafts as declarations, which the runtime has read since A-R60-01; v2 and its results stay. The critic arm's bench policy grants `draftedChecks`.
- benchmark: a critic-arm result keeps each answer the runtime refused part of, as the critic gave it (`ItemOutcome.refused`, `refusedAnswers`, `MAX_ANSWER`).
- api: a critic's answer is read from the message's one fenced block when text surrounds it (#73). Two blocks, a fence that is not a line of its own, the `findings` key written outside the block, or a key written twice are unreadable and send the draft back.
- conformance: `I5.critic-answer-is-its-one-fenced-block`.
