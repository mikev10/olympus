/**
 * The programmatic entry points: the runtime as a service, of which an
 * in-process call is the first form. P9 puts HTTP in front of them and the CLI
 * behind that. Nothing here writes to a stream, reads argv, or exits; each
 * call returns, and the caller decides what an outcome means (I9).
 *
 * `startRun` admits a run and drives it. `resumeRun` drives an admitted run
 * from its last committed state. `approveStation` records a human's approval
 * of the station exit a run is waiting at. All three read the station machine
 * in `@olympus-ai/core`; the line itself is in `line.ts`.
 */
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import picomatch from 'picomatch';
import {
  approvalKey,
  capabilityRefusal,
  contractTableProblems,
  CRITIC_CONTRACTS,
  criticContractProblems,
  DRAFT_ROLES,
  REVIEWER_ROLE,
  SECURITY_REVIEWER_ROLE,
  DRAFT_STATIONS,
  effectiveApproval,
  grantClears,
  isDraftStation,
  formatDefects,
  isAgentStation,
  isApprovalKey,
  isBackward,
  locksHeldLeaving,
  draftsRejected,
  M1_STATIONS,
  nextStep,
  STATION_CONTRACTS,
  stationCapRefusal,
  StrictPolicyEngine,
  tierFor,
  transition,
  validatePolicyDocument,
  admitTrigger,
  levelOf,
  narrowAtAdmission,
  type AdmittedTrigger,
  type CandidateId,
  type CapabilityScope,
  type TriggerAdmissionCause,
  type TriggerRef,
} from '@olympus-ai/core';
import type {
  BaseRefusalPart,
  ApprovalKey,
  AutonomyLevel,
  CompiledRole,
  DraftCondition,
  DraftRef,
  DraftStation,
  Driver,
  RejectionReason,
  Policy,
  PolicyRefusal,
  RoleId,
  Run,
  RunCancellation,
  RunId,
  RunState,
  RunTemplateId,
  StationId,
  StationRefusal,
  TaskGraph,
  TaskId,
  VaultRef,
} from '@olympus-ai/core';
import { isRunTemplate, validateToolGrants, type ModelIdentity } from '@olympus-ai/core';
import { adapterAdmission, buildAdapterSet, dependencyTrees, isDependencyTree, missingControls, type AdapterSet, type DependencyInstaller } from '@olympus-ai/adapters';
import { compileRoles, readRepoInstructions, type RepoInstructionRefusal, type RoleFileRefusal } from '@olympus-ai/compiler';
import type { CheckSpec } from '@olympus-ai/integrity';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import type { BaseRunRecord, AdmissionRecord, AdmissionRefusal, AdmittedArtifact, RecordedHeldBy, RecordedReadiness, RecordedScanLevel, AdmittedGraph, AdmittedManifest, AdmittedPlan, AdmittedSet, AdmittedSpec, AttemptFailure, CriticRecord, EnforcementDecision, DraftLockRecord, DraftRecord, EvidenceBundle, IntakeEntry, IntentRecord, ResumeRefusal, RubricRecord, RubricVersion, Vault } from '@olympus-ai/vault';
import { criticFindingsOf, repoInstructionsProblem } from '@olympus-ai/vault';
import { resolveCommit, type ReadinessCeiling } from '@olympus-ai/readiness';
import { readUsage, unsettledCalls, worstCaseCost, type WorstCaseCost, type WorstCaseTask } from './cost.js';
import { estimateCost, modelKey, type CostEstimate, type EstimateCell } from './outcomes.js';
import { problemCodes, recordDecision } from './decisions.js';
import { decideStoredViolations, gateFailure, integrateEscalations, readIntegration, reviewDepthOf, runLine, stepGraph, unreferencedEvidence, type GateFailure, type LineArtifacts, type LineContext } from './line.js';
import { redactingVault } from './redaction.js';
import { criticNote, draftBaseParts, draftFloorOf, lockedArtifacts, NOT_DRAFTING, seatDriver, settleBase, type DraftingContext, type DraftingDrivers } from './drafting.js';
import { readRubrics, rubricsProblems, type ReadRubric } from './rubrics.js';
import { parsePlan, ungrantedEnvironments } from './observation-plan.js';
import { DRAFT_DIR, defectIntentText, parseQuestions, parseRunRequirements, type DefectPart, type RunRequirements } from './spec-parts.js';
import type { BuiltGraph } from './graph.js';
import { reachesRemote, type Integrator } from './integrate.js';
import { unsafeComponents, type UnsafeDeclaration } from './safety.js';
import { parseSecurityPart, type SecurityPart, type SecurityScanners } from './security.js';
import { ARTIFACTS_MAX_BYTES, mergedCheckProblems, parseGraph, parseManifest, reproductionProblems, requestProblems, reviewSeatsOf, securityProblems, unreadProblem, type RequestProblem } from './validate.js';
import { readWorkspaceFile, type WorkspaceFileRead } from './workspace-file.js';
import { boundGraph, parseDraftedGraph, seatedRolesOf, type GraphBound, type SeatedRoles } from './planning.js';
import { movedStackProblems, readCarriedSpec, type CarriedFrom, type CarriedRead } from './carried-spec.js';
import { suiteBindingProblems } from './verification.js';
import { panelDriver, panelRefusal, panelsUncombined, reviewDriverOf, reviewFamiliesRefusal } from './panel.js';
import { propertyAdmissionProblems } from './property.js';
import { planInstall } from './install.js';
import { BaseExists, BaseRefusal, basePath, discardRun, entryIn, existsIn, hashAt, snapshotBase, takenAt, treeDigest, within, writeFiles, type LeftBehind, type Taken, type WorkspaceStore } from './workspace.js';

/** How many paths a refusal names before it counts the rest. */
const NAMED_TREES = 20;

/** Why a base holding `paths`, each a directory or link named as a dependency tree, is not admitted (R67). */
function unjudgedTrees(paths: readonly string[]): string {
  const named = paths.slice(0, NAMED_TREES).join('; ');
  const more = paths.length > NAMED_TREES ? `; and ${String(paths.length - NAMED_TREES)} more` : '';
  return `the base holds ${paths.length === 1 ? 'a directory' : 'directories'} named as a dependency tree: ${named}${more}. A run replaces every such directory with its own install before a check runs, so what the base holds there would never be tested, scanned, or reviewed; move, rename, or remove ${paths.length === 1 ? 'it' : 'them'}`;
}

export interface ComponentGraph {
  readonly vault: Vault;
  readonly sandbox: SandboxProvider;
  /** Runs build tasks. */
  readonly driver: Driver;
  /**
   * Runs review tasks. At L3 its model family must differ from every
   * author's, or the seat is refused (I6). Below L3 it may be the same driver,
   * and run state records the seat's independence as reduced.
   */
  readonly reviewer: Driver;
  /**
   * The drivers of a review panel's later seats, seat two first: the host's
   * `reviewer2` and `reviewer3` (R31). Seat one is `reviewer`. A seat the
   * policy's panel names and this lacks is refused at admission; one this
   * holds and the policy does not name is never called.
   */
  readonly panel?: readonly Driver[] | null;
  /**
   * Where the run's trees live: its base, each task's copies, and the trees
   * the checks run over. Runtime-owned and never mounted except as one task's
   * workspace or one verification's read-only tree (D-P6-02).
   */
  readonly workspaces: WorkspaceStore;
  /**
   * Opens and merges the run's pull request at `integrate` (D-I1b-01). Absent,
   * the line stops at the passed exit and a human merges; the graph builder
   * declares that, so no such run goes above L1 (D-I1b-05).
   */
  readonly integrator?: Integrator | null;
  /** The scanners security checks run (R17); the graph builder supplies the declared ones when omitted. */
  readonly scanners?: SecurityScanners;
  /** The dependency installs the line runs before any check (R34); the graph builder supplies the declared ones when omitted. */
  readonly installers?: readonly DependencyInstaller[];
  /**
   * The drivers that seat each drafter and each critic (R19). Required of a
   * run that drafts anything, and never inferred from `driver` or `reviewer`:
   * which seat runs on which model is what the independence grades compare.
   */
  readonly drafting?: DraftingDrivers | null;
}

/**
 * Workspace-relative paths. Each is hashed at admission and locked by its
 * station: `spec`, then `test-design` (tests and manifests), then `plan`
 * (graph). The spec and the acceptance tests may instead be `'draft'`: the
 * run drafts them on the line, and locks what is approved (R19). The spec
 * may instead name an earlier run, `{ from }`, whose spec a person approved:
 * it is carried byte for byte, with its parts, and locked at `spec` (R74).
 */
export interface RequestedArtifacts {
  readonly spec: readonly string[] | 'draft' | CarriedFrom;
  readonly acceptanceTests: readonly string[] | 'draft';
  /**
   * JSON: `{ "checks": CheckSpec[] }`, the acceptance tests' checks beside the
   * verification manifest's, locked with the tests (R19). Optional with
   * supplied tests, whose checks may stay in the verification manifest; never
   * named with drafted tests, which draft their own.
   */
  readonly acceptanceManifest?: string;
  /**
   * JSON: the observation plan (R8b, D-A-OB-11). Required while the policy
   * names `triggers.observe.windowMs`, and refused otherwise; the literal `'draft'`
   * exactly when the acceptance tests are (D-A-OB-12).
   */
  readonly observationPlan?: string;
  /** JSON: `{ "checks": CheckSpec[] }`. */
  readonly verificationManifest: string;
  /**
   * JSON: `{ "tasks": [{ id, station, role, dependsOn, dependencySet, objective? }] }`,
   * or the literal `'draft'`: the run drafts its graph at `plan`, within the
   * policy's `planning` grant, and locks what is approved (A-R5a-01).
   */
  readonly taskGraph: string;
  /**
   * The parts of a supplied spec, each a JSON file locked with it at `spec`.
   * The security part (R17): left out, it is admitted, and refused at the
   * `spec` exit, naming it. The run requirements and the questions (R19):
   * optional, except that drafted tests need the run requirements.
   */
  readonly specParts?: { readonly security?: string; readonly runRequirements?: string; readonly questions?: string };
}

/**
 * A person's intent for a run that drafts its spec, from the human
 * principal's channel and nothing else (R19, I7): free text, or a bug fix's
 * three parts (A-R16-02). A trigger's payload is never one; `from` says so in
 * the type.
 */
export type Intent = TextIntent | BugFixIntent;

export interface TextIntent {
  readonly text: string;
  readonly from: 'principal';
}

/**
 * What a person who read a defect report writes of it: the steps that show
 * the defect, what happens, and what should happen (A-R16-02). These are the
 * facts only the report holds, carried across by a person; no model reads
 * the report (D-A-BF-02).
 */
export interface BugFixIntent extends DefectPart {
  readonly from: 'principal';
  readonly template: 'bug-fix';
}

export interface RunRequest {
  readonly runId: RunId;
  /** Evidence binds to it; a fixture supplies a literal. */
  readonly baseCommit: string;
  readonly requestedLevel: AutonomyLevel;
  /** Absolute path: the Workspace mount source, and the tree the Vault resolves locked paths against. */
  readonly workspace: string;
  readonly artifacts: RequestedArtifacts;
  /** A resolved Policy, validated again here all the same. `loadPolicyFile` is how a service reads one from disk. */
  readonly policy: Policy;
  /**
   * Absolute path of the roles directory on the host: one `<role-id>.md` per
   * role (D-A-RC-01). Read and compiled here, at admission, and pinned in the
   * admission record. No sandbox mounts it, and it may lie inside neither the
   * workspace nor the workspace store, so no agent edits its own
   * instructions or another's (I1).
   */
  readonly roles: string;
  /** Only a graph `buildGraph` made: provenance is read when it is built, never from a graph handed in (D-A-I1-05). */
  readonly components: BuiltGraph;
  /**
   * The intent a spec-less run is drafted from (R19). Required exactly when
   * `artifacts.spec` is `'draft'`: a run with neither a spec nor an intent,
   * or with both, is refused.
   */
  readonly intent?: Intent | null;
  /**
   * Absolute path of the rubrics directory on the host: `spec.md` and
   * `test-design.md`, each a person's rubric for that station's critic (R19).
   * Read at admission for each station the run drafts, held in the Vault, and
   * kept for the run. Like the roles directory, it may lie inside neither the
   * workspace nor the workspace store.
   */
  readonly rubrics?: string | null;
  /**
   * The worst-case cost a person approved, in dollars, or null. Above L0 it
   * must equal the figure admission computes, or the run is refused before
   * anything is written; the refusal carries the figure to approve (D-P9-03).
   */
  readonly approvedCostUsd: number | null;
  /**
   * The intake candidate this run is admitted from, or absent or null for a
   * person's own run (A-R22-04). The run is admitted under the candidate's
   * kind, author trust, and lineage, so that kind's cap and floor bind it,
   * and a candidate admits one run. The intent is still the person's: a
   * candidate supplies none (R19, I7).
   */
  readonly candidate?: CandidateId | null;
  /**
   * The run's template, or absent or null for none (A-R16-02). A person's own
   * run may name one the policy's `runTemplates` lists; a run from a candidate
   * takes the candidate's, and naming another is refused (I4).
   */
  readonly template?: RunTemplateId | null;
  /**
   * Scans the base commit for its readiness ceiling (R40, D-R40-03). A run
   * asked above it is refused at admission. Absent or null, no scan runs and
   * the record says so: the policy terms bind alone (F1). The host always
   * supplies its scanner.
   */
  readonly readiness?: AdmissionReadiness | null;
}

/**
 * The readiness scan admission reads: the ceiling R1 derives for one commit
 * of one checkout. The host's scanner is one (D-R40-04).
 */
export interface AdmissionReadiness {
  ceilingAt(checkout: string, commit: string): Promise<Extract<ReadinessCeiling, { kind: 'scanned' }>>;
}

/** What a caller of the line may observe and ask of it while it drives. Neither can change what is committed. */
export interface DriveHooks {
  /** Asked between steps; a cancellation returned is committed by the line and the run stops (A-P9-01). */
  readonly cancelRequested?: () => RunCancellation | null;
  /** Told of every committed state, in order. */
  readonly onCommit?: (state: RunState) => void;
  /** Told of every failed attempt, after its record is stored (#149). */
  readonly onAttemptFailed?: NonNullable<LineContext['onAttemptFailed']>;
  /** Told of every failed gate, after its decision is stored (R37, #158). */
  readonly onGateFailed?: NonNullable<LineContext['onGateFailed']>;
  /** Input a declared source brought for a build task, which narrows the run first (D-R10-06). The HTTP service never sets it. */
  readonly inputFor?: NonNullable<LineContext['inputFor']>;
}

/** Deliberately no level, policy, or artifacts: a resume reads them from the run's admission record (A-P4-03). */
export interface ResumeRequest {
  readonly runId: RunId;
  readonly components: BuiltGraph;
}

export interface ApprovalRequest {
  readonly runId: RunId;
  readonly key: ApprovalKey;
  /**
   * The hash of the draft approved, at a drafted exit; absent or null at any
   * other. An approval naming another draft than the one waiting is refused,
   * so an approval of one draft never clears another (R19).
   */
  readonly draft?: string | null;
  /** Recorded as given. Authenticating who this is belongs to the API that calls this function (P9). */
  readonly approvedBy: string;
  readonly vault: Vault;
  /** Where the run's base is, which holds its admitted and locked artifacts (R63). */
  readonly workspaces: WorkspaceStore;
}

/**
 * Every way a call to drive a run ends. The refusals before the line carry
 * what a caller needs to act on. A refusal on the line carries the machine's
 * own typed transition and the state the run was left in, or null when it was
 * refused before its first state.
 */
export type RunOutcome =
  /** The run has passed every M1 station's exit gate. */
  | { readonly ok: true; readonly state: RunState }
  | {
      readonly ok: false;
      readonly reason: 'unsafe-above-l1';
      readonly requestedLevel: AutonomyLevel;
      readonly unsafe: readonly UnsafeDeclaration[];
    }
  | { readonly ok: false; readonly reason: 'invalid-request'; readonly problems: readonly RequestProblem[] }
  | {
      readonly ok: false;
      readonly reason: 'cost-unapproved';
      readonly requestedLevel: AutonomyLevel;
      /** The figure to approve, and what makes it up, each task with the model its first call runs on (R42, #144). */
      readonly worstCase: StartingWorstCase;
      /** What past runs say this one will likely cost, beside the bound and never in its place (R2). */
      readonly likely: CostEstimate;
      readonly approvedCostUsd: number | null;
    }
  | {
      readonly ok: false;
      readonly reason: 'controls-unavailable';
      readonly requestedLevel: AutonomyLevel;
      /** Every control the run's adapter set lacks, as the admission record holds them. */
      readonly unavailable: readonly string[];
    }
  /**
   * The level asked for is above the readiness ceiling of the base commit
   * (R40): refused, never downgraded, naming the probe or the scan limit
   * that holds the ceiling.
   */
  /** A run above L0 with no readiness scan (A-R40-02): refused, never admitted on the policy terms alone. */
  | {
      readonly ok: false;
      readonly reason: 'readiness-unscanned';
      readonly requestedLevel: AutonomyLevel;
      readonly detail: string;
    }
  | {
      readonly ok: false;
      readonly reason: 'readiness-refused';
      readonly requestedLevel: AutonomyLevel;
      readonly ceiling: RecordedScanLevel;
      readonly heldBy: RecordedHeldBy;
      readonly commit: string;
      readonly detail: string;
    }
  | {
      readonly ok: false;
      readonly reason: 'policy-refused';
      readonly station: StationId;
      /** The role resolved at the station, or null at a station no role acts at. */
      readonly role: RoleId | null;
      readonly refusal: PolicyRefusal;
    }
  /** The roles directory did not compile: every entry the compiler refused, each named (D-A-RC-02). */
  | { readonly ok: false; readonly reason: 'roles-refused'; readonly refused: readonly RoleFileRefusal[] }
  /**
   * A seat with no role: the roles the task graph names, and `reviewer`, that
   * the directory does not define. The CLI's default prompt is never a
   * fallback (D-A-RC-06).
   */
  | { readonly ok: false; readonly reason: 'role-undefined'; readonly roles: readonly RoleId[] }
  /** The base's repository instructions were refused: every file the reader refused, each named by its path in the base (A-R24-04). */
  | { readonly ok: false; readonly reason: 'instructions-refused'; readonly refused: readonly RepoInstructionRefusal[] }
  | {
      readonly ok: false;
      readonly reason: 'refused';
      readonly at: StationId;
      readonly transition: StationRefusal;
      readonly state: RunState | null;
    }
  /** The trigger policy refused the run's trigger: its kind is not enabled, its author is below the floor, or its lineage is too deep (D-R22-06). */
  | { readonly ok: false; readonly reason: 'trigger-refused'; readonly cause: TriggerAdmissionCause; readonly detail: string }
  /** The candidate waited past the policy's window, on the runtime's clock, and is recorded as expired (D-R22-04). */
  | { readonly ok: false; readonly reason: 'candidate-expired'; readonly candidate: CandidateId }
  | {
      readonly ok: false;
      /** A resume only: a call was made and what it cost was lost, so the run is not driven on top of it (A-I1a-06). */
      readonly reason: 'meter-lost';
      readonly tasks: readonly TaskId[];
      readonly state: RunState;
    };

