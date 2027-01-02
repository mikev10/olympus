/**
 * The Vault: the runtime-only store for everything an agent must not be able
 * to alter. I1: no agent writes here, at every level, in every role. Enforced at
 * the mount layer (sandbox MountTable), not in application code.
 *
 * VaultRef and VaultRefKind live in core (run/types.ts) because run state
 * holds them; IntegrityViolation lives in integrity because it produces them.
 * The Vault stores both.
 */
import type {
  AgentClaim, ApprovalKey, AutonomyLevel, BaseRefusalPart, CompiledRole, DraftCondition, DraftRef, DraftStation, IndependenceGrade, ModelIdentity, ModelTier, Policy, PolicyRefusal,
  RecordCategory, RejectionReason, ReviewCategory, RoleId, Run, RunId, RunState, SeatIdentity, StationId, StationRefusal, TaskId, TaskResult, TreeCategory, VaultRef,
  AuthorTrust, CandidateId, CandidateSchema, FieldDefect, JobTemplateId, RunTemplateId, SchemaKind, TemplateId, TriggerAdmissionCause, TriggerLineage,
  NarrowedScope, NarrowingCause, Proportion,
} from '@olympus-ai/core';
import type { CheckResult, IntegrityViolation, TamperReport } from '@olympus-ai/integrity';
import type { EgressConnection, EgressLog, MeterReading } from '@olympus-ai/sandbox';

/**
 * I3: an agent may not be judged by an artifact it can write. Specs and
 * acceptance tests are hashed into a LockManifest before `build` and
 * re-verified at every station transition; a mismatch is a failing
 * LockVerdict, never a warning.
 */
export interface LockEntry {
  path: string;
  sha256: string;
  lockedAt: string;
  lockedBy: StationId;        // 'spec' or 'test-design'
}

export interface LockManifest { runId: RunId; entries: LockEntry[]; }

export type LockVerdict =
  | { ok: true }
  | { ok: false; tampered: Array<{ path: string; expected: string; actual: string }> };

/** A required or optional check that produced no result, and why. No exit code is invented for it (A-P6-02). */
export interface UnstartedCheck {
  readonly checkId: string;
  readonly reason: string;
}

/**
 * One path the task changed, as the runtime collected it by comparing the tree
 * it handed the task with the tree the task left. `sha256` is the content
 * after the change, or null for a removal (A-P6-03).
 */
export interface DiffEntry {
  readonly path: string;
  readonly change: 'added' | 'removed' | 'modified';
  readonly sha256: string | null;
}

/**
 * The runtime's dependency install a set of checks ran over (A-R34-02): made
 * from the tree's lockfile in a sandbox of the runtime's, never a seat's, and
 * copied into the tree the checks ran over in place of every dependency tree
 * it held (D-R34-03). I2: every field is the runtime's.
 */
export interface InstallRecord {
  readonly stack: string;
  readonly lockfile: string;
  /** The installer's image, `name@sha256:<digest>`, and the argument vectors it ran, in order (A-R29-02). */
  readonly image: string;
  readonly steps: ReadonlyArray<readonly string[]>;
  /** The environment every step ran with, as its installer declares it: settings an installer reads from there decide the install as its arguments do (A-R84-01). */
  readonly env: Readonly<Record<string, string>>;
  /** The lockfile installed, and the base's at the same path, or null where the base holds none. */
  readonly lockfileSha256: string;
  readonly baseLockfileSha256: string | null;
  /** The lockfile's diff against the base's, by package key: what the change adds, removes, or re-pins. */
  readonly lockfileDiff: { readonly added: readonly string[]; readonly removed: readonly string[]; readonly changed: readonly string[] };
  /** The digest of every dependency tree the install wrote. */
  readonly installedTreeSha256: string;
  /**
   * Every link the lockfile declares from a dependency tree to a workspace
   * member of the tree, by where it is written and what it points at
   * (A-R45-01): the directories of the tree the checks loaded as packages.
   * Empty for a tree that is one package.
   */
  readonly links: ReadonlyArray<{ readonly path: string; readonly target: string }>;
  /**
   * The run whose sandbox made this install (R62, D-R62-05). A run that
   * installed for itself names itself; one that took a copy of an install an
   * earlier run published names that run, whose record holds the install's
   * sandbox and every host it asked for.
   */
  readonly madeInRun: RunId;
  readonly collectedBy: 'runtime';
}

/**
 * The declared checks (D-R15-02) as the runtime ran them over the base, at the
 * `test-design` exit and before any driver was invoked (D-A-BF-01). Written
 * once per run and draft: a resume reads this rather than running them again,
 * so the base a run or a draft was judged against is the one it was first
 * judged against. I2: every field is the runtime's.
 */
export interface BaseRunRecord {
  readonly runId: RunId;
  /**
   * The hash of the test draft whose checks ran over the base plus its files,
   * or null for checks the run was admitted with (R19). A record written
   * before R19 carries none, and is read as null.
   */
  readonly draft: string | null;
  /** The digest of the tree the checks ran over: the base the runtime snapshotted at admission. */
  readonly baseTreeSha256: string;
  /** One result per declared check that produced one, in the manifest's order. */
  readonly checks: readonly CheckResult[];
  /** Every declared check that produced no result, and why; never counted as a failure. */
  readonly unstarted: readonly UnstartedCheck[];
  /**
   * The install the checks ran over, or null where none was made: the base
   * declares no dependencies (D-R34-04), or its install was refused or failed,
   * which each unstarted check names. A record written before R34 carries none,
   * and is read as null.
   */
  readonly install: InstallRecord | null;
  readonly collectedBy: 'runtime';
}

export interface EvidenceBundle {
  runId: RunId;
  taskId: TaskId;
  baseCommit: string;                 // evidence is void if the base moves
  /** The digest of the tree admitted as base. `baseCommit` alone does not name it: a working copy can differ from its commit (A-P6-03). */
  baseTreeSha256: string;
  /** The declared checks as they ran over the base before build, so review sees each fail before the change and pass after it. */
  baseRun: VaultRef;
  /** What the checks ran over: base, every diff accepted before this task, and this one. */
  diff: readonly DiffEntry[];
  diffSha256: string;
  checks: CheckResult[];
  /** Every check that produced no result. A required one here has failed the gate. */
  unstarted: readonly UnstartedCheck[];
  claim: AgentClaim;                  // stored beside evidence, never merged into it
  claimEvidenceDiff: string[];        // I2: where the model's story and the facts differ
  /**
   * The runtime's reading of this task's diff, over the tree it was handed and
   * the tree it was verified in. Every finding escalates the `integrate` exit;
   * none decides the task's status (A-P7-03).
   */
  tamper: TamperReport;
  /**
   * What the task wrote under `node_modules`, by package directory, none of
   * it carried into the tree the checks ran over: they ran over the base's
   * dependency trees, so the change could not replace the runner judging it
   * (D-R15-05). Every entry escalates the `integrate` exit.
   */
  notCarried: readonly string[];
  /**
   * The runtime's install of the verified tree's lockfile, which the checks
   * ran over in place of every dependency tree base or task left, or null
   * where none was made: the tree declares no dependencies (D-R34-04), or its
   * install was refused or failed, which each unstarted check names (R34).
   */
  install: InstallRecord | null;
  collectedBy: 'runtime';             // literal type: no other value is representable
  driverProvenanceId: string;
  /**
   * The image the build call this bundle verifies ran in, copied from that
   * call's usage record, so a verdict is tied to the bytes that produced it
   * and not to the version `driverProvenanceId` names (A-R53-01).
   */
  harnessImage: HarnessImage;
  /**
   * The task's `starts` count for the build call this bundle verifies: the
   * `attempt` that call's usage record holds, read by the runtime from run
   * state (A-R49-03). A resume adopts a stored bundle only for the attempt
   * run state is on. `not-recorded` is how a bundle stored before R49 is
   * read; the Vault refuses to write one.
   */
  attempt: number | 'not-recorded';
  contractVersion: string;
}

/**
 * The image a driver call's sandbox was started from, as the runtime read it
 * from the container engine and never from a driver (I2, A-R53-01): its
 * content ID, `sha256:` and 64 hex digits. `no-sandbox` is a line with no
 * sandbox profile, which provisions no image. `not-recorded` is how a record
 * written before R53 is read; the Vault refuses to write one.
 */
export type HarnessImage = { readonly id: string } | 'no-sandbox' | 'not-recorded';

/**
 * What one driver call cost, as the runtime collected it: the reading the
 * sandbox's relay took after the sandbox stopped (A-P13-03). One per call —
 * every build attempt, a failed one included, and every review seat — so a
 * call that spent money and produced nothing still appears.
 *
 * I2: never taken from the driver's `TaskResult.usage`, which is the CLI's own
 * account from inside the sandbox. `collectedBy` is a literal for the reason
 * `EvidenceBundle`'s is. A call whose sandbox had no relay is `unmetered`, and
 * a total over it says so rather than counting it as free.
 */
export interface UsageRecord {
  runId: RunId;
  taskId: TaskId;
  station: StationId;
  /** The task's `starts` count for this call: which invocation of the task it was. */
  attempt: number;
  /**
   * The model the runtime resolved the call's tier to before it made the call
   * (A-I1a-01). I2: never `TaskResult.model`, the driver's account of itself.
   */
  model: ModelIdentity;
  /**
   * The role the call ran under, as admission pinned it: its id and the hash
   * of the version the run was admitted with (D-A-RC-04). A review seat runs
   * under `reviewer` whatever role its task names. I2: the runtime's, from the
   * admission record, never anything the driver returned.
   */
  role: RoleVersion;
  /**
   * The `provenanceId()` of the driver the call was made through, so a
   * seat's identity, role, driver, and model, is in the record (A-R9-01). I2:
   * the runtime's, from the driver it called. `null` is how a record written
   * before R9 is read; the Vault refuses to write one.
   */
  driver: string | null;
  reading: UsageReading;
  /**
   * When the call ran, by the runtime's clock: `startedAt` before the driver
   * was called, `endedAt` after its sandbox was torn down and read, null on a
   * `pending` record alone (A-R12-01). `not-recorded` is how a record written
   * before R12 is read; the Vault refuses to write one.
   */
  timing: CallTiming | 'not-recorded';
  /** The image this call's sandbox was started from (A-R53-01). */
  harnessImage: HarnessImage;
  collectedBy: 'runtime';
}

/** A driver call's start and end, by the runtime's clock (A-R12-01). */
export interface CallTiming {
  readonly startedAt: string;
  readonly endedAt: string | null;
}

/** One role at one version: what a call ran under. */
export interface RoleVersion {
  readonly id: RoleId;
  readonly sha256: string;
}

/**
 * What the relay counted, or `lost`: the call was made and its sandbox could
 * not be destroyed and read, so what it cost is unknown (A-I1a-04). A run
 * holding a lost reading is not resumed (D-P13-20).
 *
 * `pending` is written before the call is made, and a terminal reading for the
 * same task and attempt follows it. A `pending` with no terminal reading is a
 * call a process stop took before anything could be read, and is lost
 * (D-I1a-12).
 */
export type UsageReading = MeterReading | { readonly kind: 'lost'; readonly detail: string } | { readonly kind: 'pending' };

/**
 * A refusal returned before a run's first state, as admission returned it
 * (A-P14-01). Each arm keeps the typed fields a reader counts by; nothing here
 * is text a caller sent. An invalid request keeps each problem's path and
 * code and not its message, because a message can quote the request
 * (D-P14-06).
 */
