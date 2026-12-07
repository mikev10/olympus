/**
 * R45: a workspace installs from its root lockfile (A-R45-01). Its members are
 * linked into the dependency trees, and the rule that admits a link is that
 * code installed from the registry never resolves to code in the tree: a
 * link's target is a member the lockfile declares, no registry package
 * depends on its name, and the base's lockfile already held it. No member's
 * script runs, because the install reads copies of the manifests with their
 * scripts removed.
 *
 * The line cases install with the rig's stand-in, which writes a link as npm
 * does. What npm and pnpm themselves do is run in their pinned image: npm's
 * with no network, pnpm's with no network after one container fetched pnpm
 * through corepack, the one step that needs it.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { BaseRunRecord, EvidenceBundle } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { admissionOf, EXTRA, recording, withDependencies, writing } from './install.js';
import { HELLO_TASK, readRecord, refusalOf, withLine, writeManifest, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');
const docker = promisify(execFile);

const MEMBER_LINK = 'node_modules/@w/a';
const MEMBER = 'packages/a';
const LINKS = JSON.stringify([{ path: MEMBER_LINK, target: MEMBER }]);

/** Fails over the base's member and passes over the change's, loading the member through its link and a registry package beside it. */
const LOADS_MEMBER = {
  id: 'loads-member', kind: 'behavioral', onBase: 'fails', required: true, timeoutMs: 10_000,
  command: ['node', '-e', "if (require('@w/a') !== 'changed') process.exit(1); require('extra')"],
};

/** A lockfile as npm writes one for a workspace: the member linked at the root, its directory's own entry, and `extra` from the registry; `more` is merged over it. */
async function workspaceLock(more: Readonly<Record<string, unknown>> = {}): Promise<string> {
  const { hashedLockfile } = await adapters();
  const lock = JSON.parse(hashedLockfile('hello', [EXTRA])) as { packages: Record<string, unknown> };
  lock.packages[''] = { name: 'hello', workspaces: ['packages/*'] };
  lock.packages[MEMBER_LINK] = { resolved: MEMBER, link: true };
  lock.packages[MEMBER] = { name: '@w/a', version: '1.0.0' };
  Object.assign(lock.packages, more);
  return JSON.stringify(lock);
}

/** A base that is a workspace: a root and one member, each with a script no install may run. */
async function withWorkspace(rig: LineRig, lockfile: string): Promise<void> {
  const root = rig.dirs.artifacts;
  await withDependencies(rig, lockfile);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'hello', private: true, workspaces: ['packages/*'], scripts: { prepare: 'exit 1' } }));
  await mkdir(join(root, MEMBER), { recursive: true });
  await writeFile(join(root, MEMBER, 'package.json'), JSON.stringify({ name: '@w/a', version: '1.0.0', main: 'index.js', scripts: { prepare: 'exit 1' } }));
  await writeFile(join(root, MEMBER, 'index.js'), "module.exports = 'a';\n");
}

/** The rig's stand-in install, followed by `then` in the same step. */
async function standInThen(rig: LineRig, then: string): Promise<unknown[]> {
  const { standInNpmInstaller } = await adapters();
  const standIn = standInNpmInstaller(rig.dirs.artifacts);
  return [{ ...standIn, steps: [['node', '-e', `${standIn.steps[0].at(-1) ?? ''}\n${then}`]] }];
}

/** Throws unless the base run was recorded, over an install, with a result for `checkId`: an absent record is no proof that nothing refused. */
async function ranOnBase(rig: LineRig, components: Awaited<ReturnType<LineRig['components']>>, checkId: string): Promise<void> {
  const baseRun = await components.vault.readBaseRun(rig.runId, null);
  const record = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
  if (record === null) throw new Error('R45: the run recorded no base run, so nothing shows its install was made');
  const unstarted = record.unstarted.find((u) => u.checkId === checkId)?.reason;
  if (unstarted !== undefined) throw new Error(`R45: the install over a workspace's manifests was refused: ${unstarted}`);
  if (record.install === null) throw new Error('R45: the base run was recorded with no install');
  if (!record.checks.some((c) => c.checkId === checkId)) throw new Error(`R45: the base run holds no result for ${checkId}`);
}

