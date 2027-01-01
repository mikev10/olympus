/**
 * R41: the enforcement record's order, its completeness, and what it may
 * hold. One free assertion per fix, each failing with its fix reverted (I8):
 *
 * - "latest" is the last decision recorded, whatever a host clock stamped it
 *   (#164);
 * - the Vault lists a run's evidence, violations, and admission whether or
 *   not run state references them, and outcomes reads them there (#59);
 * - a resume finishes a record stored before a stop, and does not write it
 *   a second time (#24, #59);
 * - a sandbox with a proxy is opened and closed in the record, so one never
 *   closed shows (#24);
 * - a credential used as a file name reaches no record (#44).
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RoleId, RunId, TaskId, TaskRequest } from '@olympus-ai/core';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import type { EgressLog, SandboxHandle, SandboxProvider } from '@olympus-ai/sandbox';
import type { RunRecords } from '@olympus-ai/api';
import type { AdmissionRecord, EnforcementDecision, EvidenceBundle, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_REPRODUCTION, HELLO_TASK, linePolicy, lineScope, readRecord, refusalOf, stubDriver, vaultOf, withLine, writeManifest, type LineRig } from './line.js';
import { withVaultDirs } from './local-vault.js';

const api = async () => import('@olympus-ai/api');

const BUILDER = 'builder' as RoleId;

/** `inner` with the named operations replaced. Every other call reaches `inner` as itself, so its private state is its own. */
function over(inner: Vault, replaced: Partial<Vault>): Vault {
  return new Proxy(inner, {
    get(target, key) {
      if (typeof key === 'string' && Object.hasOwn(replaced, key)) return (replaced as Record<string, unknown>)[key];
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** Awaits a drive that is expected to stop on `stopped`, as a process that died there would. */
async function stopsOn(drive: Promise<unknown>, stopped: Error, context: string): Promise<void> {
  const outcome = await drive.then((value) => ({ value }), (error: unknown) => ({ error }));
  if (!('error' in outcome)) throw new Error(`${context}: the drive did not stop where the control stops it: ${JSON.stringify(outcome.value).slice(0, 400)}`);
  if (outcome.error !== stopped) throw outcome.error;
}

async function decisionsOf(vault: Vault, runId: RunId): Promise<EnforcementDecision[]> {
  const decisions: EnforcementDecision[] = [];
  for (const ref of await vault.readDecisions(runId)) decisions.push(await readRecord<EnforcementDecision>(vault, ref));
  return decisions;
}

/** A node one-liner that writes each file, its name built so the script names no path a scan would read (D-R15-03). */
function writes(files: Readonly<Record<string, string>>): string[] {
  return ['node', '-e', `const fs = require('node:fs'); for (const [name, text] of Object.entries(${JSON.stringify(files)})) fs.writeFileSync(name, text)`];
}

// ---------------------------------------------------------------------------
// Order
// ---------------------------------------------------------------------------

/** A second reproduction beside `hello-written`: fails on the base, passes once `other.txt` exists. */
const OTHER_REPRODUCTION = {
  id: 'other-written',
  kind: 'behavioral',
  onBase: 'fails',
  command: ['node', '-e', "process.exit(require('node:fs').existsSync(['other', 'txt'].join('.')) ? 0 : 1)"],
  required: true,
  timeoutMs: 10_000,
} as const;

const failedIds = (d: EnforcementDecision): string[] =>
  d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'gate-failed' ? d.decision.refusal.failed.map((f) => f.checkId).sort() : [];

export const LATEST_DECISION_IS_THE_LAST_RECORDED: LocalAssertion = runtime({
  id: 'I2.latest-decision-is-the-last-recorded',
  title:
    "on a host whose clock steps backward at every decision, a task whose first gate fails other-written and whose later gates fail hello-written has hello-written named in its third build's retry, as its last failure in status, and as the last failed gate outcomes reads, whose decisions are in the Vault's order (#164)",
  run: async () => {
    await withLine('r41-order-', async (rig) => {
      await writeManifest(rig.dirs, [HELLO_REPRODUCTION, OTHER_REPRODUCTION]);
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const sandbox = new StubSandboxProvider();
      let builds = 0;
      const driver = await stubDriver({
        during: async (req: TaskRequest) => {
          if (req.role.role !== BUILDER) return;
          builds += 1;
          // The first change leaves other.txt out; every later one writes it and gets hello.txt wrong.
          const files: Record<string, string> = builds === 1 ? { 'hello.txt': 'hello' } : { 'hello.txt': 'goodbye', 'other.txt': 'other' };
          const wrote = await sandbox.exec(req.sandbox, writes(files));
          if (wrote.exitCode !== 0) throw new Error(`R41 control: the builder's change did not land: ${wrote.stderr}`);
        },
      });
      const base = await rig.components({ driver, sandbox }, { work: false });
      // Each decision is stamped a minute before the one recorded before it.
      let recorded = 0;
      const vault = over(base.vault, {
        recordDecision: (d) => {
          recorded += 1;
          return base.vault.recordDecision({ ...d, decidedAt: new Date(Date.UTC(2026, 10, 28) - recorded * 60_000).toISOString() });
        },
      });
      const { startRun, runStanding, readRunRecords } = await api();
      const components = { ...base, vault };
      refusalOf(await startRun(await rig.request(components)), 'R41 order');
      const built = driver.requests.filter((r) => r.role.role === BUILDER);
      const third = built[2];
      if (third === undefined) throw new Error(`R41 control: the builder was asked ${String(built.length)} times, not three`);
      if (!third.variableSuffix.includes('- hello-written: exit-code') || third.variableSuffix.includes('other-written')) {
        throw new Error(`R41: the third build was not told of the gate recorded last: ${JSON.stringify(third.variableSuffix)}`);
      }
      const { standing } = await runStanding(vault, components.workspaces, rig.runId);
      if (standing.standing !== 'stopped' || standing.lastFailure?.kind !== 'gate-failed') throw new Error(`R41 control: the run did not park on its gate: ${JSON.stringify(standing)}`);
      const shown = standing.lastFailure.failed.map((f) => f.checkId).sort();
      if (JSON.stringify(shown) !== JSON.stringify(['hello-written'])) throw new Error(`R41: status shows ${JSON.stringify(shown)} as the last failure, not the gate recorded last`);
      const records = await readRunRecords(vault, rig.runId);
      const listed = (await decisionsOf(vault, rig.runId)).map((d) => d.occurrence);
      if (JSON.stringify(records.decisions.map((d) => d.occurrence)) !== JSON.stringify(listed)) throw new Error("R41: outcomes read the run's decisions in another order than the Vault recorded them");
      const gates = records.decisions.map(failedIds).filter((ids) => ids.length > 0);
      if (gates.length !== 3 || JSON.stringify(gates.at(-1)) !== JSON.stringify(['hello-written']) || JSON.stringify(gates[0]) !== JSON.stringify(['other-written'])) {
        throw new Error(`R41: outcomes read the failed gates as ${JSON.stringify(gates)}`);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// Completeness, read
// ---------------------------------------------------------------------------

export const UNREFERENCED_BUNDLE_IS_AN_ATTEMPT: LocalAssertion = runtime({
  id: 'I2.unreferenced-bundle-is-an-attempt',
  title:
    "a bundle written for a task and never committed to run state is counted by outcomes as an attempt of that task, after the committed one and judged by neither verdict, and is reported as an unjudged attempt; the committed attempt keeps its verdict (#59)",
  run: async () => {
    await withLine('r41-unreferenced-', async (rig) => {
      const components = await rig.components();
      const { startRun, readRunRecords, deriveOutcomes } = await api();
      refusalOf(await startRun(await rig.request(components)), 'R41 unreferenced');
      const [ref] = (await rig.state()).evidenceRefs;
      if (ref === undefined) throw new Error('R41 control: the run committed no evidence');
      const bundle = await readRecord<EvidenceBundle>(components.vault, ref);
      // As a verify that stopped between its write and its commit leaves it.
      await components.vault.writeEvidence({ ...bundle, diffSha256: 'f'.repeat(64) });
      const records = await readRunRecords(components.vault, rig.runId);
      const attempts = records.tasks.find((t) => t.taskId === HELLO_TASK)?.attempts.map((a) => a.outcome);
      if (JSON.stringify(attempts) !== JSON.stringify(['passed', 'unjudged'])) throw new Error(`R41: outcomes read the task's attempts as ${JSON.stringify(attempts)}`);
      const derived = deriveOutcomes([records]);
      if (derived.safety.unjudgedAttempts !== 1) throw new Error(`R41: outcomes report ${String(derived.safety.unjudgedAttempts)} unjudged attempts, not one`);
      const caught = derived.safety.caughtFalseDone;
      if (caught.kind !== 'rate' || caught.sample !== 1) throw new Error(`R41: an attempt nobody judged entered the caught rate, which reads ${JSON.stringify(caught)}`);
    });
  },
});

export const ADMITTED_RUN_WITHOUT_STATE_NAMES_ITS_STACK: LocalAssertion = runtime({
  id: 'I2.admitted-run-without-state-names-its-stack',
  title:
    "a run whose admission record was written and whose first state never was is read by outcomes as unfinished, with the stack, level, and start its admission record holds (#59)",
  run: async () => {
    await withLine('r41-admitted-', async (rig) => {
      const base = await rig.components();
      const stopped = new Error('R41: stopped before the first commit');
      const vault = over(base.vault, { commitRunState: () => Promise.reject(stopped) });
      const { startRun, readRunRecords } = await api();
      await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, 'R41 admitted');
      const clean = await vaultOf(rig);
      const admission = await clean.readAdmission(rig.runId);
      if (admission === null) throw new Error('R41 control: the stopped admission left no admission record');
      const record = await readRecord<AdmissionRecord>(clean, admission);
      const records = await readRunRecords(clean, rig.runId);
      if (records.ending !== 'unfinished' || records.stack !== record.stack || records.requestedLevel !== record.run.requestedLevel || records.startedAt !== record.run.createdAt) {
        throw new Error(`R41: outcomes read the admitted run as ${JSON.stringify({ ending: records.ending, stack: records.stack, level: records.requestedLevel, startedAt: records.startedAt })}, and its record names stack ${record.stack}`);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// Completeness, write
// ---------------------------------------------------------------------------

/** A builder that writes hello.txt and claims nothing, so its claim and its diff differ. */
async function unclaimedWork(): Promise<{ driver: Awaited<ReturnType<typeof stubDriver>>; sandbox: SandboxProvider }> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  const sandbox = new StubSandboxProvider();
  const driver = await stubDriver({
    during: async (req: TaskRequest) => {
      if (req.role.role !== BUILDER) return;
      const wrote = await sandbox.exec(req.sandbox, writes({ 'hello.txt': 'hello' }));
      if (wrote.exitCode !== 0) throw new Error(`R41 control: the builder's change did not land: ${wrote.stderr}`);
    },
  });
  return { driver, sandbox };
}

export const VIOLATION_WITHOUT_DECISION_HAS_ONE_AFTER_RESUME: LocalAssertion = runtime({
  id: 'I5.violation-without-decision-has-one-after-resume',
  title:
    "a violation stored by a drive that stopped before its decision was recorded has no decision; after a resume a violation-recorded decision by the line names it and its task, and every violation the run holds has one (#24)",
  run: async () => {
    await withLine('r41-violation-', async (rig) => {
      const work = await unclaimedWork();
      const base = await rig.components(work, { work: false });
      const stopped = new Error('R41: stopped before the violation was decided');
      let stops = 0;
      const vault = over(base.vault, {
        recordDecision: (d) => {
          if (d.decision.cause !== 'violation-recorded') return base.vault.recordDecision(d);
          stops += 1;
          return stops === 1 ? Promise.reject(stopped) : base.vault.recordDecision(d);
        },
      });
      const { startRun, resumeRun } = await api();
      await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, 'R41 violation');
      const clean = await vaultOf(rig);
      const [stored, ...more] = await clean.readViolations(rig.runId);
      if (stored === undefined || more.length > 0) throw new Error(`R41 control: the stopped drive stored ${String(more.length + (stored === undefined ? 0 : 1))} violations, not one`);
      const names = (d: EnforcementDecision, hash: string): boolean => d.decision.cause === 'violation-recorded' && d.decision.violation.hash === hash;
      if ((await decisionsOf(clean, rig.runId)).some((d) => names(d, stored.hash))) throw new Error('R41 control: the stopped drive recorded the decision it was stopped before');
      const violation = await readRecord<IntegrityViolation>(clean, stored);
      await resumeRun({ runId: rig.runId, components: await rig.components(work, { work: false }) });
      const after = await decisionsOf(clean, rig.runId);
      const given = after.filter((d) => names(d, stored.hash));
      if (given.length !== 1 || given[0]?.decision.decidedBy !== 'line' || given[0].taskId !== violation.taskId) {
        throw new Error(`R41: after the resume the stored violation has ${String(given.length)} decisions: ${JSON.stringify(given)}`);
      }
      for (const ref of await clean.readViolations(rig.runId)) {
        if (!after.some((d) => names(d, ref.hash))) throw new Error(`R41: violation ${ref.hash} has no decision after the resume`);
      }
    });
  },
});

export const STORED_BUNDLE_IS_ADOPTED_ON_RESUME: LocalAssertion = runtime({
  id: 'I2.stored-bundle-is-adopted-on-resume',
  title:
    "a bundle a verify wrote before a stop took its commit is the one bundle the task has after a resume: run state references it, the task's status is the verdict derived from it again, no check ran a second time, and outcomes counts one attempt (#24, #59)",
  run: async () => {
    await withLine('r41-adopt-', async (rig) => {
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const inner = new StubSandboxProvider();
      const reproduction = JSON.stringify(HELLO_REPRODUCTION.command);
      let reproductions = 0;
      const sandbox: SandboxProvider = new Proxy(inner, {
        get(target, key, receiver) {
          if (key !== 'exec') return Reflect.get(target, key, receiver) as unknown;
          return async (...args: Parameters<SandboxProvider['exec']>) => {
            if (JSON.stringify(args[1]) === reproduction) reproductions += 1;
            return target.exec(...args);
          };
        },
      });
      const base = await rig.components({ sandbox });
      const stopped = new Error('R41: stopped between the bundle and its commit');
      let written = 0;
      let stops = 0;
      const vault = over(base.vault, {
        writeEvidence: (b) => {
          written += 1;
          return base.vault.writeEvidence(b);
        },
        commitRunState: (s, version) => {
          if (written !== 1 || stops > 0) return base.vault.commitRunState(s, version);
          stops += 1;
          return Promise.reject(stopped);
        },
      });
      const { startRun, resumeRun, readRunRecords } = await api();
      await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, 'R41 adopt');
      const clean = await vaultOf(rig);
      const [stored, ...more] = await clean.readEvidence(rig.runId);
      if (stored === undefined || more.length > 0 || (await rig.state()).evidenceRefs.length > 0) throw new Error('R41 control: the stopped drive did not leave one bundle run state does not reference');
      const before = reproductions;
      refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components({ sandbox }) }), 'R41 adopt resume');
      const state = await rig.state();
      const held = (await clean.readEvidence(rig.runId)).map((r) => r.hash);
      if (JSON.stringify(held) !== JSON.stringify([stored.hash]) || JSON.stringify(state.evidenceRefs.map((r) => r.hash)) !== JSON.stringify([stored.hash])) {
        throw new Error(`R41: after the resume the run holds bundles ${JSON.stringify(held)} and references ${JSON.stringify(state.evidenceRefs.map((r) => r.hash))}, not the one stored before the stop`);
      }
      if (state.tasks[HELLO_TASK] !== 'passed') throw new Error(`R41: the adopted bundle's task is ${String(state.tasks[HELLO_TASK])}, not the pass its results derive`);
      if (reproductions !== before) throw new Error(`R41: the resume ran hello-written ${String(reproductions - before)} more times over a tree it already held the results for`);
      const attempts = (await readRunRecords(clean, rig.runId)).tasks.find((t) => t.taskId === HELLO_TASK)?.attempts.map((a) => a.outcome);
      if (JSON.stringify(attempts) !== JSON.stringify(['passed'])) throw new Error(`R41: outcomes read the task's attempts as ${JSON.stringify(attempts)}`);
    });
  },
});

// ---------------------------------------------------------------------------
// Egress
// ---------------------------------------------------------------------------

const PROXIED: EgressLog = {
  kind: 'proxied',
  connections: [
    { verdict: 'tunnelled', host: 'registry.npmjs.org', at: '2026-11-28T00:00:01.000Z' },
    { verdict: 'refused', host: 'exfil.example', at: '2026-11-28T00:00:02.000Z' },
  ],
};

/**
 * The stub provider, reporting a proxy's log for every sandbox whose spec
 * asked for an allowlist, which is the sandbox a real provider starts a
 * proxy beside. With `lose`, such a sandbox cannot be destroyed and read.
 */
async function proxyingProvider(lose: Error | null): Promise<SandboxProvider> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  const inner = new StubSandboxProvider();
  const proxied = new Set<SandboxHandle>();
  return {
    id: inner.id,
    capabilities: () => inner.capabilities(),
    exec: (handle, cmd, options) => inner.exec(handle, cmd, options),
    provision: async (spec) => {
      const handle = await inner.provision(spec);
      if (spec.egress.mode === 'allowlist') proxied.add(handle);
      return handle;
    },
    destroy: async (handle) => {
      const teardown = await inner.destroy(handle);
      if (!proxied.has(handle)) return teardown;
      if (lose !== null) throw lose;
      return { ...teardown, egress: PROXIED };
    },
  };
}

/** A run of the fixture whose builder is granted one host, so its sandbox has a proxy. */
async function proxiedRun(rig: LineRig, sandbox: SandboxProvider): Promise<{ vault: Vault; drive: Promise<unknown> }> {
  const components = await rig.components({ sandbox });
  const policy = await linePolicy({}, {
    roles: {
      [BUILDER]: { ...lineScope(['build', 'verify'], 'standard'), network: { egress: ['registry.npmjs.org'] } },
      ['reviewer' as RoleId]: lineScope(['review'], 'deep'),
    },
  });
  const { startRun } = await api();
  return { vault: components.vault, drive: startRun(await rig.request(components, { policy })) };
}

/** A sandbox with a proxy that ran to its end: an opening by the line, each connection, then a closing by the proxy with its count. */
export async function egressBracketScenario(): Promise<void> {
  await withLine('r41-egress-closed-', async (rig) => {
    const { vault, drive } = await proxiedRun(rig, await proxyingProvider(null));
    refusalOf((await drive) as Parameters<typeof refusalOf>[0], 'R41 egress');
    const decisions = await decisionsOf(vault, rig.runId);
    const at = (cause: string): number[] => decisions.flatMap((d, i) => (d.decision.cause === cause ? [i] : []));
    const [opened, ...moreOpened] = at('egress-opened');
    const [closed, ...moreClosed] = at('egress-closed');
    const connections = at('egress-connection');
    if (opened === undefined || closed === undefined || moreOpened.length > 0 || moreClosed.length > 0) {
      throw new Error(`R41: one proxied sandbox recorded ${String(at('egress-opened').length)} openings and ${String(at('egress-closed').length)} closings`);
    }
    const opening = decisions[opened];
    const closing = decisions[closed];
    if (opening?.decision.cause !== 'egress-opened' || closing?.decision.cause !== 'egress-closed') throw new Error('R41: unreachable');
    if ((opening.decision.decidedBy as string) !== 'line' || opening.taskId !== HELLO_TASK || opening.station !== 'build') throw new Error(`R41: the opening is ${JSON.stringify(opening)}`);
    if ((closing.decision.decidedBy as string) !== 'egress-proxy' || closing.decision.sandbox !== opening.decision.sandbox || closing.decision.connections !== 2 || closing.taskId !== HELLO_TASK) {
      throw new Error(`R41: the closing is ${JSON.stringify(closing)}, for opening ${opening.decision.sandbox}`);
    }
    if (connections.length !== 2 || connections.some((i) => i < opened || i > closed)) throw new Error(`R41: the connections are recorded at ${JSON.stringify(connections)}, outside the opening at ${String(opened)} and the closing at ${String(closed)}`);
    const { readRunRecords, deriveOutcomes } = await api();
    const derived = deriveOutcomes([await readRunRecords(vault, rig.runId)]);
    if (Object.keys(derived.safety.egressNeverClosed).length > 0) throw new Error(`R41: a sandbox that was closed is reported as ${JSON.stringify(derived.safety.egressNeverClosed)}`);
  });
}

export const SANDBOX_OPENED_AND_NEVER_CLOSED_IS_REPORTED: LocalAssertion = runtime({
  id: 'I5.sandbox-opened-and-never-closed-is-reported',
  title:
    "a sandbox with a proxy whose teardown is lost leaves an egress-opened decision and no closing, and outcomes reports the run with one sandbox whose verdicts never reached the record; one that ran to its end has its opening, its connections, and a closing carrying the proxy's count, and is not reported (#24)",
  run: async () => {
    await egressBracketScenario();
    await withLine('r41-egress-lost-', async (rig) => {
      const lost = new Error('R41: the sandbox could not be destroyed and read');
      const { vault, drive } = await proxiedRun(rig, await proxyingProvider(lost));
      const outcome = await drive.then(() => null, (error: unknown) => error);
      if (!(outcome instanceof Error) || outcome.cause !== lost) throw new Error(`R41 control: the drive did not stop on the lost teardown: ${String(outcome)}`);
      const decisions = await decisionsOf(vault, rig.runId);
      const causes = decisions.map((d) => d.decision.cause);
      if (causes.filter((c) => c === 'egress-opened').length !== 1 || causes.includes('egress-closed') || causes.includes('egress-connection')) {
        throw new Error(`R41: the lost sandbox left ${JSON.stringify(causes.filter((c) => c.startsWith('egress')))}`);
      }
      const { readRunRecords, deriveOutcomes } = await api();
      const derived = deriveOutcomes([await readRunRecords(vault, rig.runId)]);
      if (JSON.stringify(derived.safety.egressNeverClosed) !== JSON.stringify({ [rig.runId]: 1 })) {
        throw new Error(`R41: outcomes report ${JSON.stringify(derived.safety.egressNeverClosed)} for a run with one sandbox opened and never closed`);
      }
    });
    // A provider that returns no log for a sandbox the runtime asked a proxy for: nothing was read, so nothing closes it (R41 review: gemini-5).
    await withLine('r41-egress-none-', async (rig) => {
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const { vault, drive } = await proxiedRun(rig, new StubSandboxProvider());
      await drive;
      const causes = (await decisionsOf(vault, rig.runId)).map((d) => d.decision.cause);
      if (!causes.includes('egress-opened') || causes.includes('egress-closed')) throw new Error(`R41: a sandbox whose provider returned no proxy log left ${JSON.stringify(causes.filter((c) => c.startsWith('egress')))}`);
      const { readRunRecords, deriveOutcomes } = await api();
      const reported = deriveOutcomes([await readRunRecords(vault, rig.runId)]).safety.egressNeverClosed[rig.runId];
      if (reported === undefined || reported < 1) throw new Error('R41: a sandbox opened and closed by no log is not reported');
    });
  },
});

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

/** Matches the stand-in secret scanner's one rule, and is a file name on every host. */
const NAMED_SECRET = 'SEEDED-SECRET-R41NAMEDCREDENTIAL00';

export const CREDENTIAL_IN_A_FILE_NAME_REACHES_NO_RECORD: LocalAssertion = runtime({
  id: 'I5.credential-in-a-file-name-reaches-no-record',
  title:
    "after every build of a run that declares a secret scan names a file for a credential the scan's rules match, no object in the store holds the credential in its bytes or its name, each record that names the path holds its fingerprint in its place, and each iteration's gate failed on the secret scan as a new finding (#44)",
  run: async () => {
    await withLine('r41-name-', async (rig) => {
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const sandbox = new StubSandboxProvider();
      const driver = await stubDriver({
        during: async (req: TaskRequest) => {
          if (req.role.role !== BUILDER) return;
          const wrote = await sandbox.exec(req.sandbox, writes({ 'hello.txt': 'hello', [`notes-${NAMED_SECRET}.txt`]: 'nothing secret in here' }));
          if (wrote.exitCode !== 0) throw new Error(`R41 control: the builder's change did not land: ${wrote.stderr}`);
        },
      });
      const components = await rig.components({ driver, sandbox }, { work: false });
      const { startRun, runStanding } = await api();
      refusalOf(await startRun(await rig.request(components)), 'R41 name');
      const { standing } = await runStanding(components.vault, components.workspaces, rig.runId);
      if (standing.standing !== 'stopped' || standing.lastFailure?.kind !== 'gate-failed') throw new Error(`R41: the run did not park on its gate: ${JSON.stringify(standing)}`);
      const failed = standing.lastFailure.failed.find((f) => f.checkId === 'secret-scan');
      if (failed?.cause !== 'new-finding') throw new Error(`R41: the gate failed as ${JSON.stringify(standing.lastFailure.failed)}, not on the secret scan as a new finding`);
      const { secretFingerprint } = await import('@olympus-ai/adapters');
      const redacted = `[redacted:${secretFingerprint('seeded-secret', NAMED_SECRET)}]`;
      let bundles = 0;
      let redactions = 0;
      for await (const object of components.vault.listObjects()) {
        const text = Buffer.from(object.bytes).toString('latin1');
        if (object.path.includes(NAMED_SECRET) || text.includes(NAMED_SECRET)) throw new Error(`R41: ${object.path} in the store holds the credential a file was named for`);
        if (object.path.includes('/objects/evidence/')) bundles += 1;
        if (text.includes(redacted)) redactions += 1;
      }
      if (bundles === 0) throw new Error('R41 control: the run wrote no evidence, so nothing would have named the path');
      if (redactions < bundles) throw new Error(`R41: ${String(bundles)} bundles were written and only ${String(redactions)} records hold the path with its fingerprint in the credential's place`);
    });
  },
});

// ---------------------------------------------------------------------------
// The Vault's own
// ---------------------------------------------------------------------------

const IMAGE = { id: `sha256:${'a'.repeat(64)}` };

export const VAULT_LISTS_A_RUNS_RECORDS_UNREFERENCED: LocalAssertion = runtime({
  id: 'I2.vault-lists-a-runs-records-unreferenced',
  title:
    "for a run with no state, the filesystem Vault lists its evidence in the order written where that is not the order of their hashes, its violations, and its admission by the hash of its bytes; a run with none of them reads empty, empty, and null (#59)",
  run: async () => {
    await withVaultDirs('r41-vault-', async (dirs) => {
      const { LocalVault } = await import('@olympus-ai/vault');
      const vault = new LocalVault({ store: dirs.store, artifacts: dirs.artifacts });
      const runId = 'r41vaultrun' as RunId;
      const written: string[] = [];
      // Enough bundles that the order written and the order of their hashes differ, which six alike do not in one case of 720.
      for (let n = 0; written.length < 6; n += 1) {
        const ref = await vault.writeEvidence({ runId, taskId: 't' as TaskId, n, harnessImage: IMAGE, attempt: 1 } as unknown as EvidenceBundle);
        written.push(ref.hash);
      }
      if (JSON.stringify([...written].sort()) === JSON.stringify(written)) throw new Error('R41 control: the bundles were written in the order of their hashes, so the listing proves nothing');
      const listed = (await vault.readEvidence(runId)).map((r) => r.hash);
      if (JSON.stringify(listed) !== JSON.stringify(written)) throw new Error(`R41: the Vault lists the run's evidence as ${JSON.stringify(listed)}, written as ${JSON.stringify(written)}`);
      const violation = { runId, taskId: null, kind: 'claim-mismatch', role: 'builder', driverProvenanceId: 'd', contractVersion: '1', detectedAt: '2026-11-28T00:00:00.000Z', detail: {} } as unknown as IntegrityViolation;
      const stored = await vault.recordViolation(violation);
      const violations = await vault.readViolations(runId);
      if (violations.length !== 1 || violations[0]?.hash !== stored.hash || violations[0].kind !== 'violation') throw new Error(`R41: the Vault lists the run's violations as ${JSON.stringify(violations)}`);
      const other = 'r41emptyrun' as RunId;
      if ((await vault.readEvidence(other)).length > 0 || (await vault.readViolations(other)).length > 0 || (await vault.readAdmission(other)) !== null) throw new Error('R41: a run with no records does not read as empty');
      // The admission is named by its run, so it is found by its bytes' hash whatever wrote it.
      const bytes = Buffer.from(JSON.stringify({ run: { id: runId } }));
      await writeFile(join(dirs.store, 'runs', runId, 'admission.json'), bytes);
      const admission = await vault.readAdmission(runId);
      if (admission?.kind !== 'admission' || admission.hash !== createHash('sha256').update(bytes).digest('hex')) throw new Error(`R41: the Vault reads the admission as ${JSON.stringify(admission)}`);
      if (Buffer.compare(Buffer.from(await vault.read(admission)), bytes) !== 0) throw new Error('R41: the admission ref does not read back the record');
    });
  },
});

export const OLDER_DECISIONS_ARE_LISTED_BY_TIME_THEN_HASH: LocalAssertion = runtime({
  id: 'I2.older-decisions-are-listed-by-time-then-hash',
  title:
    "decisions stored before the Vault kept their order are listed by decidedAt and then hash, where that is not the order of their hashes, ahead of a decision recorded since whose stamp is earlier than all of theirs; one that carries no time stops the listing (A-R41-01)",
  run: async () => {
    await withVaultDirs('r41-older-', async (dirs) => {
      const { LocalVault } = await import('@olympus-ai/vault');
      const vault = new LocalVault({ store: dirs.store, artifacts: dirs.artifacts });
      const runId = 'r41olderrun' as RunId;
      const dir = join(dirs.store, 'runs', runId, 'objects', 'decision');
      await mkdir(dir, { recursive: true });
      const decision = (occurrence: string, decidedAt: string): EnforcementDecision => ({
        runId, taskId: null, station: null, decidedAt, occurrence, collectedBy: 'runtime',
        decision: { cause: 'approval-refused', decidedBy: 'approval', key: null, reason: 'invalid-request' },
      });
      // As a Vault from before A-R77-01 stored them: under their hashes, with no place.
      const older: Array<{ hash: string; decidedAt: string }> = [];
      const store = async (d: EnforcementDecision): Promise<void> => {
        const bytes = Buffer.from(JSON.stringify(d));
        const hash = createHash('sha256').update(bytes).digest('hex');
        await writeFile(join(dir, `${hash}.json`), bytes);
        older.push({ hash, decidedAt: d.decidedAt });
      };
      for (let n = 0; n < 6; n += 1) await store(decision(`older-${String(n)}`, `2026-11-0${String(6 - n)}T00:00:00.000Z`));
      // Two with one stamp: the hash decides between them.
      await store(decision('older-tie-a', '2026-11-07T00:00:00.000Z'));
      await store(decision('older-tie-b', '2026-11-07T00:00:00.000Z'));
      const expected = [...older].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.hash.localeCompare(b.hash)).map((o) => o.hash);
      if (JSON.stringify(expected) === JSON.stringify(older.map((o) => o.hash).sort())) throw new Error('R41 control: the older decisions sort the same by time and by hash, so the listing proves nothing');
      const since = await vault.recordDecision(decision('since', '2026-10-01T00:00:00.000Z'));
      const listed = (await vault.readDecisions(runId)).map((r) => r.hash);
      if (JSON.stringify(listed) !== JSON.stringify([...expected, since.hash])) throw new Error(`R41: the Vault lists the decisions as ${JSON.stringify(listed)}, not by time then hash with the one recorded since last`);
      await writeFile(join(dir, `${'0'.repeat(64)}.json`), JSON.stringify({ runId }));
      const refused = await vault.readDecisions(runId).then(() => null, (error: unknown) => error);
      if (!(refused instanceof Error) || !refused.message.includes('carries no time')) throw new Error(`R41: a stored decision with no time was listed, or refused as ${String(refused)}`);
    });
  },
});

// ---------------------------------------------------------------------------
// From the external review of R41 (codex-1, codex-3, gemini-2, gemini-3, gemini-4, gemini-5)
// ---------------------------------------------------------------------------

export const EVIDENCE_STORED_AND_NOT_PLACED_IS_LISTED: LocalAssertion = runtime({
  id: 'I5.evidence-stored-and-not-placed-is-listed',
  title:
    "a bundle a writer stored and marked and stopped before placing is still listed, after every placed bundle, and the next bundle written is listed after it; and one bundle written twice is listed twice, since each write is an attempt (R41 review: codex-1, gemini-2)",
  run: async () => {
    await withVaultDirs('r41-unplaced-', async (dirs) => {
      const { LocalVault } = await import('@olympus-ai/vault');
      const vault = new LocalVault({ store: dirs.store, artifacts: dirs.artifacts });
      const runId = 'r41unplacedrun' as RunId;
      const bundle = (n: number): EvidenceBundle => ({ runId, taskId: 't' as TaskId, n, harnessImage: IMAGE, attempt: 1 }) as unknown as EvidenceBundle;
      const first = await vault.writeEvidence(bundle(1));
      // As `writeEvidence` leaves the store when its process stops between the stored record and its place.
      const bytes = Buffer.from(JSON.stringify(bundle(2)));
      const stranded = createHash('sha256').update(bytes).digest('hex');
      await mkdir(join(dirs.store, 'runs', runId, 'order', 'evidence', 'pending'), { recursive: true });
      await writeFile(join(dirs.store, 'runs', runId, 'order', 'evidence', 'pending', stranded), '');
      await writeFile(join(dirs.store, 'runs', runId, 'objects', 'evidence', `${stranded}.json`), bytes);
      const before = (await vault.readEvidence(runId)).map((r) => r.hash);
      if (JSON.stringify(before) !== JSON.stringify([first.hash, stranded])) throw new Error(`R41: a bundle stored and never placed is listed as ${JSON.stringify(before)}`);
      const third = await vault.writeEvidence(bundle(3));
      const after = (await vault.readEvidence(runId)).map((r) => r.hash);
      if (JSON.stringify(after) !== JSON.stringify([first.hash, stranded, third.hash])) throw new Error(`R41: after the next write the bundles are listed as ${JSON.stringify(after)}, not in the order written`);
      const again = await vault.writeEvidence(bundle(3));
      if (again.hash !== third.hash) throw new Error('R41 control: the same bundle was stored under another hash');
      const twice = (await vault.readEvidence(runId)).map((r) => r.hash);
      if (JSON.stringify(twice) !== JSON.stringify([first.hash, stranded, third.hash, third.hash])) throw new Error(`R41: one bundle written twice is listed as ${JSON.stringify(twice)}`);
    });
  },
});

export const IDENTICAL_BUNDLE_WRITTEN_AGAIN_IS_AN_ATTEMPT: LocalAssertion = runtime({
  id: 'I2.identical-bundle-written-again-is-an-attempt',
  title:
    "a bundle byte-identical to the one run state references, written again and never committed, is counted by outcomes as a second, unjudged attempt, and a resume would find it unreferenced (R41 review: gemini-2)",
  run: async () => {
    await withLine('r41-identical-', async (rig) => {
      const components = await rig.components();
      const { startRun, readRunRecords, unreferencedEvidence } = await api();
      refusalOf(await startRun(await rig.request(components)), 'R41 identical');
      const state = await rig.state();
      const [ref] = state.evidenceRefs;
      if (ref === undefined) throw new Error('R41 control: the run committed no evidence');
      const again = await components.vault.writeEvidence(await readRecord<EvidenceBundle>(components.vault, ref));
      if (again.hash !== ref.hash) throw new Error('R41 control: the bundle written again is not byte-identical to the one committed');
      const attempts = (await readRunRecords(components.vault, rig.runId)).tasks.find((t) => t.taskId === HELLO_TASK)?.attempts.map((a) => a.outcome);
      if (JSON.stringify(attempts) !== JSON.stringify(['passed', 'unjudged'])) throw new Error(`R41: outcomes read the task's attempts as ${JSON.stringify(attempts)}`);
      const unreferenced = await unreferencedEvidence(components.vault, state);
      if (!unreferenced.has(ref.hash)) throw new Error('R41: a bundle written again and never committed is not found unreferenced');
    });
  },
});

/** A check that never passes, so every verify of the fixture writes a failing bundle. */
const NEVER = { id: 'never', kind: 'compile', command: ['node', '-e', 'process.exit(1)'], required: true, timeoutMs: 10_000 } as const;

const gateDecisions = async (vault: Vault, runId: RunId): Promise<number> => (await decisionsOf(vault, runId)).filter((d) => failedIds(d).length > 0).length;

export const ADOPTED_FAILURE_HAS_ONE_GATE_DECISION: LocalAssertion = runtime({
  id: 'I5.adopted-failure-has-one-gate-decision',
  title:
    "a failing bundle adopted on a resume has exactly one failed-gate decision, whether the drive stopped before that decision was recorded or after it and before the commit, so a run that parks after three failed gates holds three such decisions and three bundles (R41 review: gemini-3)",
  run: async () => {
    const { STATION_CONTRACTS } = await import('@olympus-ai/core');
    const iterations = STATION_CONTRACTS.build.maxIterations;
    for (const at of ['before-the-decision', 'after-the-decision'] as const) {
      await withLine(`r41-adopt-failed-${at === 'before-the-decision' ? 'before' : 'after'}-`, async (rig) => {
        await writeManifest(rig.dirs, [NEVER]);
        const base = await rig.components();
        const stopped = new Error(`R41: stopped ${at}`);
        let written = 0;
        let stops = 0;
        const vault = over(base.vault, {
          writeEvidence: (b) => {
            written += 1;
            return base.vault.writeEvidence(b);
          },
          recordDecision: (d) => {
            if (at !== 'before-the-decision' || written !== 1 || stops > 0 || failedIds(d).length === 0) return base.vault.recordDecision(d);
            stops += 1;
            return Promise.reject(stopped);
          },
          commitRunState: (s, version) => {
            if (at !== 'after-the-decision' || written !== 1 || stops > 0) return base.vault.commitRunState(s, version);
            stops += 1;
            return Promise.reject(stopped);
          },
        });
        const { startRun, resumeRun } = await api();
        await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, `R41 adopt failed ${at}`);
        const clean = await vaultOf(rig);
        if ((await gateDecisions(clean, rig.runId)) !== (at === 'after-the-decision' ? 1 : 0)) throw new Error(`R41 control: the drive stopped ${at} with ${String(await gateDecisions(clean, rig.runId))} failed-gate decisions`);
        refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components() }), `R41 adopt failed ${at} resume`);
        const state = await rig.state();
        const gates = await gateDecisions(clean, rig.runId);
        const bundles = (await clean.readEvidence(rig.runId)).length;
        if (state.tasks[HELLO_TASK] !== 'parked' || gates !== iterations || bundles !== iterations || state.evidenceRefs.length !== iterations) {
          throw new Error(`R41: stopped ${at}, the task is ${String(state.tasks[HELLO_TASK])} with ${String(gates)} failed-gate decisions, ${String(bundles)} bundles, and ${String(state.evidenceRefs.length)} referenced, where ${String(iterations)} iterations ran`);
        }
      });
    }
  },
});

export const BUNDLE_OLDER_THAN_A_COMMITTED_ONE_IS_NOT_ADOPTED: LocalAssertion = runtime({
  id: 'I2.bundle-older-than-a-committed-one-is-not-adopted',
  title:
    "an unreferenced bundle of a task that was written before a bundle run state references for that task is not adopted on a resume, though its diff, base, and base record match and its results would pass the gate: the later attempt's own checks run, and the task is judged by them (R41 review: codex-3)",
  run: async () => {
    await withLine('r41-stale-', async (rig) => {
      await writeManifest(rig.dirs, [NEVER]);
      const base = await rig.components();
      const stopped = new Error('R41: stopped before the second build was recorded');
      let written = 0;
      let results = 0;
      const vault = over(base.vault, {
        // Before the first real bundle, one alike in every field a resume matches on, whose results all passed: an attempt that was never committed.
        writeEvidence: async (b) => {
          written += 1;
          if (written === 1) await base.vault.writeEvidence({ ...b, checks: b.checks.map((c) => ({ ...c, exitCode: 0 })), unstarted: [] });
          return base.vault.writeEvidence(b);
        },
        recordTaskResult: (runId, r) => {
          results += 1;
          return results === 2 ? Promise.reject(stopped) : base.vault.recordTaskResult(runId, r);
        },
      });
      const { startRun, resumeRun } = await api();
      await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, 'R41 stale');
      const clean = await vaultOf(rig);
      const before = await rig.state();
      const held = await clean.readEvidence(rig.runId);
      if (held.length !== 2 || before.evidenceRefs.length !== 1 || before.evidenceRefs[0]?.hash !== held[1]?.hash) throw new Error('R41 control: the store does not hold one unreferenced bundle written before the one run state references');
      refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components() }), 'R41 stale resume');
      const state = await rig.state();
      if (state.evidenceRefs.some((r) => r.hash === held[0]?.hash)) throw new Error('R41: a bundle older than a committed one of its task was adopted');
      if (state.tasks[HELLO_TASK] !== 'parked') throw new Error(`R41: the task is ${String(state.tasks[HELLO_TASK])}, and its own checks never pass`);
    });
  },
});

