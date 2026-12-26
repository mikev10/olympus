---
"olympus-ai": minor
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/learning": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

The learning loop (R11). A scheduled `learn-proposals` job reads every run admitted in the policy's window (`triggers.learning`: `windowMs` up to ninety days, `leastSample` from five) and proposes, with its evidence, the removal of a role, a station, an egress host, an install registry or an escalation no use on record needed, and the review of a refused connection or relay bound met only by failed work, with one-sided 95% bounds on both sides, the least sample of runs on each, and unsettled tasks counted against it. What the record could not show, such as a registry behind a reused install, is listed as not measured. Nothing applies a proposal: a person edits the policy, the edit governs the runs admitted after it, and the next firing reads the proposal `applied`. Proposals carry no text, name nothing that judges the work, and are read with `GET /proposals` and `olympus-ai proposals`; a person dismisses one with a cause from a closed set (`POST /proposals/:id/dismiss`, `olympus-ai dismiss-proposal`). A store the job cannot read whole refuses the firing. The bounds move to `@olympus-ai/core`, and rolled yield multiplies the stations that judge an attempt (`build`), published as `rolledYieldStations` beside it.
