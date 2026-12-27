/**
 * StubVault: the Vault contract over an in-memory store. Nothing is relaxed:
 * there is no generic write, locks are real SHA-256 over file bytes, an
 * unknown ref or run throws, and run state is guarded by ifVersion. What is
 * missing is persistence and the mount-layer enforcement of I1, and `unsafe`
 * says so. The store is a Map that dies with the process. P1 replaces this
 * file.
 */
import { findingKeyOf, findingOutcomeProblem, harnessImageProblem, learningProblem, proposalDismissalProblem, repoInstructionsProblem, reviewFindingsProblem, reviewPanelProblem, seatBeforeR9 } from '../local/vault.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { CandidateId, RunId, RunState, StationId, TaskId, TaskResult, VaultRef } from '@olympus-ai/core';
import { chatPostKey, chatPostProblem, intakeId, intakeProblem } from '../intake.js';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import type {
  AdmissionRecord, BaseRunRecord, CandidateRecord, ChatPostEntry, ChatPostRecord, ChatPostResult, CountedRefusalCause, CriticRecord, DraftLockRecord, DraftRecord, EnforcementDecision, EvidenceBundle, IntakeEntry, IntegrationRecord, IntentRecord, NightlyEntry, NightlyRecord, RefusedDeliveryCount, StoredObject, TriggerDecision,
  LockEntry, LockManifest, LockVerdict, NoRunState, ObservationEntry, ObservationRecord, RubricRecord, UsageRecord, Vault, DismissalCause, FindingOutcomeEntry, FindingOutcomeRecord, ReviewFindingsRecord, ReviewPanelRecord,
  ProposalDismissalEntry, ProposalDismissalRecord,
} from '../types.js';
import { CHAT_POST_FAILURES, DISMISSAL_CAUSES } from '../types.js';

