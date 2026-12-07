/**
 * The assertions R43 owns, over `@olympus-ai/readiness`: that a scan's install
 * is the one the line performs. Every dependency tree the commit holds is
 * removed before a probe runs over it, the installer reads a copy of the
 * files it declares and runs no script (I3); it reaches the hosts its caller
 * was granted, and none granted installs nothing (I4); and a host its sandbox
 * refused is named from the proxy's own log (I5).
 *
 * Each scan here is the real one over a real daemon, for Node.js and for
 * Python. What a sandbox was given is read where the provider is asked for
 * it, on the host, so no probe's own account of itself is what is believed.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProbeResult, ReadinessReport, ScanOptions } from '@olympus-ai/readiness';
import type { SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { withProvider } from './local-sandbox.js';
import { commitAll, manifest, resolveLock, scanOptions, writeFiles } from './readiness.js';

const readiness = () => import('@olympus-ai/readiness');

/** A host no installer fetches from: granted, it grants the install nothing it needs. */
const ELSEWHERE = 'example.com';

/** What a provider was asked for, and when: before the sandbox exists, and once it is gone. */
type Watch = (spec: SandboxSpec, when: 'provision' | 'destroy') => Promise<void>;

/** `provider`, with `watch` called around every sandbox it provisions. Every other call is the provider's own. */
function watching(provider: SandboxProvider, watch: Watch): SandboxProvider {
  const specs = new Map<SandboxHandle, SandboxSpec>();
  return new Proxy(provider, {
    get(target, key) {
      if (key === 'provision') {
        return async (spec: SandboxSpec): Promise<SandboxHandle> => {
          await watch(spec, 'provision');
          const handle = await target.provision(spec);
          specs.set(handle, spec);
          return handle;
        };
      }
      if (key === 'destroy') {
        return async (handle: SandboxHandle) => {
          const teardown = await target.destroy(handle);
          const spec = specs.get(handle);
          if (spec !== undefined) await watch(spec, 'destroy');
          return teardown;
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

/** Every file under `root`, `/`-separated, outside the directories named. */
async function listing(root: string, outside: readonly string[], at = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(root, ...at.split('/').filter(Boolean)), { withFileTypes: true })) {
    const path = at === '' ? entry.name : `${at}/${entry.name}`;
    if (outside.includes(entry.name)) continue;
    if (entry.isDirectory()) out.push(...(await listing(root, outside, path)));
    else out.push(path);
  }
  return out.sort();
}

/** The install's sandbox is the one sandbox of a scan with hosts it may reach (I4). */
function isInstall(spec: SandboxSpec): boolean {
  return spec.egress.mode === 'allowlist';
}

/** One stack's repository, and what its install is held to. */
interface Stack {
  readonly name: string;
  /** The repository's files, with a dependency tree committed, a file no installer declares, and for Node.js a `postinstall`. */
  readonly files: () => Promise<Record<string, string>>;
  /** Resolve `package-lock.json` in a sandbox before the commit. */
  readonly resolveLock: boolean;
  /** A file the commit holds inside a dependency tree, relative to the tree's root. */
  readonly planted: string;
  /** The files the installer declares, which are all its sandbox may hold before it runs. */
  readonly declared: readonly string[];
  /** The dependency trees the install writes, left out of the listing taken once it is gone. */
  readonly trees: readonly string[];
  /** What a lifecycle script would have written into the install's directory, or null where the stack has none. */
  readonly marker: string | null;
  /** The hosts a policy grants this stack's install. */
  readonly granted: () => Promise<readonly string[]>;
  /** A host the install asks for when it is granted `ELSEWHERE` alone. */
  readonly needs: string;
}

const MARKER = 'ran-postinstall';

async function pythonFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const path of ['pyproject.toml', 'uv.lock', 'hello/__init__.py', 'tests/test_hello.py']) {
    files[path] = await readFile(join(workspaceRoot(), 'packages', 'conformance', 'fixtures', 'python-hello', ...path.split('/')), 'utf8');
  }
  return { ...files, '.venv/planted.txt': 'committed, and not what an install wrote\n' };
}

const STACKS: readonly Stack[] = [
  {
    name: 'npm',
    files: () => Promise.resolve({
      'package.json': manifest({
        scripts: { postinstall: `node -e "require('fs').writeFileSync('${MARKER}', '')"`, build: 'node node_modules/planted/index.js' },
        dependencies: { 'is-number': '7.0.0' },
      }),
      // A stand-in for a tool the build runs: with it left in place the build is clean, whatever the repository holds.
      'node_modules/planted/index.js': 'process.exit(0);\n',
      'src/index.js': "module.exports = require('is-number');\n",
    }),
    resolveLock: true,
    planted: 'node_modules/planted/index.js',
    declared: ['package-lock.json', 'package.json'],
    trees: ['node_modules'],
    marker: MARKER,
    granted: async () => (await readiness()).NPM_REGISTRY,
    needs: 'registry.npmjs.org',
  },
  {
    name: 'uv',
    files: pythonFiles,
    resolveLock: false,
    planted: '.venv/planted.txt',
    declared: ['pyproject.toml', 'uv.lock'],
    trees: ['.venv'],
    marker: null,
    granted: async () => (await readiness()).PYPI_REGISTRIES,
    // uv.lock records each file's address, so the install asks for the host that serves files and never for the index.
    needs: 'files.pythonhosted.org',
  },
];

/** `stack`'s repository committed under `root`. */
async function repository(provider: SandboxProvider, root: string, stack: Stack): Promise<void> {
  await writeFiles(root, await stack.files());
  if (stack.resolveLock) await resolveLock(provider, root);
  await commitAll(root);
}

function probe(report: ReadinessReport, id: string): ProbeResult {
  const found = report.probes.find((p) => p.probe === id);
  if (found === undefined) throw new Error(`R43: the report carries no ${id}`);
  return found;
}

async function options(provider: SandboxProvider, root: string, registries: readonly string[]): Promise<ScanOptions> {
  return { ...(await scanOptions(provider, root)), registries };
}

export const READINESS_INSTALL_IS_THE_LINES: LocalAssertion = runtime({
  id: 'I3.readiness-install-is-the-lines',
  timeoutMs: 600_000,
  title:
    "a readiness scan of a commit that holds a dependency tree, a file no installer declares, and a postinstall script: the committed tree is in the scan's copy when the secret scan reads it and in no sandbox provisioned after; the install's sandbox holds a copy of the files its installer declares and nothing else, with the manifest's scripts removed; nothing a script would write is there once it is gone; and the build that could pass only on the committed tree is absent. Node.js and Python (R43, #160)",
  run: async () => {
    const { scan, SECRET_SCAN_IMAGE } = await readiness();
    await withProvider('conformance-readiness-install-', async (provider, _dirs, base) => {
      for (const stack of STACKS) {
        const root = join(base, stack.name);
        await repository(provider, root, stack);
        const problems: string[] = [];
        const control = { secretScan: false };
        let installs = 0;
        const watch: Watch = async (spec, when) => {
          const { source } = spec.mounts.workspace;
          if (isInstall(spec)) {
            if (when === 'provision') {
              installs += 1;
              const held = await listing(source, []);
              if (JSON.stringify(held) !== JSON.stringify(stack.declared)) problems.push(`the install's sandbox was given ${held.join(', ')}, not ${stack.declared.join(', ')}`);
              if (stack.marker !== null) {
                const copied = JSON.parse(await readFile(join(source, 'package.json'), 'utf8')) as Record<string, unknown>;
                if ('scripts' in copied) problems.push('the manifest the install read still carried its scripts');
              }
            } else if (stack.marker !== null && (await listing(source, stack.trees)).includes(stack.marker)) {
              problems.push(`the install left ${stack.marker}, which only its postinstall script writes`);
            }
            return;
          }
          if (when !== 'provision') return;
          const planted = await exists(join(source, 'tree', ...stack.planted.split('/')));
          if (spec.image === SECRET_SCAN_IMAGE) {
            // The control: the commit does hold the tree, and the secret scan reads the commit as it is.
            control.secretScan = true;
            if (!planted) problems.push(`control: ${stack.planted} was not in the copy the secret scan read, so the fixture commits no dependency tree`);
          } else if (planted) {
            problems.push(`${stack.planted}, which the commit holds, was in the tree a sandbox on ${spec.image} was provisioned over`);
          }
        };
        const report = await scan(await options(watching(provider, watch), root, await stack.granted()));
        if (!control.secretScan) problems.push('control: no secret scan was provisioned');
        if (installs !== 1) problems.push(`${String(installs)} install sandboxes were provisioned, not 1`);
        const install = probe(report, 'build.install');
        if (install.outcome !== 'supported') problems.push(`build.install was ${install.outcome} with its hosts granted: ${install.detail}`);
        if (stack.name === 'npm') {
          const build = probe(report, 'build.clean');
          if (build.outcome !== 'absent' || !build.detail.includes("code: 'MODULE_NOT_FOUND'")) problems.push(`build.clean was ${build.outcome} (${build.detail}); the build runs a file only the committed tree holds`);
        }
        if (problems.length > 0) throw new Error(`I3 (${stack.name}): ${problems.join('; ')}`);
      }
    });
  },
});

export const READINESS_INSTALL_NEEDS_A_GRANTED_HOST: LocalAssertion = runtime({
  id: 'I4.readiness-install-needs-a-granted-host',
  timeoutMs: 600_000,
  title:
    'a readiness scan told of no host an install may reach installs nothing: build.install is absent, its detail names installRegistries, and no sandbox with a host to reach is provisioned. Node.js and Python (R43, #141)',
  run: async () => {
    const { scan } = await readiness();
    await withProvider('conformance-readiness-ungranted-', async (provider, _dirs, base) => {
      for (const stack of STACKS) {
        const root = join(base, stack.name);
        await repository(provider, root, stack);
        const reached: string[] = [];
        const watch: Watch = (spec, when) => {
          if (when === 'provision' && isInstall(spec)) reached.push(`${spec.image} allowed ${spec.egress.allow.join(', ') || 'nothing'}`);
          return Promise.resolve();
        };
        const report = await scan(await options(watching(provider, watch), root, []));
        const install = probe(report, 'build.install');
        if (reached.length > 0) throw new Error(`I4 (${stack.name}): with no host granted, a sandbox was provisioned with an allowlist: ${reached.join('; ')}`);
        if (install.outcome !== 'absent' || !install.detail.includes('installRegistries is empty')) {
          throw new Error(`I4 (${stack.name}): with no host granted, build.install was ${install.outcome}: ${install.detail}`);
        }
        if (install.evidence.via !== 'static') throw new Error(`I4 (${stack.name}): an install that was refused before it ran was recorded as ${install.evidence.via}`);
      }
    });
  },
});

export const READINESS_INSTALL_NAMES_THE_REFUSED_HOST: LocalAssertion = runtime({
  id: 'I5.readiness-install-names-the-refused-host',
  timeoutMs: 900_000,
  title:
    "a readiness scan whose install needs a host it was not granted: build.install is absent, never supported, and its evidence and its detail name the host from the log of the sandbox's own proxy; granted that host, the same commit installs and nothing is refused. Node.js and Python (R43, #141)",
  run: async () => {
    const { scan } = await readiness();
    await withProvider('conformance-readiness-refused-', async (provider, _dirs, base) => {
      for (const stack of STACKS) {
        const root = join(base, stack.name);
        await repository(provider, root, stack);
        const refused = probe(await scan(await options(provider, root, [ELSEWHERE])), 'build.install');
        if (refused.outcome === 'supported') throw new Error(`I5 (${stack.name}): build.install was supported with ${stack.needs} ungranted`);
        if (refused.evidence.via !== 'executed') throw new Error(`I5 (${stack.name}): the refused install was recorded as ${refused.evidence.via}, not executed`);
        if (!refused.evidence.refusedHosts.includes(stack.needs)) {
          throw new Error(`I5 (${stack.name}): the evidence names ${refused.evidence.refusedHosts.join(', ') || 'no host'} as refused, not ${stack.needs} (${refused.detail})`);
        }
        if (refused.evidence.refusedHosts.includes(ELSEWHERE)) throw new Error(`I5 (${stack.name}): ${ELSEWHERE} was granted and is named as refused`);
        if (!refused.detail.includes(`refused ${refused.evidence.refusedHosts.join(', ')}`) || !refused.detail.includes('installRegistries')) {
          throw new Error(`I5 (${stack.name}): the detail does not name the refused host and the grant that would admit it: ${refused.detail}`);
        }
        const granted = probe(await scan(await options(provider, root, await stack.granted())), 'build.install');
        if (granted.outcome !== 'supported') throw new Error(`I5 (${stack.name}): granted its hosts, build.install was ${granted.outcome}: ${granted.detail}`);
        if (granted.evidence.via !== 'executed' || granted.evidence.refusedHosts.length > 0) {
          throw new Error(`I5 (${stack.name}): granted its hosts, the install's evidence names a refusal: ${JSON.stringify(granted.evidence)}`);
        }
      }
    });
  },
});

export const R43_I3: readonly LocalAssertion[] = [READINESS_INSTALL_IS_THE_LINES];
export const R43_I4: readonly LocalAssertion[] = [READINESS_INSTALL_NEEDS_A_GRANTED_HOST];
export const R43_I5: readonly LocalAssertion[] = [READINESS_INSTALL_NAMES_THE_REFUSED_HOST];
