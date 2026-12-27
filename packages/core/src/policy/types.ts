/**
 * Policy: the versioned, Vault-resident declaration of what each role may do,
 * where, and at what autonomy level. I4: anything not granted here is denied.
 *
 * Two shapes. PolicyDocument is what a human authors and what policy.yaml
 * parses to; it is sparse. Policy is the resolved, total form the engine
 * consumes and the Vault stores. PolicyEngine.resolvePolicy is the only way
 * from one to the other.
 */
import type { Budget, ModelFamily } from '../driver/contract.js';
import type { RunTemplateId, TemplateId } from '../trigger/schemas.js';
import type {
  AuthorTrust, AutonomyLevel, ModelTier, RoleId, StationId, TriggerKind,
} from '../run/types.js';

export interface CapabilityScope {
  stations: StationId[];              // where this role may act - nowhere else
  writableGlobs: string[];            // within the Workspace only
  tools: string[];                    // default deny (I4)
  network: { egress: 'none' | string[] };
  tier: ModelTier;
  /**
   * The tier at a station this role acts at, where it differs from `tier`
   * (A-R14-01). Sparse: a station absent here runs at `tier`. A station the
   * role may not act at is refused at validation, since its tier would apply
   * nowhere.
   */
  tierByStation: Partial<Record<StationId, ModelTier>>;
  /** Whether a task whose gate keeps failing runs its next iteration a tier higher. `'none'` unless policy grants it (I4, A-R14-01). */
  escalation: EscalationGrant;
  autonomyCeiling: AutonomyLevel;
  triggerKinds: TriggerKind[];
  budget: Budget;
  /**
   * The sensitive classes this role may read, by name in `sensitivePaths`
   * (A-R10-01). None unless granted (I4). A grant takes effect only in a run
   * narrowed at admission, and seating a role that holds one narrows the run.
   */
  sensitiveGrants: SensitiveClass[];
  /**
   * What this role keeps in a narrowed run, or null where it declares none, so
   * a narrowed run seating it is refused (I5, A-R10-01). Validated as no wider
   * than the role's own tools, egress, and ceiling.
   */
  narrowed: NarrowedScope | null;
  /**
   * Whether this role's tasks receive the target repository's instructions
   * at a station whose contract allows `'repo-instructions'` (A-R24-02). A
   * review seat reads the reviewed task's scope, as its other grants do.
   * `false` when absent from a document (I4, D-A-RI-03).
   */
  repoInstructions: boolean;
}

/** A name for a set of paths a model may not read unless granted (A-R10-01). */
export type SensitiveClass = string;

/** A role's capability once its run is narrowed: each part no wider than its own (A-R10-01). */
export interface NarrowedScope {
  tools: string[];
  network: { egress: 'none' | string[] };
  autonomyCeiling: AutonomyLevel;
}

/**
 * Escalation, granted or not (A-R14-01). Granted, a task's tier rises one step
 * for every `afterFailedGates` iterations whose gate failed, and never past
 * `ceiling`. The runtime counts the failures from the attempts it keeps; no
 * model asks for a stronger one (I2). The task's budget does not reset.
 */
export type EscalationGrant =
  | 'none'
  | { afterFailedGates: number; ceiling: ModelTier };

export type ApprovalOutcome = 'auto' | 'human-required' | 'blocked';

/** One key per station and level: ten stations, four levels, forty keys. */
export type ApprovalKey = `${StationId}:${AutonomyLevel}`;

/**
 * I7: a trigger selects a pre-declared template; the payload cannot name one.
 *
 * A non-human kind in `enabled` validates only with its whole route: an entry
 * station, a registered template, an autonomy cap, a trust floor, and a field
 * schema in code (D-A-TF-03); and then `maxDeliveryAgeMs` and
 * `candidateExpiryMs` are required (D-R22-02, D-R22-04). The four keys R22
 * added are optional in a document, so a policy that enables only `human`
 * still validates; an absent list resolves to empty (D-R22-10).
 */