export type AdmissionRefusal =
  | { readonly reason: 'invalid-request'; readonly problems: ReadonlyArray<{ readonly path: string; readonly code: string }> }
  | { readonly reason: 'unsafe-above-l1'; readonly requestedLevel: AutonomyLevel; readonly components: readonly string[] }
  | { readonly reason: 'cost-unapproved'; readonly requestedLevel: AutonomyLevel; readonly worstCaseUsd: number; readonly approvedCostUsd: number | null }
  | { readonly reason: 'controls-unavailable'; readonly requestedLevel: AutonomyLevel; readonly unavailable: readonly string[] }
  | { readonly reason: 'policy-refused'; readonly station: StationId; readonly role: RoleId | null; readonly refusal: PolicyRefusal }
  /**
   * The roles directory did not compile (D-A-RC-02). Each entry it refused,
   * by its name in the directory and the compiler's code, and not its
   * message; `.` is the directory itself.
   */
  | { readonly reason: 'roles-refused'; readonly refused: ReadonlyArray<{ readonly entry: string; readonly code: string }> }
  /** A seat with no role: every role the task graph names, and `reviewer`, that the directory does not define (D-A-RC-06). */
  | { readonly reason: 'role-undefined'; readonly roles: readonly RoleId[] }
  /**
   * The base's repository instructions were refused: each file the reader
   * refused, by its path in the base and the reader's code, and not its
   * message (A-R24-04, D-R24-05).
   */
  | { readonly reason: 'instructions-refused'; readonly refused: ReadonlyArray<{ readonly path: string; readonly code: string }> }
  | { readonly reason: 'refused'; readonly at: StationId; readonly refusal: StationRefusal }
  /** The trigger policy refused the run's trigger, for any kind, `human` included (A-R22-05, D-R22-06). */
  | { readonly reason: 'trigger-refused'; readonly cause: TriggerAdmissionCause }
  /** The candidate the run was asked from waited past the policy's window, and is recorded as expired (D-R22-04). */
  | { readonly reason: 'candidate-expired'; readonly candidate: CandidateId }
  /**
   * The run asked for a level above the readiness ceiling of its base commit
   * (A-R40-01): the level asked for, the ceiling, what holds it, and the
   * commit scanned. Subtractive only: no other refusal reads it.
   */
  /** A run above L0 with no readiness scan, refused rather than admitted on the policy terms alone (A-R40-02). */
  | { readonly reason: 'readiness-unscanned'; readonly requestedLevel: AutonomyLevel }
  | { readonly reason: 'readiness-refused'; readonly requestedLevel: AutonomyLevel; readonly ceiling: RecordedScanLevel; readonly heldBy: RecordedHeldBy; readonly commit: string };

/** The levels a readiness scan can derive: L3 is the M3 canary's, and no scan grants it (R1). */
export type RecordedScanLevel = Exclude<AutonomyLevel, 3>;

/** What holds a recorded ceiling: one probe, by the id the readiness package names it with, or the rule that no scan grants L3. */
export type RecordedHeldBy = { readonly kind: 'probe'; readonly probe: string } | { readonly kind: 'scan-limit' };

/**
 * The readiness term admission read (A-R40-01): the ceiling a scan of the base
 * commit derived, or that no scan ran and why. Never a caller's value: the
 * runtime writes the scan's derivation (I2). `not-scanned` leaves the policy
 * terms as they are and is recorded, so absence is visible rather than read
 * as clearance (F1).
 */
export type RecordedReadiness =
  | { readonly kind: 'scanned'; readonly level: RecordedScanLevel; readonly heldBy: RecordedHeldBy; readonly commit: string }
  /**
   * `level-zero`: an L0 run, which no ceiling is below. `no-scanner`: the request carried no scan port, which
   * only a record written before A-R40-02 holds; admission and resume refuse such a record above L0.
   */
  | { readonly kind: 'not-scanned'; readonly because: 'no-scanner' | 'level-zero' };

/**
 * The admission checks a resume repeats before the line runs, refused there
 * (D-P14-11), and the one only a resume makes: a call whose cost was lost is
 * not replayed on top of it (A-I1a-06). A review panel the host cannot fill, or
 * one a resume would seat one reviewer in twice, is refused as admission
 * refuses it (R31).
 */
export type ResumeRefusal =
  | Extract<AdmissionRefusal, { reason: 'unsafe-above-l1' | 'refused' | 'policy-refused' }>
  | { readonly reason: 'meter-lost'; readonly tasks: readonly TaskId[] };

/**
 * What a control decided, and which control it was. `decidedBy` is fixed by
 * the cause wherever one component alone can make it, so a decision cannot
 * be attributed to a component that does not make it. The runtime writes
 * every one of them on the decider's behalf: the station machine is pure and
 * the proxy is a container with no route to the Vault (D-P14-09).
 */
export type DecisionCause =
  /**
   * The runtime closed a merged run's observation window: `windowMs` had
   * passed since `mergedAt`, by the runtime's clock (R8a, D-A-OB-03). The
   * run's `window-closed` observation is `observation`; no model and no
   * approval decided it.
   */
  | {
      readonly cause: 'observation-closed';
      readonly decidedBy: 'observe';
      readonly observation: string;
      readonly windowMs: number;
    }
  /**
   * The nightly re-hash found a record of this run whose bytes no longer
   * hash to its name or to the hash the last night saw, one a ref names that
   * is missing, or a lock that no longer verifies (A-R13a-04). `record` is
   * the store-relative path; nothing is repaired here, which is the
   * operator's.
   */
  | {
      readonly cause: 'record-drift';
      readonly decidedBy: 'nightly';
      readonly record: string;
      readonly problem: RecordDriftProblem;
      readonly expected: string;
      readonly observed: string;
    }
  | { readonly cause: 'admission-refused'; readonly decidedBy: 'admission'; readonly refusal: AdmissionRefusal }
  | { readonly cause: 'resume-refused'; readonly decidedBy: 'admission'; readonly refusal: ResumeRefusal }
  /** `station-machine` for a refusal `nextStep` or a capability check returned, `line` for one the line made itself. */
  | {
      readonly cause: 'station-refused';
      readonly decidedBy: 'station-machine' | 'line';
      readonly refusal: StationRefusal;
      /**
       * The run state's version when the line returned the refusal, so a
       * reader can tell a refusal nothing was committed after from one the
       * run has moved past (A-R58-01). Absent on a park, which is read from
       * committed state, and on a record written before this field; a
       * refusal with none is never read as current.
       */
      readonly stateVersion?: string;
    }
  /** `principal` is what the caller authenticated, as `ApprovalGrant.approvedBy` records it; `draft` the draft it approved, or null (R19). */
  | { readonly cause: 'approval-granted'; readonly decidedBy: 'approval'; readonly key: ApprovalKey; readonly principal: string; readonly draft: DraftRef | null }
  /** `key` is null when what the caller sent was not an approval key; it is not stored, since it is the caller's text. */
  | {
      readonly cause: 'approval-refused';
      readonly decidedBy: 'approval';
      readonly key: ApprovalKey | null;
      /**
       * `draft-mismatch`: the approval named another draft than the one
       * waiting. `draft-invalid`: the draft waiting carries problems the
       * runtime would refuse to lock, so it can be rejected and not
       * approved (R19).
       */
      readonly reason: 'invalid-request' | 'not-awaiting' | 'draft-mismatch' | 'draft-invalid';
    }
  /**
   * A person's rejection of a draft (R19). `notes` says whether the rejection
   * carried notes, which are the approver's text and are kept with the attempt
   * in run state, not here; `reason` is the fixed-set reason at `test-design`.
   */
  | {
      readonly cause: 'approval-rejected';
      readonly decidedBy: 'approval';
      readonly key: ApprovalKey;
      readonly draft: DraftRef;
      readonly principal: string;
      readonly reason: RejectionReason | null;
      readonly notes: boolean;
    }
  /**
   * A draft sent back to its drafter, decided by the line from what the
   * runtime recorded (R19): an independent critic's findings, the base run's
   * refusal of its checks, or the runtime's own problems with it.
   */
  | {
      readonly cause: 'draft-sent-back';
      readonly decidedBy: 'line';
      readonly draft: DraftRef;
      readonly sentBack:
        | { readonly by: 'critic'; readonly critic: VaultRef; readonly findings: number }
        | { readonly by: 'base-run'; readonly baseRun: VaultRef; readonly checks: readonly BaseRefusalPart[] }
        | { readonly by: 'runtime'; readonly problems: ReadonlyArray<{ readonly path: string; readonly code: string }> };
    }
  /** The drafted floor raised a drafted exit to a person, naming each condition that failed (R19, D-A-DS-04). */
  | { readonly cause: 'draft-floor-applied'; readonly decidedBy: 'line'; readonly draft: DraftRef; readonly level: AutonomyLevel; readonly failed: readonly DraftCondition[] }
  /** One connection the egress proxy decided, read from its log after it stopped. `host` is the agent's choice: data, never a prompt (I7). */
  | { readonly cause: 'egress-connection'; readonly decidedBy: 'egress-proxy'; readonly connection: EgressConnection }
  /**
   * The runtime started a sandbox whose only route out is an egress proxy,
   * recorded before anything runs in it (A-R41-01). `sandbox` is an id the
   * runtime made for this record and its closing; it is not the provider's
   * handle. An opening with no `egress-closed` naming the same id is a
   * sandbox whose verdicts never reached the record.
   */
  | { readonly cause: 'egress-opened'; readonly decidedBy: 'line'; readonly sandbox: string }
  /**
   * That sandbox's proxy stopped and every connection it logged was written
   * as an `egress-connection` decision before this one (A-R41-01).
   * `connections` is the proxy's own count of what it decided.
   */
  | { readonly cause: 'egress-closed'; readonly decidedBy: 'egress-proxy'; readonly sandbox: string; readonly connections: number }
  /** A violation already recorded; the decision points at it rather than copying it (D-P14-08). */
  | { readonly cause: 'violation-recorded'; readonly decidedBy: 'line'; readonly violation: VaultRef }
  /** A driver call whose relay refused anything, pointing at its usage record (D-P14-05). */
  | {
      readonly cause: 'relay-refused';
      readonly decidedBy: 'model-relay';
      readonly usage: VaultRef;
      readonly refused: number;
      readonly exhausted: Extract<MeterReading, { kind: 'metered' }>['exhausted'];
    }
  /**
   * A task's next iteration raised one tier under an escalation grant,
   * decided by the line from the failed gates run state counts, never from
   * anything a model returned (A-R14-02, I2).
   */
  | {
      readonly cause: 'tier-escalated';
      readonly decidedBy: 'line';
      readonly from: ModelTier;
      readonly to: ModelTier;
      readonly failedGates: number;
    }
  /**
   * The accepted diff `diffSha256` names was classified by the policy's risk
   * classes before a review seat ran (A-R73-03): the classes its paths touch,
   * by name, each with how many of its paths matched, and the depth that
   * follows. Decided by the line from the policy and the diff alone, never
   * from anything a model returned (I2); once for each accepted diff, and not
   * where the policy names no class. `tier` and `approval` are null where no
   * touched class sets one; `seats` is the panel seats called for, 1 where
   * the policy names no panel.
   */
  | {
      readonly cause: 'review-classified';
      readonly decidedBy: 'line';
      readonly diffSha256: string;
      readonly classes: ReadonlyArray<{ readonly name: string; readonly matched: number }>;
      readonly tier: ModelTier | null;
      readonly seats: number;
      readonly approval: 'human-required' | null;
    }
  /**
   * `verify` found that a path `task` changed was also changed by the accepted
   * work of each task in `with` after `task` started. Decided by the line from
   * the trees the runtime built, before the conflict is committed, as a park
   * is; the task is rebuilt, or parks past the policy's bound (A-R4-03, I5).
   */
  /**
   * The run was narrowed (A-R10-03): at admission, by its author's trust or a
   * seated role's sensitive grant, or by the line, when a declared source's
   * input arrived. `scopes` is what each seated role narrowed to, and `level`
   * the ceiling every later exit reads its approval at. Recorded before the
   * narrowing is committed to run state (D-R10-03).
   */
  | {
      readonly cause: 'capability-narrowed';
      readonly decidedBy: 'admission' | 'line';
      readonly narrowing: NarrowingCause;
      readonly scopes: Readonly<Record<RoleId, NarrowedScope>>;
      readonly level: AutonomyLevel;
    }
  | {
      readonly cause: 'task-conflict';
      readonly decidedBy: 'line';
      readonly task: TaskId;
      readonly with: readonly [TaskId, ...TaskId[]];
      readonly paths: readonly [string, ...string[]];
    }
  /**
   * A driver or sandbox attempt that failed, recorded by the line before it
   * spends the retry or parks the task, so a park names what failed (#149,
   * D-R36a-05). Nothing here is a status: the attempt produced no result, and
   * the runtime's count of retries is what bounds it.
   */
  | { readonly cause: 'attempt-failed'; readonly decidedBy: 'line'; readonly failure: AttemptFailure }
  /**
   * A person opened a view of the run's change, recorded once the server in
   * the view's sandbox accepted a connection and before any read is forwarded
   * to it (A-R32-04). `preview` is an id the runtime made, which the closing
   * names; `principal` is who the token is, as an approval records it; `port`
   * the one port the view reaches; `diffSha256` the accepted diff whose tree
   * it shows, as that tree's evidence bundle names it. No read is recorded,
   * and nothing read is.
   */
  | {
      readonly cause: 'preview-opened';
      readonly decidedBy: 'preview';
      readonly preview: string;
      readonly principal: string;
      readonly port: number;
      readonly diffSha256: string;
    }
  /** That view ended, and why; `reads` is how many reads the sandbox's server answered through it (A-R32-04). */
  | { readonly cause: 'preview-closed'; readonly decidedBy: 'preview'; readonly preview: string; readonly reason: PreviewCloseReason; readonly reads: number }
  /**
   * A view that was asked for and not opened (A-R32-04). `startExitCode` is
   * what starting the policy's `serve` command exited with, where the refusal
   * came after the start; null otherwise. It is the start's, not the server's.
   */
  | {
      readonly cause: 'preview-refused';
      readonly decidedBy: 'preview';
      readonly principal: string;
      readonly reason: PreviewRefusalReason;
      readonly startExitCode: number | null;
    };

