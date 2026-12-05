# External review of R65, gemini, 2026-11-28

A review of R65, "Start-up checks every key the host holds": the host's
start-up checks of the Codex key and an endpoint's key. Every finding below is
verified and answered in `2026-11-28-R65-startup-keys-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools.
  `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex raised three of this review's eight
  findings too: gemini-1 (codex-1), gemini-2 (codex-2), gemini-3 (codex-4).
  gemini-4 to gemini-8 it raised alone. Both said under item 7 that an answer
  the provider controls cannot prove a key will be accepted later.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R65-startup-keys-review-bundle.txt`, SHA-256
  `cac92ec44cc47c684b673c6d32bf03fa7cf7a6d8994a828d4ca70e6b7a408575`, base
  `50dda4a` (`reviewed/R78`), head `ed00277` (the unit branch after it was
  merged with `v2` and marked done). It held every changed file in that range:
  new files in full, modified files as function-context diffs. The range also
  carries six files of already merged review tooling and skills, which the
  prompt named as not the subject. `docs/decisions/`, `docs/reviews/`,
  `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt:
  `2026-11-28-R65-startup-keys-review-prompt.txt`.
- **Prior context and lookups:** it reported no prior context and no lookups.
  That is a self-report and cannot be verified independently.
- **Coverage, and any gap:** items 1 and 3 are answered by findings 1, 2, 4
  and 6; item 2 by findings 3, 5 and 8; item 4 under its own heading; item 5
  by findings 1 and 6; item 6 under its own heading; item 7 under its own
  heading, with two corrections to the framing. No item came back empty.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  the repository. Each finding was located by the construct it describes.

---

