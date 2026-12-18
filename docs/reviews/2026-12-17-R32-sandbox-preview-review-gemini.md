# External review of R32, gemini, 2026-12-17

A review of the policy-granted view of a run's change. The verdicts are in
`2026-12-17-R32-sandbox-preview-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API
  call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an
  API call loads no local configuration. Two requests at the flex tier were
  refused with HTTP 503 before the one that answered.
- **Cross-family agreement:** codex also raised findings 3 (within its 3), 4
  (its 3), 6 (its 9) and 7 (its 6). Findings 1, 2, 5 and 8 it raised alone.
- **Date:** 2026-12-17
- **Bundle:** `2026-12-17-R32-sandbox-preview-review-bundle.txt`, SHA-256
  `6e985a7cc9dae8d81a993dc19cf3236e1496ccbc9c705b1ccbb0e5426e9ad6dc`, base
  `7ae930cf` (`reviewed/R116`), head `4150fadc` (the unit's tip with `v2`
  merged in). It held every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were left out. Prompt:
  `2026-12-17-R32-sandbox-preview-review-prompt.txt`.
- **Prior context and lookups:** it disclosed none of either. This is its own
  report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 2, 4, 6 and 7 answered. Item 3,
  anything that fails open, and item 5, ways the configuration can be
  satisfied without doing what it appears to do, were not answered by name.
- **Citations:** line numbers refer to positions in the bundle, not the
  repository. Each was used as a hint and the construct it describes was
  opened.

---

7ae930cf
4150fadc
packages/vault/src/types.ts
d6f34c1f3304b0d50c2670be32440b5d

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/preview.ts:220-224` & `packages/sandbox/src/local/provider.ts` (`openView` / `#dismantle`) — factually wrong — medium**
   - **Issue**: Race between `docker rm` in `#dismantle` and `ViewClient.#child`'s `'close'` event can turn a read of a dead or expired sandbox into HTTP `500 internal` instead of `409 conflict`, and can make `I5.preview-closes-with-its-sandbox` fail flakily.
   - **Concrete construction**: When the sandbox container stops on its own (e.g., `docker kill`) or hits its wall-clock timer (`#expire`), `openView`'s `read` detects `!(await this.#running(sandbox.controls.containerId))`, calls `await this.#end(sandbox, 'its container stopped')`, and immediately throws `SandboxRefusal('lifetime', ...)` via `refuseEnded()`. `#dismantle` removes the client container via a *separate* `docker rm --force --volumes` process and neither calls `client.release()` nor awaits `client.ended`. If `docker rm` exits before the `docker run --interactive` child process emits `'close'` in Node, `Previews.read` catches `SandboxRefusal`, sees `this.#isStopped(entry) === false` and `await settledNow(entry.view.ended) === false`, and rethrows `SandboxRefusal`. `readPreview` (`packages/api/src/http/server.ts:580-582`) only translates `PreviewClosed` to `409`, so the caller gets `500 internal` (and `I5.preview-closes-with-its-sandbox` fails at `packages/conformance/src/registry/preview.ts:548`).
   - **Resolution**: In `LocalDockerProvider.openView`, call `client.release()` and await `client.ended` (or have `Previews.read` also translate `SandboxRefusal` with `layer === 'lifetime' || layer === 'view'` into `PreviewClosed`).

2. **`packages/conformance/src/registry/preview.ts:557-598` (`I5.preview-only-at-a-gate-over-the-accepted-tree`) — factually wrong — medium**
   - **Issue**: Two realistic regressions in accepted-tree verification (`packages/api/src/preview.ts:99-111`, `packages/api/src/install.ts:92-96`) leave all thirteen conformance assertions and all unit tests passing while breaking tree integrity:
     1. **Installed dependency tree verification is never executed**: The fixture has no dependencies (`bundle.install === null`), so the `dependency` tamper case only exercises `if (install === null) return trees.length === 0;` in `installedIntact`. Changing `packages/api/src/install.ts:95` to `return true;` leaves every test passing, yet allows arbitrary modification of files inside `node_modules/` (which `treeChange` explicitly excludes from `wholeDiff`) on any run that installed dependencies.
     2. **`.git` inclusion in `wholeDiff` is never exercised**: None of the five tamper cases modifies or plants a file under `.git/`. Replacing `wholeDiff(base, tree)` with `ownDiff(base, tree)` at `packages/api/src/preview.ts:104` leaves all thirteen assertions passing while leaving `.git/` unchecked.
   - **Resolution**: Add a tamper case under `.git/` to `I5.preview-only-at-a-gate-over-the-accepted-tree`, and add a test (conformance or unit) with a non-null `bundle.install` where a file inside an installed dependency tree is mutated after verification.