export interface TriggerPolicy {
  enabled: TriggerKind[];             // ships as ['human'] only
  entryStation: Partial<Record<TriggerKind, StationId>>;
  taskTemplate: Partial<Record<TriggerKind, TemplateId>>;   // from the closed registry; payload cannot name it (A-R22-02)
  maxAutonomy: Partial<Record<TriggerKind, AutonomyLevel>>;
  minAuthorTrust: Partial<Record<TriggerKind, AuthorTrust>>;
  /**
   * Per kind, the trust below which an admitted run is narrowed rather than
   * run at full scope (A-R10-01). An absent entry is the floor, so nothing
   * admitted under it is narrowed by trust; absent from a document, it is empty.
   */
  narrowBelow: Partial<Record<TriggerKind, AuthorTrust>>;
  maxTriggerDepth: number;
  /** Candidates recorded, across non-human kinds, in a sliding window; a person's own runs do not count (D-R22-07). */
  budgetPerWindow: { runs: number; windowMs: number };
  /**
   * The templates a person's own run may name (A-R16-01). Absent or empty,
   * a person's run names none, and one that does is refused (I4). A run
   * admitted from a candidate takes the candidate's template, listed or not.
   */
  runTemplates?: RunTemplateId[];
  /** Each a grant: a delivery for an id not here is refused before its body is read (D-A-TF-05). */
  subscriptions?: TriggerSubscription[];
  /** Daily firings of the `scheduled` kind (D-A-TF-08). */
  schedules?: TriggerSchedule[];
  /** How old a delivery's own signed timestamp may be; at most seven days (D-R22-02). */
  maxDeliveryAgeMs?: number;
  /** How long a recorded candidate may wait to be admitted, on the runtime's clock; at most thirty days (D-R22-04). */
  candidateExpiryMs?: number;
  /**
   * What the `nightly-security` job runs (A-R13a-06, D-A-NR-04). Required
   * while a schedule names that template. Policy selects; code pins: no
   * image is named here, so no edit to this block can run an unpinned one.
   */
  nightly?: NightlyPolicy;
  /**
   * How long a merged change is watched (R8a, D-A-OB-03, D-R8a-05).
   * Required while a subscription's template or a schedule names
   * `observe-signal` or `observe-history`; no window is implied (I5).
   */
  observe?: ObservePolicy;
  /**
   * What the `learn-proposals` job reads (R11, A-R11-02). Required while a
   * schedule names that template; no window and no sample are implied (I5).
   */
  learning?: LearningPolicy;
}

/**
 * The learning loop's reach (R11): `windowMs` is how far back from a firing
 * the runs admitted are read, at most 90 days, and `leastSample` the fewest
 * runs a proposal may rest on, never below the floor in code
 * (`LEARNING_LEAST_SAMPLE_FLOOR`). A policy may raise the floor and never
 * lower it.
 */
export interface LearningPolicy {
  windowMs: number;
  leastSample: number;
}

/** The observation window: milliseconds from a change's merge to the close of its window, at most 90 days. */
export interface ObservePolicy {
  windowMs: number;
}

/**
 * The nightly sweep's selection (D-A-NR-08). `scanners` names R17's
 * scanners, each kind at most once, with the rules each runs: the secret
 * scan may defer to the image's own with `null`, and static analysis, which
 * has none of its own, must pin some. `advisoryHost` is the one host the
 * dependency audit's sandbox may reach, from a closed list in code.
 */
export interface NightlyPolicy {
  scanners: NightlyScanner[];
  advisoryHost: string;
}

export type NightlyScanner =
  | { kind: 'secret-scan'; config: string | null }
  | { kind: 'static-analysis'; config: string };

/**
 * One subscription: a grant naming where deliveries come from and the
 * secret that verifies them, never the secret (D-A-TF-05). `secret` is the
 * name of a host environment variable, prefixed `FACTORY_WEBHOOK_`; the host
 * resolves it and no sandbox spec can name it.
 */
