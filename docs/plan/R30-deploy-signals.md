# R30 — Hosting-platform integration

**Unit:** R30 (M3, maintainer)
**Depends on:** R8a Post-merge attribution, R8b The observation plan, R22 Trigger framework, P10 Sandbox egress allowlist, P11 Sandbox network probe
**Blocks:** nothing named yet.

Olympus does not deploy. The target's own pipeline ships, and `observe`
reads what happened (D-A-LC-03). Today `observe` reads git history, a push
to the default branch, a failed check run, and the check runs a plan names.
It reads nothing from the platform a change was deployed to
([#111](https://github.com/mikev10/olympus/issues/111)).

This unit records a deploy's result as an observation, attributed to the
change by commit identity, and lets a plan name the environment a change
must be seen working in. It gives Olympus no way to start, stop, or roll
back a deploy.

Written by the amendment A-R30-01 (`docs/decisions/R30.md`), drafted by the
nightly agent and checked against the code on `v2` at 993e979. The
`DECOMPOSITION.md` entry is binding where this spec is silent. Two things
the entry says do not hold against the code as written, and are set out
under "Where the entry and the code differ". The entry's second step,
preview deploys as `verify` evidence, is not specified here: it waits on
two decisions that are the maintainer's, under "Where the unit stops for
the maintainer".

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `TriggerKind` is a closed set of six: `human`, `ci-failure`, `review-feedback`, `post-merge`, `scheduled`, `issue` | `core/src/run/types.ts:41`; `core/src/policy/constants.ts:47-49` | a deploy event is none of them; a new kind is a contract amendment |
| A subscription's `source` is the literal `'github'` and its `transport` the literal `'signed-webhook'`, and the validator reads each as that one value | `core/src/policy/types.ts:160-170`; `core/src/policy/validation.ts:676-677` | the signed-webhook path admits one sender today |
| The transport is GitHub's scheme: HMAC-SHA256 of the body alone, in `X-Hub-Signature-256` | `triggers/src/webhook.ts:1-9`, `:23` | a platform that signs another way needs a verifier of its own |
| A delivery for an id the policy does not list is refused before its body is read | `core/src/policy/types.ts:111-112` | the grant the entry asks for exists; a deploy subscription is one more entry |
| The extractor reads three kinds and refuses any other | `triggers/src/github.ts:107-109` | where a fourth is added |
| A kind's time comes from inside the signed body, and a missing or unreadable one is refused | `triggers/src/github.ts:84-96`, `:119-121` | a deploy event needs a signed time of its own |
| A failed check is named by its run's id, never by its name, which is text the CI configuration chose | `triggers/src/github.ts:150` (D-R22-11) | a deploy's description, URL and creator are text of the same kind |
| An `issue` subscription lists the labels an event may carry through; a label outside the list is not extracted | `core/src/policy/types.ts:168-169`; `triggers/src/github.ts:166-167`; `validation.ts:690` | the shape an environment allowlist takes |
| Each kind's fields are a closed set, every value held to a byte cap and a character class | `core/src/trigger/schemas.ts:165-186`, `:129-150` | where a deploy event's fields and its state class go |
| `observe-signal` is valid only on `post-merge` and `ci-failure` | `core/src/trigger/schemas.ts:57`; `validation.ts:762-763` | the one line that lets a deploy event be a signal |
| A signal is routed before the candidate budget, records no candidate, and is refused where the kind is not one of the two | `api/src/intake.ts:122-131` | the route a deploy signal takes, and its second gate |
| `recordSignal` reads the extracted fields alone and attributes by the run whose recorded merge commit the event names; no match is kept beside the runs | `api/src/observe.ts:75-93` | attribution needs no change |
| `ObservationSignal` has no deploy form | `vault/src/types.ts:1193-1202` | a new form is a contract amendment |
| A plan names checks by app and name, and nothing else | `vault/src/types.ts:601-616`; `api/src/observation-plan.ts:33` | a plan cannot name an environment today |
| A plan is judged at the window's close from the check runs a reader lists, and `GET /commits/{sha}/check-runs` is the one endpoint read | `api/src/observe.ts:188-197`; `api/src/observation-plan.ts:220`; `api/src/checks.ts:66` | a platform that reports a deploy as a commit status or a deployment, not a check run, is `missing` to every plan |
| R8b put "commit statuses (`/statuses`), which some CI systems post instead of check runs" out of scope | `docs/plan/R8-observe.md:210-212` | the gap this unit closes for deploys |
| A change is `failed`, and counts in the escaped rate, on a counted rollback or check failure | `api/src/outcomes.ts:604-605`, `:615`; `:697-700` | whether a failed deploy joins that rate is a decision, below |
| The run's branch and its pull request are created at `integrate` | `api/src/integrate.ts:274`, `:281`; called from `api/src/line.ts:1461` | no pull request exists while `verify` runs |
| The line builds every adapter set with `provider: null` | `api/src/verification.ts:65`, `:82`, `:96`; `api/src/run.ts:817` | no real run runs a behavioral scenario (R76) |
| A probe and a browse are given a port and never a URL | `sandbox/src/types.ts:289-299`, `:346-352` | nothing can be pointed at a preview host |
| GitHub sends a `deployment_status` event, with a required `deployment` and `deployment_status` object, and sends none for the `inactive` state | GitHub's "Webhook events and payloads", read on 2026-12-09 | the event the unit reads. The fields inside the two objects were measured from six captured deliveries (`docs/proof/r30/`, D-R30-01) |

---

## Where the entry and the code differ

- **"A trigger source for hosting-platform deploy events (succeeded,
  failed, rolled back, error-rate alert) ... admitted through R22's
  signed-webhook path."** R22's path admits GitHub's deliveries and no
  other sender's. GitHub reports a deployment's status when the platform
  that deployed tells GitHub. So succeeded and failed can arrive on the
  path that exists, from any platform that reports deployments to GitHub,
  with no new sender and no new signature scheme. A rollback and an
  error-rate alert are not deployment statuses. They are a platform's own
  events, signed in the platform's own way. This spec delivers the first
  two and leaves the other two to a decision below.
- **"Preview deploys as verify evidence ... a declared check runs
  behavioral scenarios against a per-PR preview URL."** While `verify`
  runs there is no pull request: `integrate` creates the branch and opens
  it. No real run runs a behavioral scenario until R76 lands, and R30 does
  not depend on R76. And a probe or a browser is given a port on the
  sandbox's loopback, never a URL. The step is not specified here.

---

## Deliverables

### Part 1: a deploy's result is an observation

- **A kind for it.** `deploy-status` joins `TriggerKind` and has a field
  schema: `repository`, `commit`, `deployment` (the deployment's id),
  `state`, and `environment`. `state` has a class of its own that admits
  `success`, `failure` and `error` and nothing else.
- **A subscription grants it, environment by environment.** A
  `deploy-status` subscription lists the environments it lets through. It
  lists at least one, and a subscription of any other kind lists none. An
  event for an environment that is not listed is `ignored`: recorded as a
  delivery, with nothing extracted. The class an environment's name is
  held to is a label's characters, `[A-Za-z0-9._:/-]`, 1 to 100 bytes, so
  no name holds a space (D-R30-01), and a name outside it cannot be
  granted. The key may be absent from a policy file, and is then empty.
- **The extractor reads GitHub's `deployment_status` event.** The commit is
  the deployment's. The time is the status's own, from inside the signed
  body, and a body without one is refused. A state that is not final
  (`pending`, `queued`, `in_progress`) is `ignored`. A state the extractor
  does not know is refused as a schema defect, never read as a success. The
  description, the URLs and the creator are not extracted. Since R111 one
  value is derived from the creator, the producer (`app:<slug>` or
  `user:<login>`, held to a class and a length as every field is), and only
  a producer the subscription lists goes further. `app:github-actions`,
  which every workflow posts as, cannot be listed, and is never let
  through. A workflow that holds a
  person's token or an app's private key posts as that person or that app,
  and no signed field tells it apart (D-R111-02).
- **It is a signal and nothing else.** `observe-signal` is valid on the
  kind, and no other template is: a deploy event records no candidate,
  starts no run and seats no model. The policy validator refuses any other
  template on it.
- **The record.** `ObservationSignal` gains a `deploy` form: the commit,
  the provider-reported time, the deployment's id, the state and the
  environment. `recordSignal` writes it and attributes it as it attributes
  the other two: to the run whose recorded merge commit the deployment
  names, or beside the runs.
- **The report counts it, apart.** A change's outcome carries how many
  counted deploy signals failed, and `olympus outcomes` prints the count,
  `deployFailures`, beside `checkFailures`. (`olympus report <run>` holds
  no check failure, so the count is not there; D-R30-01.) It does not make a change `failed` and enters no rate
  R8a defines. Whether it should is the first question below.
- **A real delivery first.** The unit's first check captures one real
  `deployment_status` delivery for each of `success`, `failure` and
  `error` from a scratch repository, signed, and keeps the bodies under
  `docs/proof/r30/`, as R42 kept GitHub's answers. The extractor's fixtures
  are those bodies. Where a field is not where this spec assumes, the spec
  is corrected in the unit's pull request before the extractor is written.

### Part 2: a plan may name an environment

- **The form.** An entry of a plan's `works` or `regressed` list is a check,
  as now, or a deploy: the name of an environment. `rollback.regressed`
  indexes either, and a condition that names an environment has
  `consecutive` 1, since an environment is judged on the merge commit alone
  (D-R30-01). A met condition's record names either form.
- **Refused where nothing can deliver it.** A plan that names an
  environment no enabled `deploy-status` subscription lists is refused at
  admission, naming the environment. A drafted plan that does is sent back.
- **Judged from the store.** At the window's close a deploy entry is
  judged from the `deploy` signals recorded for the change before the
  window closed, and from nothing a reader fetches. A `works` entry is
  working when the last counted signal for its environment on the merge
  commit is `success`, regressed when it is `failure` or `error`, and
  missing when there is none. A `regressed` entry is judged the same way.
  No signal is never read as working: a delivery GitHub did not send, or
  that arrived after the close, leaves the entry `missing`.
- **The record.** A `plan-signal` for a deploy entry names the environment
  where one for a check names the check, and carries the deployment's id
  and state where the other carries the check run's.
- **What the test drafter is told does not change.** A role and a rubric
  are a person's. A supplied plan may name an environment; a drafted one
  is judged the same way if it does.

---

## Contract amendments, landed in this unit's pull request

- **A-R30-02:** `TriggerKind` gains `'deploy-status'`
  (`packages/core/src/run/types.ts`), with its entry in the kind set
  (`packages/core/src/policy/constants.ts`).
- **A-R30-03:** `FIELD_SCHEMAS` gains `'deploy-status'` with the five
  fields above, and `CHAR_CLASSES` gains the state's class
  (`packages/core/src/trigger/schemas.ts`). `SIGNAL_KINDS` gains the kind.
- **A-R30-04:** `TriggerSubscription` gains `environments: string[]`
  (`packages/core/src/policy/types.ts`), required non-empty on a
  `deploy-status` subscription and empty on every other.
- **A-R30-05:** `ObservationSignal` gains
  `{ kind: 'deploy'; commit; at; deployment; state; environment }`, and a
  `plan-signal` may name an environment in place of a check
  (`packages/vault/src/types.ts`).
- **A-R30-06:** a plan entry may be `{ deploy: string }` beside `CheckRef`
  (`packages/vault/src/types.ts`).

`TriggerSubscription.source` and `transport` stay the literals they are.
Nothing in the sandbox contract changes.

---

## Where the unit stops for the maintainer

Each is a question in the amendment's pull request, with a recommendation.
The unit builds Parts 1 and 2 without waiting for the second and third.

1. **Does a failed deploy make a change `failed`?** `failed` feeds the
   escaped rate (`api/src/outcomes.ts:615`, `:697-700`), which is the
   number the spine's reliability target is about. This spec counts a
   failed deploy apart and leaves the rate alone, as R8b left it alone for
   a plan's signals. If the answer is yes, it is one line and its
   assertion, and it lands in this unit.
2. **Rollbacks and error-rate alerts.** They need a platform's own
   webhook: a second value for `source`, a verifier for that platform's
   signature, and a schema for its events. Which platform is first is not
   something the code can answer. Not built by this unit.
3. **Preview deploys as evidence.** A preview exists only once a pull
   request does, and that is after `verify`. Either the evidence is taken
   at `integrate`, between opening the pull request and merging it, or the
   line pushes a branch earlier. Both change what a station does, and both
   need R76 first. Not built by this unit.

---

## Out of scope

- Starting, stopping, promoting or rolling back a deploy, and any write to
  a hosting platform or to GitHub's deployments (D-A-LC-03).
- A platform's own webhook, and with it rollbacks and error-rate alerts.
- Preview deploys: a preview URL as a target of any check, a granted
  preview host, and egress for a browser or a probe (R3 and R76 name this
  unit's later step; it stays later).
- Reading deployments by polling GitHub. A signal is a delivery or it is
  nothing; `CheckReader` gains no method.
- Commit statuses (`/statuses`) that are not deployments.
- Any change to what makes a change `failed`, unless question 1 is
  answered yes.
- What the test drafter and its critic are told, and the plan rubric.
- The `ci-failure` and `post-merge` schemas and their extractors.
- Acting on a rollback condition, which is recorded and never executed.

---

## Conformance

Each is a registry assertion that fails when the capability it covers is
deleted (I8). None needs a model, and none needs a container.

- `I7.deploy-status-extracts-its-fields-only`: a signed delivery built
  from a captured body yields exactly the kind's fields, six since R111.
  The description, the URLs and the creator's other fields are in no
  record, no
  decision and no log line. A field outside its class refuses the
  delivery.
- `I4.deploy-status-needs-its-grant`: a delivery for an id with no
  subscription is refused before its body is read; with the kind not
  enabled it is refused `not-enabled`; for an environment the subscription
  does not list it is `ignored` with nothing extracted. A policy whose
  `deploy-status` subscription lists no environment, or whose other
  subscription lists one, does not validate.
- `I5.deploy-status-state-is-closed`: `success`, `failure` and `error` are
  recorded as themselves; a state that is not final is `ignored`; a state
  the extractor does not know, and a body with no signed time, are
  refused.
- `I7.deploy-status-starts-nothing`: under `observe-signal` a delivery
  records one observation and no candidate, and counts against no budget.
  A policy that routes the kind to any other template does not validate.
- `I2.deploy-signal-attributed-by-commit`: a signal whose commit is a
  run's recorded merge commit is that run's; any other is kept beside the
  runs. Nothing in the body names a run.
- `I5.plan-environment-needs-a-subscription`: a plan naming an environment
  no enabled subscription lists is refused at admission, and a drafted one
  is sent back, each naming it.
- `I5.plan-deploy-missing-is-not-working`: with no counted signal for a
  named environment the entry is `missing`; a signal recorded after the
  close is not counted; a `success` followed by an `error` is regressed.
- `I3.plan-deploy-judged-from-the-store`: the judgement reads the plan and
  the signals from the Vault alone, and a body's text reaches neither.
- The assertions that hold `observe-signal` to two kinds
  (`core/src/policy/validation.ts:762-763`) are changed to name three, and
  none is deleted.

---

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- `docs/proof/r30/` holds one captured delivery for each recorded state,
  and the extractor's fixtures are those bodies
- `git grep -n "'deploy-status'" -- packages/core/src/run/types.ts packages/core/src/trigger/schemas.ts`
  prints the kind and its schema
- a policy file with a `deploy-status` subscription validates, and
  `docs/plan/R22-triggers.md` and `docs/plan/R8-observe.md` name the kind,
  its fields and its grant where they name the others; `README.md` names
  no kind today, and is corrected only if a sentence of it goes false
- `olympus outcomes` on a store that holds a failed deploy signal prints its count,
  and the escaped rate over the same store is what it was without the
  signal (unless question 1 is answered yes)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/run/types.ts`,
`packages/core/src/policy/types.ts`, `packages/vault/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Invariants.** I2: a deploy's result is the platform's report, signed by
GitHub, recorded by the runtime and attributed by commit identity; no
model reports it and no payload names a run. I3: a plan's environment is
locked with the plan and judged from the store. I4: an environment reaches
a record only through a subscription that lists it. I5: an unknown state,
a missing time, and a signal that never arrived are refused, refused, and
`missing`, never a success. I7: five typed fields cross from the body, and
its free text goes nowhere. I8: each claim above has an assertion that
fails when it is deleted. I10: the kind, the fields and the signal are
plain names.

**Known limits, stated now.** A platform that does not report deployments
to GitHub sends nothing this unit can read. A delivery GitHub never sends
is a `missing` entry and not a failure, so a plan that names an
environment says a deploy was seen working, never that none failed. The
state is the platform's word, relayed by GitHub: a platform that reports
`success` for a deploy that is serving errors is believed. An environment
whose name falls outside the class cannot be granted. And nothing here
tells a rollback on the platform from a later deploy.
