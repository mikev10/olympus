/**
 * R47: security scanning beyond TypeScript. The Python dependency audit runs
 * in the nightly sweep beside npm's and pnpm's, and a scanner whose rules
 * hold no rule is refused before it scans.
 *
 * Two assertions run the pinned images on a real daemon: the audit against
 * OSV through the sandbox's proxy, and each scanner over the empty rules the
 * admission check refuses, so that check is held to what the scanner does.
 * The rest drive the nightly jobs over the recording provider, where what is
 * asserted is what the jobs asked a sandbox for.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckSpec, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { EgressLog } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly, type RigOptions } from './nightly.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

const HASH = '63b52e3c866428a224f97cab011de738c36aec0185aa91cfacd418b5d58911d1';
/** requests 2.19.0, which GHSA-x84v-xcm2-53pg (CVE-2018-18074) has named since 2018. Line 5 names it. */
const UV_LOCK = [
  'version = 1',
  'requires-python = ">=3.12"',
  '',
  '[[package]]',
  'name = "requests"',
  'version = "2.19.0"',
  'source = { registry = "https://pypi.org/simple" }',
  `wheels = [{ url = "https://files.pythonhosted.org/packages/requests-2.19.0-py2.py3-none-any.whl", hash = "sha256:${HASH}" }]`,
  '',
].join('\n');
/** The same package as pip installs it by hash, behind a comment and across a continuation. Line 2 names it. */
const REQUIREMENTS = ['# pinned', 'requests==2.19.0 \\', `    --hash=sha256:${HASH}`, ''].join('\n');
const ADVISORY = 'GHSA-x84v-xcm2-53pg';
export const OSV: NonNullable<RigOptions['nightly']> = { scanners: [{ kind: 'secret-scan', config: null }], advisoryHost: 'api.osv.dev' };
const OSV_REACHED: EgressLog = { kind: 'proxied', connections: [{ verdict: 'tunnelled', host: 'api.osv.dev', at: '2026-11-02T03:00:01.000Z' }] };

export const UV_TREE = { 'pyproject.toml': '[project]\nname = "target"\nversion = "0.1.0"\n', 'uv.lock': UV_LOCK, 'target.py': 'VALUE = 1\n' };
export const PIP_TREE = { 'requirements.txt': REQUIREMENTS, 'target.py': 'VALUE = 1\n' };

/** osv-scanner's report for `requests` 2.19.0, with every package listed, as 2.2.2 printed it. */
function osvReport(packages: ReadonlyArray<{ name: string; version: string; ids?: readonly string[] }>): string {
  return JSON.stringify({
    results: [{
      source: { path: '/workspace/uv.lock', type: 'lockfile' },
      packages: packages.map((p) => ({
        package: { name: p.name, version: p.version, ecosystem: 'PyPI' },
        ...(p.ids === undefined ? {} : { vulnerabilities: p.ids.map((id) => ({ id })), groups: [{ ids: p.ids, aliases: p.ids }] }),
      })),
    }],
  });
}
const FOUND = osvReport([{ name: 'requests', version: '2.19.0', ids: ['PYSEC-2018-28', ADVISORY] }]);

async function pythonRig(prefix: string, audit: { stdout: string; exitCode: number }, body: Parameters<typeof withNightly>[2], options: RigOptions = {}): Promise<void> {
  const { PYTHON_AUDIT_IMAGE } = await adapters();
  await withNightly(prefix, audit, body, { tree: UV_TREE, auditImage: PYTHON_AUDIT_IMAGE, auditEgress: OSV_REACHED, nightly: OSV, ...options });
}

