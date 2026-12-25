/**
 * The learn-proposals job's own refusals, and a dismissal of a proposal no
 * firing derived (R11). The derivation is the learning package's, tested
 * there; the firing over a written store is the conformance registry's.
 */
import { describe, expect, test } from 'vitest';
import { DEFAULT_POLICY_DOCUMENT, StrictPolicyEngine, type RunId, type VaultRef } from '@olympus-ai/core';
import { StubVault, type NightlyEntry, type Vault } from '@olympus-ai/vault';
import { dismissProposal, latestLearning, learnProposals, listProposals } from '../src/index.js';

const RUN = 'r11-run' as RunId;
const HOUR = 3_600_000;
const AT = Date.parse('2026-12-01T03:00:00Z');

/** A store of one run, holding exactly the records given: what a listing finds and what each read returns. */
function storeOf(held: { readonly admission?: unknown; readonly usage?: boolean; readonly state?: boolean; readonly decisions?: readonly unknown[] }): Vault {
  const refs = new Map<string, unknown>();
  const put = (hash: string, record: unknown): VaultRef => {
    refs.set(hash, record);
    return { runId: RUN, kind: 'decision', hash };
  };
  const admission = held.admission === undefined ? null : put('admission', held.admission);
  const usage = held.usage === true ? [put('usage', { runId: RUN, taskId: 't1' })] : [];
  const decisions = (held.decisions ?? []).map((d, i) => put(`decision-${String(i)}`, d));
  return {
    listRuns: () => Promise.resolve([RUN]),
    readAdmission: () => Promise.resolve(admission),
    readUsage: () => Promise.resolve(usage),
    readDecisions: () => Promise.resolve(decisions),
    readNightly: () => Promise.resolve([]),
    readRunState: () => (held.state === true
      ? Promise.resolve({ narrowed: null })
      : Promise.reject(Object.assign(new Error('no state'), { code: 'no-run-state', runId: RUN }))),
    read: (ref: VaultRef) => Promise.resolve(new TextEncoder().encode(JSON.stringify(refs.get(ref.hash)))),
  } as unknown as Vault;
}

describe('a run whose admission is not on record (codex-1, gemini-7)', () => {
  const policy = new StrictPolicyEngine().resolvePolicy({ ...DEFAULT_POLICY_DOCUMENT, triggers: { ...DEFAULT_POLICY_DOCUMENT.triggers, learning: { windowMs: 24 * HOUR, leastSample: 5 } } });
  const refusedFor = async (vault: Vault): Promise<string[]> => (await learnProposals(vault, policy, AT)).refusals.map((r) => r.cause);
  const decision = (taskId: string | null, cause: string) => ({ runId: RUN, taskId, station: null, decision: { cause } });

  test('refuses the firing where the run has a call, a state or a task decision', async () => {
    expect(await refusedFor(storeOf({ usage: true }))).toEqual(['store-unreadable']);
    expect(await refusedFor(storeOf({ state: true }))).toEqual(['store-unreadable']);
    expect(await refusedFor(storeOf({ decisions: [decision('t1', 'egress-opened')] }))).toEqual(['store-unreadable']);
  });

  test('is in no sample where the record says it was refused, or it stopped before it was admitted', async () => {
    expect(await refusedFor(storeOf({ decisions: [decision(null, 'admission-refused')] }))).toEqual([]);
    expect(await refusedFor(storeOf({ decisions: [decision(null, 'egress-connection')] }))).toEqual([]);
    expect(await refusedFor(storeOf({}))).toEqual([]);
  });

  test('refuses the firing where the admission carries no time', async () => {
    expect(await refusedFor(storeOf({ admission: { run: { id: RUN, createdAt: 'yesterday' } } }))).toEqual(['store-unreadable']);
    expect(await refusedFor(storeOf({ admission: { run: { id: RUN, createdAt: '2026-01-01T00:00:00Z' } } }))).toEqual([]);
  });
});

describe('learn-proposals (R11)', () => {
  test('a policy with no learning block is refused, naming the policy, and nothing is implied', async () => {
    const policy = new StrictPolicyEngine().resolvePolicy(DEFAULT_POLICY_DOCUMENT);
    const out = await learnProposals(new StubVault(process.cwd()), policy, Date.parse('2026-12-01T03:00:00Z'));
    expect(out.learning).toBeNull();
    expect(out.refusals).toEqual([expect.objectContaining({ part: 'policy', cause: 'no-policy' })]);
  });

  test('a dismissal of an id no firing derived, or of text, is unknown and writes nothing', async () => {
    const vault = new StubVault(process.cwd());
    expect(await dismissProposal(vault, 'station verify', 'not-a-cause', '2026-12-01T00:00:00Z')).toEqual({ kind: 'unknown' });
    expect(await dismissProposal(vault, 'a'.repeat(64), 'not-a-cause', '2026-12-01T00:00:00Z')).toEqual({ kind: 'unknown' });
    expect(await vault.readProposalDismissals()).toEqual([]);
  });

  test('a firing refused since the one shown is named with its causes, and no text (codex-7, gemini-10)', async () => {
    const entry = (startedAt: string, sha: string, refusals: readonly unknown[] | null): NightlyEntry => ({
      record: {
        template: 'learn-proposals', startedAt, outcome: refusals === null ? { kind: 'completed' } : { kind: 'refused', refusals },
        learning: refusals === null ? { window: { from: startedAt, to: startedAt }, proposals: [], lapsed: [], notMeasured: [] } : null,
      },
      sha256: sha,
    }) as unknown as NightlyEntry;
    const view = async (entries: readonly NightlyEntry[]) => listProposals({ readNightly: () => Promise.resolve(entries), readProposalDismissals: () => Promise.resolve([]) } as unknown as Vault);
    const monday = entry('2026-12-01T03:00:00.000Z', 'a'.repeat(64), null);
    const tuesday = entry('2026-12-02T03:00:00.000Z', 'b'.repeat(64), [{ part: 'store', cause: 'store-unreadable', detail: 'a path' }]);
    const wednesday = entry('2026-12-03T03:00:00.000Z', 'c'.repeat(64), null);
    const refused = { record: 'b'.repeat(64), startedAt: '2026-12-02T03:00:00.000Z', causes: ['store-unreadable'] };
    expect(await view([monday, tuesday])).toMatchObject({ record: 'a'.repeat(64), refusedSince: refused });
    expect(await view([tuesday])).toMatchObject({ record: null, refusedSince: refused });
    expect((await view([monday, tuesday, wednesday])).refusedSince).toBeNull();
    expect((await view([])).refusedSince).toBeNull();
  });

  test('the firing compared with is the latest completed one that started strictly before', () => {
    const part = (to: string) => ({ window: { from: '2026-11-01T00:00:00.000Z', to } });
    const entry = (startedAt: string, sha: string, kind: 'completed' | 'refused' = 'completed'): NightlyEntry => ({
      record: { template: 'learn-proposals', startedAt, outcome: kind === 'completed' ? { kind } : { kind, refusals: [] }, learning: part(startedAt) },
      sha256: sha,
    }) as unknown as NightlyEntry;
    const entries = [entry('2026-12-01T03:00:00.000Z', 'a'.repeat(64)), entry('2026-12-02T03:00:00.000Z', 'b'.repeat(64)), entry('2026-12-02T12:00:00.000Z', 'c'.repeat(64), 'refused')];
    expect(latestLearning(entries, Date.parse('2026-12-02T03:00:00.000Z'))?.record).toBe('a'.repeat(64));
    expect(latestLearning(entries)?.record).toBe('b'.repeat(64));
    expect(latestLearning([], Date.now())).toBeNull();
  });
});
