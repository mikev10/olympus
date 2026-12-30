# External review of R131, codex, 2026-12-29

The external review of R131 (a run refused before build fails the deterministic tier) and of D-TOOLING-48, which rode in its range. Triaged in `2026-12-29-R131-refused-before-build-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex (the manifest's `family`). A headless `codex exec` run under a read-only sandbox, recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone; the pre-run listing is the manifest's `cleanRoom`. 33,274 input tokens ingested against a floor of 13,763.
- **Cross-family agreement:** codex-1 (= gemini-1), codex-2 (= gemini-4), codex-4 (with gemini-5, in part) and codex-5 (= gemini-2) were raised by both; codex-3 by this family alone.
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R131-refused-before-build-review-bundle.txt`, SHA-256 `f8ed4931c14f782b5c819dc9f6f24d36054484214e6e011a72241515576e96e5`, base `9a0e97e1` (`reviewed/R50`), head `276ce764` (the unit's tip as shipped). It held `packages/benchmark/src/line.ts` as a diff, `test/classify.test.ts` and `test/tiers/base.tier.ts` in full, the changeset, and D-TOOLING-48's change to `scripts/paid-run.ts`, its test and two skills, which rode in the range. Left out: `docs/decisions/` and `docs/plan/STATUS.md`. Prompt: `2026-12-29-R131-refused-before-build-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle's new side, not located in the repository; each was found again by its construct.
- **Prior context and lookups:** it said it had none and made none; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 4 (briefly: the casts in the base-record read), 6 and 7 answered; item 2 answered in the summary (the tests are not tautological); item 5 (configuration satisfied without doing what it appears to) not addressed.

---

BASE: reviewed/R50  
HEAD: 276ce764  
scripts/test/paid-run.test.ts  
838d9aedbc172a0cf9b573d32bd330be

I had no prior context and performed no lookups. I reviewed the complete bundle in the prompt.

- [scripts/paid-run.ts:204](scripts/paid-run.ts:204), [scripts/paid-run.ts:238](scripts/paid-run.ts:238) — **factually wrong — high** — Any session can supply a nonempty `--approved` string. With the hold’s PR number, it can release another session’s hold without its token; it can also reserve a run past the cap. The script does not verify that the words came from a maintainer. Require an authenticated override, or make the maintainer perform the exceptional operation through a separate controlled path.

- [scripts/paid-run.ts:232](scripts/paid-run.ts:232) — **factually wrong — medium** — `reserve --kind rerun` without `--token` takes a fresh hold when none exists and records a paid run. The documented requirement that a rerun continue under its existing hold is therefore unenforced. Reject tokenless reruns, including when the hold file is absent; add that case to the tests.

- [scripts/paid-run.ts:82](scripts/paid-run.ts:82) — **factually wrong — medium** — A missing ledger is treated as an empty ledger. If a ledger containing this week’s spending disappears, the next reservation sees the full cap available. Persist an initialization marker or other durable state that distinguishes first use from a lost ledger, and refuse the latter.

- [packages/benchmark/test/classify.test.ts:18](packages/benchmark/test/classify.test.ts:18), [packages/benchmark/src/line.ts:343](packages/benchmark/src/line.ts:343) — **unclear — medium** — Every classification test supplies `at` by hand. If the runtime changed to report `at: 'build'` for a refusal that occurred on leaving `plan`, these tests would still pass while `classify` counted that prebuild refusal as a catch. An integration assertion must pass a real line outcome into `classify` and establish which station `at` names. Confidence: medium; I would check the runtime’s outcome contract to determine whether this shape change is plausible.

- [packages/benchmark/src/line.ts:355](packages/benchmark/src/line.ts:355) — **a tradeoff I would have made differently — low** — `indexOf` returns `-1` for an unknown station, so an unlisted station added after `build` would be thrown as a prebuild harness failure. Explicitly reject an unknown station as unknown, and test the ordering for every supported station. For the stations shown in the bundle, I found no prebuild stop that escapes the throw.

The known station ordering, token hash comparison, and lock around reservation and ledger updates appear sound within one clone. The hand-built classification tests are not tautologies: they would fail for several incorrect `classify` implementations. They do not, however, test the runtime-to-classifier boundary. The approved override and missing-ledger cases are the concrete fail-open paths; the TypeScript casts in the base-record read can obscure diagnostics on malformed data, but do not turn that failure into a pass.

The adversarial framing is appropriate for these units. For the classifier, the decisive additional question is whether a real refusal’s `at` field reliably identifies the station where it stopped.