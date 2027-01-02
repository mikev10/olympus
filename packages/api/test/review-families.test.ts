/**
 * R101: the admission check for the policy's reviewFamilies, with stub
 * drivers, and what the shipped policy says of the key. The line, the
 * resume and the nightly seats are driven by the conformance registry's
 * R101 assertions.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { StrictPolicyEngine, StubDriver, validatePolicyDocument, type Driver, type ModelFamily, type ModelTier, type Policy, type RoleId } from '@olympus-ai/core';
import { parsePolicyYaml, reviewFamiliesRefusal } from '../src/index.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
const REVIEWER = 'reviewer' as RoleId;
const engine = new StrictPolicyEngine();
const SHIPPED = await readFile(join(ROOT, 'examples/policy.yaml'));

/** The shipped policy with `extra` over it, validated and resolved as a document is. */
function policy(extra: Record<string, unknown>): Policy {
  const loaded = parsePolicyYaml(SHIPPED);
  if (!loaded.ok) throw new Error(loaded.message);
  const checked = validatePolicyDocument({ ...(JSON.parse(JSON.stringify(loaded.policy)) as Record<string, unknown>), ...extra });
  if (!checked.ok) throw new Error(JSON.stringify(checked.defects));
  return engine.resolvePolicy(checked.document);
}

/** A stub driver declaring `family`, or `byTier[tier]` at a tier it names. */
function driver(family: string, byTier: Partial<Record<ModelTier, string>> = {}): Driver {
  const inner = new StubDriver();
  return Object.assign(Object.create(inner) as Driver, {
    resolveModel: (tier: ModelTier) => ({ ...inner.resolveModel(tier), family: (byTier[tier] ?? family) as ModelFamily }),
  });
}

describe('R101: reviewFamiliesRefusal', () => {
  it('refuses nothing where the policy names no list, whatever the reviewer', () => {
    expect(reviewFamiliesRefusal(policy({}), { reviewer: driver('anything') }, [REVIEWER])).toBeUndefined();
  });

  it('refuses a reviewer outside the list, naming the seat, the family and the list', () => {
    const refused = reviewFamiliesRefusal(policy({ reviewFamilies: ['openai'] }), { reviewer: driver('claude') }, [REVIEWER]);
    expect(refused?.reason).toBe('policy-refused');
    expect(refused?.station).toBe('review');
    expect(refused?.refusal.reason).toBe('capability-missing');
    expect(refused?.refusal.detail).toMatch(/'reviewer' driver, which fills seat one and the security seat/u);
    expect(refused?.refusal.detail).toMatch(/'claude'/u);
    expect(refused?.refusal.detail).toMatch(/allows 'openai'/u);
  });

  it('admits a reviewer the list holds', () => {
    expect(reviewFamiliesRefusal(policy({ reviewFamilies: ['openai', 'claude'] }), { reviewer: driver('claude') }, [REVIEWER])).toBeUndefined();
  });

  it('holds each later seat of a panel, and a seat with no driver', () => {
    const panelled = policy({ reviewFamilies: ['openai', 'claude'], reviewPanel: { families: ['openai', 'claude'] } });
    expect(reviewFamiliesRefusal(panelled, { reviewer: driver('openai'), panel: [driver('claude')] }, [REVIEWER])).toBeUndefined();
    expect(reviewFamiliesRefusal(panelled, { reviewer: driver('openai'), panel: [driver('google')] }, [REVIEWER])?.refusal.detail).toMatch(/'reviewer2' driver .* 'google'/u);
    expect(reviewFamiliesRefusal(panelled, { reviewer: driver('openai'), panel: [] }, [REVIEWER])?.refusal.detail).toMatch(/no driver for the seat 'reviewer2'/u);
  });

  it('asks at each tier a risk class raises the reviewer to, naming the class', () => {
    const base = policy({});
    const reviewer = base.roles[REVIEWER];
    if (reviewer === undefined) throw new Error('the shipped policy names no reviewer');
    const raised = policy({ roles: { ...base.roles, [REVIEWER]: { ...reviewer, tier: 'fast', tierByStation: {} } }, reviewFamilies: ['openai'], riskClasses: { hot: { paths: ['**'], reviewTier: 'deep' } } });
    expect(reviewFamiliesRefusal(raised, { reviewer: driver('openai') }, [REVIEWER])).toBeUndefined();
    expect(reviewFamiliesRefusal(raised, { reviewer: driver('openai', { deep: 'claude' }) }, [REVIEWER])?.refusal.detail).toMatch(/risk class 'hot'/u);
  });

  it('names the driver\'s own reason where it cannot resolve a tier', () => {
    const failing = Object.assign(Object.create(new StubDriver()) as Driver, { resolveModel: () => { throw new Error('no model for this tier'); } });
    expect(reviewFamiliesRefusal(policy({ reviewFamilies: ['openai'] }), { reviewer: failing }, [REVIEWER])?.refusal.detail).toMatch(/no model for this tier/u);
  });
});

describe('R101: the shipped policy', () => {
  it('carries the key commented out, so it constrains nothing, and validates with it set', async () => {
    const text = await readFile(join(ROOT, 'examples/policy.yaml'), 'utf8');
    expect(text).toMatch(/^# reviewFamilies: \[openai\]$/mu);
    expect(text).not.toMatch(/^reviewFamilies:/mu);
    const shipped = parsePolicyYaml(new TextEncoder().encode(text));
    expect(shipped.ok && shipped.policy.reviewFamilies).toBeNull();
    const set = parsePolicyYaml(new TextEncoder().encode(text.replace(/^# reviewFamilies: \[openai\]$/mu, 'reviewFamilies: [openai]')));
    expect(set.ok && set.policy.reviewFamilies).toStrictEqual(['openai']);
  });
});
