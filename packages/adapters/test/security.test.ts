import { describe, expect, test } from 'vitest';
import {
  gitleaksMatches, markersIn, newFindings, parseGitleaksReport, parseSemgrepReport, SCAN_PROOF_FILE, SECRET_SCANNER, SEEDED_SECRET, semgrepScanned, STAND_IN_SECRET_SCANNER,
  STATIC_ANALYSIS_SCANNER, staticFingerprint, treeRelative,
} from '../src/index.js';

describe('a scan that could find nothing (R80)', () => {
  test('Semgrep\'s scanned list is read as the tree names it, and its absence is not an empty list', () => {
    expect(semgrepScanned(JSON.stringify({ results: [], errors: [], paths: { scanned: ['/workspace/a.py', './b/c.ts'] } }))).toEqual(['a.py', 'b/c.ts']);
    expect(semgrepScanned(JSON.stringify({ results: [], errors: [], paths: { scanned: [] } }))).toEqual([]);
    expect(semgrepScanned(JSON.stringify({ results: [], errors: [] }))).toBeUndefined();
    expect(semgrepScanned(JSON.stringify({ paths: { scanned: [1] } }))).toBeUndefined();
    expect(semgrepScanned('not json')).toBeUndefined();
  });

  test('each secret scanner seeds a secret of the shape it reports, and the static-analysis scanner writes its own empty ignore file', () => {
    expect(SECRET_SCANNER.proof?.files[0]).toBe(SCAN_PROOF_FILE);
    expect(SECRET_SCANNER.proof?.text).toMatch(/^TOKEN=ghp_[0-9a-zA-Z]{36}\n$/);
    expect(STAND_IN_SECRET_SCANNER.proof?.text).toMatch(SEEDED_SECRET);
    expect(STATIC_ANALYSIS_SCANNER.proof).toBeNull();
    expect(STATIC_ANALYSIS_SCANNER.ownInTree).toEqual([{ name: '.semgrepignore', text: '' }]);
    expect(STATIC_ANALYSIS_SCANNER.inTreeConfig).toContain('.semgrepignore');
  });
});

describe('security scanner reports (R17)', () => {
  test('a gitleaks report becomes findings with the runtime\'s fingerprint, and a redacted or malformed one is no report', () => {
    const report = JSON.stringify([{ RuleID: 'github-pat', File: '/workspace/src/a.ts', StartLine: 3, StartColumn: 9, Match: 'key=ghp_x', Secret: 'ghp_x' }]);
    const [finding] = parseGitleaksReport(report) ?? [];
    expect(finding).toMatchObject({ rule: 'github-pat', location: { path: 'src/a.ts', line: 3, column: null } });
    expect(finding?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(finding)).not.toContain('ghp_x');
    expect(parseGitleaksReport(JSON.stringify([{ RuleID: 'r', File: 'a', StartLine: 1, StartColumn: 1, Match: 'REDACTED', Secret: 'REDACTED' }]))).toBeUndefined();
    expect(parseGitleaksReport('not json')).toBeUndefined();
    // R119: what a match is and where it starts are read with it, and the place is the runtime's to find.
    expect(gitleaksMatches(report)).toEqual([{ finding, file: 'src/a.ts', text: 'key=ghp_x', secret: 'ghp_x', fromRead: 8, fromLine: 7 }]);
    const entry = { RuleID: 'r', File: 'a', StartLine: 1, StartColumn: 1, Match: 'm', Secret: 'm' };
    expect(gitleaksMatches(JSON.stringify([entry]))).toHaveLength(1);
    for (const damaged of [{ StartColumn: undefined }, { StartColumn: 0 }, { StartColumn: 1.5 }, { StartLine: 0 }, { Match: undefined }]) {
      expect(gitleaksMatches(JSON.stringify([{ ...entry, ...damaged }]))).toBeUndefined();
      expect(parseGitleaksReport(JSON.stringify([{ ...entry, ...damaged }]))).toBeUndefined();
    }
    expect(parseGitleaksReport('[]')).toEqual([]);
  });

  test('codex-4: a secret a file is named after leaves the report as its fingerprint, in every finding\'s path', () => {
    const secret = 'ghp_8fK2mQ9xLp4vT7wZr1YbN3cJ6hD0sA5eU2iO';
    const report = JSON.stringify([
      { RuleID: 'github-pat', File: `/workspace/${secret}.ts`, StartLine: 1, StartColumn: 1, Match: secret, Secret: secret },
      { RuleID: 'other', File: `/workspace/notes/${secret}/b.txt`, StartLine: 2, StartColumn: 2, Match: 'abc-unrelated-value', Secret: 'abc-unrelated-value' },
    ]);
    const findings = parseGitleaksReport(report) ?? [];
    expect(findings).toHaveLength(2);
    expect(JSON.stringify(findings)).not.toContain(secret);
    expect(findings[0]?.location.path).toBe(`[redacted:${findings[0]?.fingerprint ?? ''}].ts`);
    expect(findings[1]?.location.path).toBe(`notes/[redacted:${findings[0]?.fingerprint ?? ''}]/b.txt`);
  });

  test('a semgrep report with an error, or with its matched code withheld, is no report', () => {
    const result = { check_id: 'rules.no-eval', path: './x.ts', start: { line: 2, col: 3 }, extra: { lines: '  eval(x);' } };
    expect(parseSemgrepReport(JSON.stringify({ results: [result], errors: [] }))).toEqual([
      { rule: 'rules.no-eval', location: { path: 'x.ts', line: 2, column: 3 }, fingerprint: staticFingerprint('rules.no-eval', 'x.ts', 'eval(x);') },
    ]);
    expect(parseSemgrepReport(JSON.stringify({ results: [result], errors: [{ message: 'parse error' }] }))).toBeUndefined();
    // R119: a finding with no column is one whose place is not known.
    expect(parseSemgrepReport(JSON.stringify({ results: [{ ...result, start: { line: 2 } }], errors: [] }))).toBeUndefined();
    expect(parseSemgrepReport(JSON.stringify({ results: [{ ...result, extra: { lines: 'requires login' } }], errors: [] }))).toBeUndefined();
  });

  test('findings are compared by count, so a copy of a base finding is new and a move is not', () => {
    const f = (fingerprint: string, line: number) => ({ rule: 'r', location: { path: 'a', line, column: line }, fingerprint });
    expect(newFindings([f('x', 1)], [f('x', 9)])).toEqual([]);
    expect(newFindings([f('x', 1)], [f('x', 1), f('x', 2)])).toEqual([f('x', 2)]);
    expect(newFindings([], [f('y', 1)])).toEqual([f('y', 1)]);
  });

  test('markers match case-insensitively, and a report path is made tree-relative', () => {
    expect(markersIn('const a = 1; // NOSEMGREP', ['nosem'])).toEqual(['nosem']);
    expect(markersIn('const a = 1;', ['gitleaks:allow'])).toEqual([]);
    expect(treeRelative('.\\src\\a.ts')).toBe('src/a.ts');
    expect(treeRelative('/workspace/b.ts')).toBe('b.ts');
  });
});
