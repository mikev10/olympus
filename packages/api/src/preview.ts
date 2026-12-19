/**
 * A person's read-only view of a run's change, at a gate (R32).
 *
 * When a run waits for an approval no sandbox of it is running, so the
 * runtime starts one for the view, in the shape of a check's: the accepted
 * tree mounted read-only and nothing else, no network, the profile's limits.
 * It starts the command the run's admitted policy names, and a client the
 * provider keeps out of the product's reach reads one port of its loopback.
 *
 * What a person sees is for their judgement alone. Nothing here writes
 * evidence, run state, or an approval, and nothing read is kept (I2, I7). The
 * opening, the closing, and every refusal are in the enforcement record, and
 * the opening is there before anything can be read (I5).
 */
import { randomUUID } from 'node:crypto';
import type { Policy, PreviewGrant, RunId, RunState } from '@olympus-ai/core';
import type { SandboxHandle, SandboxView, ViewAnswer, ViewRead } from '@olympus-ai/sandbox';
import type { EvidenceBundle, PreviewCloseReason, PreviewRefusalReason } from '@olympus-ai/vault';
import { recordDecision } from './decisions.js';
import type { BuiltGraph } from './graph.js';
import { installedIntact } from './install.js';
import { latestPassed, verifiedTreeSandbox } from './line.js';
import { readAdmission, runStanding } from './run.js';
import { checkImageOf } from './verification.js';
import { basePath, diffDigest, inDependencyTree, treeDigest, treePath, wholeDiff, type WorkspaceStore } from './workspace.js';

/** The answer headers a view hands on from the sandbox's server; every other is dropped, named here or not (D-R32-04). */
const CARRIED = ['content-type', 'content-encoding'] as const;

/** A host and port a browser could have reached this service by, and nothing a policy would read as more than one source. */
const HOST = /^[a-z0-9.-]+(?::[0-9]{1,5})?$/iu;

/**
 * On every answer through a view. `sandbox` with no allowance gives the page
 * an origin of its own and runs none of its scripts. `default-src` holds what
 * the page makes a browser fetch to the view it came from: a page that names
 * an image on another host would otherwise send that host what it likes, and
 * one that names another path here would ask this service for it as the person
 * judging the change. With no host to name, the page fetches nothing.
 */
function inert(host: string | undefined, root: string): Record<string, string> {
  const own = host !== undefined && HOST.test(host) ? `http://${host}${root} ` : '';
  return {
    'content-security-policy': `sandbox; default-src ${own}data: 'unsafe-inline'`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  };
}

/**
 * The headers one answer carries: what is carried from the server's, and the
 * three that make it inert. Nothing else the server sent. `host` is the one
 * the request named, and `root` the view's own path.
 */
export function answerHeaders(sent: Readonly<Record<string, string>>, host: string | undefined, root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of CARRIED) {
    const value = Object.hasOwn(sent, name) ? sent[name] : undefined;
    // A value an HTTP header cannot hold as written is left out rather than failing the answer.
    if (value !== undefined && /^[\t\x20-\x7e]+$/u.test(value)) out[name] = value;
  }
  return { ...out, ...inert(host, root) };
}

export interface PreviewOpened {
  readonly ok: true;
  readonly preview: string;
  readonly port: number;
  readonly diffSha256: string;
  /** The longest the view can stay open, as an ISO time. It may close sooner. */
  readonly closesBy: string;
}

export interface PreviewRefused {
  readonly ok: false;
  readonly reason: PreviewRefusalReason;
  readonly startExitCode: number | null;
  readonly message: string;
}

/** How an ended view left its sandbox: gone, or still there, and then no closing is recorded and the service goes on trying. */
export type PreviewEnd = 'none' | 'closed' | 'left';

/** How long after a sandbox could not be removed it is tried again. */
const RETRY_MS = 30_000;

/** A read of a view that is not there to be read: none is open, or it ended while the read waited. */
export class PreviewClosed extends Error {
  override readonly name = 'PreviewClosed';
}

