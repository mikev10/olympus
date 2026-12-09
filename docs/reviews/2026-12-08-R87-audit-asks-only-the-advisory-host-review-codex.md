# External review of R87, codex, 2026-12-08

The external review of R87 (the nightly audit's sandbox asks the advisory host and nothing else) by the Codex family, exactly as the runner wrote it beneath this header. Each finding is verified and decided in `2026-12-08-R87-audit-asks-only-the-advisory-host-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (a refused run cannot see what a tool asks after an answer) was raised by Gemini too, in gemini-2. codex-5 (the image check's tool list against what its title claimed) was raised by Gemini too, in gemini-5. codex-3 shares its remark on the overridden entrypoint with gemini-5 and is otherwise alone. codex-2 and codex-4 were raised by Codex alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R87-audit-asks-only-the-advisory-host-review-bundle.txt`, SHA-256 `abbeaf1c5f491d6ab6e18c400401d8928a1b2c2c0a026ab94839b3f7f13dea9a` (the manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `07dd624` (the unit branch after `v2` was merged in and the unit marked done). It held the changeset and the ten changed files under `packages/`, new files in full and modified files as function-context diffs. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-08-R87-audit-asks-only-the-advisory-host-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no external lookups, and that a workspace-listing attempt was blocked and no tests were run. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 4, 6 and 7 were answered. Item 2 (tautological checks) was answered only for the hash comparison, which it called not tautological. Item 5 (configuration satisfied without doing what it appears to do) was not answered under that heading. It also said the uv and pip auditor definitions and parsers were not in the bundle, so it reached no conclusion about them: they are unchanged files and the bundle carries changes only.
- **Citations:** line numbers refer to positions in the bundle's diffs and files, not to the repository. Each was treated as a hint, and the construct it names was opened instead.

---

BASE: reviewed/R97  
HEAD: 07dd624  
packages/conformance/src/registry/scanning.ts  
a3f69a73821611908bfa57f8c0010a07

I had no prior project context and performed no external lookups. This review uses the complete inline bundle. A workspace-listing attempt was blocked; no tests were run.

1. **packages/conformance/src/registry/audit-egress.ts:41 — factually wrong — medium — Refusing every connection cannot establish what happens after a successful request.**

   A realistic npm auditor update could add a version check **after a successful audit response**, while leaving its failure behavior unchanged. The refused fixture still makes its two advisory attempts, prints the expected failure, and passes. A production run then makes an additional connection to the same host that is not an advisory request.

   This directly defeats the assertion’s “asks only the advisory request” claim. It does **not**, by itself, demonstrate a falsely clean runtime result: that additionally requires a valid-looking clean report without an advisory answer.

   Resolve this with successful-path coverage and independent evidence of which requests the tool makes. Connection counts alone cannot distinguish request purposes, including when requests share a TLS connection. Confidence: high.

2. **packages/conformance/src/registry/audit-egress.ts:40 — factually wrong — medium — Removing an auditor removes its obligation from the new assertion.**

   The assertion iterates `AUDITORS`, the collection under test. Removing the uv or pip auditor means that auditor is never exercised; an empty collection makes this assertion return successfully without provisioning anything. The independently written `ATTEMPTS` table does not prevent this because its keys are never compared with the actual collection.

   Resolve this by requiring exactly the four expected stacks, without duplicates, before running the cases. Other assertions might catch a deletion, but this assertion itself fails open on missing coverage. Confidence: high.

3. **packages/conformance/src/registry/audit-egress.ts:80 — unclear — medium — The binary comparison measures a separate execution context, not necessarily the nightly executable.**

   The probe overrides the entrypoint with `sh`, uses the image’s default execution context, and hashes the executable its own `command -v pnpm` resolves. It does not reproduce the nightly user, workspace, or execution environment.

   A concrete regression pattern is an image containing two pnpm installations, followed by a nightly `PATH` change selecting the second. The probe can continue hashing the first. The changed scripted assertion checks `PNPM_CONFIG_FETCH_RETRIES` and excludes two environment-variable families; it does not constrain `PATH`. If the second pnpm has the same refused-request behavior, the connection assertion also passes.

   Whether a suitable published image exists is unverified; this is a demonstrated gap in the check, not a demonstrated bypass of the current digest. Resolve it by checking the executable selected in the actual sandbox context and making that executable’s absolute path the audit invocation. Confidence: high about the gap, conditional about its present exploitability.

4. **packages/conformance/src/registry/pnpm-install.ts:201 — factually wrong — medium — Docker lifecycle operations lack their own deadlines and can outlive the assertion.**

   `docker volume create` has no timeout. Neither does the cleanup at line 209. A stalled Docker daemon can therefore leave either operation pending. The assertion-level timeout is not evidence that these subprocesses are terminated; its implementation is absent from the bundle.

   Additionally, cleanup errors are swallowed. A timed-out attached `docker run` can leave its container running, making volume removal fail and leaving resources behind. Repeated failures can turn this into machine-dependent conformance failures.

   Give every Docker operation a deadline, name containers so timeout cleanup can explicitly remove them, and surface cleanup failures. Confidence: high about the missing subprocess deadlines; whether the outer runner prevents a suite hang requires checking that runner.

5. **packages/conformance/src/registry/audit-egress.ts:86 — a tradeoff I would have made differently — low — The forbidden-tool list rejects harmless images without proving the advertised property.**

   An otherwise equivalent image containing an unused `node` executable fails. Conversely, absence of `node`, `npm`, and `corepack` does not establish “no way to fetch a pnpm”: a native executable can implement downloading itself.

   The byte comparison is useful evidence of identity. The executable blacklist is neither necessary nor sufficient for absence of extra requests. Retain it only as an explicitly narrower packaging requirement, and test network behavior separately. Confidence: high.

The runtime mechanisms I can assess as sound are the policy-host equality check, the explicit single-host sandbox allowlist, and the requirement for both an accepted report and a recorded allowed connection. Provisioning and execution exceptions produce refusals; a missing proxy contact rejects an otherwise accepted report. With the trusted provider stipulated in the question, these are substantive controls. The pnpm hash comparison also genuinely detects different bytes at the two paths it measures; it is not tautological.

For the four auditors, the supplied source supports these narrower conclusions:

- **npm:** `.npmrc` is not among the copied files. The explicit notifier flag removes the identified notifier behavior. I found no source-demonstrated workspace construction producing a falsely clean result.
- **pnpm:** the manifest is copied, and workspace settings pass through `installInput`. Its implementation and retained-key policy are absent, so I cannot establish which tool-selection or audit settings survive. The parser rejects the shown empty-advisory/nonzero-count case.
- **uv and pip:** their auditor definitions and parsers are not included. The fixture exports and refused-attempt counts do not establish how either handles attacker-controlled input or partial advisory failures.

There is no demonstrated language-specific bypass here under the stated trust boundary. The proxy wrapper’s cast and `unknown` value do not give repository files control over runtime objects. Treating arbitrary runtime JavaScript replacement as an attack would exceed that boundary.

The framing is appropriate, but two properties need separating: **“no non-advisory traffic”** and **“every accepted report required an advisory answer.”** The new refused-run assertion proves neither universally. I would specifically require mutation cases for successful-path extra requests, missing auditors, altered executable selection, and accepted-looking output after advisory failure. The bundle does not justify claiming a concrete current falsely clean audit exploit.