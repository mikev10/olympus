# External review of R83, codex, 2026-12-06

A review of R83 (a security scan that read part of the tree is refused) and of
the two changes that rode in its commit range. Each finding is verified and
answered in `2026-12-06-R83-partial-scan-refused-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded approval
  policy `never`, in an empty scratch working directory and a scratch config
  home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The
  pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised codex-1 (its 1, 2 and 7), codex-2
  (its 5), codex-3 (its 6) and codex-4 (the first part of its 4). The
  unnumbered note on the reserved directory name was raised by codex alone.
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R83-partial-scan-refused-review-bundle.txt`, SHA-256
  `7b15835eb9ae0ebf081edf75c48306c5e58db8b5c99c2dd11e3ca3531d33702f`, base
  `82fff79` (`reviewed/R45`), head `dc210a1` (the unit as shipped, with `v2`
  merged in). It held every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-06-R83-partial-scan-refused-review-prompt.txt`.
- **Prior context and lookups:** it reported no prior context and no external
  lookups, and that a local directory listing was blocked. A self-report, not
  independently verifiable.
- **Coverage, and any gap:** items 1, 2, 4, 6 and 7 were answered, and the
  workflow and documentation questions. Item 3 (fails open) got one remark
  with no finding, and item 5 (configuration satisfied without effect) is
  answered only through findings 1 and 2.
- **Citations:** line numbers are positions in the bundle, treated as hints.
  Each finding was located by the function or declaration it describes.

---

BASE: reviewed/R45  
HEAD: dc210a1  
packages/conformance/src/registry/scan-reach.ts  
728efc9154cb1f78d74581437895388d

I had no prior project context and performed no external lookups. I reviewed the bundle supplied in the prompt. A local directory-listing attempt was blocked; I did not execute tests or independently verify the file’s SHA-256.

1. **`.github/workflows/benchmark-model.yml:102` — factually wrong — high — The PR controls the code enforcing its spending cap and receiving the key.**

   `model-part` checks out the PR’s code, installs it, and executes its Vitest configuration with `ANTHROPIC_API_KEY`. A same-repository PR can change that configuration or imported benchmark code to call the API directly, disregard `BENCHMARK_CAP_USD`, or transmit the key. Keeping `BENCHMARK_ITEMS` in a comment satisfies the preliminary `grep`; it establishes neither selector support nor enforcement.

   The label therefore authorizes execution of PR-controlled code with an unrestricted credential, rather than enforcing a $3 capability. The timeout does not bound spending.

   **Resolve:** Execute trusted benchmark infrastructure from a trusted revision, consume the PR’s selectors strictly as data, and enforce the aggregate cap through a trusted metering service that retains the credential. Bind authorization to the exact PR revision and selector contents being run. The supplied condition checks the event label, but contains no such content binding.

2. **`packages/adapters/src/security.ts:297` — factually wrong — medium — Lowercase, single-depth seeds do not establish the advertised extension coverage.**

   A gitleaks configuration extending defaults with this global allowlist passes every seeded proof:

   ```toml
   [allowlist]
   paths = ['''\.(TS|PY)$''']
   ```

   A task can place a credential in `src/credentials.TS`. `filesWith` explicitly counts that extension as source, but no gitleaks seed has that extension’s case. All lowercase seeds are reported while the task’s file is excluded.

   Another construction is `^[^/]+\.py$`: it excludes root Python files while sparing the root `.txt` seed and every nested `.py` seed. Neither construction is the excluded attack of allowing everything except the known proof paths.

   **Resolve:** Test the relevant path classes independently, including case and root placement. More generally, describe this mechanism as detecting specified exclusion patterns; a finite set of proof files cannot establish arbitrary path coverage. Exact coverage needs trustworthy scanner enumeration or an equivalent per-file mechanism.

3. **`packages/conformance/src/registry/scan-coverage.ts:112` — factually wrong — medium — Extension completeness is checked against the same mutable enumeration that generates the proofs.**

   The assertion obtains `NODE_SOURCE` and `PYTHON_SOURCE` from production code, derives its test cases from them, and checks proof membership against those same values.

   Delete `.jsx` from `NODE_SOURCE`. Production stops requiring Semgrep coverage of `.jsx` files and stops seeding a gitleaks `.jsx` proof. The assertion simultaneously stops testing that extension. None of the three R83 assertions has a fixed `.jsx` fixture, so this mutation leaves their expectations satisfied while admitting a newly partial scan.

   The equality in `packages/adapters/test/stack-source.test.ts:53` has the same limitation: its expected proof list repeats the production construction using production constants. It tests consistency, not completeness.

   **Resolve:** Maintain an independent, explicit supported-extension contract in tests and exercise every extension with positive and negative scanner cases. Include a mutation check demonstrating that deleting each extension fails an assertion.

4. **`packages/api/src/scan.ts:129` — unclear — medium — The manifest-derived definition leaves newly introduced, undeclared languages outside coverage.**

   Start with a Node-only base. At `verify`, add `services/task.py` without adding a Python manifest. Node rules can scan every enumerated JavaScript/TypeScript file, omit the Python file, and satisfy `unableToFind`. Python code does not need a requirements file or `pyproject.toml` to execute.

   This satisfies the prompt’s narrow definition of source, but conflicts with the broader framing that an unsupported stack or shrunken enumeration must refuse. Unioning base and changed manifests prevents removing an existing declaration; it does not prevent introducing executable code without one.

   **Resolve:** Clarify the promised property. If all supported-language source must be covered, recognize known source extensions independently of manifests and refuse newly introduced unsupported languages. Add a verify fixture introducing Python without a manifest. If manifest-declared source is intentionally the complete boundary, explicitly acknowledge this limitation rather than claiming every source file is covered.

The following mechanisms are sound within their stated boundaries:

- `packages/api/src/scan.ts:183–193` requires every independently enumerated source path to appear in the scanner report. It does not accept merely one scanned file, and a missing scanned list refuses.
- The base-plus-copy stack union preserves base-declared languages when a task deletes their manifests, while permitting new declarations to expand coverage.
- `proofClash` and exclusive proof writes prevent overwriting task files at reserved proof locations. Filtering findings at those locations is justified by that reservation.
- The conformance cases execute real scanners, check specific refusal reasons, and include successful controls. They are not globally tautological, although their extension-completeness check is circular.

A harmless repository containing a root `runtime-scan-proof` directory is deliberately refused before scanning (`packages/api/src/scan.ts:139`). I assess that as **a tradeoff I would have made differently — low**, not an accidental coverage failure: a runtime-owned staging namespace could avoid reserving a legitimate repository name.

I found no demonstrated TypeScript escape hatch available to either stated scan adversary. Casts in trusted test infrastructure do not give a task control over runtime scanner objects. Likewise, `scanTree` returning `ok: true` with `findings: null` is not, by itself, proof of a clean-scan bypass; the consuming status logic is not shown here.

For `.env.example` and the README merge-token/trial-branch edits, I found no concrete contradiction in the supplied code. The integration implementation is absent, so the claimed approval and head checks remain unverified rather than established.

The adversarial framing is appropriate, with two qualifications: Semgrep’s guarantee depends on an independently complete source inventory, and gitleaks’ seeds establish sampled detection capability rather than universal path coverage. Neither mechanism establishes rule quality, which is correctly outside this review.