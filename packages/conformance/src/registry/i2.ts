import { UNIT_ENTRIES } from './units.js';
import { R73_ASSERTIONS } from './review-depth.js';
import { R31_ASSERTIONS } from './panel.js';
import { compileError, external } from '../kit/assert.js';
import { ENFORCEMENT_DECISIONS_RECORDED } from './decisions.js';
import { OUTCOMES_DERIVED_FROM_RUN_RECORDS, REPORT_TOKEN_EFFICIENCY_FROM_USAGE_RECORDS, RUN_REPORT_READS_ONLY_RECORDS, STATION_FLOW_DERIVED_FROM_RUN_RECORDS } from './integration.js';
import { R4_I2 } from './parallel.js';
import { INVARIANTS, type InvariantEntry } from '../kit/types.js';
import { R17_I2 } from './security.js';
import { UNMET_EXPECTATION_FAILS_THE_GATE } from './adapters.js';
import { HTTP_VERDICT_JUDGED_OUTSIDE_THE_PRODUCT, HTTP_PROBE_SHARES_NETWORK_NOT_FILESYSTEM } from './http.js';
import { R3_ASSERTIONS } from './browser.js';
import { CALL_RECORDED_BEFORE_IT_IS_MADE, COST_IS_RUNTIME_METERED, RESUME_DERIVES_STATE_FROM_THE_VAULT } from './line-assertions.js';
import { ESCALATION_DECIDED_FROM_FAILED_GATES, RELAY_BOUND_TO_TIER_MODEL } from './tier.js';
import { SEAT_IDENTITY_IN_RUN_STATE } from './separation.js';
import { STATUS_DERIVED_FROM_CHECK_RESULTS, TASK_RESULT_KEY_SET_ENFORCED, UNSTARTED_CHECK_IS_IN_THE_EVIDENCE } from './verification.js';
import { READINESS_OUTCOME_IS_RUNTIME_DERIVED } from './readiness.js';
import { VAULT_LISTS_EVERY_RUN } from './local-vault.js';
import { ADMISSION_RECORDS_THE_DETECTED_STACK } from './outcomes.js';
import { CODEX_RELAY_METER_AGREES_WITH_SESSION } from './codex.js';
import { R53_I2 } from './harness-image.js';
import { TELEMETRY_IS_DRAWN_FROM_RUNTIME_RECORDS } from './telemetry.js';
import { BASE_RESULTS_ARE_THE_RUNTIMES, RESUME_READS_THE_BASE_RECORD } from './base-run.js';
import { R20_I2 } from './roles.js';
import { R13A_I2 } from './nightly.js';
import { R8A_I2 } from './observe.js';
import { R11_I2 } from './learning.js';
import { R8B_I2 } from './observe-plan.js';
import { R30_I2 } from './deploy-signals.js';
import { R8A_REVIEW_I2 } from './observe-review.js';
import { R13B_I2 } from './nightly-review.js';
import { R25_ASSERTIONS } from './property.js';
import { R28_ASSERTIONS } from './findings.js';
import { R58_I2 } from './refusals.js';
import { R41_I2 } from './enforcement-record.js';
import { PREVIEW_CHANGES_NOTHING_JUDGED } from './preview.js';

