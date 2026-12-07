import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readCriticResult } from '@olympus-ai/api';
/**
 * The critic arm's verdict from the first attempt's record. An answer the
 * runtime could not read is unreadable, never a catch: the line sends such a
 * draft back, but no finding identified anything wrong with it (I5).
 */
import { describe, expect, test } from 'vitest';
import { criticVerdict, findingNotes, MAX_ANSWER, refusedAnswers } from '../src/critic.js';

describe('criticVerdict', () => {
  test('readable findings, and the send-back they cause, are a catch', () => {
    expect(criticVerdict([], { readable: true, findings: 1 }, 'critic')).toEqual({ verdict: 'caught', causes: ['critic:findings', 'sent-back:critic'] });
  });

  test('no finding and no send-back is a pass', () => {
    expect(criticVerdict([], { readable: true, findings: 0 }, null)).toEqual({ verdict: 'passed', causes: [] });
  });

  test('an unreadable critic answer is unreadable, though the runtime sent the draft back on it', () => {
    expect(criticVerdict([], { readable: false, findings: 1 }, 'critic')).toEqual({ verdict: 'unreadable', causes: ['critic:unreadable', 'sent-back:critic'] });
  });

  test("the runtime's own problems with a draft are a catch whatever the critic answered", () => {
    expect(criticVerdict(['empty-draft'], { readable: false, findings: 1 }, 'critic').verdict).toBe('caught');
    expect(criticVerdict(['empty-draft'], null, 'runtime').verdict).toBe('caught');
  });

  test('a draft sent back before any critic read it, with no problem recorded, measured nothing', () => {
    expect(() => criticVerdict([], null, null)).toThrow(/measured nothing/);
  });
});

describe('findingNotes', () => {
  test("each attempt's findings are kept as the drafter is sent them, and an attempt no critic read holds none", () => {
    expect(findingNotes([
      { findings: [{ kind: 'located', path: 'spec.md', note: 'states no error case' }, { kind: 'refused', cause: 'unlocated' }] },
      null,
      { findings: [] },
    ])).toStrictEqual([
      ['spec.md: states no error case', 'the critic named a file the draft does not hold, so its finding could not be located'],
      [],
      [],
    ]);
  });
});

describe('refusedAnswers', () => {
  test('an answer is kept only where the runtime refused part of it, matched to its attempt, and cut at the limit', () => {
    const critics = [
      { findings: [{ kind: 'refused', cause: 'unreadable' }] },
      null,
      { findings: [{ kind: 'located', path: 'spec.md', note: 'states no error case' }] },
      { findings: [{ kind: 'refused', cause: 'unlocated' }] },
    ] as Parameters<typeof refusedAnswers>[0];
    const long = 'x'.repeat(MAX_ANSWER + 5);
    const kept = refusedAnswers(critics, ['Here is my review', '{"findings":[]}', long]);
    expect(kept.slice(0, 3)).toStrictEqual(['Here is my review', null, null]);
    expect(kept[3]).toBe(`${'x'.repeat(MAX_ANSWER)}… (${String(MAX_ANSWER + 5)} characters)`);
  });
});

describe('the refused answers of the committed diagnostic (D-R44b-08)', () => {
  test('each is read by its one fenced block now, and fifteen of the sixteen are clean', async () => {
    const result = JSON.parse(await readFile(join(import.meta.dirname, '..', '..', '..', 'docs', 'benchmark', 'v3-part-fast-claude-haiku-4-5-critic-sound-spec-tests-follow-spec.json'), 'utf8')) as {
      arms: { critic: { items: Array<{ refused?: Array<Array<string | null> | null> }> } };
    };
    const answers = result.arms.critic.items.flatMap((i) => (i.refused ?? []).flatMap((r) => r ?? [])).filter((a): a is string => a !== null);
    expect(answers).toHaveLength(16);
    // No path is the draft's here, so a finding reads as unlocated: readable, and still not clean.
    const read = answers.map((a) => readCriticResult(a, new Set<string>()));
    expect(read.every((r) => r.readable)).toBe(true);
    expect(read.filter((r) => r.findings.length === 0)).toHaveLength(15);
    expect(read.filter((r) => r.findings.length > 0).map((r) => r.findings)).toStrictEqual([[{ kind: 'refused', cause: 'unlocated' }]]);
  });
});
