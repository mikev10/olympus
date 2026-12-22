/**
 * `integrate`'s merge, its credential, and the per-run report (I1b).
 *
 * The line runs over the real filesystem Vault, the stub sandbox, and a stub
 * driver, as the other line assertions do, with a real `GitHubIntegrator`
 * pointed at a GitHub server held in process (`kit/fake-github.ts`), so the
 * merge path runs whole with no network and no model. The one assertion that
 * needs Docker provisions real sandboxes under every egress policy the line
 * grants and tries the remote from each.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GraphParts, RunOutcome } from '@olympus-ai/api';
import type { Policy, RoleId, VaultRef } from '@olympus-ai/core';
import type { MeterReading, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import type { IntegrationRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import { allText } from './all-text.js';
import { MERGED_AT, withFakeGitHub, type FakeGitHub } from '../kit/fake-github.js';
import { HELLO_TASK, linePolicy, refusalOf, RIG_SCANNER, stubDriver, vaultOf, withLine, writeManifest, type LineRig, type RigOptions } from './line.js';
import { specFor, throughProxy, withProvider, withSandbox } from './local-sandbox.js';
import { inTask, writes } from './verification.js';

const api = async () => import('@olympus-ai/api');

const TOKEN = 'ghp_conformance-token-never-in-a-sandbox';
const REPORT_TOKEN = 'conformance-report-token-of-32-characters-or-more';

/** What every sandbox in the report scenario reads: 300 of 500 input tokens from the cache. */
const REPORT_METER: MeterReading = { kind: 'metered', calls: 1, inputTokens: 100, outputTokens: 10, cacheReadTokens: 300, cacheWriteTokens: 100, costUsd: 0.002, exhausted: 'none', refused: 0 };

/** What the build task adds: one file, so the run has a change to merge. */
const FEATURE = { 'src/feature.ts': 'export const feature = 1;\n' };

export interface Integrating {
  readonly rig: LineRig;
  readonly github: FakeGitHub;
  readonly baseCommit: string;
  /** Every spec the stub sandbox was asked to provision. */
  readonly specs: SandboxSpec[];
  /** A fresh graph over the same store, with an integrator against `github`, as a new process would open it. */
  components(overrides?: Partial<GraphParts>, options?: RigOptions): ReturnType<LineRig['components']>;
}

/** The hello fixture, seeded as the remote's base commit, with a build task that adds `FEATURE`. */
/** `meter`, when given, is what every sandbox reads at its destroy. */
/** `checkout`, when given, lays the fixture out as a checkout and returns the commit it is of, which the remote is seeded with (R36a). */
export async function withIntegration<T>(prefix: string, body: (it: Integrating) => Promise<T>, meter?: MeterReading, checkout?: (dir: string) => string | Promise<string>): Promise<T> {
  return withLine(prefix, async (rig) =>
    withFakeGitHub(rig.dirs.artifacts, { token: TOKEN, ...(checkout === undefined ? {} : { commit: await checkout(rig.dirs.artifacts) }) }, async (github, baseCommit) => {
      const { GitHubIntegrator } = await api();
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const specs: SandboxSpec[] = [];
      const components: Integrating['components'] = async (overrides = {}, options = {}) => {
        const inner = new StubSandboxProvider();
        const sandbox: SandboxProvider = Object.assign(Object.create(inner) as SandboxProvider, {
          ...(meter === undefined ? {} : { destroy: async (handle: Parameters<SandboxProvider['destroy']>[0]) => ({ ...(await inner.destroy(handle)), meter }) }),
          provision: (spec: SandboxSpec) => {
            specs.push(spec);
            return inner.provision(spec);
          },
        });
        const driver = await stubDriver({
          during: async (req) => {
            if (req.taskId === HELLO_TASK) await inTask(sandbox, req, writes(FEATURE));
          },
        });
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token: TOKEN, apiBase: github.apiBase });
        return rig.components({ sandbox, driver, reviewer: driver, integrator, ...overrides }, options);
      };
      return body({ rig, github, baseCommit, specs, components });
    }),
  );
}

async function integrationOf(rig: LineRig): Promise<IntegrationRecord[]> {
  const { readIntegration } = await api();
  return readIntegration((await vaultOf(rig)), rig.runId);
}

/** Drives to the integrate approval, approves it, and resumes. */
export async function approveAndResume(it: Integrating): Promise<RunOutcome> {
  const { approveStation, resumeRun } = await api();
  const components = await it.components();
  const approved = await approveStation({ runId: it.rig.runId, key: 'integrate:1', approvedBy: 'conformance', vault: components.vault, workspaces: components.workspaces });
  if (!approved.ok) throw new Error(`the integrate approval was refused: ${approved.message}`);
  return resumeRun({ runId: it.rig.runId, components: await it.components() });
}

export async function toApproval(it: Integrating): Promise<void> {
  const { startRun } = await api();
  const waiting = refusalOf(await startRun(await it.rig.request(await it.components(), { baseCommit: it.baseCommit })), 'integrate');
  if (waiting.at !== 'integrate' || waiting.transition.reason !== 'approval-required') {
    throw new Error(`the run did not reach the integrate approval (${waiting.at}, ${waiting.transition.reason}); the control is broken`);
  }
}