/** One run's view, from the first step of opening it until its closing is recorded. */
interface Entry {
  readonly id: string;
  readonly runId: RunId;
  /** Where the run stood when the view was asked for; every record of the view names it. */
  station: RunState['station'] | null;
  /** Why it is to end, once anything has said so; the first reason is the one recorded. */
  stopped: PreviewCloseReason | null;
  handle: SandboxHandle | null;
  /** Set once the opening is in the record, and from then a read may be forwarded. */
  view: SandboxView | null;
  reads: number;
  timer: NodeJS.Timeout | null;
  /** Settles when the open has returned or thrown, and whatever it started is gone if it came to nothing. */
  opening: Promise<unknown>;
  destroying: Promise<boolean> | null;
  finishing: Promise<boolean> | null;
}

export interface PreviewsOptions {
  readonly components: BuiltGraph;
  /** Who the token is, as approvals record it. */
  readonly principal: string;
  readonly log?: ((line: string) => void) | undefined;
}

/** Why the accepted tree is not what its bundle names, or null when it is (I3). */
async function treeChange(workspaces: WorkspaceStore, runId: RunId, bundle: EvidenceBundle): Promise<string | null> {
  const base = basePath(workspaces, runId);
  const tree = treePath(workspaces, runId, bundle.diffSha256);
  try {
    if ((await treeDigest(base)) !== bundle.baseTreeSha256) return 'the base it was built from has changed';
    const diff = (await wholeDiff(base, tree)).filter((entry) => !inDependencyTree(entry.path));
    if (diffDigest(diff) !== bundle.diffSha256) return 'it is not the base with the accepted change';
    if (!(await installedIntact(tree, bundle.install))) return 'its dependencies are not the ones the runtime installed';
    return null;
  } catch (error) {
    return `it could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Every view this service holds, one a run. */
export class Previews {
  readonly #options: PreviewsOptions;
  readonly #entries = new Map<RunId, Entry>();
  #stopping = false;

  constructor(options: PreviewsOptions) {
    this.#options = options;
  }

  /**
   * Opens the run's one view, or refuses. The place is taken before anything
   * is read, so a gate decided from then on finds the opening and stops it
   * (D-R32-08). `driving` is whether this service is driving the run now.
   */
  async open(runId: RunId, driving: () => boolean): Promise<PreviewOpened | PreviewRefused> {
    if (this.#entries.has(runId)) {
      const state = await this.#options.components.vault.readRunState(runId);
      return this.#refuse(runId, state.station, 'already-open', 'the run has a view open; a run has one at a time');
    }
    const entry: Entry = {
      id: randomUUID(), runId, station: null, stopped: this.#stopping ? 'server-stopped' : null, handle: null, view: null, reads: 0, timer: null,
      opening: Promise.resolve(), destroying: null, finishing: null,
    };
    this.#entries.set(runId, entry);
    const opening = (async () => {
      try {
        const result = await this.#start(entry, driving);
        if (!result.ok) await this.#drop(entry);
        return result;
      } catch (error) {
        await this.#drop(entry);
        throw error;
      }
    })();
    entry.opening = opening.then(() => undefined, () => undefined);
    return opening;
  }

  async #start(entry: Entry, driving: () => boolean): Promise<PreviewOpened | PreviewRefused> {
    const { components, principal } = this.#options;
    const { vault, sandbox, workspaces } = components;
    const { runId } = entry;
    const { state, standing } = await runStanding(vault, workspaces, runId);
    entry.station = state.station;
    const refuse = (reason: PreviewRefusalReason, message: string, startExitCode: number | null = null): Promise<PreviewRefused> =>
      this.#refuse(runId, state.station, reason, message, startExitCode);
    const stopped = (): Promise<PreviewRefused> => refuse('stopped', 'the gate was decided, the view closed, or the service stopped before the view was open');

    const { policy }: { policy: Policy } = await readAdmission(vault, state);
    const grant: PreviewGrant | null = policy.preview;
    if (grant === null) return refuse('not-granted', 'the policy this run was admitted with grants no view: it sets no `preview`');
    if (sandbox.openView === undefined) return refuse('unavailable', `the ${sandbox.id} sandbox provider cannot open a view`);
    if (driving() || standing.standing !== 'awaiting-approval') return refuse('not-awaiting-approval', 'the run is at no gate; a view is for a person deciding one');
    const bundle = await latestPassed(vault, state);
    if (bundle === null) return refuse('nothing-accepted', 'no task of the run has passed, so there is no accepted change to view');
    const changed = await treeChange(workspaces, runId, bundle);
    if (changed !== null) return refuse('tree-changed', `the accepted tree is not what its evidence names: ${changed}`);

    const opensAt = Date.now();
    const tree = treePath(workspaces, runId, bundle.diffSha256);
    const stackImage = await checkImageOf(basePath(workspaces, runId));
    if (entry.stopped !== null) return stopped();
    let startExitCode: number | null = null;
    let view: SandboxView;
    try {
      // Set as it resolves, so a stop that arrives while the sandbox starts is seen on the next line and not missed.
      entry.handle = await sandbox.provision(verifiedTreeSandbox({ components }, tree, grant.maxOpenMs, stackImage));
      if (this.#isStopped(entry)) return await stopped();
      const start = await sandbox.exec(entry.handle, [...grant.serve], { detach: true });
      startExitCode = start.exitCode;
      const opened = start.exitCode === 0
        ? await sandbox.openView(entry.handle, { port: grant.port, readyWithinMs: grant.readyWithinMs })
        : { ready: false as const };
      if (this.#isStopped(entry)) return await stopped();
      if (!opened.ready) {
        await this.#destroy(entry);
        return await refuse('never-listened', `nothing accepted a connection on port ${String(grant.port)} within ${String(grant.readyWithinMs)}ms; starting the command exited ${String(start.exitCode)}`, start.exitCode);
      }
      view = opened.view;
    } catch (error) {
      if (this.#isStopped(entry)) return stopped();
      return refuse('sandbox-failed', `the view's sandbox did not start: ${error instanceof Error ? error.message : String(error)}`, startExitCode);
    }

    // Before the view is anywhere a read can find it. A write that fails throws, and the sandbox goes with it (I5).
    await recordDecision(this.#site(entry), { cause: 'preview-opened', decidedBy: 'preview', preview: entry.id, principal, port: grant.port, diffSha256: bundle.diffSha256 });
    entry.view = view;
    const closesBy = opensAt + grant.maxOpenMs;
    entry.timer = setTimeout(() => { void this.end(runId, 'time-limit'); }, Math.max(0, closesBy - Date.now()));
    entry.timer.unref();
    // Its sandbox or its client ending first. The provider's clock starts after `opensAt`, so a time limit is never read as this.
    void view.ended.then(() => this.end(runId, Date.now() >= closesBy ? 'time-limit' : 'sandbox-stopped'));
    if (this.#isStopped(entry)) {
      await this.#finish(entry);
      return { ok: false, reason: 'stopped', startExitCode, message: 'the view was closed as it opened' };
    }
    return { ok: true, preview: entry.id, port: grant.port, diffSha256: bundle.diffSha256, closesBy: new Date(closesBy).toISOString() };
  }

  /** Forwards one read through the run's open view. */
  async read(runId: RunId, asked: ViewRead): Promise<ViewAnswer> {
    const entry = this.#entries.get(runId);
    if (entry?.view == null || entry.stopped !== null) throw new PreviewClosed(`run ${runId} has no view open`);
    let answer: ViewAnswer;
    try {
      answer = await entry.view.read(asked);
    } catch (error) {
      // What ended the view is told by its closing; a read it took with it is refused as one that came after.
      if (this.#isStopped(entry) || (await settledNow(entry.view.ended))) throw new PreviewClosed(`run ${runId}'s view closed before the read was answered`);
      throw error;
    }
    // The gate may have been decided, or the view closed, while the sandbox answered. What it said then is not handed on.
    if (this.#isStopped(entry)) throw new PreviewClosed(`run ${runId}'s view closed before the read was answered`);
    if (answer.kind !== 'no-response') entry.reads += 1;
    return answer;
  }

  /**
   * Ends the run's view for `reason`, if it has one, and returns once its
   * sandbox is gone and its closing recorded. An open still under way is
   * stopped, and waited for. Never throws: a decision already made is not
   * undone by a view that would not close. From the first call no read is
   * answered. A sandbox that could not be removed is `left`: the failure is
   * logged, the record holds an opening that nothing closed, the run's place
   * stays taken, and the removal is tried again until it is done.
   */
  async end(runId: RunId, reason: PreviewCloseReason): Promise<PreviewEnd> {
    const entry = this.#entries.get(runId);
    if (entry === undefined) return 'none';
    entry.stopped ??= reason;
    if (entry.view === null) {
      // Opening: what it started is destroyed, so what it waits on fails at once, and it returns refused.
      await this.#destroy(entry);
      await entry.opening;
      // It may have been past its last look at `stopped` when this was set, and so have opened and closed.
    }
    const gone = this.#entries.get(runId) !== entry || (await (entry.view === null ? this.#drop(entry) : this.#finish(entry)));
    return gone ? 'closed' : 'left';
  }

  /** Ends every view, for the service's stop; none can be opened after. */
  async endAll(): Promise<void> {
    this.#stopping = true;
    await Promise.all([...this.#entries.keys()].map((runId) => this.end(runId, 'server-stopped')));
  }

  #isStopped(entry: Entry): boolean {
    return entry.stopped !== null;
  }

  #site(entry: Pick<Entry, 'runId' | 'station'>): Parameters<typeof recordDecision>[0] {
    return { vault: this.#options.components.vault, runId: entry.runId, taskId: null, station: entry.station };
  }

  async #refuse(runId: RunId, station: RunState['station'], reason: PreviewRefusalReason, message: string, startExitCode: number | null = null): Promise<PreviewRefused> {
    await recordDecision(this.#site({ runId, station }), { cause: 'preview-refused', decidedBy: 'preview', principal: this.#options.principal, reason, startExitCode });
    return { ok: false, reason, startExitCode, message };
  }

  #log(entry: Entry, what: string, error: unknown): void {
    this.#options.log?.(`run ${entry.runId}: ${what}: ${(error instanceof Error ? error.message : String(error)).replace(/[\r\n]+/gu, ' ')}`);
  }

  /** Destroys the entry's sandbox and its client with it, and says whether they are gone. One that failed can be asked again. Never throws. */
  async #destroy(entry: Entry): Promise<boolean> {
    const { handle } = entry;
    if (handle === null) return true;
    entry.destroying ??= this.#options.components.sandbox.destroy(handle).then(() => true, (error: unknown) => {
      this.#log(entry, "the view's sandbox could not be destroyed", error);
      entry.destroying = null;
      this.#retry(entry);
      return false;
    });
    return entry.destroying;
  }

  /** Tries again later to end a view whose sandbox is still there. A service that is stopping has no later: its containers are the next start's sweep. */
  #retry(entry: Entry): void {
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (this.#stopping) return;
    entry.timer = setTimeout(() => { void this.end(entry.runId, 'requested'); }, RETRY_MS);
    entry.timer.unref();
  }

  /** An open that came to nothing: what it started goes, and then the run's place is free. */
  async #drop(entry: Entry): Promise<boolean> {
    if (!(await this.#destroy(entry))) return false;
    if (this.#entries.get(entry.runId) === entry) this.#entries.delete(entry.runId);
    return true;
  }

  /** Closes an opened view, once: its sandbox goes, then its closing is recorded, then the run may open another. While the sandbox is there, neither. */
  #finish(entry: Entry): Promise<boolean> {
    entry.finishing ??= (async () => {
      if (entry.timer !== null) clearTimeout(entry.timer);
      if (!(await this.#destroy(entry))) {
        entry.finishing = null;
        return false;
      }
      try {
        await recordDecision(this.#site(entry), { cause: 'preview-closed', decidedBy: 'preview', preview: entry.id, reason: entry.stopped ?? 'requested', reads: entry.reads });
      } catch (error) {
        this.#log(entry, "the view's closing could not be recorded", error);
      }
      this.#entries.delete(entry.runId);
      return true;
    })();
    return entry.finishing;
  }
}

/** Whether `promise` has already resolved. */
async function settledNow(promise: Promise<unknown>): Promise<boolean> {
  const pending = Symbol('pending');
  return (await Promise.race([promise, Promise.resolve(pending)])) !== pending;
}