/** I2: The runtime derives status; the model never reports it. */
export const I2: InvariantEntry = {
  title: INVARIANTS.I2,
  assertions: [
    // R121: the entries of every unit file under units/, gathered without naming one.
    ...UNIT_ENTRIES.I2,
    // R31: the review panel.
    ...R31_ASSERTIONS.I2,
    ...R73_ASSERTIONS.I2,
    // R53: the image every driver call ran in, by content (A-R53-01).
    ...R53_I2,
    // R20: the role compiler.
    ...R20_I2,
    // R13a: the nightly checks that call no model.
    ...R13A_I2,
    ...R8A_I2,
    ...R11_I2,
    ...R8B_I2,
    ...R30_I2,
    ...R8A_REVIEW_I2,
    // R13b: the nightly reviewers.
    ...R13B_I2,
    ...R25_ASSERTIONS.I2,
    // R28: a review seat's findings are located and never move its status; outcomes are the runtime's or a person's.
    ...R28_ASSERTIONS.I2,
    // R17: security at the gate.
    ...R17_I2,
    // R4: parallel task execution.
    ...R4_I2,
    READINESS_OUTCOME_IS_RUNTIME_DERIVED,
    RUN_REPORT_READS_ONLY_RECORDS,
    REPORT_TOKEN_EFFICIENCY_FROM_USAGE_RECORDS,
    compileError({
      id: 'I2.task-result-has-no-status',
      title: 'TaskResult and AgentClaim have no status, passed, success, verdict, ok, or exitCode field',
      fixture: 'i2/task-result-has-no-status.ts',
    }),
    compileError({
      id: 'I2.task-status-lives-in-run-state',
      title: 'Task carries no status; RunState.tasks is the only place it can be read from',
      fixture: 'i2/task-status-lives-in-run-state.ts',
    }),
    compileError({
      id: 'I2.evidence-collected-by-runtime',
      title: 'EvidenceBundle.collectedBy admits only "runtime" and the bundle has no pass/fail field',
      fixture: 'i2/evidence-collected-by-runtime.ts',
    }),
    compileError({
      id: 'I2.gate-verdict-single-source',
      title: 'GateResult has one verdict and no second boolean to disagree with it',
      fixture: 'i2/gate-verdict-single-source.ts',
    }),
    compileError({
      id: 'I2.records-are-readonly',
      title:
        'RunState, TaskResult, and AgentClaim cannot be mutated after construction: status, station, references, events, and the claim are read-only, and a new state is a new record',
      fixture: 'i2/records-are-readonly.ts',
    }),
    compileError({
      id: 'I2.check-result-declares-expectation',
      title:
        'CheckResult.expectation is required, null for a check with none; a held expectation carries no mismatch and a failed one at least one',
      fixture: 'i2/check-result-declares-expectation.ts',
    }),
    RESUME_DERIVES_STATE_FROM_THE_VAULT,
    UNMET_EXPECTATION_FAILS_THE_GATE,
    // P11: an HTTP verdict is drawn from a client the product cannot replace, and made on the host.
    HTTP_VERDICT_JUDGED_OUTSIDE_THE_PRODUCT,
    HTTP_PROBE_SHARES_NETWORK_NOT_FILESYSTEM,
    // R3: a browser verdict is drawn from a browser the product cannot replace, and made on the host.
    ...R3_ASSERTIONS.I2,
    STATUS_DERIVED_FROM_CHECK_RESULTS,
    TASK_RESULT_KEY_SET_ENFORCED,
    UNSTARTED_CHECK_IS_IN_THE_EVIDENCE,
    // P13: what a call cost is collected by the runtime from the relay, never taken from the driver's report.
    COST_IS_RUNTIME_METERED,
    // I1a: a call is on record before it is made, so a process stop during it is a lost reading, not a silence (D-I1a-12).
    CALL_RECORDED_BEFORE_IT_IS_MADE,
    // P14: every enforcement decision, by cause, recorded by the runtime for the component that made it.
    ENFORCEMENT_DECISIONS_RECORDED,
    // R58: a run a station refused reads refused, from the decision record.
    ...R58_I2,
    // R14: the tier rises only from the failed gates run state counts, and the relay serves only the tier's model.
    ESCALATION_DECIDED_FROM_FAILED_GATES,
    // R9: every seat's identity, role, driver, and model, is the runtime's record.
    SEAT_IDENTITY_IN_RUN_STATE,
    RELAY_BOUND_TO_TIER_MODEL,
    // R2: a rate over every run reads the set the store names, never one a caller chose.
    VAULT_LISTS_EVERY_RUN,
    OUTCOMES_DERIVED_FROM_RUN_RECORDS,
    // R116: time in station, waiting in station, and runs in flight, from station entries and the approval record.
    STATION_FLOW_DERIVED_FROM_RUN_RECORDS,
    // R18: a rate is kept per stack, the stack being what admission's adapter detection found.
    ADMISSION_RECORDS_THE_DETECTED_STACK,
    // R12: every span is drawn from a record the runtime wrote and timed by its clock.
    TELEMETRY_IS_DRAWN_FROM_RUNTIME_RECORDS,
    // R26: the Responses meter agrees with the Codex session it counted (A-R26-01).
    CODEX_RELAY_METER_AGREES_WITH_SESSION,
    // P13's paid control: the meter counts what the session used, so a reading of zero is not a meter that looked nowhere (I8).
    external({
      id: 'I2.relay-meter-agrees-with-session',
      title: "the relay's reading of a session equals the CLI's own account of it, class by class, so the meter is not blind to what the session used",
      level: 'runtime',
      package: '@olympus-ai/driver-claude-code',
      file: 'test/invariants.test.ts',
    }),
    // I1a's paid run: on the composed host, every real call is metered by the relay the line provisioned, and its record names the runtime's model.
    external({
      id: 'I2.line-usage-is-metered-and-names-its-model',
      title:
        "every usage record of a real driver call on the composed host is metered by the relay the line provisioned, and names the model the runtime resolved the scope's tier to, never the driver's own account",
      level: 'runtime',
      package: '@olympus-ai/api',
      file: 'test/paid/line.paid.test.ts',
    }),
    // R15: the base run's results are the runtime's, and a resume reads them rather than running them again.
    BASE_RESULTS_ARE_THE_RUNTIMES,
    RESUME_READS_THE_BASE_RECORD,
    // R41: the latest decision is the last recorded, and the record is read whole, referenced or not.
    ...R41_I2,
    // R32: a person's read-only view of a run's change, at a gate.
    PREVIEW_CHANGES_NOTHING_JUDGED,
  ],
  pending: [],
};