const PYTHON_AUDIT_FINDS_ADVISORY = runtime({
  id: 'I8.python-audit-finds-a-known-advisory',
  title:
    "the nightly sweep audits a uv.lock and a hashed requirements.txt with the pinned osv-scanner on a real daemon: a package a published advisory names is recorded by the advisory's GHSA id and the lockfile line that names the package, the record says which lockfile and stack were audited, and the audit's proxy opened api.osv.dev and no other host",
  timeoutMs: 600_000,
  run: async () => {
    for (const [stack, lockfile, tree, line] of [['uv', 'uv.lock', UV_TREE, '5'], ['pip', 'requirements.txt', PIP_TREE, '2']] as const) {
      await withNightly(`r47-real-${stack}-`, { stdout: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
        await intake.fire(policy, SECURITY, '2026-11-02');
        const record = await recordOn(vault, 'security', '2026-11-02');
        if (record.security?.ran.includes('dependency-audit') !== true) throw new Error(`R47: the ${stack} audit did not run to its end: ${JSON.stringify(record.outcome)}`);
        if (record.security.audited?.lockfile !== lockfile || record.security.audited.stack !== stack) throw new Error(`R47: the record says ${JSON.stringify(record.security.audited)} was audited`);
        const candidates = (await vault.readTriggerDecisions()).flatMap((e) => (e.decision.source === 'nightly:security' && e.candidate !== null ? [e.candidate.extracted] : []));
        const named = candidates.find((c) => c.scanner === 'dependency-audit' && c.rule === ADVISORY);
        if (named === undefined) throw new Error(`R47: ${ADVISORY} was not found in ${lockfile}; the audit found ${JSON.stringify(candidates.map((c) => c.rule))}`);
        if (named.path !== lockfile || named.line !== line) throw new Error(`R47: ${ADVISORY} is located at ${String(named.path)}:${String(named.line)}, not ${lockfile}:${line}`);
        const egress = record.security.egress.find((e) => e.part === 'dependency-audit')?.log;
        if (egress?.kind !== 'proxied') throw new Error(`R47: the audit's egress is ${JSON.stringify(egress)}`);
        const hosts = [...new Set(egress.connections.filter((c) => c.verdict !== 'refused').map((c) => c.host))];
        if (JSON.stringify(hosts) !== '["api.osv.dev"]') throw new Error(`R47: the audit reached ${JSON.stringify(hosts)}`);
      }, { tree, nightly: OSV, real: true });
    }
  },
});

const PYTHON_AUDIT_SANDBOX = runtime({
  id: 'I3.python-audit-sandbox-holds-the-lockfile-alone',
  title:
    "the Python audit's sandbox holds the lockfile and no other file of the tree, read-only, in the pinned image, with egress to api.osv.dev alone; an osv-scanner.toml the repository commits, which would tell the scanner to ignore a package, never reaches it, and the scanner is told to read its configuration from an empty file and to resolve nothing",
  run: async () => {
    const { PYTHON_AUDIT_IMAGE } = await adapters();
    await pythonRig('r47-sandbox-', { stdout: FOUND, exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const audits = sandbox.provisioned.filter((p) => p.spec.image === PYTHON_AUDIT_IMAGE);
      const [audit] = audits;
      if (audits.length !== 1 || audit === undefined) throw new Error(`R47: ${String(audits.length)} Python audit sandboxes were provisioned`);
      if (JSON.stringify(audit.listed) !== '["uv.lock"]') throw new Error(`I3: the audit was given ${JSON.stringify(audit.listed)}`);
      const { egress, mounts } = audit.spec;
      if (egress.mode !== 'allowlist' || JSON.stringify(egress.allow) !== '["api.osv.dev"]') throw new Error(`I4: the audit's egress is ${JSON.stringify(egress)}`);
      if (mounts.workspace.mode !== 'ro' || mounts.others.length !== 0) throw new Error('I4: the audit has a writable or a second mount');
      const line = sandbox.execs.map((e) => e.join(' ')).find((e) => e.includes('/osv-scanner'));
      for (const flag of ['--lockfile /workspace/uv.lock', '--no-resolve', '--all-packages', '--config /dev/null']) {
        if (line?.includes(flag) !== true) throw new Error(`I3: the audit ran without ${flag}: ${String(line)}`);
      }
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.security?.audited?.stack !== 'uv') throw new Error(`R47: the record says ${JSON.stringify(record.security?.audited)} was audited`);
    }, { files: { 'osv-scanner.toml': '[[PackageOverrides]]\nname = "requests"\nignore = true\n' } });
  },
});

