/**
 * Readable readiness (R42, #142): `readiness` prints the host's summary of
 * the report in words, the report itself behind `--json`, and nothing from
 * the scanned repository that a terminal would obey.
 */
import { describe, expect, test } from 'vitest';
import { printable, runCli, type CliIo } from '../src/cli.js';

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ARGS = ['--url', 'http://127.0.0.1:1', '--token', 't'];

const REPORT = { commit: 'c0ffee', ceiling: { kind: 'scanned', level: 0 }, probes: [{ probe: 'build.install', evidence: { argv: ['npm', 'ci'] } }] };
const SUMMARY = {
  commit: 'c0ffee', level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, collectedBy: 'runtime',
  gaps: [
    { probe: 'build.install', outcome: 'absent', detail: `the install exited 1\n${ESC}[31mnpm ERR!${ESC}[0m missing lockfile`, holdsBelow: 1 },
    { probe: 'testing.coverage', outcome: 'indeterminate', detail: 'not run: build.install', holdsBelow: 2 },
  ],
  advisory: [{ probe: 'style.lint', outcome: 'absent', detail: 'no linter is configured' }],
};

function io(sse: string): CliIo & { readonly lines: string[]; readonly errors: string[] } {
  const lines: string[] = [];
  const errors: string[] = [];
  return {
    lines, errors, env: {},
    out: (line) => { lines.push(...line.split('\n')); },
    err: (line) => { errors.push(...line.split('\n')); },
    fetch: () => Promise.resolve(new Response(sse, { status: 200 })),
  };
}

const events = (...blocks: Array<[string, unknown]>): string => [...blocks.flatMap(([name, data]) => [`event: ${name}`, `data: ${JSON.stringify(data)}`, '']), ''].join('\n');

describe('readiness prints what to fix (R42)', () => {
  test('the ceiling, the probe that holds it, each level\'s gaps, and what admission does with it', async () => {
    const out = io(events(['started', { commit: 'c0ffee' }], ['summary', SUMMARY], ['report', REPORT]));
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(out.lines).toEqual([
      'readiness of c0ffee: ceiling L0, held by build.install',
      'a run on this commit that asks for a level above L0 is refused at admission; the policy may cap it lower',
      '',
      'to reach L1, fix:',
      '  build.install (absent): the install exited 1',
      '    npm ERR! missing lockfile',
      '',
      'to reach L2, fix those and:',
      '  testing.coverage (indeterminate): not run: build.install',
      '',
      'not supported, and not read by the ceiling:',
      '  style.lint (absent): no linter is configured',
      '',
      'every probe with its evidence: the same command with --json',
    ]);
  });

  test('--json prints the report itself, and no summary', async () => {
    const out = io(events(['started', { commit: 'c0ffee' }], ['summary', SUMMARY], ['report', REPORT]));
    expect(await runCli(['readiness', '--json', ...ARGS], out)).toBe(0);
    expect(JSON.parse(out.lines.join('\n'))).toEqual(REPORT);
    expect(out.errors.join('\n')).not.toMatch(/no summary/u);
  });

  test('a repository at L2 is told nothing holds it, and that no scan grants L3', async () => {
    const summary = { commit: 'c0ffee', level: 2, heldBy: { kind: 'scan-limit' }, gaps: [], advisory: [] };
    const out = io(events(['started', { commit: 'c0ffee' }], ['summary', summary], ['report', REPORT]));
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(out.lines[0]).toBe('readiness of c0ffee: ceiling L2, every probe the ceiling reads is supported, and no scan grants L3');
    expect(out.lines.join('\n')).not.toMatch(/to reach/u);
  });

  test('with --manifest, each security check is a line of the summary', async () => {
    const security = { ok: true, commit: 'c0ffee', checks: [{ checkId: 'secret-scan', outcome: 'finished', durationMs: 900.4, findings: 2 }] };
    const out = io(events(['started', { commit: 'c0ffee' }], ['security', security], ['summary', SUMMARY], ['report', REPORT]));
    expect(await runCli(['readiness', '--manifest', 'verify.json', ...ARGS], out)).toBe(0);
    expect(out.lines).toContain('security checks, each run once over the commit:');
    expect(out.lines).toContain('  secret-scan: finished in 900ms, 2 finding(s) already in the commit');
  });

  // Fail closed (I5): nothing is worded that the host did not derive.
  test.each([
    ['no summary at all', undefined],
    ['a summary of another commit', { ...SUMMARY, commit: 'other' }],
    ['a level that is not one a scan derives', { ...SUMMARY, level: 3 }],
    ['a ceiling below L2 with no gap that holds it', { ...SUMMARY, gaps: [SUMMARY.gaps[1]] }],
    ['a gap at or below its own ceiling', { ...SUMMARY, level: 1, gaps: SUMMARY.gaps }],
    ['a gap with no level', { ...SUMMARY, gaps: [{ probe: 'build.install', outcome: 'absent', detail: 'd' }] }],
    ['gaps that are not a list', { ...SUMMARY, gaps: 'none' }],
    ['null', null],
  ])('a host that sends %s has the report printed in full, and is said to have sent no summary', async (_name, summary) => {
    const blocks: Array<[string, unknown]> = [['started', { commit: 'c0ffee' }], ...(summary === undefined ? [] : [['summary', summary] as [string, unknown]]), ['report', REPORT]];
    const out = io(events(...blocks));
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(JSON.parse(out.lines.join('\n'))).toEqual(REPORT);
    expect(out.errors).toContain('the host sent no summary of this report that could be read, so the report is printed in full');
  });
});

describe('printable: text from the scanned repository cannot drive the terminal (R42)', () => {
  test.each([
    ['a colour sequence', `${ESC}[1;31mred${ESC}[0m`, 'red'],
    ['a cursor move and a line erase', `kept${ESC}[2K${ESC}[1Aalso`, 'keptalso'],
    ['a window-title command ended by BEL', `${ESC}]0;title${BEL}text`, 'text'],
    ['a hyperlink command ended by ESC backslash', `${ESC}]8;;http://x${ESC}\\link`, 'link'],
    ['an unterminated command', `before${ESC}]0;never ends`, 'before'],
    ['a lone escape', `a${ESC}b`, 'ab'],
    ['a carriage return that would overwrite the line', 'real\rfake', 'real\nfake'],
    ['backspaces, a bell, and a C1 control', `a\b\b${BEL}b${String.fromCharCode(0x9b)}31mc`, 'ab31mc'],
    ['a tab', 'a\tb', 'a b'],
  ])('%s', (_name, given, expected) => {
    expect(printable(given)).toBe(expected);
  });

  test('line breaks and ordinary text are kept', () => {
    expect(printable('one\ntwo — ü')).toBe('one\ntwo — ü');
  });
});