3. **`packages/conformance/src/registry/preview.ts` & `packages/sandbox/test/view.test.ts` (for `packages/sandbox/src/local/view.ts:100-104`) — factually wrong — medium**
   - **Issue**: The 10-second per-read response deadline (`VIEW_RESPONSE_MS`) in `VIEW_SOURCE` is untested by all thirteen conformance assertions and all unit tests.
   - **Concrete construction**: Deleting `deadline = setTimeout(...)` from `packages/sandbox/src/local/view.ts:100-104` leaves every test passing. Because `VIEW_SOURCE` handles requests sequentially (`for await (const line of lines)` at line 113), a server in the sandbox that accepts a request and never finishes its response (or trickles 1 byte per minute) hangs that read and permanently blocks every subsequent read on the view until `maxOpenMs` (up to one hour).
   - **Resolution**: Add a test in `packages/sandbox/test/view.test.ts` with a stalling/trickling route proving `openView`'s `read` returns `{ kind: 'no-response' }` within `VIEW_RESPONSE_MS` and that a subsequent read still succeeds.

4. **`packages/sandbox/src/local/view.ts:51, 113, 217-221` — a tradeoff I would have made differently — low**
   - **Issue**: `VIEW_SOURCE` writes JSON lines with `process.stdout.write(...)` without respecting backpressure (`'drain'`), while `ViewClient.ask()` pipelines concurrent reads into `child.stdin` without bounding in-flight requests.
   - **Concrete construction**: A caller issuing several concurrent reads of a ~10 MiB body (each ~13.3 MiB in base64 JSON) faster than the host drains `stdout` can cause `VIEW_SOURCE` to buffer multiple 13+ MiB strings in memory inside the `--memory 256m --memory-swap 256m` client container, OOM-killing the client and closing the view as `sandbox-stopped`. (This fails closed rather than leaking anything, so it is a reliability/DoS issue rather than an isolation bypass.)
   - **Resolution**: Await `'drain'` in `say()` when `process.stdout.write(...)` returns `false`, or serialize/cap queued reads in `ViewClient`.

5. **`packages/conformance/src/registry/preview.ts:538` & `packages/api/src/preview.ts:201-210` — unclear — low**
   - **Issue**: In `I5.preview-closes-with-its-sandbox`, the `time-limit` case runs with `readyWithinMs: 19_000, maxOpenMs: 20_000` inside `Promise.all` alongside another Docker-backed `atGate` run. Because `opensAt = Date.now()` (`packages/api/src/preview.ts:171`) is captured before `sandbox.provision`, `sandbox.exec`, `sandbox.openView` (second container startup + polling), and `recordDecision`, a loaded host where startup + `clientsOf()` + `gate.read('/')` takes ~20s will expire `maxOpenMs` before `gate.read('/')` finishes (or even before `open()` returns, yielding a 201 with an already-past `closesBy` and a 0ms timer). That creates a flake that invites weakening the assertion.
   - **Resolution**: Give the `time-limit` case a wider margin between `readyWithinMs` and `maxOpenMs` (or run it with lower contention), and in `Previews.#start` check `Date.now() >= closesBy` before recording `preview-opened`.

6. **`packages/conformance/src/registry/preview.ts:452-454` (`I1.preview-sandbox-mounts-the-tree-read-only-and-no-vault`) — a tradeoff I would have made differently — low**
   - **Issue**: The client hardening check compares the concatenated `docker inspect` string against the exact literal `'[]|true|["ALL"]|["no-new-privileges"]|65534:65534|'`. A harmless change—such as adding a seccomp profile, AppArmor option, or a Docker daemon version that serializes `SecurityOpt` as `["no-new-privileges:true"]`—will fail this assertion even though every isolation property still holds.
   - **Resolution**: Inspect and parse each field individually (`mounts.length === 0`, `readonlyRootfs === true`, `capDrop.includes('ALL')`, `securityOpt.some((o) => o.startsWith('no-new-privileges'))`, `user === '65534:65534'`, `pidMode === ''`).

7. **`packages/conformance/src/registry/preview.ts:466-494` (`I5.preview-is-recorded-before-it-is-read`) — unclear — low**
   - **Issue**: The assertion checks that `preview-opened` is recorded after `POST /preview` returns 201 and that a failing `recordDecision('preview-opened')` leaves no open view after `POST /preview` returns 500. A realistic regression that sets `entry.view = view` *before* `await recordDecision('preview-opened')` (and clears it on catch) still passes both checks, while allowing a concurrent `GET /preview/` to reach the sandbox before `preview-opened` is committed.
   - **Resolution**: Pause `recordDecision('preview-opened')` on a latch in the refusing-Vault subtest, send a `GET /preview/` while it is paused, and assert `409` with 0 forwarded reads.

