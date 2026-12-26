/**
 * The assertions R1 owns, over `@olympus-ai/readiness`: that a readiness
 * ceiling only ever lowers (I4), that an indeterminate probe derives as an
 * absent one and a refusal names the term that bound it (I5), and that every
 * probe declared ceiling-bearing has an assertion that fails when the probe
 * is deleted (I8). The compile-error assertions read fixtures under
 * fixtures/types; the one that scans a repository needs a Docker daemon and
 * fails without one, for the reason `local-sandbox.ts` gives.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { AutonomyLevel, Policy, RoleId, StationId } from '@olympus-ai/core';
import type { ProbeEvidence, ProbeId, ProbeOutcome, ProbeResult, ReadinessCeiling, ReadinessReport, ScanOptions } from '@olympus-ai/readiness';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import { compileError, runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { withProvider } from './local-sandbox.js';
import { BUILD_CAP, GRANTED_ROLE, ROLE_CEILING, grantingDocument } from './policy.js';

const run = promisify(execFile);
const readiness = () => import('@olympus-ai/readiness');
const LEVELS: readonly AutonomyLevel[] = [0, 1, 2, 3];
const OUTCOMES: readonly ProbeOutcome[] = ['supported', 'absent', 'indeterminate'];
/** This process's uid where the host has uids: a root-owned file a scan cannot remove fails it (D-P6-10, D-R1-23). */
const RUNTIME_USER = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };

/** A result the runtime would have built, with static evidence: derivation reads only the outcome. */
function result(probe: ProbeId, outcome: ProbeOutcome): ProbeResult {
  return {
    probe,
    pillar: 'testing',
    ceilingBearing: true,
    outcome,
    detail: `fixture: ${probe} ${outcome}`,
    evidence: { via: 'static', read: 'fixture' },
    collectedBy: 'runtime',
  };
}

/** Every assignment of an outcome to each probe, as result arrays. 3^n of them. */
function* permutations(probes: readonly ProbeId[]): Generator<ProbeResult[]> {
  const total = OUTCOMES.length ** probes.length;
  for (let n = 0; n < total; n++) {
    let rest = n;
    const out: ProbeResult[] = [];
    for (const probe of probes) {
      out.push(result(probe, OUTCOMES[rest % OUTCOMES.length] ?? 'absent'));
      rest = Math.floor(rest / OUTCOMES.length);
    }
    yield out;
  }
}

/** Every policy shape the attribution has to tell apart: each cap from L0 to L3, the station cap set or not. */
function policies(base: Policy): Policy[] {
  const out: Policy[] = [];
  const role = base.roles[GRANTED_ROLE];
  if (role === undefined) throw new Error('readiness fixture: the granting document lost its role');
  for (const globalCap of LEVELS) {
    for (const stationCap of [undefined, ...LEVELS]) {
      for (const autonomyCeiling of LEVELS) {
        out.push({
          ...base,
          globalCap,
          stationCaps: stationCap === undefined ? {} : { build: stationCap },
          roles: { ...base.roles, [GRANTED_ROLE]: { ...role, autonomyCeiling } },
        });
      }
    }
  }
  return out;
}

export const READINESS_OUTCOME_IS_RUNTIME_DERIVED: LocalAssertion = compileError({
  id: 'I2.readiness-outcome-is-runtime-derived',
  title:
    "ProbeResult and ReadinessReport carry collectedBy: 'runtime' and no other value, and no field of either can be written after it is built; an outcome labelled as a model's or a driver's does not typecheck. A shape check: the label is a literal any caller can write, so where an outcome came from rests on scan() being what builds it, not on this type",
  fixture: 'i2/readiness-outcome-is-runtime-derived.ts',
});