/** A run admitted and recorded, not yet driven. */
export interface AdmittedRun {
  readonly state: RunState;
  readonly worstCase: WorstCaseCost;
  drive(hooks?: DriveHooks): Promise<RunOutcome>;
}

/** Every outcome admission refuses a run with. */
type AdmissionRefusalOutcome = Exclude<RunOutcome, { ok: true } | { reason: 'meter-lost' }>;

export type AdmissionOutcome =
  | { readonly ok: true; readonly admitted: AdmittedRun }
  // A refusal made after the base was taken carries, beside its own fields, what its discard could not remove (R109, D-R109-05).
  | (AdmissionRefusalOutcome & { readonly leftBehind?: LeftBehind });

export type ApprovalOutcome =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly reason: 'invalid-request'; readonly message: string }
  | { readonly ok: false; readonly reason: 'not-awaiting'; readonly message: string }
  /** The approval named another draft, or the draft waiting carries problems the runtime would refuse to lock (R19). */
  | { readonly ok: false; readonly reason: 'draft-mismatch' | 'draft-invalid'; readonly message: string };

/**
 * A person's rejection of the draft waiting at a drafting station's exit
 * (R19). At `spec` it may carry notes, which reach the next attempt as the
 * approver's words in its variable suffix; at `test-design` it carries a
 * reason from a fixed set and no text, since an approver who has read the
 * repository would otherwise be a channel around the black box (D-A-DS-02).
 */
export interface RejectionRequest {
  readonly runId: RunId;
  readonly key: ApprovalKey;
  readonly draft: string;
  readonly rejectedBy: string;
  readonly notes?: string | null;
  readonly reason?: RejectionReason | null;
  readonly vault: Vault;
  /** Where the run's base is, which holds its admitted and locked artifacts (R63). */
  readonly workspaces: WorkspaceStore;
}

export type RejectionOutcome =
  | { readonly ok: true; readonly state: RunState; readonly parked: boolean }
  | { readonly ok: false; readonly reason: 'invalid-request' | 'not-awaiting' | 'draft-mismatch'; readonly message: string };

const engine = new StrictPolicyEngine();

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

/** The contract table is code, not input; a table that breaks its own rules is a defect, and nothing runs on it. */
function requireContractTable(): void {
  const problems = [...contractTableProblems(STATION_CONTRACTS), ...criticContractProblems(CRITIC_CONTRACTS)];
  if (problems.length > 0) {
    throw new Error(`station contracts: ${problems.map((p) => `${p.station}: ${p.message}`).join('; ')}`);
  }
}

/** The policy as the runtime will use it: validated and re-resolved, never the caller's object (D-P3-09). */
function checkedPolicy(value: unknown): { ok: true; policy: Policy } | { ok: false; message: string } {
  const checked = validatePolicyDocument(value);
  if (!checked.ok) return { ok: false, message: formatDefects(checked.defects) };
  return { ok: true, policy: engine.resolvePolicy(checked.document) };
}

interface ReadArtifact {
  readonly admitted: AdmittedArtifact;
  readonly bytes: Uint8Array;
}

/** An artifact of the run's base, which the runtime wrote: admission put each one there as a regular file with the bytes it hashed. */
async function readArtifact(base: string, path: string): Promise<ReadArtifact | undefined> {
  try {
    const bytes = await readFile(resolve(base, path));
    return { admitted: { path, sha256: sha256(bytes) }, bytes };
  } catch {
    return undefined;
  }
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed;
  } catch {
    return undefined;
  }
}

interface Admitted {
  readonly artifacts: AdmissionRecord['artifacts'];
  /** The supplied graph, or null for a graph the run drafts at `plan` (R5a). */
  readonly graph: TaskGraph | null;
  /** What a drafted graph is held to; null for a supplied one. */
  readonly bound: GraphBound | null;
  /** The verification manifest's checks and a supplied acceptance manifest's. */
  readonly checks: CheckSpec[];
  readonly securityPart: SecurityPart | null;
  readonly requirements: RunRequirements | null;
  readonly drafted: Readonly<Record<DraftStation, boolean>>;
}

/** The parsed value of a JSON part, or the problems that keep it from being one. */
function parsedPart<T>(
  file: ReadArtifact | undefined, at: string, label: string, parse: (value: unknown) => { ok: true; part: T } | { ok: false; problems: RequestProblem[] }, problems: RequestProblem[],
): T | null {
  if (file === undefined) return null;
  const json = parseJson(file.bytes);
  if (json === undefined) {
    problems.push({ path: at, code: 'not-json', message: `the ${label} is not JSON` });
    return null;
  }
  const parsed = parse(json);
  if (!parsed.ok) {
    problems.push(...parsed.problems);
    return null;
  }
  return parsed.part;
}

/** A file a request's artifacts name: where the request names it, its path, and whether admission parses its bytes. */
interface NamedArtifact {
  readonly at: string;
  readonly path: string;
  readonly parsed: boolean;
}

/** A file admission read: its path and hash, and its bytes where admission parses them. */
interface HashedArtifact {
  readonly admitted: AdmittedArtifact;
  readonly bytes: Uint8Array | null;
}

/** How many of a request's files are read at once (R103, D-R103-05). */
const ARTIFACT_READS_AT_ONCE = 4;

/**
 * Reads every named file through the workspace's reader, a few at a time.
 * Bytes no one parses are hashed and let go. Once the files read hold more
 * than `ARTIFACTS_MAX_BYTES` together no further read starts, and the request
 * is refused by that bound alone. A file named twice, however the two names
 * are spelled or linked, is refused at its second name (R103, #395).
 */
async function readArtifacts(workspace: string, named: readonly NamedArtifact[]): Promise<{ ok: true; files: ReadonlyMap<string, HashedArtifact> } | { ok: false; problems: RequestProblem[] }> {
  const outcomes: Array<{ readonly ok: true; readonly identity: string | null } | Extract<WorkspaceFileRead, { ok: false }> | undefined> = [];
  const hashed: Array<HashedArtifact | undefined> = [];
  let next = 0;
  let total = 0;
  const reader = async (): Promise<void> => {
    while (total <= ARTIFACTS_MAX_BYTES && next < named.length) {
      const index = next;
      next += 1;
      const entry = named[index];
      if (entry === undefined) return;
      const result = await readWorkspaceFile(workspace, entry.path);
      if (result.ok) {
        total += result.bytes.byteLength;
        // The bytes of a file admission does not parse are let go here, hashed.
        hashed[index] = { admitted: { path: entry.path, sha256: sha256(result.bytes) }, bytes: entry.parsed ? result.bytes : null };
        outcomes[index] = { ok: true, identity: result.identity };
      } else {
        outcomes[index] = result;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(ARTIFACT_READS_AT_ONCE, named.length) }, reader));
  if (total > ARTIFACTS_MAX_BYTES) {
    return { ok: false, problems: [{ path: 'artifacts', code: 'too-large', message: `the artifacts hold more than ${String(ARTIFACTS_MAX_BYTES)} bytes together, the most a request may hold` }] };
  }
  const problems: RequestProblem[] = [];
  const files = new Map<string, HashedArtifact>();
  const first = new Map<string, NamedArtifact>();
  named.forEach((entry, index) => {
    const outcome = outcomes[index];
    const file = hashed[index];
    if (outcome === undefined) return;
    if (!outcome.ok) {
      problems.push(unreadProblem(entry.at, entry.path, outcome));
      return;
    }
    // A file with no identity could be another name for one already read, and nothing here could tell (review, codex-1 and gemini-7).
    if (outcome.identity === null) {
      problems.push(unreadProblem(entry.at, entry.path, { ok: false, code: 'unreadable', why: 'its file system gives it no file id, so another name for the same file could not be found' }));
      return;
    }
    const earlier = first.get(outcome.identity);
    if (earlier !== undefined) {
      problems.push({ path: entry.at, code: 'duplicate', message: `${entry.at}: '${entry.path}' is the file ${earlier.at} names as '${earlier.path}'` });
      return;
    }
    first.set(outcome.identity, entry);
    if (file !== undefined) files.set(entry.at, file);
  });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, files };
}

/**
 * Reads and hashes every supplied artifact, and parses the ones the line
 * reads, from the same bytes. A drafted artifact is recorded as drafted and
 * read nothing (R19).
 */
async function admitArtifacts(req: RunRequest, planning: Policy['planning'], reviewSeats: number, carried: CarriedRead | null): Promise<{ ok: true; admitted: Admitted } | { ok: false; problems: RequestProblem[] }> {
  // A drafted graph is read nothing here: it does not exist yet, and what admission checks instead is its bound (A-R5a-01).
  const graphDrafted = req.artifacts.taskGraph === 'draft';
  const graphBound = graphDrafted && planning !== null ? { maxBuildTasks: planning.maxBuildTasks, roles: [...planning.roles] } : null;
  // Every file the request names, in the order it names them; only the files admission parses keep their bytes (R103).
  // A carried spec names no file: its bytes were read from the Vault, never from the workspace (R74).
  const named: NamedArtifact[] = [];
  for (const list of ['spec', 'acceptanceTests'] as const) {
    const paths: unknown = req.artifacts[list];
    if (Array.isArray(paths)) (paths as readonly string[]).forEach((path, i) => named.push({ at: `artifacts.${list}[${String(i)}]`, path, parsed: false }));
  }
  const parsed = (at: string, path: string | undefined): void => {
    if (path !== undefined) named.push({ at, path, parsed: true });
  };
  const parts = req.artifacts.specParts ?? {};
  parsed('artifacts.verificationManifest', req.artifacts.verificationManifest);
  // Only these two are ever drafted; anywhere else 'draft' names a file, and is read as one (review, codex-3 and gemini-1).
  if (!graphDrafted) parsed('artifacts.taskGraph', req.artifacts.taskGraph);
  parsed('artifacts.acceptanceManifest', req.artifacts.acceptanceManifest);
  if (req.artifacts.observationPlan !== 'draft') parsed('artifacts.observationPlan', req.artifacts.observationPlan);
  // The request's own fields only: what validation checked and the count counted (review, gemini-5).
  for (const key of ['security', 'runRequirements', 'questions'] as const) {
    if (Object.hasOwn(parts, key)) parsed(`artifacts.specParts.${key}`, parts[key]);
  }
  const read = await readArtifacts(req.workspace, named);
  if (!read.ok) return { ok: false, problems: read.problems };
  const file = (at: string): ReadArtifact | undefined => {
    const entry = read.files.get(at);
    const bytes = entry?.bytes ?? null;
    return entry === undefined || bytes === null ? undefined : { admitted: entry.admitted, bytes };
  };
  const setOf = (list: 'spec' | 'acceptanceTests'): AdmittedArtifact[] | 'drafted' => {
    const paths: unknown = req.artifacts[list];
    if (!Array.isArray(paths)) return 'drafted';
    return paths.flatMap((_, i) => {
      const entry = read.files.get(`artifacts.${list}[${String(i)}]`);
      return entry === undefined ? [] : [entry.admitted];
    });
  };
  const problems: RequestProblem[] = [];
  const tests = setOf('acceptanceTests');
  const manifestFile = file('artifacts.verificationManifest');
  const graphFile = file('artifacts.taskGraph');
  const acceptanceFile = file('artifacts.acceptanceManifest');
  const planPath = req.artifacts.observationPlan;
  const planFile = file('artifacts.observationPlan');
  // A carried spec's parts are the ones its earlier run's lock named, parsed below as a supplied spec's are (R74).
  const securityFile = carried === null ? file('artifacts.specParts.security') : carried.security;
  const requirementsFile = carried === null ? file('artifacts.specParts.runRequirements') : carried.runRequirements;
  const questionsFile = carried === null ? file('artifacts.specParts.questions') : carried.questions;
  if (manifestFile === undefined || (graphFile === undefined && !graphDrafted)) return { ok: false, problems };

  const securityPart = parsedPart(securityFile, 'artifacts.specParts.security', 'security part', parseSecurityPart, problems);
  const requirements = parsedPart(requirementsFile, 'artifacts.specParts.runRequirements', 'run-requirements part', (v) => parseRunRequirements(v, 'artifacts.specParts.runRequirements'), problems);
  parsedPart(questionsFile, 'artifacts.specParts.questions', 'questions part', (v) => parseQuestions(v, 'artifacts.specParts.questions'), problems);

  const manifestJson = parseJson(manifestFile.bytes);
  const graphJson = graphFile === undefined ? undefined : parseJson(graphFile.bytes);
  if (manifestJson === undefined) problems.push({ path: 'artifacts.verificationManifest', code: 'not-json', message: 'the verification manifest is not JSON' });
  if (graphFile !== undefined && graphJson === undefined) problems.push({ path: 'artifacts.taskGraph', code: 'not-json', message: 'the task graph is not JSON' });
  // Beside an acceptance manifest, supplied or drafted, the two are held to a reproduction together (R19).
  const alone = acceptanceFile === undefined && tests !== 'drafted';
  const manifest = parseManifest(manifestJson, { alone });
  const graph = graphFile === undefined ? null : parseGraph(graphJson, { runId: req.runId, baseCommit: req.baseCommit, workspace: req.workspace, reviewSeats });
  if (manifestJson !== undefined && !manifest.ok) problems.push(...manifest.problems);
  if (graphJson !== undefined && graph !== null && !graph.ok) problems.push(...graph.problems);
  let acceptanceChecks: CheckSpec[] = [];
  if (acceptanceFile !== undefined) {
    const json = parseJson(acceptanceFile.bytes);
    const parsed = parseManifest(json, { alone: false });
    if (json === undefined) problems.push({ path: 'artifacts.acceptanceManifest', code: 'not-json', message: 'the acceptance manifest is not JSON' });
    else if (!parsed.ok) problems.push(...parsed.problems.map((p) => ({ ...p, path: p.path.replace(/^manifest/, 'acceptanceManifest') })));
    else acceptanceChecks = parsed.checks;
  }
  // A supplied plan is held to its shape here and recorded parsed, so `observe` reads it from the store alone (D-R8b-01).
  let observationPlan: AdmittedPlan = planPath === 'draft' ? { source: 'drafted' } : { source: 'none' };
  if (planFile !== undefined) {
    const json = parseJson(planFile.bytes);
    const parsed = json === undefined ? undefined : parsePlan(json, 'observationPlan');
    if (parsed === undefined) problems.push({ path: 'artifacts.observationPlan', code: 'not-json', message: 'the observation plan is not JSON' });
    else if (!parsed.ok) problems.push(...parsed.problems);
    else {
      // An environment no enabled subscription lists could never be seen: refused here, by name, never left to read `missing` (R30, I5).
      const ungranted = ungrantedEnvironments(parsed.plan, req.policy.triggers);
      for (const u of ungranted) {
        const path = `observationPlan.${u.role}[${String(u.index)}]`;
        problems.push({ path, code: 'not-subscribed', message: `${path}: no enabled deploy-status subscription lists the environment '${u.environment}'` });
      }
      if (ungranted.length === 0) observationPlan = { source: 'supplied', file: planFile.admitted, plan: parsed.plan };
    }
  }
  if (problems.length > 0 || !manifest.ok || (graph !== null && !graph.ok)) return { ok: false, problems };
  // Neither a file nor a bound: `admission` refuses a drafted graph under a policy that grants no planning before this is called.
  const taskGraph: AdmittedGraph | null = graphFile !== undefined ? { source: 'supplied', file: graphFile.admitted } : graphBound === null ? null : { source: 'drafted', bound: graphBound };
  if (taskGraph === null) return { ok: false, problems: [{ path: 'artifacts.taskGraph', code: 'not-applicable', message: 'the policy grants no planning, so no run drafts its task graph' }] };
  if (acceptanceFile !== undefined) {
    const merged = mergedCheckProblems(manifest.checks, acceptanceChecks);
    if (merged.length > 0) return { ok: false, problems: merged };
  }

  const set = (files: AdmittedArtifact[] | 'drafted'): AdmittedSet => (files === 'drafted' ? { source: 'drafted' } : { source: 'supplied', files });
  const acceptanceManifest: AdmittedManifest = tests === 'drafted' ? { source: 'drafted' } : acceptanceFile === undefined ? { source: 'none' } : { source: 'supplied', file: acceptanceFile.admitted };
  const admittedSpec: AdmittedSpec = carried === null
    ? set(setOf('spec'))
    : { source: 'carried', from: carried.from, lockSha256: carried.lockSha256, draft: carried.draft, files: [carried.spec.admitted] };
  return {
    ok: true,
    admitted: {
      artifacts: {
        spec: admittedSpec,
        acceptanceTests: set(tests),
        acceptanceManifest,
        verificationManifest: manifestFile.admitted,
        taskGraph,
        observationPlan,
        specParts: { security: securityFile?.admitted ?? null, runRequirements: requirementsFile?.admitted ?? null, questions: questionsFile?.admitted ?? null },
      },
      graph: graph === null ? null : graph.graph,
      bound: graphBound,
      checks: [...manifest.checks, ...acceptanceChecks],
      securityPart,
      requirements,
      drafted: { spec: admittedSpec.source === 'drafted', 'test-design': tests === 'drafted', plan: graphDrafted },
    },
  };
}

