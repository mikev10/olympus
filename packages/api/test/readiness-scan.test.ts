/**
 * The host's scan reads the hosts an install may reach from the policy file,
 * at each scan, and keeps no report across a change to them (R43; external
 * review, gemini-3). The provider is a stand-in that runs nothing and records
 * what it was asked for: what is under test is what the host hands the scan.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { INSTALLERS } from '@olympus-ai/adapters';
import type { SandboxHandle, SandboxProvider, SandboxSpec, Teardown } from '@olympus-ai/sandbox';
import { describe, expect, it } from 'vitest';
import type { BuiltGraph } from '../src/graph.js';
import { readinessScanner } from '../src/readiness-scan.js';

const run = promisify(execFile);
const EXAMPLE_POLICY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'examples', 'policy.yaml');
const GRANT = 'installRegistries: [registry.npmjs.org]';

/** A provider that runs nothing, and records every sandbox it was asked for. */
function recording(specs: SandboxSpec[]): SandboxProvider {
  const provider = {
    provision: (spec: SandboxSpec): Promise<SandboxHandle> => {
      specs.push(spec);
      return Promise.resolve({} as unknown as SandboxHandle);
    },
    exec: () => Promise.resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 1 }),
    destroy: (): Promise<Teardown> => Promise.resolve({ meter: { kind: 'unmetered' }, egress: { kind: 'none' } }),
  };
  return provider as unknown as SandboxProvider;
}

const allowlists = (specs: readonly SandboxSpec[]): string[][] => specs.filter((s) => s.egress.mode === 'allowlist').map((s) => [...s.egress.allow]);

describe('the host\'s readiness scan', () => {
  it('grants the install the policy\'s installRegistries and nothing else, and scans again when they change', async () => {
    const base = await mkdtemp(join(tmpdir(), 'readiness-host-'));
    try {
      const repository = join(base, 'repo');
      const git = (...args: string[]) => run('git', ['-C', repository, '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'user.email=api@example.invalid', '-c', 'user.name=api', ...args]);
      await run('git', ['init', '--quiet', '--initial-branch=main', repository]);
      await writeFile(join(repository, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', private: true }));
      await writeFile(join(repository, 'package-lock.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.0.0' } } }));
      await git('add', '--all');
      await git('commit', '--quiet', '--message', 'fixture');

      const shipped = await readFile(EXAMPLE_POLICY, 'utf8');
      expect(shipped).toContain(GRANT);
      const policyFile = join(base, 'policy.yaml');
      const grant = (hosts: string): Promise<void> => writeFile(policyFile, shipped.replace(GRANT, `installRegistries: [${hosts}]`));

      const specs: SandboxSpec[] = [];
      const components = {
        profile: { checkImage: 'node:fixture', limits: { cpus: 1, memoryMb: 512, pids: 64 } },
        sandbox: recording(specs),
        workspaces: { user: { uid: 0, gid: 0 } },
        installers: INSTALLERS,
      } as unknown as BuiltGraph;
      const scanner = readinessScanner({ components, repository, policyFile, branchProtection: null });
      const commit = await scanner.resolve('HEAD');

      await grant('packages.example.com');
      await scanner.ceilingAt(repository, commit);
      expect(allowlists(specs)).toEqual([['packages.example.com']]);

      // The same commit under the same policy is the report already held.
      const first = specs.length;
      await scanner.ceilingAt(repository, commit);
      expect(specs.length).toBe(first);

      // A grant that changed is a scan that was never run: nothing held answers for it.
      await grant('');
      await scanner.ceilingAt(repository, commit);
      expect(specs.length).toBeGreaterThan(first);
      expect(allowlists(specs.slice(first))).toEqual([]);

      const report = await scanner.scan(commit);
      const install = report.probes.find((p) => p.probe === 'build.install');
      expect(install?.outcome).toBe('absent');
      expect(install?.detail).toContain('installRegistries is empty');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
