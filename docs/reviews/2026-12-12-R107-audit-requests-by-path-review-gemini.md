# External review of R107, gemini, 2026-12-12

The Google family's review of R107, the assertion that holds every nightly auditor to its advisory requests by method and path against a stand-in advisory host. The triage of both reviews is `2026-12-12-R107-audit-requests-by-path-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition (the manifest's `cleanRoom`). `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 (requests that never complete or fail TLS are not recorded) was raised by codex as codex-1; gemini-3's second half (the applied allowlist is not checked) by codex-5; gemini-5 (the seed is keyed to the exact command) by codex-6. gemini-2, gemini-3's first half, gemini-4, gemini-6 and gemini-7 were raised by gemini alone.
- **Date:** 2026-12-12
- **Bundle:** `2026-12-12-R107-audit-requests-by-path-review-bundle.txt`, SHA-256 `bfde0772ac920707f02a6d8dc04392a902ffe290d000d6206b49505446ed94a8` (the manifest's `bundleSha256`), base `b1d0ae53` (`reviewed/R106`), head `d84bda7a` (the unit's tip when shipped, with R107 marked done). It held the changeset and the four changed files under `packages/conformance/src/registry/` (two new in full, two as function-context diffs); `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction, which also kept out the two documentation-only amendments (#439, #444) that ride in the range. Prompt: `2026-12-12-R107-audit-requests-by-path-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it held no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 7 were all answered; items 2, 4, 6 and 7 under "Other Requested Checks".
- **Citations:** line numbers refer to positions in the bundle's new side, not to the repository, and are treated as hints.

reviewed/R106
d84bda7a
packages/conformance/src/registry/nightly.ts
0fbfebc8dc0bc3bfdb82e8d05bf04236

No prior context was held, and no lookups were performed.

---

### Findings

1. **`packages/conformance/src/registry/audit-requests.ts:42,112-125,267-268` — factually wrong — high**
   - **Issue / concrete bypass:** The stand-in only logs requests inside `https.createServer`'s request listener after `q.on('end')` (lines 112–124), with no `tlsClientError`, `clientError`, or early-close logging. Meanwhile, `TRUST_ENV` only sets `npm_config_cafile` and `SSL_CERT_FILE` (line 42), and the proxy log check deduplicates all connections into a `Set` (`[...new Set(...)]`, line 267).
   - If a tool, dependency, or subprocess in the audit sandbox makes an extra HTTPS request to `auditor.advisoryHost` using a client that does not honor `npm_config_cafile` or `SSL_CERT_FILE` — for example, Node's built-in `fetch`/`https` (which ignores `npm_config_cafile` and ignores `SSL_CERT_FILE` unless `--use-openssl-ca` is enabled), `curl`, or `git` without `-c http.sslCAInfo` (as `GIT_SEED` on line 63 itself demonstrates) — the proxy establishes the tunnel and logs `tunnelled <advisoryHost>` (collapsed into the existing set entry), the TLS handshake fails at the stand-in silently, and if the caller swallows the error (typical for telemetry or update checks), the audit finishes cleanly and the assertion **passes**. Against the real advisory host (which has a publicly trusted certificate), that exact request succeeds. The same blind spot applies to any connection on port 443 that sends non-HTTP/1.1 traffic or aborts before `q.on('end')`.
   - *(Uncertainty: the proxy's own source is not in the bundle, so I cannot verify whether the proxy restricts `CONNECT`/HTTP to port 443; if it allows port 80 or other ports on the allowlisted host, requests to non-443 ports would hit `ECONNREFUSED` on the stand-in and also go unrecorded.)*
   - **Resolution:** In `STAND_IN_SOURCE`, attach listeners for `tlsClientError`, `clientError`, and incomplete requests (log on request arrival and on `close` before `end`) and fail `judge` if any occur. Also verify whether the proxy restricts ports to 443, and consider setting `NODE_EXTRA_CA_CERTS` / mounting into the system CA path if the goal is to observe all clients rather than only those honoring `TRUST_ENV`.

2. **`packages/conformance/src/registry/audit-requests.ts:114-122` — a tradeoff I would have made differently — medium**
   - **Issue / concrete bypass:** `STAND_IN_SOURCE` discards every request body (`q.resume()`, line 114) and ignores request headers, answering solely by `host` + `METHOD /path`. For `POST /-/npm/v1/security/advisories/bulk` and `POST /v1/querybatch`, a change to an auditor's arguments, image, or environment that sends an empty/malformed query — or exfiltrates workspace files, environment variables, or credentials in the POST body or custom headers — still receives the canned `minimist`/`requests` advisory, emits the expected finding at the expected lockfile line, and passes the assertion.
   - **Resolution:** Buffer and validate the POST body for the advisory request (e.g., verify it is valid JSON naming only the fixture's locked package/version) and reject unexpected headers if exfiltration to the advisory host is in scope.

3. **`packages/conformance/src/registry/audit-requests.ts:266-268` — factually wrong — medium**
   - **Issue / concrete bypass:** `record.security?.egress.find((e) => e.part === 'dependency-audit')` (line 266) inspects only the first matching egress record. If the nightly job runs a second `dependency-audit` sandbox (producing a second entry with `part === 'dependency-audit'`) that reaches another host, `.find()` silently ignores it. Additionally, `standingIn` (line 202) does not assert that `spec.egress.allow` equals `[auditor.advisoryHost]`, so an over-broad allowlist that goes unused during the fixture run is not caught here.
   - **Resolution:** Filter `record.security?.egress` for `part === 'dependency-audit'` and require `matches.length === 1`. In `standingIn.provision`, assert `spec.egress.allow` matches `[auditor.advisoryHost]`.

4. **`packages/conformance/src/registry/audit-requests.ts:138,150` — factually wrong — medium**
   - **Issue (harmless change causing failure):** `mkdtemp(join(tmpdir(), 'r107-trust-'))` (line 138) creates `dir` with mode `0o700` on POSIX. Although `ca.pem` is explicitly written with `{ mode: 0o644 }` (line 150) so non-owner UIDs inside the container can read it, `dir` itself is not `chmod`'d to `0o755`. Any harmless change where the container's UID differs from the test runner's UID on Linux (e.g., a pinned image with a fixed non-root `USER`, or a CI UID mismatch) will fail with `EACCES` traversing `/r107-trust`.
   - **Resolution:** `await chmod(dir, 0o755)` immediately after `mkdtemp`.

5. **`packages/conformance/src/registry/audit-requests.ts:215-218` — a tradeoff I would have made differently — low**
   - **Issue (harmless change causing failure):** Triggering `seedCommand` relies on exact array equality `JSON.stringify(cmd) === JSON.stringify(auditor.invocation)` (line 215). A harmless change in the nightly job that wraps the command (e.g., `sh -c`, `env`, or adding a runtime flag) makes `audit` false, silently skipping `seedCommand` and failing the seeded check with a misleading "judged `[]`" error. Also note that `GIT_SEED` (line 63) passes `-c http.sslCAInfo=${TRUST_FILE}` explicitly rather than relying on `TRUST_ENV`, so the `uv`/`pip` seeded runs do not exercise `TRUST_ENV`.
   - **Resolution:** Track whether `seedCommand` actually ran (throwing a specific error if it never fired), or trigger on the audit sandbox's main `exec` rather than exact `cmd` equality.

6. **`packages/conformance/src/registry/audit-requests.ts:160-180,206-208,223-227,252-279` — factually wrong — low**
   - **Issue (leaks on error paths & inaccurate comment):**
     - Line 160 states "Starts the stand-in, on no network yet", but `docker run` without `--network` attaches the container to Docker's default `bridge` network.
     - `startStandIn` is called *before* `audited`'s `try/finally` (line 253); if the readiness probe times out and throws (line 179), the running `standIn` container is leaked.
     - In `standingIn.destroy` (lines 225–226), if `docker network disconnect` throws, `target.destroy(handle)` is skipped, leaking the sandbox, proxy, and networks. Similarly, if `docker network connect` throws in `provision` (line 206), `handle` is leaked.
   - **Resolution:** Move `startStandIn` inside the `try/finally` in `audited`, wrap `docker network disconnect` in `try/finally` so `target.destroy(handle)` always executes, and destroy `handle` if `network connect` fails.

7. **`packages/conformance/src/registry/nightly.ts:224` — a tradeoff I would have made differently — low**
   - **Issue (fail-open rig option):** `options.provider !== undefined ? options.provider(daemon) : options.refuseEgress === true ? refusing(daemon) : daemon` silently drops `refuseEgress: true` if a caller passes both `provider` and `refuseEgress`.
   - **Resolution:** Throw if both `provider` and `refuseEgress` are specified.

---

### Other Requested Checks

- **Tautological checks (Q2):** None of the core checks are tautological. The seeded runs genuinely exercise `standingIn`, the stand-in, and `judge` on both sides of the answer (with the caveat in Finding 5 that `GIT_SEED` bypasses `TRUST_ENV`).
- **TypeScript escape hatches (Q4):** Only `JSON.parse(...) as Recorded` (line 185, parsing the fixture's own stdout) and `(value as (...args: unknown[]) => unknown).bind(target)` (line 230, standard `Proxy` method forwarding). No `any`, unsafe type predicates, or declaration merging.
- **Mechanisms assessed as sound (Q6):**
  - `judge` (`audit-requests.ts:239-248`) is sound for the HTTP requests it receives: splitting by `afterAnswers === 0` vs `> 0`, checking `r.host !== host`, and comparing sorted arrays (preserving multiplicity) catches extra, missing, reordered-across-answer, or duplicated requests.
  - Coverage checks (`audit-requests.ts:290-293`) fail closed on any added, removed, or duplicated stack in `AUDITORS` or unmapped `advisoryHost`.
  - Report-read-whole check (`audit-requests.ts:260-265`) ensures the auditor actually consumed the stand-in's response and produced the expected finding at the expected lockfile line.
- **Framing assessment (Q7):** The adversarial framing ("a capable, motivated party who changes the product... so that a tool asks its advisory host for something other than its advisory requests") is slightly mismatched to what a method-and-path fixture can enforce. Against a motivated party changing the tool, discarding POST bodies/headers (Finding 2) and testing only a single minimal lockfile with trimmed answers leaves ample room to exfiltrate data or diverge on non-fixture inputs. The stronger framing for this assertion is **regression and drift detection** for pinned third-party auditors under the "easiest path" model — where the critical questions are: (1) *observability completeness* (can any tunnelled connection vanish between the proxy log and the stand-in, as in Finding 1?), and (2) *operational friction* (12 sequential real Docker runs with a 40-minute timeout in a single assertion creates real pressure to skip or weaken it during routine upgrades).
