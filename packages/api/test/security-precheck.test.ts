/**
 * The security pre-check (R64, #183): each security check a manifest pins,
 * run once over a commit's tree as a run's base scan reads it, and reported.
 * Here over the stub sandbox and the stand-in scanners, so the suite proves
 * what the pre-check reads, runs, refuses, and reports; the real scanners
 * over a real daemon are the conformance suite's.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { STAND_IN_SECRET_SCAN_IMAGE, STAND_IN_SECRET_SCANNER } from '@olympus-ai/adapters';
import { StubSandboxProvider, type SandboxProvider, type SandboxSpec } from '@olympus-ai/sandbox';
import { precheckPassed, securityPrecheck, type SecurityPrecheck } from '../src/index.js';
import { commitFixture } from '@olympus-ai/conformance/git';
import { makeWorkspace, removeWorkspace, STAND_IN_SCANNERS, stubComponents } from './harness.js';

const MANIFEST = 'verify.json';
const SECRET = `SEEDED-SECRET-${'A1B2C3D4E5'.repeat(2)}`;

let workspace: string;

beforeEach(async () => {
  workspace = await makeWorkspace('r64-precheck-');
});

afterEach(async () => {
  await removeWorkspace(workspace);
});

/** A stub provider that records each spec it provisions, with `exec` replaced where a test names one. */
function recording(exec?: SandboxProvider['exec']): { provider: SandboxProvider; specs: SandboxSpec[] } {
  const inner = new StubSandboxProvider();
  const specs: SandboxSpec[] = [];
  const provider = new Proxy(inner, {
    get(target, key) {
      if (key === 'provision') return (spec: SandboxSpec) => { specs.push(spec); return target.provision(spec); };
      if (key === 'exec' && exec !== undefined) return exec;
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as SandboxProvider;
  return { provider, specs };
}

function passed(precheck: SecurityPrecheck): Extract<SecurityPrecheck, { ok: true }> {
  if (!precheck.ok) throw new Error(`the pre-check was refused: ${JSON.stringify(precheck.problems)}`);
  return precheck;
}

describe('the security pre-check', () => {
  test('runs each security check once over the commit, with its own timeout as the wall clock and no egress', async () => {
    const commit = commitFixture(workspace);
    const { provider, specs } = recording();
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace, { sandbox: provider }), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks).toEqual([
      { checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 30_000, collectedBy: 'runtime', outcome: 'finished', durationMs: expect.any(Number) as unknown, findings: 0 },
    ]);
    expect(precheckPassed(precheck)).toBe(true);
    // Two sandboxes, both the one security check's: its proof at every path, then the tree (R85). The manifest's two other checks are not run.
    expect(specs).toHaveLength(2);
    for (const spec of specs) {
      expect(spec.image).toBe(STAND_IN_SECRET_SCAN_IMAGE);
      expect(spec.limits.wallClockMs).toBe(30_000);
      expect(spec.egress).toEqual({ mode: 'deny-all', allow: [] });
      expect(spec.mounts.workspace.mode).toBe('ro');
    }
  });

  test('scans the commit, not the working copy, and counts what the base already holds', async () => {
    await writeFile(join(workspace, 'committed.txt'), `${SECRET}\n`);
    const commit = commitFixture(workspace);
    await writeFile(join(workspace, 'uncommitted.txt'), `${SECRET.replace('A1', 'Z9')}\n`);
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks[0]).toMatchObject({ outcome: 'finished', findings: 1 });
  });

  test('removes what an install removes first, so a committed dependency tree is not scanned here either', async () => {
    await mkdir(join(workspace, 'packages', 'a', 'node_modules', 'left'), { recursive: true });
    await writeFile(join(workspace, 'packages', 'a', 'node_modules', 'left', 'index.js'), `// ${SECRET}\n`);
    const commit = commitFixture(workspace);
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.removed).toEqual(['packages/a/node_modules']);
    expect(precheck.checks[0]).toMatchObject({ outcome: 'finished', findings: 0 });
  });

  test('a scan its sandbox stops is reported as no result, with the reason, and never as finished', async () => {
    const commit = commitFixture(workspace);
    const { provider } = recording(() => Promise.reject(new Error('sandbox s1 exceeded its wall-clock limit of 30000ms; it was killed with its sandbox')));
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace, { sandbox: provider }), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks).toEqual([
      { checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 30_000, collectedBy: 'runtime', outcome: 'no-result', at: 'exec', detail: expect.stringContaining('exceeded its wall-clock limit of 30000ms') as unknown },
    ]);
    expect(precheckPassed(precheck)).toBe(false);
  });

  test('a scanner that ends on an exit it does not end a whole scan with is unreadable, not clean', async () => {
    const commit = commitFixture(workspace);
    // It reports over the runtime's proof, which alone holds the proof's own files, and exits 3 over the tree.
    const overProofOnly = `if (!require('node:fs').existsSync(${JSON.stringify(STAND_IN_SECRET_SCANNER.proof?.files[0])})) process.exit(3);`;
    const invocation = (config: string) => ['node', '-e', `${overProofOnly}\n${STAND_IN_SECRET_SCANNER.invocation(config)[2] ?? ''}`] as const;
    const scanners = { ...STAND_IN_SCANNERS, secretScan: { ...STAND_IN_SECRET_SCANNER, invocation } };
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace, { scanners }), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks[0]).toMatchObject({ outcome: 'unreadable', exitCode: 3 });
    expect(precheckPassed(precheck)).toBe(false);
  });

  test('a scanner that ends so over the proof of what it can find has no result, not clean', async () => {
    const commit = commitFixture(workspace);
    const scanners = { ...STAND_IN_SCANNERS, secretScan: { ...STAND_IN_SECRET_SCANNER, invocation: () => ['node', '-e', 'process.exit(3)'] as const } };
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace, { scanners }), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks[0]).toMatchObject({ outcome: 'no-result', at: 'exec', detail: expect.stringContaining('exit 3') as unknown });
    expect(precheckPassed(precheck)).toBe(false);
  });

  test('a scan whose report shows it could find nothing is no result', async () => {
    const commit = commitFixture(workspace);
    // It reports no finding at all, so not the secret the runtime seeded (R80).
    const scanners = { ...STAND_IN_SCANNERS, secretScan: { ...STAND_IN_SECRET_SCANNER, invocation: () => ['node', '-e', "process.stdout.write('[]')"] as const } };
    const precheck = passed(await securityPrecheck({ components: stubComponents(workspace, { scanners }), checkout: workspace, commit, manifest: MANIFEST }));
    expect(precheck.checks[0]).toMatchObject({ outcome: 'no-result', at: 'exec', detail: expect.stringContaining('did not report the secret the runtime seeded') as unknown });
  });

  describe('refuses, before any sandbox, a manifest admission would refuse', () => {
    const refusedFor = async (name: string, text: string | null, manifest = name): Promise<{ codes: string[]; provisioned: number }> => {
      if (text !== null) await writeFile(join(workspace, name), text);
      const commit = commitFixture(workspace);
      const { provider, specs } = recording();
      const precheck = await securityPrecheck({ components: stubComponents(workspace, { sandbox: provider }), checkout: workspace, commit, manifest });
      if (precheck.ok) throw new Error(`the pre-check ran: ${JSON.stringify(precheck.checks)}`);
      return { codes: precheck.problems.map((p) => p.code), provisioned: specs.length };
    };
    const scan = (image: string): string => JSON.stringify({ checks: [{ id: 'secret-scan', kind: 'secret-scan', image, config: null, required: true, timeoutMs: 1000 }] });

    test('an image that is not the one declared for the kind', async () => {
      expect(await refusedFor('other.json', scan(`evil/scanner@sha256:${'1'.repeat(64)}`))).toEqual({ codes: ['not-pinned'], provisioned: 0 });
    });

    test('no security check at all', async () => {
      const none = JSON.stringify({ checks: [{ id: 'unit', kind: 'compile', command: ['node', '-e', '0'], required: true, timeoutMs: 1000 }] });
      expect(await refusedFor('none.json', none)).toEqual({ codes: ['missing'], provisioned: 0 });
    });

    test('a file that is not JSON, one that is not there, and a path that leaves the workspace', async () => {
      expect(await refusedFor('bad.json', '{ not json')).toEqual({ codes: ['not-json'], provisioned: 0 });
      expect(await refusedFor('absent.json', null)).toEqual({ codes: ['unreadable'], provisioned: 0 });
      expect(await refusedFor('x', null, '../verify.json')).toEqual({ codes: ['escapes'], provisioned: 0 });
      expect(await refusedFor('x', null, join(workspace, 'verify.json'))).toEqual({ codes: ['absolute'], provisioned: 0 });
      expect(await refusedFor('x', null, ' ')).toEqual({ codes: ['empty'], provisioned: 0 });
    });

    // R64 review, codex-1 and gemini-1: the path is held inside the workspace as the file system resolves it, not as it is spelled.
    test('a link that leads out of the workspace, as a file or as a directory on the way', async () => {
      const outside = await makeWorkspace('r64-outside-');
      try {
        await writeFile(join(outside, 'verify.json'), scan(STAND_IN_SECRET_SCAN_IMAGE));
        await symlink(join(outside, 'verify.json'), join(workspace, 'linked.json'), 'file');
        await symlink(outside, join(workspace, 'linked'), 'junction');
        expect(await refusedFor('x', null, 'linked.json')).toEqual({ codes: ['escapes'], provisioned: 0 });
        expect(await refusedFor('x', null, 'linked/verify.json')).toEqual({ codes: ['escapes'], provisioned: 0 });
      } finally {
        await removeWorkspace(outside);
      }
    });

    test('a link that stays inside the workspace is read', async () => {
      await writeFile(join(workspace, 'real.json'), scan(`evil/scanner@sha256:${'1'.repeat(64)}`));
      await symlink('real.json', join(workspace, 'inside.json'), 'file');
      // Read and judged: the refusal is the manifest's own, not the path's.
      expect(await refusedFor('x', null, 'inside.json')).toEqual({ codes: ['not-pinned'], provisioned: 0 });
    });

    test('a drive-relative path, a directory, and a file larger than any manifest', async () => {
      expect(await refusedFor('x', null, 'C:verify.json')).toEqual({ codes: ['absolute'], provisioned: 0 });
      await mkdir(join(workspace, 'folder'));
      expect(await refusedFor('x', null, 'folder')).toEqual({ codes: ['unreadable'], provisioned: 0 });
      expect(await refusedFor('huge.json', `{"checks":[],"pad":"${'x'.repeat(1024 * 1024)}"}`)).toEqual({ codes: ['unreadable'], provisioned: 0 });
    });

    // R64 review, gemini-2: a run's base refuses a commit holding a submodule, so the pre-check does not call its scans finished.
    test('a commit whose tree holds what a base cannot, a submodule', async () => {
      const first = commitFixture(workspace);
      execFileSync('git', ['-C', workspace, 'update-index', '--add', '--cacheinfo', `160000,${first},vendored`]);
      execFileSync('git', ['-C', workspace, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'a submodule']);
      const commit = execFileSync('git', ['-C', workspace, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const { provider, specs } = recording();
      const precheck = await securityPrecheck({ components: stubComponents(workspace, { sandbox: provider }), checkout: workspace, commit, manifest: MANIFEST });
      expect(precheck).toMatchObject({ ok: false, problems: [{ path: 'commit', code: 'not-a-base', message: expect.stringContaining('vendored') as unknown }] });
      expect(specs).toHaveLength(0);
    });
  });

  test('writes nothing into the working copy', async () => {
    const commit = commitFixture(workspace);
    const before = execFileSync('git', ['-C', workspace, 'status', '--porcelain', '--ignored'], { encoding: 'utf8' });
    passed(await securityPrecheck({ components: stubComponents(workspace), checkout: workspace, commit, manifest: MANIFEST }));
    expect(execFileSync('git', ['-C', workspace, 'status', '--porcelain', '--ignored'], { encoding: 'utf8' })).toBe(before);
  });
});
