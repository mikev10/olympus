# External review of R65, codex, 2026-11-28

A review of R65, "Start-up checks every key the host holds": the host's
start-up checks of the Codex key and an endpoint's key. Every finding below is
verified and answered in `2026-11-28-R65-startup-keys-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded approval
  policy `never`, in an empty scratch working directory and a scratch config
  home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The
  pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised three of this review's four
  findings too: codex-1 (gemini-1), codex-2 (gemini-2), codex-4 (gemini-3).
  codex-3 it raised alone. Both said under item 7 that an answer the provider
  controls cannot prove a key will be accepted later.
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
- **Prior context and lookups:** it reported no prior context, no lookups, and
  that it ran no tests. That is a self-report and cannot be verified
  independently.
- **Coverage, and any gap:** items 1 and 3 are answered by findings 1 to 3;
  item 2 by finding 4; item 4 by a statement that it found no language-specific
  bypass; item 6 by a list of mechanisms it judged sound; item 7 by a
  correction to the framing. Item 5, configuration satisfied without doing what
  it appears to, is answered only through finding 1 and not under its own
  heading.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  the repository. Each finding was located by the construct it describes.

---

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