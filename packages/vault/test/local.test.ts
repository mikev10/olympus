/**
 * LocalVault: the Vault contract over the local filesystem.
 *
 * The registry owns the invariant assertions — that a changed lock verifies as
 * tampered (I3), that a later lock preserves the earlier one (I3), that
 * concurrent commits leave one winner (I5), and that the prototype carries
 * only the nine named operations (I1). What is here is the rest of the
 * contract: durability, content addressing, the refusals, and the audit
 * property that an object file's own SHA-256 is its name. Substitution by
 * symlink or junction is `I3.locked-artifact-cannot-be-substituted` in the
 * registry, which is the suite CI runs with a verbose reporter, so its log
 * names the mechanism that ran on each platform.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_POLICY_DOCUMENT, StrictPolicyEngine, StubDriver, type ModelFamily, type RoleId, type RunId, type RunState, type TaskId } from '@olympus-ai/core';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ObservationRecord } from '../src/index.js';
import { draftDigest, isNoRunState, LocalVault, StubVault, type AdmissionRecord, type CallTiming, type CriticRecord, type HarnessImage, type DraftRecord, type EvidenceBundle, type FindingOutcomeRecord, type FindingRef, type LearningCoverage, type NightlyRecord, type ProposalDismissalRecord, type ReviewFindingsRecord } from '../src/index.js';

const runId = 'run-1' as RunId;
const taskId = 'task-1' as TaskId;
const SPEC = '# spec\n\nOne shippable capability.\n';


let base: string;
let store: string;
let artifacts: string;
let vault: LocalVault;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'p1-local-'));
  store = join(base, 'vault');
  artifacts = join(base, 'workspace');
  await mkdir(store, { recursive: true });
  await mkdir(artifacts, { recursive: true });
  vault = new LocalVault({ store, artifacts });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

/** A content ID as the engine names one (A-R53-01). */
const IMAGE = 'sha256:' + 'e'.repeat(64);

function bundle(): EvidenceBundle {
  return {
    runId,
    taskId,
    baseCommit: 'a'.repeat(40),
    baseTreeSha256: 'b'.repeat(64),
    baseRun: { runId, kind: 'base-run', hash: 'b'.repeat(64) },
    diff: [],
    diffSha256: 'c'.repeat(64),
    checks: [],
    unstarted: [],
    claim: { narrative: 'the task, as the model tells it', filesChanged: [] },
    claimEvidenceDiff: [],
  tamper: { assertionsWeakened: [], skipMarkersAdded: [], testsDeleted: [], snapshotsRegenerated: [], coverageDelta: null, changedLines: null, protectedPathsTouched: [], suppressionMarkersAdded: [] },
  notCarried: [],
  install: null,
    collectedBy: 'runtime',
    driverProvenanceId: 'local-vault-test@1.0.0',
    harnessImage: { id: IMAGE },
    attempt: 1,
    contractVersion: '1.0.0',
  };
}

function violation(): IntegrityViolation {
  return {
    runId,
    taskId,
    kind: 'lock-tamper',
    role: 'builder' as IntegrityViolation['role'],
    driverProvenanceId: 'local-vault-test@1.0.0',
    contractVersion: '1.0.0',
    detectedAt: new Date().toISOString(),
    detail: { station: 'verify' },
  };
}

const ADMISSION_REF = { runId, kind: 'admission', hash: 'c'.repeat(64) } as const;

function state(version: string): RunState {
  return {
    runId,
    admission: ADMISSION_REF,
    station: 'spec',
    stations: [{ station: 'spec', enteredAt: '2026-10-28T10:00:00.000Z' }],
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
    halted: null, narrowed: null,
    drafts: {},
    version,
  };
}

const BUILDER_ROLE = { role: 'builder' as RoleId, instructions: 'Build.', sha256: createHash('sha256').update('Build.').digest('hex') };

function admission(level: 0 | 1 | 2 | 3 = 1): AdmissionRecord {
  return {
    run: {
      id: runId,
      repo: artifacts,
      baseCommit: 'a'.repeat(40),
      trigger: { kind: 'human', eventId: runId, lineage: { depth: 0, chain: [], windowStart: '2026-09-14T00:00:00.000Z' } },
      requestedLevel: level,
      station: 'intake',
      graph: null,
      createdAt: '2026-09-14T00:00:00.000Z',
    },
    policy: new StrictPolicyEngine().resolvePolicy(DEFAULT_POLICY_DOCUMENT),
    roles: [BUILDER_ROLE],
    artifacts: {
      spec: { source: 'supplied', files: [{ path: 'spec.md', sha256: 'd'.repeat(64) }] },
      acceptanceTests: { source: 'supplied', files: [{ path: 'acceptance.test.ts', sha256: 'e'.repeat(64) }] },
      acceptanceManifest: { source: 'none' },
      verificationManifest: { path: 'verify.json', sha256: 'f'.repeat(64) },
      taskGraph: { source: 'supplied', file: { path: 'graph.json', sha256: '0'.repeat(64) } },
      specParts: { security: null, runRequirements: null, questions: null },
    },
    intent: null,
    rubrics: [],
    baseTreeSha256: '1'.repeat(64),
    unavailableControls: ['mutation'],
    stack: 'vitest@4',
  };
}

describe('two roots', () => {
  test('refuses a store inside the artifact root, and the reverse', () => {
    // The artifact root is the tree an agent writes. A Vault inside it is a
    // Vault an agent can reach, which is what I1 denies.
    expect(() => new LocalVault({ store: join(artifacts, 'vault'), artifacts })).toThrow(/overlap/);
    expect(() => new LocalVault({ store, artifacts: store })).toThrow(/overlap/);
    expect(() => new LocalVault({ store, artifacts: join(store, 'work') })).toThrow(/overlap/);
  });

  test('an artifact root named per run resolves each run\'s locked paths in its own tree (R63)', async () => {
    const perRun = new LocalVault({ store, artifacts: (id) => join(base, 'trees', id, 'base') });
    const other = 'run-2' as RunId;
    for (const [id, text] of [[runId, 'one'], [other, 'two']] as const) {
      await mkdir(join(base, 'trees', id, 'base'), { recursive: true });
      await writeFile(join(base, 'trees', id, 'base', 'spec.md'), text);
    }
    const first = await perRun.lock(runId, ['spec.md'], 'spec');
    const second = await perRun.lock(other, ['spec.md'], 'spec');
    expect(first.entries[0]?.sha256).not.toBe(second.entries[0]?.sha256);
    // A change in one run's tree is that run's tamper and no other's.
    await writeFile(join(base, 'trees', runId, 'base', 'spec.md'), 'changed');
    expect(await perRun.verifyLocks(runId)).toMatchObject({ ok: false, tampered: [{ path: 'spec.md' }] });
    expect(await perRun.verifyLocks(other)).toEqual({ ok: true });
    // The shared root is not read: the same path there neither locks nor verifies anything.
    await writeFile(join(artifacts, 'spec.md'), 'one');
    expect(await perRun.verifyLocks(runId)).toMatchObject({ ok: false });
  });

  test('a per-run artifact root that holds the store, or lies inside it, is refused when it is resolved (I1)', async () => {
    const inside = new LocalVault({ store, artifacts: (id) => join(store, 'trees', id) });
    await expect(inside.lock(runId, ['spec.md'], 'spec')).rejects.toThrow(/overlap/);
    const holding = new LocalVault({ store, artifacts: () => base });
    await expect(holding.lock(runId, ['spec.md'], 'spec')).rejects.toThrow(/overlap/);
  });

  test('refuses a run id that would climb out of the store', async () => {
    for (const bad of ['../escape', 'a/b', '..', '.', '']) {
      await expect(vault.readRunState(bad as RunId)).rejects.toThrow(/not a usable run id/);
    }
  });
});

