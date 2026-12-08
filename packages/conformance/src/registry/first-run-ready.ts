/**
 * R64: what a first-time operator learns before the first run instead of
 * during it. The security checks a manifest pins are run once over a commit,
 * by the function a run's base scan runs, and one that does not finish is
 * reported as that (#183); and `init` offers a second model family without
 * seating it (#209). Each assertion fails when its behaviour is deleted (I8).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BuiltGraph, SecurityPrecheck } from '@olympus-ai/api';
import type { SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { asClone, vitestRepository } from './init.js';
import { withVaultDirs, type VaultDirs } from './local-vault.js';

const api = async () => import('@olympus-ai/api');

const MANIFEST = '.factory/verify.json';

/** `init`'s own manifest, its two scanner images the stand-ins': the checks, rules, and timeouts a first run has. */
async function standInManifest(): Promise<{ text: string; timeouts: Record<string, number>; images: Record<string, string> }> {
  const { stackManifest } = await api();
  const { STAND_IN_SECRET_SCAN_IMAGE, STAND_IN_STATIC_ANALYSIS_IMAGE } = await import('@olympus-ai/adapters');
  const images: Record<string, string> = { 'secret-scan': STAND_IN_SECRET_SCAN_IMAGE, 'static-analysis': STAND_IN_STATIC_ANALYSIS_IMAGE };
  const checks = (stackManifest().checks as Array<Record<string, unknown>>).map((check) => {
    const image = images[String(check.kind)];
    return image === undefined ? check : { ...check, image };
  });
  const timeouts = Object.fromEntries(checks.filter((c) => typeof c.image === 'string').map((c) => [String(c.id), Number(c.timeoutMs)]));
  const pinned = Object.fromEntries(checks.filter((c) => typeof c.image === 'string').map((c) => [String(c.id), String(c.image)]));
  return { text: `${JSON.stringify({ checks }, null, 2)}\n`, timeouts, images: pinned };
}

