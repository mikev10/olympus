# External review of R43, codex, 2026-12-07

An adversarial review of R43 (readiness installs from manifests, with granted hosts), from the committed prompt and bundle alone. What was done with each finding is in `2026-12-07-R43-readiness-install-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised too: codex-1 (a build can replace the tools later probes run; gemini-1), codex-2 (Node.js probes run after a refused install; part of gemini-1), codex-3 (preflight misses indirectly affected entries; gemini-2), codex-5 (gaps in the three assertions; gemini-3 and gemini-4). Raised by codex alone: codex-4 (partial discovery in preflight), codex-6 (a failed teardown reads as an empty log).
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R43-readiness-install-review-bundle.txt`, SHA-256 `b0ba96eca29dba8843c5a577274193660fea91bf0331a3dcd5402a3e1158297a`, base `55a9464` (`reviewed/R83`), head `54a6617` (the unit branch as shipped, with v2 merged in). It held the commit list, the diff of the range, and the source of every changed file in 20 sections; it excluded `docs/reviews/` and lockfiles. The range also carries v2 commits merged into the branch, among them the preflight tooling change #360, which is not this unit's work. Prompt: `2026-12-07-R43-readiness-install-review-prompt.txt`.
- **Prior context and lookups:** it stated it had no prior project context, performed no external lookups, and executed no tests. That is a self-report and cannot be independently verified.
- **Coverage, and any gap:** the reply does not number its answers to the prompt's seven items. Items 1, 2, 3 and 5 are answered through the six findings; item 4 (language escape hatches) with "none found reachable from committed files"; item 6 (sound mechanisms) with a list; item 7 (the framing) with a closing paragraph that accepts it and names what it cannot establish. None was left empty.
- **Citations:** line numbers refer to positions in the bundle, not the repository. They are hints, and every finding was located by its construct.

BASE: reviewed/R83  
HEAD: 54a6617  
scripts/test/local-check.test.ts  
5425aa211bb24684645592fc7f96e62e

I had no prior project context and performed no external lookups. This review uses the supplied bundle. No tests were executed; local command execution was blocked.

1. **packages/readiness/src/scan.ts:169, 376 — factually wrong — medium — A build can replace the installed tools that later probes trust.**

   Dependency trees are removed once, at line 157. Subsequent containers mount the same scan directory writable. A committed build script can overwrite `node_modules/.bin/eslint`, `prettier`, and `tsc` with executable scripts that exit zero. The later probes then judge repository-written replacements, rather than the tools the isolated install produced. Fresh containers do not restore the mounted files.

   This construction does not require forging a test-runner report. It also works after a successful, correctly isolated install.

   **Resolution:** Run independent probes over separate copies of the verified installed snapshot, or prevent repository execution from modifying the dependencies that subsequent probes use.

   Confidence is high about the scan behavior. The bundle does not show the runtime’s check call sites, so I cannot establish whether the runtime independently has the same exposure. Nor does the supplied code establish that these style probes raise the ceiling.

2. **packages/readiness/src/scan.ts:160–174 — factually wrong — medium — Node probes can report support after installation was refused.**

   The Python build checks `installed.outcome`; the Node branch does not. Commit a manifest and lockfile that fail installation, together with a dependency-free build script that exits zero. `build.install` is refused, but `build.clean` can still be supported. That script can also create the replacement tools described above, allowing later probes to pass without a successful install.

   The failed install still bounds the ceiling; this is not a demonstrated ceiling bypass. It is a concrete false claim that later checks succeeded over the runtime-installed dependencies.

   **Resolution:** Gate every probe requiring the installed environment on successful installation. Record dependent checks as not run when that prerequisite fails.

3. **scripts/local-check.ts:285, 473, 494 — factually wrong — medium — Preflight can omit affected entries and still report no failure.**

   `affectedIds` searches for package names and assertion IDs in the **same source file**. It does not follow dependencies.

   Concrete cases:

   - An assertion imports a local helper; that helper imports the changed package. The assertion’s file holds its ID but not the package name, so it is excluded.
   - A changed adapter affects readiness through `@olympus-ai/readiness`. The new R43 assertion file directly names readiness and sandbox, not adapters. The textual rule does not capture that dependency.
   - A conformance-only change is explicitly excluded from automatic selection. With no IDs supplied, the script merely prints a note and can succeed.
   - When no file directly names the changed package, `naming.length === 0` returns an empty selection—even for IDs that cannot be located, despite the stated conservative fallback.

   The skill’s instruction to name indirect dependencies manually acknowledges part of this limitation; it does not make automatic selection complete.

   **Resolution:** Use explicit assertion dependencies or a transitive dependency graph, with a conservative fallback when impact cannot be established. Require an explicit selection or a broader run for conformance changes.