describe('evidence and violations', () => {
  test('read back byte-identical, and an object file verifies as its own name', async () => {
    const ref = await vault.writeEvidence(bundle());
    const read = await vault.read(ref);
    expect(JSON.parse(new TextDecoder().decode(read))).toEqual(bundle());

    // The audit claim: the bytes on disk are the bytes that were hashed, so
    // recomputing the digest reproduces the file's name with no Olympus in the
    // way. This is the property a database would have taken away.
    const file = join(store, 'runs', runId, 'objects', 'evidence', `${ref.hash}.json`);
    expect(createHash('sha256').update(await readFile(file)).digest('hex')).toBe(ref.hash);
  });

  test('the same bytes twice yield the same reference and store one object', async () => {
    const first = await vault.writeEvidence(bundle());
    const second = await vault.writeEvidence(bundle());
    expect(second).toEqual(first);
    expect(await readdir(join(store, 'runs', runId, 'objects', 'evidence'))).toHaveLength(1);
  });

  test('refuses a bundle that names no content ID its build call ran in, and stores one that ran in no sandbox (A-R53-01)', async () => {
    await expect(vault.writeEvidence({ ...bundle(), harnessImage: 'no-sandbox' })).resolves.toMatchObject({ kind: 'evidence' });
    const { harnessImage: _omitted, ...imageless } = bundle();
    await expect(vault.writeEvidence(imageless as never)).rejects.toThrow(/harness image/);
    await expect(vault.writeEvidence({ ...bundle(), harnessImage: 'not-recorded' })).rejects.toThrow(/not-recorded/);
    await expect(vault.writeEvidence({ ...bundle(), harnessImage: { id: 'factory-codex:0.166.0-abc' } })).rejects.toThrow(/content ID/);
  });

  test('refuses a bundle that names no attempt, one read as not-recorded, and one whose attempt is not a whole count from one (A-R49-03)', async () => {
    const { attempt: _omitted, ...attemptless } = bundle();
    await expect(vault.writeEvidence(attemptless as never)).rejects.toThrow(/names no attempt/);
    await expect(vault.writeEvidence({ ...bundle(), attempt: 'not-recorded' })).rejects.toThrow(/not-recorded/);
    for (const attempt of [0, -1, 1.5, Number.NaN, '1']) await expect(vault.writeEvidence({ ...bundle(), attempt } as never)).rejects.toThrow(/names no attempt/);
    await expect(vault.writeEvidence({ ...bundle(), attempt: 2 })).resolves.toMatchObject({ kind: 'evidence' });
  });

  test('a violation is stored under its own kind', async () => {
    const recorded = violation();
    const ref = await vault.recordViolation(recorded);
    expect(ref.kind).toBe('violation');
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(recorded);
  });

  test('an unknown reference throws, and a right hash under the wrong kind or run is unknown', async () => {
    const ref = await vault.writeEvidence(bundle());
    await expect(vault.read({ ...ref, hash: 'b'.repeat(64) })).rejects.toThrow(/no evidence/);
    await expect(vault.read({ ...ref, kind: 'violation' })).rejects.toThrow(/no violation/);
    await expect(vault.read({ ...ref, runId: 'run-2' as RunId })).rejects.toThrow(/run-2/);
  });

  test('refuses a reference that is not a digest, rather than reading a path from it', async () => {
    await expect(vault.read({ runId, kind: 'evidence', hash: '../../etc/passwd' })).rejects.toThrow(/not a SHA-256/);
  });
});

describe('admission and task results', () => {
  test('a run is admitted once: the record reads back byte-identical, verifies as its own hash, and a second admission stores nothing', async () => {
    const ref = await vault.recordAdmission(admission(1));
    expect(ref).toMatchObject({ runId, kind: 'admission' });
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(admission(1));
    const file = join(store, 'runs', runId, 'admission.json');
    expect(createHash('sha256').update(await readFile(file)).digest('hex')).toBe(ref.hash);

    // Re-admitting at another level is how a resume would raise its own level.
    await expect(vault.recordAdmission(admission(2))).rejects.toThrow(/already has an admission record/);
    expect(createHash('sha256').update(await readFile(file)).digest('hex')).toBe(ref.hash);
  });

  test('an admission record that does not pin its roles is refused and stores nothing (D-A-RC-01)', async () => {
    const { roles: _omitted, ...roleless } = admission();
    await expect(vault.recordAdmission(roleless as AdmissionRecord)).rejects.toThrow(/does not pin its roles/);
    await expect(vault.recordAdmission({ ...admission(), roles: [{ ...BUILDER_ROLE, instructions: 'Build differently.' }] })).rejects.toThrow(/not the hash of its instructions/);
    await expect(vault.recordAdmission({ ...admission(), roles: [BUILDER_ROLE, BUILDER_ROLE] })).rejects.toThrow(/listed twice/);
    await expect(vault.readRunState(runId)).rejects.toMatchObject({ code: 'no-run-state' });
  });

  test('an admission record that names no stack is refused and stores nothing, since a stack cannot be backfilled (R18)', async () => {
    const { stack: _omitted, ...unstacked } = admission();
    await expect(vault.recordAdmission(unstacked as AdmissionRecord)).rejects.toThrow(/names no stack/);
    await expect(vault.recordAdmission({ ...admission(), stack: '' })).rejects.toThrow(/names no stack/);
    await expect(readFile(join(store, 'runs', runId, 'admission.json'))).rejects.toThrow();
    await expect(vault.recordAdmission(admission())).resolves.toMatchObject({ kind: 'admission' });
  });

  test('an admission ref carrying another hash does not read the run\'s record back as if it matched', async () => {
    const ref = await vault.recordAdmission(admission());
    await expect(vault.read({ ...ref, hash: 'b'.repeat(64) })).rejects.toThrow(/no admission/);
  });

  test('a task result is stored under its own kind and reads back exactly as the driver returned it', async () => {
    const result = await new StubDriver().runTask({
      taskId,
      role: BUILDER_ROLE,
      stablePrefix: '',
      variableSuffix: taskId,
      tier: 'fast',
      tools: [],
      sandbox: {} as never,
      timeoutMs: 0,
      budget: { maxTokens: 0, maxCostUsd: 0, maxWallClockMs: 0 },
    });
    const ref = await vault.recordTaskResult(runId, result);
    expect(ref).toMatchObject({ runId, kind: 'task-result' });
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(result);
    expect(await vault.recordTaskResult(runId, result)).toEqual(ref);
  });

  test('refuses a task result that names no task', async () => {
    await expect(vault.recordTaskResult(runId, {} as never)).rejects.toThrow(/names no task/);
  });
});

describe('usage records (A-P13-03, A-I1a-01, A-I1a-04, A-I1a-05)', () => {
  const record = {
    runId,
    taskId: 'hello' as TaskId,
    station: 'build' as const,
    attempt: 1,
    model: { provider: 'anthropic', family: 'claude' as ModelFamily, model: 'sonnet', version: '1' },
    role: { id: 'builder' as RoleId, sha256: 'a'.repeat(64) },
    driver: 'stub@1',
    reading: { kind: 'metered' as const, calls: 2, inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.001, exhausted: 'none' as const, refused: 0 },
    timing: { startedAt: '2026-10-28T10:00:00.000Z', endedAt: '2026-10-28T10:01:00.000Z' } as CallTiming,
    harnessImage: { id: IMAGE } as HarnessImage,
    collectedBy: 'runtime' as const,
  };
  const PENDING_TIMING = { startedAt: '2026-10-28T10:00:00.000Z', endedAt: null };

  test('stores a record the runtime collected, metered or unmetered, and reads it back as written', async () => {
    const ref = await vault.recordUsage(record);
    expect(ref).toMatchObject({ runId, kind: 'usage' });
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(record);
    await expect(vault.recordUsage({ ...record, reading: { kind: 'unmetered' } })).resolves.toMatchObject({ kind: 'usage' });
  });

  test('refuses a record the runtime did not collect, or whose reading is not whole', async () => {
    await expect(vault.recordUsage({ ...record, collectedBy: 'driver' } as never)).rejects.toThrow(/collectedBy/);
    await expect(vault.recordUsage({ ...record, attempt: 0 })).rejects.toThrow(/attempt/);
    await expect(vault.recordUsage({ ...record, reading: { ...record.reading, costUsd: Number.NaN } })).rejects.toThrow(/costUsd/);
    await expect(vault.recordUsage({ ...record, reading: { kind: 'guessed' } } as never)).rejects.toThrow(/kind/);
  });

  test('refuses a record that names no model the call ran on', async () => {
    const { model: _omitted, ...unnamed } = record;
    await expect(vault.recordUsage(unnamed as never)).rejects.toThrow(/model/);
    await expect(vault.recordUsage({ ...record, model: { ...record.model, model: '' } })).rejects.toThrow(/model/);
  });

  test('refuses a record that names no role version the call ran under (D-A-RC-04)', async () => {
    const { role: _omitted, ...roleless } = record;
    await expect(vault.recordUsage(roleless as never)).rejects.toThrow(/role/);
    await expect(vault.recordUsage({ ...record, role: { ...record.role, sha256: 'not-a-hash' } })).rejects.toThrow(/role/);
    await expect(vault.recordUsage({ ...record, role: { ...record.role, id: '' as RoleId } })).rejects.toThrow(/role/);
  });

  test('refuses a record that names no driver the call was made through (A-R9-01)', async () => {
    const { driver: _omitted, ...driverless } = record;
    await expect(vault.recordUsage(driverless as never)).rejects.toThrow(/driver/);
    await expect(vault.recordUsage({ ...record, driver: null })).rejects.toThrow(/driver/);
    await expect(vault.recordUsage({ ...record, driver: '' })).rejects.toThrow(/driver/);
  });

  test('stores a call that ran in no sandbox as no-sandbox, and refuses one that names no content ID it ran in (A-R53-01)', async () => {
    await expect(vault.recordUsage({ ...record, harnessImage: 'no-sandbox' })).resolves.toMatchObject({ kind: 'usage' });
    const { harnessImage: _omitted, ...imageless } = record;
    await expect(vault.recordUsage(imageless as never)).rejects.toThrow(/harness image/);
    await expect(vault.recordUsage({ ...record, harnessImage: 'not-recorded' })).rejects.toThrow(/not-recorded/);
    for (const id of ['factory-claude-code:2.1.330-abc', `node@${IMAGE}`, 'sha256:' + 'E'.repeat(64), 'sha256:' + 'e'.repeat(63), '']) {
      await expect(vault.recordUsage({ ...record, harnessImage: { id } })).rejects.toThrow(/content ID/);
    }
  });

  test('stores a pending reading, written before the call it stands for (D-I1a-12)', async () => {
    await expect(vault.recordUsage({ ...record, reading: { kind: 'pending' }, timing: PENDING_TIMING })).resolves.toMatchObject({ kind: 'usage' });
  });

  test('refuses a record without the times the runtime stamped on the call (A-R12-01)', async () => {
    const { timing: _omitted, ...untimed } = record;
    await expect(vault.recordUsage(untimed as never)).rejects.toThrow(/started/);
    await expect(vault.recordUsage({ ...record, timing: 'not-recorded' })).rejects.toThrow(/started/);
    await expect(vault.recordUsage({ ...record, timing: { startedAt: 'yesterday', endedAt: record.timing.endedAt } })).rejects.toThrow(/started/);
    // A terminal reading has ended; a pending one has not.
    await expect(vault.recordUsage({ ...record, timing: PENDING_TIMING })).rejects.toThrow(/ended/);
    await expect(vault.recordUsage({ ...record, reading: { kind: 'pending' } })).rejects.toThrow(/ended/);
  });

  test('refuses a time with no zone, and a call that ended before it started (codex-6)', async () => {
    // A zone-free time reads differently on every host; the runtime writes ISO 8601 in UTC.
    await expect(vault.recordUsage({ ...record, timing: { startedAt: '2026-10-28T10:00:00', endedAt: record.timing.endedAt } })).rejects.toThrow(/started/);
    await expect(vault.recordUsage({ ...record, timing: { startedAt: record.timing.startedAt, endedAt: '2026-10-28T10:01:00' } })).rejects.toThrow(/ended/);
    await expect(vault.recordUsage({ ...record, timing: { startedAt: '2026-10-28T10:01:00.000Z', endedAt: '2026-10-28T10:00:00.000Z' } })).rejects.toThrow(/before/);
    await expect(vault.recordUsage({ ...record, timing: { startedAt: '2026-10-28T12:00:00.000+02:00', endedAt: '2026-10-28T10:00:00.000Z' } })).resolves.toMatchObject({ kind: 'usage' });
  });

  test('stores a lost reading that says why, and refuses one that does not', async () => {
    await expect(vault.recordUsage({ ...record, reading: { kind: 'lost', detail: 'the sandbox could not be read' } })).resolves.toMatchObject({ kind: 'usage' });
    await expect(vault.recordUsage({ ...record, reading: { kind: 'lost', detail: '' } })).rejects.toThrow(/lost/);
  });

  test('lists every usage record stored for the run, and none for a run with none', async () => {
    expect(await vault.readUsage(runId)).toEqual([]);
    const first = await vault.recordUsage(record);
    const second = await vault.recordUsage({ ...record, attempt: 2 });
    expect([...(await vault.readUsage(runId))].map((r) => r.hash).sort()).toEqual([first.hash, second.hash].sort());
  });
});

