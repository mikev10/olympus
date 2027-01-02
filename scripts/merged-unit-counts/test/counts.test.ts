/**
 * R124: the three counts are made from records, and a record the rules cannot
 * class is listed and in no figure.
 */
import { expect, test } from 'vitest';
import { picked, RATES, SALT } from '../sample.ts';
import { readTriage, outcomeClass } from '../triage-table.ts';
import { namesUnit, lineCites, citeRef, escapesOf, runClass, revertsOf, unplacedReverts, statusIds, closingNamed } from '../escapes.ts';
import { reversalCandidates, decisionEntries } from '../asked.ts';
import { count } from '../count.ts';
import { render, wilson } from '../render.ts';
import type { Inputs, IssueRecord } from '../records.ts';
import { emptyJudgments, parseJudgments } from '../judgments.ts';
import { issueFromNode, runFromLine, startsOvernight } from '../collect.ts';

test('a pick never moves when records are added, and the rate holds', () => {
  const keys = Array.from({ length: 4000 }, (_, i) => `k${String(i)}`);
  const first = keys.slice(0, 2000).filter((k) => picked('salt', k, 0.25));
  const later = keys.filter((k) => picked('salt', k, 0.25));
  expect(later.slice(0, first.length)).toEqual(first);
  expect(later.length / keys.length).toBeGreaterThan(0.22);
  expect(later.length / keys.length).toBeLessThan(0.28);
  expect(picked('salt', 'k1', 0)).toBe(false);
  expect(picked('salt', 'k1', 1)).toBe(true);
});

const TRIAGE = [
  '# Triage',
  '',
  '| Findings | 8 | 9 |',
  '|---|---|---|',
  '',
  '| Finding | Restated | Raised by | Verdict | Outcome |',
  '|---|---|---|---|---|',
  '| codex-1 | a `x | y` pipe in code | codex | does not hold | rejected |',
  '| codex-2 | b | codex | holds | fixed (abc1234) |',
  '| gemini-1 | c | gemini | holds in part | second half fixed, 9e4692e4; first half rejected |',
  '| gemini-2 | d | gemini | does not hold | Reject: no defect |',
  '| gemini-3 | broken row | gemini |',
  '',
  '## Findings',
].join('\n');

test('a triage table is found by its Verdict and Outcome columns, and a row it cannot read is listed', () => {
  const table = readTriage('2026-12-29-R74-carried-spec-triage.md', TRIAGE);
  expect(table.unit).toBe('R74');
  expect(table.rows.map((r) => [r.finding, r.outcome])).toEqual([
    ['codex-1', 'rejected'],
    ['codex-2', 'other'],
    ['gemini-1', 'rejected-in-part'],
    ['gemini-2', 'rejected'],
  ]);
  expect(table.rows[0]?.line).toBe(8);
  expect(table.unread).toEqual([{ line: 12, reason: 'the row has 3 cells, the header 5' }]);
  expect(readTriage('2026-09-01-P1-x-triage.md', '# no table\n').unread).toEqual([{ line: 0, reason: 'no table with a Verdict and an Outcome column' }]);
  expect(readTriage('notes.md', TRIAGE).unit).toBeNull();
  expect(outcomeClass('**Rejected**')).toBe('rejected');
  expect(outcomeClass('the harmful part fixed by `3bcd446`; gating reject')).toBe('rejected-in-part');
  expect(outcomeClass('issue #551 (amendment)')).toBe('other');
});

test('a unit is named by its id and not by a longer one', () => {
  expect(namesUnit('found in R5 review', 'R5')).toBe(true);
  expect(namesUnit('found in R5a review', 'R5')).toBe(false);
  expect(namesUnit('found in R50', 'R5')).toBe(false);
  expect(namesUnit("R5's spec", 'R5')).toBe(true);
  expect(namesUnit('XR5', 'R5')).toBe(false);
});

test('an issue cites lines by path and by a GitHub link', () => {
  expect(lineCites('see `packages/core/src/a.ts:12` and scripts/b.ts:3-9, not a.ts:4, and https://github.com/octo/probe/blob/0123456789abcdef0123456789abcdef01234567/packages/x/y.ts#L40')).toEqual([
    { path: 'packages/core/src/a.ts', line: 12, at: null },
    { path: 'scripts/b.ts', line: 3, at: null },
    { path: 'packages/x/y.ts', line: 40, at: '0123456789abcdef0123456789abcdef01234567' },
  ]);
});