/** The reason the base run left `checkId` unstarted. */
async function unstartedOnBase(rig: LineRig, components: Awaited<ReturnType<LineRig['components']>>, checkId: string): Promise<string> {
  const baseRun = await components.vault.readBaseRun(rig.runId, null);
  const record = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
  return record?.unstarted.find((u) => u.checkId === checkId)?.reason ?? '';
}

interface WorkspaceManifests { readonly root: unknown; readonly a: unknown; readonly b: unknown }

/** What the probes install: a member with a script that leaves a mark, and a second member that depends on it and on a packed tarball. */
const NPM_WORKSPACE: WorkspaceManifests = {
  root: { name: 'root', private: true, workspaces: ['packages/*'] },
  a: { name: '@w/a', version: '1.0.0', main: 'index.js', scripts: { preinstall: 'touch /tmp/ran', install: 'touch /tmp/ran', postinstall: 'touch /tmp/ran', prepare: 'touch /tmp/ran' } },
  b: { name: '@w/b', version: '1.0.0', dependencies: { '@w/a': '1.0.0', dep: 'file:../../dep-1.0.0.tgz' } },
};
const PNPM_WORKSPACE: WorkspaceManifests = {
  root: { name: 'root', private: true, dependencies: { dep: 'file:dep-1.0.0.tgz' } },
  a: NPM_WORKSPACE.a,
  b: { name: '@w/b', version: '1.0.0', dependencies: { '@w/a': 'workspace:*', dep: 'file:../../dep-1.0.0.tgz' } },
};

/** Lays the workspace out in the container, locks it with `$LOCK`, replaces each manifest with the copy the install reads, and runs the install given as arguments. */
const PROBE = [
  'set -e',
  'mkdir -p /tmp/dep /tmp/w/packages/a /tmp/w/packages/b && cd /tmp/dep',
  `echo '{"name":"dep","version":"1.0.0","main":"index.js"}' > package.json && echo 'module.exports = "dep"' > index.js`,
  'npm pack --silent >/dev/null && mv dep-1.0.0.tgz /tmp/w/ && cd /tmp/w',
  'printf %s "$ROOT_WRITTEN" > package.json && printf %s "$A_WRITTEN" > packages/a/package.json && printf %s "$B_WRITTEN" > packages/b/package.json',
  `echo 'module.exports = "a"' > packages/a/index.js`,
  'if [ -n "$WORKSPACE_FILE" ]; then printf %s "$WORKSPACE_FILE" > pnpm-workspace.yaml; fi',
  'sh -c "$LOCK" >/tmp/lock.out 2>&1 || { cat /tmp/lock.out; echo lock-failed; exit 3; }',
  'if [ -e /tmp/ran ]; then echo locking-ran-a-script; exit 3; fi',
  'printf %s "$ROOT_READ" > package.json && printf %s "$A_READ" > packages/a/package.json && printf %s "$B_READ" > packages/b/package.json',
  '"$@" >/tmp/out 2>&1 || { cat /tmp/out; echo install-failed; exit 3; }',
  // What a member loads: another member through its link, and the packed dependency.
  `(cd packages/b && node -e 'console.log("member=" + require("node:fs").realpathSync(require.resolve("@w/a")) + " dep=" + require("dep"))')`,
  // What code inside the installed dependency gets when it asks for a member by name.
  `node -e 'const fs = require("node:fs"); const at = ["packages/b/node_modules/dep", "node_modules/dep"].find((p) => fs.existsSync(p)); try { console.log("hashed=" + fs.realpathSync(require.resolve("@w/a", { paths: [fs.realpathSync(at)] }))) } catch { console.log("hashed=nothing") }'`,
  'if [ -e /tmp/ran ]; then echo ran; else echo clean; fi',
].join('\n');

interface Probed { readonly ran: boolean; readonly member: string; readonly dep: string; readonly hashed: string }

/**
 * Runs `argv` in `image` with no network over the workspace `written`, whose
 * manifests the install reads as `read`. Nothing on the host is mounted
 * beyond `volume`, a Docker volume holding what corepack fetched.
 */