export interface TriggerSubscription {
  id: string;
  kind: TriggerKind;
  /**
   * Who sends the deliveries, and so whose signature scheme verifies them (A-R33-04). A `chat` subscription's
   * source is `slack` and a `slack` subscription's kind is `chat`; every other kind's is `github`. The scheme is
   * chosen by this, never by which header a request carries.
   */
  source: 'github' | 'slack';
  transport: 'signed-webhook';
  secret: string;
  /** The highest trust a delivery's author association can reach here (D-A-TF-07). */
  trustCeiling: AuthorTrust;
  /** For an `issue` subscription, the labels an event may carry through; every other label is not extracted. */
  labels: string[];
  /**
   * For a `deploy-status` subscription, the environments whose deployments it lets through, at least one; an event
   * for any other environment is ignored. Empty on every other kind. Absent from a policy file, it is empty (A-R30-04).
   */
  environments: string[];
  /**
   * For a `deploy-status` subscription, who may report a deployment's result here, at least one: `app:<slug>` or
   * `user:<login>`, as the signed body names the status's creator; a status from any other is ignored. Never
   * `app:github-actions`, which every workflow posts as. Empty on every other kind. Absent from a policy file, it is
   * empty (R111). A listed producer is only as independent of the change as its credentials: one whose token or
   * private key a repository workflow can read is one the change can post as, and nothing signed tells the two apart.
   */
  producers: string[];
  /**
   * For a `chat` subscription, what it grants, and required there; null on every other kind, and absent from a
   * policy file there it is null (A-R33-04).
   */
  chat: ChatGrant | null;
}

/**
 * What a `chat` subscription lets through (R33). `workspace` is the one workspace whose deliveries it records;
 * one from any other is refused. `channels`, at least one, are where a mention is read; a mention anywhere else
 * is ignored. `authors` gives each listed user, by the platform's id, a trust, capped by the subscription's
 * ceiling; a user it does not list is `anonymous`. `post` is null, or the name of a host variable starting
 * `FACTORY_CHAT_TOKEN_` that holds the token the runtime posts into a candidate's thread with.
 */
export interface ChatGrant {
  workspace: string;
  channels: string[];
  authors: ChatAuthor[];
  post: string | null;
}

/** One user a chat grant trusts, by the platform's id for them. */
export interface ChatAuthor {
  user: string;
  trust: AuthorTrust;
}

/** One daily firing at a UTC time, `HH:MM`, of a registered template (D-A-TF-08). */
export interface TriggerSchedule {
  id: string;
  template: TemplateId;
  at: string;
}

/**
 * What a human authors: the shape parsed from policy.yaml. `approvals` and
 * `stationCaps` are sparse, so a file need not enumerate every station and
 * level. The engine never consumes this shape directly; it becomes a Policy
 * only through PolicyEngine.resolvePolicy, which decides what every omitted
 * key means.
 */
/**
 * The grant a run needs to draft its task graph at `plan` (A-R5a-02): the
 * most build tasks a drafted graph may hold, and the roles a planner may seat
 * them under. A planner choosing a task's role is choosing its tools, egress
 * and budget, so the set it chooses from is a person's edit here and never
 * the request's or the planner's (I4). Admission approves the worst case of
 * this bound, and no drafted graph may exceed it (I5).
 */
export interface PlanningGrant {
  maxBuildTasks: number;
  roles: RoleId[];
}

/**
 * What the runtime writes into each check it builds from a test draft
 * (A-R60-01): the check's timeout, and the cases a drafted property check
 * runs. A person's edit here, never the drafter's and never a constant of
 * the runtime's, so a slow suite has a recourse (I4).
 */
export interface DraftedChecksGrant {
  timeoutMs: number;
  propertyRuns: number;
}

/**
 * The review panel (A-R31-02): one declared model family for each seat at
 * `review`, seat one first. The host names the driver that fills each seat;
 * the policy never selects one, and admission refuses a run whose seats
 * cannot be filled as named (I4, I5). A family is compared as written,
 * never read from a model's name (I6).
 */