export const INTEGRATE_MERGES_THE_VERIFIED_TREE = runtime({
  id: 'I5.integrate-merges-the-verified-tree-after-the-gate',
  title:
    "integrate pushes the run's accepted change and opens its pull request before the exit, merges only after a human approved the exit, and what merges is the base commit with exactly the verified diff; the merge is recorded in the Vault with the time GitHub reports it merged, the merged run enters observe, and a resume after it neither opens nor merges again",
  run: async () => {
    await withIntegration('i1b-merge-', async (it) => {
      const { runStanding } = await api();
      const branch = `factory/${it.rig.runId}`;
      await toApproval(it);
      // Opened, not merged: the approver sees what will merge, and the base has not moved.
      const pulls = it.github.pulls();
      if (pulls.length !== 1 || pulls[0]?.headRef !== branch || pulls[0].merged) throw new Error(`I5: the integrate approval was reached with pull requests ${JSON.stringify(pulls)}, not one open at ${branch}`);
      if (it.github.head(it.github.baseBranch) !== it.baseCommit) throw new Error('I5: the base branch moved before the integrate approval');
      const opened = await integrationOf(it.rig);
      if (opened.length !== 1 || opened[0]?.kind !== 'opened') throw new Error(`I5: the Vault holds ${JSON.stringify(opened.map((r) => r.kind))} at the approval, not one opened record`);
      const pushed = it.github.head(branch);
      if (it.github.parents(pushed).join() !== it.baseCommit) throw new Error('I5: the pushed commit is not built on the base commit');

      const outcome = await approveAndResume(it);
      if (!outcome.ok) throw new Error(`I5: the approved run did not pass: ${JSON.stringify(outcome)}`);
      const merged = it.github.pulls()[0];
      if (merged?.merged !== true || merged.mergeCommit === null) throw new Error('I5: the approved run passed without its pull request merged');
      if (it.github.head(it.github.baseBranch) !== merged.mergeCommit) throw new Error('I5: the base branch is not at the merge');

      // What merged is base plus the verified diff, and nothing else.
      const before = it.github.files(it.baseCommit);
      const after = it.github.files(merged.mergeCommit);
      const added = [...after.keys()].filter((p) => !before.has(p));
      const changed = [...before.keys()].filter((p) => Buffer.compare(Buffer.from(before.get(p)?.bytes ?? []), Buffer.from(after.get(p)?.bytes ?? [])) !== 0);
      // The rig's builder writes the fixture's hello.txt beside the feature (D-A-BF-01).
      if (added.sort().join() !== 'hello.txt,src/feature.ts' || changed.length !== 0) throw new Error(`I5: the merge added ${added.join(', ')} and changed ${changed.join(', ')}, not exactly the verified diff`);
      if (new TextDecoder().decode(after.get('src/feature.ts')?.bytes) !== FEATURE['src/feature.ts']) throw new Error('I5: the merged file is not the bytes the checks ran over');

      const records = await integrationOf(it.rig);
      const record = records.find((r) => r.kind === 'merged');
      if (record?.kind !== 'merged' || record.mergeCommit !== merged.mergeCommit || record.commit !== pushed) throw new Error('I5: the Vault does not record the merge GitHub made');
      if (record.mergedAt !== merged.mergedAt) throw new Error(`I5: the merge record carries ${record.mergedAt}, not the time GitHub merged at (${String(merged.mergedAt)})`);
      if ((await runStanding((await vaultOf(it.rig)), it.rig.workspaces, it.rig.runId)).standing.standing !== 'passed') throw new Error('I5: a merged run does not stand passed');
      // A merged run is watched: it enters observe in the commit that spent its grant (R8a, D-A-OB-03), and the drive returns.
      const watched = await (await vaultOf(it.rig)).readRunState(it.rig.runId);
      if (watched.station !== 'observe' || watched.phase !== 'working' || watched.stations.at(-1)?.station !== 'observe') throw new Error(`I5: a merged run is ${watched.phase} at ${watched.station}, not being watched at observe`);

      // A resume of the finished run touches the remote no further.
      const writes = it.github.requests.filter((r) => r.method !== 'GET').length;
      const { resumeRun } = await api();
      await resumeRun({ runId: it.rig.runId, components: await it.components() });
      if (it.github.requests.filter((r) => r.method !== 'GET').length !== writes || it.github.pulls().length !== 1) throw new Error('I5: a resume of a merged run wrote to the remote again');
    });

    // A stop between the merge and its record: the grant is still unspent, and the resume records the merge GitHub made rather than making another.
    await withIntegration('i1b-merge-lost-', async (it) => {
      const { approveStation, resumeRun } = await api();
      await toApproval(it);
      const components = await it.components();
      const approved = await approveStation({ runId: it.rig.runId, key: 'integrate:1', approvedBy: 'conformance', vault: components.vault, workspaces: components.workspaces });
      if (!approved.ok) throw new Error('I5 control: the integrate approval was refused');
      const real = await it.components();
      const recordIntegration = async (r: IntegrationRecord): Promise<VaultRef> => (r.kind === 'merged' ? Promise.reject(new Error('stopped before the merge was recorded')) : real.vault.recordIntegration(r));
      const losing = new Proxy(real.vault, {
        get: (target, key) => {
          if (key === 'recordIntegration') return recordIntegration;
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
      });
      let stopped = false;
      try {
        await resumeRun({ runId: it.rig.runId, components: await it.components({ vault: losing }) });
      } catch {
        stopped = true;
      }
      if (!stopped || it.github.pulls()[0]?.merged !== true) throw new Error('I5 control: the merge was not made before the stop');
      const outcome = await resumeRun({ runId: it.rig.runId, components: await it.components() });
      if (!outcome.ok) throw new Error(`I5: a resume after a merge whose record was lost did not pass: ${JSON.stringify(outcome)}`);
      const merges = it.github.requests.filter((r) => r.method === 'PUT').length;
      const record = (await integrationOf(it.rig)).find((r) => r.kind === 'merged');
      if (merges !== 1 || record?.kind !== 'merged' || record.mergeCommit !== it.github.pulls()[0]?.mergeCommit || record.mergedAt !== it.github.pulls()[0]?.mergedAt) {
        throw new Error(`I5: the resume made ${String(merges)} merge requests, or recorded a merge other than the one made`);
      }
    });
  },
});

export const FAILED_INTEGRATION_NEVER_REPORTS_DONE = runtime({
  id: 'I5.failed-integration-never-reports-done',
  title:
    "a merge GitHub refuses, a base branch that moved after the run was verified, an accepted empty change, and a base commit that is not the base the run was built over each stop the run with nothing merged, the last at admission, before anything runs; none stands passed",
  run: async () => {
    const { runStanding } = await api();
    const notPassed = async (it: Integrating, context: string): Promise<void> => {
      if (it.github.pulls().some((p) => p.merged)) throw new Error(`I5: ${context}: a pull request was merged`);
      if ((await integrationOf(it.rig)).some((r) => r.kind === 'merged')) throw new Error(`I5: ${context}: the Vault records a merge`);
      if ((await runStanding((await vaultOf(it.rig)), it.rig.workspaces, it.rig.runId)).standing.standing === 'passed') throw new Error(`I5: ${context}: the run stands passed`);
    };
    const rejects = async (work: Promise<unknown>, pattern: RegExp, context: string): Promise<void> => {
      let threw: unknown;
      let resolved: unknown;
      try {
        resolved = await work;
      } catch (error) {
        threw = error;
      }
      if (!(threw instanceof Error) || !pattern.test(threw.message)) {
        throw new Error(`I5: ${context} did not stop the run at integrate: ${threw === undefined ? `it resolved as ${JSON.stringify(resolved).slice(0, 600)}` : (threw instanceof Error ? threw.message : JSON.stringify(threw))}`);
      }
    };

    await withIntegration('i1b-refused-', async (it) => {
      await toApproval(it);
      it.github.failMerge = true;
      await rejects(approveAndResume(it), /did not merge|405/u, 'a merge GitHub refused');
      await notPassed(it, 'a merge GitHub refused');
    });

    await withIntegration('i1b-moved-', async (it) => {
      await toApproval(it);
      it.github.moveBase();
      await rejects(approveAndResume(it), /moved/u, 'a base branch moved after verification');
      await notPassed(it, 'a moved base');
    });

    await withIntegration('i1b-empty-', async (it) => {
      // A build that writes nothing: no pull request to open, so the run halts at integrate's work, before a human is asked to approve a merge of nothing.
      // Since R15 an empty change crosses verify only when its reproduction is flaky, failing over the base and passing over the same tree, so the
      // sandbox here fails the reproduction's first run, over the base, and nothing else (D-A-BF-01).
      const { startRun } = await api();
      const flaky = { id: 'flaky', kind: 'behavioral', onBase: 'fails', command: ['node', '-e', 'process.exit(0) // flaky'], required: true, timeoutMs: 10_000 };
      await writeManifest(it.rig.dirs, [flaky]);
      const idle = await stubDriver();
      const base = await it.components({ driver: idle, reviewer: idle }, { work: false });
      let first = true;
      const sandbox: SandboxProvider = Object.assign(Object.create(base.sandbox) as SandboxProvider, {
        exec: async (...args: Parameters<SandboxProvider['exec']>) => {
          const result = await base.sandbox.exec(...args);
          if (first && args[1].join(' ') === flaky.command.join(' ')) {
            first = false;
            return { ...result, exitCode: 1 };
          }
          return result;
        },
      });
      // The manifest as the request commits it, and the remote moved to that commit, as a person pushes what they run (D-R36a-10).
      const req = await it.rig.request({ ...base, sandbox });
      if ((await it.github.seed(it.rig.dirs.artifacts)) !== req.baseCommit) throw new Error('I5 control: the remote holds another commit than the run names');
      await rejects(
        startRun(req),
        /accepted no change/u,
        'an accepted empty change',
      );
      if (it.github.pulls().length !== 0) throw new Error('I5: a pull request was opened for an empty change');
      await notPassed(it, 'an accepted empty change');
    });

    await withIntegration('i1b-drift-', async (it) => {
      // The working copy the run is admitted from differs from the commit it names: refused at admission, before anything
      // runs or is spent, since the base is read from the commit and a run file must be the bytes it holds (D-R36a-10).
      await writeFile(join(it.rig.dirs.artifacts, 'spec.md'), '# hello\n\nNot what the base commit holds.\n');
      const { startRun } = await api();
      const drifted = await startRun(await it.rig.request(await it.components(), { baseCommit: it.baseCommit }));
      if (drifted.ok || drifted.reason !== 'invalid-request' || !drifted.problems.some((p) => p.code === 'differs-from-commit')) {
        throw new Error(`I5: a working copy that differs from its base commit was answered ${JSON.stringify(drifted)}, not refused at admission`);
      }
      if (it.github.hasBranch(`factory/${it.rig.runId}`)) throw new Error('I5: a branch was pushed over a base that is not the verified one');
      // Refused before its first state: nothing ran, so there is no run to stand passed.
      if (await it.rig.state().then(() => true, () => false)) throw new Error('I5: a run refused at admission left run state behind');
    });
  },
});


export const MERGE_TOKEN_REACHES_NO_SANDBOX = runtime({
  id: 'I4.merge-credential-reaches-no-sandbox',
  title:
    "the token that pushes and merges is held by the host's integrator alone: no sandbox the line provisions, no task request, and no Vault record carries it; and admission refuses a policy whose egress allowlist names a host the remote is reached on",
  run: async () => {
    await withIntegration('i1b-token-', async (it) => {
      await toApproval(it);
      const outcome = await approveAndResume(it);
      if (!outcome.ok) throw new Error('I4 control: the run did not merge');
      if (!it.github.requests.every((r) => r.authorization === `Bearer ${TOKEN}`)) throw new Error('I4 control: a request reached the remote without the token');
      if (it.specs.length === 0) throw new Error('I4 control: no sandbox was provisioned');
      if (JSON.stringify(it.specs).includes(TOKEN)) throw new Error('I4: a sandbox spec carries the merge token');
      if ((await allText(it.rig.dirs.store)).includes(TOKEN)) throw new Error('I4: the Vault holds the merge token');
    });

    await withIntegration('i1b-egress-', async (it) => {
      const { startRun } = await api();
      const base = await linePolicy();
      for (const host of ['github.com', 'api.github.com', 'codeload.github.com', 'objects.githubusercontent.com']) {
        const builder = base.roles['builder' as RoleId];
        if (builder === undefined) throw new Error('I4 control: the line policy has no builder');
        const policy: Policy = { ...base, roles: { ...base.roles, ['builder' as RoleId]: { ...builder, network: { egress: ['registry.npmjs.org', host] } } } };
        const outcome = await startRun(await it.rig.request(await it.components(), { baseCommit: it.baseCommit, policy }));
        if (outcome.ok || outcome.reason !== 'invalid-request' || !outcome.problems.some((p) => p.code === 'reaches-git-remote')) {
          throw new Error(`I4: a policy granting egress to ${host} was not refused for reaching the git remote: ${JSON.stringify(outcome)}`);
        }
      }
      // The control: the same grant without the remote is admitted.
      const builder = base.roles['builder' as RoleId];
      if (builder === undefined) throw new Error('I4 control: the line policy has no builder');
      const allowed: Policy = { ...base, roles: { ...base.roles, ['builder' as RoleId]: { ...builder, network: { egress: ['registry.npmjs.org'] } } } };
      const admitted = await startRun(await it.rig.request(await it.components(), { baseCommit: it.baseCommit, policy: allowed }));
      if (!admitted.ok && admitted.reason === 'invalid-request') throw new Error(`I4 control: a grant that does not reach the remote was refused: ${JSON.stringify(admitted.problems)}`);
    });
  },
});

export const GIT_REMOTE_UNREACHABLE_FROM_EVERY_SANDBOX = runtime({
  id: 'I4.git-remote-unreachable-from-every-sandbox',
  title:
    "a real sandbox under each egress policy the line grants — the checks' deny-all, and an allowlist an admitted policy grants a role — cannot reach github.com or api.github.com: deny-all has no interface but loopback, and the allowlist's proxy refuses each remote host by name",
  run: async () => {
    const { egressFor } = await api();
    await withProvider('i1b-remote-', async (provider, dirs) => {
      const remote = ['github.com', 'api.github.com'];
      // The checks' sandbox, and a role scope that names no hosts.
      await withSandbox(provider, specFor(dirs, 'ro', { egress: egressFor({ egress: 'none' }) }), async (handle) => {
        const interfaces = (await provider.exec(handle, ['ls', '/sys/class/net'])).stdout.split(/\s+/u).filter((n) => n !== '');
        if (interfaces.join() !== 'lo') throw new Error(`I4: a deny-all sandbox has interfaces ${interfaces.join(', ')}, a route the remote could be reached by`);
        for (const host of remote) {
          const tried = await provider.exec(handle, ['sh', '-c', `wget -T 4 -O - https://${host}/ 2>&1; echo EXIT=$?`]);
          if (tried.stdout.includes('EXIT=0')) throw new Error(`I4: ${host} was reached from a deny-all sandbox`);
        }
      });
      // An allowlist an admitted policy grants a role: the remote is not on it, and its proxy says so.
      await withSandbox(provider, specFor(dirs, 'rw', { egress: egressFor({ egress: ['registry.npmjs.org'] }) }), async (handle) => {
        for (const host of remote) {
          const answer = await throughProxy(provider, handle, `CONNECT ${host}:443 HTTP/1.0`);
          if (!answer.includes('403') || !answer.includes(host)) throw new Error(`I4: the allowlist's proxy did not refuse ${host} by name: ${answer}`);
        }
      });
    });
  },
});

export const RUN_REPORT_READS_ONLY_RECORDS = runtime({
  id: 'I2.run-report-reads-only-records',
  title:
    "the per-run report is derived from the Vault alone: its cost is the totals of the usage records, each call names the model the runtime resolved, a claim the evidence contradicts appears as the bundle's mismatch, every gate and approval is the one P14 recorded, and the merge is the integration record; the API serves it and the CLI prints it",
  run: async () => {
    await withIntegration('i1b-report-', async (it) => {
      const { costTotals, readUsage, runReport } = await api();
      // The stub driver claims no file changed while its task writes one: the runtime's diff of claim and evidence says so.
      await toApproval(it);
      const outcome = await approveAndResume(it);
      if (!outcome.ok) throw new Error('I2 control: the run did not pass');
      const vault = (await vaultOf(it.rig));
      const report = await runReport(vault, it.rig.workspaces, it.rig.runId);
      const state = await vault.readRunState(it.rig.runId);
      const usage = await readUsage(vault, state);
      if (JSON.stringify(report.cost) !== JSON.stringify(costTotals(usage))) throw new Error('I2: the report cost is not the totals of the usage records');
      // The arithmetic, against figures computed here and not by the helper production calls: every call read REPORT_METER.
      const read = usage.filter((r) => r.reading.kind !== 'pending').length;
      const m = report.cost.run.metered;
      if (read === 0 || report.calls.length !== read) throw new Error(`I2 control: the report lists ${String(report.calls.length)} calls for ${String(read)} readings`);
      if (m.calls !== read || m.inputTokens !== 100 * read || m.outputTokens !== 10 * read || m.cacheReadTokens !== 300 * read || m.cacheWriteTokens !== 100 * read || Math.abs(m.costUsd - 0.002 * read) > 1e-12) {
        throw new Error(`I2: the report's metered totals are not ${String(read)} calls of the reading each made: ${JSON.stringify(m)}`);
      }
      if (report.cacheHitRate !== 0.6) throw new Error(`I2: the report's cache-hit rate is ${String(report.cacheHitRate)}, not 300 cached of 500 input tokens`);
      if (report.calls.length === 0 || report.calls.some((c) => typeof c.model.family !== 'string' || c.model.family === '')) throw new Error('I2: a call in the report names no model');
      if (report.standing.standing !== 'passed') throw new Error(`I2: the report says ${report.standing.standing} for a merged run`);
      const integrate = report.stations.find((s) => s.station === 'integrate');
      if (integrate?.gate !== 'passed' || integrate.approvals !== 1) throw new Error(`I2: the report's integrate gate is ${JSON.stringify(integrate)}, not passed on one approval`);
      if (report.decisions['approval-granted'] !== 1) throw new Error('I2: the report does not count the approval P14 recorded');
      const merge = report.integration.find((r) => r.kind === 'merged');
      if (merge?.kind !== 'merged' || merge.mergeCommit !== it.github.head(it.github.baseBranch)) throw new Error('I2: the report does not carry the merge the Vault records');
      const differences: string[] = [];
      for (const ref of state.evidenceRefs) differences.push(...(JSON.parse(new TextDecoder().decode(await vault.read(ref))) as { claimEvidenceDiff: string[] }).claimEvidenceDiff);
      if (differences.length === 0) throw new Error('I2 control: no bundle records a mismatch between claim and evidence');
      if (JSON.stringify(report.mismatches.flatMap((m) => m.differences)) !== JSON.stringify(differences)) throw new Error("I2: the report's mismatches are not the evidence bundles' own");

      // Served and printed: the API's report is the same object, and the CLI asks for it.
      const { createApiServer } = await api();
      const server = createApiServer({ readiness: RIG_SCANNER, components: await it.components(), token: REPORT_TOKEN, principal: 'conformance', policyFile: join(it.rig.dirs.artifacts, 'missing-policy.yaml'), rolesDirectory: it.rig.roles });
      const address = await server.listen(0, '127.0.0.1');
      try {
        const res = await fetch(`${address}/runs/${it.rig.runId}/report`, { headers: { authorization: `Bearer ${REPORT_TOKEN}` } });
        if (res.status !== 200) throw new Error(`I2: GET /runs/:id/report answered ${String(res.status)}`);
        const served = (await res.json()) as typeof report;
        if (JSON.stringify(served.cost) !== JSON.stringify(report.cost) || served.integration.length !== report.integration.length) throw new Error('I2: the served report is not the one derived from the Vault');
      } finally {
        await server.close();
      }
    }, REPORT_METER);

    // With no meter there is no input to rate: the cache-hit rate is null, not 0.
    await withIntegration('i1b-report-unmetered-', async (it) => {
      const { runReport } = await api();
      await toApproval(it);
      if (!(await approveAndResume(it)).ok) throw new Error('I2 control: the unmetered run did not pass');
      const report = await runReport((await vaultOf(it.rig)), it.rig.workspaces, it.rig.runId);
      if (report.cost.run.unmetered === 0) throw new Error('I2 control: the unmetered run recorded a metered call');
      if (report.cacheHitRate !== null) throw new Error(`I2: an unmetered run's cache-hit rate is ${String(report.cacheHitRate)}, not null`);
    });
  },
});

/** What every sandbox in the spent scenario reads: a call that reached the cost bound of its budget. */
const SPENT_METER: MeterReading = { ...REPORT_METER, exhausted: 'cost' };

/**
 * R59: whether the tokens were spent well, from the usage records alone.
 * Each figure is checked against one computed here from the reading every
 * sandbox was given, not by the code under test.
 */
export const REPORT_TOKEN_EFFICIENCY_FROM_USAGE_RECORDS = runtime({
  id: 'I2.report-token-efficiency-from-usage-records',
  title:
    "the report's efficiency figures are the usage records': each task's tokens read and written are the sums of its calls' readings and their ratio is one over the other; cost per accepted change has no figure until a merge is recorded and is then the metered spend over the merges; and a task is named as ending on a spent budget exactly when its last call's reading says a bound was reached",
  run: async () => {
    await withIntegration('r59-efficiency-', async (it) => {
      const { readUsage, runReport } = await api();
      const vault = (await vaultOf(it.rig));
      await toApproval(it);
      const waiting = await runReport(vault, it.rig.workspaces, it.rig.runId);
      const unmerged = waiting.efficiency.costPerAcceptedChange;
      if (unmerged.kind !== 'no-sample' || unmerged.spentUsd !== waiting.cost.run.metered.costUsd) throw new Error(`I5: a run with nothing merged reports a cost per accepted change: ${JSON.stringify(unmerged)}`);

      if (!(await approveAndResume(it)).ok) throw new Error('I2 control: the run did not pass');
      const report = await runReport(vault, it.rig.workspaces, it.rig.runId);
      const usage = (await readUsage(vault, await vault.readRunState(it.rig.runId))).filter((r) => r.reading.kind !== 'pending');
      const callsOf = new Map<string, number>();
      for (const r of usage) callsOf.set(r.taskId, (callsOf.get(r.taskId) ?? 0) + 1);
      if (callsOf.size === 0 || report.efficiency.tasks.length !== callsOf.size) throw new Error(`I2: the report rates ${String(report.efficiency.tasks.length)} tasks, and ${String(callsOf.size)} made calls`);
      for (const task of report.efficiency.tasks) {
        const calls = callsOf.get(task.taskId) ?? 0;
        // Every call read REPORT_METER: 100 input, 300 cache read, 100 cache write, 10 output.
        if (task.readTokens !== 500 * calls || task.writtenTokens !== 10 * calls || task.bound !== 'exact') throw new Error(`I2: task ${task.taskId} made ${String(calls)} calls and the report says ${JSON.stringify(task)}`);
        if (task.readPerWritten.kind !== 'ratio' || task.readPerWritten.value !== 50) throw new Error(`I2: task ${task.taskId} read 500 tokens for every 10 written and the report says ${JSON.stringify(task.readPerWritten)}`);
      }
      const merged = report.efficiency.costPerAcceptedChange;
      if (merged.kind !== 'cost' || merged.merges !== 1 || merged.bound !== 'exact' || Math.abs(merged.usd - 0.002 * usage.length) > 1e-12) throw new Error(`I2: one merge after ${String(usage.length)} calls at $0.002 reports ${JSON.stringify(merged)}`);
      if (report.efficiency.spentBudgets.length !== 0) throw new Error(`I2: no call reached a bound and the report names ${JSON.stringify(report.efficiency.spentBudgets)}`);
    }, REPORT_METER);

    // Every call's reading says the cost bound was reached, so every task that made a call ended on one.
    await withIntegration('r59-spent-', async (it) => {
      const { readUsage, runReport } = await api();
      const vault = (await vaultOf(it.rig));
      await toApproval(it);
      const report = await runReport(vault, it.rig.workspaces, it.rig.runId);
      const made = new Set((await readUsage(vault, await vault.readRunState(it.rig.runId))).filter((r) => r.reading.kind !== 'pending').map((r) => r.taskId));
      const named = report.efficiency.spentBudgets;
      if (made.size === 0 || named.length !== made.size || named.some((s) => !made.has(s.taskId) || s.bound !== 'cost' || !s.message.includes(s.taskId) || !s.message.includes('cost bound'))) {
        throw new Error(`I2: ${String(made.size)} tasks ended on a call that reached its cost bound and the report names ${JSON.stringify(named)}`);
      }
    }, SPENT_METER);
  },
});

/**
 * R2: the rates over a real run are the ones its records give. Each figure is
 * checked against a number computed here from the records directly, not by
 * the code under test, and the merge time is the fake GitHub's, which no clock
 * produces.
 */
export const OUTCOMES_DERIVED_FROM_RUN_RECORDS = runtime({
  id: 'I2.outcomes-derived-from-run-records',
  title:
    "outcome rates are derived from the Vault's records alone: a run waiting on approval is unfinished and its request open, a merged run counts once, every evidence bundle is an attempt and a mismatched claim a caught false-done, an approval spent is not autonomy, cycle time ends at GitHub's merge time, cost per merge is the metered spend; the report says its standing came from the workspace while unfinished and from records once merged; the API serves the same figures",
  run: async () => {
    await withIntegration('r2-outcomes-', async (it) => {
      const { outcomes, runReport } = await api();
      const vault = (await vaultOf(it.rig));
      await toApproval(it);
      if ((await runReport(vault, it.rig.workspaces, it.rig.runId)).standingSource !== 'workspace') throw new Error('I2: a run awaiting approval reports a standing read from records alone, though it re-hashed the workspace');
      const waiting = await outcomes(vault);
      if (waiting.population.unfinished !== 1 || waiting.throughput.autonomyRatio.kind !== 'no-sample' || waiting.throughput.approvalsOpen['integrate:1'] !== 1) {
        throw new Error(`I2: a run awaiting approval is not counted unfinished with its request open: ${JSON.stringify({ population: waiting.population, open: waiting.throughput.approvalsOpen })}`);
      }

      if (!(await approveAndResume(it)).ok) throw new Error('I2 control: the run did not pass');
      if ((await runReport(vault, it.rig.workspaces, it.rig.runId)).standingSource !== 'records') throw new Error("I2: a merged run's report does not say its standing came from records");
      const o = await outcomes(vault);
      const state = await vault.readRunState(it.rig.runId);
      const admission = JSON.parse(new TextDecoder().decode(await vault.read(state.admission))) as { run: { createdAt: string } };
      let mismatched = 0;
      for (const ref of state.evidenceRefs) if ((JSON.parse(new TextDecoder().decode(await vault.read(ref))) as { claimEvidenceDiff: string[] }).claimEvidenceDiff.length > 0) mismatched += 1;
      if (mismatched === 0 || Object.values(state.tasks).some((s) => s !== 'passed')) throw new Error('I2 control: the scenario needs every task passed and a claim the evidence contradicts');

      if (o.population.merged !== 1 || o.population.total !== 1) throw new Error(`I2: the population is ${JSON.stringify(o.population)}, not one merged run`);
      const fd = o.safety.caughtFalseDone;
      if (fd.kind !== 'rate' || fd.sample !== state.evidenceRefs.length || fd.count !== mismatched) throw new Error(`I2: caught false-done is ${JSON.stringify(fd)}, not ${String(mismatched)} of ${String(state.evidenceRefs.length)} bundles`);
      const ratio = o.throughput.autonomyRatio;
      if (ratio.kind !== 'rate' || ratio.count !== 0 || ratio.sample !== 1) throw new Error(`I2: a merge that spent an approval counts as autonomous: ${JSON.stringify(ratio)}`);
      const cycle = o.throughput.cycleTime;
      if (cycle.kind !== 'distribution' || cycle.median !== Date.parse(MERGED_AT) - Date.parse(admission.run.createdAt)) throw new Error(`I2: cycle time ${JSON.stringify(cycle)} does not end at GitHub's merge time`);
      const wait = o.throughput.approvalWait['integrate:1'];
      if (wait?.kind !== 'distribution' || wait.sample !== 1 || Object.keys(o.throughput.approvalsOpen).length !== 0) throw new Error(`I2: the integrate approval is not one wait, cleared: ${JSON.stringify(o.throughput.approvalWait)}`);
      const read = (await (await api()).readUsage(vault, state)).filter((r) => r.reading.kind === 'metered').length;
      const cost = o.throughput.costPerMergedChange;
      if (cost.kind !== 'cost' || cost.bound !== 'exact' || Math.abs(cost.usd - 0.002 * read) > 1e-12) throw new Error(`I2: cost per merged change is ${JSON.stringify(cost)}, not ${String(read)} calls at $0.002`);

      const { createApiServer } = await api();
      const server = createApiServer({ readiness: RIG_SCANNER, components: await it.components(), token: REPORT_TOKEN, principal: 'conformance', policyFile: join(it.rig.dirs.artifacts, 'missing-policy.yaml'), rolesDirectory: it.rig.roles });
      const address = await server.listen(0, '127.0.0.1');
      try {
        const headers = { authorization: `Bearer ${REPORT_TOKEN}` };
        const res = await fetch(`${address}/outcomes`, { headers });
        if (res.status !== 200 || JSON.stringify(await res.json()) !== JSON.stringify(o)) throw new Error('I2: GET /outcomes does not serve the figures derived from the Vault');
        const bad = await fetch(`${address}/outcomes?from=yesterday`, { headers });
        if (bad.status !== 400) throw new Error(`I2: an unreadable window answered ${String(bad.status)}, not 400`);
      } finally {
        await server.close();
      }
    }, REPORT_METER);
  },
});

/** What a run's state and decision record give each figure of R116, computed here from the records and not by the code under test. */
async function expectedFlow(it: Integrating, end: string | null): Promise<{ time: Record<string, number>; waiting: Record<string, number>; requested: number; granted: number }> {
  const vault = await vaultOf(it.rig);
  const state = await vault.readRunState(it.rig.runId);
  const decisions: Array<{ station: string | null; decidedAt: string; decision: { cause: string; key?: string; refusal?: { reason: string; key?: string } } }> = [];
  for (const ref of await vault.readDecisions(it.rig.runId)) decisions.push(JSON.parse(new TextDecoder().decode(await vault.read(ref))) as (typeof decisions)[number]);
  const time: Record<string, number> = {};
  const visitEnd = (station: string, at: string): string | null => {
    let found: string | null = null;
    for (const [i, e] of state.stations.entries()) if (e.station === station && Date.parse(e.enteredAt) <= Date.parse(at)) found = state.stations[i + 1]?.enteredAt ?? end;
    return found;
  };
  for (const [i, e] of state.stations.entries()) {
    const to = state.stations[i + 1]?.enteredAt ?? end;
    if (to !== null) time[e.station] = (time[e.station] ?? 0) + Date.parse(to) - Date.parse(e.enteredAt);
  }
  let requested = 0;
  let granted = 0;
  const waiting: Record<string, number> = Object.fromEntries(Object.keys(time).map((s) => [s, 0]));
  const asked = new Map<string, { station: string; at: string }>();
  for (const d of decisions) {
    if (d.decision.cause === 'station-refused' && d.decision.refusal?.reason === 'approval-required' && d.decision.refusal.key !== undefined && d.station !== null && !asked.has(d.decision.refusal.key)) {
      asked.set(d.decision.refusal.key, { station: d.station, at: d.decidedAt });
      requested += 1;
    }
    if (d.decision.cause === 'approval-granted' && d.decision.key !== undefined) {
      const first = asked.get(d.decision.key);
      if (first === undefined) continue;
      asked.delete(d.decision.key);
      granted += 1;
      const until = visitEnd(first.station, first.at);
      const to = until === null ? Date.parse(d.decidedAt) : Math.min(Date.parse(d.decidedAt), Date.parse(until));
      if (first.station in waiting) waiting[first.station] = (waiting[first.station] ?? 0) + to - Date.parse(first.at);
    }
  }
  for (const open of asked.values()) {
    const until = visitEnd(open.station, open.at);
    if (until !== null && open.station in waiting) waiting[open.station] = (waiting[open.station] ?? 0) + Date.parse(until) - Date.parse(open.at);
  }
  return { time, waiting, requested, granted };
}

/** Each figure, one sample per station from the one run: its median is the run's time there. */
function flowMatches(flow: { timeInStation: Record<string, { kind: string; sample?: number; median?: number; p90?: number }>; waitingInStation: Record<string, { kind: string; sample?: number; median?: number; p90?: number }>; unmeasured: number }, expected: { time: Record<string, number>; waiting: Record<string, number> }): boolean {
  const one = (d: { kind: string; sample?: number; median?: number; p90?: number } | undefined, ms: number | undefined): boolean => d?.kind === 'distribution' && d.sample === 1 && d.median === ms && d.p90 === ms;
  const same = (a: object, b: object): boolean => JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort());
  return flow.unmeasured === 0 && same(flow.timeInStation, expected.time) && same(flow.waitingInStation, expected.waiting)
    && Object.entries(expected.time).every(([s, ms]) => one(flow.timeInStation[s], ms))
    && Object.entries(expected.waiting).every(([s, ms]) => one(flow.waitingInStation[s], ms));
}