reviewed/R78
ed00277
scripts/run-external-review.ts
973522ce9feec4de85a4163ee35fb23f

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/api/src/host/key-probe.ts:163-185` — factually wrong — high

**Concrete bypass / issue:**
`probeEndpointKey` sends a single `GET` carrying `FACTORY_ENDPOINT_KEY` to `${check.origin}${check.path}` and returns `null` (accepted) on any `2xx` status (`status >= 200 && status < 300`). It never verifies that `keyCheckPath` actually enforces authentication.

**Construction:**
Set `FACTORY_ENDPOINT_KEY` to an invalid key (e.g. `"not-a-real-key"`) and set `keyCheckPath` in the endpoint JSON file to any unauthenticated `GET` path on the endpoint's origin — such as `/health`, `/healthz`, or `/v1/models` on OpenAI-compatible gateways/providers that serve the model catalog publicly without checking the auth header (note that `README.md:382` recommends `/v1/models` as the canonical example). `probeEndpointKey` receives `200 OK` and returns `null`. `checkStartup` (`packages/api/src/host/config.ts:255-267`) then returns `{ ok: true, notices: [] }`:
1. The host starts and listens while holding an endpoint key that fails every model call.
2. Because `keyCheckPath !== null`, `ENDPOINT_KEY_UNCHECKED` is suppressed — an unchecked key reads as checked.

Even when `keyCheckPath` *does* authenticate, a read-only/models-only key can still return `200` on `GET /v1/models` while failing every `POST` inference call (though non-`GET` probes are explicitly out of scope for this unit).

**What would resolve it:**
Within the `GET`-only scope, after (or alongside) the authenticated `GET`, send a second `GET` to `${check.origin}${check.path}` with **no credential header** (still `GET`, still zero-spend, still `redirect: 'error'` and bounded by `AbortSignal.timeout`). If the unauthenticated `GET` does not return `401` or `403` (in particular, if it returns `2xx`), refuse startup (`FACTORY_ENDPOINT_KEY could not be checked: ${host} answered ${String(unauthStatus)} at ${check.path} without a credential, so that path does not verify the key`). That catches every public `/health` or unauthenticated `/v1/models` path without leaving the `GET`-only boundary.

---

#### 2. `packages/api/src/host/key-probe.ts:105, 126-132` — factually wrong — high

**Concrete bypass / issue:**
`probeCodexKey` accepts **any** HTTP `400` response as proof that `FACTORY_CODEX_KEY` was accepted (`if (status === CODEX_KEY_ACCEPTED_STATUS) return null`), discarding the response body and headers (`await response.body?.cancel()`) without checking either `content-type` or the provider's error payload.

**Construction:**
HTTP `400 Bad Request` is the generic failure status returned by HTTP parsers, reverse proxies, and CDNs/WAFs (including Cloudflare in front of `api.openai.com`) *before* a request ever reaches the API's authentication layer:
- Set `FACTORY_CODEX_KEY` to an oversized ASCII string (e.g. a 20 KB file/blob accidentally placed in the env var, exceeding an edge proxy's header-size limit) or any header value that causes an ingress/WAF/proxy to reject the request with `400 Bad Request` (HTML or plain text). `probeCodexKey` sees `status === 400`, cancels the body unread, returns `null`, and the host starts listening with a completely unusable Codex key.
- Under the stated threat model (where the remote party controls the HTTP response), any non-OpenAI `400` response with arbitrary body likewise passes.
- Separately (lower confidence — needs live verification against an exhausted-quota OpenAI account): on OpenAI's `/v1/responses`, request-schema validation (`missing_required_parameter: 'model'` → `400`) typically runs before billing/quota enforcement (`429 insufficient_quota`), meaning a key on an account with zero balance or an exhausted spending cap passes `probeCodexKey` and then fails every model call.

**What would resolve it:**
Do not accept a bare `status === 400`. Read a small, size-capped prefix of the response body (e.g., at most 4–8 KB, never printed to stderr) and accept only when `content-type` is `application/json` and the parsed JSON matches the provider's specific missing-`model` error (e.g., `error.type === 'invalid_request_error'`, `error.param === 'model'`, `error.code === 'missing_required_parameter'`, confirmed against the real provider in `key-probe.paid.test.ts`). Any HTML/proxy `400` or unrelated JSON `400` then fails closed as "could not be checked".

---

#### 3. `packages/conformance/src/registry/startup-key.ts:224-226` — factually wrong — high

**Concrete bypass / issue:**
`I5.host-checks-the-endpoint-key` claims (`startup-key.ts:148`) that an endpoint key with no `keyCheckPath` is *"reported as unchecked on the accepted result, which the host executable prints"*, but verifies the executable's printing behavior with a raw source-text substring match:
```ts
const entry = await readFile(join(workspaceRoot(), 'packages', 'api', 'src', 'host', 'main.ts'), 'utf8');
if (!entry.includes('for (const notice of startup.notices) process.stderr.write(')) throw new Error(...);
```
This violates the stated invariant that *"Every capability claim maps to an executable assertion that fails when the capability is deleted."*

**Construction:**
All of the following delete the capability while `I5.host-checks-the-endpoint-key` still passes green:
- Commenting out the line in `main.ts`: `// for (const notice of startup.notices) process.stderr.write(...)`
- Writing an empty string (the checked substring stops at `write(` and never checks that `notice` is written): `for (const notice of startup.notices) process.stderr.write('');`
- Putting the loop inside unreachable code or clearing `startup.notices` beforehand.
- Furthermore, neither `I5.host-checks-the-endpoint-key` nor `I5.host-checks-the-codex-key` ever executes `main.ts` (`factory-host`), so neither proves at runtime that `factory-host` invokes `checkStartup` without stub probes or writes the notice to `stderr` (and not `stdout`) before listening.