/** The sweep's refusal of the dependency audit, or a failure naming what it did instead. */
async function auditRefusal(prefix: string, audit: { stdout: string; exitCode: number }, options: RigOptions = {}): Promise<{ cause: string; provisioned: number }> {
  const { PYTHON_AUDIT_IMAGE } = await adapters();
  let out: { cause: string; provisioned: number } | undefined;
  await pythonRig(prefix, audit, async ({ vault, intake, policy, sandbox }) => {
    await intake.fire(policy, SECURITY, '2026-11-02');
    const record = await recordOn(vault, 'security', '2026-11-02');
    const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'dependency-audit') : undefined;
    if (refusal === undefined) throw new Error(`I5: the audit was not refused: ${JSON.stringify(record.outcome)}`);
    if (record.security?.ran.includes('dependency-audit') === true) throw new Error('I5: a refused audit is recorded as having run');
    out = { cause: refusal.cause, provisioned: sandbox.provisioned.filter((p) => p.spec.image === PYTHON_AUDIT_IMAGE).length };
  }, options);
  if (out === undefined) throw new Error('R47: the rig did not run');
  return out;
}

const PYTHON_AUDIT_REFUSALS = runtime({
  id: 'I5.python-audit-is-refused-not-read-as-clean',
  title:
    'a Python audit is refused, never recorded as having found nothing, when its advisory host cannot be reached, when its exit code disagrees with what its report found, when its report omits a package the lockfile pins, and when its proxy recorded no connection to the advisory host',
  run: async () => {
    const unreachable = 'max retries exceeded: attempt 4: request failed: Post "https://api.osv.dev/v1/querybatch": dial tcp: lookup api.osv.dev: no such host\n';
    const clean = osvReport([{ name: 'requests', version: '2.19.0' }]);
    const cases: ReadonlyArray<readonly [string, { stdout: string; exitCode: number }, string, RigOptions]> = [
      ['unreachable', { stdout: unreachable, exitCode: 127 }, 'advisory-unreachable', {}],
      ['findings-exit-0', { stdout: FOUND, exitCode: 0 }, 'audit-failed', {}],
      ['clean-exit-1', { stdout: clean, exitCode: 1 }, 'audit-failed', {}],
      ['omitted-package', { stdout: osvReport([{ name: 'idna', version: '3.10' }]), exitCode: 0 }, 'audit-failed', {}],
      ['empty-report', { stdout: JSON.stringify({ results: [] }), exitCode: 0 }, 'audit-failed', {}],
      ['no-contact', { stdout: clean, exitCode: 0 }, 'advisory-unreachable', { auditEgress: { kind: 'proxied', connections: [] } }],
    ];
    for (const [name, audit, cause, options] of cases) {
      const refused = await auditRefusal(`r47-${name}-`, audit, options);
      if (refused.cause !== cause) throw new Error(`I5: ${name} was refused as ${refused.cause}, not ${cause}`);
    }
  },
});

const AUDIT_HOST_IS_THE_AUDITORS = runtime({
  id: 'I4.audit-runs-only-on-its-own-advisory-host',
  title:
    "an audit whose policy grants another auditor's advisory host is refused before any sandbox is provisioned, so no audit sandbox is ever granted a host its auditor does not ask; and the hosts a policy may name are exactly the hosts the auditors declare",
  run: async () => {
    const refused = await auditRefusal('r47-host-', { stdout: FOUND, exitCode: 1 }, { nightly: { scanners: [{ kind: 'secret-scan', config: null }], advisoryHost: 'registry.npmjs.org' } });
    if (refused.cause !== 'advisory-unreachable') throw new Error(`I4: a uv audit under npm's host was refused as ${refused.cause}`);
    if (refused.provisioned !== 0) throw new Error(`I4: ${String(refused.provisioned)} sandboxes were provisioned for an audit whose host the policy does not grant`);
    const { AUDITORS } = await adapters();
    const { ADVISORY_HOSTS } = await import('@olympus-ai/core');
    const declared = [...new Set(AUDITORS.map((a) => a.advisoryHost))].sort();
    if (JSON.stringify(declared) !== JSON.stringify([...ADVISORY_HOSTS].sort())) {
      throw new Error(`I4: a policy may grant ${JSON.stringify(ADVISORY_HOSTS)}, and the auditors read ${JSON.stringify(declared)}`);
    }
  },
});

const GITLEAKS_NO_RULES = 'title = "no rules"\n';
/** A rule of its own beside the default set, which every configuration extends since R80. */
const GITLEAKS_ONE_RULE = '[extend]\nuseDefault = true\n\n[[rules]]\nid = "own-token"\nregex = \'\'\'MYCO-[0-9]{12}\'\'\'\n';
const SEMGREP_NO_RULES = 'rules: []\n';
const SEMGREP_ONE_RULE = 'rules:\n  - id: os-system\n    pattern: os.system(...)\n    message: shell\n    languages: [python]\n    severity: ERROR\n';
/** A token gitleaks' default rules call a GitHub personal access token. It grants nothing. */
const PAT = 'ghp_8fK2mQ9xLp4vT7wZr1YbN3cJ6hD0sA5eU2iO';