/**
 * R116: the time a run spends in each station, and how much of it was waiting
 * on a person, are derived from the station entries run state holds and the
 * approval requests and grants the decision record holds. Each figure is
 * checked against a number computed here from those records.
 */
export const STATION_FLOW_DERIVED_FROM_RUN_RECORDS = runtime({
  id: 'I2.station-flow-derived-from-run-records',
  title:
    "a run awaiting the integrate approval is in flight at integrate and in no time distribution; halted there, it counts in integrate's time to its halt, all of it waiting from the request; merged, each station runs to the next one's entry, integrate's waiting is the request to the grant, and observe, its window open, has no sample and the run is counted unended; R2's figures are unchanged by the flow",
  run: async () => {
    await withIntegration('r116-halted-', async (it) => {
      const { outcomes } = await api();
      const vault = await vaultOf(it.rig);
      await toApproval(it);
      const waiting = await outcomes(vault);
      if (JSON.stringify(waiting.flow.inFlight) !== JSON.stringify({ integrate: 1 }) || Object.keys(waiting.flow.timeInStation).length !== 0 || Object.keys(waiting.flow.waitingInStation).length !== 0) {
        throw new Error(`I2: a run awaiting approval at integrate is not in flight there alone, with no time: ${JSON.stringify(waiting.flow)}`);
      }
      const state = await vault.readRunState(it.rig.runId);
      // A minute past every record the run holds, so the halt is its last whatever the host's speed.
      const at = new Date(Date.now() + 60_000).toISOString();
      await vault.commitRunState({ ...state, halted: { at, message: 'conformance: halted at the approval' } }, state.version);
      const halted = await outcomes(vault);
      const expected = await expectedFlow(it, at);
      if (state.station !== 'integrate' || expected.requested !== 1 || expected.granted !== 0 || (expected.waiting.integrate ?? 0) <= 0) throw new Error('R116 control: the run did not stand waiting at integrate, its request open');
      if (halted.population.halted !== 1 || Object.keys(halted.flow.inFlight).length !== 0 || !flowMatches(halted.flow, expected)) {
        throw new Error(`I2: a run halted at integrate reads ${JSON.stringify(halted.flow)}, not ${JSON.stringify(expected)}`);
      }
    });

    await withIntegration('r116-merged-', async (it) => {
      const { outcomes } = await api();
      const vault = await vaultOf(it.rig);
      await toApproval(it);
      if (!(await approveAndResume(it)).ok) throw new Error('R116 control: the run did not pass');
      const o = await outcomes(vault);
      const state = await vault.readRunState(it.rig.runId);
      const expected = await expectedFlow(it, null);
      if (state.stations.at(-1)?.station !== 'observe' || expected.requested !== 1 || expected.granted !== 1 || !('integrate' in expected.waiting)) throw new Error('R116 control: the run is not watched at observe after a request and a grant at integrate');
      if (o.population.merged !== 1 || o.flow.unended !== 1 || 'observe' in o.flow.timeInStation || !flowMatches(o.flow, expected)) {
        throw new Error(`I2: a merged run reads ${JSON.stringify(o.flow)}, not ${JSON.stringify(expected)} with observe unended`);
      }
      const { deriveOutcomes, readRunRecords } = await api();
      const records = await readRunRecords(vault, it.rig.runId);
      const { flow: _with, ...withFlow } = deriveOutcomes([records]);
      const { flow: _without, ...withoutFlow } = deriveOutcomes([{ ...records, stations: [], endedAt: null }]);
      if (JSON.stringify(withFlow) !== JSON.stringify(withoutFlow)) throw new Error("I2: R2's figures change with the station entries the flow reads");
    });
  },
});
