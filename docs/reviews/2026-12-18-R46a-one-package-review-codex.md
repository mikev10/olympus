# External review of R46a, codex, 2026-12-18

The external review of R46a (one package that can be published, and the
workflow that publishes it), from the Codex family. The triage of this review
and the Gemini family's is `2026-12-18-R46a-one-package-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under
  a read-only sandbox, with recorded approval policy `never`, in an empty
  scratch working directory and a scratch config home holding only
  `auth.json`, with an environment of `CODEX_HOME` alone; the pre-run listing
  of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 pairs with gemini-5; codex-2 with
  gemini-2; codex-3 with gemini-1; codex-5 with gemini-7. Raised by codex
  alone: codex-4, codex-6, codex-7.
- **Date:** 2026-12-18
- **Bundle:** `2026-12-18-R46a-one-package-review-bundle.txt`, SHA-256
  `8978d9ca193eeefb187d38665456e8f1be508abde091ac442385face488b875a` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `31144ec0` (the unit branch after v2 was merged into it). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`,
  and not `pnpm-lock.yaml`: new files whole, modified files as
  function-context diffs. The range also carries what merged to `v2` since
  that tag. Prompt: `2026-12-18-R46a-one-package-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context, that it consulted npm's official documentation for packaging and
  lifecycle behaviour, and that it did not search for the project or its
  author. A self-report, not independently verifiable.
- **Coverage, and any gap:** all seven numbered items of the prompt were
  answered, item 7 (whether the framing was right) among them. None came
  back empty.
- **Citations:** line numbers are positions in the bundle's diffs and files,
  not located in the repository. The triage found each construct by name.

---

BASE: reviewed/R116  
HEAD: 31144ec0  
scripts/test/release-pack.test.ts  
c351b8eafee9713203e08930443821bb

I had no prior project context. I reviewed the supplied text and consulted official npm documentation for packaging and lifecycle behavior; I did not search for the project or author. Execution was unavailable, so these are source findings, not reproduced results.

1. **`scripts/release-pack.ts:151`, `scripts/local-release.ts:35` — factually wrong — high — Exact direct dependencies do not pin the installed dependency tree.**

   Construct a carried package with dependency `a: "1.0.0"`, where that published version declares `b: "^2.0.0"`. The repository lockfile can contain `b@2.0.0`, while a customer subsequently installs `b@2.1.0`. Every shown manifest check passes. The same route permits dependency lifecycle scripts or transitive workspace-scoped dependencies; the root manifest validator never examines them.

   The install assertion does not compare the resolved tree against the repository lockfile. Its top-level scope-directory check also cannot establish that no forbidden package exists deeper in the tree. Registry signatures establish authenticity, not agreement with this repository’s pins.

   **Resolve:** Carry and verify the complete dependency closure, or generate and validate a publishable shrinkwrap against the reviewed lockfile, including integrity and lifecycle policy. npm distinguishes publishable shrinkwrap from ordinary lockfiles. [npm documentation](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)

