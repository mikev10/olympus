/**
 * R36b: `init` writes a setup admission accepts, and refuses what it cannot
 * back; the host refuses a missing container user where it needs one. Each
 * assertion fails when its check is deleted (I8). The paid half, `init`'s
 * output through the real driver to a merged pull request, is in
 * `packages/api/test/paid/`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { InitOutcome, RunRequest } from '@olympus-ai/api';
import { runtime } from '../kit/assert.js';
import { commitFixture } from '../kit/git.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { exampleGraph } from './first-run.js';
import { withVaultDirs } from './local-vault.js';
import { RIG_READINESS } from './line.js';

const api = async () => import('@olympus-ai/api');

/** A small TypeScript repository with vitest 4 and a hashed lockfile: the calc corpus repository's own product files. */
export async function vitestRepository(dir: string): Promise<void> {
  const calc = join(workspaceRoot(), 'corpus', 'v1', 'repos', 'calc');
  await mkdir(join(dir, 'test'), { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) await cp(join(calc, file), join(dir, file));
  await cp(join(calc, 'src'), join(dir, 'src'), { recursive: true });
  await cp(join(calc, 'test', 'math.test.ts'), join(dir, 'test', 'math.test.ts'));
}

/** The repository as a user's clone: committed, with a GitHub origin. */
export function asClone(dir: string): string {
  const commit = commitFixture(dir);
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://github.com/example/calc.git'], { stdio: 'ignore' });
  return commit;
}

async function init(repository: string, configDirectory: string, hostHasUids = true): Promise<InitOutcome> {
  const { initSetup } = await api();
  return initSetup({ repository, configDirectory, baseBranch: 'trial', hostHasUids });
}

export const INIT_SETUP_ADMITTED: LocalAssertion = runtime({
  id: 'I5.init-setup-admitted',
  title:
    "init on a TypeScript repository with vitest writes a policy, roles, rubrics, a host environment file the host's start-up checks accept, and a manifest and graph under .factory/ that admission accepts for a run drafting its spec and tests, with the Claude Code driver in every seat: the only answer left is the cost to approve; and the policy, roles, and rubrics are outside the repository, a configuration directory equal to, inside, or containing it being refused with nothing written (R36b)",
  run: async () => {
    const { checkStartup, loadPolicyFile, mergeEnvFile, startRun } = await api();
    await withVaultDirs('r36b-init-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      const baseCommit = asClone(dirs.artifacts);
      // Outside means outside: a configuration directory equal to, inside, or containing the
      // repository is refused, and nothing is written (R36b review, codex-3).
      for (const [where, overlapping] of [['equal to', dirs.artifacts], ['inside', join(dirs.artifacts, 'cfg')], ['containing', dirname(dirs.artifacts)]] as const) {
        const refusedOverlap = await init(dirs.artifacts, overlapping, false);
        if (refusedOverlap.ok || refusedOverlap.reason !== 'config-inside-repository') {
          throw new Error(`R36b: a configuration directory ${where} the repository was answered ${JSON.stringify(refusedOverlap)}, not refused`);
        }
        if (existsSync(join(overlapping, 'policy.yaml')) || existsSync(join(dirs.artifacts, '.factory'))) throw new Error(`R36b: init refused a configuration directory ${where} the repository but wrote files`);
      }
      const config = join(base, 'config');
      const outcome = await init(dirs.artifacts, config, false);
      if (!outcome.ok) throw new Error(`R36b: init refused a vitest repository: ${JSON.stringify(outcome)}`);
      if (outcome.stack !== 'vitest@4') throw new Error(`R36b: init detected ${outcome.stack}, not vitest@4`);
      if (outcome.written.some((f) => f.startsWith(dirs.artifacts) && !f.includes('.factory'))) throw new Error('R36b: init wrote outside .factory/ in the repository');
      for (const f of ['policy.yaml', 'host.env', join('roles', 'builder.md'), join('rubrics', 'spec.md')]) {
        if (!existsSync(join(config, f))) throw new Error(`R36b: init wrote no ${f} in the configuration directory`);
      }
      // The host's own start-up checks, over the file and the two values set by hand.
      const text = await readFile(outcome.envFile, 'utf8');
      const merged = mergeEnvFile(outcome.envFile, text, { ANTHROPIC_API_KEY: 'sk-ant-by-hand', FACTORY_GIT_TOKEN: 'git-token-by-hand' });
      if (!merged.ok) throw new Error(`R36b: the host refuses init's environment file: ${merged.problems.join('; ')}`);
      // The key set by hand is not a real one, so the provider's answer is stood in for; `I5.host-refuses-a-rejected-key` owns that check (R55).
      const startup = await checkStartup(merged.env, undefined, { uids: false }, () => Promise.resolve(null));
      if (!startup.ok) throw new Error(`R36b: the host's start-up refuses init's configuration: ${startup.problems.join('; ')}`);
      if (startup.settings.repository !== dirs.artifacts && startup.settings.repository.toLowerCase() !== dirs.artifacts.toLowerCase()) {
        throw new Error(`R36b: the environment file admits ${startup.settings.repository}, not the repository`);
      }
      const loaded = await loadPolicyFile(startup.settings.policyFile);
      if (!loaded.ok) throw new Error(`R36b: init's policy does not load: ${JSON.stringify(loaded)}`);
      const req: RunRequest = {
        runId: 'r36b-init' as RunRequest['runId'],
        baseCommit, requestedLevel: 1, workspace: dirs.artifacts, policy: loaded.policy,
        roles: startup.settings.rolesDirectory, rubrics: startup.settings.rubricsDirectory,
        components: await exampleGraph(dirs, base), approvedCostUsd: null, readiness: RIG_READINESS,
        intent: { text: 'Add a multiply(a, b) function to src/math.ts that returns the product.', from: 'principal' },
        artifacts: { spec: 'draft', acceptanceTests: 'draft', verificationManifest: '.factory/verify.json', taskGraph: '.factory/graph.json' },
      };
      const admitted = await startRun(req);
      if (admitted.ok || admitted.reason !== 'cost-unapproved') throw new Error(`R36b: a run from init's files was answered ${JSON.stringify(admitted)}, not with the cost to approve`);
    });
  },
});

