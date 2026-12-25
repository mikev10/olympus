# @olympus-ai/triggers

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1

## 5.0.0

### Minor Changes

- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
- 178d62a: The trigger framework (R22). Work enters the factory from a signed GitHub
  webhook or a daily schedule as an intake candidate a person reads and may
  admit. Nothing a trigger delivers starts a build or becomes an intent.
  
  - `core`: `TriggerKind` gains `'issue'` (A-R22-01). `TriggerPolicy` gains
    `subscriptions`, `schedules`, `maxDeliveryAgeMs`, and `candidateExpiryMs`,
    and `taskTemplate` takes a `TemplateId` from the closed registry (A-R22-02).
    The validator refuses a non-human kind enabled without its whole route.
    Field schemas per kind, `checkFields`, and `admitTrigger`, the trigger check
    admission makes for every kind, `human` included.
  - `triggers`: `TriggerEvent.extracted` is the kind's typed record (A-R22-03).
    The HMAC-SHA256 signature check, and the GitHub extractor, which is the only
    reader of `UntrustedPayload.raw`.
  - `vault`: the intake store. A trigger decision and its candidate are one
    write under the body's digest. Refused-delivery counts, and the admitted and
    expired marks. `AdmissionRefusal` gains `trigger-refused` and
    `candidate-expired`, and `AdmissionRecord` names the candidate a run came
    from (A-R22-04, A-R22-05).
  - `api`: admission reads the trigger policy, and `RunRequest.candidate`
    admits a run from a candidate, once. Routes: `POST /events/<subscription>`,
    the one route outside the local token, plus `GET /intake` and
    `GET /intake/<id>`. The daily schedule records missed firings. The host
    reads each subscription's secret from a `FACTORY_WEBHOOK_*` variable.
  - `conformance`: the sink lint rule `i7/no-untrusted-sink`, and twelve trigger
    assertions. The three pending I7 entries are registered.
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.

### Patch Changes

- 7c760a5: F2 review amendments. `Task.status` is removed; `RunState.tasks` is the sole
  authority for task status. `PolicyDocument` (sparse, as authored) is split from
  `Policy` (total, as resolved and stored in the Vault), with
  `PolicyEngine.resolvePolicy` between them; an approval the document omits
  resolves to `human-required`, never `auto`. The I7 note on
  `TriggerEvent.extracted` now states that the field is unconstrained pending
  per-kind field schemas.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [b92b5a6]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [999f431]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [96924ab]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [d160cc7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
  - @olympus-ai/core@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [96924ab]
  - @olympus-ai/core@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
- 178d62a: The trigger framework (R22). Work enters the factory from a signed GitHub
  webhook or a daily schedule as an intake candidate a person reads and may
  admit. Nothing a trigger delivers starts a build or becomes an intent.
  
  - `core`: `TriggerKind` gains `'issue'` (A-R22-01). `TriggerPolicy` gains
    `subscriptions`, `schedules`, `maxDeliveryAgeMs`, and `candidateExpiryMs`,
    and `taskTemplate` takes a `TemplateId` from the closed registry (A-R22-02).
    The validator refuses a non-human kind enabled without its whole route.
    Field schemas per kind, `checkFields`, and `admitTrigger`, the trigger check
    admission makes for every kind, `human` included.
  - `triggers`: `TriggerEvent.extracted` is the kind's typed record (A-R22-03).
    The HMAC-SHA256 signature check, and the GitHub extractor, which is the only
    reader of `UntrustedPayload.raw`.
  - `vault`: the intake store. A trigger decision and its candidate are one
    write under the body's digest. Refused-delivery counts, and the admitted and
    expired marks. `AdmissionRefusal` gains `trigger-refused` and
    `candidate-expired`, and `AdmissionRecord` names the candidate a run came
    from (A-R22-04, A-R22-05).
  - `api`: admission reads the trigger policy, and `RunRequest.candidate`
    admits a run from a candidate, once. Routes: `POST /events/<subscription>`,
    the one route outside the local token, plus `GET /intake` and
    `GET /intake/<id>`. The daily schedule records missed firings. The host
    reads each subscription's secret from a `FACTORY_WEBHOOK_*` variable.
  - `conformance`: the sink lint rule `i7/no-untrusted-sink`, and twelve trigger
    assertions. The three pending I7 entries are registered.
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.

### Patch Changes

- 7c760a5: F2 review amendments. `Task.status` is removed; `RunState.tasks` is the sole
  authority for task status. `PolicyDocument` (sparse, as authored) is split from
  `Policy` (total, as resolved and stored in the Vault), with
  `PolicyEngine.resolvePolicy` between them; an approval the document omits
  resolves to `human-required`, never `auto`. The I7 note on
  `TriggerEvent.extracted` now states that the field is unconstrained pending
  per-kind field schemas.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [b92b5a6]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [999f431]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [d160cc7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
  - @olympus-ai/core@5.0.0-rc.0
