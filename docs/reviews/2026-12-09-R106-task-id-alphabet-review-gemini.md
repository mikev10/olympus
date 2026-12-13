# External review of R106, gemini, 2026-12-09

The Gemini family's review of R106 (a task's id and role are held to an
alphabet at admission), from the bundle named below. What was done with each
finding is in `2026-12-09-R106-task-id-alphabet-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI,
  signed in to the maintainer's subscription, running gemini-4-neon-medium as
  an agent with no tools and every action denied, in a scratch home that was
  empty and a scratch work folder holding only the agent definition. The
  pre-run listing is the manifest's `cleanRoom`; `invocation.toolSteps` is 0
  and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's
  own stream gave, checked against the model asked for, not a name Google's API
  service reported.
- **Cross-family agreement:** gemini-3 (a device-name refusal quotes the id)
  was raised by codex-3 too, and gemini-2 (the planner text check) by codex-4.
  gemini-1, gemini-4, gemini-5 and gemini-6 were raised by this family alone.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R106-task-id-alphabet-review-bundle.txt`, SHA-256
  `256c7eab8e84fb5ff677ce2249737d01b3f45c5de872dc486d9da9c8648eaed7`, base
  `993e979` (`reviewed/R42`), head `8af7f92` (the unit branch with R106 marked
  done). Every new file in full and every modified file as a function-context
  diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`
  excluded. The range also carried the merge-unit skill's cap change. Prompt:
  `2026-12-09-R106-task-id-alphabet-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and
  made no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 (gemini-1), 2, 3 and 4 (in "Mechanisms
  Assessed as Sound": none found), 6 and 7 were answered; item 5 was not
  addressed on its own. The echo's first two values were given without their
  `BASE:` and `HEAD:` labels.
- **Citations:** line numbers are positions in the bundle's new-side diff
  hunks, not the repository, and were treated as hints.

---

reviewed/R42
8af7f92
packages/conformance/src/registry/task-ids.ts
aa42571baef3050fd06a3d3a47fb91d5

Prior context: none. Lookups performed: none (reviewed from the bundle text alone).

---

### Findings

1. **`packages/conformance/src/registry/task-ids.ts:75-85,113-139` — unclear (coverage gaps in conformance assertions) — medium**
   - Several realistic weakenings of the rule leave every `R106_I5` conformance assertion passing while breaking the property:
     - **Path separators / traversal**: `ADMISSION_REFUSES_A_TASK_ID_OUTSIDE_ITS_ALPHABET` never tests `/`, `\`, or `a/../b`. Adding `/` to `TASK_ID` (e.g., to allow namespaced ids like `ui/build`) would pass every conformance assertion while allowing `a/../../escape` to escape `<run dir>/tasks/` via `path.join`.
     - **Leading punctuation**: Only `'...'` is tested for dots. Replacing the leading-alphanumeric anchor with `!/^\.+$/` plus `/^[A-Za-z0-9._-]+$/` passes every conformance assertion while admitting `.hidden` and `-flag`.
     - **Windows device names**: Only bare lowercase `'nul'` is tested. Removing `.split('.')[0]` or making `DEVICE_NAME` case-sensitive leaves all conformance assertions green while admitting `CON`, `NUL`, `nul.part`, and `LPT9.x`.
     - **Drafted graph edge cases**: `DRAFTED_GRAPH_OUTSIDE_THE_RULES_GOES_BACK` does not test a case-variant derived review id (`Review`) or a hostile `role` (attempt 2 uses `'Builder'`, and only `requests[1]`'s retry suffix is checked, not `requests[2]`). Reverting `t.id.toLowerCase() === DERIVED_REVIEW_TASK_ID` to `===` in `parseDraftedGraph` leaves the conformance suite passing.
     - *(Some of these are covered in unit tests in `packages/api/test/task-ids.test.ts`, not in the conformance registry; resume re-validation through `parseGraph` is not asserted in either.)*
   - **Resolution**: Add `a/b`, `a\b`, `.hidden`, `-flag`, `CON`, and `nul.part` to `ADMISSION_REFUSES_A_TASK_ID_OUTSIDE_ITS_ALPHABET`; add a `Review` id case and a hostile-role case (asserting its retry suffix does not quote it) to `DRAFTED_GRAPH_OUTSIDE_THE_RULES_GOES_BACK`.

2. **`packages/conformance/src/registry/task-ids.ts:134-138` — a tradeoff I would have made differently — medium**
   - `DRAFTED_GRAPH_OUTSIDE_THE_RULES_GOES_BACK` asserts exact English substrings (`'letters, digits'`, `'at most 64 characters'`) in `planner.md`. A harmless prose edit (e.g., `"ASCII alphanumeric characters"` or `"up to 64 characters"`) breaks the conformance assertion, making weakening the assertion the easy path.
   - At the same time, the change updates three copies of `planner.md` (`packages/compiler/roles/planner.md`, `packages/api/setup/roles/planner.md`, `examples/roles/planner.md`), but the assertion only checks `DEFAULT_ROLES_DIRECTORY` (`packages/compiler/roles/planner.md`), leaving the other two copies free to drift.
   - **Resolution**: Remove the prose-substring check from the I5 runtime assertion, or replace it with a parity check ensuring the three `planner.md` copies stay identical if keeping them in sync is the real invariant.

3. **`packages/api/src/validate.ts:673` — factually wrong — low**
   - `taskIdFault`'s JSDoc (`packages/api/src/validate.ts:665`) says *"in words that never quote it"* and `.changeset/r106-task-id-alphabet.md:8` says *"the refusal never quotes the text it refused"*. Line 673 quotes `id`: `` `'${id}' begins with a name native Windows keeps for a device...` ``.
   - This is not an injection bypass because `TASK_ID.test(id)` and `id.length <= TASK_ID_MAX_LENGTH` already passed before line 673 runs, so `id` is inert ASCII `[A-Za-z0-9._-]`. It is a contract/doc mismatch.
   - **Resolution**: Drop `'${id}'` from line 673 (e.g., `"begins with a name native Windows keeps for a device..."`) to match the other two branches of `taskIdFault`.

4. **`packages/api/src/validate.ts:742` — unclear — low** *(confidence: medium — downstream role-file loading is outside the bundle)*
   - `isRoleId` admits Windows device names (`con`, `nul`, `prn`, `aux`, `com1`–`lpt9`) because they are lowercase alphanumeric strings under 64 characters. A supplied graph with `role: "con"` or `role: "nul"` passes `parseGraph`.
   - If the later admission step checks `<role>.md` by calling `stat`/`readFile` directly on `<rolesDir>/<role>.md` on Windows (rather than matching against a `readdir` listing or policy map first), `nul.md` resolves as an existing empty device and `con.md` can block waiting on console input.
   - **Resolution**: Check how role files are resolved during admission; if it opens `<rolesDir>/<role>.md` directly without checking a directory listing or policy first, either check the listing/policy first or reject `DEVICE_NAME` for roles as well.

5. **`packages/api/src/validate.ts:640` — a tradeoff I would have made differently — low** *(confidence: medium — downstream `state.tasks` accessors are outside the bundle)*
   - `TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/` admits trailing dots (e.g. `a.`) and `Object.prototype` property names (`constructor`, `toString`, `valueOf`, `hasOwnProperty`).
   - Attempt directories are `<id>.<iteration>` (`a..1`) and security seats are `<id>.security` (`a..security`), so trailing dots do not currently collide on Windows, and `parseGraph` itself safely uses `Set`/`Map`. However, any future path using `<id>` bare on Windows would strip trailing dots (`a.` colliding with `a`), and any downstream plain-object lookup `state.tasks[id]` without `Object.hasOwn` would hit inherited `Object.prototype` methods.
   - **Resolution**: Consider disallowing trailing `.` (`/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/`), and verify downstream `state.tasks` lookups use `Object.hasOwn` or `Map`.

6. **`packages/api/test/task-ids.test.ts:33,45,119` and `packages/conformance/src/registry/task-ids.ts:29,33` — unclear — low** *(confidence: medium — observed via bundle transport, which appears to have stripped U+202E)*
   - In the bundle text, U+202E (RIGHT-TO-LEFT OVERRIDE) is missing from `HOSTILE`, `quotesHostile`, and `'evilbuilder'`, leaving `''` in the check arrays and `'evilbuilder'` looking like a valid role id. That indicates the source files embed literal U+202E bytes rather than the `\u202e` escape sequence, which is a Trojan-Source / review-readability hazard.
   - **Resolution**: Check the raw bytes of those lines; if literal U+202E is present, replace it with `\u202e` (matching how `\u001b` is already written).

---

### Unrelated Change: `.claude/skills/merge-unit/SKILL.md`

Every statement of the weekly spending cap agrees (`$8` at lines 90 and 100; `$8.00` at lines 111 and 208), and the derived run count at line 91 (`$8 / $0.40 = 20 runs`) is arithmetically right. (Minor practical note: summing `0.40` twenty times in IEEE-754 float yields `8.000000000000002 > 8.00`, so a naive float sum would stop at 19 runs instead of 20 unless rounded or counted in cents.)

---

### Mechanisms Assessed as Sound

- **Alphabet, length, and Windows device rule (`packages/api/src/validate.ts:640-675`)**: Requiring strict ASCII `[A-Za-z0-9][A-Za-z0-9._-]*` up to 64 characters blocks `/`, `\`, `..`, control characters, line breaks, ANSI escapes, bidi overrides, and non-ASCII case-folding edge cases. `firstOutside` iterates by code point (`for...of` + `codePointAt(0)`), handling astral-plane characters and lone surrogates cleanly without echoing raw input.
- **Validation-before-quoting order in `parseGraph` (`packages/api/src/validate.ts:724-764`)**: Every `id`, `role`, and `dependsOn[j]` is validated by `taskIdFault` / `isRoleId` before any message quotes it, and `if (problems.length > 0) return` prevents the second pass (`bad-dependency`, `unreviewed`, `cycle`) from running on unvalidated text.
- **Case-folded uniqueness and collision prevention (`packages/api/src/validate.ts:716-736`, `packages/api/src/planning.ts:69`)**: Case-folding `ids`, `SEAT_TASK_IDS`, `SECURITY_SEAT_SUFFIX`, and `DERIVED_REVIEW_TASK_ID` prevents case-insensitive filesystem collisions. Attempt directory naming `<id>.<iteration>` is injective because `<iteration>` contains no dots (so `a.1` -> `a.1.1` cannot collide with `a` -> `a.1`).
- **`parseDraftedGraph` role guard (`packages/api/src/planning.ts:73`)**: Checking `isRoleId(t.role)` before `role-not-granted` prevents quoting unvalidated roles and removes an `as RoleId` cast; `parseGraph` then rejects the role as `not-a-role-id` without quoting.
- **Fail-closed conformance harness (`packages/conformance/src/registry/admission-reads.ts:73-88`)**: Drives real `startRun`, asserts zero sandboxes provisioned, zero driver requests, no run state, and no base directory left behind, and rethrows non-`ENOENT` `stat` errors.
- **Tautological checks / fail-open paths / language escape hatches**: None found that break the admission boundary. The type assertions in `parseGraph` (`lines 724, 766, 790-793`) are all guarded by runtime checks and early returns; `isRoleId` is used as a type predicate to *remove* casts rather than introduce them.

---

### Assessment of the Framing

The adversarial framing is well matched to the admission boundary: `parseGraph` and `parseDraftedGraph` hold up well against the stated threat model. The second half of the question — which realistic regressions slip past the assertions and which harmless edits break them — proved to be the most productive lens, because the main gaps are in `R106_I5`'s test coverage and its brittle prose check on `planner.md`. One small addition to the framing's threat model is worth keeping in mind: beyond filesystem paths, prompt lines, and quoted messages, admitted ids also become keys in JavaScript objects (`state.tasks`) and admitted roles reach `<rolesDir>/<role>.md` lookups on Windows.
