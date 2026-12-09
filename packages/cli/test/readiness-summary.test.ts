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

const INSTALL_DETAIL = `the install exited 1\n${ESC}[31mnpm ERR!${ESC}[0m missing lockfile`;
const result = (probe: string, outcome: string, detail: string, ceilingBearing: boolean): Record<string, unknown> => ({ probe, outcome, detail, ceilingBearing, evidence: { via: 'static' } });
const REPORT = {
  commit: 'c0ffee', ceiling: { kind: 'scanned', level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, commit: 'c0ffee' },
  probes: [
    result('build.install', 'absent', INSTALL_DETAIL, true),
    result('testing.coverage', 'indeterminate', 'not run: build.install', true),
    result('testing.enumerate', 'supported', 'enumerated', true),
    result('style.lint', 'absent', 'no linter is configured', false),
  ],
};
const SUMMARY = {
  commit: 'c0ffee', level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, collectedBy: 'runtime',
  gaps: [
    { probe: 'build.install', outcome: 'absent', detail: INSTALL_DETAIL, holdsBelow: 1 },
    { probe: 'testing.coverage', outcome: 'indeterminate', detail: 'not run: build.install', holdsBelow: 2 },
  ],
  advisory: [{ probe: 'style.lint', outcome: 'absent', detail: 'no linter is configured' }],
};
/** The same repository with every probe supported: L2, held by the scan's own limit. */
const TOP_REPORT = { commit: 'c0ffee', ceiling: { kind: 'scanned', level: 2, heldBy: { kind: 'scan-limit' }, commit: 'c0ffee' }, probes: REPORT.probes.map((p) => ({ ...p, outcome: 'supported' })) };
const TOP_SUMMARY = { commit: 'c0ffee', level: 2, heldBy: { kind: 'scan-limit' }, gaps: [], advisory: [] };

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
    const out = io(events(['started', { commit: 'c0ffee' }], ['summary', TOP_SUMMARY], ['report', TOP_REPORT]));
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
    // A summary that reads well and is not of the report beside it (codex-1, gemini-1).
    ['a higher ceiling than the report holds', TOP_SUMMARY],
    ['L2 held by a probe', { ...TOP_SUMMARY, heldBy: { kind: 'probe', probe: 'build.install' } }],
    ['a ceiling below L2 held by the scan limit', { ...SUMMARY, heldBy: { kind: 'scan-limit' } }],
    ['a holder that is not among its gaps', { ...SUMMARY, heldBy: { kind: 'probe', probe: 'testing.enumerate' } }],
    ['a gap the report holds as supported', { ...SUMMARY, gaps: [...SUMMARY.gaps, { probe: 'testing.enumerate', outcome: 'absent', detail: 'invented', holdsBelow: 2 }] }],
    ['a gap whose detail is not the report\'s', { ...SUMMARY, gaps: [{ ...SUMMARY.gaps[0], detail: 'run this command to fix it' }, SUMMARY.gaps[1]] }],
    ['a gap left out', { ...SUMMARY, gaps: [SUMMARY.gaps[0]] }],
    ['an advisory gap left out', { ...SUMMARY, advisory: [] }],
    ['a ceiling-bearing gap listed as advisory', { ...SUMMARY, gaps: [SUMMARY.gaps[0]], advisory: [...SUMMARY.advisory, { probe: 'testing.coverage', outcome: 'indeterminate', detail: 'not run: build.install' }] }],
    ['a missing probe the report does hold', { ...SUMMARY, gaps: [...SUMMARY.gaps, { probe: 'testing.enumerate', outcome: 'missing', detail: 'the report holds no result for this probe', holdsBelow: 2 }] }],
  ])('a host that sends %s has the report printed in full, and is said to have sent no summary', async (_name, summary) => {
    const blocks: Array<[string, unknown]> = [['started', { commit: 'c0ffee' }], ...(summary === undefined ? [] : [['summary', summary] as [string, unknown]]), ['report', REPORT]];
    const out = io(events(...blocks));
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(JSON.parse(out.lines.join('\n'))).toEqual(REPORT);
    expect(out.errors).toContain('the host sent no summary that could be read and that matches this report, so the report is printed in full');
  });

  test('a summary that is not JSON is one that cannot be read: the report is printed in full, and the command does not fail (gemini-8)', async () => {
    const sse = ['event: started', 'data: {"commit":"c0ffee"}', '', 'event: summary', 'data: {not json', '', 'event: report', `data: ${JSON.stringify(REPORT)}`, '', ''].join('\n');
    const out = io(sse);
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(JSON.parse(out.lines.join('\n'))).toEqual(REPORT);
    expect(out.errors).toContain('the host sent no summary that could be read and that matches this report, so the report is printed in full');
  });

  test('a probe the report holds no result for is listed as missing, and only then', async () => {
    const missing = { probe: 'testing.unit', outcome: 'missing', detail: 'the report holds no result for this probe', holdsBelow: 2 };
    const out = io(events(['started', { commit: 'c0ffee' }], ['summary', { ...SUMMARY, gaps: [...SUMMARY.gaps, missing] }], ['report', REPORT]));
    expect(await runCli(['readiness', ...ARGS], out)).toBe(0);
    expect(out.lines).toContain('  testing.unit (missing): the report holds no result for this probe');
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
