/**
 * Delegating wrappers for the line tests. Each forwards every contract
 * method to the component it wraps and carries no `unsafe` declaration of
 * its own, so a test can observe or interfere with one call without
 * changing what the stub is. Test code only; nothing in src knows them.
 */
import type {
  CandidateId,
  CompiledRole,
  Driver,
  DriverCapabilities,
  DriverEvent,
  ModelIdentity,
  ModelTier,
  RunId,
  RunState,
  StationId,
  TaskId,
  TaskRequest,
  TaskResult,
  VaultRef,
} from '@olympus-ai/core';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import type { ExecOptions, ExecResult, SandboxCapabilities, SandboxHandle, SandboxProvider, SandboxSpec, Teardown } from '@olympus-ai/sandbox';
import type {
  AdmissionRecord, BaseRunRecord, CandidateRecord, ChatPostEntry, ChatPostRecord, ChatPostResult, CountedRefusalCause, CriticRecord, DismissalCause, DraftLockRecord, DraftRecord, EnforcementDecision, EvidenceBundle, IntakeEntry, IntegrationRecord, IntentRecord, LockManifest, LockVerdict, NightlyEntry, NightlyRecord, ObservationEntry, ObservationRecord, RefusedDeliveryCount, StoredObject, RubricRecord, TriggerDecision, UsageRecord, Vault, FindingOutcomeEntry, FindingOutcomeRecord, ReviewFindingsRecord, ReviewPanelRecord, ProposalDismissalEntry, ProposalDismissalRecord,
} from '@olympus-ai/vault';

export class DelegatingVault implements Vault {
  protected readonly inner: Vault;

  constructor(inner: Vault) {
    this.inner = inner;
  }

  read(ref: VaultRef): Promise<Uint8Array> {
    return this.inner.read(ref);
  }

  lock(runId: RunId, paths: string[], by: StationId): Promise<LockManifest> {
    return this.inner.lock(runId, paths, by);
  }

  verifyLocks(runId: RunId): Promise<LockVerdict> {
    return this.inner.verifyLocks(runId);
  }

  writeEvidence(b: EvidenceBundle): Promise<VaultRef> {
    return this.inner.writeEvidence(b);
  }

  recordViolation(v: IntegrityViolation): Promise<VaultRef> {
    return this.inner.recordViolation(v);
  }

  recordAdmission(a: AdmissionRecord): Promise<VaultRef> {
    return this.inner.recordAdmission(a);
  }

  recordTaskResult(runId: RunId, r: TaskResult): Promise<VaultRef> {
    return this.inner.recordTaskResult(runId, r);
  }

  recordUsage(r: UsageRecord): Promise<VaultRef> {
    return this.inner.recordUsage(r);
  }

  recordDecision(d: EnforcementDecision): Promise<VaultRef> {
    return this.inner.recordDecision(d);
  }

  readDecisions(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readDecisions(runId);
  }

  recordIntegration(r: IntegrationRecord): Promise<VaultRef> {
    return this.inner.recordIntegration(r);
  }

  readIntegration(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readIntegration(runId);
  }

  recordBaseRun(r: BaseRunRecord): Promise<VaultRef> {
    return this.inner.recordBaseRun(r);
  }

  readBaseRun(runId: RunId, draft: string | null): Promise<VaultRef | null> {
    return this.inner.readBaseRun(runId, draft);
  }

  recordIntent(r: IntentRecord): Promise<VaultRef> {
    return this.inner.recordIntent(r);
  }

  recordRubric(r: RubricRecord): Promise<VaultRef> {
    return this.inner.recordRubric(r);
  }

  recordDraft(r: DraftRecord): Promise<VaultRef> {
    return this.inner.recordDraft(r);
  }

  recordCriticResult(r: CriticRecord): Promise<VaultRef> {
    return this.inner.recordCriticResult(r);
  }

  recordDraftLock(r: DraftLockRecord): Promise<VaultRef> {
    return this.inner.recordDraftLock(r);
  }

  readLocks(runId: RunId): Promise<LockManifest | null> {
    return this.inner.readLocks(runId);
  }


  recordTriggerDecision(d: TriggerDecision, candidate: CandidateRecord | null): Promise<boolean> {
    return this.inner.recordTriggerDecision(d, candidate);
  }

  readTriggerDecisions(): Promise<readonly IntakeEntry[]> {
    return this.inner.readTriggerDecisions();
  }

  hasTriggerDecision(source: string, key: string): Promise<boolean> {
    return this.inner.hasTriggerDecision(source, key);
  }

  readCandidate(id: CandidateId): Promise<IntakeEntry | null> {
    return this.inner.readCandidate(id);
  }

  markCandidateAdmitted(id: CandidateId, runId: RunId): Promise<boolean> {
    return this.inner.markCandidateAdmitted(id, runId);
  }

  dismissCandidate(id: CandidateId, cause: DismissalCause, at: string): Promise<boolean> {
    return this.inner.dismissCandidate(id, cause, at);
  }