export interface ReviewPanelGrant {
  families: ModelFamily[];
  /**
   * How many of the panel's seats, seat one first, review a change no risk
   * class touches: from 1 to the number of families (A-R73-02). Absent in a
   * document, every seat, as before R73; always present once resolved.
   */
  seats?: number;
}

/** The panel once resolved: its default seat count is always present (A-R73-02). */
export interface ResolvedReviewPanel {
  families: ModelFamily[];
  seats: number;
}

/** A risk class's name: lower-case letters, digits and hyphens, as a sensitive class's (A-R73-02). */
export type RiskClassName = string;

/**
 * A risk class (A-R73-02): paths, and the least review a change touching any
 * of them gets. It fixes one or more of the three, and each can only raise
 * the depth: `reviewTier` is a floor under the review seats' tier,
 * `reviewSeats` is at least the panel's default and at most its families,
 * and `approval` has the one value `human-required`. No model has a say in
 * which class a change touches: the runtime reads the accepted diff's paths
 * and nothing else (I2).
 */
export interface RiskClass {
  paths: string[];
  reviewTier?: ModelTier;
  reviewSeats?: number;
  approval?: 'human-required';
}

/**
 * A person's read-only view of a run's change, served by the change itself
 * (A-R32-02). At a gate the runtime starts `serve`, exactly as written and
 * with no shell, in a sandbox over the run's accepted tree, and a view reaches
 * `port` on that sandbox's loopback and nothing else. `readyWithinMs` is how
 * long the port has to accept a connection, at most five minutes, and
 * `maxOpenMs` the longest the sandbox lives, at most one hour and longer than
 * `readyWithinMs`. A person's edit here: no agent and no request names the
 * command or the port (I4).
 */
export interface PreviewGrant {
  serve: [string, ...string[]];
  port: number;
  readyWithinMs: number;
  maxOpenMs: number;
}

export interface PolicyDocument {
  globalCap: AutonomyLevel;                                    // ships as 2
  stationCaps: Partial<Record<StationId, AutonomyLevel>>;
  approvals: Partial<Record<ApprovalKey, ApprovalOutcome>>;
  roles: Record<RoleId, CapabilityScope>;
  protectedPaths: string[];           // in-repo but escalating: CI, test config, package scripts
  /** Globs by class, of paths left out of every tree a model is handed unless its role is granted the class (A-R10-01). Empty when absent. */
  sensitivePaths: Record<SensitiveClass, string[]>;
  triggers: TriggerPolicy;
  concurrency: { maxParallelTasks: number; maxConflictRetries: number };
  /**
   * The registries the runtime's dependency install may reach (A-R34-01),
   * each one host. The install's sandbox alone has this egress; no check's
   * or role's does. Absent or empty, no install runs, and a tree that
   * declares dependencies is refused (I4).
   */
  installRegistries?: string[];
  /**
   * Whether every authorization rule a spec's security part names needs a
   * required property check naming it in `deniesRule`, as well as the
   * denial check every rule needs today (R25, D-R25-05). Absent, false: a
   * property requirement is policy's to set, and nothing sets it by default.
   */
  propertyPerAuthorizationRule?: boolean;
  /**
   * Absent or null, no run may draft its task graph (A-R5a-02, I4). Null is
   * the resolved form's spelling of absent, accepted here so a resolved
   * policy read back from a record validates as the document it came from.
   */
  planning?: PlanningGrant | null;
  /**
   * Absent or null, no run may draft its acceptance tests: admission refuses
   * it, naming this field (A-R60-01, I5). Null is the resolved form's
   * spelling of absent, as for `planning`.
   */
  draftedChecks?: DraftedChecksGrant | null;
  /**
   * Absent or null, `review` seats one reviewer, as before R31. Null is the
   * resolved form's spelling of absent, as for `planning` (A-R31-02).
   */
  reviewPanel?: ReviewPanelGrant | null;
  /**
   * Classes of paths, each fixing the least review a change that touches it
   * gets (A-R73-02). Absent, no class, and every change is reviewed as
   * before R73. A class can add depth and never remove any (I5).
   */
  riskClasses?: Record<RiskClassName, RiskClass>;
  /**
   * Absent or null, no run may be previewed: opening a view is refused,
   * naming this field (A-R32-02, I4). Null is the resolved form's spelling of
   * absent, as for `planning`.
   */
  preview?: PreviewGrant | null;
}