export const READINESS_NEVER_RAISES_A_CAP: LocalAssertion = runtime({
  id: 'I4.readiness-never-raises-a-cap',
  title:
    'over every outcome permutation of the ceiling-bearing probes the derived ceiling is L0-L2, never L3; and over every derived ceiling, policy cap, and requested level, the four-term resolver grants only what the policy engine alone grants, at the same level, and never above the readiness ceiling',
  run: async () => {
    const { CEILING_BEARING, deriveCeiling, resolveWithReadiness, NOT_SCANNED } = await readiness();
    const { StrictPolicyEngine } = await import('@olympus-ai/core');
    const engine = new StrictPolicyEngine();

    const ceilings = new Map<string, ReadinessCeiling>([['not-scanned', NOT_SCANNED]]);
    for (const results of permutations(CEILING_BEARING)) {
      const derived = deriveCeiling(results);
      if (!([0, 1, 2] as number[]).includes(derived.level)) {
        throw new Error(`I4: a scan derived L${String(derived.level)}; no scan may derive above L2`);
      }
      const key = `${String(derived.level)}:${derived.heldBy.kind === 'probe' ? derived.heldBy.probe : 'scan-limit'}`;
      if (!ceilings.has(key)) ceilings.set(key, { kind: 'scanned', ...derived, commit: 'fixture' });
    }
    if (![...ceilings.values()].some((c) => c.kind === 'scanned' && c.level === 2)) {
      throw new Error('I4 control: no permutation derived L2, so the derivation lowers everything and proves nothing');
    }

    const station: StationId = 'build';
    for (const policy of policies(engine.resolvePolicy(grantingDocument()))) {
      for (const requested of LEVELS) {
        const alone = engine.resolveAutonomy(requested, station, GRANTED_ROLE, policy);
        for (const ceiling of ceilings.values()) {
          const four = resolveWithReadiness(engine, requested, station, GRANTED_ROLE, policy, ceiling);
          if (!four.ok) continue;
          if (!alone.ok) {
            throw new Error(`I4: readiness granted L${String(requested)} the policy engine refused (${alone.detail})`);
          }
          if (four.level !== alone.level) {
            throw new Error(`I4: readiness changed a granted level from L${String(alone.level)} to L${String(four.level)}`);
          }
          if (ceiling.kind === 'scanned' && four.level > ceiling.level) {
            throw new Error(`I4: L${String(four.level)} was granted above a readiness ceiling of L${String(ceiling.level)}`);
          }
        }
        // An absent scan leaves the other three terms exactly as they were.
        const unscanned = resolveWithReadiness(engine, requested, station, GRANTED_ROLE, policy, NOT_SCANNED);
        if (unscanned.ok !== alone.ok || (unscanned.ok && alone.ok && unscanned.level !== alone.level)) {
          throw new Error(`I4: an unscanned repository resolved L${String(requested)} differently from the policy alone`);
        }
      }
    }
  },
});

export const ABSENT_SCAN_IS_NOT_A_PASS: LocalAssertion = compileError({
  id: 'I4.absent-scan-is-not-a-pass',
  title:
    "the readiness term is a required parameter with an explicit 'not-scanned' state: omitting it, passing undefined, or passing a possibly-absent report's ceiling does not typecheck, a level is unreachable before narrowing to a scan, and a scanned ceiling cannot carry L3",
  fixture: 'i4/absent-scan-is-not-a-pass.ts',
});

export const INDETERMINATE_PROBE_LOWERS: LocalAssertion = runtime({
  id: 'I5.indeterminate-probe-lowers',
  title:
    'for each ceiling-bearing probe and every outcome permutation of the others, the probe indeterminate derives exactly the ceiling and holding probe it derives absent, and never above what it derives supported',
  run: async () => {
    const { CEILING_BEARING, deriveCeiling } = await readiness();
    for (const probe of CEILING_BEARING) {
      const others = CEILING_BEARING.filter((p) => p !== probe);
      for (const rest of permutations(others)) {
        const indeterminate = deriveCeiling([...rest, result(probe, 'indeterminate')]);
        const absent = deriveCeiling([...rest, result(probe, 'absent')]);
        const supported = deriveCeiling([...rest, result(probe, 'supported')]);
        if (indeterminate.level !== absent.level || JSON.stringify(indeterminate.heldBy) !== JSON.stringify(absent.heldBy)) {
          throw new Error(
            `I5: ${probe} indeterminate derived L${String(indeterminate.level)} ${JSON.stringify(indeterminate.heldBy)}, ` +
            `absent derived L${String(absent.level)} ${JSON.stringify(absent.heldBy)}`,
          );
        }
        if (indeterminate.level > supported.level) {
          throw new Error(`I5: ${probe} indeterminate derived above the same probe supported`);
        }
      }
    }
    // A probe the results do not carry at all is not supported, and is named.
    const missing = deriveCeiling([]);
    if (missing.level !== 0 || missing.heldBy.kind !== 'probe') throw new Error('I5: an empty result set did not derive L0 naming a probe');
  },
});