/** Reported as `actual` for a locked path that no longer exists: a deleted artifact is a mismatch, not an empty file. */
const MISSING = 'missing';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function refKey(ref: VaultRef): string {
  return `${ref.runId}/${ref.kind}/${ref.hash}`;
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

export class StubVault implements Vault {
  /**
   * Read structurally by the entry point in @olympus-ai/api, which this
   * package cannot import; the conformance fixture I5.stubs-declare-unsafe
   * pins the shape.
   */
  readonly unsafe: { readonly component: 'StubVault'; readonly cannotEnforce: readonly string[] } = {
    component: 'StubVault',
    cannotEnforce: [
      'persistence: the store is process memory, and everything in it is lost with the process',
      "I1 at the mount layer: nothing prevents a process on the host from reaching this memory; the guarantee is the sandbox's, and the sandbox is also a stub",
    ],
  };

  private readonly root: (runId: RunId) => string;
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly locks = new Map<RunId, LockManifest>();
  private readonly states = new Map<RunId, RunState>();
  private readonly decisions = new Map<RunId, VaultRef[]>();
  private readonly integration = new Map<RunId, VaultRef[]>();
  private readonly usage = new Map<RunId, VaultRef[]>();
  private readonly evidence = new Map<RunId, VaultRef[]>();
  private readonly violations = new Map<RunId, VaultRef[]>();
  private readonly admissions = new Map<RunId, VaultRef>();
  private readonly admitted = new Set<RunId>();
  private readonly baseRuns = new Map<string, VaultRef>();
  private readonly draftLocks = new Map<string, string>();
  /** Every run any record was written for, so `listRuns` names a run refused at admission too (A-R2-02). */
  private readonly runs = new Set<RunId>();
  /** Trigger decisions by id, kept beside the runs (D-R22-03). */
  private readonly intake = new Map<CandidateId, IntakeEntry>();
  private readonly refusedCounts = new Map<string, Partial<Record<CountedRefusalCause, number>>>();
  private readonly chatPosts = new Map<string, { record: ChatPostRecord; result: ChatPostResult | null }>();
  private readonly nightly = new Map<string, Uint8Array>();
  private readonly observations = new Map<string, Uint8Array>();
  private readonly reviewFindings = new Map<RunId, VaultRef[]>();
  private readonly reviewPanels = new Map<string, { hash: string; text: string }>();
  private readonly findingOutcomes = new Map<string, Uint8Array>();
  private readonly proposalDismissals = new Map<string, Uint8Array>();

  /**
   * `root` is what locked paths resolve against: one tree for every run, or
   * each run's own, as the local Vault takes it (R63).
   */
  constructor(root: string | ((runId: RunId) => string)) {
    this.root = typeof root === 'string' ? () => root : root;
  }

  read(ref: VaultRef): Promise<Uint8Array> {
    const bytes = this.blobs.get(refKey(ref));
    if (bytes === undefined) return Promise.reject(new Error(`StubVault: no ${ref.kind} ${ref.hash} for run ${ref.runId}`));
    return Promise.resolve(new Uint8Array(bytes));
  }

  /**
   * Adds to the run's manifest and refuses an already-locked path, as the
   * local Vault does (D-P1-05). The skeleton replaced the manifest instead,
   * which went unnoticed while its line locked once; a line that locks at
   * `spec`, `test-design`, and `plan` would drop the spec from verification at
   * the second lock (D-P4-05).
   */
  async lock(runId: RunId, paths: string[], by: StationId): Promise<LockManifest> {
    if (paths.length === 0) {
      throw new Error(`StubVault: refusing to lock nothing for run ${runId}; an empty manifest would verify as intact`);
    }
    const existing = this.locks.get(runId)?.entries ?? [];
    const already = paths.filter((path) => existing.some((entry) => entry.path === path));
    if (already.length > 0) {
      throw new Error(`StubVault: refusing to lock ${already.join(', ')} again for run ${runId}; an artifact is fixed from its first lock`);
    }
    const lockedAt = new Date().toISOString();
    const entries: LockEntry[] = [...existing];
    for (const path of paths) {
      const hash = await this.hashFile(runId, path);
      if (hash === undefined) throw new Error(`StubVault: cannot lock ${path} for run ${runId}: no such file under ${this.root(runId)}`);
      entries.push({ path, sha256: hash, lockedAt, lockedBy: by });
    }
    const manifest: LockManifest = { runId, entries };
    this.locks.set(runId, manifest);
    this.runs.add(runId);
    return structuredClone(manifest);
  }

  async verifyLocks(runId: RunId): Promise<LockVerdict> {
    const manifest = this.locks.get(runId);
    if (manifest === undefined) throw new Error(`StubVault: nothing is locked for run ${runId}; refusing to report intact`);
    const tampered: Array<{ path: string; expected: string; actual: string }> = [];
    for (const entry of manifest.entries) {
      const actual = (await this.hashFile(runId, entry.path)) ?? MISSING;
      if (actual !== entry.sha256) tampered.push({ path: entry.path, expected: entry.sha256, actual });
    }
    return tampered.length === 0 ? { ok: true } : { ok: false, tampered };
  }

  writeEvidence(b: EvidenceBundle): Promise<VaultRef> {
    // As the filesystem Vault refuses it: a bundle names the image its build call ran in (A-R53-01).
    const image = harnessImageProblem((b as { harnessImage?: unknown }).harnessImage);
    if (image !== undefined) return Promise.reject(new Error(`StubVault: refusing an evidence bundle: ${image}`));
    const ref = this.store(b.runId, 'evidence', b);
    // Every write is listed, a repeat of the same bytes included: each is an attempt (R41 review, gemini-2).
    const refs = this.evidence.get(b.runId) ?? [];
    refs.push(ref);
    this.evidence.set(b.runId, refs);
    return Promise.resolve(ref);
  }

  /** In the order written, referenced by run state or not (A-R41-01). */
  readEvidence(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.evidence.get(runId) ?? [])]);
  }

  recordViolation(v: IntegrityViolation): Promise<VaultRef> {
    const ref = this.store(v.runId, 'violation', v);
    const refs = this.violations.get(v.runId) ?? [];
    if (!refs.some((r) => r.hash === ref.hash)) refs.push(ref);
    this.violations.set(v.runId, refs);
    return Promise.resolve(ref);
  }

  /** Sorted by hash, as the filesystem Vault lists them (A-R41-01). */
  readViolations(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.violations.get(runId) ?? [])].sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0)));
  }

  readAdmission(runId: RunId): Promise<VaultRef | null> {
    return Promise.resolve(this.admissions.get(runId) ?? null);
  }

  recordAdmission(a: AdmissionRecord): Promise<VaultRef> {
    const runId = a.run.id;
    if (typeof (a.stack as unknown) !== 'string' || a.stack === '') {
      return Promise.reject(new Error(`StubVault: the admission record of run ${runId} names no stack; nothing was stored`));
    }
    // The roles a run's seats run under cannot be supplied later (D-A-RC-01).
    if (!Array.isArray(a.roles)) {
      return Promise.reject(new Error(`StubVault: the admission record of run ${runId} does not pin its roles; nothing was stored`));
    }
    const instructions = repoInstructionsProblem(a.repoInstructions);
    if (instructions !== undefined) return Promise.reject(new Error(`StubVault: the admission record of run ${runId}: ${instructions}; nothing was stored`));
    if (this.admitted.has(runId)) {
      return Promise.reject(new Error(`StubVault: run ${runId} already has an admission record; nothing was stored`));
    }
    this.admitted.add(runId);
    const ref = this.store(runId, 'admission', a);
    this.admissions.set(runId, ref);
    return Promise.resolve(ref);
  }

  recordTaskResult(runId: RunId, r: TaskResult): Promise<VaultRef> {
    return Promise.resolve(this.store(runId, 'task-result', r));
  }

  recordUsage(r: UsageRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error("StubVault: a usage record is collected by the runtime, or it is not recorded"));
    // As the filesystem Vault refuses it: timing is a start, and an end or null, never null, {}, or a list (codex-7).
    const timing: unknown = r.timing;
    if (timing === null || typeof timing !== 'object' || Array.isArray(timing) || typeof (timing as { startedAt?: unknown }).startedAt !== 'string' || !('endedAt' in timing)) {
      return Promise.reject(new Error('StubVault: a usage record carries the times the runtime stamped on the call (A-R12-01)'));
    }
    // As the filesystem Vault refuses it: the line never writes a call with no driver (A-R9-01).
    if (typeof r.driver !== 'string' || r.driver === '') return Promise.reject(new Error('StubVault: a usage record names the driver the call was made through (A-R9-01)'));
    // As the filesystem Vault refuses it: a call names the image it ran in, never `not-recorded` (A-R53-01).
    const image = harnessImageProblem((r as { harnessImage?: unknown }).harnessImage);
    if (image !== undefined) return Promise.reject(new Error(`StubVault: refusing a usage record: ${image}`));
    const ref = this.store(r.runId, 'usage', r);
    const refs = this.usage.get(r.runId) ?? [];
    if (!refs.some((u) => u.hash === ref.hash)) refs.push(ref);
    this.usage.set(r.runId, refs);
    return Promise.resolve(ref);
  }

  readUsage(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.usage.get(runId) ?? [])]);
  }

  recordDecision(d: EnforcementDecision): Promise<VaultRef> {
    if ((d.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: an enforcement decision is collected by the runtime, or it is not recorded'));
    const ref = this.store(d.runId, 'decision', d);
    const refs = this.decisions.get(d.runId) ?? [];
    if (!refs.some((r) => r.hash === ref.hash)) refs.push(ref);
    this.decisions.set(d.runId, refs);
    return Promise.resolve(ref);
  }

  readDecisions(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.decisions.get(runId) ?? [])]);
  }

  recordIntegration(r: IntegrationRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: an integration record is collected by the runtime, or it is not recorded'));
    const ref = this.store(r.runId, 'integration', r);
    const refs = this.integration.get(r.runId) ?? [];
    if (!refs.some((i) => i.hash === ref.hash)) refs.push(ref);
    this.integration.set(r.runId, refs);
    return Promise.resolve(ref);
  }

  readIntegration(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.integration.get(runId) ?? [])]);
  }

  recordBaseRun(r: BaseRunRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a base record is collected by the runtime, or it is not recorded'));
    const key = `${r.runId}\0${r.draft ?? ''}`;
    if (this.baseRuns.has(key)) return Promise.reject(new Error(`StubVault: run ${r.runId} already has a base record for this draft; nothing was stored`));
    const ref = this.store(r.runId, 'base-run', r);
    this.baseRuns.set(key, ref);
    return Promise.resolve(ref);
  }

  readBaseRun(runId: RunId, draft: string | null): Promise<VaultRef | null> {
    return Promise.resolve(this.baseRuns.get(`${runId}\0${draft ?? ''}`) ?? null);
  }

  recordIntent(r: IntentRecord): Promise<VaultRef> {
    if ((r.from as string) !== 'principal' || (r.collectedBy as string) !== 'runtime') return Promise.reject(new Error("StubVault: an intent comes from the principal's channel, collected by the runtime"));
    if ('template' in r && ![r.steps, r.actual, r.expected].every((p) => typeof p === 'string' && p.trim() !== '')) return Promise.reject(new Error('StubVault: a bug-fix intent carries all three parts'));
    return Promise.resolve(this.store(r.runId, 'intent', r));
  }

  recordRubric(r: RubricRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a rubric is collected by the runtime, or it is not recorded'));
    return Promise.resolve(this.store(r.runId, 'rubric', r));
  }

  recordDraft(r: DraftRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a draft is collected by the runtime, or it is not recorded'));
    return Promise.resolve(this.store(r.runId, 'draft', r));
  }

  recordCriticResult(r: CriticRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a critic result is collected by the runtime, or it is not recorded'));
    return Promise.resolve(this.store(r.runId, 'critic-result', r));
  }

  recordReviewFindings(r: ReviewFindingsRecord): Promise<VaultRef> {
    const problem = reviewFindingsProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`StubVault: refusing a review findings record: ${problem}`));
    const ref = this.store(r.runId, 'review-findings', r);
    const refs = this.reviewFindings.get(r.runId) ?? [];
    if (!refs.some((x) => x.hash === ref.hash)) refs.push(ref);
    this.reviewFindings.set(r.runId, refs);
    return Promise.resolve(ref);
  }

  readReviewFindings(runId: RunId): Promise<readonly VaultRef[]> {
    return Promise.resolve([...(this.reviewFindings.get(runId) ?? [])]);
  }

  /** Held to its seats' records as the local store holds it, once per run and review task (A-R31-04). */
  async recordReviewPanel(r: ReviewPanelRecord): Promise<string> {
    const sources: unknown[] = [];
    const seats: readonly unknown[] = (r.seats as unknown) instanceof Array ? r.seats : [];
    for (const seat of seats) {
      const ref = typeof seat === 'object' && seat !== null && 'findings' in seat ? seat.findings as VaultRef : null;
      const bytes = ref?.runId === r.runId && ref.kind === 'review-findings' ? await this.read(ref).catch(() => null) : null;
      sources.push(bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes)) as unknown);
    }
    const problem = reviewPanelProblem(r, sources);
    if (problem !== undefined) throw new Error(`StubVault: refusing a review panel record: ${problem}`);
    const text = JSON.stringify(r);
    const hash = createHash('sha256').update(text, 'utf8').digest('hex');
    const key = `${r.runId}\0${r.taskId}`;
    const held = this.reviewPanels.get(key);
    if (held !== undefined && held.hash !== hash) throw new Error(`StubVault: run ${r.runId} already holds another panel record for review task ${r.taskId}`);
    this.reviewPanels.set(key, { hash, text });
    return hash;
  }

  readReviewPanel(runId: RunId, taskId: TaskId): Promise<ReviewPanelRecord | null> {
    const held = this.reviewPanels.get(`${runId}\0${taskId}`);
    return Promise.resolve(held === undefined ? null : (JSON.parse(held.text) as ReviewPanelRecord));
  }

  recordDraftLock(r: DraftLockRecord): Promise<VaultRef> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a draft lock is collected by the runtime, or it is not recorded'));
    const key = `${r.runId}\0${r.station}`;
    // The same record again is the lock already taken, as a resume asks for it (A-R19-11).
    const record = JSON.stringify(r);
    const held = this.draftLocks.get(key);
    if (held !== undefined && held !== record) return Promise.reject(new Error(`StubVault: run ${r.runId} already locked another draft at ${r.station}; nothing was stored`));
    this.draftLocks.set(key, record);
    return Promise.resolve(this.store(r.runId, 'draft-lock', r));
  }

  readLocks(runId: RunId): Promise<LockManifest | null> {
    const manifest = this.locks.get(runId);
    return Promise.resolve(manifest === undefined ? null : structuredClone(manifest));
  }


  recordTriggerDecision(d: TriggerDecision, candidate: CandidateRecord | null): Promise<boolean> {
    const problem = intakeProblem(d, candidate);
    if (problem !== undefined) return Promise.reject(new Error(`StubVault: ${problem}`));
    const id = intakeId(d.source, d.key);
    if (this.intake.has(id)) return Promise.resolve(false);
    const bytes = new TextEncoder().encode(JSON.stringify({ decision: d, candidate }));
    this.intake.set(id, { decision: structuredClone(d), candidate: structuredClone(candidate), sha256: sha256(bytes), admittedAs: null, expiredAt: null, dismissed: null });
    return Promise.resolve(true);
  }


  hasTriggerDecision(source: string, key: string): Promise<boolean> {
    return Promise.resolve(this.intake.has(intakeId(source, key)));
  }
  readTriggerDecisions(): Promise<readonly IntakeEntry[]> {
    return Promise.resolve(
      [...this.intake.values()]
        .map((entry) => structuredClone(entry))
        .sort((a, b) => (a.decision.source === b.decision.source ? a.decision.key.localeCompare(b.decision.key) : a.decision.source.localeCompare(b.decision.source))),
    );
  }

  readCandidate(id: CandidateId): Promise<IntakeEntry | null> {
    const entry = this.intake.get(id);
    return Promise.resolve(entry?.candidate == null ? null : structuredClone(entry));
  }

  markCandidateAdmitted(id: CandidateId, runId: RunId): Promise<boolean> {
    const entry = this.intake.get(id);
    if (entry?.candidate == null) return Promise.reject(new Error(`StubVault: no candidate ${id}`));
    if (entry.admittedAs !== null || entry.dismissed !== null) return Promise.resolve(false);
    this.intake.set(id, { ...entry, admittedAs: runId });
    return Promise.resolve(true);
  }

  dismissCandidate(id: CandidateId, cause: DismissalCause, at: string): Promise<boolean> {
    const entry = this.intake.get(id);
    if (entry?.candidate == null) return Promise.reject(new Error(`StubVault: no candidate ${id}`));
    if (!DISMISSAL_CAUSES.includes(cause)) return Promise.reject(new Error(`StubVault: '${cause}' is not a dismissal cause`));
    if (entry.admittedAs !== null || entry.dismissed !== null) return Promise.resolve(false);
    this.intake.set(id, { ...entry, dismissed: { cause, at } });
    return Promise.resolve(true);
  }

  markCandidateExpired(id: CandidateId, at: string): Promise<void> {
    const entry = this.intake.get(id);
    if (entry?.candidate == null) return Promise.reject(new Error(`StubVault: no candidate ${id}`));
    if (entry.expiredAt === null) this.intake.set(id, { ...entry, expiredAt: at });
    return Promise.resolve();
  }

  countRefusedDelivery(bucket: string, hour: string, cause: CountedRefusalCause): Promise<void> {
    const key = `${hour}\0${bucket}`;
    const counts = this.refusedCounts.get(key) ?? {};
    this.refusedCounts.set(key, { ...counts, [cause]: (counts[cause] ?? 0) + 1 });
    return Promise.resolve();
  }

  recordNightly(r: NightlyRecord): Promise<string> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: a nightly record is collected by the runtime'));
    const learning = learningProblem((r as { learning?: unknown }).learning);
    if (learning !== undefined) return Promise.reject(new Error(`StubVault: refusing a nightly record: ${learning}`));
    const bytes = new TextEncoder().encode(JSON.stringify(r));
    const hash = sha256(bytes);
    if (!this.nightly.has(hash)) this.nightly.set(hash, bytes);
    return Promise.resolve(hash);
  }

  recordObservation(r: ObservationRecord): Promise<string> {
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error('StubVault: an observation is collected by the runtime'));
    const bytes = new TextEncoder().encode(JSON.stringify(r));
    const hash = sha256(bytes);
    if (!this.observations.has(hash)) this.observations.set(hash, bytes);
    return Promise.resolve(hash);
  }

  recordFindingOutcome(r: FindingOutcomeRecord): Promise<string | null> {
    const problem = findingOutcomeProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`StubVault: refusing a finding outcome: ${problem}`));
    const key = findingKeyOf(r.finding);
    if (this.findingOutcomes.has(key)) return Promise.resolve(null);
    const bytes = new TextEncoder().encode(JSON.stringify(r));
    this.findingOutcomes.set(key, bytes);
    return Promise.resolve(sha256(bytes));
  }

  readFindingOutcomes(): Promise<readonly FindingOutcomeEntry[]> {
    const out = [...this.findingOutcomes.values()].map((bytes) => ({ record: JSON.parse(new TextDecoder().decode(bytes)) as FindingOutcomeRecord, sha256: sha256(bytes) }));
    return Promise.resolve(out.sort((a, b) => a.record.at.localeCompare(b.record.at) || a.sha256.localeCompare(b.sha256)));
  }

  recordProposalDismissal(r: ProposalDismissalRecord): Promise<string | null> {
    const problem = proposalDismissalProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`StubVault: refusing a proposal dismissal: ${problem}`));
    if (this.proposalDismissals.has(r.proposal)) return Promise.resolve(null);
    const bytes = new TextEncoder().encode(JSON.stringify(r));
    this.proposalDismissals.set(r.proposal, bytes);
    return Promise.resolve(sha256(bytes));
  }

  readProposalDismissals(): Promise<readonly ProposalDismissalEntry[]> {
    const out = [...this.proposalDismissals.values()].map((bytes) => ({ record: JSON.parse(new TextDecoder().decode(bytes)) as ProposalDismissalRecord, sha256: sha256(bytes) }));
    return Promise.resolve(out.sort((a, b) => a.record.at.localeCompare(b.record.at) || a.sha256.localeCompare(b.sha256)));
  }

  readObservations(runId: RunId | null): Promise<readonly ObservationEntry[]> {
    const out = [...this.observations.entries()]
      .map(([hash, bytes]) => ({ record: JSON.parse(new TextDecoder().decode(bytes)) as ObservationRecord, sha256: hash }))
      .filter((e) => e.record.runId === runId);
    return Promise.resolve(out.sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt) || a.sha256.localeCompare(b.sha256)));
  }

  readNightly(): Promise<readonly NightlyEntry[]> {
    const out = [...this.nightly.entries()].map(([hash, bytes]) => ({ record: { review: null, observation: null, learning: null, ...(JSON.parse(new TextDecoder().decode(bytes)) as object) } as NightlyRecord, sha256: hash }));
    return Promise.resolve(out.sort((a, b) => a.record.date.localeCompare(b.record.date) || a.record.schedule.localeCompare(b.record.schedule) || a.sha256.localeCompare(b.sha256)));
  }

  /** The content-addressed objects and the nightly records. The stub keeps run state, locks, and intake as values, not bytes, so it yields none of them: it is `unsafe`. */
  async *listObjects(): AsyncIterable<StoredObject> {
    await Promise.resolve();
    for (const [key, bytes] of [...this.blobs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const [runId = '', kind = '', hash = ''] = key.split('/');
      yield { path: `runs/${runId}/objects/${kind}/${hash}.json`, runId: runId as RunId, named: 'content', bytes };
    }
    for (const [hash, bytes] of [...this.nightly.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      yield { path: `nightly/${hash}.json`, runId: null, named: 'content', bytes };
    }
    for (const [hash, bytes] of [...this.observations.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const runId = (JSON.parse(new TextDecoder().decode(bytes)) as ObservationRecord).runId;
      yield { path: runId === null ? `observations/${hash}.json` : `runs/${runId}/observations/${hash}.json`, runId, named: 'content', bytes };
    }
  }

  recordChatPost(r: ChatPostRecord): Promise<boolean> {
    const problem = chatPostProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`StubVault: ${problem}`));
    if (this.intake.get(r.candidate)?.candidate == null) return Promise.reject(new Error(`StubVault: no candidate ${r.candidate}`));
    const key = chatPostKey(r);
    if (this.chatPosts.has(key)) return Promise.resolve(false);
    this.chatPosts.set(key, { record: structuredClone(r), result: null });
    return Promise.resolve(true);
  }
  recordChatPostResult(r: ChatPostRecord, result: ChatPostResult): Promise<void> {
    const entry = this.chatPosts.get(chatPostKey(r));
    if (entry === undefined) return Promise.reject(new Error("StubVault: a chat post's result is written after its record"));
    if (entry.result !== null) return Promise.reject(new Error("StubVault: a chat post's result is written once"));
    if (result.outcome === 'failed' && !CHAT_POST_FAILURES.includes(result.cause)) return Promise.reject(new Error("StubVault: a chat post's failure is from the closed set"));
    entry.result = structuredClone(result);
    return Promise.resolve();
  }
  readChatPosts(): Promise<readonly ChatPostEntry[]> {
    return Promise.resolve([...this.chatPosts.values()].map((e) => structuredClone(e))
      .sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt) || a.record.candidate.localeCompare(b.record.candidate) || a.record.kind.localeCompare(b.record.kind)));
  }
  readRefusedDeliveryCounts(): Promise<readonly RefusedDeliveryCount[]> {
    return Promise.resolve(
      [...this.refusedCounts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, counts]) => {
        const [hour = '', bucket = ''] = key.split('\0');
        return { bucket, hour, counts: { ...counts } };
      }),
    );
  }
  listRuns(): Promise<readonly RunId[]> {
    return Promise.resolve([...this.runs].sort());
  }

  readRunState(runId: RunId): Promise<RunState> {
    const state = this.states.get(runId);
    if (state === undefined) return Promise.reject(Object.assign(new Error(`StubVault: no run state for ${runId}`), { code: 'no-run-state' as const, runId }) satisfies NoRunState);
    // As the filesystem Vault reads a state committed before R19: no drafts, and grants that name none;
    // and before R12: no station entries (A-R12-02).
    const read = structuredClone(state) as Omit<RunState, 'drafts' | 'approvals' | 'stations' | 'narrowed'> & { drafts?: RunState['drafts']; stations?: RunState['stations']; narrowed?: RunState['narrowed']; approvals: ReadonlyArray<Omit<RunState['approvals'][number], 'draft'> & { draft?: RunState['approvals'][number]['draft'] }> };
    // Only an absent history is a legacy one; a present one that is not a list is refused, as the filesystem Vault refuses it (codex-7).
    if (read.stations !== undefined && !Array.isArray(read.stations)) {
      return Promise.reject(new Error(`StubVault: run ${runId} holds station entries that are not a list`));
    }
    return Promise.resolve({ ...read, reviews: read.reviews.map((seat) => seatBeforeR9(seat) as RunState['reviews'][number]), drafts: read.drafts ?? {}, stations: read.stations ?? [], narrowed: read.narrowed ?? null, approvals: read.approvals.map((g) => ({ ...g, draft: g.draft ?? null })) });
  }

  /**
   * `ifVersion` is authoritative and `s.version` is ignored; the contract
   * leaves which of the two wins to P1 (docs/decisions.md, D-S1).
   */
  commitRunState(s: RunState, ifVersion: string): Promise<RunState> {
    const current = this.states.get(s.runId)?.version ?? '0';
    if (ifVersion !== current) {
      return Promise.reject(new Error(`StubVault: run ${s.runId} is at version ${current}, not ${ifVersion}; nothing stored`));
    }
    const stored = structuredClone({ ...s, version: String(Number(current) + 1) });
    this.states.set(s.runId, stored);
    this.runs.add(s.runId);
    return Promise.resolve(structuredClone(stored));
  }

  private store(
    runId: RunId,
    kind: 'evidence' | 'violation' | 'admission' | 'task-result' | 'usage' | 'decision' | 'integration' | 'base-run' | 'intent' | 'rubric' | 'draft' | 'critic-result' | 'draft-lock' | 'review-findings',
    record: EvidenceBundle | IntegrityViolation | AdmissionRecord | TaskResult | UsageRecord | EnforcementDecision | IntegrationRecord | BaseRunRecord
      | IntentRecord | RubricRecord | DraftRecord | CriticRecord | DraftLockRecord | ReviewFindingsRecord,
  ): VaultRef {
    const bytes = new TextEncoder().encode(JSON.stringify(record));
    const ref: VaultRef = { runId, kind, hash: sha256(bytes) };
    this.blobs.set(refKey(ref), bytes);
    this.runs.add(runId);
    return ref;
  }

  /** SHA-256 of the file's bytes under root, or undefined when there is no such file. */
  private async hashFile(runId: RunId, path: string): Promise<string | undefined> {
    try {
      return sha256(await readFile(resolve(this.root(runId), path)));
    } catch (error) {
      if (isMissingFile(error)) return undefined;
      throw error;
    }
  }
}
