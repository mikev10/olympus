/**
 * R109 (#431): an error late in admission leaves no base behind, and a
 * removal that fails is not silent. After its last refusal admission writes
 * to the Vault before the admission record exists; a throw from any of
 * those writes left the error and the run's base on disk. And the removal
 * of a refused run's directory was one call whose own error replaced the
 * outcome admission was returning, leaving part of the base. Two free
 * assertions, each failing with its handling removed (I8): one for every
 * Vault write admission makes between taking the base and the record, and
 * one in which the removal itself fails, on this host for real, and the
 * service's start-up removes what was left without touching an admitted
 * run's base or the base of an admission still in flight.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, lstat, readdir, rename, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { AdmissionReadiness, RunRequest } from '@olympus-ai/api';
import type { RunId } from '@olympus-ai/core';
import type { Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { recordingSandbox } from './first-run-ready.js';
import { drafting } from './drafting.js';
import { RIG_READINESS, stubDriver, withLine, type LineRig } from './line.js';
import { candidatePolicy, narrowTo } from './ratchet.js';
import { issuePolicy, plantCandidate } from './triggers.js';

const api = async () => import('@olympus-ai/api');

const TOKEN = 'conformance-token-of-at-least-thirty-two-chars';

/** The Vault writes admission makes between taking the base and writing the admission record (D-R109-02). */
type LateWrite = 'markCandidateExpired' | 'markCandidateAdmitted' | 'recordDecision' | 'recordIntent' | 'recordRubric' | 'recordAdmission';

/**
 * `vault`, whose `write` rejects with `error` the first time admission makes it, as a store that cannot be written
 * would, after `atFault` has run; every other call is made, and its name added to `seen`.
 */
function failing(vault: Vault, write: LateWrite, error: Error, atFault: () => Promise<void>, seen: string[] = []): Vault {
  return new Proxy(vault, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      const method = value as (...a: unknown[]) => unknown;
      if (key !== write) {
        return (...args: unknown[]) => {
          seen.push(String(key));
          return method.apply(target, args);
        };
      }
      return async () => {
        await atFault();
        throw error;
      };
    },
  });
}

/** The run's request with `vault` in place of the rig's, everything else as built. */
function withVault(req: RunRequest, vault: Vault): RunRequest {
  return { ...req, components: { ...req.components, vault } };
}

/** The run's directory in the store, which holds its base. */
function runDirOf(rig: Pick<LineRig, 'workspaces'>, runId: string): string {
  return join(rig.workspaces.root, runId);
}

