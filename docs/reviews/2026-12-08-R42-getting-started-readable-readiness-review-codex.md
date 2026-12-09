# External review of R42, codex, 2026-12-08

The review of R42, getting-started docs and readable readiness, by the Codex family, as the runner wrote
it. The header above the rule is the only text added. The verdict on each finding is in
`2026-12-08-R42-getting-started-readable-readiness-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with
  recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding
  only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the
  manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised the same mechanism as codex-1 (gemini-1), codex-3 (gemini-2),
  codex-4 (gemini-3), codex-5 (part of gemini-5), codex-6 (gemini-9), codex-7 (part of gemini-4), and
  codex-8 (part of gemini-5). codex-2 was raised by codex alone. Its closing paragraph names the
  unsanitized task id that gemini-6 raises as a finding.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R42-getting-started-readable-readiness-review-bundle.txt`, SHA-256 `827183a42851d1b91fd8816bea9309c3db1c7ef393254771ed49a1eeacd2e3f1` (the
  manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `ba7fcc9` (the unit's tip when the
  bundle was built, before the review files were committed). It held 20 files: every new file in full and
  every modified file as a diff showing each changed function whole. `docs/decisions/`, `docs/reviews/`,
  `docs/plan/`, and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-08-R42-getting-started-readable-readiness-review-prompt.txt`.
- **Prior context and lookups:** it stated it had no prior project context, performed no lookups, and
  executed no tests. That is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 5, 6, and 7 were answered. Item 4, language escape hatches,
  was answered in one line under the sound mechanisms, reporting none found. Item 2, tautological checks,
  was answered only through the test-gap findings; no check was called tautological outright.
- **Citations:** line numbers refer to positions in the bundle, not the repository. Each was treated as a
  hint to the construct it describes, and the construct was read.

---

BASE: reviewed/R97  
HEAD: ba7fcc9  
packages/readiness/test/derive.test.ts  
4845460653281a4f66683aa7ed43d628

I have no prior project context. I performed no lookups and reviewed only the supplied bundle. I did not execute tests.

1. **`packages/cli/src/cli.ts:511` — factually wrong — medium — A matching commit is enough to print a contradictory summary.**

   Send a summary with the report’s commit, `level: 2`, `heldBy: {kind: 'scan-limit'}`, and empty gap/advisory lists, followed by an L0 report. The client prints L2 and “every probe … is supported,” exits successfully, and hides the contradictory report. The new test in `packages/cli/test/readiness-summary.test.ts:65` actually exercises this construction and expects the misleading output.

   Conversely, a same-commit summary can invent a gap, change its recorded detail into a purported fix, or omit additional gaps while retaining one gap at the required level. The validator checks shapes and some internal relationships, not correspondence with the report.

   This is a **host-response consistency defect**, not a demonstrated repository-controlled attack against the trusted host. Resolve it by checking the summary against the accompanying report and falling back on disagreement. That comparison need not move admission decisions into the client.

2. **`README.md:587` — factually wrong — medium — Completing readiness does not establish that installation and the suite worked.**

   The added sentence says setup “has shown that … the repository installs and its suite runs there.” But a report containing an absent installation probe is deliberately printed successfully: `packages/cli/test/readiness-summary.test.ts:38` expects exit code zero for precisely that summary. Readiness reports repository limitations; successful delivery of that report is not successful installation.

   An operator can therefore follow the documented sequence, receive a successful readiness command with installation gaps, and reach prose asserting those checks succeeded.

   Resolve this by making the statement conditional on the relevant probe outcomes and telling the operator to inspect the gaps. The blanket model-key claim also needs qualification for the unchecked endpoint-key case already documented immediately before this section.

3. **`packages/conformance/src/registry/readable-first-run.ts:127` — factually wrong — medium — The starting-model assertion does not verify the starting tier or exact model.**

   A realistic regression replacing `tierFor(...)` with a fixed tier can leave this entry passing: it checks the drafter’s and critic’s **family**, then merely requires three slash-separated components for every model. Wrong model names within those families pass. Builder and reviewer identities can also be exchanged without these checks noticing.

   The CLI comparison uses the same returned value as its expectation. That correctly tests forwarding, but provides no independent evidence that the value names the model execution would select.

   A harmless change from “starts on” to “starting model,” or equivalent changes to task-line punctuation, fails the exact-string check.

   Resolve this with distinct, tier-sensitive driver identities for every seat and independent expected identities, ideally compared with the first execution request. Retain a separate formatting check whose expectations distinguish semantic requirements from wording.

4. **`packages/conformance/src/registry/readable-first-run.ts:60` — factually wrong — medium — The readiness assertion samples two ceiling-bearing gaps, rather than establishing its general claim.**

   A regression that drops another probe from the summary, suppresses missing results, or handles duplicate supported/failed results incorrectly can leave this entry passing. Its fixtures contain every probe and exercise only installation and coverage as ceiling-bearing failures. It also never presents a contradictory host summary.

   A harmless rewrite of “to reach L1, fix:” or a different readable ordering fails its literal-line and ordering checks.

   Resolve this by varying every ceiling-bearing probe independently, including missing and duplicate results, and testing summary/report disagreement separately. Assert grouping and recorded content independently of exact prose. The additional readiness unit tests improve coverage, but do not make this registry entry itself observe those cases.

5. **`packages/conformance/src/registry/readable-first-run.ts:99` — factually wrong — medium — The terminal assertion covers one payload and stdout only.**

   Removing OSC handling for the `ESC \` terminator can leave this entry passing: its sole OSC example ends with BEL. Removing sanitization from other interpolated fields likewise passes because those fields contain ordinary fixture strings. It does not inspect stderr.

   A harmless change that visibly quotes repository output—for example, prefixing continuation lines with `|`—fails its exact expected lines, despite strengthening provenance.

   Resolve this with a payload matrix covering every supported terminator, malformed sequences, and every output sink. Test retained content separately from the chosen quoting format. The separate CLI unit test covers an additional OSC terminator, but the registry entry’s claimed coverage remains narrower than its title.

6. **`packages/api/test/readme.test.ts:59` — factually wrong — medium — A PowerShell block can satisfy the test without translating the command.**

   Replace the PowerShell readiness command with `Write-Output "ready"`. It remains adjacent, has the right tag, and contains none of the forbidden patterns. All these tests pass although the documented command no longer performs readiness. Likewise, relabeling a problematic block `text` removes it from shell checks.

   Harmless changes can fail: wrapping “In PowerShell:” into two prose lines violates the adjacency rule; using a valid PowerShell home-relative path triggers the `~/` blacklist. Reformatting the model table can also break the parser without changing its meaning.

   An unclosed final fence is silently omitted by `fencedBlocks`, so its contents receive no checks. Empty filtered collections also make several checks vacuous.

   Resolve this by checking command/argument equivalence after placeholder substitution, rejecting unclosed fences, and separating a narrow style lint from executable shell compatibility claims. The model-table test does meaningfully compare the displayed names with driver resolution.

7. **`README.md:267` — factually wrong — medium — The branch-rule sentence exceeds the included experiment.**

   “Creating the run branch is governed by the rules whose pattern matches `factory/<run-id>`, **and by no other**” is stronger than the record supports. `docs/proof/r42/github-answers.md:37` explicitly excludes classic protection rules, bypass lists, organization-owned repositories, and merging under base-branch rules.

   The experiment establishes that, in its particular ruleset configuration, the protected default branch did not prevent creating an unmatched branch, while a matching creation restriction did prevent creation. It does not establish the universal exclusion.

   Similarly, `README.md:285` generalizes from one ordinary `.github/olympus-probe.txt` addition to “changing any other file under `.github/`.” The record contains no exhaustive measurement of that claim. The token’s reach to every unprotected branch is not directly measured either: the script never updates `main`.

   Resolve this by narrowing the wording to the measured cases or supplying additional authoritative evidence. This is an evidentiary overclaim; the bundle alone does not establish that every broader sentence is operationally false.

8. **`packages/cli/src/cli.ts:457` — unclear — low — Unicode formatting controls survive `printable`.**

   The final filter removes Unicode `Cc`, but directional overrides and isolates such as U+202E and U+2066 are `Cf`. A repository can put those characters in probe details and have them reach the terminal unchanged. On a renderer applying bidirectional layout, they can alter the visual ordering of the purported diagnostic or fix.

   Confidence is high about preservation, but terminal-dependent about the visual effect; I would test the supported terminal/rendering environments before asserting a specific spoof. Resolve it by visibly escaping directional formatting characters and marking repository-derived lines explicitly.

   I did **not** find a demonstrated surviving ESC-based terminal command in this sanitizer. Ordinary multiline details receive continuation indentation, which is a useful existing defense against impersonating top-level runtime lines.

The following mechanisms look sound within the supplied trust boundary:

- `packages/readiness/src/summary.ts:43` uses the runtime’s probe catalog, treats missing results as gaps, and retains a failing result even if another result for that probe is supported. Repository detail text does not select the level or probe identity. Exact agreement with the derivation’s lists cannot be independently established because their definitions are absent.
- `packages/api/src/run.ts:911` resolves model identity through policy scope, initial attempt state, and the seated driver. The wrapper preserves existing amounts and adds a field. No repository-controlled driver or policy substitution is available under the stated assumptions.
- Unreadable or absent summaries fall back to the report with an explicit notice. Missing security results produce failure. These are useful fail-closed paths, notwithstanding the incomplete summary consistency check.
- The TypeScript casts shown here are not themselves an attacker capability. JSON assertions do not validate data, but the summary parser performs actual checks. I found no demonstrated declaration-merging, augmentation, or generic-erasure exploit under the supplied attacker model.

The adversarial framing is appropriate for repository-derived terminal text. It should remain separate from host inconsistency, documentation evidence, and regression-test quality. In particular, the bundle does not show graph identifier validation, so although `taskLine` interpolates task names without sanitization, I cannot establish that a workspace-controlled newline or escape-bearing task identifier reaches it. That validation path is the next source I would inspect; claiming a concrete workspace-to-model spoof from this bundle alone would overstate the evidence.