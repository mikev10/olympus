# R48 — Code-scanning alerts as a bug-fix intake source

**Unit:** R48 (M3, maintainer)
**Depends on:** R16 Bug-fix intake, R22 Trigger framework
**Blocks:** nothing named yet.

R16 gave the line a bug-fix run and one outside source for it, a tracker's
issue. A scanner's alert is a second report of a defect, and today it has no
way in ([#50](https://github.com/mikev10/olympus/issues/50)). A person can
already fix an alert as a bug-fix run of their own, where the policy lists
the template. What is missing is the alert as a recorded candidate: counted,
dismissed with a cause, and named by the run that came from it.

This unit adds a trigger kind for a code-scanning alert, read from GitHub's
`code_scanning_alert` event. A verified delivery becomes a candidate that
names the alert by repository and number. A person reads the alert and may
admit a bug-fix run from the candidate, writing the three parts of the
intent themselves, as for an issue. The fix is then judged as every bug fix
is, by a check that was shown failing on the base. Nothing the scanner says
afterwards is read: an alert the scanner marks fixed is not evidence, and
no gate asks the scanner anything.

Written by the amendment A-R48-01 (`docs/decisions/R48.md`), drafted by the
nightly agent and checked against the code on `v2` at 3d0f78f. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry is
three sentences and names no kind, no field, no event and no trust. This
spec settles each, and the ones a person should look at twice are questions
in "Where the unit stops for the maintainer". Nothing in the entry is
contradicted by the code. What the entry needs that the code does not hold
is set out under "Where the entry and the code differ".

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `TriggerKind` is a closed set of seven: `human`, `ci-failure`, `review-feedback`, `post-merge`, `scheduled`, `issue`, `deploy-status` | `core/src/run/types.ts:41`; `core/src/policy/constants.ts:47-49` | an alert is none of them; a new kind is a contract amendment |
| A non-human kind is enabled only with its whole route, a field schema in code among it | `core/src/policy/validation.ts:747-766`, `:755` | an alert kind needs a schema before a policy can enable it |
| Each kind's fields are a closed set, every value held to a byte cap and a character class, checked whole, and no class admits whitespace | `core/src/trigger/schemas.ts:128-159`, `:183-212`, `:284-317` | where an alert's fields and its severity class go |
| The `issue` schema is the repository, the number, the allowlisted labels and the author's trust, and nothing of the title or body | `schemas.ts:198-203` | the shape an alert's reference takes |
| `finding-rule` admits no slash, and `tree-path` admits no bracket or parenthesis | `schemas.ts:151`, `:153` | a rule id such as `js/zipslip` and a path such as `app/[id]/page.tsx` are each outside the class the code has for one |
| The runtime's own nightly scanners already record a finding as a candidate, with the scanner, the rule, the path and the line as fields, under the schedule's job template and at `owner` trust | `schemas.ts:223-229`; `api/src/intake.ts:209-235`, `:229` | a scanner finding as a candidate is not new; one a bug-fix run can be admitted from is |
| `bug-fix` is valid only on `issue` | `schemas.ts:48`; `validation.ts:804-806`; `conformance/src/registry/bug-fix.ts:243` | the one line that lets an alert be a bug-fix source, and the assertion that holds it |
| A run from a candidate takes the candidate's template; naming another is refused, so a candidate recorded under `intake-candidate` can never be a bug-fix run | `api/src/run.ts:865-876` | routing alerts to `intake-candidate` alone would not make them a bug-fix source |
| A person's own run may name `bug-fix` where the policy's `runTemplates` lists it | `run.ts:877-880`; `core/src/policy/types.ts:105-110` | an alert can be fixed as a bug-fix run today, with no candidate and no record that names the alert |
| A bug-fix run drafts both artifacts from an intent of three parts a person wrote, and a supplied spec or supplied tests are refused | `run.ts:828-858` | no change: the alert supplies none of the three |
| A bug-fix run needs a required check that declares `reproduces`, and no other run may declare one | `api/src/validate.ts:654-662` | "judged by an acceptance check that fails on the base" is already the template's rule |
| Nothing in the run's path names a kind: a run's trigger is its candidate's kind, trust and lineage, whatever the kind | `run.ts:1561-1563`, `:1711-1713`; `git grep -n "'issue'" -- packages/api/src` prints nothing | a run from an alert candidate needs no change to admission |
| The admission record names the candidate, and the run's report prints the candidate's kind, template and fields | `run.ts:1751`; `api/src/report.ts:36-41`, `:183-188`; `vault/src/types.ts:859-865` | a run names its alert with no new record |
| A subscription's `source` is `'github'`, its `transport` `'signed-webhook'`, its keys a closed record; `labels` are refused off `issue` and `environments` off `deploy-status` | `core/src/policy/types.ts:160-175`; `validation.ts:119-121`, `:693-694`, `:710-717` | an alert subscription is one more entry on the same path, and a list of its own is a new key |
| A `deploy-status` subscription must list at least one environment, and a delivery for an unlisted one is `ignored` | `validation.ts:718-722`; `triggers/src/github.ts:195` | the shape a severity list takes: none is implied |
| The kind is the subscription's, never the unsigned `X-GitHub-Event` header, and the extractor reads four kinds and refuses any other | `triggers/src/github.ts:6-7`, `:117-120` | where a fifth is added, in the same file |
| One file reads `UntrustedPayload.raw`, and the cast scan's list names it | `github.ts:3-4`, `:122`; `conformance/src/registry/i7.ts:42` | the list does not change |
| A kind's time comes from inside the signed body; one missing or unreadable is refused, and one further than the policy's age either way is `stale` | `github.ts:93-108`, `:130-132`; `validation.ts:126` | an alert needs a signed time of its own, and the age is seven days at most |
| A push is read only where its `ref` is the repository's `default_branch`, both from the body | `github.ts:140-144` | the reading an alert's `ref` gets |
| A kind with no author association is `anonymous`, and the ceiling can only lower it | `github.ts:136`, `:209`; `schemas.ts:327-329`; `docs/decisions/R22.md` (D-R22-08) | an alert carries no association |
| Admission holds a run to its kind's `enabled`, cap, trust floor and depth limit, to each seated role's `triggerKinds`, and narrows below `narrowBelow` | `core/src/trigger/admission.ts:48-50`, `:66-76`, `:77-79`, `:80-88`, `:150-153` | a run from an alert candidate is bound by all of them with no change |
| A candidate's lineage is one deeper than the run whose recorded merge commit the event names, read from the runtime's own records | `intake.ts:145`, `:269-279` | an alert on a commit a run merged is that run's descendant, and the depth limit binds it |
| A delivery is refused at the first check it fails; a candidate is counted against one budget across kinds, and one over it is refused, never queued | `intake.ts:93-152`, `:134`, `:254-262` | a burst of alerts spends the budget every kind shares |
| A candidate stores the exact body beside its hash; the principal reads it through the API, and no driver request carries a byte of it | `intake.ts:147`; `api/src/http/server.ts:727-732`; `conformance/src/registry/triggers.ts:267` | the alert's text stays in the stored body |
| A person dismisses a candidate with a cause from four and no text | `vault/src/types.ts:992-994`; `server.ts:735-746` | a false positive is `not-a-defect`; no cause is added |
| The delivery's causes and decision outcomes are closed unions, and a candidate's kind is the schema's | `vault/src/types.ts:894-896`, `:919-937`, `:951-968` | nothing in the Vault's types changes |
| R30's fixtures are deliveries captured from GitHub by a script, with a webhook pointed at a host that does not resolve | `docs/proof/r30/capture.mjs.txt`; `docs/proof/r30/deliveries.json` | how this unit's fixtures are made |

## What GitHub's documentation says, read on 2026-12-17 and not captured

Nothing below was run against GitHub. The pages were read through a fetch
that returned copies stored on 2026-11-07 and 2026-10-31. The webhook page
as fetched lists the body's top-level parameters for one action and shows
no property of `alert`. So every path under `alert` in this spec is a claim
until a captured delivery shows it, and the unit's first step replaces this
table with what the captures hold.

| Statement | Page |
|---|---|
| GitHub sends a `code_scanning_alert` event to repository and organization webhooks and to GitHub Apps; an app needs read access to "Code scanning alerts" | "Webhook events and payloads" |
| Its body carries `action`, `alert`, `commit_oid`, `ref`, `repository` and `sender`, each required | "Webhook events and payloads" |
| `appeared_in_branch` is "A previously created code scanning alert appeared in another branch" | "Webhook events and payloads" |
| `commit_oid` is the commit of the alert and `ref` its Git reference, and both are empty when the action is `reopened_by_user` or `closed_by_user` | "Webhook events and payloads" |
| A reference is `refs/heads/<branch name>` for a branch and `refs/pull/<number>/merge` for a pull request | "REST API endpoints for code scanning" |
| An alert read through the REST API has a `number`, a `state`, a `rule` with an `id` (the example is `js/zipslip`), a `severity` (the example is `error`) and a `security_severity_level` (the example is `high`), a `tool`, and a `most_recent_instance` with a `ref` and a location | "REST API endpoints for code scanning" |
| The severities the alert list filters on are `critical`, `high`, `medium`, `low`, `warning`, `note` and `error` | "REST API endpoints for code scanning" |

---

## Where the entry and the code differ

- **"A bug-fix intake source."** `bug-fix` is valid on `issue` alone
  (A-R16-01), and a candidate recorded under any other template can never
  be a bug-fix run. So the unit widens the kinds `bug-fix` is valid on by
  one, and the assertion that holds the set is changed to name both and to
  refuse every other as it does now.
- **"An alert enters as an `UntrustedPayload` with only extracted fields
  reaching a template."** The path exists. What the entry does not say is
  which fields. An alert's rule id, its file, its message and its tool's
  name are text that whoever wrote the analysis chose, and the classes the
  code has for a rule and a path do not hold the common ones. This spec
  carries none of them: the candidate names the alert by repository and
  number, as an issue's candidate names the issue.
- **"Judged by an acceptance check that fails on the base, not by the
  scanner that raised it."** The first half is already the template's rule
  and needs no code. The second half is a thing to keep true: the unit
  reads no delivery as evidence that a defect is gone, and adds no call to
  the scanner.
- **Not in the entry: which alerts.** An alert is raised per reference, on
  pull requests as on branches. A candidate for a pull request's alert
  would name a defect the base may not hold. This spec reads alerts on the
  default branch alone.
- **Not in the entry: how many.** Turning code scanning on raises every
  alert a repository has at once, and every candidate counts against the
  one budget every kind shares. The subscription lists the severities it
  lets through, and none is implied.
- **Not in the entry: trust.** An alert carries no author association. The
  code already says what such a kind is: `anonymous` (D-R22-08).

---

## Deliverables

- **A kind for it.** `scan-alert` joins `TriggerKind` and has a field
  schema of four: `repository`, `alert` (the alert's number, a decimal),
  `commit` (the commit the delivery names) and `severity`. `severity` is
  held to a new class of seven values, `critical`, `high`, `medium`, `low`,
  `error`, `warning` and `note`. No field holds the rule's id, name or
  description, the file, the line, the message, the tool, a URL, or who
  sent or dismissed anything.
- **A list in the subscription.** A subscription gains `severities`. On a
  `scan-alert` subscription it lists at least one of the seven values, none
  twice. On every other kind it is empty, and one that is not is refused.
  Absent from a policy file, it is empty, so every policy written before
  this unit validates as it did. `labels` and `environments` on a
  `scan-alert` subscription are refused by the rules that hold them to
  their own kinds today. `source` and `transport` stay the literals they
  are.
- **The extractor.** A fifth branch in `extractGithub`, in the file that
  already holds the one cast. On a `scan-alert` subscription it reads a
  verified body in this order:
  - a body that is not JSON, or not an object, or has no string `action`
    or no `alert` object, is refused as a schema defect;
  - an action other than `created`, `appeared_in_branch` and `reopened` is
    `ignored`, and nothing more of the body is read. So a `fixed` alert, a
    dismissal and a person's reopening record nothing but that they came;
  - the body's time is `alert.updated_at` where the body holds one, and
    `alert.created_at` otherwise. One that is missing or unreadable is
    refused as a schema defect, and one further from the runtime's clock
    than `maxDeliveryAgeMs` is `stale`, as for every kind. An `updated_at`
    that is present and unreadable is refused: the other time is not read
    in its place;
  - a `ref` that is not `refs/heads/` followed by the body's
    `repository.default_branch` is `ignored`;
  - the severity is `alert.rule.security_severity_level` where it is a
    string, and `alert.rule.severity` otherwise. A severity the
    subscription does not list, an unknown one and a missing one among
    them, is `ignored`;
  - the four fields go through `checkFields`. A value outside its class,
    an empty `commit_oid` among them, refuses the delivery, naming the
    field and never the value.
  The commit is returned for lineage, as a push's is.
- **Trust is `anonymous`.** The candidate's trust is `anonymous` whatever
  the subscription's `trustCeiling`. A policy that enables the kind sets
  its floor to `anonymous` deliberately, as one that enables `post-merge`
  does, and `narrowBelow` narrows a run from it as the policy says.
- **`bug-fix` is valid on the kind.** `BUG_FIX_KINDS` gains `scan-alert`.
  `intake-candidate` is valid on it as on any kind with a schema.
  `observe-signal` and every job template stay refused on it by the rules
  that hold them to their own kinds. Every registered template enters at
  `intake`, so the kind does.
- **It records a candidate and starts nothing.** The candidate counts
  against `budgetPerWindow`, its stored body is the exact bytes, and its
  lineage is the runtime's reading of the commit. A run is admitted from
  it only by a person through `POST /runs`.
- **A run from it is a bug-fix run, unchanged.** Where the policy routes
  the kind to `bug-fix`, a run admitted from the candidate takes that
  template. Its intent is the three parts a person wrote, its spec and its
  acceptance tests are drafted, and its tests need a required check that
  declares `reproduces` and fails on the base. This spec found no line in
  the run's path that names a kind, so the unit is expected to change none
  of it and to prove each sentence here with an assertion over a real
  alert candidate.
- **The scanner's later word is read nowhere.** A `fixed` delivery for an
  alert a run was admitted from changes no record of that run and no
  outcome. No station exit, no gate and no outcome reads a delivery of
  this kind, and the runtime makes no request to the code-scanning API.
  The run's `verify` runs its locked checks and the runtime's own pinned
  scanners, as for every run.
- **A run names its alert.** From a run's admission record, the candidate,
  and from the candidate the repository and the alert's number, are read
  with no other lookup, and the run's report prints them.
- **Real deliveries first.** The extractor's fixtures are deliveries
  captured from GitHub and kept under `docs/proof/r48/`, made as R30's
  were: a scratch repository, a webhook that subscribes to
  `code_scanning_alert` alone and points at a host that does not resolve,
  alerts raised by uploading an analysis, and each delivery read back from
  the webhook's own log. At least: an alert created on the default branch;
  one created on another branch; one that appeared in the default branch
  after it was created elsewhere; one fixed; one reopened by a later
  analysis; one closed by a person; and one alert with a security severity
  and one without. The token and the repository are the maintainer's. See
  "Where the unit stops for the maintainer", point 1.

---

## Contract amendments, landed in this unit's pull request

- **A-R48-02:** `TriggerKind` gains `'scan-alert'`
  (`packages/core/src/run/types.ts`), with its entry in the kind set
  (`packages/core/src/policy/constants.ts`).
- **A-R48-03:** `FIELD_SCHEMAS` gains `scan-alert` with the four fields
  above, and `CHAR_CLASSES` gains `alert-severity`
  (`packages/core/src/trigger/schemas.ts`).
- **A-R48-04:** `TriggerSubscription` gains `severities: string[]`
  (`packages/core/src/policy/types.ts`). R111, in review as this is
  written, adds `producers` to the same record; whichever lands second
  keeps both.
- **A-R48-05:** `BUG_FIX_KINDS` gains `'scan-alert'`, which amends
  A-R16-01's "valid on `issue` alone". The registry entry
  `I4.bug-fix-template-valid-on-issue-alone` is replaced by one that names
  both kinds and still refuses `bug-fix` on `post-merge`, `ci-failure`,
  `deploy-status` and `scheduled`, and as a schedule's template.

`source`, `transport`, `UntrustedText`, `UntrustedPayload`,
`CandidateRecord`, `TriggerDecision` and the refusal causes do not change.
Nothing in `packages/vault/src/types.ts`, the sandbox contract or a
driver's contract changes.

---

## Where the unit stops for the maintainer

Each is a question in the amendment's pull request, with a recommendation.
The unit does not build the extractor against fixtures written by hand: it
starts with point 1.

1. **The captured deliveries.** A scratch repository with code scanning
   on, and a token that can add a webhook and upload an analysis, are a
   person's to provide, as R30's were. Until `docs/proof/r48/` holds the
   deliveries, every path under `alert` in this spec is a claim. Four of
   them decide a deliverable: whether `appeared_in_branch` and `reopened`
   carry a time of the event's own, or only the alert's first
   `created_at`; whether the webhook's rule carries a security severity or
   only the rule's own; whether `repository.default_branch` is in the
   body; and whether `commit_oid` is the analysed commit on each of the
   three actions read. Where a capture differs from this spec, the unit
   stops and says so before changing either. If only a `created` delivery
   carries a fresh time, the other two actions would always be `stale`,
   and that is a stop, not a limit to record.
2. **Which alerts are read.** The default branch's, as above. The
   alternative is every reference, a pull request's among them.
3. **The severity list.** Required, with none implied, as above. The
   alternative is no list, with the budget as the only bound.
4. **Trust.** `anonymous`, as above. The alternative is that the
   subscription names the trust its alerts are given.
5. **The fields.** Four, as above. The alternative adds the rule's id and
   the instance's file and line, as the nightly scanners' candidates
   carry, under a new class that admits a slash.
6. **`bug-fix` on a second kind.** As above. A-R16-01 chose one kind
   deliberately, so widening it is named here and not folded into the
   schema's amendment.

---

## Out of scope

- Any model reading an alert, to sort it, summarise it, or draft from it
  (D-A-DD-04), and an intent or any part of one taken from an alert.
- The rule's id, name, description, tags and help, the instance's file,
  line and message, the tool's name and version, and every URL, as fields.
- Alerts on a pull request's reference or on any branch but the default.
- Reading an alert as evidence: a `fixed` alert as proof of a fix, an
  alert raised after a merge as a signal against the change in `observe`,
  and a gate that waits for a scan.
- Calling the code-scanning API: listing alerts, reading one, uploading an
  analysis, and dismissing or reopening an alert when a candidate is
  dismissed or a run merges.
- Starting a run from an alert with no person. No trigger starts a build
  (D-A-TF-01).
- Secret-scanning alerts and Dependabot alerts, which are other events
  with other shapes, and any scanner's own webhook.
- Any source but GitHub, and any transport but a signed webhook.
- Joining candidates that name one alert. A reopened alert records a
  second candidate, and a person dismisses it as `duplicate`.
- A bug-fix run admitted from one of the runtime's own nightly findings,
  whose candidate is recorded under its job's template.
- A budget per kind or per subscription.
- The `issue`, `post-merge`, `ci-failure` and `deploy-status` schemas and
  their branches of the extractor, which do not change.
- Exposing the service to the internet, and the webhook's settings on
  GitHub, which are the operator's, as R22 left them.

---

## Conformance

Each is a registry assertion that fails when the capability it covers is
deleted (I8). None needs a model, a container, or a request to GitHub: the
deliveries are the captured ones, re-signed under a test secret.

- `I7.scan-alert-extracts-its-fields-only`: a captured alert on the
  default branch yields exactly the four fields. A marker placed in the
  rule's id, name and description, the instance's file and message, the
  tool's name, every URL and the sender's login is in no decision, no
  candidate field, no log line and no answer. A field outside its class
  refuses the delivery, naming the field.
- `I4.scan-alert-needs-its-grant`: a delivery on a subscription whose kind
  is not enabled is `not-enabled`; an alert of a severity the subscription
  does not list, one with no severity, and one on a reference that is not
  the default branch are each `ignored` with nothing extracted. A policy
  whose `scan-alert` subscription lists no severity, lists one twice, or
  lists a value outside the seven, or whose other subscription lists any,
  does not validate.
- `I5.scan-alert-time-is-the-bodys`: a delivery with no readable time is
  refused as a schema defect; one past the policy's age is `stale`, and
  the same body sent again is `replayed`; an `updated_at` that is present
  and unreadable is refused though `created_at` is fresh.
- `I5.scan-alert-unread-actions-record-nothing`: a `fixed` delivery, a
  dismissal and a person's reopening are each `ignored`, whatever their
  time, and record no candidate.
- `I4.scan-alert-trust-is-anonymous`: the candidate's trust is `anonymous`
  under every ceiling. A run from it is refused, with the cause `trust`,
  under a floor above `anonymous`, and is narrowed where `narrowBelow`
  is above it.
- `I4.bug-fix-template-valid-on-its-kinds`, replacing
  `I4.bug-fix-template-valid-on-issue-alone`: `bug-fix` validates as the
  template of `issue` and of `scan-alert`, and on `post-merge`,
  `ci-failure`, `deploy-status` and `scheduled`, and as a schedule's
  template, the policy is refused, naming the path. What the replaced
  entry asserts of `runTemplates` is kept word for word.
- `I7.scan-alert-starts-nothing`: a delivery records one candidate, counts
  against the budget, starts no run and seats no model. A policy that
  routes the kind to `observe-signal` or to a job template does not
  validate.
- `I7.scan-alert-run-sends-no-alert-text`: in a bug-fix run admitted from
  an alert candidate, no driver request holds a marker placed in the
  delivery's body, nor any of the four fields' values.
- `I3.scan-alert-fix-is-judged-by-its-reproduction`: a bug-fix run from an
  alert candidate with a supplied spec or supplied tests is refused at
  admission; its drafted tests with no required check that declares
  `reproduces` and `onBase: 'fails'` are refused at `test-design`; and a
  `fixed` delivery for the same alert, recorded while the run is open,
  leaves every record and the derived outcome of the run byte for byte
  what they are without it.
- `I2.scan-alert-run-names-its-alert`: from the admission record of a run
  admitted from an alert candidate, the repository and the alert's number
  are read, and they are the delivery's; the run's report prints them.
- `I5.scan-alert-lineage-is-the-runtimes`: an alert whose commit is a
  merge commit a run recorded yields a candidate one deeper than that run,
  and a run from it past `maxTriggerDepth` is refused; an alert on a
  commit no run merged is depth 0.
- `I7.no-cast-outside-extractor` passes with its list unchanged.

---

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- `docs/proof/r48/` holds the captured deliveries named under "Real
  deliveries first" and the script that made them, and every delivery the
  registry entries above send is read from that directory:
  `git grep -n "proof/r48" -- packages/conformance/src` names it
- `git grep -n "'scan-alert'" -- packages/core/src/run/types.ts packages/core/src/trigger/schemas.ts`
  prints the kind, its schema and its place in `BUG_FIX_KINDS`
- a policy file with a `scan-alert` subscription that lists a severity
  validates, and one that lists none does not
- a policy with no `scan-alert` subscription produces the same records,
  the same answers on `POST /events/<subscription>` and the same refusals
  as on `v2` before the unit: the existing trigger, bug-fix and
  deploy-signal entries pass, and the one replaced entry is the only one
  whose text changed
- `git diff --stat origin/v2...HEAD -- packages/api/src/run.ts packages/api/src/validate.ts packages/vault/src/types.ts`
  prints nothing, or the unit's decision record says which line changed
  and why
- `git grep -n "scan-alert" -- examples/` prints nothing: the example
  policy enables no such kind and names no such subscription
- `README.md` says how an alert subscription is granted, which alerts it
  lets through, and that a fix is judged by a check shown failing on the
  base and never by the scanner; `docs/plan/R22-triggers.md` names the
  kind and its schema where it names the others; the pull request names
  each document it changed (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/run/types.ts`,
`packages/core/src/policy/types.ts` and `packages/conformance/` are
protected, so the pull request carries the `gate-change` label and the
squash body carries `Gate-Change: acknowledged`. A change under
`packages/api` changes the key of the composed line's paid report; the
unit is expected to make none, and says so in its pull request if it does.

**Invariants.** I1: a candidate is written by the runtime, and no agent
holds the store. I2: whether a defect is fixed is what the runtime derived
from checks it ran, and neither a model's word nor a scanner's. I3: the
check that judges the fix is locked before `build` and was shown failing
on the base; the alert is not an artifact the run is judged by. I4: an
alert reaches a record only through a subscription that lists its
severity, and a run from it only under the kind's cap, floor and template.
I5: an unreadable time, a field out of class and an empty commit are
refused, and an unlisted or unknown severity lets nothing through. I7:
four typed fields cross from the body, and no text of an alert reaches a
prompt, a template or a record's field. I8: each claim above has an
assertion that fails when it is deleted. I9: the surface is the API's
route. I10: the kind, the class and the key are plain names.

**Known limits, stated now.** A candidate names an alert and holds
nothing of what it says: the person who admits a run reads the alert on
GitHub, or in the candidate's stored body, and what they write as the
intent is theirs. An alert is believed only as far as a candidate: whoever
can upload an analysis to the repository, a workflow in it among them, can
raise one of any severity, up to the budget, and nothing signed says which
tool or which workflow did. A burst of alerts spends the budget every kind
shares, and a delivery refused for the budget is not sent again by GitHub,
so its alert becomes a candidate only if a later event names it. An alert
first raised on a pull request reaches the default branch as
`appeared_in_branch`, which the captures must show carries a fresh time.
An alert whose severity the subscription does not list is ignored however
serious its rule's description reads. A reopened alert is a second
candidate. The lineage is one deeper only where the analysed commit is the
merge commit a run recorded: an alert first seen at a later commit is
depth 0. A fix that makes the reproduction pass may leave the scanner's
alert open, and one that closes the alert may not be a fix; the line
answers for the first and says nothing about the second.
