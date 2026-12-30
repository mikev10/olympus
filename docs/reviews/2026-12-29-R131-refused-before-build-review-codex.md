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