/**
 * Risk classes and the panel's default seat count (A-R73-02): what a policy
 * may say, what it is refused for, what it resolves to, and the class tier
 * as a floor under a review task's tier. A class can add review and never
 * remove any (I5); a policy written before R73 resolves to the reviews it
 * gave before (I4).
 */
import { describe, expect, test } from 'vitest';
import {
  DEFAULT_POLICY_DOCUMENT, StrictPolicyEngine, escalationAt, formatDefects, tierFor, validatePolicyDocument,
  type CapabilityScope, type PolicyDefect, type PolicyDocument, type TaskAttempts,
} from '../src/index.js';

function authored(extra: Record<string, unknown>): Record<string, unknown> {
  return { ...(JSON.parse(JSON.stringify(DEFAULT_POLICY_DOCUMENT)) as Record<string, unknown>), ...extra };
}

function refuse(input: unknown): readonly PolicyDefect[] {
  const outcome = validatePolicyDocument(input);
  if (outcome.ok) throw new Error(`expected a refusal, got a document:\n${JSON.stringify(input)}`);
  return outcome.defects;
}

function accept(input: unknown): PolicyDocument {
  const outcome = validatePolicyDocument(input);
  if (!outcome.ok) throw new Error(`expected a document, got defects:\n${formatDefects(outcome.defects)}`);
  return outcome.document;
}

const PANEL = { families: ['claude', 'openai', 'google'], seats: 1 };

describe('the policy field', () => {
  test('a policy naming classes and a panel default validates and resolves with both', () => {
    const doc = accept(authored({
      reviewPanel: PANEL,
      riskClasses: {
        payments: { paths: ['src/billing/**', 'migrations/**'], reviewTier: 'deep', reviewSeats: 2, approval: 'human-required' },
        auth: { paths: ['src/auth/**'], reviewSeats: 3 },
      },
    }));
    const policy = new StrictPolicyEngine().resolvePolicy(doc);
    expect(policy.reviewPanel).toStrictEqual({ families: ['claude', 'openai', 'google'], seats: 1 });
    expect(Object.keys(policy.riskClasses).sort()).toStrictEqual(['auth', 'payments']);
    expect(policy.riskClasses.payments).toStrictEqual({ paths: ['src/billing/**', 'migrations/**'], reviewTier: 'deep', reviewSeats: 2, approval: 'human-required' });
    // A resolved policy read back from a record validates as the document it came from.
    expect(validatePolicyDocument(JSON.parse(JSON.stringify(policy))).ok).toBe(true);
  });

  test('a policy written before R73 resolves to every seat and no class', () => {
    const policy = new StrictPolicyEngine().resolvePolicy(accept(authored({ reviewPanel: { families: ['claude', 'openai'] } })));
    expect(policy.reviewPanel).toStrictEqual({ families: ['claude', 'openai'], seats: 2 });
    expect(Object.keys(policy.riskClasses)).toStrictEqual([]);
    expect(Object.keys(new StrictPolicyEngine().resolvePolicy(accept(authored({}))).riskClasses)).toStrictEqual([]);
  });

  test.each([
    ['a class that fixes nothing', { reviewPanel: PANEL, riskClasses: { quiet: { paths: ['src/**'] } } }, 'riskClasses.quiet', 'change nothing'],
    ['seats above the panel', { reviewPanel: PANEL, riskClasses: { big: { paths: ['src/**'], reviewSeats: 4 } } }, 'riskClasses.big.reviewSeats', 'over the 3'],
    ['seats below the default', { reviewPanel: { ...PANEL, seats: 2 }, riskClasses: { small: { paths: ['src/**'], reviewSeats: 1 } } }, 'riskClasses.small.reviewSeats', 'never remove'],
    ['seats with no panel', { riskClasses: { lone: { paths: ['src/**'], reviewSeats: 2 } } }, 'riskClasses.lone.reviewSeats', 'names none'],
    ['an approval of auto', { reviewPanel: PANEL, riskClasses: { lax: { paths: ['src/**'], approval: 'auto' } } }, 'riskClasses.lax.approval', 'human-required'],
    ['an unknown key in a class', { reviewPanel: PANEL, riskClasses: { odd: { paths: ['src/**'], reviewTier: 'deep', skip: true } } }, 'riskClasses.odd.skip', 'unknown key'],
    ['a tier that is not one', { riskClasses: { odd: { paths: ['src/**'], reviewTier: 'max' } } }, 'riskClasses.odd.reviewTier', "'deep'"],
    ['a class with no glob', { riskClasses: { empty: { paths: [], approval: 'human-required' } } }, 'riskClasses.empty.paths', 'classifies nothing'],
    ['a glob that is not tree-relative', { riskClasses: { rooted: { paths: ['/src/**'], approval: 'human-required' } } }, 'riskClasses.rooted.paths', 'tree-relative'],
    ['a name outside the alphabet', { riskClasses: { Payments: { paths: ['src/**'], approval: 'human-required' } } }, 'riskClasses.Payments', 'not a class name'],
    ['a panel default of none', { reviewPanel: { ...PANEL, seats: 0 } }, 'reviewPanel.seats', 'from 1 to the 3'],
    ['a panel default above its families', { reviewPanel: { ...PANEL, seats: 4 } }, 'reviewPanel.seats', 'from 1 to the 3'],
  ])('%s is refused, naming the field', (_name, extra, path, says) => {
    const defects = refuse(authored(extra));
    expect(defects.some((d) => d.path === path && d.problem.includes(says)), JSON.stringify(defects)).toBe(true);
  });
});

function scope(overrides: Partial<CapabilityScope> = {}): CapabilityScope {
  return {
    stations: ['review'], writableGlobs: [], tools: [], network: { egress: 'none' }, tier: 'fast', tierByStation: {},
    escalation: 'none', autonomyCeiling: 2, triggerKinds: ['human'], budget: { maxTokens: 1000, maxCostUsd: 1, maxWallClockMs: 60_000 },
    sensitiveGrants: [], narrowed: null, repoInstructions: false, ...overrides,
  };
}

function at(iterations: number): TaskAttempts {
  return { iterations, retries: 0, starts: iterations, conflicts: [] };
}

describe('a class tier is a floor', () => {
  test('it raises a lower station tier and never lowers a higher one', () => {
    expect(tierFor(scope({ tier: 'fast' }), 'review', at(1), 'deep')).toBe('deep');
    expect(tierFor(scope({ tier: 'deep' }), 'review', at(1), 'fast')).toBe('deep');
    expect(tierFor(scope({ tier: 'standard' }), 'review', at(1), null)).toBe('standard');
  });

  test('an escalation steps from the floor, and a ceiling below it does not lower it', () => {
    const escalating = scope({ tier: 'fast', escalation: { afterFailedGates: 1, ceiling: 'standard' } });
    // The floor is above the ceiling: the task runs at the floor whatever has failed.
    expect(tierFor(escalating, 'review', at(3), 'deep')).toBe('deep');
    expect(escalationAt(escalating, 'review', at(2), 'deep')).toBeNull();
    const open = scope({ tier: 'fast', escalation: { afterFailedGates: 1, ceiling: 'deep' } });
    expect(tierFor(open, 'review', at(1), 'standard')).toBe('standard');
    expect(tierFor(open, 'review', at(2), 'standard')).toBe('deep');
    expect(escalationAt(open, 'review', at(2), 'standard')).toStrictEqual({ from: 'standard', to: 'deep', failedGates: 1 });
  });
});