test('run classes: a failed run wins, an unfinished one is not a pass, and none is none', () => {
  expect(runClass([{ name: 'CI', conclusion: 'success' }, { name: 'Guard', conclusion: 'failure' }])).toBe('failed');
  expect(runClass([{ name: 'CI', conclusion: 'cancelled' }, { name: 'Guard', conclusion: 'success' }])).toBe('unfinished');
  expect(runClass([{ name: 'CI', conclusion: null }])).toBe('unfinished');
  expect(runClass([{ name: 'CI', conclusion: 'success' }, { name: 'Skip', conclusion: 'skipped' }])).toBe('passed');
  expect(runClass([])).toBe('none');
  expect(runClass([{ name: 'CI', conclusion: 'timed_out' }])).toBe('failed');
});

test('a pass needs CI itself to succeed; all skipped, or another workflow alone, is not a pass (codex-10, gemini-9)', () => {
  expect(runClass([{ name: 'CI', conclusion: 'skipped' }])).toBe('no-ci');
  expect(runClass([{ name: 'Protected paths', conclusion: 'success' }])).toBe('no-ci');
  expect(runClass([{ name: 'CI', conclusion: 'success' }, { name: 'Protected paths', conclusion: 'success' }])).toBe('passed');
});

const A = { id: 'R1', commit: 'a'.repeat(40), mergedAt: '2026-10-01T00:00:00Z', subject: 'R1: one (#1)' };
const B = { id: 'R2', commit: 'b'.repeat(40), mergedAt: '2026-11-01T00:00:00Z', subject: 'R2: two (#2)' };
const C = { id: 'R3', commit: 'c'.repeat(40), mergedAt: '2026-12-01T00:00:00Z', subject: 'R3: three (#3)' };

test('a revert names the merge commit or quotes its subject', () => {
  const commits = [
    { commit: 'd'.repeat(40), subject: 'Revert "R1: one (#1)"', body: '', date: '2026-10-02T00:00:00Z' },
    { commit: 'e'.repeat(40), subject: 'fix', body: `This reverts commit ${B.commit}.`, date: '2026-11-02T00:00:00Z' },
    { commit: 'f'.repeat(40), subject: 'R3: keep', body: '', date: '2026-12-02T00:00:00Z' },
  ];
  expect(revertsOf(A, commits)).toEqual(['d'.repeat(40)]);
  expect(revertsOf(B, commits)).toEqual(['e'.repeat(40)]);
  expect(revertsOf(C, commits)).toEqual([]);
});

const issue = (number: number, createdAt: string, labels: string[], body: string, closer: Inputs['issues'][number]['closer'] = null) =>
  ({ number, title: `issue ${String(number)}`, body, createdAt, state: closer === null ? 'OPEN' as const : 'CLOSED' as const, labels, closer });

test('an escape is a bug opened after the merge that names the unit or cites a line blamed to it', () => {
  const issues = [
    issue(10, '2026-09-30T00:00:00Z', ['bug'], 'R1 is wrong'), // before R1 merged: filed at triage
    issue(11, '2026-10-05T00:00:00Z', ['bug'], 'R1 is wrong', { kind: 'pull', number: 20, mergeCommit: '1'.repeat(40) }),
    issue(12, '2026-10-05T00:00:00Z', ['enhancement'], 'R1 could do more'),
    issue(13, '2026-10-05T00:00:00Z', [], 'R1 again'),
    issue(14, '2026-11-05T00:00:00Z', ['bug'], 'see packages/a.ts:3'),
  ];
  const blames = [{ issue: 14, path: 'packages/a.ts', line: 3, at: 'x', blamedTo: A.commit }];
  const rows = escapesOf([A, B], issues, blames);
  expect(rows.get('R1')).toEqual({
    escapes: [{ issue: 11, by: 'names', open: false, closer: { kind: 'pull', number: 20, mergeCommit: '1'.repeat(40) } }, { issue: 14, by: 'line', open: true, closer: null }],
    notClassed: [13],
  });
  expect(rows.get('R2')).toEqual({ escapes: [], notClassed: [] });
});

