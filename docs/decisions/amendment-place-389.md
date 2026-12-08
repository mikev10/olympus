# Decisions: place-389 (amendment)

## Amendment: cost options for operators get units

### D-A-BL-21: #389 becomes R100, R101 and R102

Confirmed by the maintainer on 2026-12-08, in the session that opened #389:
the recommendation was three units, all after the publish, and the
maintainer asked for it as recommended. `v2` holds unit ids up to R99 and
decision ids up to D-A-BL-20, and no amendment is open, so this one is 21.

- **Problem:** #389 records four things an operator cannot do: ask for a
  cheaper service tier, fall back between routes to one model, name the
  reviewing family in the policy, and seat a Google model through a driver
  of its own. An issue with no unit is not owned
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open").
- **Verified before deciding:** (1) no file under `packages/drivers/*/src`
  mentions a service tier, and "fallback" appears there only where a driver
  refuses to run without its sandbox provider. (2) The role type in
  `packages/core/src/policy/types.ts` holds `tierByStation` and
  `escalation` and no field for a driver, a model or a family. (3) Seats are
  given to drivers by the host's environment: `FACTORY_CODEX_SEATS` and
  `FACTORY_ENDPOINT_CONFIG` in `packages/api/src/host/config.ts`. (4) The
  endpoint driver's family is the operator's declaration
  (`packages/drivers/openai-compatible/src/config.ts`). (5) The drivers are
  `claude-code`, `codex` and `openai-compatible`; none is for a Google
  model.
- **Not verified:** which providers the three drivers reach offer a cheaper
  tier, and whether a Google model can be driven inside the sandbox by a
  command-line agent or only by an API. R100 and R102 each settle theirs at
  start, and R102 ends without a driver if neither route meets the
  conformance suite.
- **Chosen:** three units, M2, after the publish. R100: a cheaper tier and
  a second route, every attempt recorded. R101: the policy names the family
  that reviews, as a constraint checked at admission. R102: a driver for a
  Google model. Each links #389, which closes when the last merges.
- **Rejected:** *one unit:* driver behaviour, a policy contract change and
  a new driver share no code and would be reviewed as one bundle too large
  to read. *The policy selecting the driver for a seat:* it would move seat
  assignment out of the host's configuration, a larger change than the
  issue asks for; a constraint the host's seats are checked against gives
  the operator the same assurance and fails closed. *Falling back to
  another model when a route is refused:* a quiet change of model is what
  failing closed forbids. *A subscription as a route:* it is how this
  project's own reviews are now paid for, on one machine with a person
  signed in, and nothing a service can rely on.
- **Reverse:** remove the three rows, their sections and their mention in
  "The order to daily use", run `node scripts/unit-status.ts write`, and
  return #389 to `needs-triage`.