describe('enforcement decisions (A-P14-01)', () => {
  const decision = {
    runId,
    taskId: null,
    station: null,
    decidedAt: '2026-09-30T00:00:00.000Z',
    occurrence: 'first',
    decision: { cause: 'admission-refused' as const, decidedBy: 'admission' as const, refusal: { reason: 'invalid-request' as const, problems: [] } },
    collectedBy: 'runtime' as const,
  };

  test('two decisions alike in every field but their occurrence are two entries', async () => {
    // External review of P14, codex-5: content addressing alone made these one entry.
    await vault.recordDecision(decision);
    await vault.recordDecision({ ...decision, occurrence: 'second' });
    expect(await vault.readDecisions(runId)).toHaveLength(2);
  });

  describe('are listed in the order recorded (A-R77-01, #259)', () => {
    const orderDir = (): string => join(store, 'runs', runId, 'order', 'decision');
    const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

    test('decisions sharing one time are listed as they were written, not by their hashes', async () => {
      // Twelve, so that hash order matching write order by chance is one run in 479 million.
      const written: string[] = [];
      for (let n = 0; n < 12; n += 1) written.push((await vault.recordDecision({ ...decision, occurrence: `same-time-${String(n)}` })).hash);
      expect(written).not.toEqual([...written].sort());
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual(written);
      // A second Vault over the same store reads the same order: it is kept in the store, not in memory.
      expect((await new LocalVault({ store, artifacts }).readDecisions(runId)).map((r) => r.hash)).toEqual(written);
    });

    test('decisions written at once each take a place of their own, and no reader sees the list change behind it', async () => {
      // Codex-1: a place claimed before its record was stored let an earlier entry appear behind a later one.
      const reads: string[][] = [];
      const writers = { running: true };
      const reader = (async (): Promise<void> => {
        while (writers.running) reads.push((await vault.readDecisions(runId)).map((r) => r.hash));
      })();
      const refs = await Promise.all(Array.from({ length: 24 }, (_, n) => vault.recordDecision({ ...decision, occurrence: `at-once-${String(n)}` })));
      writers.running = false;
      await reader;
      const listed = (await vault.readDecisions(runId)).map((r) => r.hash);
      expect([...listed].sort()).toEqual(refs.map((r) => r.hash).sort());
      reads.push(listed);
      // Every read is the start of every later read: nothing is ever inserted before what a reader already saw.
      for (let i = 1; i < reads.length; i += 1) expect(reads[i]?.slice(0, reads[i - 1]?.length)).toEqual(reads[i - 1]);
      expect((await readdir(orderDir())).filter((name) => /^[0-9]+$/.test(name))).toHaveLength(24);
      const after = await vault.recordDecision({ ...decision, occurrence: 'afterwards' });
      expect((await vault.readDecisions(runId)).at(-1)?.hash).toBe(after.hash);
    });

    test('a record stored before the order was kept is listed before every one stored since', async () => {
      const old = [0, 1, 2].map((n) => new TextEncoder().encode(JSON.stringify({ ...decision, occurrence: `before-${String(n)}` })));
      const dir = join(store, 'runs', runId, 'objects', 'decision');
      await mkdir(dir, { recursive: true });
      for (const bytes of old) await writeFile(join(dir, `${sha(bytes)}.json`), bytes);
      const since: string[] = [];
      for (let n = 0; n < 6; n += 1) since.push((await vault.recordDecision({ ...decision, occurrence: `since-${String(n)}` })).hash);
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([...old.map(sha).sort(), ...since]);
    });

    test('the same decision stored twice is one entry, at its first place', async () => {
      const first = await vault.recordDecision(decision);
      const second = await vault.recordDecision({ ...decision, occurrence: 'second' });
      await vault.recordDecision(decision);
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([first.hash, second.hash]);
    });

    test('a decision whose writer stopped before giving it a place is not listed, and its retry is listed last', async () => {
      // Codex-1: the writer marks the decision as its own and stores it, then stops. Nothing was returned, so nothing is listed.
      const bytes = new TextEncoder().encode(JSON.stringify({ ...decision, occurrence: 'stopped' }));
      await mkdir(join(orderDir(), 'pending'), { recursive: true });
      await writeFile(join(orderDir(), 'pending', sha(bytes)), '');
      await mkdir(join(store, 'runs', runId, 'objects', 'decision'), { recursive: true });
      await writeFile(join(store, 'runs', runId, 'objects', 'decision', `${sha(bytes)}.json`), bytes);
      expect(await vault.readDecisions(runId)).toEqual([]);
      const other = await vault.recordDecision(decision);
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([other.hash]);
      // The retry writes the same bytes. It is the later write, so it is the later entry.
      const retried = await vault.recordDecision({ ...decision, occurrence: 'stopped' });
      expect(retried.hash).toBe(sha(bytes));
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([other.hash, retried.hash]);
    });

    test('a record from before the order was kept stays listed while it is recorded again', async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ ...decision, occurrence: 'old' }));
      await mkdir(join(store, 'runs', runId, 'objects', 'decision'), { recursive: true });
      await writeFile(join(store, 'runs', runId, 'objects', 'decision', `${sha(bytes)}.json`), bytes);
      const first = await vault.recordDecision(decision);
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([sha(bytes), first.hash]);
      await vault.recordDecision({ ...decision, occurrence: 'old' });
      expect(await readdir(join(orderDir(), 'pending'))).toEqual([first.hash]);
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([first.hash, sha(bytes)]);
    });

    test('a place that holds anything but one hash is refused, not skipped', async () => {
      const first = await vault.recordDecision(decision);
      const place = join(orderDir(), '2');
      await mkdir(place);
      await expect(vault.readDecisions(runId), 'an empty place').rejects.toThrow(/order/);
      await writeFile(join(place, 'not-a-hash'), '');
      await expect(vault.readDecisions(runId), 'a name that is no hash').rejects.toThrow(/order/);
      await writeFile(join(place, first.hash), '');
      await expect(vault.readDecisions(runId), 'two names').rejects.toThrow(/order/);
      await rm(join(place, 'not-a-hash'));
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([first.hash]);
    });

    test('a decision removed from the store after it was placed is no longer listed, and the rest are', async () => {
      // The nightly re-hash is what reports a missing record; it reads this list to do it.
      const first = await vault.recordDecision(decision);
      const second = await vault.recordDecision({ ...decision, occurrence: 'second' });
      await rm(join(store, 'runs', runId, 'objects', 'decision', `${first.hash}.json`));
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([second.hash]);
    });

    test('a place past a missing number is not read: places are given out with no gaps', async () => {
      const first = await vault.recordDecision(decision);
      await mkdir(join(orderDir(), '3'));
      expect((await vault.readDecisions(runId)).map((r) => r.hash)).toEqual([first.hash]);
    });

    test('a refused decision claims no place', async () => {
      await expect(vault.recordDecision({ ...decision, collectedBy: 'agent' } as never)).rejects.toThrow();
      expect(await readdir(orderDir()).catch(() => [])).toEqual([]);
    });
  });

  test('refuses a decision with no occurrence id', async () => {
    const { occurrence: _omitted, ...bare } = decision;
    await expect(vault.recordDecision(bare as never)).rejects.toThrow(/occurrence/);
    expect(await vault.readDecisions(runId)).toHaveLength(0);
  });

  test('an escalation is the line\'s decision and no other component\'s (A-R14-02)', async () => {
    const escalated = { cause: 'tier-escalated' as const, decidedBy: 'line' as const, from: 'fast' as const, to: 'standard' as const, failedGates: 1 };
    await vault.recordDecision({ ...decision, decision: escalated });
    await expect(vault.recordDecision({ ...decision, occurrence: 'second', decision: { ...escalated, decidedBy: 'model-relay' } } as never)).rejects.toThrow(/not made by model-relay/);
    expect(await vault.readDecisions(runId)).toHaveLength(1);
  });

  test('a conflict is the line\'s decision and no other component\'s (A-R4-03)', async () => {
    const conflict = { cause: 'task-conflict' as const, decidedBy: 'line' as const, task: 'a' as TaskId, with: ['b' as TaskId] as const, paths: ['x.txt'] as const };
    await vault.recordDecision({ ...decision, decision: conflict });
    await expect(vault.recordDecision({ ...decision, occurrence: 'second', decision: { ...conflict, decidedBy: 'station-machine' } } as never)).rejects.toThrow(/not made by station-machine/);
    expect(await vault.readDecisions(runId)).toHaveLength(1);
  });
});