/**
 * Why a view ended. `requested`: the close route. `approved`, `rejected`,
 * `cancelled`: the gate it was opened at was decided. `time-limit`: the
 * grant's `maxOpenMs`. `sandbox-stopped`: its sandbox or its client ended
 * before that. `server-stopped`: the service stopped (A-R32-04).
 */
export type PreviewCloseReason = 'requested' | 'approved' | 'rejected' | 'cancelled' | 'time-limit' | 'sandbox-stopped' | 'server-stopped';

/**
 * Why a view was not opened (A-R32-04). `not-granted`: the admitted policy's
 * `preview` is null. `unavailable`: the provider has no view operation.
 * `not-awaiting-approval`: the run is at no gate. `nothing-accepted`: no task
 * has passed. `tree-changed`: the accepted tree is not what its bundle names.
 * `already-open`: the run has a view. `sandbox-failed`: the view's sandbox
 * did not start. `never-listened`: the port accepted no connection in time.
 * `stopped`: the gate was decided, the view closed, or the service stopped
 * while it was opening.
 */
export type PreviewRefusalReason =
  | 'not-granted' | 'unavailable' | 'not-awaiting-approval' | 'nothing-accepted' | 'tree-changed'
  | 'already-open' | 'sandbox-failed' | 'never-listened' | 'stopped';

/**
 * Why one attempt failed. `source` and `layer` are the runtime's reading of
 * the error's type: a driver's refusal names its layer, a sandbox's its
 * layer, and anything else is `error`. `retries` counts this attempt's
 * failure. `untrustedDetail` is the error's own text, trimmed: it quotes the
 * CLI's or the container's output, so it is stored and shown as data and
 * never placed in a prompt (I7).
 */
export interface AttemptFailure {
  readonly source: 'driver' | 'sandbox' | 'runtime';
  readonly layer: string;
  readonly retries: number;
  readonly untrustedDetail: string;
}

export type DecidingComponent = DecisionCause['decidedBy'];

/**
 * One decision a control made, recorded by the runtime beside run state and
 * never in it (A-P14-01, D-P14-02). Write-once and content-addressed like
 * evidence. I2: every field is the runtime's; nothing a model returned is an
 * input. `taskId` and `station` are null where the decision had none — an
 * admission refusal has neither.
 */
export interface EnforcementDecision {
  readonly runId: RunId;
  readonly taskId: TaskId | null;
  readonly station: StationId | null;
  readonly decidedAt: string;
  /**
   * A random id the runtime gives each decision it makes, so two decisions
   * alike in every other field are two entries, not one: a record is
   * content-addressed, and a count of entries is a count of decisions
   * (external review of P14, codex-5).
   */
  readonly occurrence: string;
  readonly decision: DecisionCause;
  readonly collectedBy: 'runtime';
}

/**
 * What `integrate` did on the git remote, as the runtime did it (A-I1b-01).
 * Write-once and content-addressed under the run, like a decision, and
 * carrying no time of the runtime's clock, so the same act recorded again by
 * a resume is the same entry. `opened` is written when the pull request exists at `commit`;
 * `merged` when it was merged at that commit. I2: every field is the
 * runtime's or GitHub's answer to the runtime, never a model's.
 */
export interface IntegrationOpened {
  readonly runId: RunId;
  readonly kind: 'opened';
  /** `owner/name` on GitHub. */
  readonly repository: string;
  readonly baseBranch: string;
  /** The commit the run was admitted at; the pushed commit's only parent. */
  readonly baseCommit: string;
  readonly branch: string;
  /** The commit the runtime built: `baseCommit`'s tree with the accepted diff applied. */
  readonly commit: string;
  readonly pullRequest: number;
  readonly url: string;
  readonly collectedBy: 'runtime';
}

export interface IntegrationMerged extends Omit<IntegrationOpened, 'kind'> {
  readonly kind: 'merged';
  readonly mergeCommit: string;
  /**
   * When the pull request merged, as GitHub reports it: the end of a run's
   * cycle time (A-R2-01). GitHub's time, not the runtime's clock, so the same
   * merge recorded again by a resume is the same entry.
   */
  readonly mergedAt: string;
}

export type IntegrationRecord = IntegrationOpened | IntegrationMerged;

/** An artifact as admitted: where it sits in the workspace, and the SHA-256 of its bytes at admission. */
export interface AdmittedArtifact {
  readonly path: string;
  readonly sha256: string;
}

/**
 * A set of artifacts as admitted: supplied with the run, or drafted on the
 * line (R19). Drafting is an explicit state, never an empty list: a reader
 * that has not handled it does not compile.
 */
export type AdmittedSet =
  | { readonly source: 'supplied'; readonly files: readonly AdmittedArtifact[] }
  | { readonly source: 'drafted' };

/**
 * A spec carried from an earlier run of this Vault (A-R74-02): the spec a
 * person approved there, read from that run's draft record and admitted
 * byte for byte at this run's own draft paths. `from` is the run that
 * drafted it; `lockSha256` the hash of that run's draft lock record, whose
 * approval names a person; `draft` the approved draft. `files` is the spec
 * file as admitted here, and its three parts are in `specParts`, as a
 * supplied spec's are. Nothing of the earlier run but these bytes is
 * carried: no approval, no notes, no intent (I4, I7).
 */
export interface CarriedSpec {
  readonly source: 'carried';
  readonly from: RunId;
  readonly lockSha256: string;
  readonly draft: DraftRef;
  readonly files: readonly AdmittedArtifact[];
}

/** The spec as admitted: supplied, drafted, or carried from an earlier run (A-R74-02). The acceptance tests are never carried. */
export type AdmittedSpec = AdmittedSet | CarriedSpec;

/**
 * The acceptance manifest: the checks of the acceptance tests, beside the
 * rest of the verification manifest (R19). Supplied as a file, drafted with
 * drafted tests, or `none` where the verification manifest holds every check
 * as it did before R19.
 */
export type AdmittedManifest =
  | { readonly source: 'supplied'; readonly file: AdmittedArtifact }
  | { readonly source: 'drafted' }
  | { readonly source: 'none' };

/**
 * A check a plan names: the producing app's slug and the check run's exact
 * name, compared byte for byte. The app is part of it because any app that can
 * write checks can post one under any name (R8b, D-A-OB-10).
 */
export interface CheckRef {
  readonly app: string;
  readonly name: string;
}

/**
 * An environment a plan names (R30, A-R30-06): the change is seen working
 * there when the last deploy signal recorded for its merge commit in that
 * environment is a success. The name is compared byte for byte with the one
 * a `deploy-status` subscription lists.
 */
export interface DeployRef {
  readonly deploy: string;
}

/** One entry of a plan: a check, or an environment. */
export type PlanEntry = CheckRef | DeployRef;

/**
 * The observation plan (R8b, D-A-OB-11): the checks and environments that
 * show a change working once merged, those that show it regressed, and the
 * condition that calls for a rollback, which is recorded and never acted on
 * (D-A-LC-03). `rollback.regressed` indexes `regressed`.
 */
export interface ObservationPlan {
  readonly works: readonly PlanEntry[];
  readonly regressed: readonly PlanEntry[];
  readonly rollback: { readonly regressed: readonly number[]; readonly consecutive: number };
}

/**
 * The plan as admitted: supplied, its bytes hashed and its content parsed
 * here so `observe` reads it from the store alone; drafted with drafted tests
 * (R19); or `none`, for a run whose policy names no observation window
 * (D-A-OB-12).
 */
export type AdmittedPlan =
  | { readonly source: 'supplied'; readonly file: AdmittedArtifact; readonly plan: ObservationPlan }
  | { readonly source: 'drafted' }
  | { readonly source: 'none' };

/**
 * The task graph as admitted (A-R5a-01): a file a person wrote, hashed at
 * admission and locked at `plan`, or drafted at `plan` within `bound`. The
 * bound is the policy's `planning` grant as admission read it, and it is
 * what the approved cost was the worst case of: no drafted graph is locked
 * that holds more build tasks or names a role outside it (I4, I5).
 */
export type AdmittedGraph =
  | { readonly source: 'supplied'; readonly file: AdmittedArtifact }
  | { readonly source: 'drafted'; readonly bound: { readonly maxBuildTasks: number; readonly roles: readonly RoleId[] } };

/** A rubric a person wrote for one drafting station's critic, as admission read and recorded it (R19). */
export interface RubricVersion {
  readonly station: DraftStation;
  readonly sha256: string;
  readonly ref: VaultRef;
}

/**
 * The intent a spec-less run was admitted with, from the principal's channel
 * alone (R19, I7): a person's text, or, for a bug fix, the three parts a
 * person wrote from the report they read, as given (A-R16-02). No part is the
 * report's text: no field of a candidate is ever one.
 */
export type IntentRecord = TextIntentRecord | BugFixIntentRecord;

export interface TextIntentRecord {
  readonly runId: RunId;
  readonly text: string;
  readonly from: 'principal';
  readonly collectedBy: 'runtime';
}

export interface BugFixIntentRecord {
  readonly runId: RunId;
  readonly template: 'bug-fix';
  /** The steps that show the defect. */
  readonly steps: string;
  /** What happens when they are followed. */
  readonly actual: string;
  /** What should happen instead. */
  readonly expected: string;
  readonly from: 'principal';
  readonly collectedBy: 'runtime';
}

/** A rubric's text and hash, recorded for the run at admission (R19). */
export interface RubricRecord {
  readonly runId: RunId;
  readonly station: DraftStation;
  readonly text: string;
  readonly sha256: string;
  readonly collectedBy: 'runtime';
}

/** One file of a draft: its path, the SHA-256 of the bytes the runtime read, and those bytes, base64. */
export interface DraftFile {
  readonly path: string;
  readonly sha256: string;
  readonly base64: string;
}

/**
 * A draft as the runtime read it from the drafter's workspace (R19). `sha256`
 * binds everything about it: the critic reads these bytes, the base run runs
 * over them, and an approval names this hash. A claim until it is approved and
 * locked (I2).
 */