8. **Uncertainty to check (not asserted as a defect)**: `packages/api/src/telemetry.ts` is not in this diff, and `packages/api/src/nightly-review.ts:141-143` adds `preview-opened`, `preview-closed`, and `preview-refused` to `decisionFields`. Confidence is medium that `telemetryOf` reads through `readRunRecords` (which now filters `!isPreviewDecision`) and that `nightly-review.ts` only lists those arms for switch exhaustiveness. To resolve: check whether `telemetry.ts` or `nightly-review.ts` calls `vault.readDecisions` directly instead of `readRunRecords`.

---

### Language-Specific Escape Hatches

No unsafe TypeScript escape hatches were found in the diff. The casts present (`read[1] as RunId` in `server.ts:749`, `headers as Record<string, string>` in `view.ts:169`, `said as { ready?: unknown }` in `provider.ts:615`, `bundle as EvidenceBundle` in `line.ts:1533`) are either runtime-guarded beforehand or fail closed downstream (e.g., missing `baseTreeSha256` or `install` on a bundle causes `treeChange` to refuse).

---

### Mechanisms Assessed as Sound

- **Request and response filtering (`readPreview` in `packages/api/src/http/server.ts`, `answerHeaders` in `packages/api/src/preview.ts`)**: Only `GET` and `HEAD` without a body or `Upgrade` header are forwarded; no caller header (`Authorization`, `Cookie`, `Host`, etc.) is sent to the client container; only `content-type` and `content-encoding` passing `/^[\t\x20-\x7e]+$/u` (preventing CRLF injection) are carried back, always overwritten by `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`; non-final statuses (`< 200` or `> 599`) are rejected with `502`.
- **Sandbox and client container isolation (`verifiedTreeSandbox`, `viewRunArgs`, `checkViewRead`)**: The view sandbox mounts only the accepted tree read-only with `--network none` and no published ports; the client container joins only `--network container:<sandbox>`, with `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, `--user 65534:65534`, memory/PID caps, and no mounts; `checkViewRead` constrains `path` to `/^\/[\x21-\x7e]*$/` and `VIEW_SOURCE` connects exclusively to loopback (`127.0.0.1` / `::1`) on the policy-granted `PORT`.
- **Policy validation and immutability (`validatePreview`, `StrictPolicyEngine.resolvePolicy`, `readAdmission`)**: `preview` defaults to `null`, rejects empty/NUL arguments, out-of-range ports/bounds, and `readyWithinMs >= maxOpenMs`, deep-freezes `preview` and `preview.serve`, and re-validates the admitted policy from the Vault record rather than reading the live policy file.
- **`Previews` open/close/stop lifecycle (`packages/api/src/preview.ts`)**: Taking the `#entries` slot synchronously before async checks, deduplicating `#destroy` and `#finish`, having `end()` await `entry.opening` and `entry.finishing`, and setting `#stopping` in `endAll()` prevent double-opens, leaked sandboxes during concurrent close/approve/cancel/stop, and unclosed `preview-opened` records.
- **Record isolation (`isPreviewDecision`, `DECIDERS`)**: Preview decisions are attributed exclusively to `'preview'` in `LocalVault` and excluded from `readRunRecords` (`outcomes.ts`) and `runReport` (`report.ts`), and `I4.token-is-read-from-the-header-alone` thoroughly checks all 23 routes.

---

### Assessment of the Framing

The adversarial framing is mostly right—the feature introduces a new trust boundary from an untrusted container back to an authenticated human operator, and the threat model accurately captures the sandbox-to-host and request-smuggling risks.

One framing gap is worth naming: the prompt focuses on the runtime's own boundary, whereas the README instructs the operator—since browsers do not send `Authorization` headers automatically—to *"use something that adds the header for this address and nothing else."* Under the premise that *"the easiest path gets taken,"* the easiest path for an operator is a browser header-injection extension attaching `Authorization: Bearer $FACTORY_API_TOKEN` to `http://127.0.0.1:7300`, which turns the bearer token into ambient authority on the **same origin** as `POST /runs/:id/approve` and every other mutating endpoint. The runtime mitigates this well (`CSP: sandbox` disables scripts/forms and all mutating routes require `POST`/`DELETE`), but that defense depends on the operator scoping the extension strictly to the API host and on every client/browser honoring `CSP: sandbox` for every served content type. Alongside the sandbox adversarial question, I would also ask: *"What happens when the operator's browser attaches the API token to every request to the API origin, and what if the preview were instead served on a separate origin or with a view-scoped read-only capability?"*