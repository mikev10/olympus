# External review of R120, gemini, 2026-12-18

The external review of R120 (what each audit's tool asks its advisory host
after an error, a rate limit and a redirect), from the Gemini family. The
triage of this review and the Codex family's is
`2026-12-18-R120-audit-after-an-error-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity
  CLI, signed in to the maintainer's subscription, running
  `gemini-4-neon-medium` as an agent with no tools and every action denied, in
  a scratch home that was empty and a scratch work folder holding only the
  agent definition; the pre-run listing is the manifest's `cleanRoom`.
  `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The
  model name is the one the CLI's own stream gave, checked by the runner
  against the model asked for, not a name Google's API service reported.
- **Cross-family agreement:** gemini-5 pairs with codex-3. Raised by gemini
  alone: gemini-1, gemini-2, gemini-3, gemini-4, gemini-6, gemini-7.
- **Date:** 2026-12-18
- **Bundle:** `2026-12-18-R120-audit-after-an-error-review-bundle.txt`, SHA-256
  `083981145937fdee7bb64fc27a30df8b0ef878259564f46ab1918849480f03c9` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `1cca211b` (the unit branch when the review was requested). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`:
  new files whole, modified files as function-context diffs. Prompt:
  `2026-12-18-R120-audit-after-an-error-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** findings answer items 1 and 5; items 2, 3 and 4
  are answered by saying none was found, with what was looked at; item 6
  named three sound mechanisms; item 7 called the framing right and said the
  question of what harmless change would fail the run matters as much.
- **Citations:** line numbers are positions in the bundle, hints and not
  repository locations; each was located in the code at triage.

---

reviewed/R116
1cca211b
packages/conformance/src/registry/i5.ts
8fef22fddc260b27d68cba73430da3d6

Prior context: none. Lookups performed: none.

### Findings