function inputs(units: Inputs['units']): Inputs {
  return {
    head: '9'.repeat(40),
    cutoff: '2026-10-26T00:00:00Z',
    units,
    issues: [issue(11, '2026-10-05T00:00:00Z', ['bug'], 'R1 is wrong'), issue(15, '2026-12-05T00:00:00Z', ['bug'], 'R3 broke')],
    blames: [],
    runs: new Map(units.map((u) => [u.commit, [{ name: 'CI', conclusion: 'success' }]])),
    commits: [],
    triage: [readTriage('2026-10-01-R1-one-triage.md', TRIAGE)],
    comments: [{ id: 7, issue: 463, createdAt: '2026-12-17T04:35:05Z', firstLine: 'Overnight: lane 2 stopped R5b.' }, { id: 8, issue: 1, createdAt: '2026-12-18T00:00:00Z', firstLine: 'Overnight: R9 is shipped.' }],
    decisions: [{ file: 'R1.md', unit: 'R1', entries: 3 }, { file: 'R2.md', unit: 'R2', entries: 2 }],
    reversals: reversalCandidates('docs/decisions/R2.md', '### D-R2-03: x\n\nReverses D-R2-01, at the maintainer\'s word.\n- **Reverse:** put D-R2-01 back.\n'),
    judgments: emptyJudgments(),
    unlisted: [],
    strays: [],
  };
}

test('running again on a later v2 adds the units merged since and moves nothing already counted', () => {
  const before = count(inputs([A, B]));
  const after = count(inputs([A, B, C]));
  expect(after.units.slice(0, 2)).toEqual(before.units);
  expect(after.units[2]?.id).toBe('R3');
  expect(after.units[2]?.escapes.map((e) => e.issue)).toEqual([15]);
  for (const key of before.escapeSample) expect(after.escapeSample).toContain(key);
  expect(after.rejected).toEqual(before.rejected);
});

test('a judgment the script has no record for is listed and counted nowhere', () => {
  const base = inputs([A, B]);
  const judged = parseJudgments(JSON.stringify({
    rereads: { '2026-10-01-R1-one-triage.md#codex-1': { holds: 'holds', reader: 'fresh session', commit: A.commit, reason: 'r' }, 'gone.md#codex-9': { holds: 'holds', reader: 'x', commit: A.commit, reason: 'r' } },
    comments: { 7: { kind: 'question', outcome: 'as-recommended', evidence: 'docs/decisions/R5b.md:1' } },
    reversals: {},
    escapeChecks: {},
  }));
  const result = count({ ...base, judgments: judged });
  expect(result.asked.comments.judged).toBe(1);
  expect(result.asked.comments.unjudged).toEqual([8]);
  expect(result.asked.comments.asRecommended).toBe(1);
  expect(result.orphans).toEqual(['rereads: gone.md#codex-9']);
  expect(result.asked.reversals.unjudged).toHaveLength(1);
  const key = base.reversals[0]?.key ?? '';
  const gate = { ...emptyJudgments(), reversals: { [key]: { by: 'maintainer-at-gate' as const, evidence: 'R2.md:3' } } };
  const atGate = count({ ...base, judgments: gate });
  expect(atGate.asked.reversals.atGate).toBe(1);
  expect(atGate.asked.reversals.atGateAfterCutoff).toBe(1);
  // The same reversal in a unit merged before the cutoff was not a decision made without asking.
  const early = count({ ...base, cutoff: '2026-12-31T00:00:00Z', judgments: gate });
  expect(early.asked.reversals.atGateAfterCutoff).toBe(0);
});

test('the judgments file refuses a value outside its classes', () => {
  expect(() => parseJudgments(JSON.stringify({ rereads: { k: { holds: 'maybe', reader: 'x', commit: 'y', reason: 'z' } }, comments: {}, reversals: {}, escapeChecks: {} }))).toThrow(/rereads\.k\.holds/);
  expect(() => parseJudgments('{}')).toThrow(/rereads/);
});

test('reversal candidates skip the Reverse line every entry carries, and entries are counted by heading', () => {
  const text = '## D-R2-01: a\n- **Reverse:** a later entry that reverses D-R2-01 would say so.\n## D-R2-02: b\nThis supersedes D-R2-01.\n### D-R2-03: c\n';
  expect(reversalCandidates('R2.md', text).map((c) => c.line)).toEqual([4]);
  expect(decisionEntries('R2', text)).toBe(3);
});