async function probe(
  image: string, argv: readonly string[], env: Readonly<Record<string, string>>, lock: string,
  written: WorkspaceManifests, read: WorkspaceManifests, pnpm?: { readonly volume: string },
): Promise<Probed> {
  const vars: Record<string, string> = {
    ...env, LOCK: lock, WORKSPACE_FILE: pnpm === undefined ? '' : 'packages:\n  - "packages/*"\n',
    ROOT_WRITTEN: JSON.stringify(written.root), A_WRITTEN: JSON.stringify(written.a), B_WRITTEN: JSON.stringify(written.b),
    ROOT_READ: JSON.stringify(read.root), A_READ: JSON.stringify(read.a), B_READ: JSON.stringify(read.b),
    ...(pnpm === undefined ? {} : { COREPACK_HOME: '/corepack' }),
  };
  const envArgs = Object.entries(vars).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  const mount = pnpm === undefined ? [] : ['-v', `${pnpm.volume}:/corepack`];
  const { stdout } = await docker('docker', ['run', '--rm', '--network', 'none', ...mount, ...envArgs, image, 'sh', '-c', PROBE, 'sh', ...argv]).catch((error: unknown) => {
    const failed = error as { stdout?: string; stderr?: string };
    throw new Error(`R45: the workspace probe did not finish: ${failed.stdout ?? ''}${failed.stderr ?? ''}`);
  });
  const said = /member=(\S+) dep=(\S+)\s+hashed=(\S+)\s+(ran|clean)\s*$/u.exec(stdout);
  if (said?.[1] === undefined || said[2] === undefined || said[3] === undefined) throw new Error(`R45: the workspace probe said ${stdout}`);
  return { ran: said[4] === 'ran', member: said[1], dep: said[2], hashed: said[3] };
}

/** The manifests as the runtime copies them into an install's sandbox. */
async function asTheInstallReads(installer: Parameters<Awaited<ReturnType<typeof api>>['installInput']>[0], written: WorkspaceManifests): Promise<WorkspaceManifests> {
  const { installInput } = await api();
  const copy = (path: string, manifest: unknown): unknown => {
    const input = installInput(installer, path, Buffer.from(JSON.stringify(manifest)));
    if (!input.ok) throw new Error(`R45: ${path} was not copied: ${input.reason}`);
    return JSON.parse(input.bytes.toString('utf8')) as unknown;
  };
  return { root: copy('package.json', written.root), a: copy('packages/a/package.json', written.a), b: copy('packages/b/package.json', written.b) };
}

const NPM_LOCK = 'npm install --package-lock-only --ignore-scripts --offline --silent';

export const WORKSPACE_INSTALLS: LocalAssertion = runtime({
  id: 'I3.workspace-installs-from-its-root-lockfile',
  title:
    "a workspace installs from its root lockfile: the runtime links each member the lockfile declares, a check loads the change's member through its link and a registry package beside it, failing over the base's member and passing over the change's, and the evidence names every link by its path and its target; npm's declared install, in its pinned image with no network, links one member into another beside a packed dependency (R45, A-R45-01)",
  timeoutMs: 300_000,
  run: async () => {
    await withLine('r45-installs-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const sandbox = await recording();
      const driver = await writing({ 'packages/a/index.js': "module.exports = 'changed';\n" }, sandbox);
      const components = await rig.components({ sandbox, driver, reviewer: driver }, { work: false });
      await startRun(await rig.request(components));
      const state = await rig.state();
      const bundle = (await Promise.all(state.evidenceRefs.map((r) => readRecord<EvidenceBundle>(components.vault, r)))).at(-1);
      const baseRun = await components.vault.readBaseRun(rig.runId, null);
      const baseRecord = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
      const onBase = baseRecord?.checks.find((c) => c.checkId === LOADS_MEMBER.id);
      if (onBase === undefined || onBase.exitCode === 0) throw new Error(`R45: over the base's member the check was ${JSON.stringify(onBase)}, unstarted ${JSON.stringify(baseRecord?.unstarted)}`);
      if (JSON.stringify(baseRecord?.install?.links) !== LINKS) throw new Error(`R45: the base record's install names the links ${JSON.stringify(baseRecord?.install?.links)}`);
      const judged = bundle?.checks.find((c) => c.checkId === LOADS_MEMBER.id);
      if (state.tasks[HELLO_TASK] !== 'passed' || judged?.exitCode !== 0) throw new Error(`R45: a change to a member left the task ${String(state.tasks[HELLO_TASK])}, its check ${JSON.stringify(judged)}, unstarted ${JSON.stringify(bundle?.unstarted)}`);
      if (JSON.stringify(bundle?.install?.links) !== LINKS) throw new Error(`R45: the evidence names the links ${JSON.stringify(bundle?.install?.links)}`);
      const { STAND_IN_INSTALL_IMAGE } = await adapters();
      for (const { listed } of sandbox.provisioned.filter((p) => p.spec.image === STAND_IN_INSTALL_IMAGE)) {
        if (JSON.stringify(listed) !== '["package-lock.json","package.json","packages/a/package.json"]') throw new Error(`R45: a workspace install's sandbox held ${JSON.stringify(listed)}`);
      }
    });
    const { NPM_INSTALLER } = await adapters();
    const installed = await probe(NPM_INSTALLER.image, NPM_INSTALLER.steps[0], NPM_INSTALLER.env, NPM_LOCK, NPM_WORKSPACE, await asTheInstallReads(NPM_INSTALLER, NPM_WORKSPACE));
    if (installed.member !== '/tmp/w/packages/a/index.js' || installed.dep !== 'dep') throw new Error(`R45: npm's workspace install left a member loading ${JSON.stringify(installed)}`);
  },
});