**What would resolve it:**
Replace the `readFile`/`includes` check with an executable test that spawns the `factory-host` entry point (or extracts and invokes `main.ts`'s startup runner with injected streams/probes) using a fixture endpoint file lacking `keyCheckPath`, and asserts that the exact `ENDPOINT_KEY_UNCHECKED` line appears on `stderr` (and not `stdout`).

---

#### 4. `packages/api/src/host/key-probe.ts:119-130, 170-180` — unclear — medium

**Concrete bypass / issue:**
Neither `probeCodexKey` nor `probeEndpointKey` validates that `key` contains only valid HTTP header characters before passing it into `fetch(..., { headers: ... })`. If `FACTORY_CODEX_KEY` or `FACTORY_ENDPOINT_KEY` contains `\r`, `\n`, or `\0` (for instance, from a quoted multiline value parsed by `node:util`'s `parseEnv` in `--env-file` or a copy-pasted CRLF), Node 22's undici `Headers` validation throws a `TypeError` whose `.message` embeds the raw header value — i.e., the secret key itself (e.g. `Headers.append: "Bearer sk-..." is an invalid header value.`). That error is caught in `catch (error)` and formatted via `failure(error)` into the refusal string written to `stderr`.

**Confidence & what to check:**
Medium confidence, because `failure(error)` is defined in the unchanged top half of `packages/api/src/host/key-probe.ts` (not shown in this function-context diff). From `startup-key.ts:206-212, 334-340`, `failure(error)` extracts `error.cause.code` (`ENOTFOUND`) and `TimeoutError`; if its fallback returns `error.message` (which is the pattern elsewhere in `config.ts:132, 235`), then any key containing `\r`, `\n`, or `\0` is **written directly to `stderr`**. Inspect `failure()` in `packages/api/src/host/key-probe.ts` and run `probeCodexKey('sk-secret-sentinel\n')` and `probeEndpointKey({ ..., key: 'ep-secret-sentinel\r\n' })` against Node 22's real `fetch`.

**What would resolve it:**
1. Validate `key` before calling `fetch` (rejecting `\r`, `\n`, `\0`, or non-ByteString characters `> 0xff` with a refusal that names only the variable, never the value, and does not misreport the failure as "could not be reached").
2. Ensure `failure(error)` never returns arbitrary `error.message` text (or explicitly strips/refuses any output containing the key), and add a conformance case in `startup-key.ts` with a key containing `\r\n` asserting the refusal does not contain the key.

---

#### 5. `packages/api/test/paid/key-probe.paid.test.ts:32-34` — factually wrong — medium

**Concrete bypass / issue:**
The secret-redaction check in the paid Codex probe test is tautological:
```ts
const refused = await probeCodexKey(`${key.slice(0, 8)}-made-up-for-the-key-check`);
expect(refused).toMatch(/^FACTORY_CODEX_KEY was rejected by api\.openai\.com \(401\)/u);
expect(refused).not.toContain(key);
```
`probeCodexKey` on line 32 was never passed `key` — it was passed `${key.slice(0, 8)}-made-up-for-the-key-check`. If `probeCodexKey` leaked the entire key it received at the end of `refused`, both line 33 (which has no `$` anchor) and line 34 (which checks for the real `key`, absent from the call) would still pass. (The same tautology exists in the pre-existing R55 test on lines 17–19.)

**What would resolve it:**
Bind `const badKey = \`${key.slice(0, 8)}-made-up-for-the-key-check\`;`, pass `badKey` to `probeCodexKey(badKey)`, and assert `expect(refused).not.toContain(badKey)` (as well as `not.toContain(key.slice(0, 8))`).

---

#### 6. `packages/api/src/host/config.ts:255-257` & `packages/api/src/host/main.ts:96-97` — a tradeoff I would have made differently — medium

**Concrete bypass / issue:**
Omitting `keyCheckPath` from the endpoint file allows the host to start and listen with a rejected `FACTORY_ENDPOINT_KEY`, emitting only a single `stderr` line at boot (`ENDPOINT_KEY_UNCHECKED`). Under the assumption that *"only the easiest path gets taken"*, leaving out an optional field is the easiest path — directly conflicting with the stated fail-closed invariant (*"never a warning that lets the work continue"*). Additionally:
- Under I9 (*"The runtime is a service... Nothing in the runtime may assume a terminal"*), a single startup line on `stderr` is easily missed in a background service, and nothing else in the host's runtime surface reports that `FACTORY_ENDPOINT_KEY` is unchecked.
- For a keyed local upstream (`scheme: 'bearer'`/`'raw'` with `upstream: { local: 'docker-host', port: ... }`), `parseEndpointFile` (`compose.ts:149-151`) forbids `keyCheckPath`, yet `checkStartup` still emits `ENDPOINT_KEY_UNCHECKED` whose wording (`the endpoint file names no keyCheckPath`) implies the operator simply forgot to declare it.

**What would resolve it:**
For remote `https://` endpoints with a credential, either require `keyCheckPath` (with an explicit opt-out field such as `keyCheck: 'none'` rather than silent omission), or at minimum distinguish the notice for keyed local upstreams and surface the unchecked status in the host's health/readiness reporting rather than only once on `stderr`.

---

#### 7. `packages/api/src/host/key-probe.ts:166-167` — unclear — low

**Concrete bypass / issue:**
`probeEndpointKey` is publicly exported from `@olympus-ai/api` (`packages/api/src/index.ts:48`) and concatenates ``const url = `${check.origin}${check.path}` `` followed by `const host = new URL(url).host` *outside* the `try` block, without verifying that `check.path` starts with `/` or that `new URL(url).origin === new URL(check.origin).origin`.
- Through `checkStartup`, `parseEndpointFile` constrains `keyCheckPath` with `KEY_CHECK_PATH`, so safety against origin-retargeting (e.g. `origin` containing a trailing slash, path, query, or userinfo, or `path` being `@evil.example/x`) depends on `checkConfig` in `@olympus-ai/driver-openai-compatible` (which is not in this diff).
- Any direct caller of `probeEndpointKey` passing a malformed `origin` gets an uncaught `TypeError` instead of a refusal string, or with a crafted `path` sends `check.key` to a different origin.

**Confidence & what to check:**
Low risk via `factory-host` assuming `checkConfig` enforces a strict `https://host[:port]` origin with no trailing slash, path, query, or userinfo; inspect `checkConfig` in `@olympus-ai/driver-openai-compatible` to confirm.

**What would resolve it:**
Inside `probeEndpointKey`, parse `originUrl = new URL(check.origin)` and `targetUrl = new URL(check.path, originUrl)`, verify `originUrl.protocol === 'https:'` (and no username/password/pathname/search/hash), verify `targetUrl.origin === originUrl.origin`, and perform that parsing inside a refusal-returning guard so the origin invariant is enforced locally rather than only by callers.

---

#### 8. `packages/conformance/src/registry/startup-key.ts:311` — factually wrong — low

**Concrete bypass / issue:**
In `HOST_CHECKS_THE_CODEX_KEY`, the TypeScript escape hatch `as object` weakens the empty-object probe body check:
```ts
if (asked.init.body !== CODEX_KEY_PROBE_BODY || Object.keys(JSON.parse(CODEX_KEY_PROBE_BODY) as object).length !== 0)
```
`Object.keys([])`, `Object.keys(123)`, `Object.keys(true)`, and `Object.keys("")` all return `[]` (length `0`), so changing `CODEX_KEY_PROBE_BODY` to `'[]'`, `'123'`, `'true'`, or `'""'` passes this assertion.

**What would resolve it:**
Parse into `unknown` and assert `typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && Object.keys(parsed).length === 0`.

---

### Language Escape Hatches (item 4)

Other than `as object` at `packages/conformance/src/registry/startup-key.ts:311` (Finding 8), the R65 diff introduces no `any`, declaration merging, module augmentation, or unsafe type predicates. The three `as` casts in `parseEndpointFile` (`packages/api/src/host/compose.ts:121, 125, 129`) are each immediately preceded by matching runtime guards (`typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)`, `Array.isArray(seats)`, and `typeof seat === 'string' && known.has(seat)`).

---

### Mechanisms Assessed as Sound (item 6)

- **`KEY_CHECK_PATH` grammar (`packages/api/src/host/compose.ts:105`):** `/^(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+$/u` cleanly blocks protocol-relative URLs (`//`), dot segments (`/.`, `/..`), query strings (`?`), fragments (`#`), percent-encoding (`%`), backslashes, and whitespace.
- **`parseEndpointFile` contradiction checks (`packages/api/src/host/compose.ts:135-153`):** Refuses `keyCheckPath` beside `scheme: 'none'`, refuses `keyCheckPath` beside a local upstream, rejects non-string/`null`/empty values, and destructures `keyCheckPath` out before passing `...config` to `checkConfig` so it never leaks into the driver config.
- **Redirect, timeout, and body-discarding hygiene (`packages/api/src/host/key-probe.ts:119-128, 170-178`):** Both probes set `redirect: 'error'` (preventing credential exfiltration to a second origin via `3xx`), attach `AbortSignal.timeout(timeoutMs)` (preventing startup hangs), cancel `response.body` without buffering or printing provider text, and `probeCodexKey` explicitly refuses `2xx` responses so a misbehaving server answering `200 OK` fails closed.
- **Codex probe target derivation (`packages/api/src/host/key-probe.ts:77-83`):** `CODEX_KEY_PROBE_URL` is derived solely from the trusted `CODEX_RELAY` constant with a fail-closed check that it declares one string upstream and one path; no environment variable can redirect the Codex key elsewhere.
- **Single-read TOCTOU avoidance and full problem aggregation (`packages/api/src/host/config.ts:223-268`, `packages/api/src/host/main.ts:92-104`):** `checkStartup` reads and parses the endpoint file once and hands the parsed `HostEndpoint` object to `composeHost` (no second read from disk), collects problems from all configured keys even when earlier env checks failed, and does not probe half-configured Codex pairs or unparseable endpoint files.

---

### Assessment of the Framing (item 7)

The framing has two structural tensions worth calling out:

1. **Giving the adversary control of what the provider/endpoint answers makes "cannot start with a key that fails model calls" unprovable in principle.** If the adversary controls the HTTP status and body returned by the provider, it can trivially return `400` (with any expected JSON) to `probeCodexKey` or `200` to `probeEndpointKey` for any bogus key. Control over HTTP responses is the right threat model for **probe safety** (redirects leaking keys to another origin, hangs/tarpits, unbounded bodies, secret/body injection into stderr), but it is the wrong threat model for **key validity**. For key validity, the realistic failure modes come from an *honest* provider plus an operator taking the easiest path:
   - choosing an unauthenticated `keyCheckPath` (`/health`, public `/v1/models`);
   - triggering an edge/WAF/CDN `400` on `probeCodexKey` with a malformed/oversized key;
   - holding a key that passes auth/schema checks but lacks quota or inference permission.
2. **Stating "Fail closed — never a warning that lets the work continue" alongside an intentionally optional `keyCheckPath` creates a self-contradictory question.** Because omitting `keyCheckPath` is allowed by design, the literal answer to *"how do I start with an endpoint key that cannot make a model call?"* is trivially *"leave out `keyCheckPath`"*. If optional `keyCheckPath` is an accepted tradeoff for heterogeneous endpoints, the sharper questions to ask instead are:
   - *How can an unchecked endpoint key suppress the unchecked notice and appear checked?* (Which surfaces Finding 1 and Finding 3.)
   - *Can a malformed key or misbehaving response cause a probe to accept a non-provider error, leak the key to another origin or to stderr, or hang startup?* (Which surfaces Finding 2 and Finding 4.)
   - *Do the conformance assertions actually execute the host process end-to-end so deleting the check or notice in `main.ts` breaks the registry?* (Which surfaces Finding 3.)