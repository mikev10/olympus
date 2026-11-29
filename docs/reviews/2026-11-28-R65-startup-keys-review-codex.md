BASE: reviewed/R78  
HEAD: ed00277  
scripts/run-external-review.ts  
973522ce9feec4de85a4163ee35fb23f

I have no prior project context. I performed no lookups and reviewed only the supplied bundle. I did not execute tests.

1. **packages/api/src/host/key-probe.ts:182 — factually wrong — high — An endpoint can pass without authenticating the key.**

   Configure an otherwise valid endpoint file with `keyCheckPath: "/health"`. Have `/health` return 200 regardless of credentials, while `/v1/chat/completions` rejects the configured key with 401. The probe returns `null`, `checkStartup` accepts, and its notices are empty. With the remaining configuration valid, the host proceeds to listen.

   This requires neither malicious runtime components nor an exotic endpoint: an operator can plausibly select a public health or model-listing route. Sending a credential with a successful request does not establish that the endpoint examined it.

   **Resolution:** Require a documented authentication-check contract for the selected route and test rejection of an invalid credential as well as acceptance. That improves protection against misconfiguration; it cannot prove honesty against the response-controlling provider in the stated threat model. Narrow the claimed guarantee accordingly. **Confidence: high.**

2. **packages/api/src/host/key-probe.ts:132 — unclear — high — A bare 400 cannot establish authentication under the stated adversary.**

   Have the provider return 400 for `POST /v1/responses` with `{}`, independently of authentication, and return 401 for an actual model request with the same key. The host accepts the key because every 400 is treated as evidence of acceptance. The response could describe an authentication failure or an unrelated request-validation error; its contents are discarded.

   The implementation follows the prompt’s prescribed status rule exactly. The inconsistency is between that rule and the stronger property being claimed. Under the explicitly granted control over provider responses, this construction succeeds. I am **not** claiming that the real provider currently behaves this way.

   **Resolution:** State the provider’s authentication-before-validation behavior as a trusted assumption and narrow the guarantee to it. Independently test restricted credentials denied permission to write responses; the supplied paid test exercises a real key and a fabricated key, not that permission boundary. Checking a specific error would reduce ambiguity but would not defeat a dishonest provider. **Confidence: high about the construction; real-provider behavior is unverified.**

3. **packages/api/src/host/compose.ts:147 — factually wrong — medium — Configuration diagnostics can print the endpoint credential.**

   Keep `FACTORY_ENDPOINT_KEY` set and accidentally paste its value into `keyCheckPath` instead of a path. A typical key fails `KEY_CHECK_PATH`; the thrown message includes `JSON.stringify(keyCheckPath)` verbatim. `checkStartup` incorporates that message into the startup problems, which the executable prints.

   Thus avoiding provider bodies does not establish that startup output never contains keys. This construction uses only an endpoint-file field the operator controls.

   **Resolution:** Report the invalid field and expected shape without echoing its value. Add a sentinel-key test that places the credential in a malformed `keyCheckPath` and verifies that the resulting refusal contains no credential. **Confidence: high.**

4. **packages/conformance/src/registry/startup-key.ts:226 — factually wrong — medium — The notice-output assertion checks source text, not executable behavior.**

   Comment out the notice-writing loop in `main.ts`, retaining its text. The `entry.includes(...)` assertion still passes although the host no longer prints the unchecked-key notice. The same happens if the loop becomes unreachable.

   This is not wholly tautological—it detects removal of the matching text—but it fails the required deletion test for the executable capability.

   **Resolution:** Exercise the executable with an unchecked endpoint key and capture stderr. Assert that the notice appears before the listening message, with no corresponding stdout output. **Confidence: high.**

The following mechanisms look sound within the visible boundary:

- Both probes explicitly prohibit redirects, supply timeout signals, and refuse unexpected statuses and caught request failures.
- `keyCheckPath` validation excludes alternate origins, queries, backslashes, encoding, and dot segments. Origin validation itself is delegated to `checkConfig`, whose implementation is absent from this bundle.
- Endpoint-file read and parse failures become startup problems. An unsupported declared check is refused.
- Default probes are exercised through substituted global fetches; deleting their invocation would fail those assertions. Positive and negative controls prevent “always accept” and “always refuse” implementations from passing.
- The current executable writes notices to stderr before listening. The implementation is sound here; its regression assertion is insufficient.
- The new paid test throws when its credential is missing rather than skipping.

I found no demonstrated TypeScript-specific bypass within the stated trust boundary. Supplying forged probe functions or cast endpoint objects would require control over trusted in-process callers. Uncaught exceptions are not evidence of fail-open behavior: they do not produce an accepted startup result.

The framing needs one substantive correction: **a provider-controlled response cannot prove that the provider will accept a subsequent model request.** The useful question is whether startup enforces the declared probe contract, confines credential transmission, and accurately reports the evidence obtained. Endpoint files without `keyCheckPath` are an explicit exception to checking, so their acceptance alone is not a defect; losing their unchecked notice is.