export const MEMBER_SCRIPTS_NEVER_RUN: LocalAssertion = runtime({
  id: 'I3.workspace-install-runs-no-member-script',
  title:
    "no workspace member's script runs in an install: the runtime copies each manifest an install reads with its scripts removed, the lockfile as written, and refuses a manifest that is not a JSON object; over those copies npm's declared install, in its pinned image with no network, leaves a member's prepare unrun, where the same install over the manifests as written runs it despite --ignore-scripts; and an install whose sandbox received a script is one the line rig fails, where the install over the copies is recorded with the check's result (R45, A-R45-01)",
  timeoutMs: 300_000,
  run: async () => {
    const { NPM_INSTALLER, PNPM_INSTALLER } = await adapters();
    const { installInput } = await api();
    for (const installer of [NPM_INSTALLER, PNPM_INSTALLER]) {
      if (!installer.stripped.includes('scripts')) throw new Error(`R45: ${installer.stack}'s install reads manifests with their scripts`);
      const lockfile = Buffer.from('{"scripts":{}}');
      const kept = installInput(installer, installer.lockfile, lockfile);
      if (!kept.ok || !kept.bytes.equals(lockfile)) throw new Error(`R45: ${installer.lockfile} was not copied as written`);
      if (installInput(installer, 'packages/a/package.json', Buffer.from('["scripts"]')).ok) throw new Error('R45: a manifest that is not a JSON object was copied');
    }
    const read = await asTheInstallReads(NPM_INSTALLER, NPM_WORKSPACE);
    if (JSON.stringify(read).includes('scripts')) throw new Error(`R45: the install reads ${JSON.stringify(read)}`);
    const stripped = await probe(NPM_INSTALLER.image, NPM_INSTALLER.steps[0], NPM_INSTALLER.env, NPM_LOCK, NPM_WORKSPACE, read);
    if (stripped.ran) throw new Error("R45: npm's declared install ran a member's script over the manifests the runtime copies");
    // The probe can see a script run: over the manifests as written, npm runs the member's prepare whatever the flag says.
    const written = await probe(NPM_INSTALLER.image, NPM_INSTALLER.steps[0], NPM_INSTALLER.env, NPM_LOCK, NPM_WORKSPACE, NPM_WORKSPACE);
    if (!written.ran) throw new Error("R45: the probe did not see npm run a member's prepare over the manifests as written, so it proves nothing");
    // Through the line: the install's sandbox holds no manifest with a script, or the install fails and no check starts.
    await withLine('r45-scripts-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const guard = "for (const f of ['package.json', 'packages/a/package.json']) if ('scripts' in JSON.parse(fs.readFileSync(f, 'utf8'))) { console.error(`${f} reached the install with its scripts`); process.exit(1); }";
      const components = await rig.components({ installers: (await standInThen(rig, guard)) as never });
      await startRun(await rig.request(components));
      await ranOnBase(rig, components, LOADS_MEMBER.id);
    });
  },
});