4. **scripts/local-check.ts:251–260 — factually wrong — medium — Partial discovery silently removes obligations.**

   `listedIds` rejects a wholly empty recognized list, but silently ignores individual tests whose names lack a recognized bracketed ID. Rename one entry’s test to omit its bracketed ID while leaving another valid entry: discovery succeeds, the renamed entry is absent from automatic selection, and `unproven(wanted, …)` cannot detect it because it never entered `wanted`.

   Thus a missing registration or naming regression can make the relevant assertion disappear from preflight rather than fail it.

   **Resolution:** Reconcile discovery against an independent inventory of expected assertions. Explicitly distinguish permitted non-entry tests from malformed entry registrations.

5. **packages/conformance/src/registry/readiness-install.ts:192, 229, 255–267 — factually wrong — medium — The three assertions leave their named properties partially untested.**

   These are substantive tests, not tautologies, but each admits a concrete surviving regression:

   - **I3, line 192:** Change removal to delete only root dependency trees. Both fixtures plant their dependency tree at the root, so the assertion still passes while nested committed trees survive. Likewise, the fixture cannot establish symlink handling. Add nested trees and supported link constructions, then verify their removal independently.
   - **I4, line 229:** Keep the empty-list refusal but append an unauthorized host whenever the list is nonempty. This assertion still passes. Even the other two assertions can pass if the added host is neither fixture’s required registry. Check the complete provisioned allowlist against the caller’s grant and exercise an unauthorized reachable destination.
   - **I5, lines 255–267:** Append a fabricated hostname to the real refused-host list on failed installs and render the detail from that enlarged list. The assertion still passes: it requires the expected host, excludes only `example.com`, and checks detail against the same possibly wrong evidence. It also accepts `indeterminate` despite its title requiring `absent`. Compare the report with an independently captured teardown log, requiring exact host membership and the intended outcome. Include multiple refusals and misleading installer output.

   Harmless changes also break these assertions: changing Node’s diagnostic formatting breaks the exact `"code: 'MODULE_NOT_FOUND'"` requirement at line 208; rewording an equivalent refusal breaks lines 235 or 262. These couple acceptance to presentation rather than enforcement.

   **Resolution:** Assert structured causes and independently observed effects. Keep separate tests for human-readable diagnostics.

6. **packages/readiness/src/scan.ts:398–405 — factually wrong — medium — A teardown failure is converted into successful evidence collection.**

   After a successful command, `destroy()` may throw. The catch preserves the successful execution and leaves `refusedHosts: []`. A subsequent judgment can therefore report `supported` even though teardown and evidence collection failed. The code does not distinguish an already-destroyed timeout sandbox from another teardown failure.

   This is a fault-handling defect, not a demonstrated way to hide an install refusal: the install uses `runInstall`, whose teardown exception propagates. The shown ordinary probes also use deny-all networking.

   **Resolution:** Preserve execution evidence, but mark the observation indeterminate when required teardown evidence cannot be obtained. Represent unavailable evidence separately from an observed empty log.

The extraction itself appears sound on the supplied paths. Planning, input sanitization, provisioning, step execution, egress recording, output validation, and placement retain their order. The API still records egress before validating installed trees and publishes its install record only after validation.

There is one observable failure-path change: **packages/api/src/install.ts:161–176** now removes the temporary build directory when `runInstall` throws during copying, teardown, egress recording, or output validation. Previously several such exceptions escaped without that cleanup. This is an improvement, but the move is not literally behavior-identical.

The following mechanisms are sound within the stated trust boundary:

- Empty registry grants refuse installation before provisioning.
- Install inputs are copied into a separate directory; the scan tree is not the install mount.
- The supplied registry list is passed directly to the trusted provider.
- Refused hosts are derived from proxy verdicts, not installer output.
- Policy loading fails closed, and registry grants participate in the report-cache key.
- Removal occurs after static inspection and secret scanning, preserving inspection of committed content before execution.

I found no concrete unauthorized-host bypass in the shown production wiring. I also found no TypeScript cast, declaration-merging, generic-erasure, or type-predicate exploit reachable solely through committed repository files. Treating trusted runtime-selected installers or providers as attacker-supplied values would change the threat model.

The framing is appropriate for installation provenance, policy enforcement, evidence integrity, and regression assertions. It cannot establish that a repository-owned build script performs a meaningful build merely because it exits zero. Installation parity and the semantic strength of repository-authored checks remain separate questions.