function nightlyYaml(scanner: string): string {
  return [
    'triggers:',
    '  nightly:',
    '    advisoryHost: registry.npmjs.org',
    '    scanners:',
    scanner,
    '',
  ].join('\n');
}

const EMPTY_RULES_REFUSED = runtime({
  id: 'I5.scanner-rules-holding-no-rule-are-refused-at-admission',
  title:
    "a security check or a nightly scanner whose pinned rules hold no rule is refused before any scan: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned; the same rules with one rule are admitted",
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE, STATIC_ANALYSIS_IMAGE } = await adapters();
    const checks = (secret: string | null, rules: string): CheckSpec[] => [
      { id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config: secret, required: true, timeoutMs: 120_000 },
      { id: 'static-analysis', kind: 'static-analysis', image: STATIC_ANALYSIS_IMAGE, config: rules, required: true, timeoutMs: 300_000 },
    ];
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: SCANNERS.staticAnalysis };
    for (const [secret, rules, at] of [[GITLEAKS_NO_RULES, SEMGREP_ONE_RULE, 'manifest.checks[0].config'], [null, SEMGREP_NO_RULES, 'manifest.checks[1].config'], ['', SEMGREP_ONE_RULE, 'manifest.checks[0].config']] as const) {
      const problems = securityProblems(checks(secret, rules), scanners);
      if (problems.length !== 1 || problems[0]?.path !== at) throw new Error(`I5: admission said ${JSON.stringify(problems)} of rules holding no rule at ${at}`);
    }
    for (const [secret, rules] of [[GITLEAKS_ONE_RULE, SEMGREP_ONE_RULE], [null, SEMGREP_ONE_RULE], ['[extend]\nuseDefault = true\n', SEMGREP_ONE_RULE]] as const) {
      const problems = securityProblems(checks(secret, rules), scanners);
      if (problems.length !== 0) throw new Error(`I5: admission refused rules that hold a rule: ${JSON.stringify(problems)}`);
    }

    // A policy file: the validator reads the rules as text, and the load holds them to the scanner's count.
    const base = Buffer.from(await (await import('node:fs/promises')).readFile(new URL('../../../../examples/policy.yaml', import.meta.url)));
    const withNightlyBlock = (scanner: string): Uint8Array => {
      const text = base.toString('utf8');
      if (!/^triggers:\n/mu.test(text)) throw new Error('R47: the example policy has no triggers block to extend');
      return Buffer.from(text.replace(/^triggers:\n/mu, nightlyYaml(scanner)));
    };
    const loads = [
      ['    - { kind: secret-scan, config: "title = \\"no rules\\"\\n" }', false],
      ['    - { kind: static-analysis, config: "rules: []" }', false],
      ['    - { kind: static-analysis, config: "rules:\\n  - id: os-system\\n    pattern: os.system(...)\\n    message: shell\\n    languages: [python]\\n    severity: ERROR\\n" }', true],
      ['    - { kind: secret-scan, config: null }', true],
    ] as const;
    for (const [scanner, admitted] of loads) {
      const loaded = parsePolicyYaml(withNightlyBlock(scanner));
      if (loaded.ok !== admitted) throw new Error(`I5: a policy file with nightly scanner ${scanner.trim()} ${loaded.ok ? 'loaded' : `was refused: ${loaded.message}`}`);
      if (!loaded.ok && (loaded.code !== 'invalid-policy' || !loaded.message.includes('triggers.nightly.scanners[0].config'))) {
        throw new Error(`I5: the refusal does not name the scanner's rules: ${loaded.code}: ${loaded.message}`);
      }
    }

    // A resolved policy handed to the sweep: refused there, and no scan sandbox exists.
    await withNightly('r47-empty-rules-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
      const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config: GITLEAKS_NO_RULES }], advisoryHost: 'registry.npmjs.org' });
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'secret-scan') : undefined;
      if (refusal?.detail.includes('hold no rule') !== true) throw new Error(`I5: a secret scan over no rule was not refused for its rules: ${JSON.stringify(record.outcome)}`);
      if (record.security?.ran.includes('secret-scan') === true) throw new Error('I5: a scan over no rule is recorded as having run');
      if (sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error('I5: a sandbox was provisioned for a scan over no rule');
    });
  },
});

