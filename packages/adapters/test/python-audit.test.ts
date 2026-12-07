/**
 * The Python dependency auditors and the scanners' rule counts (R47). Reports
 * are as osv-scanner 2.2.2 printed them in the pinned image
 * (`docs/decisions/R47.md`). A report is read only when it is whole and
 * covers the lockfile; anything else is never an empty list (I5).
 */
import { describe, expect, test } from 'vitest';
import { AUDITORS, OSV_ADVISORY_HOST, PIP_AUDITOR, SECRET_SCANNER, STATIC_ANALYSIS_SCANNER, UV_AUDITOR } from '../src/index.js';

const HASH = `sha256:${'a'.repeat(64)}`;
const wheel = (name: string, version: string): string => `wheels = [{ url = "https://files.pythonhosted.org/${name}-${version}-py3-none-any.whl", hash = "${HASH}" }]`;
const UV_LOCK = [
  'version = 1',
  '',
  '[[package]]',
  'name = "idna"',
  'version = "3.10"',
  'source = { registry = "https://pypi.org/simple" }',
  wheel('idna', '3.10'),
  '',
  '[[package]]',
  'name = "requests"',
  'version = "2.19.0"',
  'source = { registry = "https://pypi.org/simple" }',
  wheel('requests', '2.19.0'),
  '',
  '[[package]]',
  'name = "target"',
  'version = "0.1.0"',
  'source = { virtual = "." }',
  '',
].join('\n');
const REQUIREMENTS = ['# pinned', `idna==3.10 --hash=${HASH}`, 'Requests==2.19.0 ; python_version >= "3.8" \\', `    --hash=${HASH}`, ''].join('\n');

interface Listed { name: string; version: string; groups?: Array<{ ids: string[]; aliases?: string[] }>; vulnerabilities?: unknown[] }
const report = (packages: Listed[]): string => JSON.stringify({
  results: [{ source: { path: '/workspace/uv.lock', type: 'lockfile' }, packages: packages.map(({ name, version, ...rest }) => ({ package: { name, version, ecosystem: 'PyPI' }, ...rest })) }],
});
const IDNA: Listed = { name: 'idna', version: '3.10' };
const REQUESTS: Listed = {
  name: 'requests', version: '2.19.0', vulnerabilities: [{ id: 'PYSEC-2018-28' }, { id: 'GHSA-x84v-xcm2-53pg' }],
  groups: [{ ids: ['PYSEC-2018-28', 'GHSA-x84v-xcm2-53pg'], aliases: ['CVE-2018-18074', 'GHSA-x84v-xcm2-53pg'] }, { ids: ['PYSEC-2023-74'], aliases: ['CVE-2023-32681'] }],
};

describe('the uv audit', () => {
  test('a whole report is one finding per advisory group, named by its GHSA id and located on the package\'s name line', () => {
    const parsed = UV_AUDITOR.parse(report([IDNA, REQUESTS]), 1, UV_LOCK, '');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.findings.map((f) => [f.rule, f.packageName, f.line]).sort()).toEqual([['GHSA-x84v-xcm2-53pg', 'requests', 10], ['PYSEC-2023-74', 'requests', 10]]);
    expect(parsed.findings.every((f) => /^[0-9a-f]{64}$/u.test(f.fingerprint))).toBe(true);
  });

  test('a report with every package listed and nothing found is an empty list from exit 0', () => {
    expect(UV_AUDITOR.parse(report([IDNA, { name: 'requests', version: '2.19.0' }]), 0, UV_LOCK, '')).toEqual({ ok: true, findings: [] });
  });

  test('a report that omits a package the lockfile pins is not whole, and one at another version does not cover it', () => {
    expect(UV_AUDITOR.parse(report([IDNA]), 0, UV_LOCK, '')).toEqual({ ok: false, unreachable: false });
    expect(UV_AUDITOR.parse(report([IDNA, { name: 'requests', version: '2.32.0' }]), 0, UV_LOCK, '')).toEqual({ ok: false, unreachable: false });
    expect(UV_AUDITOR.parse(JSON.stringify({ results: [] }), 0, UV_LOCK, '')).toEqual({ ok: false, unreachable: false });
  });

  test('an exit that disagrees with the report, or any other exit, is not a whole report', () => {
    expect(UV_AUDITOR.parse(report([IDNA, REQUESTS]), 0, UV_LOCK, '').ok).toBe(false);
    expect(UV_AUDITOR.parse(report([IDNA, { name: 'requests', version: '2.19.0' }]), 1, UV_LOCK, '').ok).toBe(false);
    expect(UV_AUDITOR.parse(report([IDNA, REQUESTS]), 137, UV_LOCK, '')).toEqual({ ok: false, unreachable: false });
    expect(UV_AUDITOR.parse('', 128, UV_LOCK, '')).toEqual({ ok: false, unreachable: false });
  });

  test('a failed request is unreachable, never zero findings', () => {
    const out = 'max retries exceeded: attempt 4: request failed: Post "https://api.osv.dev/v1/querybatch": dial tcp: lookup api.osv.dev: no such host\n';
    expect(UV_AUDITOR.parse(out, 127, UV_LOCK, '')).toEqual({ ok: false, unreachable: true });
  });

  test('advisories listed and not grouped, a package of another ecosystem, and a lockfile that does not read are not whole reports', () => {
    expect(UV_AUDITOR.parse(report([IDNA, { name: 'requests', version: '2.19.0', vulnerabilities: [{ id: 'GHSA-x84v-xcm2-53pg' }] }]), 1, UV_LOCK, '').ok).toBe(false);
    expect(UV_AUDITOR.parse(report([IDNA, REQUESTS]).replace('"PyPI"', '"npm"'), 1, UV_LOCK, '').ok).toBe(false);
    expect(UV_AUDITOR.parse(report([IDNA, REQUESTS]), 1, 'version = 2\n', '').ok).toBe(false);
    expect(UV_AUDITOR.parse(report([IDNA, { ...REQUESTS, groups: [{ ids: ['<script>'] }] }]), 1, UV_LOCK, '').ok).toBe(false);
  });
});