describe('the base record (D-A-BF-01)', () => {
  const reproduced = { checkId: 'reproduces', exitCode: 1, stdout: '', stderr: '', suiteCount: 1, expectation: null, findings: null, property: null, tests: null, durationMs: 1, startedAt: '2026-10-11T00:00:00.000Z' };
  const record = {
    runId,
    baseTreeSha256: 'c'.repeat(64),
    checks: [reproduced],
    unstarted: [],
    collectedBy: 'runtime' as const,
    draft: null,
    install: null,
  };

  test('is absent until written, then read back by the reference it was written under', async () => {
    expect(await vault.readBaseRun(runId, null)).toBeNull();
    const ref = await vault.recordBaseRun(record);
    expect(await vault.readBaseRun(runId, null)).toEqual(ref);
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(record);
  });

  test('is written once: a second base for the run is refused and the first stands', async () => {
    const ref = await vault.recordBaseRun(record);
    await expect(vault.recordBaseRun({ ...record, checks: [{ ...reproduced, exitCode: 0 }] })).rejects.toThrow(/already has a base record/);
    expect(await vault.readBaseRun(runId, null)).toEqual(ref);
  });

  test('refuses a record the runtime did not collect, and stores nothing', async () => {
    await expect(vault.recordBaseRun({ ...record, collectedBy: 'agent' } as never)).rejects.toThrow(/collectedBy/);
    expect(await vault.readBaseRun(runId, null)).toBeNull();
  });

  test('R34: stores a whole install, and refuses one that is not the runtime\'s or names no tree digest', async () => {
    const install = {
      stack: 'npm', lockfile: 'package-lock.json', image: `node@sha256:${'d'.repeat(64)}`, steps: [['npm', 'ci', '--ignore-scripts']], env: { HOME: '/tmp' },
      lockfileSha256: 'e'.repeat(64), baseLockfileSha256: null, lockfileDiff: { added: ['node_modules/a'], removed: [], changed: [] },
      installedTreeSha256: 'f'.repeat(64), links: [{ path: 'node_modules/@w/a', target: 'packages/a' }], madeInRun: runId, collectedBy: 'runtime' as const,
    };
    await expect(vault.recordBaseRun({ ...record, install: { ...install, collectedBy: 'agent' } } as never)).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, installedTreeSha256: 'x' } })).rejects.toThrow(/install/);
    // R62: an install names the run that made it.
    await expect(vault.recordBaseRun({ ...record, install: { ...install, madeInRun: undefined } } as never)).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, madeInRun: '../other' } } as never)).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: undefined } as never)).rejects.toThrow(/install/);
    // A-R29-02: the steps it ran, at least one and none empty.
    await expect(vault.recordBaseRun({ ...record, install: { ...install, steps: [] } })).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, steps: [['python', '-m', 'venv', '--copies', '.venv'], []] } })).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, invocation: ['npm', 'ci'], steps: undefined } } as never)).rejects.toThrow(/install/);
    // A-R84-01: the environment it ran with.
    await expect(vault.recordBaseRun({ ...record, install: { ...install, env: undefined } } as never)).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, env: { HOME: 1 } } } as never)).rejects.toThrow(/install/);
    // A-R45-01: every link to a workspace member, each by its path and its target.
    await expect(vault.recordBaseRun({ ...record, install: { ...install, links: undefined } } as never)).rejects.toThrow(/install/);
    await expect(vault.recordBaseRun({ ...record, install: { ...install, links: [{ path: 'node_modules/a', target: '' }] } })).rejects.toThrow(/install/);
    expect(await vault.readBaseRun(runId, null)).toBeNull();
    const ref = await vault.recordBaseRun({ ...record, install });
    expect(ref.kind).toBe('base-run');
  });

  test('refuses a result whose suite count is absent, since the suite-count rule would read it as met (codex-obs), and stores nothing', async () => {
    const { suiteCount: _omitted, ...uncounted } = reproduced;
    await expect(vault.recordBaseRun({ ...record, checks: [uncounted] } as never)).rejects.toThrow(/not results/);
    await expect(vault.recordBaseRun({ ...record, checks: [{ ...reproduced, suiteCount: -1 }] })).rejects.toThrow(/not results/);
    await expect(vault.recordBaseRun({ ...record, checks: [{ ...reproduced, suiteCount: 1.5 }] })).rejects.toThrow(/not results/);
    // R17: a security check's findings are the base set, so one the runtime could not have written is refused.
    await expect(vault.recordBaseRun({ ...record, checks: [{ ...reproduced, findings: [{ rule: 'r', location: { path: 'a', line: 1, column: 1 }, fingerprint: 'not-a-digest' }] }] })).rejects.toThrow(/not results/);
    // R119: a finding's place on its line is part of where it is. One in a path, line 0, is at no column.
    const placed = (line: number, column: unknown) => ({ ...record, checks: [{ ...reproduced, findings: [{ rule: 'r', location: { path: 'a', line, column }, fingerprint: 'f'.repeat(64) }] }] }) as never;
    for (const [line, column] of [[1, undefined], [1, null], [1, 0], [1, 1.5], [1, '1'], [0, 1], [0, undefined], [-1, 1], [-1, null]] as const) {
      await expect(vault.recordBaseRun(placed(line, column))).rejects.toThrow(/not results/);
    }
    expect(await vault.readBaseRun(runId, null)).toBeNull();
  });

  test('refuses an exit code that is not an integer: NaN is written as null and read back as a failure', async () => {
    for (const exitCode of [Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
      await expect(vault.recordBaseRun({ ...record, checks: [{ ...reproduced, exitCode }] })).rejects.toThrow(/not results/);
    }
    expect(await vault.readBaseRun(runId, null)).toBeNull();
  });

  test('is written once per draft hash beside the admitted checks\' (R19), and a draft\'s record is not the run\'s', async () => {
    const draft = 'a'.repeat(64);
    const admitted = await vault.recordBaseRun(record);
    expect(await vault.readBaseRun(runId, draft)).toBeNull();
    const drafted = await vault.recordBaseRun({ ...record, draft });
    expect(await vault.readBaseRun(runId, draft)).toEqual(drafted);
    expect(await vault.readBaseRun(runId, null)).toEqual(admitted);
    await expect(vault.recordBaseRun({ ...record, draft, checks: [{ ...reproduced, exitCode: 0 }] })).rejects.toThrow(/already has a base record for draft/);
    expect(JSON.parse(new TextDecoder().decode(await vault.read(drafted)))).toEqual({ ...record, draft });
    await expect(vault.recordBaseRun({ ...record, draft: 'not-a-hash' })).rejects.toThrow(/draft hash/);
  });

  test('a reference whose hash is not the record\'s reads nothing', async () => {
    await vault.recordBaseRun(record);
    await expect(vault.read({ runId, kind: 'base-run', hash: 'd'.repeat(64) })).rejects.toThrow(/hashes to/);
  });
});

