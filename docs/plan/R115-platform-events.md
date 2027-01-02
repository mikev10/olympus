# R115 — A rollback and an error-rate alert are read from a platform's own events

**Unit:** R115 (M3, maintainer)
**Depends on:** R30 Hosting-platform integration
**Blocks:** nothing named yet. [#111](https://github.com/mikev10/olympus/issues/111) closes when this unit and R114 have both merged or been declined.

R30 records whether a deploy succeeded or failed, from the deployment
status GitHub relays. Two things
[#111](https://github.com/mikev10/olympus/issues/111) asks for are not
deployment statuses and GitHub delivers neither: production moved back to
an earlier deployment, and the platform's own alert that the deployed
application is returning errors. They are a hosting platform's own events,
signed in the platform's own way.

This unit adds a second sender to the signed-webhook path, reads three of
its events, and records each as an observation tied to a commit. It starts
nothing, seats no model, and gives Olympus no way to start, stop, promote
or roll back a deploy (D-A-LC-03).

Written by the amendment A-R115-01 (`docs/decisions/R115.md`), drafted by
the nightly agent and checked against the code on `v2` at aea4a61. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
says the spec is written once the maintainer has named the first platform,
which the code cannot answer. Nothing in the repository or on #111 names
one. This spec is written for Vercel, and **merging the amendment is what
names it** (decision 1). Everything under "What holds whichever platform
is named" stands for any platform. Everything that names Vercel is written
from its documentation, not from a delivery, and the unit's first step
replaces each such statement with a captured one.

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `TriggerKind` is a closed set of seven: `human`, `ci-failure`, `review-feedback`, `post-merge`, `scheduled`, `issue`, `deploy-status` | `core/src/run/types.ts:41`; `core/src/policy/constants.ts:47` | a platform's event is none of them; a new kind is a contract amendment (runs 4 and 5) |
| A subscription's `source` is the literal `'github'` and its `transport` the literal `'signed-webhook'`, and the validator reads each as that one value | `core/src/policy/types.ts:180-181`; `core/src/policy/validation.ts:740-741` | the path admits one sender; a second is a contract amendment (run 2) |
| A subscription's keys are a closed record of nine | `validation.ts:120-122`, `:736` | a grant of projects is a new key (run 3) |
| The transport is GitHub's scheme: the header is `sha256=` and 64 hex characters, the HMAC-SHA256 of the body alone | `triggers/src/webhook.ts:15`, `:23-30` | a signature of another length or algorithm verifies nothing (runs 9 and 10) |
| The route reads one header, `x-hub-signature-256` | `api/src/http/server.ts:781` | where the header is chosen by the subscription's source |
| Intake hands every verified body to GitHub's extractor | `api/src/intake.ts:114` | where the extractor is chosen by the subscription's source (run 12) |
| A delivery is refused at the first check it fails, in a fixed order: signature, replay by the body's digest, kind enabled, the body's own time and its fields, then its route | `intake.ts:97-134` | the order a platform's delivery keeps |
| Each kind's time comes from a field inside the signed body, and a missing one is refused | `triggers/src/github.ts:117-132`, `:154-156` | a platform's event needs a signed time of its own |
| One file reads `UntrustedPayload.raw`, through the one cast the cast scan allows | `triggers/src/github.ts:146`; `conformance/src/registry/i7.ts:44` | a second extractor is a second allowed file, and the scan's list is a gate path |
| `observe-signal` is valid on three kinds, and one of them, `deploy-status`, takes no other template | `core/src/trigger/schemas.ts:60`, `:63`; `validation.ts:866-871` | the lines that let a platform's event be a signal and nothing else (run 4b) |
| Intake and the signal job each name the three signal kinds by hand | `intake.ts:125`; `api/src/nightly.ts:242` | two more places a new kind is added |
| A kind's fields are a closed set, each held to a byte cap and a character class; `deploy-status` holds a deployment as a decimal of at most 19 bytes | `core/src/trigger/schemas.ts:237-244` | a platform's deployment id is not a number and needs a class of its own (run 8) |
| `recordSignal` refuses fields that name no commit, and attributes by the run whose recorded merge commit that is | `api/src/observe.ts:78-79`, `:96` | a signal is tied to a change by a commit, and by nothing else |
| An observation's `change` is a commit and is never null | `vault/src/types.ts:1618-1625` | an event the runtime cannot tie to a commit has no observation to be |
| The signal named `rollback` is git's: a later commit that inverts the change, found by diff. One counted makes the change `failed` | `vault/src/types.ts:1550`; `api/src/outcomes.ts:742`, `:753` | a platform's rollback needs a form of its own, or it enters the escaped rate unasked |
| A failed deploy signal is counted apart and makes no change `failed` | `outcomes.ts:757-758`; A-R30-01 | the rule this unit follows for its own signals (decision 5) |
| A signal's identity, so one recorded twice counts once, is its change, its kind, its commit and a kind's own values | `outcomes.ts:709-714` | each new form needs its own values there |
| A plan's entry is a check or `{ "deploy" }`, and both of a plan's lists hold at least one entry | `vault/src/types.ts:704-720`; `api/src/observation-plan.ts:42-62` | a platform's signal is a third form of entry |
| A plan naming an environment no enabled subscription lists is refused at admission | `observation-plan.ts:123-134` | the rule a platform entry follows |
| An environment is judged at the window's close from the signals the store holds, and from nothing fetched | `observation-plan.ts:272-291`, `:315`; `observe.ts:211-214` | how a platform entry is judged |
| The history walk reads the default branch's first-parent chain from a checkout | `api/src/history.ts:78`, `:98`; `observe.ts:264` | the walk can say which changes lie between two commits; a delivery cannot |
| R30 records GitHub's id for a deployment and extracts none of its URLs | `triggers/src/github.ts:14-18`, `:231-234` | nothing the store holds today names a platform's own deployment id |
| A subscription's secret is a host variable with the prefix `FACTORY_WEBHOOK_`, resolved on the host | `validation.ts:146`, `:742`; `intake.ts:95-96`; `docs/guide/configuration.md:39` | a platform's signing secret is named the same way |
| The API listens on `127.0.0.1` unless the host says otherwise | `api/src/host/config.ts:40`, `:180` | reaching it from a platform is the operator's tunnel, as R22 left it |
| This project's own proof run met one hosting platform, Vercel, which refused to build the previews of the pull request the run opened | `docs/guide/previews.md:77-85` | the one platform a run of the line has been seen beside |

## Run for this spec

In the container this was drafted in (Linux, Node 22.24.0, no Docker
daemon), by two scratch tests under `packages/core/test/` and
`packages/api/test/`, removed afterwards and in no commit. No model was
called and no request went to a platform.

1. The default policy with `deploy-status` enabled, routed to
   `observe-signal`, and one GitHub subscription listing `production` and
   `app:vercel` validates.
2. The same with `source: vercel`: "expected 'github', found the string
   "vercel"".
3. The same with a `projects` key: "unknown key; the keys allowed here are
   id, kind, source, transport, secret, trustCeiling, labels, environments,
   producers".
4. The same with `kind: deploy-rollback`: "expected a trigger kind". 4b.
   `deploy-status` routed to `intake-candidate`: "'deploy-status' takes
   'observe-signal' and no other template".
5. `deploy-rollback` in `enabled`: "expected a trigger kind".
6. `checkFields('deploy-status', …)` with no commit: `commit` `missing`.
7. The same with a state of `rolled_back`: `state` `over-cap`.
8. The same with a deployment of `dpl_8GZAbc123`: `deployment`
   `out-of-class`.
9. A body shaped as Vercel documents a `deployment.rollback`, with the
   HMAC-SHA1 of the body as 40 hex characters in the header, as Vercel
   documents its signature: `signatureVerifies` is false.
10. The same 40 characters behind `sha256=`: false.
11. The same body signed as GitHub signs: true. The verifier is sound; it
    is GitHub's.
12. `extractGithub` on that body under a `deploy-status` subscription:
    refused, `(timestamp)` `missing`. A platform's body that reached the
    extractor would be refused there, never read as a deploy.

## The platforms read, on 2027-01-02

Nine platforms' own documentation was read for two things: a webhook that
means production was rolled back, and one that means the platform itself
raised an alert on errors, each signed over the body. The author of this
spec read Vercel's pages and the webhook page of Netlify, of Render and of
Heroku. A helper read the rest through a page reader that summarises, and
they were not read again: Netlify's observability page, Render's page on
rollbacks, Heroku's on releases and on metrics, and every page of
Cloudflare, Railway, Fly.io, AWS Amplify and Google.

| Platform | A rollback, as a webhook | An error alert, as a webhook | How a delivery is signed |
|---|---|---|---|
| Vercel | `deployment.rollback` | `alerts.triggered`, from a monitor linked to the webhook | HMAC-SHA1 of the body, hex, in `x-vercel-signature` |
| Netlify | "Deploy restored", which is also sent for a roll forward | none: its observability page lists alerting as not available | a JWS in `X-Webhook-Signature` holding the body's SHA-256, sent only where a secret is set |
| Render | none: a rollback is a new deploy, and the body of `deploy_ended` holds an id and a status | none; `server_failed` is the nearest | HMAC-SHA256 of id, timestamp and body, as the Standard Webhooks project specifies |
| Heroku | none of its own: a rollback is a new release under `api:release` | none: threshold alerts go to email, PagerDuty and the dashboard | HMAC-SHA256 of the body, base64, in `Heroku-Webhook-Hmac-SHA256` |
| Cloudflare | none listed for Pages or Workers | none for Pages or Workers | not signed: the secret is sent as a header |
| Railway | none found | none: CPU, memory and volume monitors only | not signed, by its own page |
| AWS Amplify, Google Cloud Run and Firebase App Hosting, Fly.io | no signed webhook found in the pages read | — | — |

Vercel is the only one of the nine whose documentation shows both events
as signed webhooks.

## What Vercel's documentation says, read on 2027-01-02 and not captured

Nothing below was run against Vercel. "Setting Up Webhooks" and "Configure
alerts" were read whole, as the pages' own markdown. The "Webhooks API
Reference" was read as excerpts through a documentation index, so a row it
holds may be missing here. The unit's first step replaces each row with a
captured delivery, and corrects this spec where one differs.

| Statement | Page |
|---|---|
| Account webhooks are on the Pro and Enterprise plans, at most 20 a team, each for chosen events and chosen projects; the secret is shown once, when the webhook is created | "Setting Up Webhooks" (last updated 2026-09-16) |
| Every event is a JSON POST of `id`, `type`, `createdAt`, `payload` and `region`; `createdAt` is milliseconds since the epoch | the same page |
| `x-vercel-signature` is the HMAC-SHA1 of the raw body under the webhook's secret, as hex. No timestamp and no delivery id is signed or sent beside it | "Webhooks API Reference", "Securing webhooks" |
| `deployment.rollback` "occurs when Vercel accepts an instant rollback request", and may arrive "before traffic finishes switching". Its payload holds `team.id`, `user.id`, `project.id`, `fromDeploymentId` ("the deployment being replaced"), `toDeploymentId` ("the deployment being restored") and the two deployments' URLs, each possibly null. **No commit, no repository and no environment** | "Webhooks API Reference" |
| `deployment.promoted` is sent "after a production deployment is promoted to start serving production traffic", automatically after a build or by the promote command, and "does not include rollbacks". Its payload holds `team.id`, `user.id`, `deployment.id`, `deployment.meta` ("a Map of deployment metadata"), `deployment.url`, `deployment.name`, two dashboard links, `project.id`, `plan` and `regions` | "Webhooks API Reference"; "Setting Up Webhooks" |
| The reference does not list the keys of `deployment.meta`. The command-line page filters deployments by a metadata key `githubCommitSha`, and its deploy command lets whoever deploys add metadata of their own | "vercel list"; "vercel deploy" |
| After a rollback the platform stops assigning the production domains to new deployments until someone promotes one | "Instant Rollback" (read by the helper) |
| Alerts are on the Pro and Enterprise plans. The built-in error monitor and a custom monitor over request metrics need Observability Plus. A webhook made as a monitor's destination receives `alerts.triggered` for the monitors linked to it and no others, and has a signing secret of its own, verified the same way | "Configure alerts" (last updated 2026-12-15) |
| The built-in error monitor triggers "when a route's five-minute error count is unusually high compared to its recent baseline", on 5xx by default. A custom monitor can hold "a ratio, such as error rate" to a fixed threshold over 5 minutes, 15 minutes, an hour or a day. The same page has a usage monitor, which is not about errors | the same page |
| `alerts.triggered` holds `teamId`, `projectId`, `projectSlug`, `teamSlug`, `startedAt` ("when the anomaly started", milliseconds), a link, `groupId`, `severity` (`low`, `medium`, `high`, `critical`), `level`, `initialSeverity`, and a list `alerts`, each with `startedAt`, `title`, `unit`, `formattedValues`, `count`, `average`, `stddev`, `zscore`, `zscoreThreshold`, `alertId`, `type` and `metric`. **No deployment and no commit.** The values `type` takes are not listed | "Webhooks API Reference" |
| Nothing read says whether a failed delivery is sent again, or in what order deliveries arrive | — |

---

## Where the entry and the code differ

- **"How each event is attributed to a merge commit."** Neither event
  names a commit. A rollback names two of the platform's deployment ids,
  and an alert names a project and a time. R30's records hold GitHub's id
  for a deployment and none of its URLs, so nothing in the store joins a
  platform's deployment to a commit. The one place the pages read put
  the commit a deployment was built from is the deployment's metadata,
  which a promotion carries. So this unit reads a third event, the
  promotion, and that is what makes the other two attributable
  (decision 2).
- **"A rollback."** The store already has a signal named `rollback`: a
  commit that inverts the change, found in git, and one of them makes the
  change `failed`. The platform's rollback moves traffic and changes no
  commit. It is a different fact and gets a form of its own.
- **"An error-rate alert."** The platform's built-in error monitor is an
  anomaly in an error count, not a rate over a threshold; a rate is a
  custom monitor. Both arrive as `alerts.triggered`, and so does a usage
  alert that is not about errors. What tells them apart is a field whose
  values the documentation does not list.
- **"A subscription that grants it in policy."** A subscription carries
  one kind and one secret, and the three events have three schemas. So
  the grant is three subscriptions, each a webhook of its own on the
  platform with its own secret, and each lists the projects it lets
  through.

---

## What holds whichever platform is named

These do not depend on decision 1. Where the maintainer names another
platform, they stand, and the sections that name Vercel are written again
by an amendment.

- **A sender is a value of `source`, and a kind belongs to one sender.**
  The validator refuses a platform's kind on a `github` subscription and a
  GitHub kind on the platform's. `transport` stays `signed-webhook`, and
  the secret is still a host variable with the `FACTORY_WEBHOOK_` prefix.
- **The verifier and the extractor are chosen by the subscription's
  source**, never by a header, a path or anything in the body. Each
  sender's header verifies nothing on the other's subscription. An empty
  secret verifies nothing.
- **The order of checks is R22's.** Signature over the exact bytes,
  replay by the body's digest, kind enabled, the body's own signed time
  against `maxDeliveryAgeMs`, then the fields.
- **A grant inside the subscription.** A platform subscription lists the
  projects whose events it lets through, at least one. An event for any
  other is `ignored`, with nothing extracted.
- **Typed fields and nothing else.** Each event has a closed schema, every
  value held to a byte cap and a character class. No URL, name, title,
  slug, person or free text of a body reaches a record, a log line, an
  answer or a prompt (I7).
- **A signal and nothing else.** Each kind takes `observe-signal` and no
  other template. A delivery records at most one observation, no
  candidate, starts no run, seats no model and counts against no budget.
- **Attribution is by commit identity, derived by the runtime, and it
  fails closed.** An event is recorded against a commit only where signed
  deliveries the store already holds say which commit that is. Where they
  do not, the delivery is `ignored` and no observation is written: never
  a guess, never the nearest commit, never a commit read from a URL or a
  name.
- **Nothing is fetched and nothing is written to the platform.** A signal
  is a delivery or it is nothing. The host holds no credential for the
  platform.
- **Counted apart.** The new signals make no change `failed` and enter no
  rate R8a defines (decision 5).
- **Captured deliveries first.** The extractor's and the verifier's
  fixtures are real deliveries, kept under `docs/proof/r115/` with the
  signing secret replaced by a test secret and the bodies signed again.

---

## Deliverables

### Part 1: a promotion and a rollback are observations

- **A source for them.** A subscription's `source` is `github` or
  `vercel`. Three kinds belong to `vercel` and to no other source:
  `deploy-promotion`, `deploy-rollback` and `error-alert`.
- **A grant inside the subscription.** `projects`: the platform's project
  ids, at least one on a `vercel` subscription, none twice, and none on a
  `github` one. Absent from a policy file, it is empty. `labels`,
  `environments` and `producers` are empty on a `vercel` subscription.
- **The signature, checked as R22 checks GitHub's.** On a `vercel`
  subscription the route reads `x-vercel-signature` and no other header.
  It is 40 lower-case hex characters or the delivery is `unverified`. The
  HMAC-SHA1 is computed over the exact bytes under the subscription's
  secret and compared in constant time before anything parses the body.
- **The extractor.** A second file in `triggers`, the only other reader
  of `raw`, reads a verified body in this order:
  - a body that is not JSON, or not an object, is refused as a schema
    defect;
  - `createdAt` is the signed time: a whole number of milliseconds, or the
    delivery is refused; further from the runtime's clock than
    `maxDeliveryAgeMs`, it is `stale`;
  - a `type` that is not the subscription's kind's event is `ignored`:
    `deployment.promoted` for `deploy-promotion`, `deployment.rollback`
    for `deploy-rollback`, `alerts.triggered` for `error-alert`;
  - a project the subscription does not list is `ignored`, and nothing
    more of the body is read.
- **A promotion's fields.** `project`, `deployment` (the platform's id)
  and `commit`, read from the one metadata key the captures show the
  platform's own Git integration writes, and held to the class every
  commit is held to. No other key of the metadata is read. A promotion
  whose body names no commit is `ignored`: a deployment made from no
  commit says nothing about a change.
- **A rollback's fields.** `project`, `from` and `to`: the deployment
  replaced and the deployment restored. Neither URL is read.
- **The records.** `ObservationSignal` gains two forms.
  - `promoted`: the commit, the signed time, the project and the
    deployment. Attributed as R30 attributes: to the run whose recorded
    merge commit it is, or kept beside the runs.
  - `platform-rollback`: recorded against the commit the store's
    `promoted` record holds for `from`. It carries the signed time, the
    project, both deployment ids, and `restored`: the commit the store
    holds for `to`, or null where it holds none. Where the store holds no
    promotion for `from`, or its promotions for `from` name more than one
    commit, the delivery is `ignored`.
- **A deployment the store was never told of is not looked up.** A
  promotion that was delivered before the subscription existed, or never
  delivered, leaves a later rollback of that deployment `ignored`.
- **The same event twice counts once.** A signal's identity holds the
  deployment for a promotion and the two deployments for a rollback, with
  the signed time, so a second delivery whose bytes differ adds a record
  and no count.

### Part 2: a rollback covers every change it took out of production

Built after Part 1, and only if decision 3 stands.

- **The walk spreads it.** A rollback from a deployment of commit F to a
  deployment of commit T took every change after T, up to and including
  F, out of production. Delivery records it against F alone, since a
  delivery reads no git. The history walk, which reads the default
  branch's first-parent chain, writes one `platform-rollback` record for
  each other change on the chain after T and before F, naming the same
  two deployments and the same signed time, before it closes any window
  in that walk.
- **Fails closed.** Where `restored` is null, or T is not on the
  first-parent chain before F, nothing is spread and the record against F
  stands alone.
- **A record says how it was found.** `found` is `delivery` or `chain`,
  so a reader can tell the change a deployment was built from and a
  change that lay under it.

### Part 3: an error alert is an observation

Built after Part 1, and only if decision 4 stands.

- **The fields.** `project`, `started` (the body's `startedAt`, whole
  milliseconds) and `severity`, held to the four values the platform
  lists. No title, unit, link, slug, count or threshold is read.
- **Only an alert about errors.** The extractor reads each entry's `type`
  against two closed sets fixed from the captures: the values an error
  monitor sends, and the values a monitor that is not about errors sends.
  A delivery with an entry of the first set is recorded. One whose
  entries are all of the second is `ignored`. One with an entry in
  neither set is refused as a schema defect, never read as quiet (I5).
- **Attributed by what the store says was serving.** The commit is the
  one the store's records say was serving the project's production at
  `started`: the last `promoted` or `platform-rollback` record for that
  project whose signed time is not after `started`. A promotion gives its
  own commit; a rollback gives `restored`. Where there is no such record,
  or the last one is a rollback whose `restored` is null, the delivery is
  `ignored`. An alert is never recorded against the deployment a rollback
  replaced.
- **The record.** `ObservationSignal` gains `error-alert`: the commit,
  `started` as its time, the project, the serving deployment and the
  severity.

### Part 4: a plan may name them, and the report counts them

- **The form.** An entry of a plan's `regressed` list may be
  `{ "platform": "rollback", "project": "<id>" }` or
  `{ "platform": "error-alert", "project": "<id>" }`. Neither is valid in
  `works`: no delivery can show that something did not happen.
  `rollback.regressed` may index one, with `consecutive` 1, as for an
  environment.
- **Refused where nothing can deliver it.** A plan that names a project no
  enabled subscription of that kind lists is refused at admission, naming
  it, and a drafted one is sent back.
- **Judged from the store.** At the window's close the entry is
  `regressed` where a signal of that kind for that project is recorded
  for the change before the close, and `missing` where there is none. It
  is never `working`.
- **The record.** A `plan-signal` for a platform entry names the entry,
  and carries the signal's deployment and time where it is `regressed`.
- **The report.** A change's outcome carries `platformRollbacks` and
  `errorAlerts`, and `olympus outcomes` prints both beside
  `deployFailures`. Neither makes a change `failed` or enters a rate.

---

## Contract amendments, landed in this unit's pull request

- **A-R115-02:** `TriggerKind` gains `'deploy-promotion'`,
  `'deploy-rollback'` and `'error-alert'`
  (`packages/core/src/run/types.ts`), with their entries in the kind set
  (`packages/core/src/policy/constants.ts`).
- **A-R115-03:** `FIELD_SCHEMAS` gains the three kinds with the fields
  above; `CHAR_CLASSES` gains a class for the platform's ids and one for
  a severity; `SIGNAL_KINDS` and `SIGNAL_ONLY_KINDS` gain the three
  (`packages/core/src/trigger/schemas.ts`).
- **A-R115-04:** `TriggerSubscription.source` gains `'vercel'`, and the
  subscription gains `projects: string[]`
  (`packages/core/src/policy/types.ts`).
- **A-R115-05:** `ObservationSignal` gains `promoted`,
  `platform-rollback` and `error-alert`, and a `plan-signal` may name a
  platform entry (`packages/vault/src/types.ts`).
- **A-R115-06:** a plan entry may be
  `{ platform: 'rollback' | 'error-alert'; project: string }`
  (`packages/vault/src/types.ts`).

`transport` stays the literal it is. `ObservationRecord`, `TriggerDecision`
and the refusal causes do not change. Nothing in the sandbox contract or a
driver's contract changes.

R33 (chat as a trigger source) is open and also widens `source`
(A-R33-04). Whichever of the two merges second adds its value to the union
the first left, its pairing to the validator, its header to the route and
its extractor to the cast scan's list. Neither depends on the other.

---

## Decisions the maintainer confirms

Merging the amendment takes each recommendation. To choose otherwise,
change the line here before merging. Decision 1 is the one the entry
reserves: naming another platform is not a one-line change, and the
sections that name Vercel would be written again by the next amendment.

1. **The first platform.** **Recommended: Vercel.** It is the only one of
   nine read that documents both events as signed webhooks, and it is the
   one platform this project's own run has been seen beside
   (`docs/guide/previews.md:77-85`). Against: account webhooks need its
   Pro plan and the error monitor needs Observability Plus; its signature
   is HMAC-SHA1 with no signed timestamp; neither event names a commit.
   The other answers: Netlify, which sends a signed "deploy restored" and
   has no alerts at all; Heroku, which sends a rollback as one more
   release; Render, whose body names neither a rollback nor a commit.
2. **A third event is read, so the other two can be tied to a commit.**
   **Recommended: yes**, the promotion, with its commit from the
   deployment's metadata. The other answers: a call to the platform's API
   when a rollback arrives, which needs a token on the host and a request
   the entry's out-of-scope list comes close to ("polling a platform");
   or the deployment's URL matched against the URL in GitHub's deployment
   status, which is text and may be null.
3. **Which changes a rollback is recorded against.** **Recommended: every
   change it took out of production** (Part 2). A rollback over three
   merges undid all three, and the one that caused it need not be the
   last. Recording it against the last alone leaves the cause reading
   clean, which is the error this project exists to catch; recording it
   against all three says of each only that production was moved off it,
   which is true, and it enters no rate. The other answer strikes Part 2
   and states the limit.
4. **The alert is built, and tied to what the store says was serving.**
   **Recommended: yes, as Part 3.** This is the closest call. An alert
   names no deployment, so its commit is the runtime's derivation and is
   only as complete as the platform's deliveries: a promotion that never
   arrived ties a later alert to an older commit. And capturing one needs
   a paid add-on. The other answer strikes Part 3, and the unit is then
   the rollback alone, with the alert declined or left to a later unit.
5. **Counted apart.** **Recommended: neither signal makes a change
   `failed`**, as A-R30-01 settled for a failed deploy. A rollback on the
   platform is one person's decision about production and may cover
   changes that were sound; an alert is the platform's statistics. If the
   answer is that a platform rollback does count, it is one line in
   `changeOutcome` and its assertion.

## Where the unit stops for the maintainer

1. **The captured deliveries.** A team on the platform's Pro plan, a
   scratch project connected to a scratch repository, three webhooks and
   a route to the host are a person's to create, and the error monitor
   needs Observability Plus. Until `docs/proof/r115/` holds the captures,
   every statement under "What Vercel's documentation says" is a claim.
   The unit builds Part 1 against fixtures written from the
   documentation, each marked as not captured, and is not done until the
   captures replace them. Four facts decide a deliverable:
   - **whether a promotion's signed body names the commit, and under which
     key.** If no captured promotion does, the unit stops: nothing can be
     tied to a commit from signed deliveries alone, and that is an
     amendment, not a workaround;
   - whether a body tells a deployment the platform built from a Git push
     from one a person or a token made with the command line, which can
     carry metadata of its own choosing;
   - what `type` an error monitor's alert, a custom ratio monitor's and a
     usage monitor's each carry;
   - whether a delivery is sent again, and with the same bytes.
   Where a capture differs from this spec, the unit stops and says so
   before changing either.
2. **What the captures may cost.** Nothing here is run under a paid plan
   without the maintainer's word.

---

## Out of scope

- More than one platform, and the platform's integration webhooks, which
  are signed with an integration's secret.
- Polling a platform, and any call to its API: a deployment is not looked
  up, and an alert is not read back.
- Any write to a platform: starting, stopping, promoting or rolling back
  a deploy, and acting on a plan's rollback condition, which is recorded
  and never executed (D-A-LC-03).
- Previews (R114).
- The platform's other events: a deployment created, succeeded, failed or
  cancelled, since R30 reads a deploy's result from GitHub; rolling
  releases; firewall, usage and domain events; and an alert's end, which
  the pages read do not show.
- Whether a failed deploy counts in the escaped rate, which A-R30-01
  settled: it does not. And any change to what makes a change `failed`,
  unless decision 5 is answered otherwise.
- The `deploy-status`, `ci-failure`, `post-merge` and `issue` schemas and
  GitHub's extractor and verifier, which do not change.
- A chat source (R33).
- Exposing the service to the internet: the tunnel and TLS are the
  operator's, as R22 left them.
- What the test drafter and its critic are told, and the plan rubric.

---

## Conformance

Each is a registry assertion that fails when the capability it covers is
deleted (I8). None needs a model, a container, or a request to the
platform.

- `I5.platform-signature-is-verified`: a captured delivery signed again
  under the test secret verifies; one byte changed in the body or the
  signature does not; the body's HMAC-SHA256 in the platform's header
  does not; GitHub's header on a `vercel` subscription and the platform's
  on a `github` one are `unverified`; an empty secret verifies nothing.
- `I4.platform-event-needs-its-grant`: a delivery for an id with no
  subscription is refused before its body is read; with the kind not
  enabled it is `not-enabled`; for a project the subscription does not
  list it is `ignored` with nothing extracted. A policy whose `vercel`
  subscription lists no project or carries a GitHub kind, or whose
  `github` subscription lists a project or carries a platform's kind,
  does not validate.
- `I7.platform-event-extracts-its-fields-only`: each event yields exactly
  its kind's fields. A marker placed in every other string of the body,
  the URLs, names, slugs, titles, links, the person's id and the other
  keys of the metadata, is in no record, no decision, no log line and no
  answer. A field outside its class refuses the delivery, naming the
  field and never the value.
- `I5.platform-event-is-its-kinds-alone`: a body whose `type` is another
  event's is `ignored`; a body with no whole-number `createdAt` is
  refused; one past the age is `stale`; a promotion that names no commit
  is `ignored`.
- `I7.platform-event-starts-nothing`: a delivery records at most one
  observation and no candidate, and counts against no budget. A policy
  that routes any of the three kinds to a template other than
  `observe-signal` does not validate.
- `I2.platform-rollback-attributed-by-commit`: a rollback whose replaced
  deployment the store holds a promotion for is recorded against that
  promotion's commit, for the run whose merge commit it is or beside the
  runs, and carries the restored commit or null. One whose replaced
  deployment the store holds no promotion for is `ignored` and no
  observation is written. Nothing in the body names a run or a commit.
- `I2.platform-rollback-covers-what-it-undid` (Part 2): after a walk,
  each change on the first-parent chain between the restored commit and
  the replaced one has a record marked `chain`, and one whose window that
  walk closes has it before the close; with `restored` null, or the
  restored commit off the chain, none is written.
- `I5.error-alert-is-about-errors` (Part 3): an alert with an entry of an
  error type is recorded; one whose entries are all of a listed other
  type is `ignored`; one with an entry of an unlisted type is refused.
- `I5.error-alert-names-what-was-serving` (Part 3): an alert is recorded
  against the commit of the last promotion or restoration not after its
  start; with none, or after a rollback whose restored commit is unknown,
  it is `ignored`; it is never recorded against the replaced deployment's
  commit.
- `I5.plan-platform-entry-needs-a-subscription`: a plan naming a project
  no enabled subscription of that kind lists is refused at admission, and
  a drafted one is sent back, each naming it. A platform entry in `works`
  does not parse.
- `I5.plan-platform-missing-is-not-working`: with no counted signal the
  entry is `missing`; a signal recorded after the close is not counted;
  no input makes the entry `working`.
- `I3.plan-platform-judged-from-the-store`: the judgement reads the plan
  and the signals from the Vault alone, and a body's text reaches
  neither.
- `I2.platform-signals-enter-no-rate`: over one store, the change-failure
  rate and every other rate R8a defines are the same with the new signals
  and without them, and `platformRollbacks` and `errorAlerts` count them.
- `I7.no-cast-outside-extractor` allows the second extractor's file and
  no other, and is not loosened otherwise.
- The assertions that hold `observe-signal` to three kinds
  (`core/src/policy/validation.ts:866-871`) are changed to name six, and
  none is deleted.

---

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- `docs/proof/r115/` holds a captured promotion made by a Git push, a
  captured rollback and, unless Part 3 is struck, a captured alert from
  an error monitor and one from a usage monitor; and no fixture of the
  extractor or the verifier is marked as not captured:
  `git grep -n "not captured" -- packages/triggers packages/conformance`
  prints nothing
- `git grep -n "'deploy-rollback'" -- packages/core/src/run/types.ts packages/core/src/trigger/schemas.ts`
  prints the kind and its schema
- a policy file with the three `vercel` subscriptions validates; one with
  `source: vercel` on a GitHub kind does not
- a policy with no `vercel` subscription produces the same records, the
  same answers on `POST /events/<subscription>` and the same refusals as
  on `v2` before the unit: the existing trigger and deploy-signal entries
  pass unchanged
- `git grep -n "vercel" -- examples/` shows the example policy enables
  none of the three kinds and names no such subscription
- `olympus outcomes` on a store that holds a platform rollback and an
  error alert prints both counts, and the escaped rate over the same
  store is what it was without them (unless decision 5 is answered
  otherwise)
- `docs/guide/configuration.md` says how the three subscriptions are
  granted and what each records; `docs/plan/R22-triggers.md` names the
  second source where it names the first, `docs/plan/R8-observe.md` and
  `docs/plan/R30-deploy-signals.md` name the new signals where they name
  the others, and R30's spec no longer lists rollbacks and alerts as not
  built; the pull request names each document it changed (`CLAUDE.md`,
  working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/run/types.ts`,
`packages/core/src/policy/types.ts`, `packages/vault/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Invariants.** I2: each signal is the platform's report under its
signature, recorded by the runtime; which commit it is about is derived by
the runtime from signed deliveries it already holds and from git, and no
model and no payload names a run. I3: a plan's platform entry is locked
with the plan and judged from the store. I4: an event reaches a record
only through a subscription that lists its project. I5: a signature that
does not verify, a missing time, an alert of an unknown type and an event
the store cannot tie to a commit are refused, refused, refused and
`ignored`, never recorded against a guess; no signal is never `working`.
I7: typed fields cross from the body and its text goes nowhere. I8: each
claim above has an assertion that fails when it is deleted. I9: the
surface is the API's route. I10: the kinds, the source, the fields and the
signals are plain names.

**Known limits, stated now.** A deployment promoted before its
subscription existed, or whose promotion the platform never delivered, is
unknown to the store, and a rollback of it is `ignored`. The platform
documents no retry, so a delivery missed while the host was down is
missed. A rollback is recorded when the platform accepts the request,
which may be before traffic moved. The commit a promotion names is the
platform's word for a deployment it built from a push, and the deployer's
word for one made with the command line: a workflow that holds a token for
the platform can promote a deployment that claims another commit, and a
later rollback or alert is then tied to the wrong change. Nothing signed is
known to tell the two apart until the captures say. An alert's commit is
what the store believed was serving, so it is wrong wherever a promotion
is missing. The built-in error monitor reports an unusual count, not a
rate over a threshold; a rate needs a custom monitor the operator writes.
An alert says when the errors started and never that they stopped. A
plan's platform entry can read `regressed` or `missing` and never
`working`: silence from a platform is not evidence. The signature is
HMAC-SHA1, the one scheme the platform documents, with no signed
timestamp: replay is the body's digest and staleness is the body's own
`createdAt`, as for GitHub. A project whose id falls outside the class
cannot be granted.