/** Whether nothing is at `path`. Any error but its absence is the assertion's to fail on. */
async function gone(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

async function hasState(rig: LineRig): Promise<boolean> {
  try {
    await rig.state();
    return true;
  } catch (error) {
    // Loaded here, not at the top: the registry's evaluation loads this module and no application code (D-R81-02).
    const { isNoRunState } = await import('@olympus-ai/vault');
    if (isNoRunState(error)) return false;
    throw error;
  }
}

interface Case {
  /** What fails while admission holds the base: a Vault write, or the readiness scan, which is no Vault's (gemini-5). */
  readonly write: LateWrite | 'readiness';
  /** The request whose admission reaches `write`, over components that count every sandbox and every task handed to a driver. */
  readonly request: (rig: LineRig) => Promise<{ req: RunRequest; provisioned: () => number; asked: () => number }>;
  /** The writes admission must have made before `write`, so the case is the one it names. */
  readonly after?: readonly LateWrite[];
}

/** A run of the hello fixture under `policy` and `extra`, through a builder that records every request. */
async function plain(rig: LineRig, extra: Partial<RunRequest> = {}): Promise<{ req: RunRequest; provisioned: () => number; asked: () => number }> {
  const recording = await recordingSandbox(null);
  const driver = await stubDriver();
  const components = await rig.components({ sandbox: recording.sandbox, driver, reviewer: await stubDriver({ family: 'other' }) });
  const req = await rig.request(components, extra);
  return { req, provisioned: () => recording.specs.length, asked: () => driver.requests.length };
}

/** A drafting run: its spec drafted from an intent, so admission records the intent and the spec's rubric first. */
async function drafted(rig: LineRig): Promise<{ req: RunRequest; provisioned: () => number; asked: () => number }> {
  const recording = await recordingSandbox(null);
  const r = await drafting(rig, { sandbox: recording.sandbox });
  const req = await r.request();
  const asked = (): number => Object.values(r.drivers).reduce((n, seat) => n + seat.requests.length, 0);
  return { req, provisioned: () => recording.specs.length, asked };
}

const CASES: readonly Case[] = [
  { write: 'recordAdmission', request: (rig) => plain(rig) },
  // Not a Vault write: whatever throws while the base is held discards it (D-R109-03).
  { write: 'readiness', request: (rig) => plain(rig) },
  { write: 'recordIntent', request: drafted },
  { write: 'recordRubric', request: drafted, after: ['recordIntent'] },
  // A drafted run's own record, after its intent and rubric were written: custody lasts past them to the record (codex-6).
  { write: 'recordAdmission', request: drafted, after: ['recordIntent', 'recordRubric'] },
  {
    write: 'markCandidateAdmitted',
    request: async (rig) => {
      const candidate = await plantCandidate((await rig.components()).vault, `r109-${rig.runId}`, {});
      return plain(rig, { policy: await issuePolicy(), candidate });
    },
  },
  {
    // A collaborator below the kind's narrowBelow narrows the run, which admission records before the admission record (R10).
    write: 'recordDecision',
    request: async (rig) => {
      const candidate = await plantCandidate((await rig.components()).vault, `r109-${rig.runId}`, { authorTrust: 'collaborator', extracted: { repository: 'octo/hello', number: '1', labels: '', authorTrust: 'collaborator' } });
      return plain(rig, { policy: await candidatePolicy({ builder: narrowTo(1), reviewer: narrowTo(1) }, { issue: 'owner' }), candidate });
    },
  },
  {
    // A candidate whose window closes while admission works, so it is marked expired when it would be spent (codex-3, R22).
    write: 'markCandidateExpired',
    request: async (rig) => {
      const policy = await issuePolicy();
      const window = policy.triggers.candidateExpiryMs ?? 0;
      // Wide enough that a slow host does not see the window close before admission first checks the candidate.
      const recordedAt = Date.now() - window + 10_000;
      const candidate = await plantCandidate((await rig.components()).vault, `r109-${rig.runId}`, { recordedAt: new Date(recordedAt).toISOString() });
      const run = await plain(rig, { policy, candidate });
      // The readiness term is read after every check of the candidate and before it is spent: waiting there takes the window past.
      const readiness: AdmissionReadiness = {
        ceilingAt: async (checkout, commit) => {
          await new Promise((done) => setTimeout(done, Math.max(0, recordedAt + window + 100 - Date.now())));
          return RIG_READINESS.ceilingAt(checkout, commit);
        },
      };
      return { ...run, req: { ...run.req, readiness } };
    },
  },
];

async function lateWrite(rig: LineRig, c: Case): Promise<void> {
  const { startRun } = await api();
  const { req, provisioned, asked } = await c.request(rig);
  const standIn = new Error(c.write === 'readiness' ? 'stand-in: the readiness scan failed' : `stand-in: the Vault cannot be written (${c.write})`);
  const reached = { value: false };
  const seen: string[] = [];
  let thrown: unknown = null;
  let outcome: Awaited<ReturnType<typeof startRun>> | null = null;
  // Whether the base was on disk when the write failed: a case whose write fails before it is never late in admission (codex-7, gemini-4).
  const baseAtFault = { value: false };
  const atFault = async (): Promise<void> => {
    reached.value = true;
    baseAtFault.value = !(await gone(join(runDirOf(rig, rig.runId), 'base')));
  };
  try {
    const scanFails = async (): Promise<never> => {
      await atFault();
      throw standIn;
    };
    const faulted = c.write === 'readiness' ? { ...req, readiness: { ceilingAt: scanFails } } : withVault(req, failing(req.components.vault, c.write, standIn, atFault, seen));
    outcome = await startRun(faulted);
  } catch (error) {
    thrown = error;
  }
  if (!reached.value) throw new Error(`R109: admission never made the write ${c.write}, so its failure was not tried: ${JSON.stringify(outcome).slice(0, 600)}`);
  if (!baseAtFault.value) throw new Error(`R109: the run's base was not on disk when ${c.write} failed, so no failure late in admission was tried`);
  for (const write of c.after ?? []) {
    if (!seen.includes(write)) throw new Error(`R109: admission did not write ${write} before ${c.write} failed, so the case is not the one it names`);
  }
  if (outcome !== null) throw new Error(`I5: a run whose ${c.write} failed came to ${JSON.stringify(outcome).slice(0, 600)}, not the Vault's error`);
  // The removal succeeded, so the error is the Vault's own, not one in its place (D-R109-03).
  if (thrown !== standIn) throw new Error(`I5: a run whose ${c.write} failed threw ${thrown instanceof Error ? thrown.message : String(thrown)}, not the Vault's own error`);
  if (provisioned() !== 0 || asked() !== 0) throw new Error(`I5: a run whose ${c.write} failed provisioned ${String(provisioned())} sandboxes and handed ${String(asked())} tasks to a driver`);
  if (await hasState(rig)) throw new Error(`I5: a run whose ${c.write} failed left run state behind`);
  if (!(await gone(runDirOf(rig, rig.runId)))) throw new Error(`I5: a run whose ${c.write} failed left its base on disk`);
  // Nor a copy moved aside and kept (gemini-5).
  const aside = await readdir(join(rig.workspaces.root, '.discarded')).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  });
  if (aside.length > 0) throw new Error(`I5: a run whose ${c.write} failed left ${aside.join(', ')} under .discarded/`);
}