/** The stations a run drafts at, in line order. */
function draftedStations(drafted: Readonly<Record<DraftStation, boolean>>): DraftStation[] {
  return DRAFT_STATIONS.filter((station) => drafted[station]);
}

/**
 * Why a run's drafting cannot be admitted (R19): an intent where none is
 * drafted from or none where one is, drafting drivers missing, a drafts
 * directory the workspace already holds, and a test drafter or critic
 * granted egress, which would let it reach what the black box keeps from it.
 */
function draftingProblems(req: RunRequest, drafted: Readonly<Record<DraftStation, boolean>>, policy: Policy, template: RunTemplateId | null): RequestProblem[] {
  const problems: RequestProblem[] = [];
  const intent: unknown = req.intent ?? null;
  if (template === 'bug-fix') problems.push(...bugFixProblems(req));
  else if (isRecord(intent) && Object.hasOwn(intent, 'template')) {
    problems.push({ path: 'intent', code: 'not-applicable', message: 'a bug-fix intent is for a bug-fix run, and this run names no template' });
  } else if (drafted.spec) {
    const i = intent as Partial<TextIntent> | null;
    if (i === null) problems.push({ path: 'intent', code: 'missing', message: 'a run that drafts its spec is drafted from a person\'s intent, and none was given' });
    else if (typeof i !== 'object' || typeof i.text !== 'string' || i.text.trim() === '' || i.from !== 'principal' || Object.keys(i).length !== 2) {
      problems.push({ path: 'intent', code: 'not-an-intent', message: 'an intent is a person\'s text from the principal\'s channel: { text, from: \'principal\' }' });
    } else if (Buffer.byteLength(i.text, 'utf8') > INTENT_MAX_BYTES) {
      problems.push({ path: 'intent', code: 'not-an-intent', message: `an intent is at most ${String(INTENT_MAX_BYTES)} bytes` });
    }
  } else if (intent !== null) {
    problems.push({ path: 'intent', code: 'not-applicable', message: 'an intent is what a spec is drafted from; a run admitted with its spec takes none' });
  }
  const stations = draftedStations(drafted);
  if (stations.length > 0 && (req.components.drafting ?? null) === null) {
    problems.push({ path: 'components.drafting', code: 'unseated', message: 'a run that drafts needs the drivers that seat each drafter and each critic; none is inferred from the build or review driver' });
  }
  if (stations.length > 0 && (req.rubrics ?? null) === null) {
    problems.push({ path: 'rubrics', code: 'unseated', message: 'a run that drafts needs the rubrics its critics check drafts against' });
  }
  if (drafted['test-design']) {
    // The timeout and case count the runtime writes into each drafted check are policy's; with none set, no check can be built (A-R60-01, I5).
    if (policy.draftedChecks === null) {
      problems.push({ path: 'policy.draftedChecks', code: 'missing', message: 'a run that drafts its acceptance tests needs policy.draftedChecks: { timeoutMs, propertyRuns }, which the runtime writes into each check it builds from the draft' });
    }
    for (const seat of ['drafter', 'critic'] as const) {
      const role = DRAFT_ROLES['test-design'][seat];
      const scope = Object.hasOwn(policy.roles, role) ? policy.roles[role] : undefined;
      const egress = scope?.network.egress;
      if (egress !== undefined && egress !== 'none' && egress.length > 0) {
        problems.push({ path: `policy.roles.${role}.network.egress`, code: 'not-black-box', message: `the ${role} is black-box in fact: it reaches the model through its relay and nothing else, so its egress is none` });
      }
    }
  }
  // The planner reads the locked spec and the base, and reaches nothing beyond its model relay: what it could fetch would be input no grant names (R5a, I7).
  if (drafted.plan) {
    for (const seat of ['drafter', 'critic'] as const) {
      const role = DRAFT_ROLES.plan[seat];
      const scope = Object.hasOwn(policy.roles, role) ? policy.roles[role] : undefined;
      const egress = scope?.network.egress;
      if (egress !== undefined && egress !== 'none' && egress.length > 0) {
        problems.push({ path: `policy.roles.${role}.network.egress`, code: 'not-applicable', message: `the ${role} reaches the model through its relay and nothing else, so its egress is none` });
      }
    }
  }
  return problems;
}

/** The most bytes an intent may hold: it reaches the spec drafter in its prompt. */
const INTENT_MAX_BYTES = 32 * 1024;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The earlier run a request's spec names, or null where it names files or `'draft'` (R74). `requestProblems` held its shape. */
function carriedFrom(spec: RequestedArtifacts['spec']): RunId | null {
  // requestProblems held it to the run id rule, so it is one the Vault can name (R74).
  return isRecord(spec) && typeof spec.from === 'string' ? (spec.from as RunId) : null;
}

const BUG_FIX_PARTS = ['steps', 'actual', 'expected'] as const;

/**
 * Why a bug-fix run cannot be admitted (A-R16-02): its spec or its tests
 * supplied rather than drafted, or an intent that is not the three parts,
 * naming each part missing. A person who read the report writes the parts;
 * the drafters write the rest, so nothing written by someone who read the
 * report is judged as a check (D-A-BF-02).
 */
function bugFixProblems(req: RunRequest): RequestProblem[] {
  const problems: RequestProblem[] = [];
  if (req.artifacts.spec !== 'draft') {
    problems.push({ path: 'artifacts.spec', code: 'supplied', message: "a bug-fix run drafts its spec from the intent's parts; a supplied or carried spec is refused" });
  }
  if (req.artifacts.acceptanceTests !== 'draft') {
    problems.push({ path: 'artifacts.acceptanceTests', code: 'supplied', message: 'a bug-fix run drafts its acceptance tests from the locked spec alone; supplied tests are refused' });
  }
  const intent: unknown = req.intent ?? null;
  if (intent === null) {
    problems.push({ path: 'intent', code: 'missing', message: 'a bug-fix run is drafted from the steps, what happens, and what should happen, and no intent was given' });
    return problems;
  }
  if (!isRecord(intent) || intent.from !== 'principal' || intent.template !== 'bug-fix') {
    problems.push({ path: 'intent', code: 'not-an-intent', message: "a bug-fix intent is { from: 'principal', template: 'bug-fix', steps, actual, expected }" });
    return problems;
  }
  for (const key of Object.keys(intent)) {
    if (!['from', 'template', ...BUG_FIX_PARTS].includes(key)) problems.push({ path: `intent.${key}`, code: 'not-applicable', message: `'${key}' is not a part of a bug-fix intent` });
  }
  for (const part of BUG_FIX_PARTS) {
    const value = intent[part];
    if (typeof value !== 'string' || value.trim() === '') problems.push({ path: `intent.${part}`, code: 'missing', message: `a bug-fix intent's '${part}' is a person's non-empty text` });
  }
  const bytes = BUG_FIX_PARTS.reduce((sum, part) => {
    const value = intent[part];
    return sum + (typeof value === 'string' ? Buffer.byteLength(value, 'utf8') : 0);
  }, 0);
  if (bytes > INTENT_MAX_BYTES) problems.push({ path: 'intent', code: 'not-an-intent', message: `an intent is at most ${String(INTENT_MAX_BYTES)} bytes, its parts together` });
  return problems;
}

/**
 * The run's template, or why the request cannot have it (A-R16-02, I4). A
 * run from a candidate takes the candidate's, read here with no side effect;
 * a person's run takes the one it names, which the policy must list.
 */
async function templateOf(req: RunRequest, policy: Policy): Promise<{ ok: true; template: RunTemplateId | null } | { ok: false; problems: RequestProblem[] }> {
  const named: unknown = req.template ?? null;
  if (named !== null && !isRunTemplate(named)) return { ok: false, problems: [{ path: 'template', code: 'not-a-template', message: "a run's template is one of the registry's run templates: 'bug-fix'" }] };
  if (req.candidate != null) {
    const entry = await req.components.vault.readCandidate(req.candidate);
    if (entry?.candidate == null) return { ok: false, problems: [{ path: 'candidate', code: 'unknown-candidate', message: `no intake candidate ${req.candidate}` }] };
    const own = isRunTemplate(entry.candidate.template) ? entry.candidate.template : null;
    if (named !== null && named !== own) {
      return { ok: false, problems: [{ path: 'template', code: 'not-the-candidates', message: `candidate ${req.candidate} was recorded under '${entry.candidate.template}', and a run from it takes that template, never another` }] };
    }
    return { ok: true, template: own };
  }
  if (named !== null && !(policy.triggers.runTemplates ?? []).includes(named)) {
    return { ok: false, problems: [{ path: 'template', code: 'not-granted', message: `the policy's triggers.runTemplates does not list '${named}', so a person's own run may not take it` }] };
  }
  return { ok: true, template: named };
}

/**
 * I5: an L3 run is refused while any control is unavailable, naming each one,
 * and a run below L3 is not refused here. Read from the admission record, so
 * a resume holds the run to what admission found rather than to what its
 * caller says now (D-P8-03).
 */
export function admissionRefusal(record: AdmissionRecord): Extract<RunOutcome, { reason: 'controls-unavailable' | 'readiness-unscanned' | 'readiness-refused' }> | undefined {
  const level = record.run.requestedLevel;
  // Controls first: no scan grants L3, so the readiness check refuses every L3 run, and run first it would hide
  // the control an L3 run lacks (A-R40-02).
  if (level === 3 && record.unavailableControls.length > 0) {
    return { ok: false, reason: 'controls-unavailable', requestedLevel: level, unavailable: [...record.unavailableControls] };
  }
  if (level === 0) return undefined;
  // Above L0 a scan is required (A-R40-02): a record with no term (written before R40) or one R40 wrote with no
  // scanner is refused, on admission and on resume alike.
  const readiness = record.readiness;
  if (readiness?.kind !== 'scanned') {
    return {
      ok: false, reason: 'readiness-unscanned', requestedLevel: level,
      detail: `L${String(level)} requested with no readiness scan of the base commit. A run above L0 needs one; refused, not admitted on the policy terms alone.`,
    };
  }
  if (level > readiness.level) {
    const held = readiness.heldBy.kind === 'probe' ? `held by probe ${readiness.heldBy.probe}` : 'no scan grants L3';
    return {
      ok: false, reason: 'readiness-refused', requestedLevel: level, ceiling: readiness.level, heldBy: readiness.heldBy, commit: readiness.commit,
      detail: `L${String(level)} requested exceeds the readiness ceiling L${String(readiness.level)} of commit ${readiness.commit} (${held}). Refused, not downgraded.`,
    };
  }
  return undefined;
}

/**
 * The controls the base's adapter set lacks: what the set reports, and what
 * its empty slots show whether it reports them or not. The same union the
 * adapters' own refusal takes, so what is recorded is what that refusal
 * would name (D-P8-03).
 */
function unavailableControls(set: AdapterSet, level: AutonomyLevel): string[] {
  const unavailable = [...new Set([...set.unavailableControls(), ...missingControls(set)])].sort();
  const refusal = adapterAdmission(set, level);
  // The two derive from the same set; if they ever disagree the record would misstate the refusal.
  if (!refusal.ok && refusal.unavailable.join('\0') !== unavailable.join('\0')) {
    throw new Error('admission: the recorded controls and the adapters\' own refusal disagree');
  }
  return unavailable;
}

/** The base's adapter set, its static-analysis slot holding the graph's scanner where the stack has one. */
export async function adapterSetOf(base: string, components: BuiltGraph): Promise<AdapterSet> {
  return buildAdapterSet(base, { provider: null, coverage: null, staticAnalysis: components.scanners.staticAnalysis });
}

/** The workspace store's root may not overlap the workspace it snapshots: a task would then be handed a tree that holds its own history. */
function storeProblems(req: RunRequest): RequestProblem[] {
  const { root } = req.components.workspaces;
  if (!within(root, req.workspace) && !within(req.workspace, root)) return [];
  return [{ path: 'components.workspaces', code: 'overlaps', message: `the workspace store ${root} and the workspace ${req.workspace} overlap; each must lie outside the other` }];
}

/** `path` with every link resolved, or as given where it cannot be: a directory that does not exist is refused when it is compiled. */
async function resolved(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

/**
 * The roles directory may lie inside neither the workspace nor the workspace
 * store, nor hold either: a copy of what is there is what a sandbox mounts,
 * and a role there is one an agent could rewrite. Compared with every link
 * resolved, so a link is no way around it (I1, D-R20-04).
 */
async function rolesProblems(req: RunRequest): Promise<RequestProblem[]> {
  if (typeof req.roles !== 'string' || req.roles === '' || !isAbsolute(req.roles)) {
    return [{ path: 'roles', code: 'not-absolute', message: 'roles must be the absolute path of the roles directory' }];
  }
  const roles = await resolved(req.roles);
  const places = [['workspace', req.workspace], ['workspace store', req.components.workspaces.root]] as const;
  for (const [name, place] of places) {
    const outer = await resolved(place);
    if (within(outer, roles) || within(roles, outer)) {
      return [{ path: 'roles', code: 'overlaps', message: `the roles directory ${req.roles} and the ${name} ${place} overlap; roles are read from the host, outside every tree a sandbox mounts` }];
    }
  }
  return [];
}

/**
 * The roles directory compiled, and every seat the graph schedules given a
 * role, before any driver is invoked (D-A-RC-06). Every role the graph names
 * is checked, and `reviewer` as well, since every review seat runs under it.
 * For a drafted graph the roles are every role its bound allows (R5a).
 */
async function admitRoles(
  directory: string, named: readonly RoleId[], drafted: readonly DraftStation[],
): Promise<{ ok: true; roles: readonly CompiledRole[] } | Extract<AdmissionOutcome, { reason: 'roles-refused' | 'role-undefined' }>> {
  const compiled = await compileRoles(directory);
  if (!compiled.ok) return { ok: false, reason: 'roles-refused', refused: compiled.refused };
  const defined = new Set<string>(compiled.roles.map((r) => r.role));
  // Each seat a drafting station holds runs under its fixed role, or the run is refused (D-A-RC-06, R19).
  const seats = drafted.flatMap((station) => [DRAFT_ROLES[station].drafter, DRAFT_ROLES[station].critic]);
  // `security-reviewer` too: every review task has a security seat beside it, which runs under it (R9).
  const needed = [...new Set([...named, REVIEWER_ROLE, SECURITY_REVIEWER_ROLE, ...seats])].sort();
  const missing = needed.filter((role) => !defined.has(role));
  if (missing.length > 0) return { ok: false, reason: 'role-undefined', roles: missing };
  return { ok: true, roles: compiled.roles };
}

/** The driver that runs a graph task at `build` or `review`. */
function driverAt(station: 'build' | 'review', components: ComponentGraph): Driver {
  return station === 'build' ? components.driver : components.reviewer;
}

/** The driver of a worst-case task: a graph task's station driver, a review panel seat's by its task (R31), or a drafting seat's (R19). */
function driverOfTask(task: { station: StationId; role: RoleId; task?: TaskId }, components: ComponentGraph): Driver | undefined {
  if (task.station === 'review' && task.task !== undefined) return reviewDriverOf(components, { id: task.task, station: 'review' });
  if (task.station === 'build' || task.station === 'review') return driverAt(task.station, components);
  const drivers = components.drafting ?? null;
  if (!isDraftStation(task.station) || drivers === null) return undefined;
  const seat = DRAFT_ROLES[task.station].drafter === task.role ? 'drafter' : 'critic';
  return seatDriver(drivers, task.station, seat);
}

/**
 * The likely figure beside the worst case (R2): each task the worst case
 * counts, priced at the model its station's driver resolves the task's
 * starting tier to, from past runs' usage. Escalation is not modelled.
 */
async function likelyCost(components: ComponentGraph, worstCase: WorstCaseCost, policy: Policy): Promise<CostEstimate> {
  const cells: EstimateCell[] = [];
  for (const task of worstCase.tasks) {
    const model = startingModel(task, components, policy);
    if (model !== null) cells.push({ station: task.station, model });
  }
  return estimateCost(components.vault, cells);
}

/**
 * The model a task's first call runs on: its role's starting tier, as the
 * driver that seats the task resolves it. Null where no driver seats it. A
 * later call may run on a higher tier where the policy grants the role
 * escalation, so this names where a task starts and not every model it may use.
 */
function startingModel(task: WorstCaseTask, components: ComponentGraph, policy: Policy): ModelIdentity | null {
  if (!isAgentStation(task.station)) return null;
  const resolved = engine.resolveCapabilities(task.role, task.station, policy);
  // `worstCaseCost` resolved every one of these scopes, and throws where one does not.
  if (!resolved.ok) throw new Error(`starting model: role ${task.role} has no scope at ${task.station}: ${resolved.detail}`);
  const tier = tierFor(resolved.scope, task.station, { iterations: 0, retries: 0, starts: 0, conflicts: [] });
  return driverOfTask(task, components)?.resolveModel(tier) ?? null;
}

/** One task of the worst case, with the model its first call runs on, spelled as the likely figure spells it. */
export interface StartingTask extends WorstCaseTask {
  readonly startingModel: string | null;
}

/** The worst case with each task's starting model: the bound's own figure and calls. */
export interface StartingWorstCase extends Omit<WorstCaseCost, 'tasks'> {
  readonly tasks: readonly StartingTask[];
}

/** The worst case as a refusal shows it (R42, #144): the same figure and tasks, each task naming its starting model. */
function withStartingModels(worstCase: WorstCaseCost, components: ComponentGraph, policy: Policy): StartingWorstCase {
  return {
    ...worstCase,
    tasks: worstCase.tasks.map((task) => {
      const model = startingModel(task, components, policy);
      return { ...task, startingModel: model === null ? null : modelKey(model) };
    }),
  };
}

/**
 * A tool a seated role is granted that the driver its station seats does not
 * declare, checked for every seat the worst case counts (I4, D-R36a-07).
 * Policy validation accepts any tool name, and a driver refuses a grant it
 * does not declare only when the task is driven, after the spend; here the
 * run is refused before the estimate, naming the tool and the driver.
 */
function toolGrantRefusal(
  worstCase: WorstCaseCost, policy: Policy, components: ComponentGraph, allowed: readonly RoleId[] = [],
): Extract<RunOutcome, { reason: 'policy-refused' }> | undefined {
  // A drafted graph's worst case names its costliest role alone, and a planner may seat any role the bound allows (R5a).
  const seats: Array<{ station: StationId; role: RoleId }> = [...worstCase.tasks, ...allowed.map((role) => ({ station: 'build' as const, role }))];
  for (const task of seats) {
    if (!isAgentStation(task.station)) continue;
    const driver = driverOfTask(task, components);
    if (driver === undefined) continue;
    const resolved = engine.resolveCapabilities(task.role, task.station, policy);
    // `worstCaseCost` resolved every one of these scopes, and throws where one does not.
    if (!resolved.ok) throw new Error(`tool grants: role ${task.role} has no scope at ${task.station}: ${resolved.detail}`);
    const verdict = validateToolGrants({ ...policy, roles: { [task.role]: resolved.scope } }, driver.declaredTools());
    if (verdict.ok) continue;
    const tools = verdict.ungranted.map((u) => `'${u.tool}'`).join(', ');
    const declared = driver.declaredTools();
    return {
      ok: false,
      reason: 'policy-refused',
      station: task.station,
      role: task.role,
      refusal: {
        ok: false,
        reason: 'capability-missing',
        detail: `role ${task.role} is granted ${tools} at ${task.station}, which the driver ${driver.id} does not declare; ` +
          (declared.length === 0 ? 'it declares no tool' : `it declares ${declared.map((t) => `'${t}'`).join(', ')}`),
      },
    };
  }
  return undefined;
}

/**
 * A capability refusal at any station the run seats a driver at, checked
 * before anything is admitted, locked, or run (I5): `build`, `review`, and
 * each seat a drafting station holds (R19).
 */
function capabilityRefusalFor(components: ComponentGraph, drafted: readonly DraftStation[] = [], panelSeats = 1): { at: StationId; refusal: StationRefusal } | undefined {
  for (const station of ['build', 'review'] as const) {
    const refusal = capabilityRefusal(STATION_CONTRACTS[station], driverAt(station, components).capabilities());
    if (refusal !== undefined) return { at: station, refusal };
  }
  // Each later seat of the policy's review panel, on the driver the host named for it (R31); a seat with none is `panelRefusal`'s.
  for (let seat = 2; seat <= panelSeats; seat += 1) {
    const driver = panelDriver(components, seat);
    const refusal = driver === undefined ? undefined : capabilityRefusal(STATION_CONTRACTS.review, driver.capabilities());
    if (refusal !== undefined) return { at: 'review', refusal };
  }
  const drivers = components.drafting ?? null;
  if (drivers === null) return undefined;
  for (const station of drafted) {
    const drafter = capabilityRefusal(STATION_CONTRACTS[station], seatDriver(drivers, station, 'drafter').capabilities());
    if (drafter !== undefined) return { at: station, refusal: drafter };
    const critic = capabilityRefusal({ ...STATION_CONTRACTS[station], requires: CRITIC_CONTRACTS[station].requires }, seatDriver(drivers, station, 'critic').capabilities());
    if (critic !== undefined) return { at: station, refusal: critic };
  }
  return undefined;
}

/**
 * I5: an over-request at any station the run will enter is refused at
 * admission, before anything is written. A station a role acts at is resolved
 * for every role the graph schedules there, which also refuses a role the
 * policy does not define or does not grant that station; a station no role
 * acts at is bounded by the global and station caps. `named` is the roles
 * the graph schedules, or every role a drafted graph's bound allows (R5a).
 */
function policyRefusal(level: AutonomyLevel, named: SeatedRoles, policy: Policy, drafted: readonly DraftStation[] = []): Extract<RunOutcome, { reason: 'policy-refused' }> | undefined {
  for (const station of M1_STATIONS) {
    // A drafting station a run does not draft at seats no role, and is bounded by its caps alone (R19).
    const seated = isDraftStation(station) ? drafted.includes(station) : isAgentStation(station);
    if (!seated) {
      const refusal = stationCapRefusal(level, station, policy);
      if (refusal !== undefined) return { ok: false, reason: 'policy-refused', station, role: null, refusal };
      continue;
    }
    const roles = isDraftStation(station)
      ? [DRAFT_ROLES[station].drafter, DRAFT_ROLES[station].critic]
      : station === 'build' ? named.build : named.review;
    for (const role of roles) {
      const autonomy = engine.resolveAutonomy(level, station, role, policy);
      if (!autonomy.ok) return { ok: false, reason: 'policy-refused', station, role, refusal: autonomy };
      const scope = engine.resolveCapabilities(role, station, policy);
      if (!scope.ok) return { ok: false, reason: 'policy-refused', station, role, refusal: scope };
    }
  }
  return undefined;
}

/**
 * Every admitted artifact whose path a sensitive class matches (D-R10-09). A
 * locked artifact is offered to seats as text in their context, which tree
 * omission cannot reach, so classifying one sensitive would withhold nothing.
 */
/** Every artifact a request admitted, by path and hash, once each. */
function admittedEntries(artifacts: unknown): AdmittedArtifact[] {
  const found = new Map<string, string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>;
      if (typeof record.path === 'string' && typeof record.sha256 === 'string') found.set(record.path, record.sha256);
      else Object.values(record).forEach(walk);
    }
  };
  walk(artifacts);
  return [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, sha]) => ({ path, sha256: sha }));
}

