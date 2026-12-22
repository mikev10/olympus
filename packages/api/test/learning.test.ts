/**
 * The learn-proposals job's own refusals, and a dismissal of a proposal no
 * firing derived (R11). The derivation is the learning package's, tested
 * there; the firing over a written store is the conformance registry's.
 */
import { describe, expect, test } from 'vitest';
import { DEFAULT_POLICY_DOCUMENT, StrictPolicyEngine } from '@olympus-ai/core';
import { StubVault, type NightlyEntry } from '@olympus-ai/vault';
import { dismissProposal, latestLearning, learnProposals } from '../src/index.js';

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