export interface DraftRecord {
  readonly runId: RunId;
  readonly station: DraftStation;
  readonly attempt: number;
  /** The SHA-256 of the canonical list of each file's path and hash, sorted by path. */
  readonly sha256: string;
  readonly files: readonly DraftFile[];
  /** Paths the drafter wrote outside its draft's paths, discarded with its workspace and never read. */
  readonly discarded: readonly string[];
  /** The runtime's own problems with the draft, as paths and codes; non-empty sends it back. */
  readonly problems: ReadonlyArray<{ readonly path: string; readonly code: string }>;
  /** The model the runtime resolved the drafter's call to (I2). */
  readonly model: ModelIdentity;
  readonly role: RoleVersion;
  /**
   * A spec draft's: the facts the runtime derived from the base and wrote
   * over its run-requirements part, each null where the base gave none
   * (R138). A spec carried to another base is held to them. Absent on a
   * test-design or plan draft, and on a spec draft stored before R138,
   * which cannot say what its base derived (I5).
   */
  readonly stackFacts?: DraftStackFacts;
  readonly collectedBy: 'runtime';
}

/**
 * The three facts about a repository the runtime derives from a base and
 * writes over a drafted run-requirements part (R60): the test framework as
 * its adapter names it, the command that runs it, and the directory its
 * suites live in. Each is null where the base gave none. Never a drafter's
 * account (I2).
 */
export interface DraftStackFacts {
  readonly framework: string | null;
  readonly testCommand: readonly [string, ...string[]] | null;
  readonly testDirectory: string | null;
}

/**
 * One thing a critic found, as the runtime read it (R28). `located` names one
 * of the draft's files and carries the critic's note, which is what its
 * drafter is sent (D-A-DS-07). `refused` is never measured as a finding:
 * `unlocated` named no file of the draft, `unreadable` stands for a result the
 * runtime could not read (I5), `unrecordable` one element that was not a
 * path and a note, refused on its own so the located findings beside it
 * are kept, and `recorded-before` is a finding stored before R28, which
 * cited nothing.
 */
export type CriticFinding =
  | { readonly kind: 'located'; readonly path: string; readonly note: string }
  | { readonly kind: 'refused'; readonly cause: 'unlocated' | 'unrecordable' | 'unreadable' | 'recorded-before' };

/**
 * A critic's result for one draft (R19). `findings` is the list the critic
 * returned, with no severity; a result the runtime could not read is one
 * refused finding, and `readable` says so (I5). `binding` is false unless the
 * critic is of another family than the drafter: such findings are recorded
 * and shown, and send nothing back (D-A-DS-06).
 */
export interface CriticRecord {
  readonly runId: RunId;
  readonly station: DraftStation;
  readonly attempt: number;
  readonly draft: string;
  readonly drafter: ModelIdentity;
  readonly critic: ModelIdentity;
  readonly grade: IndependenceGrade;
  readonly binding: boolean;
  readonly readable: boolean;
  readonly findings: readonly CriticFinding[];
  /** The hash of the rubric the critic was given. */
  readonly rubric: string;
  readonly role: RoleVersion;
  readonly collectedBy: 'runtime';
}

/**
 * An approved draft written into the artifact root and the base, and locked
 * (R19). `approval` says who approved it: a person, or policy with every
 * condition held, so a later refusal or revert is attributable (R2, R8).
 * `baseTreeSha256` is the base's digest with the draft in it, which every
 * later tree is built from and a resume checks the store against.
 */
export interface DraftLockRecord {
  readonly runId: RunId;
  readonly station: DraftStation;
  readonly draft: DraftRef;
  readonly files: ReadonlyArray<{ readonly path: string; readonly sha256: string }>;
  readonly approval: { readonly by: 'principal'; readonly principal: string } | { readonly by: 'policy' };
  readonly baseTreeSha256: string;
  readonly collectedBy: 'runtime';
}

/**
 * What a run was admitted as. Written once, before the run's first state, and
 * never again: a resume reads the requested level, the policy, and the
 * artifacts from here, so its caller has no way to restate them (I5).
 *
 * `policy` is the resolved Policy, not the document it came from, so an
 * auditor reads the effective table. Each artifact carries the hash it had at
 * admission; the station that locks it refuses a lock whose hash differs,
 * so what a station locks is what was admitted (I3).
 */
/**
 * One of the target repository's instruction files, as admission read it from
 * the base (A-R24-03). `text` is the whole file as read, and `sha256` the
 * hash of its bytes, so a reader checks one against the other. What a seat is
 * given is `text` with its front matter dropped, never read (D-R24-04).
 */
export interface RepoInstructionFile {
  /** Its path in the base, `/`-separated: `CLAUDE.md`, `AGENTS.md`, `.claude/rules/<name>.md`, or `<.claude|.agents>/skills/<name>/SKILL.md`. */
  readonly path: string;
  readonly sha256: string;
  readonly text: string;
  /** Whether the file opened with front matter, which was dropped and not read. */
  readonly frontMatterDropped: boolean;
}

export interface AdmissionRecord {
  readonly run: Run;
  readonly policy: Policy;
  /**
   * Every role the roles directory held at admission, compiled, with its
   * hash, sorted by id (D-A-RC-01). A run's tasks receive these and only
   * these: a role file edited after admission changes later runs, never this
   * one.
   */
  readonly roles: readonly CompiledRole[];
  readonly artifacts: {
    readonly spec: AdmittedSpec;
    readonly acceptanceTests: AdmittedSet;
    /** Drafted exactly when the acceptance tests are (R19). */
    readonly acceptanceManifest: AdmittedManifest;
    readonly verificationManifest: AdmittedArtifact;
    /** A record written before R5a holds the bare file, read as supplied (A-R5a-01). */
    readonly taskGraph: AdmittedGraph;
    /** Drafted exactly when the acceptance tests are; absent on a run admitted before R8b, which is read as `none`. */
    readonly observationPlan?: AdmittedPlan;
    /**
     * Each part of a supplied spec, locked with it at `spec`, or `null` where
     * it was not admitted: `spec` then refuses a missing security part (R17).
     * All null for a drafted spec, whose parts are drafted with it (R19).
     * A carried spec's are the parts the earlier run's lock named, admitted
     * at this run's draft paths (A-R74-02).
     */
    readonly specParts: {
      readonly security: AdmittedArtifact | null;
      readonly runRequirements: AdmittedArtifact | null;
      readonly questions: AdmittedArtifact | null;
    };
  };
  /** The intent a drafted spec is drafted from, or null for a run admitted with its spec (R19). */
  readonly intent: VaultRef | null;
  /** The rubric each drafting station's critic checks against, read at admission; empty for a run that drafts nothing (R19). */
  readonly rubrics: readonly RubricVersion[];
  /** The digest of the base tree the runtime snapshotted at admission; every workspace is built from it (A-P6-03). */
  readonly baseTreeSha256: string;
  /**
   * The controls the run's adapter set lacks, recorded so a resume reads them
   * rather than having them restated. An L3 run is refused at admission while
   * this is non-empty (I5).
   */
  readonly unavailableControls: readonly string[];
  /**
   * The stack the base's adapter set detected (`AdapterSet.stack`), so a rate
   * can be kept per stack (R18). Written by the runtime from the same
   * detection as `unavailableControls`, never a model's account (I2). A record
   * without one was written before R18, and is reported as `unrecorded`.
   */
  readonly stack: string;
  /**
   * The candidate the run was admitted from, and the SHA-256 of the stored
   * trigger decision that recorded it, so a run traces back to the delivery
   * that prompted it (A-R22-04, D-R22-03). Null for a person's own run;
   * absent on a record written before R22.
   */
  readonly candidate?: { readonly id: CandidateId; readonly decisionSha256: string } | null;
  /**
   * The run's template: the one a person's run named, which the policy's
   * `runTemplates` lists, or its candidate's (A-R16-02). Null for a run with
   * none; absent on a record written before R16, which is read as null.
   */
  readonly template?: RunTemplateId | null;
  /**
   * The target repository's instruction files, read from the base snapshot
   * at admission, in the reader's fixed order (A-R24-03). A run's seats
   * receive these and only these: a later commit changes later runs, never
   * this one (I3). Absent on a record written before R24, which is read as
   * holding none.
   */
  readonly repoInstructions?: readonly RepoInstructionFile[];
  /**
   * The readiness term admission read (A-R40-01). A run above a scanned
   * ceiling is refused at admission, and a resume re-reads the refusal from
   * here rather than rescanning. Absent on a record written before R40,
   * which is read as not scanned: it leaves the policy terms as they are.
   */
  readonly readiness?: RecordedReadiness;
}

/**
 * Every cause a trigger refusal names (A-R22-05, D-R22-02). Admission's three
 * (`not-enabled`, `trust`, `depth`) are in the run's own P14 record as
 * `trigger-refused`; the others are a delivery's, kept beside the runs.
 */
export type TriggerRefusalCause =
  | 'not-subscribed' | 'unverified' | 'replayed' | 'stale' | 'oversize'
  | 'schema' | 'not-enabled' | 'depth' | 'budget' | 'trust';

/**
 * The causes counted rather than written one by one: a request refused before
 * its signature verified, and a verified body sent again. Anyone on the
 * internet can send the first three and anyone holding a captured body the
 * fourth, so none of them writes a record of its own (D-R22-03).
 */
export type CountedRefusalCause = Extract<TriggerRefusalCause, 'not-subscribed' | 'unverified' | 'oversize' | 'replayed'>;

/** The bucket every unnamed subscription shares, so a path a sender chose never names a record (D-R22-03). */
export const UNSUBSCRIBED_BUCKET = '(unsubscribed)';

/**
 * An event recorded for a person to read (D-A-TF-01). Nothing runs from it
 * until a person admits a run through the API, writing the intent. Its id is
 * the runtime's: the SHA-256 of its source and replay key.
 *
 * `body` is the exact bytes the route verified, base64, beside their hash,
 * readable by the principal through the API and never by a driver; a
 * scheduled firing has none. `extracted` is the kind's schema record, checked
 * whole (I7).
 */
export interface CandidateRecord {
  readonly id: CandidateId;
  readonly kind: SchemaKind;
  readonly template: TemplateId;
  /**
   * The schema `extracted` was checked against: the kind's own, or a job's
   * output schema for a finding a nightly job recorded (A-R13a-07). A
   * candidate stored before R13a has none, and the store reads it as its
   * kind's.
   */
  readonly schema: CandidateSchema;
  readonly extracted: Readonly<Record<string, string>>;
  readonly authorTrust: AuthorTrust;
  readonly lineage: TriggerLineage;
  /** The body's own time; null for a scheduled firing, whose time is the runtime's. */
  readonly signedAt: string | null;
  readonly body: { readonly sha256: string; readonly base64: string } | null;
  /** The runtime's clock when it was recorded. Expiry runs from here, never from `signedAt` (D-R22-04, I2). */
  readonly recordedAt: string;
  readonly collectedBy: 'runtime';
}

/**
 * The outcome of one verified delivery or one schedule's firing, written once
 * under its replay key in the same write as the candidate it records, if any
 * (D-R22-02, D-R22-03). A write that fails leaves no key, so a retry is
 * admitted; a second write under the same key is refused as a duplicate.
 *
 * `source` is a subscription id, or `schedule:<id>`. `key` is the body's
 * SHA-256, or `<UTC date>` for a firing. Nothing in it is the payload's text:
 * a refusal names its cause and, for a schema refusal, each field and rule.
 */
export interface TriggerDecision {
  readonly source: string;
  readonly key: string;
  readonly decidedAt: string;
  readonly outcome:
    | { readonly kind: 'candidate'; readonly candidate: CandidateId }
    /** Verified, and not the kind's event: a push to another branch, a check that passed. */
    | { readonly kind: 'ignored' }
    | { readonly kind: 'refused'; readonly cause: 'schema'; readonly defects: readonly FieldDefect[] }
    | { readonly kind: 'refused'; readonly cause: 'stale'; readonly signedAt: string }
    | { readonly kind: 'refused'; readonly cause: 'budget' | 'not-enabled' }
    /** Firings a stopped service missed, recorded and never run late (D-A-TF-08). */
    | { readonly kind: 'missed'; readonly first: string; readonly last: string }
    /** A schedule's job ran in place of a candidate, and wrote the nightly record whose SHA-256 this is (A-R13a-07). */
    | { readonly kind: 'job'; readonly nightly: string }
    /** A delivery whose template is `observe-signal` wrote the observation whose SHA-256 this is, and no candidate (R8a, D-R8a-11). */
    | { readonly kind: 'observed'; readonly observation: string };
  readonly collectedBy: 'runtime';
}