/**
 * Writes each admitted artifact into the base with the bytes admission hashed
 * (D-R36a-10). The base is the commit's tree, and a run's artifacts are
 * usually files the person wrote and did not commit; the line reads every one
 * of them in every tree it builds. One the commit holds must be the bytes
 * admitted, or what merges would be another tree than the one verified: a
 * checkout whose line endings differ from its commit's is refused here,
 * before any spend, and never at `integrate` after it (#154).
 *
 * Each file is written as it is read, so one file's bytes are held at a
 * time, and the bytes written are the bytes checked. After the first problem
 * nothing more is written; admission discards the base on any problem this
 * returns, so a refused request leaves no base behind (R103, D-R103-06).
 */
async function overlayArtifacts(base: string, workspace: string, artifacts: unknown, carried: ReadonlyMap<string, Uint8Array> = new Map()): Promise<RequestProblem[]> {
  const problems: RequestProblem[] = [];
  for (const artifact of admittedEntries(artifacts)) {
    // A carried file's bytes are the ones admission read from the earlier run's draft record and hashed; nothing of it
    // is in the workspace, and nothing there is read for it (R74). Every other file is read and checked as before.
    const own = carried.get(artifact.path);
    // By the reader admission hashed it through: a file that is now a link out of the workspace has changed (R97).
    const read = own === undefined ? await readWorkspaceFile(workspace, artifact.path) : null;
    const bytes = own ?? (read?.ok === true ? read.bytes : null);
    if (bytes === null || sha256(bytes) !== artifact.sha256) {
      problems.push({ path: 'artifacts', code: 'changed', message: `${artifact.path} changed in the workspace while the run was being admitted` });
      continue;
    }
    // A throw names the artifact it was on, so admission's refusal can say which one the base could not take (R104).
    const named = async <T>(step: () => Promise<T>): Promise<T> => {
      try {
        return await step();
      } catch (error) {
        throw new Error(`${artifact.path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    };
    const committed = await named(() => hashAt(base, artifact.path));
    if (committed !== null && committed !== artifact.sha256) {
      problems.push({
        path: 'artifacts', code: 'differs-from-commit',
        message: `${artifact.path} is committed at the base commit with other bytes than the workspace holds; commit it as it stands, or leave it out of the commit (a checkout with core.autocrlf=true writes other line endings than the commit holds)`,
      });
      continue;
    }
    if (problems.length === 0) await named(() => writeFiles(base, [{ path: artifact.path, bytes }]));
  }
  return problems;
}

function sensitiveArtifacts(artifacts: unknown, policy: Policy): RequestProblem[] {
  const globs = Object.values(policy.sensitivePaths).flat();
  if (globs.length === 0) return [];
  const paths: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>;
      if (typeof record.path === 'string') paths.push(record.path);
      Object.values(record).forEach(walk);
    }
  };
  walk(artifacts);
  const matches = picomatch(globs, { dot: true });
  return [...new Set(paths)].filter((path) => matches(path)).sort().map((path) => ({
    path: 'artifacts',
    code: 'sensitive-artifact',
    message: `${path} is an admitted artifact and a sensitive class matches it; an artifact is every seat's context, so it cannot be withheld`,
  }));
}

/**
 * No sandbox the line provisions may reach the git remote: the merge is the
 * runtime's, from the host, and an agent that could reach the remote could
 * push its own change (D-A-I1-07, D-I1b-05). The remote's domains are the
 * integrator's; with none, the remote is GitHub's.
 */
function remoteEgress(policy: Policy, integrator: Integrator | null): RequestProblem[] {
  const domains = integrator?.remoteDomains ?? ['github.com', 'githubusercontent.com'];
  const problems: RequestProblem[] = [];
  for (const [role, scope] of Object.entries(policy.roles)) {
    const egress = scope.network.egress;
    if (egress === 'none') continue;
    egress.forEach((host, i) => {
      if (reachesRemote(host, domains)) {
        problems.push({
          path: `policy.roles.${role}.network.egress[${String(i)}]`,
          code: 'reaches-git-remote',
          message: `${host} reaches the git remote; no sandbox may, since the merge is the runtime's alone (D-I1b-05)`,
        });
      }
    });
  }
  return problems;
}

async function hasState(vault: Vault, runId: RunId): Promise<boolean> {
  try {
    await vault.readRunState(runId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Admits a run and drives it. Every refusal before the admission record is
 * written leaves nothing behind: no record, no state, no lock, no sandbox.
 */
/**
 * The readiness term for the run's base commit (D-R40-03): the ceiling the
 * request's port derives, or not scanned, and why. The port is asked for the
 * commit admission resolved, and an answer for any other commit is refused
 * rather than recorded (I5).
 */
/** What one read of the base gave admission, or the refusal admission returns because it threw. */
type BaseRead<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: Extract<AdmissionOutcome, { reason: 'invalid-request' }> };

/**
 * One read admission makes of the base it took, before the record (R104,
 * #400). One that throws is refused at `baseCommit` naming the read and the
 * error, and admission discards the run with the refusal, so the base is not
 * left on disk: a run whose base cannot be read is not admitted, and the
 * caller is told why rather than handed the error (I5).
 */
/**
 * Admission's own error, where the run's directory could not then be removed
 * (R109, D-R109-05). The message leads with the error and names the
 * directory; `error` and `cause` are the error itself, so the removal's never
 * stands in its place.
 */
export class RunNotDiscarded extends Error {
  override readonly name: string = 'RunNotDiscarded';
  readonly error: unknown;
  readonly leftBehind: LeftBehind;
  constructor(error: unknown, leftBehind: LeftBehind) {
    const then = leftBehind.retried === 'at-host-start' ? 'the service removes it when it next starts' : 'remove it by hand';
    super(`${error instanceof Error ? error.message : String(error)}; and the run's directory ${leftBehind.directory} could not be removed (${leftBehind.reason}): ${then}`, { cause: error });
    this.error = error;
    this.leftBehind = leftBehind;
  }
}

async function readBase<T>(what: string, read: () => Promise<T>): Promise<BaseRead<T>> {
  try {
    return { ok: true, value: await read() };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { ok: false, refusal: { ok: false, reason: 'invalid-request', problems: [{ path: 'baseCommit', code: 'unreadable', message: `the base could not be read to ${what}: ${why}` }] } };
  }
}

async function readinessAt(req: RunRequest): Promise<RecordedReadiness> {
  const port = req.readiness ?? null;
  // ScanLevel stops at L2, so no ceiling is below L0 and an L0 run spends no scan.
  if (req.requestedLevel === 0) return { kind: 'not-scanned', because: 'level-zero' };
  // Recorded, then refused by admissionRefusal (A-R40-02).
  if (port === null) return { kind: 'not-scanned', because: 'no-scanner' };
  const commit = await resolveCommit(req.workspace, req.baseCommit);
  const ceiling = await port.ceilingAt(req.workspace, commit);
  if (ceiling.commit !== commit) {
    throw new Error(`admission: the readiness scan answered for ${ceiling.commit}, not the base commit ${commit}; refused rather than recorded`);
  }
  return { kind: 'scanned', level: ceiling.level, heldBy: ceiling.heldBy, commit };
}

export async function startRun(req: RunRequest): Promise<RunOutcome> {
  const admission = await admitRun(req);
  return admission.ok ? admission.admitted.drive() : admission;
}

/**
 * Admission alone: every check `startRun` makes, the record and the first
 * state written, and the line not yet started. A service answers its caller
 * here and drives the run after (D-P9-02).
 */
export async function admitRun(req: RunRequest): Promise<AdmissionOutcome> {
  requireContractTable();
  const outcome = await admission(req);
  if (outcome.ok) return outcome;
  // Recorded under the run id asked for, before the refusal is returned (D-P14-01, D-P14-07). A run id
  // that is not a non-empty string names nowhere to record it, and is refused with nothing recorded.
  if (!requestProblems(req).some((p) => p.path === 'runId')) {
    await recordDecision(
      { vault: req.components.vault, runId: req.runId, taskId: null, station: null },
      { cause: 'admission-refused', decidedBy: 'admission', refusal: admissionRefusalOf(outcome) },
    );
  }
  return outcome;
}

/** A refused admission as the enforcement record holds it: the typed fields a reader counts by, and no caller text. */
function admissionRefusalOf(outcome: Exclude<AdmissionOutcome, { ok: true }>): AdmissionRefusal {
  switch (outcome.reason) {
    case 'invalid-request':
      return problemCodes(outcome.problems);
    case 'unsafe-above-l1':
      return { reason: 'unsafe-above-l1', requestedLevel: outcome.requestedLevel, components: outcome.unsafe.map((u) => u.component) };
    case 'cost-unapproved':
      return { reason: 'cost-unapproved', requestedLevel: outcome.requestedLevel, worstCaseUsd: outcome.worstCase.usd, approvedCostUsd: outcome.approvedCostUsd };
    case 'controls-unavailable':
      return { reason: 'controls-unavailable', requestedLevel: outcome.requestedLevel, unavailable: outcome.unavailable };
    case 'readiness-unscanned':
      return { reason: 'readiness-unscanned', requestedLevel: outcome.requestedLevel };
    case 'readiness-refused':
      return { reason: 'readiness-refused', requestedLevel: outcome.requestedLevel, ceiling: outcome.ceiling, heldBy: outcome.heldBy, commit: outcome.commit };
    case 'policy-refused':
      return { reason: 'policy-refused', station: outcome.station, role: outcome.role, refusal: outcome.refusal };
    case 'roles-refused':
      // Each entry is a name in the host's roles directory, which a person wrote; the message is left out, as an invalid request's is.
      return { reason: 'roles-refused', refused: outcome.refused.map(({ entry, code }) => ({ entry, code })) };
    case 'role-undefined':
      return { reason: 'role-undefined', roles: [...outcome.roles] };
    case 'instructions-refused':
      // Each path is one in the fixed list, in the target's own base; the message is left out, as a role file's is (D-R24-05).
      return { reason: 'instructions-refused', refused: outcome.refused.map(({ path, code }) => ({ path, code })) };
    case 'refused':
      return { reason: 'refused', at: outcome.at, refusal: outcome.transition };
    case 'trigger-refused':
      return { reason: 'trigger-refused', cause: outcome.cause };
    case 'candidate-expired':
      return { reason: 'candidate-expired', candidate: outcome.candidate };
  }
}

/**
 * Every role the run seats, with the scope policy grants it, as
 * `policyRefusal` resolves them: a role the policy does not define is that
 * check's refusal and is left out here.
 */
function seatedScopes(named: SeatedRoles, policy: Policy, drafted: readonly DraftStation[]): Array<readonly [RoleId, CapabilityScope]> {
  const roles = new Set<RoleId>();
  for (const station of M1_STATIONS) {
    if (isDraftStation(station)) {
      if (!drafted.includes(station)) continue;
      roles.add(DRAFT_ROLES[station].drafter);
      roles.add(DRAFT_ROLES[station].critic);
      continue;
    }
    if (!isAgentStation(station)) continue;
    for (const role of station === 'build' ? named.build : named.review) roles.add(role);
  }
  return [...roles].flatMap((role) => {
    const scope = Object.hasOwn(policy.roles, role) ? policy.roles[role] : undefined;
    return scope === undefined ? [] : [[role, scope] as const];
  });
}

/**
 * Whether `candidate` has waited past the policy's window at `now`, on the
 * runtime's clock (D-R22-04). No window means no non-human kind is enabled;
 * the trigger check refuses that kind, so the candidate is not expired here.
 */
function pastWindow(candidate: { recordedAt: string }, policy: Policy, now: number): boolean {
  const window = policy.triggers.candidateExpiryMs;
  return window !== undefined && now - Date.parse(candidate.recordedAt) > window;
}

/**
 * The candidate a run is asked from, read and checked: one that exists, has
 * not admitted a run, and has not waited past the policy's window on the
 * runtime's clock. An expired candidate is recorded as expired before the
 * refusal, and never deleted (D-R22-04).
 */
async function candidateFor(
  vault: Vault, id: CandidateId, policy: Policy, now: number,
): Promise<{ ok: true; entry: IntakeEntry & { candidate: NonNullable<IntakeEntry['candidate']> } } | Extract<AdmissionOutcome, { reason: 'invalid-request' | 'candidate-expired' }>> {
  const entry = await vault.readCandidate(id);
  if (entry?.candidate == null) return { ok: false, reason: 'invalid-request', problems: [{ path: 'candidate', code: 'unknown-candidate', message: `no intake candidate ${id}` }] };
  if (entry.admittedAs !== null) {
    return { ok: false, reason: 'invalid-request', problems: [{ path: 'candidate', code: 'already-admitted', message: `candidate ${id} admitted run ${entry.admittedAs}; a candidate admits one run` }] };
  }
  // A person dismissed it: it admits no run (A-R16-05).
  if (entry.dismissed !== null) {
    return { ok: false, reason: 'invalid-request', problems: [{ path: 'candidate', code: 'dismissed', message: `candidate ${id} was dismissed as ${entry.dismissed.cause}; a dismissed candidate admits no run` }] };
  }
  if (entry.expiredAt !== null || pastWindow(entry.candidate, policy, now)) {
    await vault.markCandidateExpired(id, new Date(now).toISOString());
    return { ok: false, reason: 'candidate-expired', candidate: id };
  }
  return { ok: true, entry: { ...entry, candidate: entry.candidate } };
}

/**
 * A plan is required exactly while the policy names an observation window:
 * without one a merged run would close clean unobserved, and a plan with no
 * window would never be read (R8b, D-A-OB-12, I5).
 */
function planProblems(req: RunRequest, policy: Policy): RequestProblem[] {
  const window = policy.triggers.observe?.windowMs;
  const plan = req.artifacts.observationPlan;
  if (window !== undefined && plan === undefined) {
    return [{ path: 'artifacts.observationPlan', code: 'missing', message: "the policy names an observation window, so every run names its observation plan: a file, or 'draft' with drafted tests" }];
  }
  if (window === undefined && plan !== undefined) {
    return [{ path: 'artifacts.observationPlan', code: 'not-applicable', message: 'the policy names no observation window, so nothing would ever read this plan' }];
  }
  // A drafted plan is held to the checks reported on the base commit; with nothing to read them, it is refused before any drafter is paid (R44b, I5).
  if (plan === 'draft' && req.components.checks === null) {
    return [{ path: 'artifacts.observationPlan', code: 'no-check-reader', message: "the plan is drafted and this host names no check reader, so the checks it names could not be held to the ones the base commit reports: set the host's checks token, or supply the plan as a file" }];
  }
  return [];
}

/** Every check admission makes, in order; `admitRun` records whichever refuses. */
/**
 * Whether admission holds the run's base: from the moment the base is taken
 * until the admission record is written. A refusal that discards the base
 * gives it up first, so nothing discards a directory twice. `taken` is what
 * admission made, read as it took it, and the only directory a discard of
 * this admission moves; null until it is read (codex-1, gemini-1).
 */
interface Custody {
  held: boolean;
  taken: Taken | null;
}

/**
 * Admission, and the one rule over its base (R109, #431): while admission
 * holds the base, a throw discards the run before it leaves, whatever threw,
 * and the error stays the error (D-R109-03). After the record a throw is the
 * line's to handle, as before.
 */
async function admission(req: RunRequest): Promise<AdmissionOutcome> {
  const custody: Custody = { held: false, taken: null };
  try {
    return await admitting(req, custody);
  } catch (error) {
    if (!custody.held) throw error;
    custody.held = false;
    const left = await discardRun(req.components.workspaces, req.runId, custody.taken);
    throw left === null ? error : new RunNotDiscarded(error, left);
  }
}

async function admitting(req: RunRequest, custody: Custody): Promise<AdmissionOutcome> {
  const problems = [...requestProblems(req), ...storeProblems(req)];
  if (problems.length > 0) return { ok: false, reason: 'invalid-request', problems };

  const unsafe = unsafeComponents(req.components);
  if (unsafe.length > 0 && req.requestedLevel > 1) {
    return { ok: false, reason: 'unsafe-above-l1', requestedLevel: req.requestedLevel, unsafe };
  }
  const policy = checkedPolicy(req.policy);
  if (!policy.ok) return { ok: false, reason: 'invalid-request', problems: [{ path: 'policy', code: 'invalid-policy', message: policy.message }] };
  // Policy grants planning or the run is refused: the roles a planner may seat and how many tasks are a person's edit (R5a, I4, I5).
  if (req.artifacts.taskGraph === 'draft' && policy.policy.planning === null) {
    return {
      ok: false, reason: 'policy-refused', station: 'plan', role: null,
      refusal: { ok: false, reason: 'capability-missing', detail: 'the run drafts its task graph and the policy grants no planning: it names neither how many build tasks a drafted graph may hold nor the roles it may seat them under' },
    };
  }
  // A carried spec is read from the earlier run's records before anything else of the request is read, and every
  // check of it is the Vault's alone, so a refusal here comes before a base is taken (R74, A-R74-02).
  const from = carriedFrom(req.artifacts.spec);
  let carried: CarriedRead | null = null;
  if (from !== null) {
    const read = await readCarriedSpec(req.components.vault, req.runId, from);
    if (!read.ok) return { ok: false, reason: 'invalid-request', problems: read.problems };
    carried = read.carried;
  }
  const admitted = await admitArtifacts(req, policy.policy.planning, reviewSeatsOf(policy.policy), carried);
  if (!admitted.ok) return { ok: false, reason: 'invalid-request', problems: admitted.problems };
  // What every read of the graph is made over: the graph, or the bound of one not drafted yet (D-A-GD-02).
  const named = seatedRolesOf(admitted.admitted.graph, admitted.admitted.bound);
  const unplanned = planProblems(req, policy.policy);
  if (unplanned.length > 0) return { ok: false, reason: 'invalid-request', problems: unplanned };
  // A locked artifact reaches every seat as text, whatever its tree omits, so none may be sensitive (codex-1, D-R10-09).
  const sensitive = sensitiveArtifacts(admitted.admitted.artifacts, policy.policy);
  if (sensitive.length > 0) return { ok: false, reason: 'invalid-request', problems: sensitive };
  const drafted = draftedStations(admitted.admitted.drafted);
  const templated = await templateOf(req, policy.policy);
  if (!templated.ok) return { ok: false, reason: 'invalid-request', problems: templated.problems };
  const { template } = templated;
  const drafting = draftingProblems(req, admitted.admitted.drafted, policy.policy, template);
  if (drafting.length > 0) return { ok: false, reason: 'invalid-request', problems: drafting };
  // A supplied check is written by whoever wrote the request, so it never stands as a reproduction: a bug fix's is drafted
  // from the locked spec, and any other run has no defect to reproduce (A-R16-04).
  const declared = reproductionProblems(admitted.admitted.checks, template === 'bug-fix', 'artifacts', true);
  if (declared.length > 0) return { ok: false, reason: 'invalid-request', problems: declared };
  // The directory this run's drafts are named under. Nothing is written into the working copy (R63); one that already
  // holds the directory holds another run's files under this run's name, which a person would take for this run's.
  // A carried spec is written there too (R74).
  if ((drafted.length > 0 || carried !== null) && (await existsIn(req.workspace, `${DRAFT_DIR}/${req.runId}`))) {
    return { ok: false, reason: 'invalid-request', problems: [{ path: 'workspace', code: 'exists', message: `the workspace already holds ${DRAFT_DIR}/${req.runId}, the directory this run's drafts are named under` }] };
  }
  const capability = capabilityRefusalFor(req.components, drafted, reviewSeatsOf(policy.policy));
  if (capability !== undefined) return { ok: false, reason: 'refused', at: capability.at, transition: capability.refusal, state: null };
  const remote = remoteEgress(policy.policy, req.components.integrator ?? null);
  if (remote.length > 0) return { ok: false, reason: 'invalid-request', problems: remote };
  const refused = policyRefusal(req.requestedLevel, named, policy.policy, drafted);
  if (refused !== undefined) return refused;
  // A panel the host cannot fill as the policy names it is refused here, before a base is taken or a model is paid for (R31, I5).
  const unfilled = panelRefusal(policy.policy, req.components, named.review);
  if (unfilled !== undefined) return unfilled;
  // A reviewer of a family the policy's list does not allow is refused here too, before a base is taken (A-R101-02, I5).
  const excluded = reviewFamiliesRefusal(policy.policy, req.components, named.review);
  if (excluded !== undefined) return excluded;
  // The trigger policy binds every run, a person's own included (D-A-TF-02): a person's run is `human`, by
  // the owner, at depth 0; a candidate's is its kind, its author's trust, and its lineage.
  const admittedAt = Date.now();
  let candidate: (IntakeEntry & { candidate: NonNullable<IntakeEntry['candidate']> }) | null = null;
  if (req.candidate != null) {
    const read = await candidateFor(req.components.vault, req.candidate, policy.policy, admittedAt);
    if (!read.ok) return read;
    candidate = read.entry;
  }
  const trigger: AdmittedTrigger = candidate === null
    ? { kind: 'human', authorTrust: 'owner', depth: 0 }
    : { kind: candidate.candidate.kind, authorTrust: candidate.candidate.authorTrust, depth: candidate.candidate.lineage.depth };
  const triggerVerdict = admitTrigger(trigger, req.requestedLevel, seatedScopes(named, policy.policy, drafted), policy.policy.triggers);
  if (!triggerVerdict.ok) {
    if (triggerVerdict.reason === 'trigger-refused') return { ok: false, reason: 'trigger-refused', cause: triggerVerdict.cause, detail: triggerVerdict.detail };
    return { ok: false, reason: 'policy-refused', station: 'intake', role: triggerVerdict.role, refusal: triggerVerdict.refusal };
  }
  // An admitted author below the kind's `narrowBelow`, or a seated role granted a sensitive class, narrows the
  // run before anything runs; a role with no narrowed scope, or a level above a narrowed ceiling, is refused (A-R10-01, D-R10-02).
  const narrowing = narrowAtAdmission(trigger, req.requestedLevel, seatedScopes(named, policy.policy, drafted), policy.policy.triggers);
  if (!narrowing.ok) return { ok: false, reason: 'policy-refused', station: 'intake', role: narrowing.role, refusal: narrowing.refusal };
  const rolesAt = await rolesProblems(req);
  if (rolesAt.length > 0) return { ok: false, reason: 'invalid-request', problems: rolesAt };
  const roles = await admitRoles(req.roles, [...named.build, ...named.review], drafted);
  if (!roles.ok) return roles;
  let rubrics: Partial<Record<DraftStation, ReadRubric>> = {};
  if (drafted.length > 0) {
    const directory = req.rubrics ?? null;
    const at = await rubricsProblems(directory, [['workspace', req.workspace], ['workspace store', req.components.workspaces.root]]);
    if (at.length > 0 || directory === null) return { ok: false, reason: 'invalid-request', problems: at };
    const read = await readRubrics(directory, drafted);
    if (!read.ok) return { ok: false, reason: 'invalid-request', problems: read.problems };
    rubrics = read.rubrics;
  }
  // A drafted graph's figure is its bound's: the most build tasks under the costliest allowed role, one review, and
  // its security seat. It is what the person approves, and no graph the bound admits costs more (R5a, D-A-GD-02).
  const costed = admitted.admitted.graph
    ?? boundGraph(admitted.admitted.bound ?? noBound(), policy.policy, { runId: req.runId, baseCommit: req.baseCommit, workspace: req.workspace, reviewSeats: reviewSeatsOf(policy.policy) });
  const worstCase = worstCaseCost(costed, policy.policy, drafted);
  // A tool a seat is granted and its driver does not declare would refuse that seat's every call, after the
  // spend was approved; it is refused here, before the estimate (I4, I5, #150).
  const ungranted = toolGrantRefusal(worstCase, policy.policy, req.components, admitted.admitted.bound?.roles ?? []);
  if (ungranted !== undefined) return ungranted;

  const { vault } = req.components;
  if (await hasState(vault, req.runId)) {
    return {
      ok: false,
      reason: 'invalid-request',
      problems: [{ path: 'runId', code: 'already-admitted', message: `run ${req.runId} was admitted before; resume it, do not start it again` }],
    };
  }

  // The base is what every workspace is built from: the tree of the base commit, never the working
  // folder (D-R36a-04). It is taken before anything is recorded and before the cost estimate, so every
  // refusal that reads it comes before the spend is approved (#145), and it is discarded if admission
  // refuses after it: a refusal leaves nothing behind.
  const { workspaces } = req.components;
  // Every refusal from here to the record discards the run with it, and names beside it what the removal could not take,
  // never in its place (R109, D-R109-05).
  const withoutBase = async <O extends AdmissionRefusalOutcome>(outcome: O): Promise<O & { readonly leftBehind?: LeftBehind }> => {
    custody.held = false;
    const left = await discardRun(workspaces, req.runId, custody.taken);
    return left === null ? outcome : { ...outcome, leftBehind: left };
  };
  let baseTreeSha256: string;
  try {
    baseTreeSha256 = await snapshotBase(workspaces, req.runId, req.workspace, req.baseCommit);
  } catch (error) {
    // A base this admission did not make is left as it stands (gemini-3).
    if (error instanceof BaseExists) return { ok: false, reason: 'invalid-request', problems: [{ path: 'runId', code: 'exists', message: error.message }] };
    // Anything else may have left part of a base, which is this admission's.
    custody.held = true;
    custody.taken = await takenAt(workspaces, req.runId);
    if (!(error instanceof BaseRefusal)) throw error;
    return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'baseCommit', code: 'unreadable', message: error.message }] });
  }
  custody.held = true;
  custody.taken = await takenAt(workspaces, req.runId);
  // Each read of the base below that throws discards the run and refuses it, naming the read (R104, #400).
  const fromBase = async <T>(what: string, read: () => Promise<T>): Promise<BaseRead<T>> => {
    const got = await readBase(what, read);
    return got.ok ? got : { ok: false, refusal: await withoutBase(got.refusal) };
  };
  if (carried !== null) {
    // Before the overlay, which writes the carried spec there: a base commit that already holds the directory holds
    // files under this run's name that are not the spec a person approved (R74, check 8).
    const held = await fromBase('look for the directory its carried spec is written in', () => entryIn(basePath(workspaces, req.runId), `${DRAFT_DIR}/${req.runId}`));
    if (!held.ok) return held.refusal;
    if (held.value) {
      return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'baseCommit', code: 'exists', message: `the base commit already holds ${DRAFT_DIR}/${req.runId}, where this run's carried spec is written` }] });
    }
    // The run requirements were approved over the earlier run's base; a base whose stack has moved since gets a fresh draft (R74, check 9, decision 2).
    const moved = await fromBase('derive its stack facts', () => movedStackProblems(basePath(workspaces, req.runId), carried));
    if (!moved.ok) return moved.refusal;
    if (moved.value.length > 0) return withoutBase({ ok: false, reason: 'invalid-request', problems: moved.value });
  }
  // The admitted artifacts join the base with the bytes admission hashed: the run is judged by them, and a check
  // runs the acceptance tests over trees built from the base. A committed one must be those bytes (D-R36a-10).
  // A carried spec's bytes are the ones admission read from the Vault and hashed, never read from the workspace (R74).
  const carriedBytes = new Map((carried === null ? [] : [carried.spec, carried.security, carried.runRequirements, carried.questions]).map((f) => [f.admitted.path, f.bytes] as const));
  const overlay = await fromBase("write the run's artifacts over it", () => overlayArtifacts(basePath(workspaces, req.runId), req.workspace, admitted.admitted.artifacts, carriedBytes));
  if (!overlay.ok) return overlay.refusal;
  const overlaid = overlay.value;
  if (overlaid.length > 0) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: overlaid });
  }
  // A run's install replaces every directory named as a dependency tree with its own before a check runs
  // (D-R34-04), so what the base holds under one would ship untested, unscanned, and unreviewed. Refused
  // here, by path, after the overlay so an admitted artifact under such a name is refused too (R67, I5).
  const trees = await fromBase('look for directories named as a dependency tree', () => dependencyTrees(basePath(workspaces, req.runId), isDependencyTree));
  if (!trees.ok) return trees.refusal;
  const unjudged = [...trees.value].sort();
  if (unjudged.length > 0) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'baseCommit', code: 'dependency-tree', message: unjudgedTrees(unjudged) }] });
  }
  const digest = await fromBase('digest it', () => treeDigest(basePath(workspaces, req.runId)));
  if (!digest.ok) return digest.refusal;
  baseTreeSha256 = digest.value;
  // Where the drafters write, in trees copied from the base; a base that already holds it would mix them (R19).
  // Read strictly: a base holding a file or a link where the directory would be is refused, not read as clear (R104, gemini-1).
  // A carried spec's base was looked at before the overlay wrote the spec there, and holds it now by design (R74).
  const drafts = drafted.length === 0 || carried !== null ? null : await fromBase('look for the directory its drafts are written in', () => entryIn(basePath(workspaces, req.runId), `${DRAFT_DIR}/${req.runId}`));
  if (drafts !== null && !drafts.ok) return drafts.refusal;
  if (drafts?.ok === true && drafts.value) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'baseCommit', code: 'exists', message: `the base commit already holds ${DRAFT_DIR}/${req.runId}, where this run's drafts are written` }] });
  }
  // Drafted tests are bound at `test-design`, over the base with the draft in it (R19).
  const supplied = req.artifacts.acceptanceTests === 'draft' ? [] : req.artifacts.acceptanceTests;
  // What the base declares to install is read from its root before anything runs: a lockfile the runtime
  // cannot install, or none granted a registry, is refused here rather than at the base run (R34, D-R34-05).
  const installPlan = await fromBase('plan its install', () => planInstall(basePath(workspaces, req.runId), req.components.installers, policy.policy.installRegistries));
  if (!installPlan.ok) return installPlan.refusal;
  const installable = installPlan.value;
  if (installable.kind === 'refused') {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'workspace', code: 'not-installable', message: `workspace: ${installable.reason}` }] });
  }
  const bound = await fromBase('bind the suite checks to its test framework', () => suiteBindingProblems(admitted.admitted.checks, basePath(workspaces, req.runId), supplied, installable.kind === 'install'));
  if (!bound.ok) return bound.refusal;
  const unbound = [...bound.value];
  // A property check needs the base's property framework, and each of its locked files must register a property (R25, I5).
  if (unbound.length === 0) {
    const properties = await fromBase("read the property checks' registrations", () => propertyAdmissionProblems(admitted.admitted.checks, basePath(workspaces, req.runId)));
    if (!properties.ok) return properties.refusal;
    unbound.push(...properties.value);
  }
  if (unbound.length > 0) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: unbound });
  }
  // The security checks the base's stack must be scanned with, read from the base like the suite bindings (R17).
  const detected = await fromBase('detect its stack', () => adapterSetOf(basePath(workspaces, req.runId), req.components));
  if (!detected.ok) return detected.refusal;
  const set = detected.value;
  const unscanned = securityProblems(admitted.admitted.checks, { secretScan: req.components.scanners.secretScan, staticAnalysis: set.staticAnalysis });
  if (unscanned.length > 0) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: unscanned });
  }
  const controls = unavailableControls(set, req.requestedLevel);
  // The target's own instructions, read from the base just taken and never from a workspace, and pinned in the
  // record before anything runs: a later commit changes later runs, never this one (I3, A-R24-03).
  const repoRead = await fromBase('read its repository instructions', () => readRepoInstructions(basePath(workspaces, req.runId)));
  if (!repoRead.ok) return repoRead.refusal;
  const instructions = repoRead.value;
  if (!instructions.ok) {
    return withoutBase({ ok: false, reason: 'instructions-refused', refused: instructions.refused });
  }
  // The readiness term, read once every cheaper refusal has passed and before the cost check, so a person
  // approves a figure only for a run the ceiling admits (D-R40-05). A scan that fails refuses admission (I5).
  // A scan that throws is the custody's to discard (R109).
  const readiness = await readinessAt(req);
  const now = new Date().toISOString();
  const run: Run = {
    id: req.runId,
    repo: req.workspace,
    baseCommit: req.baseCommit,
    trigger: candidate === null
      ? { kind: 'human', eventId: req.runId, lineage: { depth: 0, chain: [], windowStart: now } }
      : ({ kind: candidate.candidate.kind, eventId: candidate.candidate.id, lineage: candidate.candidate.lineage } satisfies TriggerRef),
    requestedLevel: req.requestedLevel,
    station: 'intake',
    graph: null,
    createdAt: now,
  };
  // The intent and each rubric are recorded before the admission record that names them (R19).
  // `draftingProblems` refused a drafted spec with no intent, so a drafted spec has one here, of its template's arm.
  const given = req.intent ?? null;
  const intentRecord: IntentRecord | null = !admitted.admitted.drafted.spec || given === null
    ? null
    : 'template' in given
      ? { runId: req.runId, template: 'bug-fix', steps: given.steps, actual: given.actual, expected: given.expected, from: 'principal', collectedBy: 'runtime' }
      : { runId: req.runId, text: given.text, from: 'principal', collectedBy: 'runtime' };
  const draftingIntent = intentOf(intentRecord);
  const draftingRecords = async (): Promise<{ intent: AdmissionRecord['intent']; rubrics: RubricVersion[] }> => {
    const intent = intentRecord === null ? null : await vault.recordIntent(intentRecord);
    const versions: RubricVersion[] = [];
    for (const station of drafted) {
      const rubric = rubrics[station];
      if (rubric === undefined) continue;
      const ref = await vault.recordRubric({ runId: req.runId, station, text: rubric.text, sha256: rubric.sha256, collectedBy: 'runtime' } satisfies RubricRecord);
      versions.push({ station, sha256: rubric.sha256, ref });
    }
    return { intent, rubrics: versions };
  };
  const unrecorded: AdmissionRecord = {
    run,
    policy: policy.policy,
    roles: roles.roles,
    artifacts: admitted.admitted.artifacts,
    intent: null,
    rubrics: [],
    baseTreeSha256,
    unavailableControls: controls,
    // The same detection the controls and the security checks were read from (R18).
    stack: set.stack,
    // The delivery the run came from, by the stored decision's hash (D-R22-03).
    candidate: candidate === null ? null : { id: candidate.candidate.id, decisionSha256: candidate.sha256 },
    repoInstructions: instructions.files,
    template,
    readiness,
  };
  const refusedControls = admissionRefusal(unrecorded);
  if (refusedControls !== undefined) {
    return withoutBase(refusedControls);
  }
  // Last of the refusals, so a person approves a figure only for a run nothing else refuses (#145, codex-1). The
  // candidate checks after it repeat ones made at the start, at the moment the candidate is spent, so they refuse
  // only a run whose candidate changed while it was admitted.
  if (req.requestedLevel > 0 && req.approvedCostUsd !== worstCase.usd) {
    const likely = await likelyCost(req.components, worstCase, policy.policy);
    return withoutBase({ ok: false, reason: 'cost-unapproved', requestedLevel: req.requestedLevel, worstCase: withStartingModels(worstCase, req.components, policy.policy), likely, approvedCostUsd: req.approvedCostUsd });
  }
  // Taken last, before the record: a candidate admits one run, and the exclusive mark is what makes it once (A-R22-04).
  // A record that then fails to write leaves the candidate spent, which refuses a second run rather than admitting one.
  // The window is read again on a fresh clock at the moment the candidate is spent: admission's own work can outlast it (codex-3).
  const spentAt = Date.now();
  if (candidate !== null && pastWindow(candidate.candidate, policy.policy, spentAt)) {
    await vault.markCandidateExpired(candidate.candidate.id, new Date(spentAt).toISOString());
    return withoutBase({ ok: false, reason: 'candidate-expired', candidate: candidate.candidate.id });
  }
  if (candidate !== null && !(await vault.markCandidateAdmitted(candidate.candidate.id, req.runId))) {
    return withoutBase({ ok: false, reason: 'invalid-request', problems: [{ path: 'candidate', code: 'already-admitted', message: `candidate ${candidate.candidate.id} admitted another run, or was dismissed, first` }] });
  }
  // Recorded before the state that carries it, so no narrowed run exists that the record cannot count (D-R10-03).
  if (narrowing.narrowing !== null) {
    await recordDecision(
      { vault, runId: req.runId, taskId: null, station: 'intake' },
      { cause: 'capability-narrowed', decidedBy: 'admission', narrowing: narrowing.narrowing.cause, scopes: narrowing.narrowing.plan.scopes, level: narrowing.narrowing.plan.level },
    );
  }
  const record: AdmissionRecord = { ...unrecorded, ...(await draftingRecords()) };
  const admission = await vault.recordAdmission(record);
  // Recorded: the run is admitted, and a throw from here is the line's to handle (R109).
  custody.held = false;
  const state = await vault.commitRunState(
    {
      runId: req.runId,
      admission,
      station: 'intake',
      // The run enters its first station when it is admitted (A-R12-02).
      stations: [{ station: 'intake', enteredAt: now }],
      phase: 'working',
      tasks: {},
      attempts: {},
      results: {},
      evidenceRefs: [],
      violations: [],
      approvals: [],
      reviews: [],
      usage: [],
      cancelled: null,
      halted: null,
      drafts: {},
      // Narrowed in the first state, so no task ever runs at the admitted scope (A-R10-02).
      narrowed: narrowing.narrowing === null ? null : { cause: narrowing.narrowing.cause, at: now, level: narrowing.narrowing.plan.level },
      version: '0',
    },
    '0',
  );
  return {
    ok: true,
    admitted: {
      state,
      worstCase,
      drive: (hooks: DriveHooks = {}) => runLine({
        run,
        policy: policy.policy,
        roles: record.roles,
        repoInstructions: instructions.files,
        artifacts: lineArtifactsOf(record.artifacts),
        graph: admitted.admitted.graph,
        checks: admitted.admitted.checks,
        securityPart: admitted.admitted.securityPart,
        requirements: admitted.admitted.requirements,
        drafting: { drafted: admitted.admitted.drafted, ...draftingIntent, template, rubrics, graphBound: admitted.admitted.bound },
        // The line writes through a Vault that keeps a secret a path names out of its records (R41).
        components: { ...req.components, vault: redactingVault(req.components.vault) },
        baseTreeSha256,
        state,
        ...hooks,
      }),
    },
  };
}

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAdmittedArtifact(value: unknown): value is AdmittedArtifact {
  return isRecordLike(value) && typeof value.path === 'string' && typeof value.sha256 === 'string';
}