2. **`scripts/release-pack.ts:90`, `scripts/release-pack.ts:137` — factually wrong — high — Absence of `scripts` does not prevent an install lifecycle command.**

   Add a root `binding.gyp` to the CLI package and set its packed `main` to `./binding.gyp`, leaving both executable entries unchanged. The retained `main` field makes npm include that file despite `files: ['dist']`. Both file inventories agree, and the manifest contains no `scripts`.

   npm nevertheless supplies an implicit `node-gyp rebuild` install command. A GYP action can execute during that build. The manifest refusal fixtures and tooling tests do not cover this; a successful action need not disturb the installed-host smoke test.

   **Resolve:** Reject root `binding.gyp` in the final artifact, or explicitly enforce and test disabling implicit native builds. Check install behavior, not only the `scripts` key. [npm lifecycle defaults](https://docs.npmjs.com/cli/v11/using-npm/scripts/), [mandatory packed files](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)

3. **`.github/workflows/release.yml:50`, `.github/workflows/release.yml:65` — unclear — high — The ancestry check is inside the workflow selected by the potentially unmerged tag.**

   A tag pusher can target a commit containing a modified `release.yml` that omits the ancestry and CI checks and publishes another artifact. The workflow still has the expected filename and requests the `npm` environment.

   **This is conditional:** the attacker cannot approve that environment under the stated model. An independent restriction or an approver who verifies the commit can stop it. The source does not establish that boundary; filename, environment name, and provenance alone do not establish reviewed ancestry.

   **Resolve:** Make authorization depend on a trusted workflow/ref and independently enforce the candidate’s ancestry before granting publishing authority. Inspect the actual environment restrictions, approval procedure, and trusted-publisher configuration to determine whether this construction is blocked. Do not describe the tag-controlled shell check itself as that boundary.

4. **`scripts/release-pack.ts:238`, `scripts/release-pack.ts:261` — factually wrong — medium — Version validation precedes code that can change the packed version.**

   Start with every manifest at `5.0.0` and tag `v5.0.0`. A CLI `prepack` hook rewrites its version to `5.0.1`. The tag check has already succeeded. Packing reads the rewritten manifest, and the final validator accepts any version matching `EXACT`; it never compares it with the validated tag.

   Consequently, publishing can succeed at `5.0.1` while the workflow outputs and subsequent registry installation still request `5.0.0`. The installed-host assertion does not check the packed version, and the tooling tests do not exercise this sequence.

   **Resolve:** Pass the validated version into packing and require every packed manifest and the final read-back manifest to equal it immediately before publication.

5. **`scripts/release-pack.ts:265`, `packages/conformance/src/registry/release.ts:258`, `scripts/test/release-pack.test.ts:80` — factually wrong — medium — The expected inventory starts after omissions have already happened.**

   Remove `setup` or an unused rubric from the API package’s `files` list. The first `pnpm pack` omits it; therefore it never enters `staged`, and the final inventory comparison passes.

   The installed-host assertion exercises startup, `outcomes`, an unknown-run response, and help. It supplies roles and policy from the checkout. It does not establish that shipped setup assets or the resources needed for a real run exist. The manifest assertion and tooling tests remain green.

   Similarly, `releasedPackages()` defines membership by the presence of `scripts.build`; the tooling test checks only the resulting **unscoped** names. It supplies no independent expected inventory of carried packages. Missing packages referenced by dependencies are caught, but other enumeration shrinkage is not inherently refused.

   **Resolve:** Assert an independently specified package/resource inventory and exercise the installed setup/default-resource path. Test omission before initial packing, not merely omission during final repacking.

6. **`scripts/release-pack.ts:279` — factually wrong — medium — File-name equality does not establish artifact equality.**

   Change the final packing step so it rewrites an existing JavaScript file without changing its pathname. Both `lost` and `added` remain empty. Only `package.json` receives a content comparison.

   A modified command or resource outside the smoke test’s exercised behavior can therefore survive every shown assertion. This check genuinely detects additions and deletions during the final pack; it does not detect replacement of staged bytes.

   **Resolve:** Compare file contents, file kinds, link targets where permitted, and relevant executable permissions between staging and extraction. Add a mutation test that replaces an existing file while retaining its name.

7. **`packages/conformance/src/registry/release.ts:221`, `scripts/test/release-pack.test.ts:37` — a tradeoff I would have made differently — low — Several assertions bind security outcomes to incidental wording.**

   A harmless rewording of a manifest refusal makes both the registry assertion’s `stderr.includes(says)` and tooling tests’ message regexes fail despite unchanged rejection behavior. Likewise, changing the host’s refusal presentation can fail the packaged test even when it still refuses startup and names every required setting.

   These tests are not tautologies, but they conflate stable behavioral requirements with prose. That creates pressure to weaken them during unrelated maintenance.

   **Resolve:** Assert stable error identifiers plus relevant structured details; retain exact text checks only for deliberately specified CLI output contracts. I cannot establish a cleanup hang from this bundle because the unchanged `run` and `stop` helper implementations are not shown.

The mechanisms I assess as sound within their narrower boundaries are:

- The root manifest validator rejects the illustrated direct workspace dependencies, aliases, ranges, alternate dependency fields, and explicit scripts. Its positive control prevents an always-failing checker from passing the refusal suite.
- Dependency-version conflicts and references to absent carried workspace packages are explicitly refused.
- Final repacking compares path sets in both directions and compares manifest contents.
- The shown workflow’s CI-result expression refuses missing, pending, or unsuccessful matching checks. However, matching a check’s display name and app is weaker than identifying the intended workflow.
- The install drive actually launches installed executable shims as separate processes. Its limited requests do not prove that all CLI operations remain clients of the service.

I found no wholly tautological new test and no demonstrated TypeScript cast, augmentation, or generic-erasure bypass of these controls. The casts shown do not themselves authorize publication; arbitrary hostile code already executing in the build is the more consequential boundary.

The adversarial framing is appropriate for tag authorization and package-install inputs. For reviewed build scripts and assertions, the useful additional question is: **which facts are independently anchored outside the candidate build, and which are merely the build’s own claims?** These checks provide useful regression coverage, but they cannot make arbitrary reviewed build code an independent authority for its own provenance or completeness.