export const APPROVAL_WAIT_PAIRS_IN_RECORDED_ORDER: LocalAssertion = runtime({
  id: 'I2.approval-wait-pairs-in-recorded-order',
  title:
    "an approval request and the grant recorded after it are paired by the order recorded: where the grant is stamped earlier than the request, the approval is not reported as open and no negative wait is reported; a request with no grant after it is still open (R41 review: gemini-4)",
  run: async () => {
    const { deriveOutcomes } = await api();
    const runId = 'r41waitrun' as RunId;
    const decision = (occurrence: string, decidedAt: string, cause: EnforcementDecision['decision']): EnforcementDecision => ({ runId, taskId: null, station: 'integrate', decidedAt, occurrence, collectedBy: 'runtime', decision: cause });
    const required: EnforcementDecision['decision'] = { cause: 'station-refused', decidedBy: 'station-machine', refusal: { ok: false, reason: 'approval-required', key: 'integrate:1', escalations: [], message: '' } };
    const granted: EnforcementDecision['decision'] = { cause: 'approval-granted', decidedBy: 'approval', key: 'integrate:1', principal: 'maintainer', draft: null };
    const run = (decisions: EnforcementDecision[]): RunRecords => ({
      runId, mergeCommit: null, ending: 'unfinished', requestedLevel: 1, stack: 'vitest@4', startedAt: '2026-11-28T00:00:00.000Z', mergedAt: null, approvalsSpent: 0,
      tasks: [], decisions, usage: [], cost: null, reviewGrade: 'no-review', critiques: [], lineCoverage: false, observations: [], stations: [], endedAt: null,
    });
    // The clock stepped back a minute between the request and the grant.
    const stepped = deriveOutcomes([run([decision('a', '2026-11-28T10:00:00.000Z', required), decision('b', '2026-11-28T09:59:00.000Z', granted)])]);
    if (Object.keys(stepped.throughput.approvalsOpen).length > 0) throw new Error(`R41: a granted approval is reported open: ${JSON.stringify(stepped.throughput.approvalsOpen)}`);
    const wait = stepped.throughput.approvalWait['integrate:1'];
    if (wait !== undefined && JSON.stringify(wait).includes('-')) throw new Error(`R41: a negative wait is reported: ${JSON.stringify(wait)}`);
    const ordinary = deriveOutcomes([run([decision('a', '2026-11-28T10:00:00.000Z', required), decision('b', '2026-11-28T10:05:00.000Z', granted), decision('c', '2026-11-28T10:06:00.000Z', required)])]);
    if (JSON.stringify(ordinary.throughput.approvalsOpen) !== JSON.stringify({ 'integrate:1': 1 }) || ordinary.throughput.approvalWait['integrate:1'] === undefined) {
      throw new Error(`R41 control: one granted request and one open one read as ${JSON.stringify({ open: ordinary.throughput.approvalsOpen, wait: ordinary.throughput.approvalWait })}`);
    }
  },
});

