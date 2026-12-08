BASE: reviewed/R62
HEAD: 59437e6
scripts/run-external-review.ts
7766a5e1bf104605b8b74124e9f7533f

I have no prior project context. I performed no external lookups. This is a source review of the inline bundle; a local file-listing command was blocked, and I ran no tests.

1. **scripts/review-runner/evidence.ts:185 — factually wrong — medium — A different or unreported CLI model can count.**

   The agent gate checks tool count, ingestion and markers, but never model identity. `parseAgyOutput` accepts any string from `init.model`, and a missing `init` leaves it null.

   Construction: an otherwise successful CLI stream reports a different model—or omits `init` entirely—then supplies sufficient usage and a reply containing the markers. The run counts and suppresses the API fallback. Requesting `AGY_MODEL` in argv does not establish which model answered.

   Require a reported, validated model before keeping the subscription result. Establish the thinking-setting mapping against supported CLI versions; otherwise fall back. **High confidence in the acceptance gap; the bundle does not establish that the installed CLI actually substitutes models.**

2. **scripts/review-runner/agy.ts:208 — factually wrong — medium — Missing or unreadable step telemetry becomes “zero tools.”**

   The parser initializes an empty tool map, skips malformed JSON, ignores unfamiliar event names, and does not require any step events. A stream containing only a successful `result`, sufficient usage and the expected reply therefore yields `toolSteps: 0` and can count.

   This fails open if a CLI version changes its tool-event envelope, or step telemetry is missing while the result survives. Unknown `step_type` values are rejected, but unknown *event types* are silently ignored. The preserved session then records only the derived zero, preventing later verification of that inference.

   Validate a supported event protocol and required lifecycle records; treat malformed or missing activity telemetry as unverified and use the API fallback. Preserve enough structured provenance to audit the decision. **High confidence in the parser behavior. This is not a claim that model reply text can forge CLI events.**

3. **packages/conformance/src/registry/init.ts:214 — factually wrong — medium — The default’s no-network check stops before the role the planner selects.**

   The assertion checks egress only for `planner` and `plan-critic`. The corresponding example-policy test does the same. Neither checks the network grant attached to `builder`.

   Construction: change the builder’s egress in both shipped policy copies from `none` to `[example.com]`. The exact planning bound remains one task under `builder`, the checked planning scopes remain unchanged, and byte equality between the copies still holds. The shown grant checks cannot detect that the drafted task now has network permission.

   This is a regression-coverage gap, not an escape from a host’s existing policy: the contributor changes the future default. Assert the intended builder egress alongside the planning bound, and demonstrate that this mutation fails. **High confidence about the missing checks; whether another assertion outside this bundle rejects that edit is unknown.**

4. **scripts/review-runner/gemini.ts:444 — unclear — medium — A timeout followed by success leaves the first attempt’s possible cost out of the reported figure.**

   After a flex timeout, the runner sends a standard request. Its cost output uses only the successful response’s usage. The earlier attempt records a timeout but no usage or accounting uncertainty.

   Construction: Google processes the flex request, but its response does not arrive before the local timeout; the standard retry succeeds. If the first request is billable, the printed figure covers only the second. Local cancellation alone does not establish that the remote work was unbilled.

   Label the figure as the **final response’s estimated cost**, and report total cost as unknown when an earlier attempt may have executed. Resolve the uncertainty through the provider’s timeout/billing contract or billing evidence. This does **not** invalidate the successful review itself.

5. **packages/conformance/src/registry/init.ts:240 — factually wrong — low — Semantically unchanged YAML breaks the negative control.**

   Construction: express the same grant in block form:

   ```yaml
   planning:
     maxBuildTasks: 1
     roles: [builder]
   ```

   Removing only the `planning:` line leaves its children behind, producing an invalid or semantically different document. Quoting the key as `"planning":` instead makes the removal match nothing. Neither edit changes the intended grant, but the assertion fails.

   Remove the top-level key structurally, then serialize and reload through the production loader. The planner token-budget test has a related formatting dependency at **packages/api/test/init.test.ts:54**: harmless budget-field reordering breaks its regex. Read those values through the policy loader.

The mechanisms I assess as sound, within the shown source:

- The shipped planning grant explicitly names one task under `builder`; both new planning seats explicitly deny egress. I found no demonstrated model-controlled route around those declarations. Enforcement of graph bounds, sandbox network restrictions and spending limits is mostly outside this bundle.
- The conformance assertion genuinely checks the parsed bound and planning scopes. Its missing-grant control requires a specific refusal; missing files, startup failures and load failures throw rather than pass.
- Flex retries preserve the endpoint, payload and generation configuration. Only shedding statuses and timeouts trigger fallback; an incomplete returned response is not silently retried into success.
- Recognized CLI tool steps cause rejection, including refused calls. A discarded subscription reply is not written through `finish`; the subsequent API manifest records the attempt. I found no shown path that promotes that discarded reply into a review.
- The multi-id merge instructions explicitly require sequential processing, fresh fetches, the single-unit conditions for each id, and stopping at the first failure. I found no new list-specific bypass. These remain instructions, not an executable transaction guarantee.

None of the new principal checks is wholly tautological. Some establish less than their descriptions: **packages/conformance/src/registry/init.ts:234** proves only that the drafted estimate is higher, not that it includes *both* planning seats at the correct attempt multiplier. The CLI payload-size test likewise compares constants; it does not verify actual CLI ingestion.

I found no demonstrated TypeScript-specific privilege escape. The shown casts and injectable components do not give the stipulated attacker control of runtime code. The important failure-open boundary is telemetry interpretation, not type erasure.

The framing is appropriate when split into **shipped-default regression protection** and **review-evidence acceptance**. It would overreach to treat this configuration change as proof of the unchanged runtime’s complete enforcement. Likewise, neither token counts nor echoed markers prove complete payload delivery or substantive review: the supplied tooling instructions themselves acknowledge that limitation. A stronger claim about CLI isolation or truncation needs executable compatibility tests against the actual supported client.