export async function writeFiles(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

/** A git repository holding `files` in one commit, under `root`. */
async function gitRepository(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  await writeFiles(root, files);
  await commitAll(root);
}

/** Commits everything under `root` as a new repository's first commit. */
export async function commitAll(root: string): Promise<void> {
  const git = (...args: string[]) => run('git', ['-C', root, '-c', 'user.email=conformance@example.invalid', '-c', 'user.name=conformance', ...args]);
  await git('init', '--quiet', '--initial-branch=main');
  await git('add', '--all');
  await git('commit', '--quiet', '--message', 'fixture');
}

/** Scan options over the conformance node image, with modest limits and no branch-protection checker. */
export async function scanOptions(provider: SandboxProvider, checkout: string): Promise<ScanOptions> {
  const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
  const { INSTALLERS } = await import('@olympus-ai/adapters');
  const { NPM_REGISTRY, SECRET_SCAN_IMAGE } = await readiness();
  return {
    checkout,
    revision: 'HEAD',
    provider,
    image: EGRESS_PROXY_IMAGE,
    secretScanImage: SECRET_SCAN_IMAGE,
    limits: { cpus: 1, memoryMb: 1024, pids: 256 },
    user: RUNTIME_USER,
    timeouts: { installMs: 300_000, probeMs: 120_000, coldProvisionMs: 60_000 },
    registries: NPM_REGISTRY,
    installers: INSTALLERS,
    protectedPaths: ['.github/**', 'package.json'],
    branchProtection: null,
  };
}

export const UNSUPPORTED_STACK_REFUSES: LocalAssertion = runtime({
  id: 'I5.unsupported-stack-refuses',
  title:
    'a repository that builds clean but declares no supported test framework derives L0 held by testing.adapter, whose detail names the missing adapter, and enumeration is never reported supported over an empty suite; a Go module beside a vitest or a pytest declaration gets no test adapter, refused naming both (R51) (needs Docker)',
  run: async () => {
    const { scan } = await readiness();
    await withProvider('conformance-readiness-', async (provider, dirs) => {
      await gitRepository(dirs.readable, {
        'package.json': JSON.stringify({ name: 'fixture', version: '1.0.0', private: true, scripts: { build: 'node -e "0"' }, devDependencies: {} }),
        'package-lock.json': JSON.stringify({
          name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true,
          packages: { '': { name: 'fixture', version: '1.0.0' } },
        }),
        'index.js': 'module.exports = 1;\n',
      });
      const report = await scan(await scanOptions(provider, dirs.readable));
      const outcome = (id: ProbeId) => report.probes.find((p) => p.probe === id);
      for (const id of ['build.pinned-manifest', 'build.install', 'build.clean'] as const) {
        if (outcome(id)?.outcome !== 'supported') {
          throw new Error(`I5 control: ${id} was ${outcome(id)?.outcome ?? 'missing'} (${outcome(id)?.detail ?? ''}), so the build did not isolate the adapter`);
        }
      }
      const { ceiling } = report;
      if (ceiling.level !== 0 || ceiling.heldBy.kind !== 'probe' || ceiling.heldBy.probe !== 'testing.adapter') {
        throw new Error(`I5: an unsupported stack derived L${String(ceiling.level)} held by ${JSON.stringify(ceiling.heldBy)}`);
      }
      const adapter = outcome('testing.adapter');
      if (adapter?.outcome !== 'absent' || !adapter.detail.includes('neither vitest nor jest')) {
        throw new Error(`I5: testing.adapter did not name the missing adapter: ${adapter?.detail ?? 'missing'}`);
      }
      if (outcome('testing.enumerate')?.outcome === 'supported') {
        throw new Error('I5: an unsupported stack reported its suite enumeration supported');
      }
    });
    // A Go module beside another stack's declaration is two stacks, refused as two are, naming both (R51).
    const { buildAdapterSet } = await import('@olympus-ai/adapters');
    const goTest = 'package hello\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tif 1 != 1 {\n\t\tt.Fatal("no")\n\t}\n}\n';
    for (const [other, files] of [
      ['vitest', { 'package.json': JSON.stringify({ name: 'fixture', devDependencies: { vitest: '^4.1.0' } }) }],
      // The Python fixture's own manifest and lockfile: pytest is a stack only where a lockfile pins it.
      ['pytest', {
        'pyproject.toml': await readFile(join(workspaceRoot(), 'packages', 'conformance', 'fixtures', 'python-hello', 'pyproject.toml'), 'utf8'),
        'uv.lock': await readFile(join(workspaceRoot(), 'packages', 'conformance', 'fixtures', 'python-hello', 'uv.lock'), 'utf8'),
        'tests/test_a.py': 'def test_a():\n    assert True\n',
      }],
    ] as const) {
      const root = await mkdtemp(join(tmpdir(), 'conformance-r51-two-'));
      try {
        await writeFiles(root, { 'go.mod': 'module example.com/hello\n\ngo 1.24\n', 'hello/hello_test.go': goTest, ...files });
        const set = await buildAdapterSet(root, { provider: null, coverage: null });
        const why = set.reasons.get('test') ?? '';
        if (set.test !== null || !why.includes('gotest@') || !why.includes(other)) throw new Error(`I5: a Go module beside ${other} was answered ${set.test?.stack ?? why}, not refused naming both`);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  },
});

export const REFUSAL_NAMES_THE_BOUNDING_TERM: LocalAssertion = runtime({
  id: 'I5.refusal-names-the-bounding-term',
  title:
    "a request refused by the readiness ceiling names readiness and its holding probe; one refused by the global cap, the station cap, or the role ceiling names that cap; one over several names each; none reports a bare 'exceeds-cap', and non-cap refusals pass through as the engine made them",
  run: async () => {
    const { resolveWithReadiness, NOT_SCANNED } = await readiness();
    const { StrictPolicyEngine } = await import('@olympus-ai/core');
    const engine = new StrictPolicyEngine();
    const base = engine.resolvePolicy(grantingDocument());
    const station: StationId = 'build';
    const held: ReadinessCeiling = { kind: 'scanned', level: 1, heldBy: { kind: 'probe', probe: 'testing.coverage' }, commit: 'abc123' };
    const terms = (policy: Policy, requested: AutonomyLevel, ceiling: ReadinessCeiling, role: RoleId = GRANTED_ROLE): string[] => {
      const resolved = resolveWithReadiness(engine, requested, station, role, policy, ceiling);
      if (resolved.ok) return [];
      if ((resolved.reason as string) === 'exceeds-cap') throw new Error(`I5: a refusal reported a bare exceeds-cap: ${resolved.detail}`);
      if (resolved.reason !== 'exceeds-bound') return [resolved.reason];
      return resolved.bounds.map((b) => b.term);
    };
    const expect = (label: string, got: string[], want: string[]) => {
      if (JSON.stringify([...got].sort()) !== JSON.stringify([...want].sort())) {
        throw new Error(`I5: ${label} named [${got.join(', ')}], expected [${want.join(', ')}]`);
      }
    };
    const loose: Policy = { ...base, globalCap: 3, stationCaps: {}, roles: { ...base.roles } };
    const role = loose.roles[GRANTED_ROLE];
    if (role === undefined) throw new Error('I5 fixture: the granting document lost its role');
    const open: Policy = { ...loose, roles: { ...loose.roles, [GRANTED_ROLE]: { ...role, autonomyCeiling: 3 } } };

    expect('readiness alone', terms(open, 2, held), ['readiness']);
    const resolved = resolveWithReadiness(engine, 2, station, GRANTED_ROLE, open, held);
    if (resolved.ok || resolved.reason !== 'exceeds-bound' || !resolved.detail.includes('testing.coverage')) {
      throw new Error('I5: a readiness refusal did not name the probe holding the ceiling');
    }
    expect('the global cap alone', terms({ ...open, globalCap: 1 }, 2, NOT_SCANNED), ['global-cap']);
    expect('the station cap alone', terms({ ...open, stationCaps: { build: BUILD_CAP } }, 2, NOT_SCANNED), ['station-cap']);
    expect('the role ceiling alone', terms({ ...open, roles: { ...open.roles, [GRANTED_ROLE]: { ...role, autonomyCeiling: 1 } } }, 2, NOT_SCANNED), ['role-ceiling']);
    expect('readiness and the global cap', terms({ ...open, globalCap: 1 }, 2, held), ['readiness', 'global-cap']);
    if (base.globalCap !== 3 || BUILD_CAP !== 1 || ROLE_CEILING !== 2) throw new Error('I5 fixture: the granting document no longer has caps L3, L1, L2');
    expect('every term below the request', terms(base, 3, held), ['readiness', 'station-cap', 'role-ceiling']);
    expect('within every bound', terms(open, 1, held), []);
    expect('a role the policy does not define', terms(open, 1, held, 'reviewer' as RoleId), ['capability-missing']);
  },
});

/**
 * One assertion per ceiling-bearing probe: with every other ceiling-bearing
 * probe supported and this one absent, the ceiling drops to the stated level
 * and names this probe. The keys are compared both ways with the package's
 * declared set, so deleting a probe, or one the derivation stops reading,
 * fails here.
 */
const PROBE_LOWERS_TO: Readonly<Record<string, AutonomyLevel>> = {
  'build.pinned-manifest': 0,
  'build.install': 0,
  'build.clean': 0,
  'testing.adapter': 0,
  'testing.enumerate': 0,
  'testing.green-at-base': 0,
  'testing.coverage': 1,
  'testing.tamper-analysis': 1,
  'integrate.protected-paths': 1,
  'integrate.secret-scan': 1,
  'integrate.branch-protection': 1,
};

export const CEILING_BEARING_PROBE_HAS_AN_ASSERTION: LocalAssertion = runtime({
  id: 'I8.ceiling-bearing-probe-has-an-assertion',
  title:
    'every probe the readiness package declares ceiling-bearing has an entry here and every entry is a declared ceiling-bearing probe; each one, absent while every other is supported, lowers the ceiling to its stated level and is named as the probe holding it',
  run: async () => {
    const { CEILING_BEARING, PROBES, deriveCeiling } = await readiness();
    const declared = new Set<string>(CEILING_BEARING);
    const asserted = new Set(Object.keys(PROBE_LOWERS_TO));
    const unasserted = [...declared].filter((id) => !asserted.has(id));
    const undeclared = [...asserted].filter((id) => !declared.has(id));
    if (unasserted.length > 0) throw new Error(`I8: ceiling-bearing probes with no assertion: ${unasserted.join(', ')}`);
    if (undeclared.length > 0) throw new Error(`I8: assertions for probes no longer declared ceiling-bearing: ${undeclared.join(', ')}`);
    if (new Set(PROBES.map((p) => p.id)).size !== PROBES.length) throw new Error('I8: a probe is declared twice');

    const all = CEILING_BEARING.map((id) => result(id, 'supported'));
    const top = deriveCeiling(all);
    if (top.level !== 2) throw new Error(`I8 control: every probe supported derived L${String(top.level)}, not L2`);
    for (const [probe, level] of Object.entries(PROBE_LOWERS_TO)) {
      const derived = deriveCeiling(all.map((r) => (r.probe === probe ? result(r.probe, 'absent') : r)));
      if (derived.level !== level || derived.heldBy.kind !== 'probe' || derived.heldBy.probe !== probe) {
        throw new Error(
          `I8: ${probe} absent derived L${String(derived.level)} held by ${JSON.stringify(derived.heldBy)}; ` +
          `expected L${String(level)} held by ${probe}`,
        );
      }
    }
  },
});

/** A manifest for the fixtures below. */
export function manifest(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ name: 'fixture', version: '1.0.0', private: true, ...fields }, null, 2);
}

/** A lockfile for a package with no dependencies: `npm ci` installs it without reaching the registry. */
const EMPTY_LOCK = JSON.stringify({
  name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true,
  packages: { '': { name: 'fixture', version: '1.0.0' } },
});

const VITEST = { vitest: '3.2.4', '@vitest/coverage-v8': '3.2.4' };
const SUM = 'export const sum = (a, b) => a + b;\n';

/** A repository in which the probes named against it in NEGATIVE do not hold. */
interface Fixture {
  readonly files: Readonly<Record<string, string>>;
  /** Resolve a lockfile in the scan image before committing, for a fixture that installs a real framework. */
  readonly resolveLock?: true;
  /** Written after the commit: present in the checkout, absent from the tree. */
  readonly untracked?: Readonly<Record<string, string>>;
  readonly options?: Partial<ScanOptions>;
}

const FIXTURES: Readonly<Record<string, Fixture>> = {
  'no-framework': {
    files: { 'package.json': manifest({ scripts: { build: 'node -e "0"' } }), 'package-lock.json': EMPTY_LOCK, 'index.js': 'module.exports = 1;\n' },
    options: {
      protectedPaths: ['nothing-matches/**'],
      branchProtection: { name: 'fixture:unprotected', check: () => Promise.resolve({ protected: false, detail: 'main accepts direct pushes' }) },
    },
  },
  'two-lockfiles': {
    files: { 'package.json': manifest({}), 'package-lock.json': EMPTY_LOCK, 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" },
  },
  'stale-lockfile': {
    files: { 'package.json': manifest({ dependencies: { 'left-pad': '1.3.0' } }), 'package-lock.json': EMPTY_LOCK },
  },
  'incremental-build-with-a-secret': {
    files: {
      '.gitignore': 'dist/\n',
      'package.json': manifest({ scripts: { build: 'node -e "require(\'fs\').accessSync(\'dist/prebuilt.js\')"' } }),
      'package-lock.json': EMPTY_LOCK,
      // Assembled at run time so this file is not itself a finding.
      'config.js': `export const token = '${['ghp', '_', 'k7Qx2Lm9Pz4Rt8Vw1Ny6Bc3Hd5Fg0Js2Ka7E'].join('')}';\n`,
    },
    untracked: { 'dist/prebuilt.js': 'module.exports = 1;\n' },
  },
  'no-tests': {
    files: { 'package.json': manifest({ type: 'module', scripts: { build: 'node -e "0"' }, devDependencies: VITEST }), 'sum.js': SUM },
    resolveLock: true,
  },
  'skipped-and-unmeasured': {
    files: {
      'package.json': manifest({ type: 'module', scripts: { build: 'node -e "0"' }, devDependencies: VITEST }),
      'sum.js': SUM,
      'sum.test.js': "import { expect, test } from 'vitest';\nimport { sum } from './sum.js';\ntest.skip('adds', () => expect(sum(1, 2)).toBe(3));\n",
      'vitest.config.js': "export default { test: { coverage: { include: ['nothing-matches/**'] } } };\n",
    },
    resolveLock: true,
  },
};

/**
 * For each ceiling-bearing probe, the fixture in which its property does not
 * hold, and the probes it rests on, which must hold there so that the probe's
 * own check is what decides. `testing.tamper-analysis` cannot be isolated from
 * `testing.adapter`: the adapters build no test adapter without a manifest, so
 * a stack lacking either lacks the test adapter (D-R1-24).
 *
 * `names` is the failure the fixture was built to cause, as the probe's detail
 * words it, and `via` how the probe observed it. The probe must be `absent`
 * with both: an `indeterminate` probe is one whose check never ran, and a
 * check that never ran is not proof that it works (#38, D-R2-10).
 */
const NEGATIVE: Readonly<Record<string, { readonly fixture: string; readonly rests: readonly ProbeId[]; readonly names: RegExp; readonly via: ProbeEvidence['via'] }>> = {
  'build.pinned-manifest': { fixture: 'two-lockfiles', rests: [], names: /^several lockfiles are committed \(/u, via: 'static' },
  // npm ci refuses a lockfile out of step with its manifest by a code of its own, which the installer reads as this
  // cause; an install that ran and failed another way (the network, a package's hash) is named otherwise (codex-3, R43).
  'build.install': { fixture: 'stale-lockfile', rests: ['build.pinned-manifest'], names: /^npm install from package-lock.json, .*: the install from package-lock.json failed: the lockfile does not match the manifest it was installed with$/u, via: 'executed' },
  // The build fails for the one reason the fixture gives it: the prebuilt file is untracked, so the clean tree lacks it.
  'build.clean': { fixture: 'incremental-build-with-a-secret', rests: ['build.install'], names: /^the build script in a fresh container exited 1: .*code: 'ENOENT', syscall: 'access', path: 'dist\/prebuilt\.js'/u, via: 'executed' },
  'testing.adapter': { fixture: 'no-framework', rests: ['build.install'], names: /^no test adapter for this stack: /u, via: 'static' },
  'testing.enumerate': { fixture: 'no-tests', rests: ['build.install', 'testing.adapter'], names: / adapter enumerated no test files$/u, via: 'static' },
  'testing.green-at-base': { fixture: 'skipped-and-unmeasured', rests: ['build.install', 'testing.enumerate'], names: / exited 0 and no test passed: /u, via: 'executed' },
  'testing.coverage': { fixture: 'skipped-and-unmeasured', rests: ['build.install', 'testing.enumerate'], names: / exited 0 and measured no file$/u, via: 'executed' },
  'testing.tamper-analysis': { fixture: 'no-framework', rests: ['build.install'], names: /^tamper analysis compares .* this stack lacks /u, via: 'static' },
  'integrate.protected-paths': { fixture: 'no-framework', rests: [], names: /^no tracked file matches the protected paths nothing-matches\/\*\*$/u, via: 'static' },
  'integrate.secret-scan': { fixture: 'incremental-build-with-a-secret', rests: [], names: /^the secret scan found leaks: /u, via: 'executed' },
  'integrate.branch-protection': { fixture: 'no-framework', rests: [], names: /^main accepts direct pushes$/u, via: 'checker' },
};

/**
 * Why a negative fixture's probe is not the refusal it was built to cause, or
 * null when it is: `absent`, observed the way the fixture expects, with the
 * detail naming the failure. Exported so its refusal of an `indeterminate`
 * probe is tested without a scan.
 */
export function negativeFailure(probe: string, fixture: string, result: ProbeResult | undefined, expected: { readonly names: RegExp; readonly via: ProbeEvidence['via'] }): string | null {
  if (result === undefined) return `${probe} is missing from the report over ${fixture}`;
  if (result.outcome !== 'absent') return `${probe} was ${result.outcome} over ${fixture} (${result.detail}); a fixture is met only by absent, never by a check that did not run`;
  if (result.evidence.via !== expected.via) return `${probe} over ${fixture} was observed via ${result.evidence.via}, not ${expected.via}`;
  if (result.evidence.via === 'executed' && result.evidence.run.kind !== 'exited') return `${probe} over ${fixture} was stopped (${result.evidence.run.reason}), so its check did not decide`;
  if (!expected.names.test(result.detail)) return `${probe} was absent over ${fixture} for another reason than the fixture's (${result.detail}; expected ${String(expected.names)})`;
  return null;
}

/** Resolves `root`'s lockfile in the scan image, so the install a scan runs reproduces the one resolved here. */
export async function resolveLock(provider: SandboxProvider, root: string): Promise<void> {
  const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
  const { NPM_REGISTRY } = await readiness();
  const handle = await provider.provision({
    image: EGRESS_PROXY_IMAGE,
    mounts: { workspace: { source: root, target: '/workspace', mode: 'rw' }, others: [] },
    egress: { mode: 'allowlist', allow: [...NPM_REGISTRY] },
    limits: { cpus: 1, memoryMb: 1024, pids: 256, wallClockMs: 300_000 },
    user: RUNTIME_USER,
  });
  try {
    const result = await provider.exec(handle, ['npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {
      env: { HOME: '/tmp', npm_config_update_notifier: 'false' },
    });
    if (result.exitCode !== 0) throw new Error(`fixture lockfile: npm exited ${String(result.exitCode)}: ${result.stderr}`);
  } finally {
    await provider.destroy(handle);
  }
}

export const CEILING_BEARING_PROBE_CHECK_IS_EXERCISED: LocalAssertion = runtime({
  id: 'I8.ceiling-bearing-probe-check-is-exercised',
  // Six scans, two of which install a real framework from the registry.
  timeoutMs: 600_000,
  title:
    'every probe the readiness package declares ceiling-bearing is scanned over a repository where its property does not hold, while the probes it rests on hold there, and is reported absent for the failure the fixture was built to cause; a probe whose check is replaced by an unconditional supported, or that could not run, fails this (needs Docker and the npm registry)',
  run: async () => {
    const { CEILING_BEARING, scan } = await readiness();
    const declared = new Set<string>(CEILING_BEARING);
    const covered = new Set(Object.keys(NEGATIVE));
    const uncovered = [...declared].filter((id) => !covered.has(id));
    const undeclared = [...covered].filter((id) => !declared.has(id));
    if (uncovered.length > 0) throw new Error(`I8: ceiling-bearing probes with no negative fixture: ${uncovered.join(', ')}`);
    if (undeclared.length > 0) throw new Error(`I8: negative fixtures for probes no longer declared ceiling-bearing: ${undeclared.join(', ')}`);

    await withProvider('conformance-readiness-negative-', async (provider, _dirs, base) => {
      const reports = new Map<string, ReadinessReport>();
      for (const [name, fixture] of Object.entries(FIXTURES)) {
        const root = join(base, name);
        await writeFiles(root, fixture.files);
        if (fixture.resolveLock === true) await resolveLock(provider, root);
        await commitAll(root);
        if (fixture.untracked !== undefined) await writeFiles(root, fixture.untracked);
        reports.set(name, await scan({ ...(await scanOptions(provider, root)), ...fixture.options }));
      }
      const failures: string[] = [];
      for (const [probe, { fixture, rests, names, via }] of Object.entries(NEGATIVE)) {
        const report = reports.get(fixture);
        if (report === undefined) throw new Error(`I8: fixture ${fixture} was never scanned`);
        const outcome = (id: string) => report.probes.find((p) => p.probe === id);
        for (const rest of rests) {
          if (outcome(rest)?.outcome !== 'supported') {
            failures.push(`control: in ${fixture}, ${rest} was ${outcome(rest)?.outcome ?? 'missing'} (${outcome(rest)?.detail ?? ''}), so ${probe} is not what decides`);
          }
        }
        const failure = negativeFailure(probe, fixture, outcome(probe), { names, via });
        if (failure !== null) failures.push(failure);
      }
      if (failures.length > 0) throw new Error(`I8: ${failures.join('; ')}`);
    });
  },
});