/** A decision as stored: the decision, the candidate it recorded, and the SHA-256 of the stored bytes. */
export interface IntakeEntry {
  readonly decision: TriggerDecision;
  readonly candidate: CandidateRecord | null;
  readonly sha256: string;
  /** The run admitted from the candidate, once; null until then. */
  readonly admittedAs: RunId | null;
  /** When the candidate was recorded as expired, by the runtime's clock; null if it has not been. */
  readonly expiredAt: string | null;
  /**
   * A person's dismissal of the candidate, with its cause and no text, once;
   * null until then (A-R16-05). A dismissed candidate admits no run.
   */
  readonly dismissed: CandidateDismissal | null;
}

/**
 * Why a person did not work a candidate, from a closed set so a rate can be
 * kept by it (A-R16-05, D-A-BG-06). No free text: a person reading a report
 * could paste it there, and the findings review reads these records.
 */
export type DismissalCause = 'not-a-defect' | 'duplicate' | 'insufficient-detail' | 'not-reproducible';

export const DISMISSAL_CAUSES: readonly DismissalCause[] = Object.freeze(['not-a-defect', 'duplicate', 'insufficient-detail', 'not-reproducible']);

export interface CandidateDismissal {
  readonly cause: DismissalCause;
  /** The runtime's clock when it was recorded. */
  readonly at: string;
}

/** One hour's counted refusals for one bucket (D-R22-03). `hour` is the UTC hour, `YYYY-MM-DDTHH`. */
export interface RefusedDeliveryCount {
  readonly bucket: string;
  readonly hour: string;
  readonly counts: Readonly<Partial<Record<CountedRefusalCause, number>>>;
}

/**
 * The store holds no state for this run: refused at admission, or admitted and
 * not yet committed. A code, not a class, so a store module carries no value
 * import and still loads where its types are only stripped; `isNoRunState`
 * tells it from a fault.
 */
export interface NoRunState extends Error {
  readonly code: 'no-run-state';
  readonly runId: RunId;
}

/** How a record drifted (A-R13a-04). */
export type RecordDriftProblem =
  /** A content-addressed object whose bytes no longer hash to its name. */
  | 'hash-mismatch'
  /** A record a ref names, or one the last night saw, that the store no longer holds. */
  | 'missing'
  /** A record named by run, number, or id whose bytes differ from what the last night hashed. */
  | 'changed-since-snapshot'
  /** A locked artifact of a run still in flight that no longer hashes to its lock. */
  | 'lock-unverified';

/** The scanners a nightly finding can come from: R17's two, and the dependency audit (R13a). */
export type NightlyScannerKind = 'secret-scan' | 'static-analysis' | 'dependency-audit';

/**
 * Why a finding has no candidate. It keeps its place in the nightly record
 * either way, so a finding is never lost to a budget or a schema (D-R13a-07).
 */
export type UncandidatedCause = 'budget' | 'schema' | 'unlocated' | 'recorded-before';

/**
 * One thing a nightly job found. Every field is the runtime's: a path, a
 * rule id, two hashes, two figures. Nothing a scanner said about a finding
 * beyond its rule and location is kept (I7).
 */
export type NightlyFinding =
  | {
      readonly kind: 'record-drift';
      readonly runId: RunId | null;
      readonly record: string;
      readonly problem: RecordDriftProblem;
      readonly expected: string;
      readonly observed: string;
    }
  /** `rate` is the figure's path in R2's outcomes; each value is its JSON, or `absent`. */
  | { readonly kind: 'rate-drift'; readonly rate: string; readonly snapshot: string; readonly observed: string }
  | {
      readonly kind: 'security';
      readonly scanner: NightlyScannerKind;
      readonly rule: string;
      readonly path: string;
      /** Null where the location could not be found, which is then `unlocated` and has no candidate. */
      readonly line: number | null;
      readonly fingerprint: string;
      readonly candidate: { readonly id: CandidateId } | { readonly none: UncandidatedCause };
    }
  /**
   * A finding whose rule, path, line, or fingerprint did not pass the
   * `nightly-finding` schema. It keeps its place, naming each field and the
   * rule it broke, and none of its values: a value no schema admitted never
   * enters a record (I7; codex-3, gemini-1).
   */
  | { readonly kind: 'security-unrecordable'; readonly scanner: NightlyScannerKind; readonly defects: readonly FieldDefect[] };

/** A part of a job that could not finish, and why (I5). */
export interface NightlyRefusal {
  /** `job` is a failure no part caught: the record is still written, refused, with what was found before it (codex-5). */
  /** `subject` is what a reviewer is given, and `seat` the reviewer itself (R13b). */
  readonly part: 'policy' | 'store' | 'rates' | 'locks' | 'target' | 'secret-scan' | 'static-analysis' | 'dependency-audit' | 'job' | 'subject' | 'seat' | 'history' | 'plan' | 'provider' | 'anchor';
  /**
   * R13b's: `no-reviewer` a service with no reviewer driver or roles
   * directory; `role-unavailable` a role that did not compile or that policy
   * does not scope; `seat-refused` a seat `seatReviewer` refused, at L3 for a
   * shared family, or a driver lacking a capability; `seat-failed` a call
   * that did not return; `result-unreadable` a final message that was not
   * the result asked for, which is never read as no findings (I5).
   */
  readonly cause:
    | 'no-policy' | 'not-enabled' | 'store-unreadable' | 'rates-unreadable' | 'locks-unreadable'
    | 'no-target' | 'target-unreadable' | 'scan-failed' | 'no-lockfile' | 'unsupported-stack'
    | 'advisory-unreachable' | 'audit-failed' | 'baseline-unrecorded' | 'job-failed'
    | 'no-reviewer' | 'role-unavailable' | 'seat-refused' | 'seat-failed' | 'result-unreadable'
    /**
     * R8a's: `no-window` a policy naming no observation window;
     * `history-unreadable` a checkout, head, or range git could not read;
     * `history-rewritten` a head the last walk recorded that is no longer
     * an ancestor of the branch. None is ever read as no reverts (I5).
     */
    | 'no-window' | 'history-unreadable' | 'history-rewritten'
    /**
     * R8b's: `plan-unreadable` a merged run whose state, admission, or
     * locked plan the store could not give back; `provider-unreadable` check
     * runs the provider did not give whole, or a host with no check reader.
     * Each leaves the run's window open, never read as a missing check (I5,
     * D-A-OB-14).
     */
    | 'plan-unreadable' | 'provider-unreadable'
    /**
     * R49's, of the part `anchor`: `anchor-unreadable` an anchor that could
     * not be read, so nothing is compared and nothing appended;
     * `anchor-mismatch` a record the anchor names that the store does not
     * hold as this schedule's for that date; `anchor-behind` an integrity
     * record of the schedule dated after the anchor's entry, which the
     * anchor never took. None is ever read as a match (I5).
     */
    | 'anchor-unreadable' | 'anchor-mismatch' | 'anchor-behind';
  readonly detail: string;
}

/**
 * R2's figures over a fixed set of runs, flattened to one JSON value per
 * figure, so two snapshots compare figure by figure (D-A-NR-03, D-R13a-03).
 * `runs` are the runs settled when it was taken.
 */
export interface RateSnapshot {
  readonly runs: readonly RunId[];
  readonly figures: Readonly<Record<string, string>>;
}

/** What `nightly-integrity` covered. */
export interface IntegrityCoverage {
  /** How many objects the store yielded, each re-hashed. */
  readonly objects: number;
  /**
   * The SHA-256 of every object's bytes, by store-relative path: what
   * tomorrow compares against, so a record named by run, number, or id that
   * changed, and any object that went missing, is found (D-A-NR-07).
   */
  readonly hashes: Readonly<Record<string, string>>;
  /** The snapshot compared against, by its nightly record's SHA-256, or `none` on the first night: never a match (D-A-NR-03). */
  readonly comparedWith: { readonly record: string } | 'none';
  /** Tonight's snapshot; null where the rates could not be derived, which is a refusal. */
  readonly rates: RateSnapshot | null;
  /**
   * What the baseline rested on (A-R49-02): `not-named` a host that names no
   * anchor, so the store's own word; `unreadable` an anchor that could not be
   * read, so nothing was compared; `no-entry` an anchor holding none for the
   * schedule, the first anchored night; or the entry the anchor held, by its
   * date and record. Never absent and never inferred from `comparedWith`. A
   * record stored before R49 is read as `not-named`, which is what it had.
   */
  readonly anchor: IntegrityAnchorReading;
}

/** What `IntegrityCoverage.anchor` holds (A-R49-02). */
export type IntegrityAnchorReading = 'not-named' | 'unreadable' | 'no-entry' | { readonly date: string; readonly record: string };

/**
 * One line of a history anchor: one night's integrity record, by its
 * SHA-256, and the record of the entry before it for the same schedule
 * (A-R49-02). Ids, a date, hashes and the runtime's clock; no path, no
 * finding and no text (I7).
 */
export interface HistoryAnchorEntry {
  readonly schedule: string;
  /** The UTC date the night covers, `YYYY-MM-DD`. */
  readonly date: string;
  /** The SHA-256 of that night's integrity record: its name in the store. */
  readonly record: string;
  /** The `record` of the schedule's entry before this one, or null for its first. */
  readonly previous: string | null;
  /** The runtime's clock when the entry was appended. */
  readonly at: string;
  readonly collectedBy: 'runtime';
}

/**
 * A log outside the store that holds what the last accepted state was
 * (A-R49-02). Not a method of `Vault`: what it is for is being somewhere the
 * store is not. The runtime reads it and appends to it; it never creates,
 * truncates, rewrites or removes one.
 */
export interface HistoryAnchor {
  /**
   * The schedule's last entry, or null where the anchor holds none. Throws
   * where the anchor cannot be read: gone, a line that is not an entry, or a
   * chain in which an entry's `previous` is not the record of the entry
   * before it for the same schedule.
   */
  latest(schedule: string): Promise<HistoryAnchorEntry | null>;
  /** Appends one entry. Throws where it could not. */
  append(entry: HistoryAnchorEntry): Promise<void>;
}

/** What `nightly-security` covered. */
export interface SecurityCoverage {
  /** The default branch and the commit scanned, or null where there was no target. */
  readonly target: { readonly branch: string; readonly commit: string } | null;
  /** The parts that ran to their end. A part not here did not, and is a refusal. */
  readonly ran: readonly NightlyScannerKind[];
  /** The lockfile audited and its stack, or null where none was. */
  readonly audited: { readonly lockfile: string; readonly stack: 'npm' | 'pnpm' | 'uv' | 'pip' } | null;
  /**
   * What each sandbox's proxy decided, read at its teardown whatever the part
   * did. A nightly job has no run whose P14 record could hold them, so they
   * are kept here (D-P14-04, D-R13a-08).
   */
  readonly egress: ReadonlyArray<{ readonly part: NightlyScannerKind; readonly log: EgressLog }>;
}

/**
 * One nightly job's firing, written once, content-addressed, beside the runs
 * and under none of them (A-R13a-02, D-A-NR-02). `completed` only where every
 * part ran to its end; a part that could not is a refusal, and its findings so
 * far are kept beside it, never recorded as nothing found (I5).
 */
export interface NightlyRecord {
  readonly schedule: string;
  readonly template: JobTemplateId;
  /** The UTC date the firing covers, `YYYY-MM-DD`. */
  readonly date: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly outcome: { readonly kind: 'completed' } | { readonly kind: 'refused'; readonly refusals: readonly [NightlyRefusal, ...NightlyRefusal[]] };
  readonly findings: readonly NightlyFinding[];
  readonly integrity: IntegrityCoverage | null;
  readonly security: SecurityCoverage | null;
  /** A reviewer job's seat and findings; null for a job that seats none. A record stored before R13b has none and is read as null. */
  readonly review: NightlyReview | null;
  /** The history walk's range and what it opened and closed (R8a); null for any other job. A record stored before R8a is read as null. */
  readonly observation: ObservationCoverage | null;
  /**
   * What a completed `learn-proposals` firing read and proposed (R11,
   * A-R11-03); null for every other job, for a refused firing, and for a
   * record stored before R11, which is read as null.
   */
  readonly learning: LearningCoverage | null;
  readonly collectedBy: 'runtime';
}