  markCandidateExpired(id: CandidateId, at: string): Promise<void> {
    return this.inner.markCandidateExpired(id, at);
  }

  countRefusedDelivery(bucket: string, hour: string, cause: CountedRefusalCause): Promise<void> {
    return this.inner.countRefusedDelivery(bucket, hour, cause);
  }

  readRefusedDeliveryCounts(): Promise<readonly RefusedDeliveryCount[]> {
    return this.inner.readRefusedDeliveryCounts();
  }

  recordChatPost(r: ChatPostRecord): Promise<boolean> {
    return this.inner.recordChatPost(r);
  }

  recordChatPostResult(r: ChatPostRecord, result: ChatPostResult): Promise<void> {
    return this.inner.recordChatPostResult(r, result);
  }

  readChatPosts(): Promise<readonly ChatPostEntry[]> {
    return this.inner.readChatPosts();
  }

  recordNightly(r: NightlyRecord): Promise<string> {
    return this.inner.recordNightly(r);
  }

  readNightly(): Promise<readonly NightlyEntry[]> {
    return this.inner.readNightly();
  }

  recordReviewFindings(r: ReviewFindingsRecord): Promise<VaultRef> {
    return this.inner.recordReviewFindings(r);
  }

  readReviewFindings(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readReviewFindings(runId);
  }

  recordReviewPanel(r: ReviewPanelRecord): Promise<string> {
    return this.inner.recordReviewPanel(r);
  }

  readReviewPanel(runId: RunId, taskId: TaskId): Promise<ReviewPanelRecord | null> {
    return this.inner.readReviewPanel(runId, taskId);
  }

  recordFindingOutcome(r: FindingOutcomeRecord): Promise<string | null> {
    return this.inner.recordFindingOutcome(r);
  }

  readFindingOutcomes(): Promise<readonly FindingOutcomeEntry[]> {
    return this.inner.readFindingOutcomes();
  }

  recordProposalDismissal(r: ProposalDismissalRecord): Promise<string | null> {
    return this.inner.recordProposalDismissal(r);
  }

  readProposalDismissals(): Promise<readonly ProposalDismissalEntry[]> {
    return this.inner.readProposalDismissals();
  }

  recordObservation(r: ObservationRecord): Promise<string> {
    return this.inner.recordObservation(r);
  }

  readObservations(runId: RunId | null): Promise<readonly ObservationEntry[]> {
    return this.inner.readObservations(runId);
  }

  listObjects(): AsyncIterable<StoredObject> {
    return this.inner.listObjects();
  }
  listRuns(): Promise<readonly RunId[]> {
    return this.inner.listRuns();
  }

  readUsage(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readUsage(runId);
  }

  readEvidence(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readEvidence(runId);
  }

  readAdmission(runId: RunId): Promise<VaultRef | null> {
    return this.inner.readAdmission(runId);
  }

  readViolations(runId: RunId): Promise<readonly VaultRef[]> {
    return this.inner.readViolations(runId);
  }

  readRunState(runId: RunId): Promise<RunState> {
    return this.inner.readRunState(runId);
  }

  commitRunState(s: RunState, ifVersion: string): Promise<RunState> {
    return this.inner.commitRunState(s, ifVersion);
  }
}

export class DelegatingSandbox implements SandboxProvider {
  readonly id: string;
  protected readonly inner: SandboxProvider;

  constructor(inner: SandboxProvider) {
    this.inner = inner;
    this.id = inner.id;
  }

  provision(spec: SandboxSpec): Promise<SandboxHandle> {
    return this.inner.provision(spec);
  }

  exec(h: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult> {
    return this.inner.exec(h, cmd, options);
  }

  destroy(h: SandboxHandle): Promise<Teardown> {
    return this.inner.destroy(h);
  }

  capabilities(): SandboxCapabilities {
    return this.inner.capabilities();
  }
}

export class DelegatingDriver implements Driver {
  readonly id: string;
  readonly contractVersion: string;
  protected readonly inner: Driver;

  constructor(inner: Driver) {
    this.inner = inner;
    this.id = inner.id;
    this.contractVersion = inner.contractVersion;
  }

  provenanceId(): string {
    return this.inner.provenanceId();
  }

  capabilities(): DriverCapabilities {
    return this.inner.capabilities();
  }

  declaredTools(): readonly string[] {
    return this.inner.declaredTools();
  }

  resolveModel(tier: ModelTier): ModelIdentity {
    return this.inner.resolveModel(tier);
  }

  relayRequest(tools: readonly string[]): ReturnType<Driver['relayRequest']> {
    return this.inner.relayRequest(tools);
  }

  runTask(req: TaskRequest): Promise<TaskResult> {
    return this.inner.runTask(req);
  }

  cancel(taskId: TaskId): Promise<void> {
    return this.inner.cancel(taskId);
  }

  emitArtifacts(roles: CompiledRole[], targetDir: string): Promise<void> {
    return this.inner.emitArtifacts(roles, targetDir);
  }

  on(kind: DriverEvent['kind'], handler: (e: DriverEvent) => void): void {
    this.inner.on(kind, handler);
  }
}
