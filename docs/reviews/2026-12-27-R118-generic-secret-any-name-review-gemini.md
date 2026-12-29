# External review of R118, gemini, 2026-12-27

The Google family's review of R118: the runtime's copy of gitleaks' `generic-api-key`, how it is added to a rule set, how the report is read, and the two registry entries that hold it. The range also carried `scripts/paid-run.ts` (#537) and a sentence of `CLAUDE.md` (#538). Its triage, with every finding's verdict, is `2026-12-27-R118-generic-secret-any-name-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`. The model's name is the one the CLI's own stream gave, checked against the one asked for, and not one Google's API service reported.
- **Cross-family agreement:** gemini-1 was raised by codex as codex-1, gemini-2 as codex-3, gemini-3 as codex-6, gemini-5 as codex-7, gemini-8 as codex-9. gemini-4, gemini-6, gemini-7 and gemini-9 were raised by gemini alone.
- **Date:** 2026-12-27
- **Bundle:** `2026-12-27-R118-generic-secret-any-name-review-bundle.txt`, SHA-256 `78da6a6a7ae4970c0ef7173904703410aff640f2edf10d105f5209e269949759` (the manifest's `bundleSha256`), base `8351aeed` (`reviewed/R134`), head `26954110` (the unit branch after `v2` was merged in and the full local check passed). New files in full and modified files as function-context diffs; `docs/decisions/`, `docs/plan/` and `docs/reviews/` left out and named in its header. Prompt: `2026-12-27-R118-generic-secret-any-name-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says none and none; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 (none found), 3, 4 (none in production code), 5, 6 and 7 answered. Its four echo values were given without labels, on four lines.
- **Citations:** line numbers are positions in the bundle or on the new side of its diffs; each was located by construct before it was checked.

---

reviewed/R134
26954110
scripts/test/paid-run.test.ts
5253c6eee68ec6be6c39cce0e7af0fd0

Prior context: none. Lookups performed: none.

---

### Findings

#### 1. `packages/adapters/src/secret-rules.ts:62-65, 74` — factually wrong — high
**Bypass:** Because `GENERIC_SECRET_RULE.id` (`'generic-api-key-any-name'`) contains the substring `generic`, gitleaks' built-in generic-rule suppression drops its finding whenever any non-generic rule reports a finding on the same line (as noted in the comment at lines 62-65). An attacker who controls the tree can append `author_token = "<SECRET>"` (or `service_token = "<SECRET>"`) to any line that already holds a pre-existing finding from a non-generic rule (e.g., an existing `github-pat`, `jwt`, `curl-auth-user`, or operator custom rule). Gitleaks emits the non-generic finding and suppresses both `generic-api-key` and `generic-api-key-any-name` on that line; `newFindings` then filters out the non-generic finding because its `(rule, secret)` fingerprint is already present in the base tree. The newly added generic secret is never reported.
*(Confidence: medium-high — gitleaks 8.21.2's `detect.go` should be checked to confirm whether generic suppression is keyed by `StartLine` alone or also by secret value; the comment at lines 62-65 states it is by line.)*

**Resolution:** Give the runtime's copy an id that does **not** contain `generic` (e.g. `api-key-any-name`), and handle deduplication against non-generic rules in `gitleaksEntries` (`packages/adapters/src/security.ts:421-424`) by matching on `(file, line, secret)` (or secret span) rather than delegating whole-line suppression to gitleaks.

---

#### 2. `scripts/paid-run.ts:153-171` — factually wrong — high
**Issue:** `reserve --kind rerun` skips acquiring the lock (`take`) whenever `readHold(path)` happens to see `held?.pr === pr`, creating two concrete races:
1. **Two sessions both believe they hold the turn and can exceed the $8.00 cap:** Session A holds PR #6 and is releasing it. Session B runs `reserve --pr 6 --kind rerun`, reads `held?.pr === 6` (`continues = true`), and skips `take()`. Session A unlinks the hold; Session C runs `reserve --pr 7 --kind label` and takes the hold. Session B now reads `week(ledger)`, appends a ledger line, and exits `0` while Session C owns `paid-run-hold.json`. Both sessions run concurrently, and if both read the ledger at $7.60 before either appends, both pass the cap check and spend $8.40.
2. **Concurrent reruns on the same PR race the cap:** Two sessions calling `reserve --pr 6 --kind rerun` simultaneously both set `continues = true`, both read `week(ledger)` without mutual exclusion, and both can pass the cap check.
3. **Wrong hold kind accepted:** `continues` does not check `held.for === 'a paid run'`, so `reserve --pr 6 --kind rerun` succeeds under a `'a merge'` hold without updating the hold's `for` field.

**Resolution:** Never mutate the ledger without holding an exclusive lock. For `rerun`, either acquire a separate short-lived ledger/mutation lock (or atomically re-link/verify the hold file inode before and after writing, or lock a dedicated mutex file around the entire `reserve`/`release` critical section) and require `held.for === 'a paid run'`.

---

#### 3. `packages/conformance/src/registry/scan-generic.ts:99-146` — factually wrong — high
**Issue:** `RULE_IS_THE_IMAGES` extracts and parses gitleaks' embedded TOML using `strings` + `awk` + ad-hoc regexes instead of TOML parsing, failing in **both** directions:
- **Fails open (passes while a secret goes unreported on an image update):**
  - `awk '... n++ < 6000'` (line 126) silently truncates if the embedded config grows past 6,000 lines; any rule or `regexTarget` after line 6,000 is never checked.
  - `[...text.matchAll(/\nregexTarget = "([^"]*)"/gu)]` (lines 113, 143) misses any `regexTarget` that is indented (`  regexTarget = "match"`), single-quoted (`regexTarget = 'match'`), or has different spacing — a new `match`/`line` allowlist on another default rule passes unnoticed.
  - `defaultRule` does not compare `secretGroup`, `path`, or `[[rules.allowlists]]` (plural), so a change to those fields in the pinned image passes silently.
- **Fails spuriously on harmless changes (making weakening the easy path):**
  - `list()` (lines 104-109) drops entries without a trailing comma, single-quoted entries, inline arrays (`keywords = [...]`), or entries with trailing comments; if `]` is indented, `block.indexOf('\n]', at)` returns `-1` and slices to the end of the block.
  - `regex` (line 110) requires `'''...'''` literal strings and `entropy` (line 111) requires no trailing whitespace/comment.
  - Because `awk` captures ~3,000 lines of unrelated Go binary strings after the TOML config, any binary string containing `\nregexTarget = "..."` causes a false failure; and if `generic-api-key` ever becomes the last rule, `end === -1` includes those 3,000 lines in `block`.
  - If a future image omits `strings` or `awk` (e.g., distroless), the check fails even though gitleaks works.

**Resolution:** Stop extracting at the end of the embedded TOML (or extract it cleanly from the binary/image) and parse it with `smol-toml`'s `parse` instead of regexes. Walk every rule's `allowlist` and `allowlists` tables in the parsed AST to check `regexTarget`, and compare `secretGroup` and `path` in addition to `regex`, `entropy`, `keywords`, and `stopwords`.

---

#### 4. `scripts/paid-run.ts:129-136` — factually wrong — medium
**Issue:** `release` has a TOCTOU race between `readHold(path)` (line 130) and `unlinkSync(path)` (line 133). If Session A1 calls `release --pr 6`, reads `pr: 6`, and pauses while Session A2 (or a manual release) unlinks the hold and Session B takes it for PR #7, Session A1's `unlinkSync(path)` deletes PR #7's hold. Session C can then take the hold for PR #8, leaving both Session B and Session C believing they hold the turn.

**Resolution:** Serialize `release` with the same lockfile/mutex used for `reserve` and `hold` (or rename-then-verify before unlink on POSIX; on Windows, a dedicated lockfile around `readHold` + `unlinkSync` is simpler and portable).

---

#### 5. `scripts/paid-run.ts:45, 94-106` — unclear / a tradeoff I would have made differently — medium
**Issue:** `Hold` records only `{ pr, unit, at, for }` — no `pid`, session identifier, or worktree path. If a session crashes or is killed after `hold` or `reserve` (especially before adding `run-driver` on GitHub, so GitHub shows no queued/running workflow and the PR is still open), the hold file remains on disk with no local evidence of whether its owner is still alive. Operators/sessions cannot distinguish a live session that is about to add the label from a dead one that crashed before doing so.

**Resolution:** Record `pid` (and optionally `ppid` / worktree path / host) in `Hold` so `status` and maintainers can check whether the holding process is still alive (as `open-prs/SKILL.md:35` already does for `lane-<n>.lock`).

---

#### 6. `packages/conformance/src/registry/scan-generic.ts:29, 75-93` — factually wrong — medium
**Issue:** In `REPORTED_UNDER_ANY_NAME`, `EXTENDED` adds a custom operator rule `myco-token` (`MYCO-[0-9]{12}`), but `tree` (lines 75-78) only contains `VALUE` and `PAT` — never a `MYCO-...` secret. If `gitleaksWithOwnRules` accidentally overwrote `document[key]` instead of appending to it (dropping the operator's rules), `REPORTED_UNDER_ANY_NAME` would still pass. Additionally, `REPORTED_UNDER_ANY_NAME` never exercises `[[RULES]]` (uppercase) or inline `rules = [...]` against the real gitleaks image (only unit tests with `parseToml` do).

**Resolution:** Add a file matching `myco-token` to `tree` (and assert `myco-token` reports it under `EXTENDED` and not under `null`), and exercise an uppercase `[[RULES]]` or inline `rules` config against the pinned image.

---

#### 7. `packages/conformance/src/registry/scan-generic.ts:46-51` — factually wrong — medium
**Issue:** `REPORTED_UNDER_ANY_NAME` splices `examples/policy.yaml` with `/^triggers:\n/mu`. Two harmless changes break this assertion:
1. Checking out the repo with CRLF line endings on Windows (`triggers:\r\n`) causes `/^triggers:\n/mu` not to match and throws immediately.
2. Adding a comment on the `triggers:` line or adding a `nightly:` block to `examples/policy.yaml` breaks the regex or produces duplicate `nightly:` keys in YAML.

**Resolution:** Normalize line endings (`\r\n` -> `\n`) and parse/modify the YAML document structurally (using `yaml`, which is already a dependency) or construct a minimal valid policy fixture directly rather than regex-splicing `examples/policy.yaml`.

---

#### 8. `CLAUDE.md:59` — unclear — low
**Issue:** Working rule 8 expands to forbid "every change to what is published or to who may publish it," but does not name several concrete acts that do exactly that in this repository:
- **Who may publish (scoped packages `@olympus-ai/*`):** `npm org`, `npm team`, `npm token` (creating/revoking publish tokens), and modifying GitHub's `npm` environment protection rules, required reviewers, branch/tag policies, secrets, or Trusted Publisher / OIDC settings (or editing the publish workflow under `.github/workflows/`).
- **What is published:** deleting or force-pushing/moving an existing `v*` tag (`git push --delete` / `git push -f`), uploading/replacing/deleting GitHub release assets (`gh release upload` / `delete-asset`), and `pnpm publish` / `changeset publish` (this repo uses pnpm workspaces + changesets).

**Resolution:** Name `npm org`, `npm team`, `npm token`, `pnpm publish` / `changeset publish`, deleting or moving `v*` tags, and changing the `npm` deployment environment's rules/secrets or publish workflow alongside the existing list.

---

#### 9. `packages/adapters/src/security.ts:314` — a tradeoff I would have made differently — low
**Issue:** `gitleaksWithOwnRules` wraps `parseToml(config)` in `try/catch` (returning `undefined` so `Runs.run` refuses cleanly), but does not wrap `stringifyToml(document)`. If `smol-toml`'s `stringify` ever throws on an edge-case parsed document, `Runs.run` (`packages/api/src/scan.ts:491`) propagates an unhandled exception rather than returning `{ ok: false, reason: ... }`. (Still fails closed, just bypasses the structured refusal path.)

**Resolution:** Wrap `stringifyToml(document)` in `try/catch` and return `undefined` on error.

---

### Checklist Summary

- **Tautological checks:** None found. (`packages/api/test/scan.test.ts:325-327` calls `ownRules` on both sides, but line 327 independently asserts `'generic-api-key-any-name'` appears in every written config.)
- **Language-specific escape hatches:** None in production code (`rules as unknown[]` at `packages/adapters/src/security.ts:313` is a redundant narrowing cast after `Array.isArray(rules)`).
- **Mechanisms assessed as sound:**
  - `gitleaksEntries` + `matchKey` (`packages/adapters/src/security.ts:409-433`): only drops `generic-api-key-any-name` when `generic-api-key` is present in the same report at the exact same `(file, line, column, secret)`, so it cannot suppress a secret that is not still reported.
  - `gitleaksWithOwnRules` parse-append-stringify + `Runs.run` fail-closed check (`packages/adapters/src/security.ts:298-315`, `packages/api/src/scan.ts:491-492`): avoids text-append hazards with inline `rules = [...]` and `[[RULES]]`, and refuses before provisioning a sandbox when the rule cannot be added.
  - `gitleaksRulesProblem` refusing `GENERIC_SECRET_RULE.id` case-insensitively on the `id` key (`packages/adapters/src/security.ts:278-281`): prevents operator configs from colliding with the runtime's rule at admission, policy load, and sweep time.
  - `scripts/paid-run.ts` `take()` write-then-`linkSync` (`scripts/paid-run.ts:94-106`) and `week()` fail-closed parsing (`scripts/paid-run.ts:66-79`): atomic lock creation for `hold`/`label` with no half-written holds, and malformed ledger lines refuse rather than silently skipping spend.
- **Framing assessment:** The adversarial framing ("whatever name, place or neighbour on its line") is the right question for the scanner and directly exposes Finding 1. For `scripts/paid-run.ts`, the concurrency and stale-hold questions are right and expose Findings 2, 4, and 5; the only framing caveat is that `paid-run.ts` is advisory (GitHub label/merge commands run outside it), so it can only coordinate cooperating sessions on one clone, not enforce against a session that skips calling it.