export const INIT_REFUSES_UNSUPPORTED_STACK: LocalAssertion = runtime({
  id: 'I5.init-refuses-an-unsupported-stack',
  title:
    "init refuses a repository the adapter detector finds no supported stack in — no package.json, Python manifest or go.mod, and one declaring both vitest and jest — naming what it found and that go test is supported, and writes no file (I5, R36b, R51)",
  run: async () => {
    await withVaultDirs('r36b-unsupported-', async (dirs, base) => {
      await writeFile(join(dirs.artifacts, 'README.md'), 'no stack here\n');
      asClone(dirs.artifacts);
      const config = join(base, 'config');
      const none = await init(dirs.artifacts, config);
      // The refusal names every stack init backs, Go among them (R51).
      if (none.ok || none.reason !== 'unsupported-stack' || !none.message.includes('package.json') || !none.message.includes('go test')) {
        throw new Error(`R36b: a repository with no stack was answered ${JSON.stringify(none)}, not refused naming what was found`);
      }
      if (existsSync(join(config, 'policy.yaml')) || existsSync(join(dirs.artifacts, '.factory'))) throw new Error('R36b: init wrote files for a stack it refused');
    });
    await withVaultDirs('r36b-ambiguous-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      const manifest = JSON.parse(await readFile(join(dirs.artifacts, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
      manifest.devDependencies.jest = '29.7.0';
      await writeFile(join(dirs.artifacts, 'package.json'), JSON.stringify(manifest));
      asClone(dirs.artifacts);
      const both = await init(dirs.artifacts, join(base, 'config'));
      if (both.ok || both.reason !== 'unsupported-stack' || !both.message.includes('vitest') || !both.message.includes('jest')) {
        throw new Error(`R36b: a repository declaring vitest and jest was answered ${JSON.stringify(both)}, not refused naming both`);
      }
    });
  },
});

export const INIT_REFUSES_TO_OVERWRITE: LocalAssertion = runtime({
  id: 'I5.init-refuses-to-overwrite',
  title:
    "init refuses when any file it would write exists — a .factory/graph.json in the repository, or a link there that points nowhere — naming it, and writes nothing else: no policy, no environment file, and the existing file keeps its bytes (I5, R36b)",
  run: async () => {
    await withVaultDirs('r36b-exists-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      asClone(dirs.artifacts);
      await mkdir(join(dirs.artifacts, '.factory'), { recursive: true });
      await writeFile(join(dirs.artifacts, '.factory', 'graph.json'), 'mine\n');
      const config = join(base, 'config');
      const outcome = await init(dirs.artifacts, config);
      if (outcome.ok || outcome.reason !== 'exists' || !outcome.message.includes('graph.json')) {
        throw new Error(`R36b: an existing graph.json was answered ${JSON.stringify(outcome)}, not refused`);
      }
      if (existsSync(join(config, 'policy.yaml')) || existsSync(join(config, 'host.env')) || existsSync(join(dirs.artifacts, '.factory', 'verify.json'))) {
        throw new Error('R36b: init refused but wrote other files');
      }
      if ((await readFile(join(dirs.artifacts, '.factory', 'graph.json'), 'utf8')) !== 'mine\n') throw new Error('R36b: init overwrote the existing graph.json');
    });
    // A link is something there, even one that points nowhere: it is refused before the first
    // write, not found by the last one after the rest are written (R36b review, codex-2).
    await withVaultDirs('r36b-dangling-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      asClone(dirs.artifacts);
      await mkdir(join(dirs.artifacts, '.factory'), { recursive: true });
      await symlink(join(base, 'nowhere.json'), join(dirs.artifacts, '.factory', 'graph.json'), 'file');
      const config = join(base, 'config');
      const outcome = await init(dirs.artifacts, config);
      if (outcome.ok || outcome.reason !== 'exists' || !outcome.message.includes('graph.json')) {
        throw new Error(`R36b: a dangling graph.json link was answered ${JSON.stringify(outcome)}, not refused`);
      }
      if (existsSync(join(config, 'policy.yaml')) || existsSync(join(config, 'host.env'))) throw new Error('R36b: init refused a dangling link but wrote other files');
    });
  },
});