/**
 * The grants an unused-grant proposal can name (R11): a role, a station in a
 * role's `stations`, a host in a role's `network.egress`, a host in
 * `installRegistries`, and a role's escalation grant. Each is one a record
 * could show used. Nothing else is a grant the loop proposes about.
 */
export type GrantTarget =
  | { readonly kind: 'role'; readonly role: RoleId }
  | { readonly kind: 'station'; readonly role: RoleId; readonly station: StationId }
  | { readonly kind: 'egress-host'; readonly role: RoleId; readonly host: string }
  | { readonly kind: 'install-registry'; readonly host: string }
  | { readonly kind: 'escalation'; readonly role: RoleId };

/**
 * The denials a review proposal can name (R11), among the tasks of one role
 * at one station: a refused connection by its host, or a refused relay
 * request by the bound that ran out. `host` is null where the refused host
 * was not one host by the policy's rule, or was too long to name: it is the
 * agent's choice, so it is counted and not named (I7).
 */
export type DenialTarget =
  | { readonly kind: 'refused-connection'; readonly role: RoleId; readonly station: StationId; readonly host: string | null }
  | { readonly kind: 'refused-relay'; readonly role: RoleId; readonly station: StationId; readonly bound: Extract<MeterReading, { kind: 'metered' }>['exhausted'] };

/**
 * What a proposal can name: a closed union of five grants and two denials
 * (R11, I3). An acceptance test, the verification manifest, a rubric, the
 * corpus, a metric, an approval, a cap or a protected path is none of them,
 * so no proposal can name what judges; the Vault refuses a record whose
 * target is outside the union.
 */
export type ProposalTarget = GrantTarget | DenialTarget;

/** The record hashes a proposal rests on, at most the cap the learning package states, and how many were left out. */
export interface ProposalEvidence {
  readonly records: readonly string[];
  readonly omitted: number;
}

/**
 * One side of a denial's comparison: the tasks counted, and a failure rate
 * with its one-sided bound. `unsettled` tasks are already counted against
 * the proposal: as passed on the side that met the denial, as failed on the
 * side that did not (D-R11-12). `runs` is how many distinct runs the tasks
 * come from, at least the least sample on each side (D-R11-22).
 */
export interface DenialSide {
  readonly runs: number;
  readonly failed: number;
  readonly passed: number;
  readonly unsettled: number;
  readonly rate: Proportion;
}

/**
 * A proposal for a person (R11). `remove-grant` names a grant no record in
 * its sample shows used; `review-denial` names a denial met by failed work
 * at a rate whose lower bound is above the upper bound of the rate without
 * it, and proposes nothing to grant. `id` is the SHA-256 of the kind and the
 * target, so a proposal derived again is the same proposal. Every field is
 * the runtime's: no claim, message, detail or model output (I7).
 */
export type LearningProposal =
  | {
      readonly id: string;
      readonly kind: 'remove-grant';
      readonly target: GrantTarget;
      /** The window's runs at rest whose admitted policy held the grant (D-R11-24). */
      readonly sample: number;
      readonly evidence: ProposalEvidence;
    }
  | {
      readonly id: string;
      readonly kind: 'review-denial';
      readonly target: DenialTarget;
      /** The runs in which a task of the role at the station met the denial. */
      readonly runs: number;
      readonly met: DenialSide;
      readonly notMet: DenialSide;
      readonly evidence: ProposalEvidence;
    };

/**
 * Why a proposal the firing before derived is not derived now (D-R11-13):
 * the policy no longer holds its target, or grants the host a denial named
 * (`applied`, D-R11-23), a use is now on record,
 * its sample fell below the least, the two rates no longer differ, or a
 * sandbox never closed means tonight's record could hide a use (D-R11-17).
 * Derived, never set: no route, command or model reports one (I2).
 */
export type LapseReason = 'applied' | 'used' | 'below-least-sample' | 'rates-no-longer-differ' | 'not-measured';

/** The grants a firing could not measure (R11, I5): named, never proposed. */
export type UnmeasuredGrant =
  | 'tools' | 'writable-globs' | 'sensitive-grants' | 'trigger-kinds' | 'subscriptions' | 'egress-host' | 'install-registry'
  | 'role' | 'station' | 'escalation' | 'denial';

/**
 * Why: `no-use-record` no record names the use (a tool); `not-in-scope` not
 * measured by this loop; `sandbox-never-closed` a sandbox opened in the
 * sample and never closed could hold a use, or a denial, the record does not
 * (D-R11-09, D-R11-22); `install-reused` a run took an install another run
 * made, so no connection of its own names the registries it depends on
 * (D-R11-25); `role-not-recorded` more than one role could have
 * been the one a review seat ran under, so its denials are no role's
 * (D-R11-22); `below-least-sample` fewer runs than the least could show it.
 */
export type UnmeasuredCause = 'no-use-record' | 'not-in-scope' | 'sandbox-never-closed' | 'install-reused' | 'role-not-recorded' | 'below-least-sample';

export interface UnmeasuredEntry {
  readonly grant: UnmeasuredGrant;
  /** The role it was not measured for, or null for a grant of no role or of every role. */
  readonly role: RoleId | null;
  readonly cause: UnmeasuredCause;
  /** Sandboxes for `sandbox-never-closed`, runs for `install-reused`, tasks for `role-not-recorded`, grants or denials for `below-least-sample`; zero otherwise. */
  readonly count: number;
}

/**
 * What a completed `learn-proposals` firing covered (R11, A-R11-03). The
 * window is of admissions, ending at the firing's start. `comparedWith` is
 * the completed firing whose proposals `lapsed` is read against.
 */
export interface LearningCoverage {
  readonly window: { readonly from: string; readonly to: string };
  readonly leastSample: number;
  /** The SHA-256 of the resolved policy the firing was given. */
  readonly policySha256: string;
  /** Runs the store listed, those admitted in the window, and nightly records read. */
  readonly read: { readonly runs: number; readonly admitted: number; readonly nightly: number };
  readonly proposals: readonly LearningProposal[];
  readonly lapsed: ReadonlyArray<{ readonly id: string; readonly target: ProposalTarget; readonly reason: LapseReason }>;
  readonly notMeasured: readonly UnmeasuredEntry[];
  /** Tasks counted against a denial because they had not settled, across every role and station compared. */
  readonly unsettledTasks: number;
  /** Tasks no call names, so of no known role: on neither side of any denial, and counted here (D-R11-22). */
  readonly unattributedTasks: number;
  readonly comparedWith: { readonly record: string } | 'none';
  readonly collectedBy: 'runtime';
}

/** Why a person dismissed a proposal, from a closed set and with no text (R11, D-R11-14). */
export type ProposalDismissalCause = 'grant-still-needed' | 'use-not-recorded' | 'denial-intended' | 'not-a-cause';

export const PROPOSAL_DISMISSAL_CAUSES: readonly ProposalDismissalCause[] = Object.freeze(['grant-still-needed', 'use-not-recorded', 'denial-intended', 'not-a-cause']);

/**
 * A person's dismissal of a proposal, written once, by the proposal's id
 * (R11, A-R11-04). A dismissed proposal stays dismissed however often it is
 * derived again. `at` is the runtime's clock.
 */
export interface ProposalDismissalRecord {
  readonly proposal: string;
  readonly cause: ProposalDismissalCause;
  readonly at: string;
  readonly collectedBy: 'runtime';
}

/** A dismissal as stored, beside the SHA-256 of its bytes. */
export interface ProposalDismissalEntry {
  readonly record: ProposalDismissalRecord;
  readonly sha256: string;
}

/**
 * Where a time came from (D-A-OB-06, D-R8a-09). `provider-reported` is
 * GitHub's, in a signed body or its merge API; `committer-claimed` is commit
 * metadata, which whoever made the commit wrote; `runtime` is the runtime's
 * own clock. No figure combines two of them.
 */
export type TimeSource = 'provider-reported' | 'committer-claimed' | 'runtime';

export interface SourcedTime {
  readonly at: string;
  readonly source: TimeSource;
}

/**
 * A baseline change's lead time, from its first commit's author date to the
 * merge commit's committer date: `committer-claimed` at both ends. A commit
 * with one parent, a squash or a direct push, keeps no first commit, so its
 * lead time is not measurable, never zero (D-A-BR-04).
 */
export type LeadTime =
  | { readonly kind: 'measured'; readonly ms: number; readonly source: 'committer-claimed' }
  | { readonly kind: 'not-measurable'; readonly why: 'one-parent' };

/** How a deployment ended: the three final states GitHub relays (R30). */
export type DeployState = 'success' | 'failure' | 'error';

/**
 * What one signal showed about one change (R8a). `rollback`: a later
 * first-parent commit whose patch id is the change's inverse.
 * `partial-reversal`: one that inverts some of the change's hunks and not
 * all, never counted as a rollback (D-A-OB-04). `check-failure`: a failed
 * check on the change's merge commit, known by its run id alone (D-A-OB-05).
 * `pushed`: the commit landed on the default branch at a provider-reported
 * time (D-R8a-08). `deploy`: how a deployment of the commit to one
 * environment ended, as the platform told GitHub and GitHub signed it; the
 * deployment is known by its id alone (R30, A-R30-05). `window-closed`: the runtime closed the change's window.
 */
export type ObservationSignal =
  /**
   * `match` is how it was found: `patch-id`, an exact inverse; or
   * `all-hunks`, a commit that inverts every hunk of the change and edits
   * something else too, which is still the change undone (codex-5, gemini-1).
   */
  | { readonly kind: 'rollback'; readonly commit: string; readonly at: SourcedTime; readonly committedAt: string; readonly match: 'patch-id' | 'all-hunks' }
  | { readonly kind: 'partial-reversal'; readonly commit: string; readonly at: SourcedTime; readonly hunks: number; readonly of: number }
  | { readonly kind: 'check-failure'; readonly commit: string; readonly at: SourcedTime; readonly checkRun: string; readonly conclusion: string }
  | { readonly kind: 'pushed'; readonly commit: string; readonly at: SourcedTime }
  /** A deployment's result, and `producer`, who posted it: `app:<slug>` or `user:<login>`, one the subscription listed (R111). */
  | { readonly kind: 'deploy'; readonly commit: string; readonly at: SourcedTime; readonly deployment: string; readonly state: DeployState; readonly environment: string; readonly producer: string }
  /**
   * One check the run's plan named, as the runtime judged it when the window
   * closed (R8b, D-A-OB-11). `check` is the plan's locked name, never the
   * provider's text. `commit` is where it was judged, the merge commit for a
   * `missing` check. `checkRun`, `conclusion`, and a `provider-reported` `at`
   * come from the run that decided it; for `missing` they are null and `at`
   * is the runtime's.
   */
  | {
      readonly kind: 'plan-signal';
      readonly role: 'works' | 'regressed';
      readonly check: CheckRef;
      readonly status: 'working' | 'regressed' | 'missing';
      readonly commit: string;
      readonly checkRun: string | null;
      readonly conclusion: string | null;
      readonly at: SourcedTime;
      /** How many first-parent commits the check was read on, and on how many a success or failure was reported (triage D). */
      readonly coverage: { readonly commits: number; readonly decided: number };
    }
  /**
   * One environment the run's plan named, judged when the window closed from
   * the `deploy` signals the store held for the merge commit and from nothing
   * fetched (R30, A-R30-05). `environment` is the plan's locked name.
   * `deployment`, `state`, and a `provider-reported` `at` come from the last
   * signal; for `missing` they are null and `at` is the runtime's.
   */
  | {
      readonly kind: 'plan-signal';
      readonly role: 'works' | 'regressed';
      readonly environment: string;
      readonly status: 'working' | 'regressed' | 'missing';
      readonly commit: string;
      readonly deployment: string | null;
      readonly state: DeployState | null;
      readonly at: SourcedTime;
      readonly coverage: { readonly commits: number; readonly decided: number };
    }
  /** The plan's rollback condition held: every entry it names failed on each of `commits`, consecutive first parents. Never acted on (D-A-LC-03). */
  | { readonly kind: 'rollback-condition-met'; readonly commit: string; readonly at: SourcedTime; readonly checks: readonly PlanEntry[]; readonly commits: readonly string[] }
  | {
      readonly kind: 'window-closed';
      readonly at: SourcedTime;
      readonly windowMs: number;
      /** The policy's delivery age the close also waited out, so a failure the window covered had time to arrive (codex-4). */
      readonly graceMs: number;
      /** When the window opened: a run's `mergedAt`, or when the walk first saw a baseline change. */
      readonly opened: SourcedTime;
      /** The change's merge commit's committer date: one end of a committer-claimed time to restore. */
      readonly committedAt: string;
      /** A baseline change's lead time; null for a run's, whose cycle time R2 already has. */
      readonly leadTime: LeadTime | null;
    };

