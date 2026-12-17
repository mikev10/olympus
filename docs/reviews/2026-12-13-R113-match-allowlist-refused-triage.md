# Triage of the R113 reviews, 2026-12-13

Two reviews, both `counted`, each reply matching its manifest's `replySha256`:
codex (gpt-6-astra, 2 findings) and gemini (gemini-4-neon-medium, through the
subscription, 6 findings). Neither family needed a rerun. Every finding was
checked against the code by a verifier with fresh context, and where a finding
could be run, it was run on the pinned image or in the tests.

| | Holds | Holds in part | Does not hold |
|---|---|---|---|
| codex | 0 | 2 (codex-1, codex-2) | 0 |
| gemini | 0 | 4 (gemini-2, gemini-3, gemini-4, gemini-5) | 2 (gemini-1, gemini-6) |

Raised by both families: one mechanism in two parts. codex-2's first part
pairs with gemini-4, and its second part with gemini-6. Fixed: codex-1,
gemini-2 and gemini-3, in one commit, a80fb74 (see "One commit, three
findings" below). Rejected with a reason: codex-2, gemini-1, gemini-4,
gemini-5 and gemini-6.

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | The entry claims its refused/admitted matrix at all three admission points, but the nightly point sees one refused configuration and the policy file two | codex | holds in part | fixed, a80fb74 |
| codex-2 | The hole demonstration runs through `scanTree`, which would fail if `scanTree` gained the admission check; exact equality over every finding is brittle | codex, gemini (gemini-4, gemini-6) | holds in part | rejected |
| gemini-1 | Framing: the default set already hides by key name, and a party that controls the configuration has other ways to hide a secret | gemini | does not hold | rejected; the default set was already recorded |
| gemini-2 | `allowlistProblem` is a denylist: any other target, and any non-string target, is admitted | gemini | holds in part | fixed, a80fb74 |
| gemini-3 | No test covers the top-level `[[allowlists]]` or the single-table `allowlists` forms | gemini | holds in part | fixed, a80fb74 |
| gemini-4 | The same as codex-2's first part | gemini, codex | holds in part | rejected |
| gemini-5 | Splicing `examples/policy.yaml` makes the entry fragile | gemini | holds in part | rejected |
| gemini-6 | Exact equality over every finding fails on a harmless image update | gemini, codex | does not hold | rejected |

## codex-1: the nightly and policy-file points saw part of the matrix

**Checked.** In the entry as shipped, the manifest point ran six refused
configurations and three admitted ones. The policy-file point ran two refused
and one admitted. The nightly point ran one of each. All three call the same
`rulesProblem` (`api/src/validate.ts:475`, `policy-file.ts:124`,
`nightly.ts:407`), so no current bypass follows. But the entry's title claims
the matrix at each point, and a regression at one point that touched only
top-level allowlists would have passed.

**Verdict:** holds in part. The coverage gap is real. Codex itself says it is
not evidence of a current bypass.

**Fix.** Each refused and each admitted configuration now goes through all
three points. Each refusal is checked for its reason, and the sweep is checked
for whether it provisioned a sandbox.

## gemini-2: a denylist of targets

**Checked.** `allowlistProblem` refused `line` and `match` and admitted every
other value. A non-string target was mapped to `undefined` and admitted. Run on
the pinned image, every odd value either reads the secret or stops the scan:

- On a rule's allowlist, `true`, `1`, `["match"]`, `"match "` and `"bogus"`
  each fail config load, exit 1.
- On the top-level allowlist, `true`, `1`, `"match "`, `"bogus"`, `"secret"`
  and `""` each load and leave the secret reported. `["match"]` fails load.

An exit outside `completed: [0]` gives no findings (`api/src/scan.ts:364`),
which is not clean. So nothing fails open on this image.

**Verdict:** holds in part. It is a denylist, as the reviewer says. The
claimed consequence, admission failing open, does not hold on the pinned
image. It would hold on an image that read an unknown value differently.

**Fix, and the options weighed.**

- Leave unknown targets to gitleaks, as D-R113-02 first chose. That rests on
  the pinned image's behaviour.
- Admit only what the pinned image was shown to read as the secret alone: no
  target, `secret` (any case) and `""`. Refuse every other value, of any type,
  naming that nothing shows it reads the secret alone.

The second is stronger: it fails closed at admission and says why. It was
taken, and D-R113-02 is marked superseded by D-R113-05. It was shown failing
first: the new unit-test cases, and the entry run with `security.ts` as at
4af8b14, each failed with "admission said []".

## gemini-3: allowlist tables no test reached

**Checked.** `allowlistProblem` reads `allowlist` and `allowlists`, each as one
table or many (`security.ts:188-189`). The tests reached the top-level
`[allowlist]` and the rule-level forms. They never reached a top-level
`[[allowlists]]`, a top-level single `[allowlists]`, or a single
`[rules.allowlists]`. A refactor that dropped the top-level `allowlists` would
have passed. The pinned image ignores a top-level `[[allowlists]]` (it left
the secret reported), but the runtime refuses it anyway, and an image bump
could read it.

**Verdict:** holds in part. The code already refused all three forms, so this
is coverage, not a defect.

**Fix.** All three forms were added to the unit test and to the entry's
refused list. They pass against the code as shipped. They guard a refactor,
so they could not fail against the old behaviour.

## codex-2 and gemini-4: the hole demonstration runs through `scanTree`

**Checked.** `scanTree` does not call `rulesProblem`. The only callers are the
three admission points. So the scan under a `match` allowlist runs, and the
entry reads the pinned image's behaviour through the runtime's own scan path.

**Verdict:** holds in part. The dependency is real. The claimed harm is that
adding the check to `scanTree` would make weakening the assertion the easy
path. In fact that change would make the entry throw a named error ("the
pinned gitleaks under a match allowlist was refused, so it no longer shows the
hole"): it fails loudly, not open.

**Rejected.** R94's `line` entry has the same shape, through the same rig.
Decoupling both into a raw-image helper is a change to the shared rig, not to
this unit, and nothing is wrong today. Whoever adds the check to `scanTree`
meets this error and the rig together.

## codex-2 (second part) and gemini-6: exact equality over every finding

**Checked.** `SECRET_SCAN_IMAGE` is pinned by digest (`security.ts:147`), and
`secret-rules.ts` holds a test that fails when the default rule list differs.
The image changes only by a deliberate edit to that constant, and every scan
entry is rerun then.

**Verdict:** does not hold as stated. No harmless image update can happen.

**Rejected.** Exact equality also catches an extra finding on `a.txt` under
another rule, which a filtered comparison would hide.

## gemini-1: the framing

**Checked.**

- `gitleaksRulesProblem` already refuses `extend.disabledRules` and a rule
  under a default rule's id (`security.ts:225-229`).
- An allowlist of a secret's value reads only the secret, and judging whether
  a rule or an allowlist is any good is on the unit's out-of-scope list.
- The default `generic-api-key` allowlist is real. It is recorded in
  D-R113-03, raised with the maintainer on #441 before any code, and stated
  in the README.

**Verdict:** does not hold as a defect in this code. The reframing it
proposes (an untrusted change author against a trusted configuration) is the
property the refusal protects, and the README now states that the default set
falls outside it.

**Rejected.** Nothing to change beyond what D-R113-03 already records.

## gemini-5: splicing `examples/policy.yaml`

**Checked.** The entry first checks that `examples/policy.yaml` holds a
`triggers:` line and throws a named error if not. R94's entry does the same.
An edit that keeps that line but makes the splice invalid would fail with the
policy loader's message instead.

**Verdict:** holds in part. It is fragile against some edits, and it fails
loudly against all of them.

**Rejected.** The example policy is what a person runs, so splicing it tests
the loader on the shipped file. A hand-built fixture would not. Changing the
shared shape is not this unit's.

## One commit, three findings

The skill asks for one commit per fix. codex-1, gemini-2 and gemini-3 all
change the entry's one refused/admitted table and the loop that drives it, so
splitting them would have meant three rewrites of the same lines. They landed
together in a80fb74, whose message names each. The preflight naming both
allowlist entries passed on it.