export const HOST_REFUSES_MISSING_CONTAINER_USER: LocalAssertion = runtime({
  id: 'I5.host-refuses-a-missing-container-user-without-uids',
  title:
    "on a host with no uids, such as native Windows, start-up lists FACTORY_CONTAINER_UID and FACTORY_CONTAINER_GID unset among its problems before it listens, rather than failing when it composes; on a host with uids the same environment is not refused for them (#136)",
  run: async () => {
    const { readHostConfig } = await api();
    const env = {
      FACTORY_API_TOKEN: 'x'.repeat(40), FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: '/p.yaml', FACTORY_ROLES_DIR: '/roles',
      FACTORY_VAULT_STORE: '/vault', FACTORY_REPOSITORY: '/repo', FACTORY_TREES: '/trees', ANTHROPIC_API_KEY: 'k',
      FACTORY_GIT_REPOSITORY: 'o/n', FACTORY_GIT_BASE_BRANCH: 'b', FACTORY_GIT_TOKEN: 't',
    };
    const without = readHostConfig(env, { uids: false });
    if (without.ok || !without.problems.some((p) => p.includes('FACTORY_CONTAINER_UID') && p.includes('no uids'))) {
      throw new Error(`R36b: a host with no uids and no container user was answered ${JSON.stringify(without)}`);
    }
    const withUids = readHostConfig(env, { uids: true });
    if (!withUids.ok) throw new Error(`R36b control: the same environment on a host with uids was refused: ${withUids.problems.join('; ')}`);
    const given = readHostConfig({ ...env, FACTORY_CONTAINER_UID: '1000', FACTORY_CONTAINER_GID: '1000' }, { uids: false });
    if (!given.ok) throw new Error(`R36b control: a host with no uids and both set was refused: ${given.problems.join('; ')}`);
  },
});