export const LINKS_NEVER_REACH_HASHED_CODE: LocalAssertion = runtime({
  id: 'I3.workspace-link-never-reaches-hashed-code',
  title:
    "code installed from the registry never resolves to code the change can write: a link under a name a registry package depends on, a link to a directory the lockfile does not declare as a member, and pnpm's file: dependency are each refused at admission naming the cause; a change whose lockfile links what the base's does not is refused at verify, naming the link, so a change adds no workspace package; an install that writes a command into .bin through a member's link is refused, as is one whose installed package names a member as a dependency where its lockfile entry does not, and one that leaves a declared link unwritten; a pnpm importer outside the tree is refused; and a test runner that resolves out of the install, through a link or through a linked dependency tree, is no runner (R45, A-R45-01, D-R45-04)",
  run: async () => {
    const { PNPM_INSTALLER, VitestAdapter } = await adapters();
    const member = { 'packages/a/package.json': '{"name":"@w/a","version":"1.0.0"}' };
    await withLine('r45-shadow-', async (rig) => {
      const lock = await workspaceLock({ 'node_modules/host': { version: '1.0.0', resolved: 'https://registry.npmjs.org/host/-/host-1.0.0.tgz', integrity: `sha512-${'A'.repeat(86)}==`, dependencies: { '@w/a': '^1.0.0' } } });
      const refused = await admissionOf(rig, { 'package-lock.json': lock, ...member });
      if (!refused.includes('node_modules/host, installed from the registry, depends on @w/a')) throw new Error(`R45: a link under a registry package's dependency was admitted: '${refused}'`);
    });
    await withLine('r45-nomember-', async (rig) => {
      const lock = JSON.parse(await workspaceLock()) as { packages: Record<string, unknown> };
      const undeclared = { ...lock, packages: Object.fromEntries(Object.entries(lock.packages).filter(([key]) => key !== MEMBER)) };
      const refused = await admissionOf(rig, { 'package-lock.json': JSON.stringify(undeclared), ...member });
      if (!refused.includes('does not declare as a workspace member')) throw new Error(`R45: a link to a directory the lockfile does not declare was admitted: '${refused}'`);
    });
    await withLine('r45-pnpmfile-', async (rig) => {
      const lock = "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@w/a':\n        specifier: file:packages/a\n        version: file:packages/a\n  packages/a: {}\n";
      const refused = await admissionOf(rig, { 'pnpm-lock.yaml': lock, ...member }, [PNPM_INSTALLER]);
      if (!refused.includes('file:packages/a')) throw new Error(`R45: a pnpm file: dependency was admitted: '${refused}'`);
    });
    await withLine('r45-pnpmpeer-', async (rig) => {
      const lock = `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@w/a':\n        specifier: workspace:*\n        version: link:packages/a\n  packages/a: {}\npackages:\n  plugin@1.0.0:\n    resolution: {integrity: sha512-${'A'.repeat(86)}==}\n    peerDependencies:\n      '@w/a': '*'\n`;
      const refused = await admissionOf(rig, { 'pnpm-lock.yaml': lock, ...member }, [PNPM_INSTALLER]);
      if (!refused.includes('plugin@1.0.0, installed from the registry, depends on @w/a')) throw new Error(`R45: a pnpm link under a registry package's peer was admitted: '${refused}'`);
    });
    // A change that links what the base does not: the attack R34's review found, made by the change. Refused before any install, so no check starts.
    await withLine('r45-added-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const sandbox = await recording();
      const adding = await workspaceLock({ 'node_modules/vitest': { resolved: 'packages/judge', link: true }, 'packages/judge': { name: 'vitest', version: '9.9.9' } });
      const driver = await writing({ 'package-lock.json': adding, 'packages/a/index.js': "module.exports = 'changed';\n" }, sandbox);
      const components = await rig.components({ sandbox, driver, reviewer: driver }, { work: false });
      refusalOf(await startRun(await rig.request(components)), 'R45 added link');
      const state = await rig.state();
      const bundle = (await Promise.all(state.evidenceRefs.map((r) => readRecord<EvidenceBundle>(components.vault, r)))).at(-1);
      const reason = bundle?.unstarted.find((u) => u.checkId === LOADS_MEMBER.id)?.reason ?? '';
      if (state.tasks[HELLO_TASK] === 'passed' || !reason.includes('node_modules/vitest -> packages/judge') || !reason.includes("which the base's package-lock.json does not")) {
        throw new Error(`R45: a change adding a workspace link left the task ${String(state.tasks[HELLO_TASK])}, its check unstarted for '${reason}'`);
      }
    });
    // An install that makes a member's file a command: the link is inside the tree by its text, and reaches the member through its link.
    await withLine('r45-bin-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const bin = "fs.mkdirSync('node_modules/.bin', { recursive: true }); fs.symlinkSync('../@w/a/cli.js', 'node_modules/.bin/a-cli', 'file');";
      const components = await rig.components({ installers: (await standInThen(rig, bin)) as never });
      refusalOf(await startRun(await rig.request(components)), 'R45 member command');
      const reason = await unstartedOnBase(rig, components, LOADS_MEMBER.id);
      if (!reason.includes('node_modules/.bin/a-cli')) throw new Error(`R45: an install that linked a member's file into .bin left the check unstarted for '${reason}'`);
    });
    // The lockfile's own dependency fields are the change's to write: a package whose installed manifest names a member is refused whatever its entry says.
    await withLine('r45-omitted-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const host = "fs.mkdirSync('node_modules/host', { recursive: true }); fs.writeFileSync('node_modules/host/package.json', JSON.stringify({ name: 'host', version: '1.0.0', peerDependencies: { '@w/a': '*' } }));";
      const components = await rig.components({ installers: (await standInThen(rig, host)) as never });
      refusalOf(await startRun(await rig.request(components)), 'R45 omitted dependency');
      const reason = await unstartedOnBase(rig, components, LOADS_MEMBER.id);
      if (!reason.includes('node_modules/host depends on @w/a')) throw new Error(`R45: an installed package that depends on a member's name left the check unstarted for '${reason}'`);
    });
    // An install that leaves a declared link unwritten: the evidence would name a link that is not there.
    await withLine('r45-unwritten-', async (rig) => {
      const { startRun } = await api();
      await withWorkspace(rig, await workspaceLock());
      await writeManifest(rig.dirs, [LOADS_MEMBER]);
      const components = await rig.components({ installers: (await standInThen(rig, "fs.rmSync('node_modules/@w/a');")) as never });
      refusalOf(await startRun(await rig.request(components)), 'R45 unwritten link');
      const reason = await unstartedOnBase(rig, components, LOADS_MEMBER.id);
      if (!reason.includes('did not write node_modules/@w/a -> packages/a')) throw new Error(`R45: an install that left a declared link unwritten left the check unstarted for '${reason}'`);
    });
    await withLine('r45-importer-', async (rig) => {
      const lock = "lockfileVersion: '9.0'\nimporters:\n  .: {}\n  ../out:\n    dependencies:\n      '@w/a':\n        specifier: workspace:*\n        version: link:packages/a\n  packages/a: {}\n";
      const refused = await admissionOf(rig, { 'pnpm-lock.yaml': lock, ...member }, [PNPM_INSTALLER]);
      if (!refused.includes('importer ../out is not a directory of the tree')) throw new Error(`R45: a pnpm importer outside the tree was admitted: '${refused}'`);
    });
    const tree = await mkdtemp(join(tmpdir(), 'r45-runner-'));
    try {
      const runner = new VitestAdapter(4);
      await mkdir(join(tree, 'judge'), { recursive: true });
      await writeFile(join(tree, 'judge', 'vitest.mjs'), '');
      await mkdir(join(tree, 'node_modules', '.store', 'vitest'), { recursive: true });
      await writeFile(join(tree, 'node_modules', '.store', 'vitest', 'vitest.mjs'), '');
      // A link inside the install, as pnpm lays a package out, is the install's own.
      await symlink(join('.store', 'vitest'), join(tree, 'node_modules', 'vitest'), 'dir');
      const inside = await runner.missingRunner(tree);
      if (inside !== null) throw new Error(`R45: a runner linked inside the install was refused: ${inside}`);
      await rm(join(tree, 'node_modules', 'vitest'));
      await symlink(join('..', 'judge'), join(tree, 'node_modules', 'vitest'), 'dir');
      const outside = await runner.missingRunner(tree);
      if (outside?.includes('a link out of the install') !== true) throw new Error(`R45: a runner linked to a directory of the tree was ${String(outside)}`);
      // The dependency tree itself linked to a directory of the tree: it cannot vouch for the runner under it.
      await mkdir(join(tree, 'linked', 'judge', 'vitest'), { recursive: true });
      await writeFile(join(tree, 'linked', 'judge', 'vitest', 'vitest.mjs'), '');
      await symlink('judge', join(tree, 'linked', 'node_modules'), 'dir');
      const whole = await runner.missingRunner(join(tree, 'linked'));
      if (whole?.includes('a link out of the install') !== true) throw new Error(`R45: a runner under a linked dependency tree was ${String(whole)}`);
    } finally {
      await rm(tree, { recursive: true, force: true });
    }
  },
});

