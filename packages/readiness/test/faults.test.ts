/**
 * What a scan does when its sandboxes misbehave, and when a probe writes where
 * the install wrote (R43, external review). The provider here is a stand-in
 * that runs nothing: each case decides what one sandbox does and reads what
 * the scan made of it. The real provider is `scan.test.ts`'s.
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EgressLog, ExecResult, SandboxHandle, SandboxProvider, SandboxSpec, Teardown } from '@olympus-ai/sandbox';
import { describe, expect, it } from 'vitest';
import { scan, type ProbeId, type ReadinessReport } from '../src/index.js';
import { EMPTY_LOCK, gitRepository, manifest, options, type Workbench } from './repo.js';

interface Behaviour {
  /** Called as a sandbox is asked for, before it exists. */
  readonly provision?: (spec: SandboxSpec) => Promise<void>;
  readonly exec?: (spec: SandboxSpec, argv: readonly string[]) => Promise<void>;
  /** A sandbox whose teardown fails. */
  readonly destroyFails?: (spec: SandboxSpec) => boolean;
}

const NO_PROXY: EgressLog = { kind: 'none' };
const EXITED: ExecResult = { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };

function standIn(behaviour: Behaviour): SandboxProvider {
  const specs = new Map<object, SandboxSpec>();
  const of = (handle: SandboxHandle): SandboxSpec => {
    const spec = specs.get(handle);
    if (spec === undefined) throw new Error('stand-in: an unknown handle');
    return spec;
  };
  const provider = {
    provision: async (spec: SandboxSpec): Promise<SandboxHandle> => {
      await behaviour.provision?.(spec);
      const handle = {};
      specs.set(handle, spec);
      return handle as unknown as SandboxHandle;
    },
    exec: async (handle: SandboxHandle, argv: string[]): Promise<ExecResult> => {
      await behaviour.exec?.(of(handle), argv);
      return EXITED;
    },
    destroy: (handle: SandboxHandle): Promise<Teardown> => {
      if (behaviour.destroyFails?.(of(handle)) === true) return Promise.reject(new Error('the egress log could not be read'));
      return Promise.resolve({ meter: { kind: 'unmetered' }, egress: NO_PROXY });
    },
  };
  return provider as unknown as SandboxProvider;
}

async function scanned(files: Readonly<Record<string, string>>, behaviour: Behaviour): Promise<ReadinessReport> {
  const base = await mkdtemp(join(tmpdir(), 'readiness-faults-'));
  try {
    const dir = join(base, 'repo');
    await gitRepository(dir, files);
    const bench = { provider: standIn(behaviour), base } as unknown as Workbench;
    return await scan(options(bench, dir));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

function probe(report: ReadinessReport, id: ProbeId): ReadinessReport['probes'][number] {
  const found = report.probes.find((p) => p.probe === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

const isInstall = (spec: SandboxSpec): boolean => spec.egress.mode === 'allowlist';
const REPOSITORY = { 'package.json': manifest({ scripts: { build: 'node build.js' } }), 'package-lock.json': EMPTY_LOCK, 'build.js': '' };

describe('a sandbox whose teardown fails', () => {
  it('leaves its probe indeterminate: what it reached was never read, and an exit 0 does not stand in for that', async () => {
    const report = await scanned(REPOSITORY, { destroyFails: (spec) => !isInstall(spec) });
    const cold = probe(report, 'dev.cold-provision');
    expect(cold.outcome, cold.detail).toBe('indeterminate');
    expect(cold.detail).toMatch(/teardown failed/u);
  });

  it('leaves the install indeterminate, and the scan still reports', async () => {
    const report = await scanned(REPOSITORY, { destroyFails: isInstall });
    const install = probe(report, 'build.install');
    expect(install.outcome, install.detail).toBe('indeterminate');
    expect(report.ceiling).toMatchObject({ level: 0, heldBy: { kind: 'probe', probe: 'build.install' } });
  });
});

describe('a commit holding a regular file named as a dependency tree', () => {
  it('is refused by the install plan, naming the path, before any install runs, and the scan still reports (R89)', async () => {
    let installs = 0;
    const report = await scanned({ ...REPOSITORY, node_modules: 'a file, not a tree\n' }, {
      provision: (spec) => {
        if (isInstall(spec)) installs += 1;
        return Promise.resolve();
      },
    });
    const install = probe(report, 'build.install');
    expect(install.outcome, install.detail).toBe('absent');
    expect(install.detail).toMatch(/nothing was installed: the tree holds node_modules under a dependency tree's name, and not a directory or a link/u);
    expect(installs).toBe(0);
  });
});

describe('a build that writes into the dependency trees', () => {
  it('leaves nothing there for a later probe: each runs over what the install wrote and nothing else', async () => {
    const written = ['node_modules', 'written-by-the-build', 'index.js'];
    const installed = ['node_modules', 'installed', 'index.js'];
    const after: Array<{ written: boolean; installed: boolean }> = [];
    let built = false;
    const exists = async (path: string): Promise<boolean> => (await stat(path).catch(() => null)) !== null;
    const report = await scanned(REPOSITORY, {
      provision: async (spec) => {
        if (!built || isInstall(spec)) return;
        const tree = join(spec.mounts.workspace.source, 'tree');
        after.push({ written: await exists(join(tree, ...written)), installed: await exists(join(tree, ...installed)) });
      },
      exec: async (spec, argv) => {
        const { source } = spec.mounts.workspace;
        if (isInstall(spec)) {
          await mkdir(join(source, 'node_modules', 'installed'), { recursive: true });
          await writeFile(join(source, ...installed), '');
        } else if (argv.includes('build')) {
          await mkdir(join(source, 'tree', 'node_modules', 'written-by-the-build'), { recursive: true });
          await writeFile(join(source, 'tree', ...written), '');
          await rm(join(source, 'tree', 'node_modules', 'installed'), { recursive: true, force: true });
          built = true;
        }
      },
    });
    expect(probe(report, 'build.clean').outcome).toBe('supported');
    expect(after.length).toBeGreaterThan(0);
    expect(after).toEqual(after.map(() => ({ written: false, installed: true })));
  });
});