function nullableArtifact(value: unknown): AdmittedArtifact | null | undefined {
  if (value === null || value === undefined) return null;
  return isAdmittedArtifact(value) ? value : undefined;
}

/**
 * A record's artifacts in today's shape, or undefined where they are not
 * artifacts at all. Read from a record, so its type is not trusted. A record
 * written before R19 holds lists, read as supplied sets, no acceptance
 * manifest, and a spec with only its security part.
 */
function recordArtifacts(artifacts: unknown): AdmissionRecord['artifacts'] | undefined {
  if (!isRecordLike(artifacts)) return undefined;
  const set = (value: unknown): AdmittedSet | undefined => {
    if (Array.isArray(value)) return value.every(isAdmittedArtifact) ? { source: 'supplied', files: value } : undefined;
    if (isRecordLike(value) && value.source === 'drafted') return { source: 'drafted' };
    if (isRecordLike(value) && value.source === 'supplied' && Array.isArray(value.files) && value.files.every(isAdmittedArtifact)) return { source: 'supplied', files: value.files };
    return undefined;
  };
  const manifest = ((value: unknown): AdmittedManifest | undefined => {
    if (value === undefined) return { source: 'none' };
    if (isRecordLike(value) && (value.source === 'none' || value.source === 'drafted')) return { source: value.source };
    if (isRecordLike(value) && value.source === 'supplied' && isAdmittedArtifact(value.file)) return { source: 'supplied', file: value.file };
    return undefined;
  })(artifacts.acceptanceManifest);
  // Absent on a run admitted before R8b, which had no plan: `none` (D-R8b-01).
  const observationPlan = ((value: unknown): AdmittedPlan | undefined => {
    if (value === undefined) return { source: 'none' };
    if (isRecordLike(value) && (value.source === 'none' || value.source === 'drafted')) return { source: value.source };
    if (isRecordLike(value) && value.source === 'supplied' && isAdmittedArtifact(value.file)) {
      const plan = parsePlan(value.plan, 'observationPlan');
      return plan.ok ? { source: 'supplied', file: value.file, plan: plan.plan } : undefined;
    }
    return undefined;
  })(artifacts.observationPlan);
  // A spec carried from an earlier run names it, the hash of its lock, the draft, and the file as admitted (A-R74-02).
  const carried = ((value: unknown): AdmittedSpec | undefined => {
    if (!isRecordLike(value) || value.source !== 'carried') return undefined;
    const { from, lockSha256, draft, files } = value;
    if (typeof from !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(from) || typeof lockSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(lockSha256)) return undefined;
    if (!isRecordLike(draft) || typeof draft.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(draft.sha256) || typeof draft.attempt !== 'number' || !Number.isSafeInteger(draft.attempt) || draft.attempt < 1) return undefined;
    if (!Array.isArray(files) || files.length === 0 || !files.every(isAdmittedArtifact)) return undefined;
    return { source: 'carried', from: from as RunId, lockSha256, draft: { sha256: draft.sha256, attempt: draft.attempt }, files };
  })(artifacts.spec);
  const spec: AdmittedSpec | undefined = carried ?? set(artifacts.spec);
  const tests = set(artifacts.acceptanceTests);
  const parts = artifacts.specParts;
  if (spec === undefined || tests === undefined || manifest === undefined || observationPlan === undefined || !isRecordLike(parts)) return undefined;
  const security = nullableArtifact(parts.security);
  const runRequirements = nullableArtifact(parts.runRequirements);
  const questions = nullableArtifact(parts.questions);
  // A record written before R5a holds the bare file, read as supplied; a drafted graph holds its bound (A-R5a-01).
  const taskGraph = ((value: unknown): AdmittedGraph | undefined => {
    if (isAdmittedArtifact(value)) return { source: 'supplied', file: value };
    if (isRecordLike(value) && value.source === 'supplied' && isAdmittedArtifact(value.file)) return { source: 'supplied', file: value.file };
    if (!isRecordLike(value) || value.source !== 'drafted' || !isRecordLike(value.bound)) return undefined;
    const { maxBuildTasks, roles } = value.bound;
    if (typeof maxBuildTasks !== 'number' || !Number.isSafeInteger(maxBuildTasks) || maxBuildTasks < 1) return undefined;
    if (!Array.isArray(roles) || roles.length === 0 || !roles.every((role) => typeof role === 'string' && role !== '')) return undefined;
    return { source: 'drafted', bound: { maxBuildTasks, roles: roles as RoleId[] } };
  })(artifacts.taskGraph);
  if (!isAdmittedArtifact(artifacts.verificationManifest) || taskGraph === undefined || security === undefined || runRequirements === undefined || questions === undefined) return undefined;
  return {
    spec,
    acceptanceTests: tests,
    acceptanceManifest: manifest,
    verificationManifest: artifacts.verificationManifest,
    taskGraph,
    observationPlan,
    specParts: { security, runRequirements, questions },
  };
}

