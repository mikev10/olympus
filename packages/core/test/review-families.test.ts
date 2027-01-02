/**
 * The families that may review (A-R101-02): what a policy may say, what it
 * is refused for, and what it resolves to. A policy written before R101
 * resolves to no list and changes nothing (I4).
 */
import { describe, expect, test } from 'vitest';
import {
  DEFAULT_POLICY_DOCUMENT, StrictPolicyEngine, formatDefects, validatePolicyDocument,
  type PolicyDefect, type PolicyDocument,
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

const engine = new StrictPolicyEngine();

describe('reviewFamilies', () => {
  test('a list validates and resolves as written, frozen', () => {
    const policy = engine.resolvePolicy(accept(authored({ reviewFamilies: ['openai', 'google'] })));
    expect(policy.reviewFamilies).toStrictEqual(['openai', 'google']);
    expect(Object.isFrozen(policy.reviewFamilies)).toBe(true);
  });

  test('absent or null, it resolves to null, and the resolved form validates as its document', () => {
    for (const doc of [authored({}), authored({ reviewFamilies: null })]) {
      const policy = engine.resolvePolicy(accept(doc));
      expect(policy.reviewFamilies).toBeNull();
      expect(validatePolicyDocument(JSON.parse(JSON.stringify(policy))).ok).toBe(true);
    }
    expect(engine.resolvePolicy(DEFAULT_POLICY_DOCUMENT).reviewFamilies).toBeNull();
  });

  test('each thing validation refuses is refused with its field', () => {
    const at = (extra: Record<string, unknown>) => refuse(authored(extra)).map((d) => d.path);
    expect(at({ reviewFamilies: 'openai' })).toContain('reviewFamilies');
    expect(at({ reviewFamilies: {} })).toContain('reviewFamilies');
    expect(at({ reviewFamilies: [] })).toContain('reviewFamilies');
    expect(at({ reviewFamilies: ['openai', 'Open AI'] })).toContain('reviewFamilies[1]');
    expect(at({ reviewFamilies: ['openai', 7] })).toContain('reviewFamilies[1]');
    expect(at({ reviewFamilies: ['openai', 'google', 'openai'] })).toContain('reviewFamilies[2]');
  });

  test('an empty list is refused as one that would refuse every run', () => {
    const [defect] = refuse(authored({ reviewFamilies: [] }));
    expect(defect?.problem).toMatch(/refuse every run/u);
  });

  test('a panel seat of a family the list does not allow is refused, naming the seat', () => {
    const defects = refuse(authored({ reviewFamilies: ['openai'], reviewPanel: { families: ['openai', 'claude'] } }));
    expect(defects.map((d) => d.path)).toStrictEqual(['reviewPanel.families[1]']);
    expect(defects[0]?.problem).toMatch(/seat 2/u);
  });

  test('a panel whose seats the list holds validates, in any order', () => {
    const policy = engine.resolvePolicy(accept(authored({ reviewFamilies: ['openai', 'claude'], reviewPanel: { families: ['claude', 'openai'] } })));
    expect(policy.reviewFamilies).toStrictEqual(['openai', 'claude']);
  });

  test('a panel that did not validate is not reported again against the list', () => {
    const defects = refuse(authored({ reviewFamilies: ['openai'], reviewPanel: { families: ['claude'] } }));
    expect(defects.map((d) => d.path)).toStrictEqual(['reviewPanel.families']);
  });
});
