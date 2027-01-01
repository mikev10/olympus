import { describe, expect, it } from 'vitest';
import { parseMethod } from '../method.ts';
import { buildSample, drawSample, listPopulation, seededRandom } from '../population.ts';
import { CODEX_MODEL, GEMINI_MODEL, memoryDir, methodMarkdown, pairFiles } from './fixtures.ts';

const MODELS = { codex: CODEX_MODEL, gemini: GEMINI_MODEL };

describe('listPopulation', () => {
  it('keeps a pair that meets every rule, with its hash, size and head', () => {
    const population = listPopulation(memoryDir(pairFiles('2026-12-01-R1-a')), MODELS);
    expect(population.excluded).toEqual([]);
    expect(population.included).toHaveLength(1);
    expect(population.included[0]).toMatchObject({ pair: '2026-12-01-R1-a', unit: 'R1' });
    expect(population.included[0]?.payloadSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['either manifest is absent', pairFiles('2026-12-01-R1-a', { omit: ['gemini'] }), 'no gemini manifest'],
    ['a review did not count', pairFiles('2026-12-01-R1-a', { codexOutcome: 'FAILED' }), 'the codex review did not count'],
    ['a review reports another model', pairFiles('2026-12-01-R1-a', { geminiModel: 'other' }), 'the gemini review reports another model (other)'],
    ['the triage has no such table', pairFiles('2026-12-01-R1-a', { triage: '# Triage\n\nNo table.\n' }), 'its triage has no table with a "Raised by" and a "Verdict" column'],
    ['there is no triage', pairFiles('2026-12-01-R1-a', { omit: ['triage'] }), 'no triage'],
    ['the rebuilt hash is not the manifests\'', pairFiles('2026-12-01-R1-a', { recordedHash: '0'.repeat(64) }), 'the rebuilt payload is not the one both manifests record'],
    ['the name carries no unit id', pairFiles('2026-12-01-issue-385-a'), 'its name carries no unit id'],
  ])('leaves a pair out when %s', (_why, files, reason) => {
    const population = listPopulation(memoryDir(files), MODELS);
    expect(population.included).toEqual([]);
    expect(population.excluded).toEqual([{ pair: Object.keys(files)[0]?.replace(/-review-prompt\.txt$/, ''), reason }]);
  });

  it('refuses a population in which one unit has two pairs', () => {
    const files = { ...pairFiles('2026-12-01-R1-a'), ...pairFiles('2026-12-02-R1-b') };
    expect(() => listPopulation(memoryDir(files), MODELS)).toThrow(/unit R1 has two pairs/);
  });
});

describe('drawSample', () => {
  const population = Array.from({ length: 12 }, (_, i) => ({ pair: `p${String(i).padStart(2, '0')}` }));

  it('gives one sample for one seed, whatever order the population came in', () => {
    const a = drawSample(population, 'one', 5);
    const b = drawSample([...population].reverse(), 'one', 5);
    expect(a).toEqual(b);
    expect(a).toHaveLength(5);
  });

  it('gives another sample for another seed', () => {
    expect(drawSample(population, 'one', 5)).not.toEqual(drawSample(population, 'two', 5));
  });

  it('refuses a population smaller than the sample', () => {
    expect(() => drawSample(population, 'one', 13)).toThrow(/fewer than the 13/);
  });

  it('draws numbers in [0, 1) that repeat for a seed', () => {
    const a = seededRandom('s');
    const b = seededRandom('s');
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe('buildSample', () => {
  const files = Object.assign({}, ...['R1', 'R2', 'R3', 'R4', 'R5'].map((unit) => pairFiles(`2026-12-01-${unit}-x`))) as Record<string, string>;
  const population = listPopulation(memoryDir(files), MODELS);

  it('is what the method\'s seed gives', () => {
    const method = parseMethod(methodMarkdown());
    const sample = buildSample(population, method, 'h');
    expect(sample.pairs.map((entry) => entry.pair)).toEqual(drawSample(population.included, 'test-seed', 3).map((entry) => entry.pair));
    expect(sample.population).toBe(5);
  });

  it('refuses where the method states no author for a unit of the population', () => {
    const method = parseMethod(methodMarkdown({ authors: { R1: 'claude-test-a' } }));
    expect(() => buildSample(population, method, 'h')).toThrow(/states no author model for R2, R3, R4, R5/);
  });

  it('refuses where the reviewer\'s model wrote a sampled unit', () => {
    const authors = { R1: 'claude-test-c', R2: 'claude-test-c', R3: 'claude-test-c', R4: 'claude-test-c', R5: 'claude-test-c' };
    const method = parseMethod(methodMarkdown({ authors }));
    expect(() => buildSample(population, method, 'h')).toThrow(/claude-test-c, wrote/);
  });
});

describe('parseMethod', () => {
  it('reads every field', () => {
    expect(parseMethod(methodMarkdown())).toMatchObject({ seed: 'test-seed', sampleSize: 3, runsPerBundle: 3, requestBound: 12 });
  });

  it.each([
    ['a field no script reads', { extra: 1 }, /fields no script reads \(extra\)/],
    ['a missing seed', { seed: '' }, /seed must be/],
    ['one run for each bundle', { runsPerBundle: 1 }, /at least 2/],
    ['a bound below one request per run', { requestBound: 8 }, /below one request/],
    ['a fractional size', { sampleSize: 2.5 }, /sampleSize must be/],
    ['no authors', { authors: {} }, /authors names no unit/],
  ])('refuses %s', (_why, overrides, message) => {
    expect(() => parseMethod(methodMarkdown(overrides))).toThrow(message);
  });

  it('refuses a method with no block, or two', () => {
    expect(() => parseMethod('# Method\n')).toThrow(/no fenced json block/);
    expect(() => parseMethod(`${methodMarkdown()}\n\`\`\`json\n{}\n\`\`\`\n`)).toThrow(/more than one/);
  });
});