/**
 * The spec files the line locks at `spec` from admission: a supplied or a
 * carried spec's, as admitted; none for a drafted one, whose lock writes
 * them (R19, R74). A source this does not handle does not compile.
 */
function specFiles(spec: AdmittedSpec): readonly AdmittedArtifact[] {
  switch (spec.source) {
    case 'supplied':
    case 'carried':
      return spec.files;
    case 'drafted':
      return [];
    default: {
      const unhandled: never = spec;
      throw new Error(`admission: a spec source this runtime does not read: ${JSON.stringify(unhandled)}`);
    }
  }
}

/** The line's artifacts as admitted: supplied and carried ones as they are, drafted ones empty until locked (R19, R74). */
export function lineArtifactsOf(artifacts: AdmissionRecord['artifacts']): LineArtifacts {
  return {
    spec: specFiles(artifacts.spec),
    acceptanceTests: artifacts.acceptanceTests.source === 'supplied' ? artifacts.acceptanceTests.files : [],
    acceptanceManifest: artifacts.acceptanceManifest.source === 'supplied' ? artifacts.acceptanceManifest.file : null,
    observationPlan: artifacts.observationPlan?.source === 'supplied' ? artifacts.observationPlan.file : null,
    verificationManifest: artifacts.verificationManifest,
    taskGraph: artifacts.taskGraph.source === 'supplied' ? artifacts.taskGraph.file : null,
    specParts: artifacts.specParts,
  };
}

/**
 * The admission record, read back and checked in full: a record that does not
 * hold what the line reads is refused, not trusted (D-P1-12).
 */
export async function readAdmission(vault: Vault, state: RunState): Promise<{ record: AdmissionRecord; policy: Policy }> {
  const parsed = parseJson(await vault.read(state.admission));
  const r = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Partial<Record<keyof AdmissionRecord, unknown>>;
  const run = r.run as Partial<Run> | undefined;
  const artifacts = recordArtifacts(r.artifacts);
  const shaped =
    typeof run === 'object' && run.id === state.runId && typeof run.repo === 'string' && typeof run.baseCommit === 'string' &&
    typeof run.requestedLevel === 'number' && artifacts !== undefined &&
    typeof r.baseTreeSha256 === 'string' && Array.isArray(r.unavailableControls) &&
    r.unavailableControls.every((control) => typeof control === 'string') &&
    // Absent on a run admitted before R18, which resumes as it did; present, it is a stack.
    (r.stack === undefined || (typeof r.stack === 'string' && r.stack !== '')) &&
    // Absent on a run admitted before R19, which drafts nothing.
    (r.intent === undefined || r.intent === null || isRecordLike(r.intent)) && (r.rubrics === undefined || Array.isArray(r.rubrics));
  if (!shaped) throw new Error(`run ${state.runId}: the admission record does not hold a run and its artifacts; refusing to resume from it`);
  // A run admitted before R20 pinned no roles, and its seats have none to run under; it is not resumed under today's files (D-A-RC-06).
  const roles = rolesProblem(r.roles);
  if (roles !== undefined) throw new Error(`run ${state.runId}: ${roles}; refusing to resume from it`);
  // What a run's seats are given of the target's instructions comes from the record alone, so a set that does not verify is not resumed (A-R24-03, I5).
  const instructions = repoInstructionsProblem(r.repoInstructions);
  if (instructions !== undefined) throw new Error(`run ${state.runId}: the admission record: ${instructions}; refusing to resume from it`);
  const policy = checkedPolicy(r.policy);
  if (!policy.ok) throw new Error(`run ${state.runId}: the admitted policy no longer validates; refusing to resume under it:\n${policy.message}`);
  const record = { ...(r as AdmissionRecord), repoInstructions: (r.repoInstructions ?? []) as NonNullable<AdmissionRecord['repoInstructions']>, artifacts, intent: (r.intent ?? null) as AdmissionRecord['intent'], rubrics: (r.rubrics ?? []) as AdmissionRecord['rubrics'] };
  return { record, policy: policy.policy };
}

/**
 * Why a record's `roles` is not a role set a resume can run, or undefined:
 * each role's hash is its instructions' hash, so the record holds the
 * versions it names, and `reviewer` is among them.
 */
function rolesProblem(roles: unknown): string | undefined {
  if (!Array.isArray(roles)) return 'the admission record pins no roles';
  for (const role of roles as unknown[]) {
    const r = (typeof role === 'object' && role !== null ? role : {}) as Partial<Record<keyof CompiledRole, unknown>>;
    if (typeof r.role !== 'string' || typeof r.instructions !== 'string' || typeof r.sha256 !== 'string') return 'a pinned role carries no id, instructions, and hash';
    if (createHash('sha256').update(r.instructions, 'utf8').digest('hex') !== r.sha256) return `the pinned role ${r.role}'s instructions do not hash to its version`;
  }
  if (!(roles as Array<{ role?: unknown }>).some((r) => r.role === REVIEWER_ROLE)) return 'the admission record pins no reviewer role';
  // A run admitted before R9 pinned none, and its security seats would have no instructions (R9, D-R9-03).
  if (!(roles as Array<{ role?: unknown }>).some((r) => r.role === SECURITY_REVIEWER_ROLE)) return 'the admission record pins no security-reviewer role';
  return undefined;
}

async function readVaultJson<T>(vault: Vault, ref: VaultRef): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await vault.read(ref))) as T;
}

/** What a run drafts, its intent, and its rubrics, read from the records admission wrote (R19). */
async function draftingOf(vault: Vault, record: AdmissionRecord): Promise<DraftingContext> {
  const drafted = draftedOf(record.artifacts);
  if (!drafted.spec && !drafted['test-design'] && !drafted.plan) return NOT_DRAFTING;
  const intent = intentOf(record.intent === null ? null : await readVaultJson<IntentRecord>(vault, record.intent));
  const rubrics: Partial<Record<DraftStation, ReadRubric>> = {};
  for (const version of record.rubrics) {
    const rubric = await readVaultJson<RubricRecord>(vault, version.ref);
    if (rubric.sha256 !== version.sha256) throw new Error(`run ${record.run.id}: the ${version.station} rubric recorded does not hash to the version admission pinned`);
    rubrics[version.station] = { text: rubric.text, sha256: rubric.sha256 };
  }
  const graph = record.artifacts.taskGraph;
  return { drafted, ...intent, template: record.template ?? null, rubrics, graphBound: graph.source === 'drafted' ? graph.bound : null };
}