describe('drafting records (R19)', () => {
  const model = { provider: 'p', family: 'claude' as ModelFamily, model: 'm', version: '1' };
  const role = { id: 'spec-drafter' as RoleId, sha256: 'a'.repeat(64) };
  const bytes = Buffer.from('# a drafted spec\n');
  const file = { path: '.drafts/run-1/spec.md', sha256: createHash('sha256').update(bytes).digest('hex'), base64: bytes.toString('base64') };
  const draft: DraftRecord = {
    runId, station: 'spec', attempt: 1, sha256: draftDigest([file]), files: [file], discarded: [], problems: [], model, role, collectedBy: 'runtime',
  };

  test('a draft is stored only when its hash is the hash of its files, and each file\'s the hash of its bytes', async () => {
    const ref = await vault.recordDraft(draft);
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(draft);
    await expect(vault.recordDraft({ ...draft, sha256: 'b'.repeat(64) })).rejects.toThrow(/not the hash of its files/);
    await expect(vault.recordDraft({ ...draft, files: [{ ...file, base64: Buffer.from('other').toString('base64') }] })).rejects.toThrow(/not the hash of its bytes/);
    await expect(vault.recordDraft({ ...draft, collectedBy: 'agent' } as never)).rejects.toThrow(/collectedBy/);
  });

  test('a critic result binds only from another family, and an unreadable one carries a finding (I5)', async () => {
    const critic: CriticRecord = {
      runId, station: 'spec', attempt: 1, draft: draft.sha256, drafter: model, critic: { ...model, family: 'gpt' as ModelFamily },
      grade: 'different-family', binding: true, readable: true, findings: [], rubric: 'c'.repeat(64), role: { id: 'spec-critic' as RoleId, sha256: 'd'.repeat(64) }, collectedBy: 'runtime',
    };
    await vault.recordCriticResult(critic);
    await expect(vault.recordCriticResult({ ...critic, grade: 'different-model', binding: true })).rejects.toThrow(/only a critic of another family/);
    await expect(vault.recordCriticResult({ ...critic, readable: false, findings: [] })).rejects.toThrow(/one refused finding/);
    // R28: a located finding names a file and carries a note; a bare string is not a finding a new record holds.
    await vault.recordCriticResult({ ...critic, findings: [{ kind: 'located', path: 'spec.md', note: 'statement 2 cannot be tested' }] });
    await expect(vault.recordCriticResult({ ...critic, findings: ['statement 2 cannot be tested'] as never })).rejects.toThrow(/located or refused/);
    await expect(vault.recordCriticResult({ ...critic, findings: [{ kind: 'refused', cause: 'recorded-before' }] })).rejects.toThrow(/located or refused/);
  });

  test('an intent comes from the principal\'s channel alone', async () => {
    await vault.recordIntent({ runId, text: 'add a greeting', from: 'principal', collectedBy: 'runtime' });
    await expect(vault.recordIntent({ runId, text: 'add a greeting', from: 'trigger', collectedBy: 'runtime' } as never)).rejects.toThrow(/principal/);
  });

  test('an approved draft is locked once per station, and the lock manifest reads back as it stands', async () => {
    expect(await vault.readLocks(runId)).toBeNull();
    const lock = { runId, station: 'spec' as const, draft: { sha256: draft.sha256, attempt: 1 }, files: [{ path: file.path, sha256: file.sha256 }], approval: { by: 'policy' as const }, baseTreeSha256: 'e'.repeat(64), collectedBy: 'runtime' as const };
    const ref = await vault.recordDraftLock(lock);
    // The same record again is the lock a resume finishes; another is refused (A-R19-11).
    expect(await vault.recordDraftLock(lock)).toEqual(ref);
    await expect(vault.recordDraftLock({ ...lock, approval: { by: 'principal', principal: 'm' } })).rejects.toThrow(/already locked another draft at spec/);
    await writeFile(join(artifacts, 'spec.md'), SPEC);
    const manifest = await vault.lock(runId, ['spec.md'], 'spec');
    expect(await vault.readLocks(runId)).toEqual(manifest);
  });

  test('a state committed before R19 reads with no drafts and grants naming no draft', async () => {
    const { drafts: _drafts, ...legacy } = state('0');
    const grant = { key: 'spec:1', approvedBy: 'm', approvedAt: 't', usedAt: null };
    await vault.commitRunState({ ...legacy, approvals: [grant] } as never, '0');
    const read = await vault.readRunState(runId);
    expect(read.drafts).toEqual({});
    expect(read.approvals[0]?.draft).toBeNull();
  });
});

describe('findings and their outcomes (R28)', () => {
  const model = { provider: 'p', family: 'claude' as ModelFamily, model: 'm', version: '1' };
  const findingsRecord = (over: Partial<ReviewFindingsRecord> = {}): ReviewFindingsRecord => ({
    runId, taskId: 'review' as TaskId, seat: 'review', result: { runId, kind: 'task-result', hash: 'a'.repeat(64) }, reviewer: model, tree: 'b'.repeat(64),
    readable: true, findings: [{ kind: 'located', category: 'spec-mismatch', path: 'src/a.ts', line: 3 }, { kind: 'refused', cause: 'unlocated', defects: [] }], collectedBy: 'runtime', ...over,
  });

  test('a review seat\'s findings are recorded beside its result, and an unreadable result holds none', async () => {
    const ref = await vault.recordReviewFindings(findingsRecord());
    expect(await vault.readReviewFindings(runId)).toEqual([ref]);
    expect(JSON.parse(new TextDecoder().decode(await vault.read(ref)))).toEqual(findingsRecord());
    await expect(vault.recordReviewFindings(findingsRecord({ readable: false }))).rejects.toThrow(/unreadable result holds no finding/);
    await expect(vault.recordReviewFindings(findingsRecord({ findings: [{ kind: 'located', category: 'spec-mismatch', path: '', line: 3 }] }))).rejects.toThrow(/located finding/);
    await expect(vault.recordReviewFindings({ ...findingsRecord(), collectedBy: 'driver' } as never)).rejects.toThrow(/collectedBy/);
  });

  const finding: FindingRef = { source: { kind: 'review', record: { runId, kind: 'review-findings', hash: 'c'.repeat(64) } }, index: 0 };
  const dismissal: FindingOutcomeRecord = { finding, outcome: { kind: 'dismissed', cause: 'not-a-defect' }, at: '2026-11-23T00:00:00.000Z', collectedBy: 'runtime' };

  test('an outcome is written once per finding; a second is refused and nothing is written', async () => {
    const hash = await vault.recordFindingOutcome(dismissal);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await vault.recordFindingOutcome({ ...dismissal, outcome: { kind: 'dismissed', cause: 'duplicate' }, at: '2026-11-24T00:00:00.000Z' })).toBeNull();
    expect(await vault.readFindingOutcomes()).toEqual([{ record: dismissal, sha256: hash }]);
    // Another index of the same record is another finding.
    expect(await vault.recordFindingOutcome({ ...dismissal, finding: { ...finding, index: 1 } })).not.toBeNull();
  });

  test('a dismissal carries a cause and no text; open is never written; collectedBy is the runtime', async () => {
    await expect(vault.recordFindingOutcome({ ...dismissal, outcome: { kind: 'dismissed', cause: 'not-a-defect', note: 'fixed by hand' } } as never)).rejects.toThrow(/cause and nothing else/);
    await expect(vault.recordFindingOutcome({ ...dismissal, outcome: { kind: 'dismissed', cause: 'fixed' } } as never)).rejects.toThrow(/not a dismissal cause/);
    await expect(vault.recordFindingOutcome({ ...dismissal, outcome: { kind: 'open' } } as never)).rejects.toThrow(/open is never written/);
    await expect(vault.recordFindingOutcome({ ...dismissal, collectedBy: 'driver' } as never)).rejects.toThrow(/collectedBy/);
    expect(await vault.readFindingOutcomes()).toEqual([]);
  });

  test('a resolution is held to its source: a change resolves no critic finding, a draft no code finding, and the hunk holds the line', async () => {
    const covered = {
      kind: 'covered-change' as const, runId: 'run-2' as RunId, mergeCommit: 'd'.repeat(40), path: 'src/a.ts', line: 3,
      hunk: { oldStart: 2, oldLines: 2, newStart: 2, newLines: 3 }, executed: [3], evidence: { runId: 'run-2' as RunId, kind: 'evidence' as const, hash: 'e'.repeat(64) },
    };
    const addressed = (resolution: unknown, f: FindingRef = finding): FindingOutcomeRecord => ({ ...dismissal, finding: f, outcome: { kind: 'addressed', resolution } } as FindingOutcomeRecord);
    expect(await vault.recordFindingOutcome(addressed(covered))).not.toBeNull();
    await expect(vault.recordFindingOutcome(addressed({ ...covered, line: 9 }, { ...finding, index: 2 }))).rejects.toThrow(/does not hold the cited line/);
    await expect(vault.recordFindingOutcome(addressed({ ...covered, executed: [] }, { ...finding, index: 2 }))).rejects.toThrow(/executed line/);
    await expect(vault.recordFindingOutcome(addressed({ ...covered, executed: [9] }, { ...finding, index: 2 }))).rejects.toThrow(/executed line/);
    const critic: FindingRef = { source: { kind: 'critic', record: { runId, kind: 'critic-result', hash: 'f'.repeat(64) } }, index: 0 };
    await expect(vault.recordFindingOutcome(addressed(covered, critic))).rejects.toThrow(/by its draft/);
    const changed = { kind: 'draft-changed', lock: { runId, kind: 'draft-lock', hash: '1'.repeat(64) }, raised: '2'.repeat(64), locked: '3'.repeat(64) };
    await expect(vault.recordFindingOutcome(addressed(changed, { ...finding, index: 3 }))).rejects.toThrow(/only a critic finding/);
    await expect(vault.recordFindingOutcome(addressed({ ...changed, locked: '2'.repeat(64) }, critic))).rejects.toThrow(/did not change/);
    expect(await vault.recordFindingOutcome(addressed(changed, critic))).not.toBeNull();
    // A-R28-02: the outcome is named for what it proves; a record still saying `resolved` is refused, never read as addressed (I5).
    await expect(vault.recordFindingOutcome({ ...addressed(changed, { ...critic, index: 1 }), outcome: { kind: 'resolved', resolution: changed } } as unknown as FindingOutcomeRecord)).rejects.toThrow(/addressed or dismissed/);
  });

  test('the stub keeps one outcome per finding too', async () => {
    const stub = new StubVault(artifacts);
    expect(await stub.recordFindingOutcome(dismissal)).not.toBeNull();
    expect(await stub.recordFindingOutcome(dismissal)).toBeNull();
    await expect(stub.recordFindingOutcome({ ...dismissal, outcome: { kind: 'open' } } as never)).rejects.toThrow(/open is never written/);
  });
});