describe('the pip audit', () => {
  test('a finding is located on the requirement line, by the normalised name, across a continuation', () => {
    const parsed = PIP_AUDITOR.parse(report([IDNA, REQUESTS]), 1, REQUIREMENTS, '');
    expect(parsed.ok && parsed.findings.map((f) => [f.rule, f.line])).toEqual(expect.arrayContaining([['GHSA-x84v-xcm2-53pg', 3]]));
  });

  test('the same advisory on the same package is a different finding under each stack', () => {
    const uv = UV_AUDITOR.parse(report([IDNA, REQUESTS]), 1, UV_LOCK, '');
    const pip = PIP_AUDITOR.parse(report([IDNA, REQUESTS]), 1, REQUIREMENTS, '');
    expect(uv.ok && pip.ok && uv.findings[0]?.fingerprint !== pip.findings[0]?.fingerprint).toBe(true);
  });
});

describe('the Python auditors\' declarations', () => {
  test('each reads its lockfile alone, from OSV, with nothing resolved and no configuration looked for', () => {
    for (const auditor of [UV_AUDITOR, PIP_AUDITOR]) {
      expect(auditor.files).toEqual([auditor.lockfile]);
      expect(auditor.advisoryHost).toBe(OSV_ADVISORY_HOST);
      expect(auditor.image).toMatch(/^ghcr\.io\/google\/osv-scanner@sha256:[0-9a-f]{64}$/u);
      const line = auditor.invocation.join(' ');
      for (const flag of [`--lockfile /workspace/${auditor.lockfile}`, '--no-resolve', '--all-packages', '--config /dev/null', '--format json']) expect(line).toContain(flag);
    }
    expect(AUDITORS.map((a) => a.lockfile)).toEqual(['package-lock.json', 'pnpm-lock.yaml', 'uv.lock', 'requirements.txt']);
  });
});

describe('rules that hold no rule (#97)', () => {
  test('gitleaks: the default set, with or without rules of its own, and nothing else (R80)', () => {
    const problem = SECRET_SCANNER.rulesProblem.bind(SECRET_SCANNER);
    const own = '[[rules]]\nid = "pat"\nregex = \'\'\'ghp_[0-9a-zA-Z]{36}\'\'\'\n';
    expect(problem('[extend]\nuseDefault = true\n')).toBeNull();
    expect(problem(`[extend]\nuseDefault = true\n\n${own}`)).toBeNull();
    // Its own rules alone: no secret the default rules report could show they find anything.
    expect(problem(own)).toContain('do not extend the default set');
    expect(problem('title = "none"\n')).toContain('hold no rule');
    expect(problem('')).toContain('hold no rule');
    expect(problem('rules = []\n')).toContain('hold no rule');
    expect(problem('[extend]\nuseDefault = false\n')).toContain('hold no rule');
    expect(problem('[extend]\npath = "/elsewhere.toml"\n')).toContain('hold no rule');
    expect(problem('rules = [1]\n')).toContain('not a rule');
    expect(problem('not toml =')).toBe('are not TOML');
  });

  test('Semgrep: a rules list of at least one rule', () => {
    const problem = STATIC_ANALYSIS_SCANNER.rulesProblem.bind(STATIC_ANALYSIS_SCANNER);
    expect(problem('rules:\n  - id: sink\n    pattern: eval(...)\n    message: m\n    languages: [javascript]\n    severity: ERROR\n')).toBeNull();
    expect(problem('rules: []')).toBe('hold no rule');
    expect(problem('rules:\n')).toBe('hold no rule');
    expect(problem('{}')).toBe('hold no rule');
    expect(problem('# only a comment\n')).toContain('not a mapping');
    expect(problem('rules: [1]')).toContain('not a rule');
    expect(problem('rules: {a: 1}')).toContain('not a rule');
    expect(problem('rules: [')).toBe('are not YAML');
  });
});