/** Which artifacts a run drafts, read from its admission record (R19, R5a). */
function draftedOf(artifacts: AdmissionRecord['artifacts']): Readonly<Record<DraftStation, boolean>> {
  return { spec: artifacts.spec.source === 'drafted', 'test-design': artifacts.acceptanceTests.source === 'drafted', plan: artifacts.taskGraph.source === 'drafted' };
}

function noBound(): never {
  throw new Error('admission: a run holds a task graph or the bound of a drafted one');
}

/**
 * What the drafters are given of an intent record: its text, or a bug fix's
 * three parts as one text for the spec drafter's prompt and as the parts the
 * runtime writes `defect.json` from (A-R16-03).
 */
function intentOf(record: IntentRecord | null): { intent: string | null; defect: DefectPart | null } {
  if (record === null) return { intent: null, defect: null };
  if ('template' in record) {
    const defect = { steps: record.steps, actual: record.actual, expected: record.expected };
    return { intent: defectIntentText(defect), defect };
  }
  return { intent: record.text, defect: null };
}

export interface Loaded {
  readonly artifacts: LineArtifacts;
  /** Null for a drafted graph no lock has written yet, and where an artifact changed (R5a). */
  readonly graph: TaskGraph | null;
  readonly checks: CheckSpec[];
  readonly securityPart: SecurityPart | null;
  readonly requirements: RunRequirements | null;
  readonly drafting: DraftingContext;
  /** Artifacts whose bytes no longer hash to what was admitted or locked. */
  readonly changed: Array<{ path: string; expected: string; actual: string }>;
}

/**
 * The line as the records hold it: the artifacts admitted, each drafted one
 * a committed lock wrote (R19), and the manifests, graph, and spec parts
 * re-read from the run's base and checked against their hashes before they
 * are parsed. The base, never the checkout: admission wrote each supplied
 * artifact there with the bytes it hashed and a lock wrote each drafted one,
 * so the checkout a person works in is not read again once a run is
 * admitted (R63).
 */
export async function loadLine(vault: Vault, workspaces: WorkspaceStore, record: AdmissionRecord, policy: Policy, state: RunState): Promise<Loaded> {
  const root = basePath(workspaces, record.run.id);
  let artifacts = lineArtifactsOf(record.artifacts);
  for (const station of DRAFT_STATIONS) {
    const locked = state.drafts[station]?.locked ?? null;
    if (locked === null) continue;
    const lock = await readVaultJson<DraftLockRecord>(vault, locked);
    artifacts = lockedArtifacts(artifacts, record.run.id, station, lock.files);
  }
  const drafting = await draftingOf(vault, record);
  const changed: Loaded['changed'] = [];
  const load = async (admitted: AdmittedArtifact | null): Promise<unknown> => {
    if (admitted === null) return undefined;
    const read = await readArtifact(root, admitted.path);
    const actual = read === undefined ? 'missing' : read.admitted.sha256;
    if (actual !== admitted.sha256) changed.push({ path: admitted.path, expected: admitted.sha256, actual });
    return read === undefined ? undefined : parseJson(read.bytes);
  };
  const manifestJson = await load(artifacts.verificationManifest);
  const graphJson = await load(artifacts.taskGraph);
  const acceptanceJson = await load(artifacts.acceptanceManifest);
  // Held to its admitted or locked bytes like every other artifact; its content is read from the store (D-R8b-01).
  await load(artifacts.observationPlan);
  const securityJson = await load(artifacts.specParts.security);
  const requirementsJson = await load(artifacts.specParts.runRequirements);
  const empty = { artifacts, graph: null, checks: [], securityPart: null, requirements: null, drafting, changed };
  if (changed.length > 0) return empty;
  const alone = artifacts.acceptanceManifest === null && !drafting.drafted['test-design'];
  const manifest = parseManifest(manifestJson, { alone });
  // A locked drafted graph is its planner's bytes; the review task is the runtime's, added on every read (R5a, D-A-GD-03).
  // The seats are the admitted policy's, re-resolved, so a record written before R31 seats one reviewer (D-R31-01).
  const bind = { runId: record.run.id, baseCommit: record.run.baseCommit, workspace: record.run.repo, reviewSeats: reviewSeatsOf(policy) };
  const bound = drafting.graphBound;
  const graph = artifacts.taskGraph === null ? null : bound === null ? parseGraph(graphJson, bind) : parseDraftedGraph(graphJson, bind, bound);
  const acceptance = artifacts.acceptanceManifest === null ? null : parseManifest(acceptanceJson, { alone: false });
  // The bytes hash to what admission validated or a lock approved, so these cannot fail unless the validator itself changed.
  if (!manifest.ok || (graph !== null && !graph.ok) || acceptance?.ok === false) throw new Error(`run ${record.run.id}: the admitted manifests or graph no longer validate; refusing to resume`);
  const security = securityJson === undefined ? null : parseSecurityPart(securityJson);
  if (security !== null && !security.ok) throw new Error(`run ${record.run.id}: the security part no longer validates; refusing to resume`);
  const requirements = requirementsJson === undefined ? null : parseRunRequirements(requirementsJson, 'runRequirements');
  if (requirements !== null && !requirements.ok) throw new Error(`run ${record.run.id}: the run-requirements part no longer validates; refusing to resume`);
  return {
    artifacts,
    graph: graph === null ? null : graph.graph,
    checks: [...manifest.checks, ...(acceptance?.ok === true ? acceptance.checks : [])],
    securityPart: security === null ? null : security.part,
    requirements: requirements === null ? null : requirements.part,
    drafting,
    changed,
  };
}

/**
 * Drives an admitted run from its last committed state. The level, the
 * policy, and the artifacts come from the admission record, never from the
 * caller, so a resume can neither raise its level nor reset a bound; only the
 * components are the caller's, and they are held to the same safety and
 * capability checks as at admission.
 */
/**
 * The tasks with a call whose reading was lost, read from every usage record
 * the Vault holds for the run, referenced or not: a `lost` reading, or a
 * `pending` one no terminal reading followed (D-I1a-12).
 */
async function lostReadings(vault: Vault, state: RunState): Promise<TaskId[]> {
  const records = await readUsage(vault, state);
  const lost = [...records.filter((r) => r.reading.kind === 'lost'), ...unsettledCalls(records)];
  return [...new Set(lost.map((r) => r.taskId))].sort();
}

export async function resumeRun(req: ResumeRequest, hooks: DriveHooks = {}): Promise<RunOutcome> {
  requireContractTable();
  const { vault } = req.components;
  const state = await vault.readRunState(req.runId);
  const { record, policy } = await readAdmission(vault, state);
  // A record stored before the stop is finished first, whatever this resume then decides (A-R41-01).
  await decideStoredViolations(vault, state);
  const level = record.run.requestedLevel;
  const draftedAt = draftedOf(record.artifacts);
  const drafted = DRAFT_STATIONS.filter((station) => draftedAt[station]);

  // Admission's own checks, repeated: a refusal here is recorded as a resume refusal, by admission (D-P14-11).
  const resumeRefused = async (refusal: ResumeRefusal): Promise<void> => {
    await recordDecision({ vault, runId: req.runId, taskId: null, station: null }, { cause: 'resume-refused', decidedBy: 'admission', refusal });
  };
  const unsafe = unsafeComponents(req.components);
  if (unsafe.length > 0 && level > 1) {
    await resumeRefused({ reason: 'unsafe-above-l1', requestedLevel: level, components: unsafe.map((u) => u.component) });
    return { ok: false, reason: 'unsafe-above-l1', requestedLevel: level, unsafe };
  }
  // A call whose cost was lost is not replayed on top of it: a human cancels the run (D-P13-20, D-I1a-08).
  const lost = await lostReadings(vault, state);
  if (lost.length > 0) {
    await resumeRefused({ reason: 'meter-lost', tasks: lost });
    return { ok: false, reason: 'meter-lost', tasks: lost, state };
  }
  // Not recorded: admission refuses this record before any state exists, so no run reaches a resume with it.
  const controls = admissionRefusal(record);
  if (controls !== undefined) return controls;
  if (drafted.length > 0 && (req.components.drafting ?? null) === null) {
    throw new Error(`run ${req.runId}: the run drafts and the component graph names no drafting drivers; refusing to resume without them`);
  }
  const capability = capabilityRefusalFor(req.components, drafted, reviewSeatsOf(policy));
  if (capability !== undefined) {
    await resumeRefused({ reason: 'refused', at: capability.at, refusal: capability.refusal });
    return { ok: false, reason: 'refused', at: capability.at, transition: capability.refusal, state };
  }
  // The base every workspace is built from must be the one admission recorded, or the one the last
  // locked draft wrote, whose files are written again first so a stop mid-write leaves no half of
  // it (R19). A store that lost it, or holds another run's, is refused rather than built on.
  const basedir = basePath(req.components.workspaces, req.runId);
  const expected = (await settleBase(vault, basedir, state)) ?? record.baseTreeSha256;
  const base = await treeDigest(basedir).catch(() => 'missing');
  // Read before the digest is held to its record: the base is where an admitted or locked artifact is read and a
  // lock is verified (R63), so one that changed there is the tamper the line records and refuses on, as it was
  // when locks were verified in the checkout. Any other difference is a store to refuse, as before.
  const loaded = await loadLine(vault, req.components.workspaces, record, policy, state);
  // The panel is held to the host as admission held it, and to every seat that ran before the stop: a resume
  // never seats one reviewer twice, or a seat the host cannot fill (R31, I5; codex-6, gemini-1). A run past review
  // seats no reviewer again, and one whose artifacts changed is refused for that on the line, before any seat runs.
  if (loaded.changed.length === 0 && !isBackward(state.station, 'review')) {
    const roles = seatedRolesOf(loaded.graph, loaded.drafting.graphBound).review;
    // The policy's list of reviewing families is held to the host's seats as admission held it (A-R101-02, I5).
    const unfilled = panelRefusal(policy, req.components, roles, STATION_CONTRACTS, state.reviews) ?? reviewFamiliesRefusal(policy, req.components, roles);
    if (unfilled !== undefined) {
      await resumeRefused({ reason: 'policy-refused', station: unfilled.station, role: unfilled.role, refusal: unfilled.refusal });
      return unfilled;
    }
  }
  const locks = (await vault.readLocks(req.runId)) === null ? { ok: true as const } : await vault.verifyLocks(req.runId);
  const changed: Loaded['changed'] = loaded.changed.length > 0 ? loaded.changed : locks.ok ? [] : locks.tampered.map((t) => ({ ...t }));
  if (base !== expected && changed.length === 0) {
    throw new Error(`run ${req.runId}: the workspace store's base is ${base}, not the ${expected} its records name; refusing to resume on it`);
  }
  const ctx: LineContext = {
    run: record.run,
    policy,
    roles: record.roles,
    repoInstructions: record.repoInstructions ?? [],
    artifacts: loaded.artifacts,
    graph: loaded.graph,
    checks: loaded.checks,
    securityPart: loaded.securityPart,
    requirements: loaded.requirements,
    drafting: loaded.drafting,
    components: { ...req.components, vault: redactingVault(vault) },
    baseTreeSha256: expected,
    state,
    // Read once, here: a bundle this resume writes is never one it adopts (A-R41-01).
    adoptable: await unreferencedEvidence(vault, state),
    ...hooks,
  };
  if (loaded.changed.length > 0) return runLine(ctx, loaded.changed);
  // A changed lock no violation yet records is recorded now; one already recorded is what the line refuses on.
  if (changed.length > 0 && state.violations.length === 0) return runLine(ctx, changed);
  return runLine(ctx);
}

/** The drafted floor at the exit a run is waiting at, or undefined where that exit is not a drafted artifact's (R19). */
function floorAt(state: RunState, drafting: DraftingContext): ReturnType<typeof draftFloorOf> | undefined {
  const station = state.station;
  if (!isDraftStation(station) || !drafting.drafted[station] || state.phase !== 'exiting') return undefined;
  return draftFloorOf(state, station);
}

/**
 * Records a human's approval of the exit the run is waiting at, and nothing
 * else. The key must be exactly the station the run is exiting and the level
 * it was admitted at, and the effective approval there must be
 * `human-required`: a `blocked` exit cannot be approved, an `auto` one needs no
 * approval, and a grant for any other station or level would be a standing
 * approval of something nobody has seen yet. A grant already recorded and not
 * yet spent is not duplicated; one already spent does not stand in for the
 * visit now waiting, so a rebuild is approved in its own right (A-P4-04).
 *
 * At a drafted exit the approval names the draft's hash and is refused for
 * any other, and a draft carrying problems the runtime would refuse to lock
 * can be rejected and not approved (R19).
 */
export async function approveStation(req: ApprovalRequest): Promise<ApprovalOutcome> {
  // Every refusal and every grant is recorded before it takes effect (D-P14-07). The key is kept only when it is one:
  // anything else is the caller's text.
  const key = isApprovalKey(req.key) ? req.key : null;
  const refuse = async (reason: 'invalid-request' | 'not-awaiting' | 'draft-mismatch' | 'draft-invalid', message: string, station: StationId | null): Promise<ApprovalOutcome> => {
    // A run id that is not a non-empty string names nowhere to record the refusal.
    if (typeof req.runId === 'string' && req.runId !== '') {
      await recordDecision({ vault: req.vault, runId: req.runId, taskId: null, station }, { cause: 'approval-refused', decidedBy: 'approval', key, reason });
    }
    return { ok: false, reason, message };
  };
  if (typeof req.approvedBy !== 'string' || req.approvedBy.trim() === '') return refuse('invalid-request', 'approvedBy must name who approved', null);
  if (key === null) return refuse('invalid-request', `'${req.key}' is not a station:level approval key`, null);
  const named: unknown = req.draft ?? null;
  if (named !== null && typeof named !== 'string') return refuse('invalid-request', 'draft must be the hash of the draft approved, or null', null);
  const state = await req.vault.readRunState(req.runId);
  const { record, policy } = await readAdmission(req.vault, state);
  const level = levelOf(record.run.requestedLevel, state.narrowed);
  const { graph, changed, drafting } = await loadLine(req.vault, req.workspaces, record, policy, state);
  if (changed.length > 0) return refuse('not-awaiting', `run ${req.runId} has an admitted artifact that changed; it is not awaiting approval`, state.station);

  // The policy's own limits: this reads only whether the step is an exit, which the batch size does not change (D-R4-02).
  const step = nextStep(state, stepGraph(state, graph), policy.concurrency);
  const expected = approvalKey(state.station, level);
  const floor = step.kind === 'exit' ? floorAt(state, drafting) : undefined;
  const draft: DraftRef | null = floor?.draft ?? null;
  // A spent grant for the last exit is a run that passed; there is nothing left to approve.
  const passed = step.kind === 'exit' && !M1_STATIONS.includes(step.to) && state.approvals.some((grant) => grant.key === expected && grant.usedAt !== null);
  // A touched risk class raises the `review` exit, as the line raises it, so a person's grant can clear it (R73).
  const classes = step.kind === 'exit' && step.from === 'review' ? (await reviewDepthOf(req.vault, state, policy)).depth.approvalClasses : [];
  const awaiting =
    step.kind === 'exit' && !passed && !isBackward(step.from, step.to) && key === expected &&
    effectiveApproval(STATION_CONTRACTS[state.station], policy, level, classes.map((name) => `risk class: ${name}`), floor) === 'human-required' &&
    !state.approvals.some((grant) => grantClears(grant, expected, draft));
  if (!awaiting) {
    return refuse('not-awaiting', `run ${req.runId} is not waiting for an approval of ${key}; it is ${state.phase} at ${state.station} at L${String(level)}`, state.station);
  }
  if ((draft?.sha256 ?? null) !== named) {
    return refuse('draft-mismatch', draft === null ? `the exit from ${state.station} approves no draft` : `the draft waiting at ${state.station} is ${draft.sha256}, not ${String(named)}`, state.station);
  }
  if (floor?.failed.includes('shape') === true) {
    return refuse('draft-invalid', `the draft waiting at ${state.station} carries problems the runtime would refuse to lock; it can be rejected, not approved`, state.station);
  }
  // Written before the grant is committed, so a grant never exists without its record; a write that fails throws and grants nothing.
  await recordDecision(
    { vault: req.vault, runId: req.runId, taskId: null, station: state.station },
    { cause: 'approval-granted', decidedBy: 'approval', key, principal: req.approvedBy, draft },
  );
  try {
    const next = await req.vault.commitRunState(
      { ...state, approvals: [...state.approvals, { key, approvedBy: req.approvedBy, approvedAt: new Date().toISOString(), usedAt: null, draft }] },
      state.version,
    );
    return { ok: true, state: next };
  } catch (error) {
    // The grant's record stands beside this refusal: it was decided, and did not take effect.
    return refuse('not-awaiting', `run ${req.runId} moved while the approval was recorded: ${describe(error)}`, state.station);
  }
}

const REJECTION_REASONS: readonly RejectionReason[] = ['not-black-box', 'does-not-follow-spec', 'not-runnable', 'misses-spec-cases'];

/**
 * Records a person's rejection of the draft waiting at a drafting station's
 * exit (R19). The draft goes back to the drafter with the notes at `spec` and
 * `plan` or the reason at `test-design`; a rejection of the last allowed attempt parks
 * the run, terminally. Recorded before it takes effect, as an approval is
 * (D-P14-07).
 */