const EMPTY_RULES_REAL_SCANNERS = runtime({
  id: 'I8.empty-rules-check-agrees-with-the-real-scanners',
  title:
    "the pinned gitleaks, given a configuration with no rule and no extension of the default set, reports nothing over a tree that holds a token its default rules report, the secret the runtime seeds included, so its scan is refused (R80), which is why such rules are refused before a scan; and every rules text the admission check accepts is one the pinned scanner runs to a whole report, while Semgrep over an empty rule list does not complete",
  timeoutMs: 600_000,
  run: async () => {
    const { scanTree, SCANNERS, scannerFor } = await api();
    const { SECRET_SCAN_IMAGE, STATIC_ANALYSIS_IMAGE } = await adapters();
    const user = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };
    await withProvider('conformance-r47-rules-', async (provider, dirs, base) => {
      const tree = dirs.workspace;
      await writeFile(join(tree, 'x.py'), `import os\nTOKEN = '${PAT}'\nos.system(TOKEN)\n`);
      let n = 0;
      const scan = async (kind: 'secret-scan' | 'static-analysis', config: string | null): Promise<number | null | 'could-not-find'> => {
        const scratch = join(base, `scratch-${String(n += 1)}`);
        await mkdir(scratch, { recursive: true });
        const check: SecurityCheckSpec = { id: kind, kind, image: kind === 'secret-scan' ? SECRET_SCAN_IMAGE : STATIC_ANALYSIS_IMAGE, config, required: true, timeoutMs: 300_000 };
        const outcome = await scanTree({
          sandbox: provider, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
          check, scanner: scannerFor(kind, SCANNERS), limits: { cpus: 1, memoryMb: 1024, pids: 256 }, user, installed: [],
        });
        // A report without the secret the runtime seeded is a scan that ran and could find nothing (R80).
        if (!outcome.ok && outcome.reason.includes('did not report the secret the runtime seeded')) return 'could-not-find';
        if (!outcome.ok) throw new Error(`R47: the ${kind} scan did not run: ${outcome.reason}`);
        return outcome.result.findings === null ? null : outcome.result.findings.length;
      };
      const cases: ReadonlyArray<readonly ['secret-scan' | 'static-analysis', string | null, number | null | 'could-not-find']> = [
        // The hole: a completed scan, nothing found, over a tree holding the token and the seeded secret.
        ['secret-scan', GITLEAKS_NO_RULES, 'could-not-find'],
        ['secret-scan', null, 1],
        ['secret-scan', GITLEAKS_ONE_RULE, 1],
        // Semgrep does not complete over no rule; the admission check says so before it runs.
        ['static-analysis', SEMGREP_NO_RULES, null],
        ['static-analysis', SEMGREP_ONE_RULE, 1],
      ];
      for (const [kind, config, expected] of cases) {
        const found = await scan(kind, config);
        if (found !== expected) throw new Error(`R47: the pinned ${kind} scanner over ${JSON.stringify(config)} reported ${String(found)} findings, not ${String(expected)}`);
        const scanner = scannerFor(kind, SCANNERS);
        const refused = config !== null && scanner.rulesProblem(config) !== null;
        // Refused exactly where the scanner would find nothing in a tree that holds something, or would not complete.
        if (refused !== (expected !== 1)) throw new Error(`R47: the admission check ${refused ? 'refuses' : 'admits'} ${JSON.stringify(config)}, and the scanner reported ${String(found)}`);
      }
    });
  },
});

export const R47_I3: readonly LocalAssertion[] = [PYTHON_AUDIT_SANDBOX];
export const R47_I4: readonly LocalAssertion[] = [AUDIT_HOST_IS_THE_AUDITORS];
export const R47_I5: readonly LocalAssertion[] = [PYTHON_AUDIT_REFUSALS, EMPTY_RULES_REFUSED];
export const R47_I8: readonly LocalAssertion[] = [PYTHON_AUDIT_FINDS_ADVISORY, EMPTY_RULES_REAL_SCANNERS];