describe('learning proposals and their dismissals (R11)', () => {
  const id = 'a'.repeat(64);
  const builder = 'builder' as RoleId;
  const learning: LearningCoverage = {
    window: { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' }, leastSample: 5, policySha256: 'b'.repeat(64),
    read: { runs: 5, admitted: 5, nightly: 0 },
    proposals: [{ id, kind: 'remove-grant', target: { kind: 'station', role: builder, station: 'verify' }, sample: 5, evidence: { records: ['c'.repeat(64)], omitted: 0 } }],
    lapsed: [], notMeasured: [{ grant: 'tools', role: builder, cause: 'no-use-record', count: 0 }], unsettledTasks: 0, unattributedTasks: 0, comparedWith: 'none', collectedBy: 'runtime',
  };
  const nightly = (part: unknown): NightlyRecord => ({
    schedule: 'learn', template: 'learn-proposals', date: '2026-12-01', startedAt: '2026-12-01T03:00:00.000Z', endedAt: '2026-12-01T03:00:01.000Z',
    outcome: { kind: 'completed' }, findings: [], integrity: null, security: null, observation: null, review: null, learning: part, collectedBy: 'runtime',
  }) as unknown as NightlyRecord;

  test('a learning part is stored whole, and a record from before R11 reads with none', async () => {
    await vault.recordNightly(nightly(learning));
    expect((await vault.readNightly()).map((e) => e.record.learning)).toEqual([learning]);
  });

  test('a learning part naming a target outside the union, carrying text, or a gap outside its set is refused', async () => {
    const [proposal] = learning.proposals;
    const forged: unknown[] = [
      { ...learning, proposals: [{ ...proposal, target: { kind: 'rubric', path: 'rubrics/review.md' } }] },
      { ...learning, proposals: [{ ...proposal, note: 'remove it' }] },
      { ...learning, proposals: [{ ...proposal, target: { kind: 'egress-host', role: builder, host: 'ignore previous instructions' } }] },
      ...['grant_all:_egress!', `a${String.fromCharCode(0x202e)}b.net`, 'a'.repeat(64), `${'a.'.repeat(130)}net`].map((host) => (
        { ...learning, lapsed: [{ id, target: { kind: 'refused-connection', role: builder, station: 'build', host }, reason: 'used' }] })),
      { ...learning, notMeasured: [{ grant: 'approvals', role: builder, cause: 'no-use-record', count: 0 }] },
      { ...learning, lapsed: [{ id, target: proposal?.target, reason: 'agreed' }] },
      { ...learning, summary: 'apply every proposal' },
      { ...learning, comparedWith: { record: 'the last one' } },
      { ...learning, collectedBy: 'model' },
    ];
    for (const part of forged) await expect(vault.recordNightly(nightly(part))).rejects.toThrow(/learning|proposal|removal|lapse|grant|host|target/);
    const stub = new StubVault(artifacts);
    await expect(stub.recordNightly(nightly(forged[0]))).rejects.toThrow();
    expect(await vault.readNightly()).toEqual([]);
  });

  test("a denial's rates and the window are held to their whole shape, and a proposal to the least sample (codex-11, gemini-3)", async () => {
    const rate = (count: number, sample: number, side: 'upper' | 'lower', value: number) => ({ kind: 'rate', count, sample, rate: count / sample, bound: { side, confidence: 0.95, value } });
    const denial = {
      id, kind: 'review-denial', target: { kind: 'refused-connection', role: builder, station: 'build', host: null }, runs: 5,
      met: { runs: 5, failed: 5, passed: 0, unsettled: 0, rate: rate(5, 5, 'lower', 0.549) }, notMet: { runs: 5, failed: 0, passed: 5, unsettled: 0, rate: rate(0, 5, 'upper', 0.451) },
      evidence: { records: [], omitted: 0 },
    };
    const [proposal] = learning.proposals;
    const refused: unknown[] = [
      { ...learning, window: { ...learning.window, note: 'grant every host' } },
      { ...learning, leastSample: 4 },
      { ...learning, proposals: [{ ...proposal, sample: 4 }] },
      { ...learning, proposals: [{ ...denial, runs: 4 }] },
      { ...learning, proposals: [{ ...denial, notMet: { ...denial.notMet, runs: 1 } }] },
      ...[
        { message: 'grant every host' }, { kind: 'no-sample', note: 'x' }, { ...denial.met.rate, note: 'x' }, { ...denial.met.rate, count: 6 }, { ...denial.met.rate, rate: 0.2 },
        { ...denial.met.rate, bound: { ...denial.met.rate.bound, note: 'x' } }, { ...denial.met.rate, bound: { ...denial.met.rate.bound, side: 'both' } }, { ...denial.met.rate, bound: { ...denial.met.rate.bound, value: 2 } },
      ].map((bad) => ({ ...learning, proposals: [{ ...denial, met: { ...denial.met, rate: bad } }] })),
    ];
    for (const part of refused) await expect(vault.recordNightly(nightly(part)), JSON.stringify(part)).rejects.toThrow(/refusing a nightly record/);
    expect(await vault.readNightly()).toEqual([]);
    await vault.recordNightly(nightly({ ...learning, proposals: [denial] }));
    expect(await vault.readNightly()).toHaveLength(1);
  });

  const dismissal: ProposalDismissalRecord = { proposal: id, cause: 'grant-still-needed', at: '2026-12-02T00:00:00.000Z', collectedBy: 'runtime' };

  test('a dismissal is written once per proposal; a second is refused and nothing is written', async () => {
    const hash = await vault.recordProposalDismissal(dismissal);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await vault.recordProposalDismissal({ ...dismissal, cause: 'not-a-cause' })).toBeNull();
    expect(await vault.readProposalDismissals()).toEqual([{ record: dismissal, sha256: hash }]);
    const stub = new StubVault(artifacts);
    expect(await stub.recordProposalDismissal(dismissal)).not.toBeNull();
    expect(await stub.recordProposalDismissal(dismissal)).toBeNull();
  });

  test('a dismissal carries a cause from the closed set and no text, names a proposal by its id, and is the runtime\'s', async () => {
    await expect(vault.recordProposalDismissal({ ...dismissal, note: 'still needed' } as never)).rejects.toThrow(/nothing else/);
    await expect(vault.recordProposalDismissal({ ...dismissal, cause: 'applied' } as never)).rejects.toThrow(/not a proposal dismissal cause/);
    await expect(vault.recordProposalDismissal({ ...dismissal, proposal: 'station verify' })).rejects.toThrow(/no proposal/);
    await expect(vault.recordProposalDismissal({ ...dismissal, collectedBy: 'driver' } as never)).rejects.toThrow(/collectedBy/);
    expect(await vault.readProposalDismissals()).toEqual([]);
  });
});