/** A stub sandbox that records each spec it provisions, and refuses `exec` in a sandbox of `stopImage` as a provider does one past its wall clock. */
export async function recordingSandbox(stopImage: string | null): Promise<{ sandbox: SandboxProvider; specs: SandboxSpec[] }> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  const inner = new StubSandboxProvider();
  const specs: SandboxSpec[] = [];
  const images = new Map<unknown, string>();
  const sandbox = new Proxy(inner, {
    get(target, key) {
      if (key === 'provision') {
        return async (spec: SandboxSpec) => {
          specs.push(spec);
          const handle = await target.provision(spec);
          images.set(handle, spec.image);
          return handle;
        };
      }
      if (key === 'exec') {
        return (handle: Parameters<SandboxProvider['exec']>[0], ...rest: unknown[]) => {
          if (stopImage !== null && images.get(handle) === stopImage) {
            return Promise.reject(new Error(`sandbox ${String(handle)} exceeded its wall-clock limit; it was killed with its sandbox, and none of its output is returned`));
          }
          return (target.exec as (...args: unknown[]) => unknown).call(target, handle, ...rest);
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as SandboxProvider;
  return { sandbox, specs };
}

/** The graph a stub host composes: the stand-in scanners over `sandbox`, every seat one stub-backed driver. */
async function graphOver(dirs: VaultDirs, base: string, sandbox: SandboxProvider, scanners?: BuiltGraph['scanners']): Promise<BuiltGraph> {
  const [{ buildGraph, localWorkspaceStore, STAND_IN_SCANNERS }, { LocalVault }, { ClaudeCodeDriver }] = await Promise.all([
    api(), import('@olympus-ai/vault'), import('@olympus-ai/driver-claude-code'),
  ]);
  const driver = new ClaudeCodeDriver({ provider: sandbox });
  const user = process.getuid === undefined ? { uid: 1000, gid: 1000 } : undefined;
  const root = join(base, 'trees');
  return buildGraph({
    vault: new LocalVault(dirs), sandbox, driver, reviewer: driver,
    drafting: { specDrafter: driver, specCritic: driver, testDrafter: driver, testCritic: driver, planner: driver, planCritic: driver },
    workspaces: localWorkspaceStore(user === undefined ? { root } : { root, user }),
    scanners: scanners ?? STAND_IN_SCANNERS,
  });
}

function ran(precheck: SecurityPrecheck, what: string): Extract<SecurityPrecheck, { ok: true }> {
  if (!precheck.ok) throw new Error(`R64: ${what} was refused: ${JSON.stringify(precheck.problems)}`);
  return precheck;
}

export const SECURITY_CHECKS_RUN_ONCE_BEFORE_ANY_RUN: LocalAssertion = runtime({
  id: 'I5.security-checks-are-run-once-before-any-run',
  title:
    "the readiness pre-check runs each security check the manifest pins once over the commit's tree, every sandbox it has the check's own by its image, read-only, with no egress, under the check's own timeout as its wall clock, with a committed dependency tree removed as an install removes it and an uncommitted file never read, and reports each as finished with its duration and the findings the commit holds; a check its sandbox stops at the wall clock is reported as no result with the reason, one whose scanner wrote no whole report over the tree as unreadable, and one whose scanner wrote none over the runtime's proof as no result with its exit, never as finished or clean; and a manifest pinning an image other than the one declared for the kind, or named by a path that leaves the workspace as spelled or through a link, is refused before any sandbox is provisioned (R64, #183)",
  run: async () => {
    const { securityPrecheck, precheckPassed } = await api();
    const { STAND_IN_STATIC_ANALYSIS_IMAGE } = await import('@olympus-ai/adapters');
    const secret = `SEEDED-SECRET-${'Q7W8E9R0T1'.repeat(2)}`;
    await withVaultDirs('r64-precheck-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      // A dependency tree the repository committed: the install removes it before any check, so no base scan reads it.
      await mkdir(join(dirs.artifacts, 'node_modules', 'left'), { recursive: true });
      await writeFile(join(dirs.artifacts, 'node_modules', 'left', 'index.js'), `// ${secret}\n`);
      // One secret the commit does hold, outside every dependency tree: the scan must read it, so a scan of nothing is not a pass.
      await writeFile(join(dirs.artifacts, 'committed.txt'), `${secret}\n`);
      const commit = asClone(dirs.artifacts);
      // After the commit, as `init` leaves them: the manifest, and a file no commit holds.
      const manifest = await standInManifest();
      await mkdir(join(dirs.artifacts, '.factory'), { recursive: true });
      await writeFile(join(dirs.artifacts, MANIFEST), manifest.text);
      await writeFile(join(dirs.artifacts, 'uncommitted.txt'), `${secret}\n`);
      const before = execFileSync('git', ['-C', dirs.artifacts, 'status', '--porcelain', '--ignored'], { encoding: 'utf8' });

      const clean = await recordingSandbox(null);
      const first = ran(await securityPrecheck({ components: await graphOver(dirs, base, clean.sandbox), checkout: dirs.artifacts, commit, manifest: MANIFEST }), 'the pre-check');
      const pinned = Object.keys(manifest.timeouts);
      if (first.checks.map((c) => c.checkId).join(',') !== pinned.join(',')) throw new Error(`R64: the pre-check ran ${first.checks.map((c) => c.checkId).join(',')}, not the manifest's security checks (${pinned.join(',')}) in its order and nothing else`);
      for (const check of first.checks) {
        if (check.outcome !== 'finished') throw new Error(`R64: ${check.checkId} over a small repository was reported ${JSON.stringify(check)}, not finished`);
        // The secret scan counts the one committed secret: none means it read nothing, more that it read a committed dependency tree or the working copy.
        const held = check.kind === 'secret-scan' ? 1 : 0;
        if (check.findings !== held) throw new Error(`R64: ${check.checkId} counted ${String(check.findings)} findings where the commit holds ${String(held)}: it read nothing, or a committed dependency tree, or the working copy`);
        if (check.timeoutMs !== manifest.timeouts[check.checkId]) throw new Error(`R64: ${check.checkId} is reported with a timeout of ${String(check.timeoutMs)}ms, not the manifest's`);
        if ((check.collectedBy as string) !== 'runtime' || !Number.isFinite(check.durationMs) || check.durationMs < 0) throw new Error(`R64: ${check.checkId} is reported ${JSON.stringify(check)}, not as collected by the runtime with the time it took`);
      }
      if (!precheckPassed(first)) throw new Error('R64: finished checks did not read as passed');
      if (first.removed.join(',') !== 'node_modules') throw new Error(`R64: the pre-check removed ${JSON.stringify(first.removed)}, not the committed dependency tree`);
      // A check has a sandbox for each tree its scan reads (R85): every one is a pinned check's, by its image, and each check's are together, in the manifest's order.
      const owners = clean.specs.map((spec) => pinned.find((id) => manifest.images[id] === spec.image));
      const inOrder = owners.filter((id, i) => i === 0 || id !== owners[i - 1]);
      if (owners.includes(undefined) || inOrder.join(',') !== pinned.join(',')) throw new Error(`R64: the pre-check provisioned sandboxes for ${JSON.stringify(owners)}, not one run of sandboxes for each of ${pinned.join(',')} in that order`);
      for (const [i, spec] of clean.specs.entries()) {
        const check = first.checks.find((c) => c.checkId === owners[i]);
        if (spec.limits.wallClockMs !== check?.timeoutMs) throw new Error(`R64: sandbox ${String(i)} ran under a wall clock of ${String(spec.limits.wallClockMs)}ms, not its check's timeout`);
        if (spec.egress.mode !== 'deny-all' || spec.mounts.workspace.mode !== 'ro') throw new Error(`R64: sandbox ${String(i)} was given ${spec.egress.mode} egress and a ${spec.mounts.workspace.mode} tree`);
      }
      const after = execFileSync('git', ['-C', dirs.artifacts, 'status', '--porcelain', '--ignored'], { encoding: 'utf8' });
      if (after !== before) throw new Error('R64: the pre-check changed the working copy');

      // One scanner's sandbox is stopped as a provider stops one past its wall clock.
      const stopped = await recordingSandbox(STAND_IN_STATIC_ANALYSIS_IMAGE);
      const second = ran(await securityPrecheck({ components: await graphOver(dirs, base, stopped.sandbox), checkout: dirs.artifacts, commit, manifest: MANIFEST }), 'the pre-check over a stopped scanner');
      const secretScan = second.checks.find((c) => c.kind === 'secret-scan');
      const staticAnalysis = second.checks.find((c) => c.kind === 'static-analysis');
      if (secretScan?.outcome !== 'finished') throw new Error(`R64: the scan that was not stopped was reported ${JSON.stringify(secretScan)}`);
      if (staticAnalysis?.outcome !== 'no-result' || staticAnalysis.at !== 'exec' || !staticAnalysis.detail.includes('wall-clock limit')) {
        throw new Error(`R64: a scan stopped at its wall clock was reported ${JSON.stringify(staticAnalysis)}, not as no result with the reason`);
      }
      if (precheckPassed(second)) throw new Error('R64: a pre-check with a scan that did not finish read as passed');

      // A manifest admission would refuse: nothing is provisioned for it.
      const foreign = JSON.parse(manifest.text) as { checks: Array<Record<string, unknown>> };
      const tampered = { checks: foreign.checks.map((c) => (c.kind === 'secret-scan' ? { ...c, image: `other/scanner@sha256:${'1'.repeat(64)}` } : c)) };
      await writeFile(join(dirs.artifacts, '.factory', 'other.json'), JSON.stringify(tampered));
      const none = await recordingSandbox(null);
      const refused = await securityPrecheck({ components: await graphOver(dirs, base, none.sandbox), checkout: dirs.artifacts, commit, manifest: '.factory/other.json' });
      if (refused.ok || !refused.problems.some((p) => p.code === 'not-pinned')) throw new Error(`R64: a manifest pinning another scanner image was answered ${JSON.stringify(refused)}, not refused`);
      if (none.specs.length !== 0) throw new Error('R64: a refused manifest still had a sandbox provisioned for it');

      // A scanner that ends over the tree on an exit it does not end a whole scan with wrote no report: unreadable, never finished or clean.
      const { STAND_IN_SCANNERS } = await api();
      const standIn = STAND_IN_SCANNERS.secretScan;
      // It reports over the runtime's proof, which alone holds the proof's own files, and exits 3 over the tree.
      const overProofOnly = `if (!require('node:fs').existsSync(${JSON.stringify(standIn.proof?.files[0])})) process.exit(3);`;
      const exits = { ...STAND_IN_SCANNERS, secretScan: { ...standIn, invocation: (config: string) => ['node', '-e', `${overProofOnly}\n${standIn.invocation(config)[2] ?? ''}`] as const } };
      const third = ran(await securityPrecheck({ components: await graphOver(dirs, base, (await recordingSandbox(null)).sandbox, exits), checkout: dirs.artifacts, commit, manifest: MANIFEST }), 'the pre-check over a scanner that exits 3 over the tree');
      const unread = third.checks.find((c) => c.kind === 'secret-scan');
      if (unread?.outcome !== 'unreadable' || unread.exitCode !== 3 || precheckPassed(third)) throw new Error(`R64: a scanner that exited 3 over the tree was reported ${JSON.stringify(unread)}, not as unreadable and not passed`);

      // One that ends so over the proof of what it can find never reaches the tree: no result, with the exit, never finished or clean (R85).
      const always = { ...STAND_IN_SCANNERS, secretScan: { ...standIn, invocation: () => ['node', '-e', 'process.exit(3)'] as const } };
      const fourth = ran(await securityPrecheck({ components: await graphOver(dirs, base, (await recordingSandbox(null)).sandbox, always), checkout: dirs.artifacts, commit, manifest: MANIFEST }), 'the pre-check over a scanner that always exits 3');
      const unproved = fourth.checks.find((c) => c.kind === 'secret-scan');
      if (unproved?.outcome !== 'no-result' || unproved.at !== 'exec' || !unproved.detail.includes('exit 3') || precheckPassed(fourth)) throw new Error(`R64: a scanner that exited 3 over its proof was reported ${JSON.stringify(unproved)}, not as no result with the exit and not passed`);

      // A manifest path that leaves the workspace, as spelled or through a link, is refused before anything is read or provisioned.
      const outside = join(base, 'outside.json');
      await writeFile(outside, manifest.text);
      await symlink(outside, join(dirs.artifacts, '.factory', 'linked.json'), 'file');
      for (const path of ['../outside.json', '.factory/linked.json']) {
        const out = await recordingSandbox(null);
        const left = await securityPrecheck({ components: await graphOver(dirs, base, out.sandbox), checkout: dirs.artifacts, commit, manifest: path });
        if (left.ok || !left.problems.some((p) => p.code === 'escapes') || out.specs.length !== 0) throw new Error(`R64: the manifest path ${path}, which leaves the workspace, was answered ${JSON.stringify(left).slice(0, 300)}`);
      }
    });
  },
});

export const INIT_OFFERS_A_SECOND_FAMILY_WITHOUT_SEATING_IT: LocalAssertion = runtime({
  id: 'I5.init-offers-a-second-family-without-seating-it',
  title:
    "init writes the second model family's two variables into the host's environment file commented out, with what they buy and what they cost and no key; the file as written passes the host's start-up checks and seats no second family; with the two lines uncommented and a key filled in, start-up accepts the pair and seats the critics, the reviewer, and the test drafter on it; and init's printed next steps name the offer and the readiness command that runs the security checks before the first run (R64, #209, #183)",
  run: async () => {
    const { checkStartup, initReport, initSetup, mergeEnvFile, seatedDrivers, SECOND_FAMILY_SEATS } = await api();
    await withVaultDirs('r64-init-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      asClone(dirs.artifacts);
      const outcome = await initSetup({ repository: dirs.artifacts, configDirectory: join(base, 'config'), baseBranch: 'trial', hostHasUids: false });
      if (!outcome.ok) throw new Error(`R64: init refused a vitest repository: ${JSON.stringify(outcome)}`);
      const text = await readFile(outcome.envFile, 'utf8');
      const seats = `# FACTORY_CODEX_SEATS=${SECOND_FAMILY_SEATS.join(',')}`;
      const lines = text.split('\n');
      if (!lines.includes(seats) || !lines.includes('# FACTORY_CODEX_KEY=')) throw new Error("R64: init's environment file does not hold the second family's two variables, commented out");
      if (!text.includes('What it buys:') || !text.includes('What it costs:')) throw new Error("R64: init's environment file does not say what a second family buys and what it costs");

      const byHand = { ANTHROPIC_API_KEY: 'sk-ant-by-hand', FACTORY_GIT_TOKEN: 'git-token-by-hand' };
      const accepts = () => Promise.resolve(null);
      // As written: the host starts, and no second family is seated.
      const written = mergeEnvFile(outcome.envFile, text, byHand);
      if (!written.ok) throw new Error(`R64: the host refuses init's environment file: ${written.problems.join('; ')}`);
      const one = await checkStartup(written.env, undefined, { uids: false }, accepts, { codex: () => Promise.reject(new Error('R64: start-up asked about a Codex key the file does not set')) });
      if (!one.ok) throw new Error(`R64: the host's start-up refuses init's configuration: ${one.problems.join('; ')}`);
      if (one.settings.codex !== null) throw new Error(`R64: init's file as written seats a second family: ${JSON.stringify(one.settings.codex.seats)}`);

      // Uncommented, with a key: the pair is one the host accepts, on the recommended seats.
      const uncommented = lines.map((line) => (line === seats ? line.slice(2) : line === '# FACTORY_CODEX_KEY=' ? 'FACTORY_CODEX_KEY=sk-by-hand' : line)).join('\n');
      const merged = mergeEnvFile(outcome.envFile, uncommented, byHand);
      if (!merged.ok) throw new Error(`R64: the host refuses the file with the second family uncommented: ${merged.problems.join('; ')}`);
      const two = await checkStartup(merged.env, undefined, { uids: false }, accepts, { codex: accepts });
      if (!two.ok) throw new Error(`R64: start-up refuses the second family init offers: ${two.problems.join('; ')}`);
      if (two.settings.codex?.seats.join(',') !== 'specCritic,testCritic,planCritic,reviewer,testDrafter') {
        throw new Error(`R64: the second family init offers is seated at ${JSON.stringify(two.settings.codex?.seats)}, not the critics, the reviewer, and the test drafter`);
      }
      // What the host composes from those settings, by the function it composes with: the second family in those five seats, the plan critic among them since the policy init writes grants planning (R90), and not in the builder's, a drafter's, or the planner's.
      const seated = seatedDrivers('first', null, { driver: 'second', seats: two.settings.codex.seats });
      const second = Object.entries(seated).filter(([, family]) => family === 'second').map(([seat]) => seat).sort().join(',');
      if (second !== 'planCritic,reviewer,specCritic,testCritic,testDrafter' || seated.driver !== 'first' || seated.specDrafter !== 'first' || seated.planner !== 'first') {
        throw new Error(`R64: from the settings init offers the host seats ${JSON.stringify(seated)}: not the second family as the critics, the reviewer, and the test drafter, with the builder left on the first`);
      }

      const report = initReport(outcome);
      if (!report.some((line) => line.includes('second model family') && line.includes('OpenAI account'))) throw new Error("R64: init's printed next steps do not name the second family and what it costs");
      const readiness = report.findIndex((line) => line.includes(' readiness --manifest .factory/verify.json'));
      const create = report.findIndex((line) => line.includes(' create --workspace '));
      if (readiness === -1 || create < readiness) throw new Error("R64: init's printed next steps do not name the readiness command that runs the security checks before the first run");
    });
  },
});

export const R64_I5: readonly LocalAssertion[] = [SECURITY_CHECKS_RUN_ONCE_BEFORE_ANY_RUN, INIT_OFFERS_A_SECOND_FAMILY_WITHOUT_SEATING_IT];