export async function rejectDraft(req: RejectionRequest): Promise<RejectionOutcome> {
  const key = isApprovalKey(req.key) ? req.key : null;
  const invalid = (message: string): RejectionOutcome => ({ ok: false, reason: 'invalid-request', message });
  if (typeof req.rejectedBy !== 'string' || req.rejectedBy.trim() === '') return invalid('rejectedBy must name who rejected');
  if (key === null) return invalid(`'${req.key}' is not a station:level approval key`);
  if (typeof req.draft !== 'string') return invalid('draft must be the hash of the draft rejected');
  const notes: unknown = req.notes ?? null;
  const reason: unknown = req.reason ?? null;
  const state = await req.vault.readRunState(req.runId);
  const { record, policy } = await readAdmission(req.vault, state);
  const level = levelOf(record.run.requestedLevel, state.narrowed);
  const { graph, changed, drafting } = await loadLine(req.vault, req.workspaces, record, policy, state);
  const station = state.station;
  if (changed.length > 0 || !isDraftStation(station)) return { ok: false, reason: 'not-awaiting', message: `run ${req.runId} is not waiting at a drafted exit` };
  const step = nextStep(state, stepGraph(state, graph), policy.concurrency);
  const floor = step.kind === 'exit' ? floorAt(state, drafting) : undefined;
  if (floor === undefined || key !== approvalKey(station, level) || effectiveApproval(STATION_CONTRACTS[station], policy, level, [], floor) !== 'human-required') {
    return { ok: false, reason: 'not-awaiting', message: `run ${req.runId} is not waiting for a person to decide a draft at ${key}` };
  }
  if (floor.draft.sha256 !== req.draft) return { ok: false, reason: 'draft-mismatch', message: `the draft waiting at ${station} is ${floor.draft.sha256}, not ${req.draft}` };
  // At `spec` and `plan`, notes and no reason; at `test-design`, a reason from the fixed set and no text (D-A-DS-02, R5a).
  if (station !== 'test-design') {
    if (reason !== null) return invalid(`a rejection at ${station} carries notes, not a reason`);
    if (notes !== null && (typeof notes !== 'string' || notes.trim() === '' || Buffer.byteLength(notes, 'utf8') > INTENT_MAX_BYTES)) return invalid(`notes are the approver's text, at most ${String(INTENT_MAX_BYTES)} bytes`);
  } else {
    if (notes !== null) return invalid('a rejection at test-design carries no free text; an approver who has read the repository would otherwise be a channel around the black box');
    if (typeof reason !== 'string' || !REJECTION_REASONS.includes(reason as RejectionReason)) return invalid(`a rejection at test-design carries a reason: one of ${REJECTION_REASONS.join(', ')}`);
  }
  const drafts = state.drafts[station];
  const last = drafts?.attempts.at(-1);
  if (drafts === undefined || last === undefined) return { ok: false, reason: 'not-awaiting', message: `run ${req.runId} has no draft at ${station}` };
  const at = new Date().toISOString();
  const parks = last.attempt >= STATION_CONTRACTS[station].maxIterations;
  await recordDecision(
    { vault: req.vault, runId: req.runId, taskId: null, station },
    { cause: 'approval-rejected', decidedBy: 'approval', key, draft: floor.draft, principal: req.rejectedBy, reason: (reason as RejectionReason | null), notes: notes !== null },
  );
  // The last allowed draft rejected parks the run; the park is recorded with its cause before it is committed (D-P14-07).
  if (parks) {
    const parked = draftsRejected(station);
    await recordDecision({ vault: req.vault, runId: req.runId, taskId: null, station }, { cause: 'station-refused', decidedBy: 'line', refusal: parked });
  }
  const sentBack = { by: 'principal' as const, principal: req.rejectedBy, at, notes: notes, reason: reason as RejectionReason | null };
  try {
    const next = await req.vault.commitRunState(
      {
        ...state,
        // A draft sent back is drafted again: the station is working, until the last is rejected and the run parks.
        phase: parks ? state.phase : 'working',
        drafts: { ...state.drafts, [station]: { ...drafts, parked: parks, attempts: [...drafts.attempts.slice(0, -1), { ...last, sentBack }] } },
      },
      state.version,
    );
    return { ok: true, state: next, parked: parks };
  } catch (error) {
    return { ok: false, reason: 'not-awaiting', message: `run ${req.runId} moved while the rejection was recorded: ${describe(error)}` };
  }
}

/**
 * What a person deciding a draft is shown (R19): the draft's hash and
 * attempt, each condition the runtime found failed, the critic's findings and
 * grade (advisory ones included), and the runtime's own problems with it.
 */
export interface DraftStanding {
  readonly station: DraftStation;
  readonly draft: DraftRef;
  readonly failed: readonly DraftCondition[];
  readonly problems: ReadonlyArray<{ readonly path: string; readonly code: string }>;
  /** At `test-design`: each of the draft's checks that did not do on the base what it declared, with its exit code or its cause, `did-not-load` among them (R60). Empty elsewhere, and before the base run. */
  readonly base: readonly BaseRefusalPart[];
  readonly critic: { readonly grade: CriticRecord['grade']; readonly binding: boolean; readonly findings: readonly string[] } | null;
  readonly attemptsLeft: number;
}

/**
 * Where a run stands, derived from its committed state by the rules the line
 * itself follows (I2). Nothing a model wrote is an input.
 *
 * - `passed`: every M1 exit gate is crossed; a resume would return at once.
 * - `stopped`: the line refuses to continue, and says why.
 * - `awaiting-approval`: the next exit needs a human's approval of `key`;
 *   `escalations` says what raised it beyond its floor, if anything (A-I1a-07),
 *   and `draft` what is being decided at a drafted exit (R19).
 * - `refused`: the last drive ended in a refusal a station made, and nothing
 *   has been committed since. Read from the decision record: the station,
 *   the refusal, and when it was decided (#181, A-R58-01). A resume tries the
 *   station again, and the run can still be cancelled.
 * - `open`: there is work left, and a drive would do it.
 */
export type RunStanding =
  | { readonly standing: 'passed' }
  /**
   * `lastFailure` is the last failed attempt or failed gate of the task a park
   * stopped, read from the Vault, or null for any other stop (#149, R37).
   */
  | { readonly standing: 'stopped'; readonly refusal: StationRefusal; readonly lastFailure: LastFailure | null }
  | { readonly standing: 'awaiting-approval'; readonly key: ApprovalKey; readonly escalations: readonly string[]; readonly draft: DraftStanding | null }
  | { readonly standing: 'refused'; readonly station: StationId; readonly refusal: StationRefusal; readonly decidedAt: string }
  | { readonly standing: 'open' };

/**
 * Whether a standing was read from the Vault alone, or after re-hashing the
 * admitted artifacts in the working copy. A cancelled, halted, or passed run
 * reads `records`; every other run's standing includes a live lock check
 * (D-I1b-15), which a reader must not take for a recorded fact.
 */
export type StandingSource = 'records' | 'workspace';

/** The station whose exit ends an M1 run. */
const LAST_STATION: StationId = M1_STATIONS[M1_STATIONS.length - 1] ?? 'integrate';

async function draftStanding(vault: Vault, state: RunState, station: DraftStation, floor: NonNullable<ReturnType<typeof floorAt>>): Promise<DraftStanding> {
  const attempt = state.drafts[station]?.attempts.at(-1);
  const record = attempt?.draft == null ? null : await readVaultJson<DraftRecord>(vault, attempt.draft);
  const critic = attempt?.critic == null || attempt.critic === 'not-seated' ? null : await readVaultJson<CriticRecord>(vault, attempt.critic);
  const baseRun = station !== 'test-design' || attempt?.baseRun == null ? null : await readVaultJson<BaseRunRecord>(vault, attempt.baseRun);
  return {
    station,
    draft: floor.draft,
    failed: floor.failed,
    problems: record?.problems ?? [],
    base: record === null || baseRun === null ? [] : draftBaseParts(state.runId, record, baseRun),
    critic: critic === null ? null : { grade: critic.grade, binding: critic.binding, findings: criticFindingsOf(critic.findings).map(criticNote) },
    attemptsLeft: STATION_CONTRACTS[station].maxIterations - floor.draft.attempt,
  };
}

/**
 * The last failure of a parked task as `status` shows it: a failed attempt,
 * whose `untrustedDetail` is the CLI's or a container's text, or a failed
 * gate, whose checks that did not start carry the reason their evidence
 * recorded as `untrustedReason`. Either text is shown, never prompted (I7).
 */
export type LastFailure =
  | { readonly kind: 'attempt-failed'; readonly task: TaskId; readonly station: StationId | null; readonly decidedAt: string; readonly failure: AttemptFailure }
  | ({ readonly kind: 'gate-failed'; readonly task: TaskId; readonly station: StationId | null; readonly decidedAt: string } & GateFailure);

/**
 * The latest failed attempt or failed gate of the task `refusal` parked,
 * whatever it parked on, or null (#149, R37). A gate's checks that did not
 * start take their reasons from the task's latest evidence, which the line
 * writes in the same verify, before the decision.
 */
async function lastFailureOf(vault: Vault, state: RunState, refusal: StationRefusal): Promise<LastFailure | null> {
  if (refusal.reason !== 'parked' || refusal.task === null) return null;
  let last: EnforcementDecision | null = null;
  for (const ref of await vault.readDecisions(state.runId)) {
    const d = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
    if (d.taskId !== refusal.task) continue;
    const gate = d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'gate-failed';
    if (!gate && d.decision.cause !== 'attempt-failed') continue;
    // The Vault lists decisions in the order recorded, so the last match is the latest whatever a host clock stamped it (A-R41-01, #164).
    last = d;
  }
  if (last === null) return null;
  const at = { task: refusal.task, station: last.station, decidedAt: last.decidedAt };
  if (last.decision.cause === 'attempt-failed') return { kind: 'attempt-failed', ...at, failure: last.decision.failure };
  if (last.decision.cause !== 'station-refused' || last.decision.refusal.reason !== 'gate-failed') return null;
  let unstarted: EvidenceBundle['unstarted'] = [];
  for (const ref of [...state.evidenceRefs].reverse()) {
    const bundle = await readVaultJson<EvidenceBundle>(vault, ref);
    if (bundle.taskId !== refusal.task) continue;
    unstarted = bundle.unstarted;
    break;
  }
  return { kind: 'gate-failed', ...at, ...gateFailure(last.decision.refusal.failed, unstarted) };
}

export async function runStanding(vault: Vault, workspaces: WorkspaceStore, runId: RunId): Promise<{ state: RunState; standing: RunStanding; source: StandingSource }> {
  const read = await standingOf(vault, workspaces, runId);
  // Whatever committed state derives wins: a park, a cancellation, a halt, a tamper, a wait. Only a run it reads as open is asked of the record.
  if (read.standing.standing === 'open') return { ...read, standing: (await refusedAt(vault, read.state)) ?? read.standing };
  if (read.standing.standing !== 'stopped') return { ...read, standing: read.standing };
  return { ...read, standing: { ...read.standing, lastFailure: await lastFailureOf(vault, read.state, read.standing.refusal) } };
}

/**
 * The refusal the run's last drive ended in, where the run is still at the
 * state that refusal was made at (#181, A-R58-01). The latest
 * `station-refused` decision is the one read, and it counts only when it
 * names the state's current version: any commit since, by a drive, an
 * approval, or a cancellation, means the run moved past it. A record with no
 * version, written before the field or for a failed gate that did not end
 * its drive, is never current (I5). I2: every field is the line's record.
 */
async function refusedAt(vault: Vault, state: RunState): Promise<Extract<RunStanding, { standing: 'refused' }> | null> {
  let last: EnforcementDecision | null = null;
  for (const ref of await vault.readDecisions(state.runId)) {
    const d = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
    if (d.decision.cause !== 'station-refused') continue;
    // The last recorded, never the latest stamped (A-R41-01, #164).
    last = d;
  }
  if (last?.decision.cause !== 'station-refused' || last.station === null) return null;
  const { refusal, stateVersion } = last.decision;
  if (stateVersion === undefined || stateVersion !== state.version) return null;
  // A wait for approval and a park are read from committed state, as what they are.
  if (refusal.reason === 'approval-required' || refusal.reason === 'parked') return null;
  return { standing: 'refused', station: last.station, refusal, decidedAt: last.decidedAt };
}

type BareStanding = Exclude<RunStanding, { standing: 'stopped' }> | { readonly standing: 'stopped'; readonly refusal: StationRefusal };

async function standingOf(vault: Vault, workspaces: WorkspaceStore, runId: RunId): Promise<{ state: RunState; standing: BareStanding; source: StandingSource }> {
  const state = await vault.readRunState(runId);
  const { record, policy } = await readAdmission(vault, state);
  // What was committed is read before what the workspace holds now. A cancellation, a halt, and the grant
  // spent in the commit that ended a passed run, are records an artifact edited afterwards does not
  // undo; re-hashed first, a later edit would report either run as tampered (P9 review, codex-3).
  if (state.cancelled !== null || state.halted !== null) {
    // `nextStep` refuses a cancelled or halted run before any other check, so no graph is needed to read why (A-P9-01, A-P9-02).
    const ended = nextStep(state, { tasks: [], edges: [] }, policy.concurrency);
    if (ended.kind === 'refuse') return { state, standing: { standing: 'stopped', refusal: ended.refusal }, source: 'records' };
  }
  // The last exit is crossed only by a run that passed, and when it needs an approval the line
  // spends the grant in the commit that ends the run. A spent grant for it is that record; the
  // gate re-evaluated would ask for a second approval of an exit already crossed (D-P9-08).
  const last = approvalKey(LAST_STATION, levelOf(record.run.requestedLevel, state.narrowed));
  if (state.approvals.some((grant) => grant.key === last && grant.usedAt !== null)) return { state, standing: { standing: 'passed' }, source: 'records' };
  const { graph, changed, drafting } = await loadLine(vault, workspaces, record, policy, state);
  if (changed.length > 0) {
    const paths = changed.map((c) => c.path).join(', ');
    return { state, standing: { standing: 'stopped', refusal: { ok: false, reason: 'lock-tamper', tampered: changed, message: `an admitted artifact changed: ${paths}` } }, source: 'workspace' };
  }
  // The policy's own limits: the standing reads only a refusal or an exit, which the batch size does not change (D-R4-02).
  const step = nextStep(state, stepGraph(state, graph), policy.concurrency);
  if (step.kind === 'refuse') return { state, standing: { standing: 'stopped', refusal: step.refusal }, source: 'workspace' };
  if (step.kind !== 'exit') return { state, standing: { standing: 'open' }, source: 'workspace' };
  const floor = floorAt(state, drafting);
  const held = locksHeldLeaving(step.from) && (await vault.readLocks(runId)) !== null;
  const verdict = held ? await vault.verifyLocks(runId) : { ok: true as const };
  // The same escalation the line applies, from the same bundles, so the standing and a drive agree.
  const escalations = step.from === 'integrate'
    ? await integrateEscalations(vault, state, async (ref) => JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EvidenceBundle)
    : { protectedPathsTouched: [], tamperFindings: [] };
  // The classification the line applies at the `review` exit, from the same bundles, so the standing and a drive agree (R73).
  const depth = step.from === 'review' ? (await reviewDepthOf(vault, state, policy)).depth : null;
  const next = transition({
    from: step.from,
    to: step.to,
    level: levelOf(record.run.requestedLevel, state.narrowed),
    policy,
    tampered: verdict.ok ? [] : verdict.tampered.map((t) => ({ ...t })),
    grants: state.approvals,
    protectedPathsTouched: escalations.protectedPathsTouched,
    tamperFindings: escalations.tamperFindings,
    panelsMissing: depth === null ? [] : await panelsUncombined(vault, runId, policy, graph?.tasks ?? [], state.results, depth.seats),
    riskClasses: depth?.approvalClasses ?? [],
    ...(floor === undefined ? {} : { draft: floor }),
  });
  if (!next.ok) {
    if (next.reason !== 'approval-required') return { state, standing: { standing: 'stopped', refusal: next }, source: 'workspace' };
    const draft = floor === undefined || !isDraftStation(step.from) ? null : await draftStanding(vault, state, step.from, floor);
    return { state, standing: { standing: 'awaiting-approval', key: next.key, escalations: next.escalations, draft }, source: 'workspace' };
  }
  if (M1_STATIONS.includes(next.next)) return { state, standing: { standing: 'open' }, source: 'workspace' };
  // Approved, and a pull request opened that is not yet merged: a drive merges it before the run is done (D-I1b-01).
  const integration = await readIntegration(vault, runId);
  if (integration.some((r) => r.kind === 'opened') && !integration.some((r) => r.kind === 'merged')) return { state, standing: { standing: 'open' }, source: 'workspace' };
  return { state, standing: { standing: 'passed' }, source: 'workspace' };
}

export interface CancelRequest {
  readonly runId: RunId;
  /** Recorded as given; the service that calls this authenticated it (D-P9-06). */
  readonly by: string;
  readonly vault: Vault;
  /** Where the run's base is, which holds its admitted and locked artifacts (R63). */
  readonly workspaces: WorkspaceStore;
}

export type CancelOutcome =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly reason: 'invalid-request'; readonly message: string }
  | { readonly ok: false; readonly reason: 'finished'; readonly standing: RunStanding; readonly message: string };

/**
 * Cancels a run nothing is driving, by committing the record the station
 * machine refuses on (A-P9-01). A run that has passed or stopped is refused,
 * not reported cancelled: there is nothing left to stop, and a success would
 * say otherwise. A run being driven is cancelled through `DriveHooks`, by the
 * line, never by a second writer racing it.
 */
export async function cancelRun(req: CancelRequest): Promise<CancelOutcome> {
  if (typeof req.by !== 'string' || req.by.trim() === '') return { ok: false, reason: 'invalid-request', message: 'by must name who cancelled' };
  const { state, standing } = await runStanding(req.vault, req.workspaces, req.runId);
  if (standing.standing === 'passed' || standing.standing === 'stopped') {
    return { ok: false, reason: 'finished', standing, message: `run ${req.runId} is ${standing.standing}; there is nothing to cancel` };
  }
  try {
    const next = await req.vault.commitRunState({ ...state, cancelled: { by: req.by, at: new Date().toISOString() } }, state.version);
    return { ok: true, state: next };
  } catch (error) {
    return { ok: false, reason: 'invalid-request', message: `run ${req.runId} moved while the cancellation was recorded: ${describe(error)}` };
  }
}