export const INIT_SETUP_GRANTS_PLANNING: LocalAssertion = runtime({
  id: 'I4.init-setup-grants-planning-within-its-bound',
  title:
    "the policy init writes grants planning with a stated bound, one build task under the role builder and no other, with a scope at plan for the planner and its critic and no egress for either, and init writes both role files; a run from init's files that drafts its task graph is admitted with no hand edit, the only answer left being the cost to approve, and that cost counts the planner and its critic; each planning seat holds what the drafting seat of its kind holds apart from its station, and the role the bound lists has no egress; under the same policy with no planning grant the same run is refused for the missing grant (R90, #256)",
  run: async () => {
    const { checkStartup, loadPolicyFile, mergeEnvFile, startRun } = await api();
    await withVaultDirs('r90-init-', async (dirs, base) => {
      await vitestRepository(dirs.artifacts);
      const baseCommit = asClone(dirs.artifacts);
      const config = join(base, 'config');
      const outcome = await init(dirs.artifacts, config, false);
      if (!outcome.ok) throw new Error(`R90: init refused a vitest repository: ${JSON.stringify(outcome)}`);
      for (const role of ['planner.md', 'plan-critic.md']) {
        if (!existsSync(join(config, 'roles', role))) throw new Error(`R90: init wrote no roles/${role}, which a run drafting its task graph needs`);
      }
      const text = await readFile(outcome.envFile, 'utf8');
      const merged = mergeEnvFile(outcome.envFile, text, { ANTHROPIC_API_KEY: 'sk-ant-by-hand', FACTORY_GIT_TOKEN: 'git-token-by-hand' });
      if (!merged.ok) throw new Error(`R90: the host refuses init's environment file: ${merged.problems.join('; ')}`);
      const startup = await checkStartup(merged.env, undefined, { uids: false }, () => Promise.resolve(null));
      if (!startup.ok) throw new Error(`R90: the host's start-up refuses init's configuration: ${startup.problems.join('; ')}`);
      const loaded = await loadPolicyFile(startup.settings.policyFile);
      if (!loaded.ok) throw new Error(`R90: init's policy does not load: ${JSON.stringify(loaded)}`);

      // The bound is held, not only its presence: a default that grants more is one people run with (D-R90-02).
      const planning = loaded.policy.planning;
      if (planning === null) throw new Error("R90: init's policy grants no planning, so --draft-plan is refused on a first run");
      if (planning.maxBuildTasks !== 1 || planning.roles.join(',') !== 'builder') {
        throw new Error(`R90: init's policy bounds a drafted graph at ${String(planning.maxBuildTasks)} build task(s) under ${JSON.stringify(planning.roles)}, not one under builder`);
      }
      const scopes = new Map(Object.entries(loaded.policy.roles));
      for (const role of ['planner', 'plan-critic']) {
        const scope = scopes.get(role);
        if (scope === undefined) throw new Error(`R90: init's policy seats no ${role}`);
        if (scope.stations.join(',') !== 'plan') throw new Error(`R90: init's policy seats the ${role} at ${JSON.stringify(scope.stations)}, not at plan alone`);
        if (scope.network.egress !== 'none') throw new Error(`R90: init's policy gives the ${role} egress ${JSON.stringify(scope.network.egress)}`);
      }
      // What each planning seat holds beyond its station is what the drafting seat of its kind holds, and no more:
      // tools, globs, tier, ceiling, budget, grants. A planner given Bash or a larger budget alone differs from it
      // (R90 review, gemini-4).
      const apart = (role: string): string => JSON.stringify({ ...scopes.get(role), stations: null });
      for (const [seat, like] of [['planner', 'spec-drafter'], ['plan-critic', 'spec-critic']] as const) {
        if (apart(seat) !== apart(like)) throw new Error(`R90: init's policy gives the ${seat} a scope that differs from the ${like}'s in more than its station: ${apart(seat)} against ${apart(like)}`);
      }
      // A planner seating a task under a role hands it that role's network, so the roles the bound lists reach
      // nothing in the default (R90 review, codex-3).
      for (const role of planning.roles) {
        const egress = scopes.get(role)?.network.egress;
        if (egress !== 'none') throw new Error(`R90: init's policy lets a planner seat a task under ${role}, whose egress is ${JSON.stringify(egress)}, not none`);
      }

      const request = async (policy: RunRequest['policy'], runId: string, taskGraph: string): Promise<RunRequest> => ({
        runId: runId as RunRequest['runId'],
        baseCommit, requestedLevel: 1, workspace: dirs.artifacts, policy,
        roles: startup.settings.rolesDirectory, rubrics: startup.settings.rubricsDirectory,
        components: await exampleGraph(dirs, base), approvedCostUsd: null, readiness: RIG_READINESS,
        intent: { text: 'Add a multiply(a, b) function to src/math.ts that returns the product.', from: 'principal' },
        artifacts: { spec: 'draft', acceptanceTests: 'draft', verificationManifest: '.factory/verify.json', taskGraph },
      });
      const drafted = await startRun(await request(loaded.policy, 'r90-init-drafted', 'draft'));
      if (drafted.ok || drafted.reason !== 'cost-unapproved') throw new Error(`R90: a run from init's files drafting its task graph was answered ${JSON.stringify(drafted)}, not with the cost to approve`);
      const supplied = await startRun(await request(loaded.policy, 'r90-init-supplied', '.factory/graph.json'));
      if (supplied.ok || supplied.reason !== 'cost-unapproved') throw new Error(`R90: a run from init's files with its graph supplied was answered ${JSON.stringify(supplied)}, not with the cost to approve`);
      // One build task either way, so what the drafted run adds is the planner and its critic and nothing else.
      if (!(drafted.worstCase.usd > supplied.worstCase.usd)) {
        throw new Error(`R90: the drafted run's worst case, ${String(drafted.worstCase.usd)}, does not count a planner and a critic over the supplied graph's ${String(supplied.worstCase.usd)}`);
      }

      // Control: the grant is what admits it. The same policy with no planning grant refuses the same run. The grant
      // is taken out of the loaded policy, not out of the file's text, so how the file spells the key does not matter
      // (R90 review, codex-5, gemini-5).
      const refused = await startRun(await request({ ...loaded.policy, planning: null }, 'r90-init-ungranted', 'draft'));
      if (refused.ok || refused.reason !== 'policy-refused' || refused.station !== 'plan' || refused.refusal.reason !== 'capability-missing') {
        throw new Error(`R90 control: without the planning key the drafted run was answered ${JSON.stringify(refused)}, not refused for the missing grant`);
      }
    });
  },
});

export const R36B_I5: readonly LocalAssertion[] = [INIT_SETUP_ADMITTED, INIT_REFUSES_UNSUPPORTED_STACK, INIT_REFUSES_TO_OVERWRITE, HOST_REFUSES_MISSING_CONTAINER_USER];
export const R90_I4: readonly LocalAssertion[] = [INIT_SETUP_GRANTS_PLANNING];