test('the rendering is the same bytes for the same records, and says what was worked out by hand (codex-11)', () => {
  const result = count(inputs([A, B, C]));
  const text = render(result);
  expect(text).toBe(render(count(inputs([A, B, C]))));
  expect(text).not.toMatch(/github\.com/);
  // Issue 11 names R1 and was opened after it; issue 15 names R3 and was opened after it. Wilson, 2 of 3: 20.8% to 93.9%.
  expect(text).toContain('| Merged units read | 3 |');
  expect(text).toContain('| Units with an escape | 2 of 3 (95% interval 21% to 94%) |');
  expect(text).toContain('| Escapes | 2 in 2 issues (0 tied by a cited line alone) |');
  expect(text).toContain('| R1 | 2026-10-01 | aaaaaaaa | #11 | — | passed | — |');
  expect(text).toContain('| R2 | 2026-11-01 | bbbbbbbb | — | — | passed | — |');
  expect(text).toContain('| R3 | 2026-12-01 | cccccccc | #15 | — | passed | — |');
});

test('a re-read of a pick counts, and one of a finding not picked is listed and counts nowhere (gemini-12)', () => {
  const table = bigTriage('2026-10-01-R1-one-triage.md', 40);
  const keys = table.rows.map((r) => `${table.file}#${r.finding}`);
  // Found with the sampling rule itself, not with count(), so the test does not take count()'s word for which are picked.
  const inKey = keys.find((k) => picked(SALT, `rejected:${A.commit}:${k}`, RATES.rejected));
  const outKey = keys.find((k) => !picked(SALT, `rejected:${A.commit}:${k}`, RATES.rejected));
  if (inKey === undefined || outKey === undefined) throw new Error('the fixture drew no pick, or every row');
  const read = { holds: 'holds' as const, reader: 'fresh', commit: A.commit, reason: 'r' };
  const result = count({ ...inputs([A, B]), triage: [table], judgments: { ...emptyJudgments(), rereads: { [inKey]: read, [outKey]: read } } });
  expect(result.rejected.sample).toContain(inKey);
  expect(result.rejected.sample).not.toContain(outKey);
  expect(result.rejected.rereads.map((r) => r.key)).toEqual([inKey]);
  expect(result.rejected.offSample).toEqual([outKey]);
});

test('the interval is Wilson\'s, worked out by hand', () => {
  expect(wilson(0, 0)).toBeNull();
  const [low, high] = wilson(2, 3) ?? [NaN, NaN];
  expect(low).toBeCloseTo(20.77, 1);
  expect(high).toBeCloseTo(93.85, 1);
  expect(wilson(0, 10)?.[0]).toBe(0);
  expect(wilson(10, 10)?.[1]).toBe(100);
});

test('a tag names a unit only when the status file lists the id', () => {
  const ids = statusIds('| ID | Unit |\n|---|---|\n| F1 | Spine |\n| <!-- F1 --> | | |\n| R13b | x |\n');
  expect([...ids]).toEqual(['F1', 'R13b']);
  expect(ids.has('TOOLING')).toBe(false);
});

test('a comment that closes an issue by hand names the unit or the pull request that fixed it', () => {
  expect(closingNamed('Delivered by R44a: pull request #314, squash commit 7fa207d on `v2`, tagged `reviewed/R44a`.')).toBe('R44a');
  expect(closingNamed('Fixed in R18 (D-R18-05): the deny-all test no longer scans.')).toBe('R18');
  expect(closingNamed('Done in 9cb88b1, tagged reviewed/R89.')).toBe('R89');
  expect(closingNamed('Closed: see #423 for the change.')).toBe('#423');
  expect(closingNamed('Not planned.')).toBeNull();
});

test('the judgments file refuses a section or a field it does not know (gemini-15)', () => {
  const base = { rereads: {}, comments: {}, reversals: {}, escapeChecks: {} };
  expect(() => parseJudgments(JSON.stringify({ ...base, bogus: {} }))).toThrow(/bogus/);
  expect(() => parseJudgments(JSON.stringify({ ...base, rereads: { k: { holds: 'holds', reader: 'x', commit: 'y', reason: 'z', extra: 1 } } }))).toThrow(/rereads\.k\.extra/);
  expect(() => parseJudgments(JSON.stringify({ ...base, comments: { 7: { kind: 'status', outcome: 'as-recommended', evidence: 'e' } } }))).toThrow(/comments\.7\.outcome/);
});

