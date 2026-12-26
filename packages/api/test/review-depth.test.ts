/**
 * The classification of an accepted diff by the policy's risk classes (R73):
 * the strictest of the touched classes on each of tier, seats and approval,
 * from the diff's paths alone, never below the policy's default.
 */
import { describe, expect, test } from 'vitest';
import type { ModelFamily, Policy, RunState } from '@olympus-ai/core';
import type { Vault } from '@olympus-ai/vault';
import { reviewDepthOf } from '../src/line.js';
import { classifyReview, classTiers } from '../src/review-depth.js';

type Classes = Policy['riskClasses'];

function policy(riskClasses: Classes, seats = 1, families = 3): Pick<Policy, 'riskClasses' | 'reviewPanel'> {
  return { riskClasses, reviewPanel: { families: ['claude', 'openai', 'google'].slice(0, families) as ModelFamily[], seats } };
}

const CLASSES: Classes = {
  payments: { paths: ['src/billing/**', 'migrations/**'], reviewTier: 'deep', reviewSeats: 2 },
  auth: { paths: ['src/auth/**'], reviewTier: 'standard', reviewSeats: 3, approval: 'human-required' },
  config: { paths: ['.github/**'], approval: 'human-required' },
};

describe('reviewDepthOf', () => {
  // No evidence reference, so the Vault is never read.
  const nothingPassed = { runId: 'r73', tasks: {}, evidenceRefs: [] } as unknown as RunState;

  test('a run with no accepted diff is refused where the policy names a class, never classified at the default', async () => {
    await expect(reviewDepthOf({} as Vault, nothingPassed, policy(CLASSES))).rejects.toThrow('no accepted diff');
  });

  test('a policy that names no class asks for no diff', async () => {
    expect(await reviewDepthOf({} as Vault, nothingPassed, policy({}, 2))).toMatchObject({ depth: { seats: 2, tier: null, approval: null }, diffSha256: null });
  });
});

describe('classifyReview', () => {
  test('a diff touching no class gets the default', () => {
    expect(classifyReview(policy(CLASSES), ['README.md'])).toStrictEqual({ classes: [], tier: null, seats: 1, approval: null, approvalClasses: [] });
    expect(classifyReview(policy({}, 2), ['src/billing/pay.ts'])).toStrictEqual({ classes: [], tier: null, seats: 2, approval: null, approvalClasses: [] });
    expect(classifyReview({ riskClasses: {}, reviewPanel: null }, ['x'])).toMatchObject({ seats: 1 });
  });

  test('the strictest of several touched classes applies on each of the three, and classes are named in order', () => {
    const depth = classifyReview(policy(CLASSES), ['src/billing/pay.ts', 'migrations/001.sql', 'src/auth/login.ts']);
    expect(depth).toStrictEqual({
      classes: [{ name: 'auth', matched: 1 }, { name: 'payments', matched: 2 }],
      tier: 'deep',
      seats: 3,
      approval: 'human-required',
      approvalClasses: ['auth'],
    });
  });

  test('a removed path is a path: a removal touches its class', () => {
    expect(classifyReview(policy(CLASSES), ['migrations/001.sql']).classes).toStrictEqual([{ name: 'payments', matched: 1 }]);
  });

  test('a dot path is matched as protected paths are', () => {
    expect(classifyReview(policy(CLASSES), ['.github/workflows/ci.yml'])).toMatchObject({ classes: [{ name: 'config', matched: 1 }], approval: 'human-required' });
    expect(classifyReview(policy({ dots: { paths: ['**/*.yml'], approval: 'human-required' } }), ['.github/ci.yml']).classes).toStrictEqual([{ name: 'dots', matched: 1 }]);
  });

  test('a rename is its two paths, and either one touches a class', () => {
    expect(classifyReview(policy(CLASSES), ['src/billing/old.ts', 'src/util/new.ts']).classes).toStrictEqual([{ name: 'payments', matched: 1 }]);
    expect(classifyReview(policy(CLASSES), ['src/util/old.ts', 'src/auth/new.ts']).classes).toStrictEqual([{ name: 'auth', matched: 1 }]);
  });

  test('a class never lowers the default seat count, and never asks for more seats than the panel has', () => {
    expect(classifyReview(policy({ few: { paths: ['**'], reviewSeats: 1 } }, 2), ['a']).seats).toBe(2);
    expect(classifyReview(policy({ many: { paths: ['**'], reviewSeats: 3 } }, 1, 2), ['a']).seats).toBe(2);
  });

  test('classTiers lists each class that sets a tier, in name order', () => {
    expect(classTiers(policy(CLASSES))).toStrictEqual([{ name: 'auth', tier: 'standard' }, { name: 'payments', tier: 'deep' }]);
  });
});