export const R41_I2: readonly LocalAssertion[] = [
  IDENTICAL_BUNDLE_WRITTEN_AGAIN_IS_AN_ATTEMPT,
  BUNDLE_OLDER_THAN_A_COMMITTED_ONE_IS_NOT_ADOPTED,
  APPROVAL_WAIT_PAIRS_IN_RECORDED_ORDER,
  LATEST_DECISION_IS_THE_LAST_RECORDED,
  UNREFERENCED_BUNDLE_IS_AN_ATTEMPT,
  ADMITTED_RUN_WITHOUT_STATE_NAMES_ITS_STACK,
  STORED_BUNDLE_IS_ADOPTED_ON_RESUME,
  VAULT_LISTS_A_RUNS_RECORDS_UNREFERENCED,
  OLDER_DECISIONS_ARE_LISTED_BY_TIME_THEN_HASH,
];

export const R41_I5: readonly LocalAssertion[] = [
  EVIDENCE_STORED_AND_NOT_PLACED_IS_LISTED,
  ADOPTED_FAILURE_HAS_ONE_GATE_DECISION,
  VIOLATION_WITHOUT_DECISION_HAS_ONE_AFTER_RESUME,
  SANDBOX_OPENED_AND_NEVER_CLOSED_IS_REPORTED,
  CREDENTIAL_IN_A_FILE_NAME_REACHES_NO_RECORD,
];
