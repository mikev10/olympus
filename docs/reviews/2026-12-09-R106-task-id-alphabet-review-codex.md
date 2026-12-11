# External review of R106, codex, 2026-12-09

The Codex family's review of R106 (a task's id and role are held to an
alphabet at admission), from the bundle named below. What was done with each
finding is in `2026-12-09-R106-task-id-alphabet-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a
  read-only sandbox, with recorded approval policy `never`, in an empty scratch
  working directory and a scratch config home holding only `auth.json`, with an
  environment of `CODEX_HOME` alone. The pre-run listing of both is the
  manifest's `cleanRoom`.
- **Cross-family agreement:** codex-3 (a device-name refusal quotes the id) was
  raised by gemini-3 too, and codex-4 (the planner text check is held to exact
  wording) by gemini-2. codex-1 and codex-2 were raised by this family alone.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R106-task-id-alphabet-review-bundle.txt`, SHA-256
  `256c7eab8e84fb5ff677ce2249737d01b3f45c5de872dc486d9da9c8648eaed7`, base
  `993e979` (`reviewed/R42`), head `8af7f92` (the unit branch with R106 marked
  done). Every new file in full and every modified file as a function-context
  diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`
  excluded. The range also carried the merge-unit skill's cap change. Prompt:
  `2026-12-09-R106-task-id-alphabet-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and
  made no external lookups, and that it evaluated the alphabet expression
  against trailing line terminators. A self-report, not independently
  verifiable.
- **Coverage, and any gap:** items 1 (codex-1, codex-2), 3 and 4 (answered in
  prose: none found), 6 (sound mechanisms named) and 7 (the framing fits) were
  answered; item 2 was answered as no tautology found; item 5 was not addressed
  on its own.
- **Citations:** line numbers are positions in the bundle's new-side diff
  hunks, not the repository, and were treated as hints.

---

BASE: reviewed/R42  
HEAD: 8af7f92  
packages/conformance/src/registry/task-ids.ts  
aa42571baef3050fd06a3d3a47fb91d5

I had no prior project context and performed no external lookups. I reviewed the supplied bundle and evaluated the JavaScript alphabet expression against trailing line terminators; it rejected them. I did not run the project’s tests.

1. **packages/conformance/src/registry/task-ids.ts:150 — factually wrong — medium — The security-seat assertion can pass when the generated seat shares the review’s identity.**  
   If `securitySeatId(id)` regresses to returning `id`, `parseGraph` creates two review tasks with the same id. They consequently name the same `<id>.<iteration>` attempt directory. This assertion still passes: its expected value comes from that same helper, and `.some(...)` also matches the original review task. The unit test uses the same shared expectation with `.toContain(...)`. The other supplied R106 checks do not distinguish these duplicate review seats.

   Assert independently that the result contains exactly one original review and exactly one `${longest}.security`, with distinct case-folded ids across **all generated tasks**. This is a concrete mutation surviving the supplied R106 checks, not evidence that the current helper is defective; its implementation is absent.

2. **packages/conformance/src/registry/task-ids.ts:77 — factually wrong — medium — The combined hostile sample leaves individual control-character regressions undetected.**  
   A realistic erroneous change is adding the `m` flag to `TASK_ID` at `packages/api/src/validate.ts:640`. All supplied R106 negative samples still fail: neither line of `HOSTILE` consists solely of permitted characters. However, an otherwise valid graph with build id `"safe\nINSTRUCTIONS"` and a matching review dependency now passes the id rule. Its id reaches the prompt suffix with an injected second line. The supplied unit tests also lack an independently tested newline-bearing task id.

   Test forbidden characters separately, including LF, CR, escape and direction controls, at the beginning, middle and end of otherwise valid ids and dependencies. Add this specific multiline-regex mutation to verification.

3. **packages/api/src/validate.ts:673 — factually wrong — low — Device-name refusals quote the rejected id.**  
   An id such as `nul.example` produces a refusal containing `'nul.example'`. That contradicts the stated requirement that refusals never quote rejected text and the function’s own advertised behavior. The registry’s `quotesHostile` check only searches for its fixed hostile markers, so it does not enforce this broader requirement.

   Omit the id from this diagnostic and test non-echo behavior for device-name refusals too. This is a contract discrepancy, not a demonstrated injection: alphabet and length checks have already made this particular quoted text inert.

4. **packages/conformance/src/registry/task-ids.ts:133 — a tradeoff I would have made differently — low — Harmless planner wording changes fail the conformance assertion.**  
   Replacing “at most 64 characters” with “no more than 64 characters,” while preserving the instruction exactly, fails this assertion. Conversely, the required phrases could remain in irrelevant or contradictory prose and still satisfy it.

   Prefer a shared structured rule used to generate the planner instruction, with assertions against that rule. Otherwise treat this as a narrow wording consistency test, rather than evidence that the planner instructions express the admission rule correctly.

The current admission ordering appears sound for JSON-controlled inputs: task ids, dependencies and roles are checked before downstream diagnostics quote them; accumulated errors prevent graph construction. ASCII-only ids exclude separators, control characters and Unicode aliases. Case-folded duplicate detection and reserved-seat checks address the shown collision routes. An id ending in a dot does not by itself create a trailing-dot directory alias because the runtime appends `.<iteration>`.

Draft filtering also remains closed: even if every parser problem is filtered out, `!parsed.ok` still causes rejection. The shown assertion helpers throw on unexpected outcomes and propagate filesystem errors other than the explicitly expected `ENOENT`. I found no unconditional tautology or demonstrated exception-to-pass path in the added R106 assertions. The security-seat check above instead has a shared-oracle weakness.

The casts after validation do not offer a graph-file attacker a bypass. JSON cannot supply getters, executable type predicates, module augmentation or declaration merging. However, the bundle does not contain `isRoleId` or `securitySeatId`, so their implementations cannot be independently certified here.

The spending-cap edit is consistent: its monetary limits all say $8, and $8 ÷ $0.40 correctly gives 20 runs.

The adversarial framing fits the admission boundary. I found no demonstrated current admission bypass in the supplied implementation. The broader event-envelope and capability invariants need their own evidence; identifier validation alone cannot establish them.