/**
 * The resolved form the engine consumes. `approvals` is total: all forty
 * station:level keys are present, so a gate lookup can never miss and nothing
 * downstream has a default to apply.
 *
 * This resolved Policy, not the PolicyDocument it came from, is what is
 * hashed into the Vault (VaultRefKind 'policy'). An auditor reads the
 * effective table, never a config file plus a defaulting rule.
 */
export interface Policy {
  globalCap: AutonomyLevel;                                    // ships as 2
  stationCaps: Partial<Record<StationId, AutonomyLevel>>;
  approvals: Record<ApprovalKey, ApprovalOutcome>;
  roles: Record<RoleId, CapabilityScope>;
  protectedPaths: string[];           // in-repo but escalating: CI, test config, package scripts
  /** Globs by class, of paths left out of every tree a model is handed unless its role is granted the class (A-R10-01). Empty when absent. */
  sensitivePaths: Record<SensitiveClass, string[]>;
  triggers: TriggerPolicy;
  concurrency: { maxParallelTasks: number; maxConflictRetries: number };
  /** The registries the runtime's dependency install may reach; empty unless granted (A-R34-01, I4). */
  installRegistries: string[];
  /** Whether each authorization rule needs a required property check naming it, beside its denial check; false unless set (R25). */
  propertyPerAuthorizationRule: boolean;
  /** What a drafted task graph is bound by, or null where policy grants no planning; never undefined (A-R5a-02). */
  planning: PlanningGrant | null;
  /** What a drafted check is built with, or null where policy sets none; never undefined (A-R60-01). */
  draftedChecks: DraftedChecksGrant | null;
  /** The families of the review panel's seats and its default seat count, or null where policy names none; never undefined (A-R31-02, A-R73-02). */
  reviewPanel: ResolvedReviewPanel | null;
  /** The risk classes, by name, empty where the document names none; never undefined (A-R73-02). */
  riskClasses: Record<RiskClassName, RiskClass>;
  /** What a person's view of a run's change is served by, or null where policy grants none; never undefined (A-R32-02). */
  preview: PreviewGrant | null;
}

export interface PolicyRefusal {
  ok: false;
  reason: 'exceeds-cap' | 'station-forbidden' | 'capability-missing';
  detail: string;
}

export type PolicyResolution =
  | { ok: true; level: AutonomyLevel }
  | PolicyRefusal;

export type CapabilityResolution =
  | { ok: true; scope: CapabilityScope }
  | PolicyRefusal;

/**
 * The policy engine. An interface rather than ambient function declarations so
 * the contract has no runtime exports that resolve to undefined before an
 * implementation exists.
 *
 * I5: over-request is refused, never silently downgraded. A request above the
 * station cap or the global cap is a PolicyRefusal, never a lower level.
 */
export interface PolicyEngine {
  /**
   * Runs once at load. Every approval the document leaves unspecified resolves
   * to 'human-required', never 'auto': an unconfigured policy is safe, not
   * broken. The Policy this returns is what the runtime hashes into the Vault
   * and what every other method here takes; the document is never the policy
   * of record.
   */
  resolvePolicy(doc: PolicyDocument): Policy;
  resolveAutonomy(
    requested: AutonomyLevel, station: StationId, role: RoleId, policy: Policy
  ): PolicyResolution;
  resolveCapabilities(role: RoleId, station: StationId, policy: Policy): CapabilityResolution;
}