export const PNPM_KEEPS_MEMBERS_FROM_HASHED_CODE: LocalAssertion = runtime({
  id: 'I3.pnpm-workspace-keeps-members-from-hashed-code',
  title:
    "pnpm's declared install, in its pinned image with no network once corepack has fetched pnpm, installs a workspace from its root lockfile: one member loads another through its link and a packed dependency beside it, no member's script runs, and code inside an installed dependency that asks for a member by name finds nothing, where the same install without PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES=false in its environment, which is where pnpm 12 reads the setting, hands it the member's directory (R45, A-R45-01; R84, A-R84-01)",
  timeoutMs: 600_000,
  run: async () => {
    const { PNPM_INSTALLER } = await adapters();
    const [corepack, pnpm] = PNPM_INSTALLER.steps[0];
    if (corepack !== 'corepack' || pnpm === undefined) throw new Error(`R45: pnpm's install does not start through corepack: ${PNPM_INSTALLER.steps[0].join(' ')}`);
    const volume = `conformance-r45-${randomUUID()}`;
    await docker('docker', ['volume', 'create', volume]);
    try {
      // The one step with a network: corepack fetches the pinned pnpm into the volume. Nothing of the workspace exists yet.
      await docker('docker', ['run', '--rm', '-v', `${volume}:/corepack`, '-e', 'COREPACK_HOME=/corepack', '-e', 'COREPACK_ENABLE_DOWNLOAD_PROMPT=0', '-e', 'HOME=/tmp', PNPM_INSTALLER.image, corepack, pnpm, '--version']).catch((error: unknown) => {
        throw new Error(`R45: corepack could not fetch ${pnpm}, so pnpm's install is not proved: ${(error as { stderr?: string }).stderr ?? String(error)}`);
      });
      const lock = `${corepack} ${pnpm} install --lockfile-only --ignore-scripts --offline`;
      const read = await asTheInstallReads(PNPM_INSTALLER, PNPM_WORKSPACE);
      const declared = await probe(PNPM_INSTALLER.image, PNPM_INSTALLER.steps[0], PNPM_INSTALLER.env, lock, PNPM_WORKSPACE, read, { volume });
      if (declared.member !== '/tmp/w/packages/a/index.js' || declared.dep !== 'dep') throw new Error(`R45: pnpm's workspace install left a member loading ${JSON.stringify(declared)}`);
      if (declared.ran) throw new Error("R45: pnpm's declared install ran a member's script");
      if (declared.hashed !== 'nothing') throw new Error(`R45: under pnpm's declared install, code inside an installed dependency loaded ${declared.hashed} by a member's name`);
      // The probe can see a member reached: pnpm's default hoists members beside the registry packages.
      if (PNPM_INSTALLER.env.PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES !== 'false') throw new Error("R45: pnpm's install environment does not set PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES=false");
      const hoisting = Object.fromEntries(Object.entries(PNPM_INSTALLER.env).filter(([name]) => name !== 'PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES'));
      const bare = await probe(PNPM_INSTALLER.image, PNPM_INSTALLER.steps[0], hoisting, lock, PNPM_WORKSPACE, read, { volume });
      if (bare.hashed !== '/tmp/w/packages/a/index.js') throw new Error(`R45: without the setting the probe saw an installed dependency load ${bare.hashed}, so it proves nothing`);
    } finally {
      await docker('docker', ['volume', 'rm', '-f', volume]).catch(() => undefined);
    }
  },
});

/** R45's assertions, each under the rule that no agent is judged by code it can write. */
export const R45_I3: readonly LocalAssertion[] = [WORKSPACE_INSTALLS, MEMBER_SCRIPTS_NEVER_RUN, LINKS_NEVER_REACH_HASHED_CODE, PNPM_KEEPS_MEMBERS_FROM_HASHED_CODE];