export const ADMISSION_LEAVES_NO_BASE_WHEN_A_VAULT_WRITE_THROWS: LocalAssertion = runtime({
  id: 'I5.admission-leaves-no-base-when-a-vault-write-throws',
  title:
    "a Vault write admission makes after taking the run's base and before writing its admission record — marking the candidate expired or admitted, recording a narrowing, the intent, a rubric, or the record itself — or the readiness scan, that throws leaves its own error, no base and no run directory in the workspace store, no run state, no sandbox provisioned and no task handed to a driver, where before the base was left on disk (R109, #431)",
  timeoutMs: 180_000,
  run: async () => {
    for (const [i, c] of CASES.entries()) await withLine(`r109-${String(i)}-${c.write}-`, (rig) => lateWrite(rig, c));
  },
});

/**
 * Holds `dir` so that it can be neither renamed nor removed, as a file held
 * open on Windows holds it, until the returned function lets it go. On
 * Windows a process whose working directory it is holds it; elsewhere a
 * directory with no write permission cannot be moved, nor anything in it
 * removed. Root ignores the permission, so there is no fault to make and
 * the assertion refuses to pass without one.
 */
async function hold(dir: string): Promise<() => Promise<void>> {
  if (process.platform === 'win32') {
    // The holder takes the directory as its working directory while it starts, after its spawn is reported, so it says
    // when its own code runs, and the hold is then shown in force by a move out of the directory's parent, as a discard
    // makes one: an assertion that went on sooner would report a discard never made to fail (seen once, under load).
    const child = spawn(process.execPath, ['-e', "process.stdout.write('held\\n'); setInterval(() => {}, 1000)"], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    const release = async (): Promise<void> => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    };
    const started = await Promise.race([once(child.stdout, 'data').then(() => true), once(child, 'exit').then(() => false)]);
    // Within the store's root, under a name no run id can have; only what a held directory answers counts as held (gemini-4).
    const probe = join(dir, '..', `.held-probe-${basename(dir)}`);
    const held = started && (await rename(dir, probe).then(async () => {
      await rename(probe, dir);
      return false;
    }, (error: unknown) => ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')));
    if (!held) {
      await release();
      throw new Error(`R109: ${dir} could not be held on this host, so no removal can be made to fail here`);
    }
    return async () => {
      // The holder must still be there when it is let go, or the discard may not have been made to fail.
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`R109: the process holding ${dir} ended before it was let go, so the discard may not have been made to fail`);
      await release();
    };
  }
  if (process.getuid?.() === 0) throw new Error('R109: running as root, which a directory without write permission does not hold, so no removal can be made to fail here');
  await chmod(dir, 0o500);
  return () => chmod(dir, 0o700);
}

/** Starts the service over `rig`'s store and stops it: what it removes at start-up, it removes before it listens. */
async function startService(rig: LineRig, req: RunRequest): Promise<string[]> {
  const { createApiServer } = await api();
  const { writeFile } = await import('node:fs/promises');
  const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
  await writeFile(policyFile, '{}');
  const lines: string[] = [];
  const server = createApiServer({ components: req.components, token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles, log: (line) => lines.push(line) });
  await server.listen(0, '127.0.0.1');
  await server.close();
  return lines;
}

/** The refusal admission returned, with the directory it could not remove named beside it. */
async function refusedAndLeft(rig: LineRig): Promise<void> {
  const { admitRun } = await api();
  const { req } = await plain(rig, { approvedCostUsd: null });
  const dir = runDirOf(rig, rig.runId);
  const holding: { release: (() => Promise<void>) | null } = { release: null };
  // The readiness term is read after the base is taken and before the cost check refuses the run.
  const readiness: AdmissionReadiness = {
    ceilingAt: async (checkout, commit) => {
      holding.release = await hold(dir);
      return RIG_READINESS.ceilingAt(checkout, commit);
    },
  };
  try {
    const outcome = await admitRun({ ...req, readiness });
    if (outcome.ok || outcome.reason !== 'cost-unapproved') {
      throw new Error(`I5: an unapproved figure whose discard failed came to ${JSON.stringify(outcome).slice(0, 600)}, not the cost-unapproved refusal admission was returning`);
    }
    const left = outcome.leftBehind;
    if (left?.directory === undefined || resolve(left.directory) !== resolve(dir) || left.retried !== 'at-host-start' || left.reason === '') {
      throw new Error(`I5: a refusal whose discard failed named ${JSON.stringify(left)}, not the run's directory ${dir}, why, and that the service's start-up removes it`);
    }
    if (await gone(dir)) throw new Error('R109: the held directory was removed, so the removal did not fail and nothing was tried');
    if (await hasState(rig)) throw new Error('I5: a refusal whose discard failed left run state behind');
    // The service starts while the directory is still held: its start-up cannot remove it either, and says so, once (gemini-5, codex-4).
    const heldLines = await startService(rig, req);
    const named = heldLines.filter((line) => line.includes(dir));
    if (named.length !== 1 || !/could not be removed \(.+\); tried again when the service next starts$/u.test(named[0] ?? '')) {
      throw new Error(`I5: the service started with ${dir} still held and printed ${JSON.stringify(heldLines)}, not one line naming it, why, and that it is tried again`);
    }
    if (await gone(dir)) throw new Error('R109: the held directory was removed at start-up, so the start-up line was never tried');
  } finally {
    if (holding.release !== null) await holding.release();
  }
  // An admitted run in the same store, whose base the start-up removal must leave.
  const kept = `${rig.runId}-kept` as RunId;
  const admitted = await admitRun({ ...(await plain(rig)).req, runId: kept });
  if (!admitted.ok) throw new Error(`R109 control: a run in the same store was refused: ${JSON.stringify(admitted).slice(0, 600)}`);
  const lines = await startService(rig, req);
  if (!(await gone(dir))) throw new Error(`I5: the service started and the directory a failed discard left is still at ${dir} (${lines.join('; ')})`);
  if (await gone(join(runDirOf(rig, kept), 'base'))) throw new Error("I5: the service's start-up removed an admitted run's base");
}

/** The admission's own error, with the directory it could not remove named beside it; an admission in flight under the same id keeps its base. */
async function thrownAndLeft(rig: LineRig): Promise<void> {
  const { admitRun, RunNotDiscarded } = await api();
  const { req } = await plain(rig);
  const dir = runDirOf(rig, rig.runId);
  const standIn = new Error('stand-in: the Vault cannot be written (recordAdmission)');
  const reached = { value: false };
  const holding: { release: (() => Promise<void>) | null } = { release: null };
  let thrown: unknown = null;
  try {
    await admitRun(withVault(req, failing(req.components.vault, 'recordAdmission', standIn, async () => {
      reached.value = true;
      holding.release = await hold(dir);
    })));
  } catch (error) {
    thrown = error;
  } finally {
    if (holding.release !== null) await holding.release();
  }
  if (!reached.value) throw new Error('R109: admission never wrote its record, so its failure was not tried');
  if (!(thrown instanceof RunNotDiscarded)) throw new Error(`I5: a run whose record failed and whose discard failed threw ${thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown)}, not the admission's error with the directory named`);
  if (thrown.error !== standIn || thrown.cause !== standIn || !thrown.message.startsWith(standIn.message) || !thrown.message.includes(thrown.leftBehind.directory)) {
    throw new Error(`I5: the error "${thrown.message}" does not lead with the Vault's own error and name the directory it left`);
  }
  if (resolve(thrown.leftBehind.directory) !== resolve(dir) || thrown.leftBehind.retried !== 'at-host-start') {
    throw new Error(`I5: the error named ${JSON.stringify(thrown.leftBehind)}, not the run's directory ${dir} for the service's start-up to remove`);
  }
  // A person removes it by hand, and an admission under the same id takes a base of its own, and is held before its record.
  await rm(dir, { recursive: true, force: true });
  let paused: () => void = () => undefined;
  const atRecord = new Promise<void>((done) => { paused = done; });
  let go: () => void = () => undefined;
  const gate = new Promise<void>((done) => { go = done; });
  const inner = req.components.vault;
  const held = new Proxy(inner, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      if (key !== 'recordAdmission') return (value as (...a: unknown[]) => unknown).bind(target);
      return async (...args: unknown[]) => {
        paused();
        await gate;
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  const inFlight = admitRun(withVault(req, held));
  // An admission that settles before its record never reaches the pause: fail with what it came to, not at the timeout (gemini-4).
  const early = await Promise.race([atRecord.then(() => null), inFlight.then((settled) => ({ settled }), (error: unknown) => ({ settled: error instanceof Error ? error.message : String(error) }))]);
  if (early !== null) throw new Error(`R109 control: the admission meant to be in flight came to ${JSON.stringify(early.settled).slice(0, 600)} before its record`);
  let lines: string[];
  try {
    lines = await startService(rig, req);
  } finally {
    go();
  }
  const outcome = await inFlight;
  if (!outcome.ok) throw new Error(`I5: the admission in flight while the service started was refused: ${JSON.stringify(outcome).slice(0, 600)} (${lines.join('; ')})`);
  if (await gone(join(dir, 'base'))) throw new Error("I5: the service's start-up removed the base of an admission in flight under the same run id");
}

export const A_FAILED_DISCARD_IS_NAMED_AND_REMOVED_AT_HOST_START: LocalAssertion = runtime({
  id: 'I5.a-failed-discard-is-named-and-removed-at-host-start',
  title:
    "where the removal of a refused or failed admission's directory fails, the caller gets admission's own outcome — the refusal it was returning, or its own error leading the message — with the directory named beside it, never the removal's error in its place; the service's start-up removes that directory, and leaves an admitted run's base and the base of an admission in flight under the same run id (R109, #431)",
  timeoutMs: 120_000,
  run: async () => {
    await withLine('r109-refused-left-', refusedAndLeft);
    await withLine('r109-thrown-left-', thrownAndLeft);
  },
});

export const R109_I5: readonly LocalAssertion[] = [ADMISSION_LEAVES_NO_BASE_WHEN_A_VAULT_WRITE_THROWS, A_FAILED_DISCARD_IS_NAMED_AND_REMOVED_AT_HOST_START];