/**
 * One signal about one change, written once and content-addressed (R8a).
 * `runId` is the run whose merge commit `change` is, or null: a baseline
 * change no run made, or a signal on a commit no run merged, which is kept
 * beside the runs as unattributed. `change` is the change's first-parent
 * commit on the default branch. I2: every field is the runtime's, from git or
 * from a signed body's typed fields (I7).
 */
export interface ObservationRecord {
  readonly runId: RunId | null;
  readonly change: string;
  readonly signal: ObservationSignal;
  /** The runtime's clock when it was recorded: a signal counts against a window only when recorded before it closed (D-R8a-07). */
  readonly recordedAt: string;
  readonly collectedBy: 'runtime';
}

/** An observation as stored, beside the SHA-256 of its bytes, which is its name. */
export interface ObservationEntry {
  readonly record: ObservationRecord;
  readonly sha256: string;
}

/** A baseline change the walk saw for the first time, with what its window-closed record will carry. */
export interface OpenedChange {
  readonly change: string;
  readonly firstSeen: string;
  readonly committedAt: string;
  readonly leadTime: LeadTime;
}

/**
 * One history walk (R8a): the default branch's range it walked, oldest
 * first, the baseline changes it saw for the first time, and the changes
 * whose windows it closed. `to` is null for a walk that read no head.
 */
export interface ObservationCoverage {
  readonly branch: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly walked: number;
  readonly opened: readonly OpenedChange[];
  readonly closed: readonly string[];
  readonly signals: number;
}

/**
 * One of the reviewed day's records, as the findings reviewer is given it
 * (D-R13b-04, I7): an id the runtime derived, the run it belongs to, and
 * enumerated, id, or count fields alone. No message, detail, host, or other
 * text a record carries is projected.
 */
export interface DayItem {
  /** `decision:<sha256>`, `trigger:<sha256>`, `deliveries:<hour>:<bucket>`, or `nightly:<sha256>:<index>`. */
  readonly id: string;
  readonly kind: 'decision' | 'trigger-decision' | 'refused-deliveries' | 'nightly-finding';
  readonly runId: RunId | null;
  readonly fields: Readonly<Record<string, string | number | null>>;
}

/** What a reviewer was put in front of. */
export type ReviewSubject =
  | {
      readonly kind: 'day';
      /** The UTC date reviewed, the one before the firing's (D-R13b-04). */
      readonly day: string;
      readonly items: readonly DayItem[];
      /** R8 records no post-merge outcome yet, so none was reviewed, and the record says so. */
      readonly postMerge: 'not-recorded';
    }
  | {
      readonly kind: 'tree';
      readonly branch: string;
      readonly commit: string;
      readonly files: number;
      /** The runs merged since the job's last completed run, whose calls are the authors (D-R13b-05). */
      readonly merged: readonly RunId[];
      /** The last completed run's start, or the literal `none` on the first. */
      readonly since: string;
      /** Whether the head is a commit no recorded merge produced: work merged outside Olympus, named and not reviewed for its authors. */
      readonly unattributed: boolean;
    };

/**
 * The seat a nightly reviewer filled (I6). `independence` is the weakest
 * grade between the reviewer's model and any author's, from `seatReviewer`;
 * `no-author` where the subject holds no author's work, so nothing could be
 * shared. `level` is the one the seat was checked at.
 */
export interface NightlySeat {
  readonly reviewer: SeatIdentity;
  readonly authors: readonly SeatIdentity[];
  readonly independence: IndependenceGrade | 'no-author';
  readonly level: AutonomyLevel;
}

/** Why a reviewer's finding has no candidate, or was refused: never the values, which are the reviewer's (I7). */
export type ReviewFinding =
  | { readonly kind: 'tree'; readonly category: TreeCategory; readonly path: string; readonly line: number; readonly candidate: { readonly id: CandidateId } | { readonly none: UncandidatedCause } }
  | { readonly kind: 'record'; readonly category: RecordCategory; readonly record: string; readonly candidate: { readonly id: CandidateId } | { readonly none: UncandidatedCause } }
  /**
   * A finding the runtime refused: `unlocated` names no file the tree holds
   * or no line that file has, `unknown-record` no record of the day reviewed,
   * `unrecordable` fields outside their schema (I5, R13b).
   */
  | { readonly kind: 'refused'; readonly cause: 'unlocated' | 'unknown-record' | 'unrecordable'; readonly defects: readonly FieldDefect[] };

/**
 * One thing a review seat found in the tree it reviewed, as the runtime read
 * it (R28). `located` names a file that tree holds and a line that file has;
 * the category is the reviewer's, from its seat's closed set (`REVIEW_CATEGORIES`, or `TREE_CATEGORIES` for the security seat). `refused` is never
 * measured: `unlocated` named no such file or line, `unrecordable` broke its
 * schema, and only the field and the rule are kept, never the values (I7).
 */
export type SeatFinding =
  | { readonly kind: 'located'; readonly category: TreeCategory | ReviewCategory; readonly path: string; readonly line: number }
  | { readonly kind: 'refused'; readonly cause: 'unlocated' | 'unrecordable'; readonly defects: readonly FieldDefect[] };

/**
 * What a review seat found, beside its result (R28). The task's status is
 * the runtime's and never reads this (I2, D-P4-07). `tree` is the digest of
 * the accepted diff the seat reviewed, or null where it reviewed the base;
 * the lines are that tree's, which is the tree `integrate` pushes.
 * `readable` false is a result the runtime could not read as a list of
 * findings, recorded as such and never as none found (I5).
 */
export interface ReviewFindingsRecord {
  readonly runId: RunId;
  readonly taskId: TaskId;
  readonly seat: 'review' | 'security';
  /** The task result the findings were read from. */
  readonly result: VaultRef;
  /** The model the seat was recorded under (I6): the runtime's, never the result's say-so. */
  readonly reviewer: ModelIdentity;
  readonly tree: string | null;
  readonly readable: boolean;
  readonly findings: readonly SeatFinding[];
  readonly collectedBy: 'runtime';
}

/**
 * Where a finding was raised, by the record that holds it (R28): a review
 * seat's findings record, a critic record, or a nightly record by its hash.
 */
export type FindingSource =
  | { readonly kind: 'review'; readonly record: VaultRef }
  | { readonly kind: 'critic'; readonly record: VaultRef }
  | { readonly kind: 'nightly'; readonly record: string };

/** One finding, by its source record and its index in that record's findings (R28). */
export interface FindingRef {
  readonly source: FindingSource;
  readonly index: number;
}

/** One seat of a review panel, by its task and the findings record its committed result was read into (R31). */
export interface PanelSeat {
  readonly task: TaskId;
  /** The seat's findings record, of kind `review-findings`. */
  readonly findings: VaultRef;
  /** Copied from that record: false is a seat whose result could not be read as findings, never one that found none (I5). */
  readonly readable: boolean;
}

/**
 * One problem as the panel's seats located it: a category, a path and a
 * line, linked to every seat finding that named exactly those (R31). Two
 * findings that differ in any of the three are two entries; grouping them
 * would be a judgement, and the runtime makes none.
 */
export interface PanelEntry {
  readonly category: TreeCategory | ReviewCategory;
  readonly path: string;
  readonly line: number;
  /** Never empty, each of kind `review`, each naming a located finding in one of the panel's seats' records. */
  readonly links: readonly FindingRef[];
}

/** A seat finding the runtime refused, listed with the cause it was refused for (R31). */
export interface PanelRefusedFinding {
  readonly finding: FindingRef;
  readonly cause: 'unlocated' | 'unrecordable';
}

/**
 * The record a review panel's seats combine into, written by the runtime
 * once every seat of review task `taskId` has passed (A-R31-04). It names
 * each seat with its findings record, holds one entry for each distinct
 * category, path and line, and lists every refused finding with its cause.
 * No model writes or summarises it, and it adds and drops nothing: the
 * Vault refuses one that does not account for every seat finding exactly
 * once (I2). The review task's status never reads it (D-P4-07).
 */
export interface ReviewPanelRecord {
  readonly runId: RunId;
  /** The review task the panel seats: seat one's id. */
  readonly taskId: TaskId;
  /** Seat one first, in the order the policy names the seats. */
  readonly seats: readonly PanelSeat[];
  readonly entries: readonly PanelEntry[];
  readonly refused: readonly PanelRefusedFinding[];
  readonly collectedBy: 'runtime';
}

/**
 * Why a finding is addressed, from the runtime's own records only (R28, A-R28-02, I2):
 * a runtime-observed change reached the place it cites. Never proof that the
 * cited problem is fixed; no outcome claims that yet.
 * `covered-change`: a later run's merged change altered a hunk holding the
 * cited line, mapped to that run's base, and its pinned coverage check passed
 * with a changed line of the hunk executed. `draft-changed`: the cited file's
 * hash differs between the draft the critic read and the locked draft.
 */
export type FindingResolution =
  | {
      readonly kind: 'covered-change';
      readonly runId: RunId;
      readonly mergeCommit: string;
      /** The cited line as it stands at the resolving run's base. */
      readonly path: string;
      readonly line: number;
      /** The hunk of the resolving change that holds it: its base-side start and count, and its head-side start and count. */
      readonly hunk: { readonly oldStart: number; readonly oldLines: number; readonly newStart: number; readonly newLines: number };
      /** The hunk's head-side lines the coverage report saw run; never empty. */
      readonly executed: readonly number[];
      readonly evidence: VaultRef;
    }
  | { readonly kind: 'draft-changed'; readonly lock: VaultRef; readonly raised: string; readonly locked: string };

/**
 * What became of a finding (R28). `open` is never recorded: a finding with no
 * outcome record is open, so an unknown outcome never reads as addressed. A
 * dismissal is a person's, with a cause and no text (A-R16-05).
 */
export type FindingOutcome =
  | { readonly kind: 'addressed'; readonly resolution: FindingResolution }
  | { readonly kind: 'dismissed'; readonly cause: DismissalCause };

/** A finding's one outcome, write-once and content-addressed (R28). `at` is the runtime's clock. */
export interface FindingOutcomeRecord {
  readonly finding: FindingRef;
  readonly outcome: FindingOutcome;
  readonly at: string;
  readonly collectedBy: 'runtime';
}

/** An outcome as stored, beside the SHA-256 of its bytes, which is its name. */
export interface FindingOutcomeEntry {
  readonly record: FindingOutcomeRecord;
  readonly sha256: string;
}

/**
 * A nightly reviewer's seat and what came of it (R13b). `claim` is the
 * reviewer's final message, kept as its claim: no record reads it as a
 * finding, and no prompt is ever given it (I2, I7). `usage` and `egress` are
 * read from the sandbox at teardown, since the job has no run whose records
 * could hold them (D-R13b-02). Each is null where no call was made.
 * `harnessImage` is the image the seat's sandbox was started from, as the
 * runtime provisioned it and never as a driver says (I2, R137): null where
 * no call was made, and named for every call that was, one that failed or
 * whose sandbox could not be read at teardown included. A review stored
 * before R137 has none and is read as `not-recorded`, which the Vault refuses
 * to write.
 */