/** A triage table of `n` rejected findings, so a test can find a pick with the same rule the script uses. */
function bigTriage(file: string, n: number): ReturnType<typeof readTriage> {
  const rows = Array.from({ length: n }, (_, i) => `| codex-${String(i + 1)} | x | codex | does not hold | rejected |`);
  return readTriage(file, ['| Finding | Restated | Raised by | Verdict | Outcome |', '|---|---|---|---|---|', ...rows].join('\n'));
}

test('a re-read counts only when it was read against the unit\'s squash commit (gemini-1)', () => {
  const base = inputs([A, B]);
  const table = bigTriage('2026-10-01-R1-one-triage.md', 60);
  const first = count({ ...base, triage: [table] });
  const [right, wrong] = first.rejected.sample;
  if (right === undefined || wrong === undefined) throw new Error('the fixture drew fewer than two picks');
  const judged = { ...emptyJudgments(), rereads: {
    [right]: { holds: 'holds' as const, reader: 'fresh', commit: A.commit, reason: 'r' },
    [wrong]: { holds: 'does-not-hold' as const, reader: 'fresh', commit: 'f'.repeat(40), reason: 'r' },
  } };
  const result = count({ ...base, triage: [table], judgments: judged });
  expect(result.rejected.rereads.map((r) => r.key)).toEqual([right]);
  expect(result.rejected.wrongCommit).toEqual([wrong]);
});

test('every finding table is read, a header with no rule row is listed, and a code span of two backticks keeps its pipe (codex-4, gemini-4, codex-8)', () => {
  const text = [
    '| Verdict | Outcome | Count |',
    '|---|---|---|',
    '| holds | fixed | 3 |',
    '',
    '| Finding | Verdict | Outcome |',
    '|---|---|---|',
    '| codex-1 | does not hold | rejected |',
    '| codex-2 | ``a | b`` | rejected |',
    '',
    '| Finding | Verdict | Outcome |',
    '| codex-3 | does not hold | rejected |',
  ].join('\n');
  const table = readTriage('2026-10-01-R1-one-triage.md', text);
  expect(table.rows.filter((r) => r.outcome === 'rejected').map((r) => r.finding)).toEqual(['codex-1', 'codex-2']);
  expect(table.unread).toEqual([{ line: 10, reason: 'a Verdict and Outcome header with no rule row under it' }]);
});

test('a finding that does not hold, with no action taken, is rejected, and "not rejected" is not (codex-9, gemini-3)', () => {
  expect(outcomeClass('none', 'does not hold')).toBe('rejected');
  expect(outcomeClass('no change (D-R69-05 states it)', 'does not hold as a defect')).toBe('rejected');
  expect(outcomeClass('noted', 'no defect')).toBe('rejected');
  expect(outcomeClass('none for links; the rest join #321', 'does not hold for links; holds for the rest')).toBe('rejected-in-part');
  expect(outcomeClass('none', 'holds')).toBe('other');
  expect(outcomeClass('a test added with this triage', 'does not hold')).toBe('other');
  expect(outcomeClass('Declined')).toBe('rejected');
  expect(outcomeClass("won't fix")).toBe('rejected');
  expect(outcomeClass('fixed; not rejected')).toBe('other');
  expect(outcomeClass('fixed, the rest dismissed')).toBe('rejected-in-part');
});

test('a pick is drawn on the unit\'s squash commit, so the same triage draws another sample under another merge (codex-2, gemini-2)', () => {
  const table = bigTriage('2026-10-01-R1-one-triage.md', 80);
  const one = count({ ...inputs([A, B]), triage: [table] });
  const other = count({ ...inputs([{ ...A, commit: 'e'.repeat(40) }, B]), triage: [table] });
  expect(one.rejected.sample.length).toBeGreaterThan(0);
  expect(one.rejected.sample).not.toEqual(other.rejected.sample);
  const stray = count({ ...inputs([A, B]), triage: [bigTriage('2026-10-01-R9-unmerged-triage.md', 3)] });
  expect(stray.rejected.sample).toEqual([]);
  expect(stray.rejected.undrawn).toHaveLength(3);
});