1. **`packages/conformance/src/registry/audit-requests.ts:184-194` (and `packages/conformance/src/registry/audit-errors.ts:136,158,187`) — factually wrong — medium**
   - **Issue:** On a `302` same-host redirect (`redirect-to-a-path-as-get`), `STAND_IN_SOURCE` records `movedFrom.set(path, asked)` where `asked` includes the original `POST` method (`POST /-/npm/v1/security/advisories/bulk` or `POST /v1/querybatch`). When the tool follows the `302` by sending a bodyless `GET /r120-moved/...`, the stand-in ignores the incoming `GET` method and empty body, looks up `movedFrom.get(q.url)`, and answers `200 OK` with the captured `POST` advisory report. A real advisory server cannot return a lockfile's advisory report to a bodyless `GET`; it would answer `400`/`404`/`405` (or an empty/error body). Because the stand-in fabricates a `200` success, all three tools take their normal success path (`whole(...)`), hiding what they actually do after a real `302` (e.g., whether `npm` falls back to `/audits/quick`, whether `osv-scanner` retries the `POST`, or whether any tool treats an unexpected `302`-target response as a clean audit).
   - **Resolution:** Only substitute `moved` when the redirected request preserves the original method (e.g., `q.method === movedMethod`, as in `307`). When a `302` turns a `POST` into a `GET`, answer with `404` or `405` (matching the real advisory host's response to a `GET` on that endpoint) and hold each tool to its real post-`302` behavior and refusal.

2. **`packages/conformance/src/registry/audit-errors.ts:233-235,252-253` — factually wrong — medium**
   - **Issue:** Two timing assumptions in the `raced` (`osv-scanner`, `later`) checks can fail under ordinary scheduling variation (especially with `AT_ONCE = 6` parallel Docker audits):
     1. In `judgeProxy` (`audit-errors.ts:252-253`), `const least = held.asked.some((row) => row.times === 'raced') ? sent - 1 : sent` allows at most **one** in-flight lookup to be cut short between receiving a `307` from the stand-in and dialing `NOT_GRANTED` through the proxy. When `osv-scanner` runs multiple concurrent lookup goroutines and one hits its 4th failure and cancels the shared context, more than one other goroutine can have already received a `307` and be cancelled before opening a proxy connection, making `elsewhere < sent - 1` fail a valid run.
     2. In `judgeAsked` (`audit-errors.ts:233-235`), `count < 1 || count > OSV_ATTEMPTS` requires every advisory lookup in `EXPECTED.uv.then` to be attempted at least once. If one lookup exhausts `OSV_ATTEMPTS` and cancels the batch before a queued lookup starts (e.g., if the lookup count exceeds worker concurrency or under CPU contention), that lookup has `count === 0` and fails the assertion.
     *(Confidence: medium-high; exact risk depends on `EXPECTED.uv.then.length` vs `osv-scanner`'s concurrency limit, which is not in the diff.)*
   - **Resolution:** In `judgeProxy`, bound `least` by the number of concurrent lookups that can be in flight (or `Math.max(1, sent - (racedCount - 1))`, while still requiring `elsewhere >= OSV_ATTEMPTS` since at least one lookup completed all 4 attempts). In `judgeAsked`, allow `0 <= count <= OSV_ATTEMPTS` for `raced` rows while keeping `Math.max(...raced) === OSV_ATTEMPTS` (and optionally checking `raced.reduce((a, b) => a + b, 0) >= OSV_ATTEMPTS`).

3. **`packages/conformance/src/registry/audit-requests.ts:483` — factually wrong — medium**
   - **Issue:** `nightlyAudit` extracts the egress log with `record.security?.egress.find((e) => e.part === 'dependency-audit')?.log`. If a product change causes the nightly job to provision a second `dependency-audit` sandbox (for example, retrying a failed audit in a fresh sandbox) and record a second egress entry for `part === 'dependency-audit'`, `.find()` silently reads only the first log. If the second sandbox only makes connections that the proxy refuses (so `standIn`'s `o.connections` does not change and `unseen` does not catch a `tunnels` mismatch), `judgeProxy` never inspects the second log and passes.
   - **Resolution:** Filter all entries with `part === 'dependency-audit'` and record a problem in `nightlyAudit` whenever `entries.length !== 1`.

4. **`packages/conformance/src/registry/audit-errors.ts:318-328` — factually wrong — low**
   - **Issue:** `runsOf` unconditionally strips any request matching `GET ${SEEDED_PATH}` from `rest` (`const seeds = asked.filter((r) => r.request.startsWith(\`GET ${SEEDED_PATH}\`)); const rest = asked.filter((r) => !seeds.includes(r));`), even when `seed === 'none'` (`every` and `later` runs). Because the `if (seed === 'after')` check only runs when `seed === 'after'`, a request to `GET /r107-seeded...` in a `seed === 'none'` run would be silently removed before `judgeAsked` and never reported.
   - **Resolution:** Only filter `seeds` when `seed === 'after'` (or assert `seeds.length === 0` when `seed === 'none'`).

5. **`packages/conformance/src/registry/audit-errors.ts:96-98` — a tradeoff I would have made differently — low**
   - **Issue:** `quick(...)` sets `arch: process.arch`, which reads the **host** Node process's architecture rather than the Docker container's architecture. On an `arm64` host running an `amd64` pinned image (or vice versa under emulation), `npm` inside the Linux container reports the container's architecture while `audit-errors.ts` expects `process.arch`, causing a spurious failure on a harmless host difference.
   - **Resolution:** Read the architecture from the pinned image / container (or pass it from the auditor's sandbox environment) instead of `process.arch`.

6. **`packages/conformance/src/registry/audit-errors.ts:244-254` — a tradeoff I would have made differently — low**
   - **Issue:** `judgeProxy` requires `elsewhere >= least` (at least one refused connection to `NOT_GRANTED` per redirect) when `fault.redirect` is `{ host: NOT_GRANTED }`. If a future pinned version of `npm`, `pnpm`, or `osv-scanner` is hardened to refuse cross-host redirects on its own without dialing `NOT_GRANTED`, `elsewhere` becomes `0` and the assertion fails — penalizing a security improvement unless the test is edited.
   - **Resolution:** Document this explicitly as a pinning expectation (or, if the intent is to prove the proxy blocks `NOT_GRANTED`, seed a request to `NOT_GRANTED` separately when a tool stops following cross-host redirects).

7. **`packages/conformance/src/registry/audit-errors.ts:288-300` — unclear — low**
   - **Issue:** When `ends === 'whole'`, `judgeRecord` checks `ran === true`, `known === true`, and `refusals.length === 0` (filtered to `r.part === 'dependency-audit'`), but does not check `run.record.outcome.kind` itself. If the nightly job recorded `outcome.kind === 'refused'` with a refusal under a different `part` (or empty `refusals`), `judgeRecord` would still pass for `ends === 'whole'`. Similarly, in the `nothing found` self-check (`audit-errors.ts:337-340`), it checks `clean[0]?.startsWith('the audit is recorded as run without')` without asserting `found.length === 0`.
   - **Resolution:** In `judgeRecord`, assert `run.record.outcome.kind !== 'refused'` when `ends === 'whole'` (if a whole run is never refused). In `nothing found`, also check that `run.candidates.filter((c) => c.scanner === 'dependency-audit').length === 0`.

---

### Checks Against the Prompt's Remaining Questions

- **Tautological checks / fail-open paths / TS escape hatches (items 2, 3, 4, 5):**
  - No tautological checks found. `blindSpots` (`audit-errors.ts:257-285`) and the `nothing found` run (`audit-errors.ts:333-343`) actively mutation-test `judgeAsked`, `judgeProxy`, and `judgeRecord`.
  - No fail-open error handling found: worker exceptions in `AFTER_AN_ERROR` are collected via `Promise.allSettled` and rethrown (`audit-errors.ts:375-380`); `AUDITORS` vs `TARGETS` stack enumeration is checked for exact equality (`audit-errors.ts:361-362`), so adding or dropping an auditor fails closed.
  - No unsafe TypeScript escape hatches introduced (the `Object.entries` casts at `audit-errors.ts:310-311` and `as const` at `audit-errors.ts:276` are sound).

- **Mechanisms assessed as sound (item 6):**
  - **Shared helpers refactor (`audit-requests.ts`):** Extracting `unseen`, `nightlyAudit`, and `canonical` preserves every check that `I5.nightly-audit-asks-only-its-advisory-requests-by-path` enforced previously; `audited` calls `nightlyAudit` with `{ fault: null, scan: 'real' }`, so `STAND_IN_SOURCE` and `standingIn` behave identically for R107.
  - **`standingIn` + `scanScripted` boundary (`audit-requests.ts:306-400`):** Routing only `egress.mode === 'allowlist'` sandboxes to `standingIn` and everything else to `ScriptedProvider` cannot hide a silent downgrade of the audit to `deny-all` (caught by `observation.requests.length === 0`) or a widened allowlist (refused in `standingIn`).
  - **`judgeAsked` multiset + `unseen` (`audit-errors.ts:219-242`, `audit-requests.ts:415-425`):** Together with `unseen` catching TLS failures, client errors, unfinished requests, connection-count mismatches, and wrong-host requests, `judgeAsked` tightly pins method, path, canonicalized JSON body, status, and count for all non-raced cases, and catches non-JSON/unknown-encoding bodies by failing closed.

- **Assessment of the framing (item 7):**
  - The adversarial framing ("could a product change leak more or record a failure as clean while the assertion passes?") is appropriate for `judgeRecord`, `judgeProxy`, and `standingIn`, and it surfaces real issues (the `302` stand-in response and `.find()` on egress logs).
  - However, because `audit-errors.ts` is also a tight behavioral pin of third-party CLIs (`npm`, `pnpm`, `osv-scanner`) across ~60 real Docker runs, the **operational / brittleness question** ("what harmless timing, host-architecture, or upstream tool change will cause flakes or friction that tempts someone to weaken the tables?") is equally important here — and is where the `raced` timing bounds (`sent - 1`, `count < 1`), `process.arch`, and cross-host redirect requirement are most likely to bite.