export interface NightlyReview {
  readonly subject: ReviewSubject | null;
  readonly role: RoleVersion | null;
  readonly seat: NightlySeat | null;
  readonly usage: MeterReading | null;
  readonly egress: EgressLog | null;
  readonly harnessImage: HarnessImage | null;
  readonly claim: AgentClaim | null;
  readonly findings: readonly ReviewFinding[];
}

/** A nightly record as stored, beside the SHA-256 of its bytes, which is its name. */
export interface NightlyEntry {
  readonly record: NightlyRecord;
  readonly sha256: string;
}

/**
 * One object the store holds, as `listObjects` yields it (A-R13a-05).
 * `path` is relative to the store, with forward slashes. `named` says
 * whether the file's name is the SHA-256 of its bytes (`content`) or a run,
 * a number, or an id (`name`), which only a previous night's hash can check.
 */
export interface StoredObject {
  readonly path: string;
  readonly runId: RunId | null;
  readonly named: 'content' | 'name';
  readonly bytes: Uint8Array;
}

/**
 * I1: no generic write(). Every mutator is a named, audited operation the runtime
 * calls. No method on this interface is reachable from inside a Workspace.
 */
export interface Vault {
  read(ref: VaultRef): Promise<Uint8Array>;
  lock(runId: RunId, paths: string[], by: StationId): Promise<LockManifest>;
  verifyLocks(runId: RunId): Promise<LockVerdict>;
  writeEvidence(b: EvidenceBundle): Promise<VaultRef>;
  recordViolation(v: IntegrityViolation): Promise<VaultRef>;
  /** Refused when the run already has an admission record. */
  recordAdmission(a: AdmissionRecord): Promise<VaultRef>;
  /** The result exactly as the driver returned it. A claim a later station reads comes from here, never from memory. */
  recordTaskResult(runId: RunId, r: TaskResult): Promise<VaultRef>;
  /** What one driver call cost, as the runtime read it from the relay. Refused unless `collectedBy` is `'runtime'`. */
  recordUsage(r: UsageRecord): Promise<VaultRef>;
  /**
   * One enforcement decision, as the runtime recorded it for the component
   * that made it. Refused unless `collectedBy` is `'runtime'`. Needs no run
   * state: a refused admission is recorded under the run id it asked for, and
   * nothing else is written for it (D-P14-01).
   */
  recordDecision(d: EnforcementDecision): Promise<VaultRef>;
  /**
   * Every decision recorded for a run, in the order recorded: a later
   * `recordDecision` is listed after an earlier one, so of two decisions
   * carrying the same `decidedAt` the later in the list was written last
   * (A-R77-01). A record stored before the order was kept is listed before
   * every one stored since, by its `decidedAt` and then its hash, which is
   * the best order such a record can have (A-R41-01). Empty for a run with
   * none (D-P14-02).
   */
  readDecisions(runId: RunId): Promise<readonly VaultRef[]>;
  /**
   * Every evidence bundle stored for a run, in the order recorded, whether
   * or not run state references it: a bundle written before a stop took the
   * commit that would have referenced it is still found (A-R41-01). A bundle
   * stored before the order was kept is listed before every one stored
   * since, by hash: it carries no time to order it by. A bundle written twice
   * is listed twice, since each write is an attempt, and one whose writer
   * stopped before it was given its place is listed last.
   */
  readEvidence(runId: RunId): Promise<readonly VaultRef[]>;
  /** The run's admission record, or null where it has none, whether or not the run has state (A-R41-01). */
  readAdmission(runId: RunId): Promise<VaultRef | null>;
  /** Every violation stored for a run, sorted by hash, whether or not run state or a decision references it (A-R41-01). */
  readViolations(runId: RunId): Promise<readonly VaultRef[]>;
  /**
   * Every usage record stored for a run, in no promised order, whether or not
   * run state references it: a record stored before a crash took the commit
   * that would have referenced it is still found (A-I1a-05).
   */
  readUsage(runId: RunId): Promise<readonly VaultRef[]>;
  /**
   * A base record (D-A-BF-01). Refused unless `collectedBy` is `'runtime'`,
   * and refused where the run already has one for the same draft, or for its
   * admitted checks when `draft` is null: the base a run or a draft is judged
   * against is fixed by its first run, as an admission is (R19).
   */
  recordBaseRun(r: BaseRunRecord): Promise<VaultRef>;
  /** The base record for `draft`, or for the admitted checks when null; null when they have not run over the base. */
  readBaseRun(runId: RunId, draft: string | null): Promise<VaultRef | null>;
  /** The intent a spec-less run was admitted with. Refused unless it came from the principal and `collectedBy` is `'runtime'` (R19). */
  recordIntent(r: IntentRecord): Promise<VaultRef>;
  /** A rubric as admission read it. Refused unless its hash is its text's (R19). */
  recordRubric(r: RubricRecord): Promise<VaultRef>;
  /** A draft as the runtime read it. Refused unless its hash is the hash of its files (R19). */
  recordDraft(r: DraftRecord): Promise<VaultRef>;
  /** A critic's result for a draft, as the runtime read it (R19). */
  recordCriticResult(r: CriticRecord): Promise<VaultRef>;
  /**
   * A review seat's findings, beside its result (R28). Refused unless
   * `collectedBy` is `'runtime'` and every finding is of its shape.
   */
  recordReviewFindings(r: ReviewFindingsRecord): Promise<VaultRef>;
  /** Every review findings record of a run, in no promised order; empty for a run with none. */
  readReviewFindings(runId: RunId): Promise<readonly VaultRef[]>;
  /**
   * A review panel's record, once per run and review task (A-R31-04),
   * returning its hash. Refused unless `collectedBy` is `'runtime'`, it has
   * two seats or more, each seat's findings record is this run's and that
   * seat's task's with the `readable` it copies, every located finding of
   * every seat is linked exactly once from an entry with its category, path
   * and line, no entry is unlinked or repeated, and every refused finding is
   * listed once with its cause. The same record again returns its hash, so a
   * resume can finish; any other for that task is refused.
   */
  recordReviewPanel(r: ReviewPanelRecord): Promise<string>;
  /** The panel record of review task `taskId`, or null where none is held. */
  readReviewPanel(runId: RunId, taskId: TaskId): Promise<ReviewPanelRecord | null>;
  /** An approved draft as it was written into the artifact root and locked; once per run and station (R19). */
  recordDraftLock(r: DraftLockRecord): Promise<VaultRef>;
  /** The run's lock manifest as it stands, or null when nothing is locked: read, never written, here (R19). */
  readLocks(runId: RunId): Promise<LockManifest | null>;
  /** What `integrate` did on the remote. Refused unless `collectedBy` is `'runtime'` (A-I1b-01). */
  recordIntegration(r: IntegrationRecord): Promise<VaultRef>;
  /** Every integration record of a run, in no promised order; empty for a run that never integrated. */
  readIntegration(runId: RunId): Promise<readonly VaultRef[]>;
  /**
   * Every run the store holds any record for, admitted or refused at
   * admission, sorted by id (A-R2-02). The store names the set, never a
   * caller: a rate over runs a caller picked is a rate over a chosen sample.
   */
  listRuns(): Promise<readonly RunId[]>;
  /**
   * A trigger decision and the candidate it records, in one write under the
   * decision's source and key (A-R22-04, D-R22-02). `false` where that key
   * was written before: the delivery is a replay, and nothing is written.
   * Refused unless `collectedBy` is `'runtime'`, and unless a candidate is
   * given exactly when the outcome names one, under that id.
   */
  recordTriggerDecision(d: TriggerDecision, candidate: CandidateRecord | null): Promise<boolean>;
  /** Every trigger decision, sorted by source then key; kept beside the runs, so `listRuns` never names one. */
  readTriggerDecisions(): Promise<readonly IntakeEntry[]>;
  /** Whether a decision was written under this source and key: a replay is refused on it before its body is parsed (D-R22-02). */
  hasTriggerDecision(source: string, key: string): Promise<boolean>;
  /** The decision that recorded a candidate, or null where no candidate has the id. */
  readCandidate(id: CandidateId): Promise<IntakeEntry | null>;
  /** Marks a candidate admitted as a run, once; `false` where it already was (A-R22-04). */
  markCandidateAdmitted(id: CandidateId, runId: RunId): Promise<boolean>;
  /** Records a candidate as expired, on the runtime's clock; never deletes it. A second call keeps the first time (D-R22-04). */
  markCandidateExpired(id: CandidateId, at: string): Promise<void>;
  /**
   * Records a person's dismissal of a candidate, once (A-R16-05). `false`
   * where the candidate was admitted or dismissed before: a dismissal and an
   * admission spend the same mark, so only one of them ever lands (D-R16-06).
   */
  dismissCandidate(id: CandidateId, cause: DismissalCause, at: string): Promise<boolean>;
  /** Adds one to a bucket's count for an hour and a cause (D-R22-03). */
  countRefusedDelivery(bucket: string, hour: string, cause: CountedRefusalCause): Promise<void>;
  /** Every bucket's counts, sorted by hour then bucket. */
  readRefusedDeliveryCounts(): Promise<readonly RefusedDeliveryCount[]>;
  /**
   * One nightly job's record, write-once and content-addressed beside the
   * runs; its SHA-256 is returned (A-R13a-02). Refused unless `collectedBy`
   * is `'runtime'`.
   */
  recordNightly(r: NightlyRecord): Promise<string>;
  /** Every nightly record, sorted by date, then schedule, then hash. */
  readNightly(): Promise<readonly NightlyEntry[]>;
  /**
   * A finding's outcome, write-once: content-addressed beside the runs, and
   * named once more by its finding, so a finding has one outcome at most
   * (R28). Its SHA-256 is returned, or null where the finding already had an
   * outcome, and nothing is written. Refused unless `collectedBy` is
   * `'runtime'`.
   */
  recordFindingOutcome(r: FindingOutcomeRecord): Promise<string | null>;
  /** Every finding outcome, sorted by `at`, then hash. */
  readFindingOutcomes(): Promise<readonly FindingOutcomeEntry[]>;
  /**
   * A person's dismissal of a learning proposal, write-once: content-addressed
   * beside the runs, and named once more by the proposal's id, so a proposal
   * is dismissed once at most (R11, A-R11-04). Its SHA-256 is returned, or
   * null where the proposal was dismissed before, and nothing is written.
   * Refused unless `collectedBy` is `'runtime'`, the id is a SHA-256 and the
   * cause is one of `PROPOSAL_DISMISSAL_CAUSES`.
   */
  recordProposalDismissal(r: ProposalDismissalRecord): Promise<string | null>;
  /** Every proposal dismissal, sorted by `at`, then hash. */
  readProposalDismissals(): Promise<readonly ProposalDismissalEntry[]>;
  /**
   * One observation, write-once and content-addressed: under its run, or
   * beside the runs where `runId` is null (R8a, D-R8a-03). Its SHA-256 is
   * returned. Refused unless `collectedBy` is `'runtime'`.
   */
  recordObservation(r: ObservationRecord): Promise<string>;
  /** A run's observations, or with null those kept beside the runs; sorted by `recordedAt`, then hash. */
  readObservations(runId: RunId | null): Promise<readonly ObservationEntry[]>;
  /**
   * Every object the store holds, each with its bytes as stored (A-R13a-05).
   * The store names the set, never a caller, so a re-hash over it covers
   * what the store holds rather than what a caller thought to ask for.
   * Read-only.
   */
  listObjects(): AsyncIterable<StoredObject>;
  /** Rejects with a `NoRunState` where the store holds no state for the run, and with anything else only on a fault. */
  readRunState(runId: RunId): Promise<RunState>;
  commitRunState(s: RunState, ifVersion: string): Promise<RunState>;
}