test('a bug opened after a merge that the rule ties to no unit is listed, and an issue counts once however many units it names (codex-3, gemini-13)', () => {
  const issue = (number: number, title: string, labels: string[]): IssueRecord => ({
    number, title, body: '', labels, createdAt: '2026-12-01T00:00:00Z', state: 'OPEN', closer: null,
  });
  const result = count({ ...inputs([A, B]), issues: [issue(50, 'R1 and R2 both broke it', ['bug']), issue(51, 'the build is slow', ['bug']), issue(52, 'a wish', ['enhancement'])] });
  expect(result.unattributed).toEqual([51]);
  const text = render(result);
  expect(text).toContain('| Escapes | 2 in 1 issues');
  expect(text).toContain('| Bugs opened after a merge that the rule ties to no unit, for a person to attribute | 1 |');
  expect(text).toContain('#51.');
});

test('a merged unit with no triage or decision record, an unlisted tag and a misnamed triage are all listed (codex-5, gemini-7)', () => {
  const base = inputs([A, B]);
  const result = count({ ...base, decisions: [{ file: 'R1.md', unit: 'R1', entries: 3 }], unlisted: ['reviewed/TOOLING'], strays: ['2026-10-02-R2-two-triage-draft.md'] });
  expect(result.records).toEqual({ noTriage: ['R2'], noDecisions: ['R2'], unlisted: ['reviewed/TOOLING'], strays: ['2026-10-02-R2-two-triage-draft.md'] });
  const text = render(result);
  expect(text).toContain('| Merged units with no triage record, or no decision record | 1, 1 |');
  expect(text).toContain('- `reviewed/*` tags that `STATUS.md` lists as no unit, in no count: reviewed/TOOLING.');
});

test('a stop is found with Markdown around the word, and not inside a sentence (codex-6, gemini-8)', () => {
  for (const body of ['Overnight: lane 2 stopped.', '**Overnight:** lane 2 stopped.', '> Overnight: stopped', '## Overnight stop', '  overnight run stopped', '_Overnight_: x']) expect(startsOvernight(body)).toBe(true);
  for (const body of ['The overnight lane stopped.', 'Overnightly', 'Re: Overnight']) expect(startsOvernight(body)).toBe(false);
});

test('a reversal is read by paragraph under its entry, a repeat counts once, and one at the gate in no unit\'s record is listed (codex-7, gemini-5, gemini-10)', () => {
  const text = [
    '### D-R2-04: the cache; supersedes D-R2-02',
    '',
    'Changed at the merge gate: the maintainer chose the other',
    'option.',
    '',
    'This replaces the old reader.',
    '',
    'D-R2-100 is superseded by this entry.',
    '',
    '| D-R2-05 | superseded | x |',
    '| D-R2-06 | kept | y |',
    '',
    '## Other',
    '',
    'The maintainer overruled it.',
    '',
    'D-R2-01 was reversed.',
    '',
    'D-R2-01 was reversed.',
  ].join('\n');
  const found = reversalCandidates('docs/decisions/R2.md', text);
  expect(found.map((c) => c.line)).toEqual([1, 3, 8, 10, 17, 19]);
  expect(found[1]?.text).toBe('Changed at the merge gate: the maintainer chose the other option.');
  expect(found[5]?.key).toBe(`${found[4]?.key ?? ''}~2`);

  const amendment = reversalCandidates('docs/decisions/amendment-x.md', 'D-A-X-01 is reversed at the gate.');
  const [first, second] = found;
  const [loose] = amendment;
  if (first === undefined || second === undefined || loose === undefined) throw new Error('the fixture found too few');
  const judged = { ...emptyJudgments(), reversals: {
    [first.key]: { by: 'maintainer-at-gate' as const, evidence: 'e' },
    [second.key]: { by: 'maintainer-at-gate' as const, evidence: 'e', sameAs: first.key },
    [loose.key]: { by: 'maintainer-at-gate' as const, evidence: 'e', sameAs: 'docs/decisions/R2.md#nothing' },
  } };
  const result = count({ ...inputs([A, B]), reversals: [...found, ...amendment], judgments: judged });
  expect(result.asked.reversals.atGate).toBe(2);
  expect(result.asked.reversals.repeats).toBe(1);
  expect(result.orphans).toContain(`reversals.sameAs: ${loose.key}`);
  const unplaced = count({ ...inputs([A, B]), reversals: amendment, judgments: { ...emptyJudgments(), reversals: { [loose.key]: { by: 'maintainer-at-gate' as const, evidence: 'e' } } } });
  expect(unplaced.asked.reversals.notPlaced).toEqual([loose.key]);
  expect(() => parseJudgments(JSON.stringify({ rereads: {}, comments: {}, reversals: { k: { by: 'session', evidence: 'e', sameAs: 3 } }, escapeChecks: {} }))).toThrow(/sameAs/);
});