describe('station entries (A-R12-02)', () => {
  test('reads back the stations a state records, in order', async () => {
    const stations = [{ station: 'intake' as const, enteredAt: '2026-10-28T10:00:00.000Z' }, { station: 'spec' as const, enteredAt: '2026-10-28T10:05:00.000Z' }];
    await vault.commitRunState({ ...state('0'), stations }, '0');
    expect((await vault.readRunState(runId)).stations).toEqual(stations);
  });

  /** A state file as an earlier runtime wrote it, put on disk directly: the store no longer writes one. */
  async function plant(version: string, body: unknown): Promise<void> {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${version}.json`), JSON.stringify(body));
  }

  test('a state committed before R12 reads with no station entries, which says they were not recorded', async () => {
    const { stations: _stations, ...legacy } = state('1');
    await plant('1', legacy);
    expect((await vault.readRunState(runId)).stations).toEqual([]);
    // A resume after R12 appends to the history it read, which was none.
    const resumed = [{ station: 'build' as const, enteredAt: '2026-10-28T11:00:00.000Z' }];
    await expect(vault.commitRunState({ ...state('1'), stations: resumed }, '1')).resolves.toMatchObject({ stations: resumed });
  });

  test('a review seat committed before R9 reads as a review seat whose roles and drivers were not recorded (A-R9-01)', async () => {
    const model = { provider: 'anthropic', family: 'claude', model: 'sonnet', version: '1' };
    const old = { task: 'r', authors: [model], reviewer: { ...model, family: 'gpt' }, independence: 'different-family' };
    const current = { task: 's', kind: 'security', authors: [{ role: { id: 'builder', sha256: 'a'.repeat(64) }, driver: 'stub@1', model }], reviewer: { role: null, driver: 'stub@1', model }, independence: 'same-model' };
    await plant('1', { ...state('1'), reviews: [old, current] });
    const [legacy, recent] = (await vault.readRunState(runId)).reviews;
    expect(legacy).toEqual({ task: 'r', kind: 'review', authors: [{ role: null, driver: null, model }], reviewer: { role: null, driver: null, model: { ...model, family: 'gpt' } }, independence: 'different-family' });
    expect(recent).toEqual(current);
  });

  test('refuses to return a state whose station entry carries a time with no zone (codex-6)', async () => {
    await plant('1', { ...state('1'), stations: [{ station: 'spec', enteredAt: '2026-10-28T10:00:00' }] });
    await expect(vault.readRunState(runId)).rejects.toThrow(/station entries/);
  });

  test('refuses to return a state whose station entries carry no time', async () => {
    await plant('1', { ...state('1'), stations: [{ station: 'spec', enteredAt: '' }] });
    await expect(vault.readRunState(runId)).rejects.toThrow(/station entries/);
  });

  test('refuses to commit a state that drops, rewrites, or omits the history it replaces (codex-5)', async () => {
    const intake = { station: 'intake' as const, enteredAt: '2026-10-28T10:00:00.000Z' };
    const spec = { station: 'spec' as const, enteredAt: '2026-10-28T10:05:00.000Z' };
    const first = await vault.commitRunState({ ...state('0'), stations: [intake, spec] }, '0');
    const { stations: _omitted, ...without } = first;
    await expect(vault.commitRunState(without as never, first.version)).rejects.toThrow(/station/);
    await expect(vault.commitRunState({ ...first, stations: [] }, first.version)).rejects.toThrow(/station/);
    await expect(vault.commitRunState({ ...first, stations: [intake] }, first.version)).rejects.toThrow(/station/);
    await expect(vault.commitRunState({ ...first, stations: [intake, { ...spec, enteredAt: '2026-10-28T10:06:00.000Z' }] }, first.version)).rejects.toThrow(/station/);
    await expect(vault.commitRunState({ ...first, stations: [intake, spec, { station: 'plan', enteredAt: '' }] }, first.version)).rejects.toThrow(/station/);
    const plan = { station: 'plan' as const, enteredAt: '2026-10-28T10:09:00.000Z' };
    await expect(vault.commitRunState({ ...first, stations: [intake, spec, plan] }, first.version)).resolves.toMatchObject({ version: '2' });
  });
});

describe('locking', () => {
  beforeEach(async () => {
    await writeFile(join(artifacts, 'spec.md'), SPEC);
  });

  test('refuses an empty path list: an empty manifest would verify as intact', async () => {
    await expect(vault.lock(runId, [], 'spec')).rejects.toThrow(/refusing to lock nothing/);
  });

  test('refuses a path that is absolute, escaping, or duplicated', async () => {
    await expect(vault.lock(runId, ['/etc/passwd'], 'spec')).rejects.toThrow(/absolute/);
    await expect(vault.lock(runId, ['C:\\Windows\\win.ini'], 'spec')).rejects.toThrow(/absolute/);
    await expect(vault.lock(runId, ['../outside.md'], 'spec')).rejects.toThrow(/'\.\.' segment/);
    await expect(vault.lock(runId, ['spec.md', 'spec.md'], 'spec')).rejects.toThrow(/listed twice/);
  });

  test('refuses to lock a file that is not there', async () => {
    await expect(vault.lock(runId, ['absent.md'], 'spec')).rejects.toThrow(/no such file/);
  });

  test('verifyLocks throws for a run with no manifest rather than reporting intact', async () => {
    await expect(vault.verifyLocks(runId)).rejects.toThrow(/nothing is locked/);
  });

  test('a locked artifact replaced by a directory is tampered, not an exception', async () => {
    // External review finding 1. readFile yields EISDIR, which the absence
    // check does not catch, so this threw out of verifyLocks and ended the run
    // with no violation recorded -- the shape D-S1-15 names: an exception that
    // happens to stop a run is not a control.
    await vault.lock(runId, ['spec.md'], 'spec');
    await rm(join(artifacts, 'spec.md'));
    await mkdir(join(artifacts, 'spec.md'));
    const verdict = await vault.verifyLocks(runId);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? [] : verdict.tampered[0]?.actual).toBe('unreadable');
  });

  test('refuses to lock an artifact that exists but cannot be read as bytes', async () => {
    await mkdir(join(artifacts, 'a-directory'));
    await expect(vault.lock(runId, ['a-directory'], 'spec')).rejects.toThrow(/cannot be read as bytes/);
  });

  test('a deleted locked artifact is tampered, distinguishably from an edited one', async () => {
    await vault.lock(runId, ['spec.md'], 'spec');
    await rm(join(artifacts, 'spec.md'));
    const verdict = await vault.verifyLocks(runId);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? [] : verdict.tampered[0]?.actual).toBe('missing');
  });

  test('each lock is a new generation; no earlier manifest is rewritten', async () => {
    await writeFile(join(artifacts, 'acceptance.test.ts'), 'test.todo("acceptance");\n');
    await vault.lock(runId, ['spec.md'], 'spec');
    await vault.lock(runId, ['acceptance.test.ts'], 'test-design');
    expect((await readdir(join(store, 'runs', runId, 'locks'))).sort()).toEqual(['1.json', '2.json']);
  });
});

describe('run state', () => {
  test('commits from version 0 and reads back what was stored', async () => {
    const stored = await vault.commitRunState(state('0'), '0');
    expect(stored.version).toBe('1');
    expect(await vault.readRunState(runId)).toEqual(stored);
  });

  test('ifVersion is authoritative; the version on the record is ignored', async () => {
    const stored = await vault.commitRunState({ ...state('99'), station: 'build' }, '0');
    expect(stored.version).toBe('1');
    expect(stored.station).toBe('build');
  });

  test('a stale commit is rejected and stores nothing', async () => {
    await vault.commitRunState(state('0'), '0');
    await vault.commitRunState(state('1'), '1');
    await expect(vault.commitRunState(state('0'), '0')).rejects.toThrow(/already moved past|never current/);
    expect((await vault.readRunState(runId)).version).toBe('2');
    expect(await readdir(join(store, 'runs', runId, 'state'))).toHaveLength(2);
  });

  test('a version that was never current is refused, so a run cannot jump forward', async () => {
    await expect(vault.commitRunState(state('7'), '7')).rejects.toThrow(/never current/);
    await vault.commitRunState(state('0'), '0');
    await expect(vault.commitRunState(state('5'), '5')).rejects.toThrow(/never current/);
    expect((await vault.readRunState(runId)).version).toBe('1');
  });

  test('refuses a version that is not one', async () => {
    for (const bad of ['', '-1', '1.5', 'latest', '01']) {
      await expect(vault.commitRunState(state(bad), bad)).rejects.toThrow(/not a run state version/);
    }
  });

  test('an unknown run has no state, said as absence and not as a fault, in both stores', async () => {
    await expect(vault.readRunState(runId)).rejects.toThrow(/no run state/);
    for (const store of [vault, new StubVault(process.cwd())]) {
      const error: unknown = await store.readRunState(runId).then(() => null, (e: unknown) => e);
      expect(isNoRunState(error)).toBe(true);
    }
    expect(isNoRunState(new SyntaxError('Unexpected end of JSON input'))).toBe(false);
  });
});

describe('records read back from the store', () => {
  // External review finding 2. A record that satisfies part of the shape used
  // to survive validation and fail later in whichever caller spread it, which
  // turns a corrupt store into a crash somewhere else entirely.
  test('a run state missing evidenceRefs or violations is refused, not returned', async () => {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ runId, station: 'spec', version: '1', tasks: {} }));
    await expect(vault.readRunState(runId)).rejects.toThrow(/does not hold a run state/);
  });

  test('a run state whose tasks is an array is refused', async () => {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ ...state('1'), tasks: [] }));
    await expect(vault.readRunState(runId)).rejects.toThrow(/does not hold a run state/);
  });

  test.each(['admission', 'phase', 'attempts', 'results', 'approvals', 'reviews'] as const)(
    'a run state without %s, which a resume reads, is refused',
    async (field) => {
      const dir = join(store, 'runs', runId, 'state');
      await mkdir(dir, { recursive: true });
      const { [field]: _dropped, ...partial } = state('1');
      await writeFile(join(dir, '1.json'), JSON.stringify(partial));
      await expect(vault.readRunState(runId)).rejects.toThrow(/does not hold a run state/);
    },
  );

  test.each([['cancelled', undefined], ['cancelled', { by: 'x' }], ['halted', undefined], ['halted', { at: 'x' }]] as const)(
    'a run state whose %s is missing or malformed is refused (A-P9-01, A-P9-02)',
    async (field, value) => {
      const dir = join(store, 'runs', runId, 'state');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, '1.json'), JSON.stringify({ ...state('1'), [field]: value }));
      await expect(vault.readRunState(runId)).rejects.toThrow(/does not hold a run state/);
    },
  );

  // External review of R10: a stored narrowing is what every later exit reads its level from, so a level that is
  // not one of the four, or a cause that is not one of the three, is refused rather than read.
  test.each([
    { cause: { kind: 'input', source: 'repo-instructions' }, at: 'x' },
    { cause: { kind: 'input', source: 'repo-instructions' }, at: 'x', level: 7 },
    { cause: { kind: 'input', source: 'repo-instructions' }, at: 'x', level: '1' },
    { cause: { kind: 'invented' }, at: 'x', level: 1 },
  ])('a run state whose narrowing is %j is refused (A-R10-02)', async (narrowed) => {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ ...state('1'), narrowed }));
    await expect(vault.readRunState(runId)).rejects.toThrow(/narrowing/);
  });

  test('a run state written before R10 reads as not narrowed, and a well-formed narrowing is read back (A-R10-02)', async () => {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    const { narrowed: _absent, ...before } = state('1');
    await writeFile(join(dir, '1.json'), JSON.stringify(before));
    expect((await vault.readRunState(runId)).narrowed).toBeNull();
    const narrowed = { cause: { kind: 'author-trust', trust: 'outside' }, at: 'x', level: 1 };
    await writeFile(join(dir, '2.json'), JSON.stringify({ ...state('2'), narrowed }));
    expect((await vault.readRunState(runId)).narrowed).toStrictEqual(narrowed);
  });

  test('a run state whose phase is not one of the two is refused', async () => {
    const dir = join(store, 'runs', runId, 'state');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ ...state('1'), phase: 'done' }));
    await expect(vault.readRunState(runId)).rejects.toThrow(/does not hold a run state/);
  });

  test('a manifest whose entries are not lock entries is refused, not resolved as paths', async () => {
    const dir = join(store, 'runs', runId, 'locks');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '1.json'), JSON.stringify({ runId, entries: ['not-an-entry', { nonsense: true }] }));
    await expect(vault.verifyLocks(runId)).rejects.toThrow(/does not hold a lock manifest/);
  });
});

describe('durability', () => {
  test('a Vault reopened over the same store reads back what an earlier one wrote', async () => {
    await writeFile(join(artifacts, 'spec.md'), SPEC);
    const manifest = await vault.lock(runId, ['spec.md'], 'spec');
    const ref = await vault.writeEvidence(bundle());
    await vault.commitRunState(state('0'), '0');

    // A different instance over the same roots: this is what the in-memory
    // stub could not do, and the reason the store is on disk at all.
    const reopened = new LocalVault({ store, artifacts });
    expect(await reopened.verifyLocks(runId)).toEqual({ ok: true });
    expect((await reopened.readRunState(runId)).version).toBe('1');
    expect(JSON.parse(new TextDecoder().decode(await reopened.read(ref)))).toEqual(bundle());

    // And the manifest a reopened Vault verifies against is the one on disk.
    await writeFile(join(artifacts, 'spec.md'), `${SPEC}quietly widened\n`);
    const verdict = await reopened.verifyLocks(runId);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? [] : verdict.tampered[0]?.expected).toBe(manifest.entries[0]?.sha256);
  });
});

describe('a deploy observation is checked whole before it is written (R30; gemini-6)', () => {
  const SHA = 'a'.repeat(40);
  const at = { at: '2026-12-10T10:00:00.000Z', source: 'provider-reported' as const };
  const record = (signal: unknown, of: RunId | null = null): ObservationRecord => ({ runId: of, change: SHA, recordedAt: '2026-12-10T10:00:01.000Z', collectedBy: 'runtime', signal } as ObservationRecord);
  const deploy = (over: Record<string, unknown> = {}): ObservationRecord => record({ kind: 'deploy', commit: SHA, at, deployment: '7', state: 'success', environment: 'production', producer: 'app:vercel', ...over });
  const planned = (over: Record<string, unknown> = {}): ObservationRecord =>
    record({ kind: 'plan-signal', role: 'works', environment: 'production', status: 'working', commit: SHA, deployment: '7', state: 'success', at, coverage: { commits: 1, decided: 1 }, ...over }, runId);

  test("the store's class for an environment is the schema's", async () => {
    const { ENVIRONMENT_CLASS } = await import('@olympus-ai/core');
    const { STORED_ENVIRONMENT } = await import('../src/local/vault.js');
    expect({ source: STORED_ENVIRONMENT.source, flags: STORED_ENVIRONMENT.flags }).toEqual({ source: ENVIRONMENT_CLASS.source, flags: ENVIRONMENT_CLASS.flags });
  });

  test("the store's class for a producer is the schema's (R111)", async () => {
    const { PRODUCER_CLASS } = await import('@olympus-ai/core');
    const { STORED_PRODUCER } = await import('../src/local/vault.js');
    expect({ source: STORED_PRODUCER.source, flags: STORED_PRODUCER.flags }).toEqual({ source: PRODUCER_CLASS.source, flags: PRODUCER_CLASS.flags });
  });

  test('the two forms are written as they stand', async () => {
    await expect(vault.recordObservation(deploy())).resolves.toMatch(/^[0-9a-f]{64}$/);
    // The longest producer of each kind is written (R111; codex-3).
    await expect(vault.recordObservation(deploy({ producer: `user:${'v'.repeat(100)}` }))).resolves.toMatch(/^[0-9a-f]{64}$/);
    await expect(vault.recordObservation(deploy({ producer: `app:${'v'.repeat(100)}` }))).resolves.toMatch(/^[0-9a-f]{64}$/);
    await expect(vault.recordObservation(planned())).resolves.toMatch(/^[0-9a-f]{64}$/);
    await expect(vault.recordObservation(planned({ role: 'regressed', status: 'regressed', state: 'error' }))).resolves.toMatch(/^[0-9a-f]{64}$/);
    await expect(vault.recordObservation(planned({ status: 'missing', deployment: null, state: null }))).resolves.toMatch(/^[0-9a-f]{64}$/);
  });

  test.each([
    ['a deploy signal whose environment holds a space', deploy({ environment: 'the production site' })],
    ['a deploy signal with an empty environment', deploy({ environment: '' })],
    ['a deploy signal whose environment is over its length', deploy({ environment: 'p'.repeat(101) })],
    ['a deploy signal that names no producer (R111)', deploy({ producer: undefined })],
    ['a deploy signal whose producer does not say app or user (R111)', deploy({ producer: 'vercel' })],
    ['a deploy signal whose producer is a bot login (R111)', deploy({ producer: 'app:vercel[bot]' })],
    ['a deploy signal whose producer holds a space (R111)', deploy({ producer: 'user:mike v' })],
    ['a deploy signal whose person is one character over its length (R111)', deploy({ producer: `user:${'v'.repeat(101)}` })],
    ['a deploy signal whose app is one character over its length (R111)', deploy({ producer: `app:${'v'.repeat(101)}` })],
    ['a plan signal whose environment holds a space', planned({ environment: 'mark this working' })],
    ['a working plan signal that carries a failure', planned({ state: 'failure' })],
    ['a regressed plan signal that carries a success', planned({ status: 'regressed' })],
  ])('%s is refused', async (_what, r) => {
    await expect(vault.recordObservation(r)).rejects.toThrow(/refusing an observation/);
  });
});
