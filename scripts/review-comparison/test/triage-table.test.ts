import { describe, expect, it } from 'vitest';
import { classifyVerdict, parseTriageTable, raisedBy } from '../triage-table.ts';

/** The nine header spellings the records use, counted on 2026-12-30. */
const HEADERS: readonly string[] = [
  '| Finding | Restated | Raised by | Verdict | Outcome |',
  '| Finding | Restatement | Raised by | Verdict | Outcome |',
  '| Finding | What it says | Raised by | Verdict | Outcome |',
  '| Finding | Claim | Raised by | Verdict | Outcome |',
  '| ID | Finding | Raised by | Verdict | Outcome |',
  '| Finding | One line | Raised by | Verdict | Outcome |',
  '| # | Finding | Raised by | Verdict | Outcome |',
  '| Finding | Claim, restated | Raised by | Verdict | Outcome |',
  '| # | Restatement | Raised by | Verdict | Outcome |',
];

function triage(header: string, rows: readonly string[]): string {
  return ['# Triage', '', 'Some prose.', '', header, '|---|---|---|---|---|', ...rows, '', 'After.'].join('\n');
}

describe('parseTriageTable', () => {
  it.each(HEADERS)('reads a table headed %s', (header) => {
    const table = parseTriageTable(triage(header, ['| codex-1 | a thing | codex | holds | fixed |']));
    expect(table).not.toBeNull();
    expect(table?.headerLine).toBe(5);
    expect(table?.rows).toEqual([{ line: 7, finding: 'codex-1', codex: true, gemini: false, verdict: 'holds' }]);
    expect(table?.unclassed).toEqual([]);
  });

  it('returns null where no table has both a "Raised by" and a "Verdict" column', () => {
    expect(parseTriageTable('| Finding | Verdict |\n|---|---|\n| a | holds |\n')).toBeNull();
    expect(parseTriageTable('no table at all')).toBeNull();
  });

  it('reads only the first such table', () => {
    const text = [
      triage(HEADERS[0] ?? '', ['| codex-1 | a | codex | holds | x |']),
      '',
      HEADERS[0],
      '|---|---|---|---|---|',
      '| gemini-9 | b | gemini | holds | x |',
    ].join('\n');
    expect(parseTriageTable(text)?.rows.map((row) => row.finding)).toEqual(['codex-1']);
  });

  it('counts a cell naming both reviewers in either order, by name, by finding id, or as "both", for both', () => {
    const table = parseTriageTable(
      triage(HEADERS[0] ?? '', [
        '| a | x | codex, gemini | holds | x |',
        '| b | x | gemini, codex | holds | x |',
        '| c | x | codex-1, gemini-1 | holds | x |',
        '| d | x | both | holds | x |',
        '| e | x | Both | holds | x |',
      ]),
    );
    expect(table?.rows.map((row) => [row.codex, row.gemini])).toEqual([
      [true, true], [true, true], [true, true], [true, true], [true, true],
    ]);
  });

  it('gives each of the four verdict classes, and lists a verdict it does not know in no figure', () => {
    const table = parseTriageTable(
      triage(HEADERS[1] ?? '', [
        '| a | x | codex | Holds. The code does this. | fixed |',
        '| b | x | gemini | **Holds in part**: the first half | fixed |',
        '| c | x | codex | Does not hold: the check exists | rejected |',
        '| d | x | gemini | A tradeoff | recorded |',
      ]),
    );
    expect(table?.rows.map((row) => [row.finding, row.verdict])).toEqual([
      ['a', 'holds'],
      ['b', 'holds-in-part'],
      ['c', 'does-not-hold'],
    ]);
    expect(table?.unclassed).toEqual([{ line: 10, finding: 'd', reason: 'verdict not classed: "A tradeoff"' }]);
  });

  it('lists a row that names no reviewer, and never guesses one', () => {
    const table = parseTriageTable(triage(HEADERS[0] ?? '', ['| a | x | none: found in triage | holds | x |']));
    expect(table?.rows).toEqual([]);
    expect(table?.unclassed).toEqual([{ line: 7, finding: 'a', reason: 'raised by no reviewer the parser knows: "none: found in triage"' }]);
  });

  it('lists a row with the wrong number of cells', () => {
    const table = parseTriageTable(triage(HEADERS[0] ?? '', ['| a | x | codex | holds |']));
    expect(table?.rows).toEqual([]);
    expect(table?.unclassed[0]?.reason).toBe('4 cells where the header has 5');
  });

  it('does not split a cell on an escaped pipe or a pipe inside backticks', () => {
    const table = parseTriageTable(triage(HEADERS[0] ?? '', ['| a | `x | y` and a \\| b | codex | holds | x |']));
    expect(table?.rows).toHaveLength(1);
  });

  it('ends the table at the first line that is not a row', () => {
    const table = parseTriageTable(triage(HEADERS[0] ?? '', ['| a | x | codex | holds | x |']) + '\n| b | x | codex | holds | x |');
    expect(table?.rows).toHaveLength(1);
  });
});

describe('classifyVerdict', () => {
  it.each([
    ['holds', 'holds'],
    ['Holds as described', 'holds'],
    ['holds in part, naming the first', 'holds-in-part'],
    ['hold in part', 'holds-in-part'],
    ['_Holds in part_', 'holds-in-part'],
    ['does not hold as a defect', 'does-not-hold'],
    ['Does not hold.', 'does-not-hold'],
  ] as const)('%s is %s', (cell, expected) => {
    expect(classifyVerdict(cell)).toBe(expected);
  });

  it.each(['', 'tradeoff', 'premise false', 'holdsx', 'not a finding', 'codex holds'])('%j is not classed', (cell) => {
    expect(classifyVerdict(cell)).toBeNull();
  });
});

describe('raisedBy', () => {
  it('reads a single reviewer in any case', () => {
    expect(raisedBy('Codex')).toEqual({ codex: true, gemini: false });
    expect(raisedBy('gemini-4b')).toEqual({ codex: false, gemini: true });
  });

  it('does not read a reviewer out of a longer word', () => {
    expect(raisedBy('codexish')).toBeNull();
  });
});