test('a link by a short commit, a tag or a branch is read, and a line that could not be blamed is listed (codex-8, gemini-6)', () => {
  expect(lineCites('https://github.com/octo/probe/blob/v2/scripts/a.ts#L3 and /blob/reviewed/R15/packages/b.ts#L9 and /blob/0123abc/c/d.ts#L1')).toEqual([
    { path: 'scripts/a.ts', line: 3, at: 'v2' },
    { path: 'packages/b.ts', line: 9, at: 'reviewed/R15' },
    { path: 'c/d.ts', line: 1, at: '0123abc' },
  ]);
  expect(['v2', 'reviewed/R15', '0123abc', '0123456789abcdef0123456789abcdef01234567'].map(citeRef)).toEqual(['branch', 'tag', 'short', 'commit']);
  const result = count({ ...inputs([A, B]), blames: [{ issue: 15, path: 'gone/file.ts', line: 4, at: '', blamedTo: null }] });
  expect(result.unblamed).toHaveLength(1);
  expect(render(result)).toContain('#15 gone/file.ts:4 (the link did not resolve).');
});

test('a revert by GitHub\'s button or a short commit is found, "after" is a position in the log, and a revert of no unit is listed (gemini-11)', () => {
  const same = '2026-10-01T00:00:00Z';
  const log = [
    { commit: '3'.repeat(40), subject: 'Revert "P3: a gate change"', body: 'This reverts commit 7777777.', date: same },
    { commit: '2'.repeat(40), subject: 'Revert "R1: one (#1)" (#9)', body: 'Reverts octo/probe#1', date: same },
    { commit: '1'.repeat(40), subject: 'undo', body: `This reverts commit ${A.commit.slice(0, 9)}.`, date: same },
    { commit: A.commit, subject: A.subject, body: '', date: same },
    { commit: '0'.repeat(40), subject: 'Revert "R1: one"', body: '', date: same },
  ];
  expect(revertsOf(A, log)).toEqual(['2'.repeat(40), '1'.repeat(40)]);
  expect(unplacedReverts([A], log)).toEqual(['3'.repeat(40)]);
});

test('what GitHub returns is checked, and a closing comment is found under a later one (gemini-14)', () => {
  const node = {
    number: 5, title: 't', body: 'b', createdAt: '2026-12-01T00:00:00Z', state: 'CLOSED',
    labels: { nodes: [{ name: 'bug' }] },
    comments: { nodes: [{ body: 'Delivered by R44a.' }, { body: 'Thanks!' }] },
    timelineItems: { nodes: [{ closer: null }] },
  };
  expect(issueFromNode(node).closer).toEqual({ kind: 'named', by: 'R44a' });
  expect(issueFromNode({ ...node, timelineItems: { nodes: [{ closer: { __typename: 'PullRequest', number: 9, mergeCommit: null } }] } }).closer).toEqual({ kind: 'pull', number: 9, mergeCommit: null });
  expect(() => issueFromNode({ ...node, title: null })).toThrow(/issue #5\.title is not a string/);
  expect(() => issueFromNode({ ...node, labels: null })).toThrow(/labels is not an object/);
  expect(runFromLine('{"name":"CI","conclusion":null}')).toEqual({ name: 'CI', conclusion: null });
  expect(() => runFromLine('{"name":"CI"}')).toThrow(/conclusion/);
});

test('an amendment\'s entry id is read as an entry, beside a word or as the heading over one (gemini-5)', () => {
  const text = '### A-HS-03: the host prints each attempt\n\nThe maintainer overruled it; superseded at the gate.\n\nA-R28-02 replaces A-R28-01.\n';
  expect(reversalCandidates('docs/decisions/amendment-x.md', text).map((c) => c.line)).toEqual([3, 5]);
});
