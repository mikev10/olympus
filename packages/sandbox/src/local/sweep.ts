/**
 * Removes what a run that never reached its teardown left on the daemon
 * (#260). A process that is killed, or a daemon that restarts under it,
 * leaves containers and networks nothing will ever remove.
 *
 * One daemon is shared by every session on a machine, so the sweep is built
 * around what it must never do:
 *
 * - It finds objects by the ownership label and nothing else. A name prefix
 *   is shared with whoever else chose it, and `docker network prune` removes
 *   every project's idle networks.
 * - It never removes a running container. Removal is `docker rm` without
 *   `--force`, which the daemon itself refuses for one that is running, so a
 *   container that started after it was listed is kept by the daemon and not
 *   by a reading that had gone stale.
 * - It never removes what stopped a moment ago. A live run stops its proxy
 *   and its relay and then reads their logs, which are its egress record, and
 *   it makes a network before the container that joins it. Everything is
 *   held to one age, measured on the daemon's own clock.
 * - What it cannot read it leaves. A state, a time, or a membership it could
 *   not establish is a reason to keep an object, never to remove it.
 */
import { dockerCli } from './docker.js';
import { OWNER_LABEL_KEY } from './labels.js';

/** How long an object has been dead before the sweep takes it: thirty minutes, well past any teardown. */
export const SWEEP_STALE_MS = 30 * 60 * 1000;

const COMMAND_TIMEOUT_MS = 60_000;

export interface SweepOptions {
  readonly executable?: string;
  /** How long an object has been dead before it is removed. Defaults to `SWEEP_STALE_MS`. */
  readonly staleMs?: number;
  /** How long each `docker` command may take. */
  readonly timeoutMs?: number;
}

export interface SweptObject {
  readonly kind: 'container' | 'network';
  readonly id: string;
  readonly name: string;
}

/**
 * Why a labelled object was left: `live` is a container that is not stopped,
 * `in-use` a network some container is still on, `fresh` one not yet dead for
 * long enough, and `unreadable` one whose state or age could not be read.
 */
export type KeptReason = 'live' | 'in-use' | 'fresh' | 'unreadable';

export interface SweepReport {
  readonly removed: readonly SweptObject[];
  readonly kept: ReadonlyArray<SweptObject & { readonly why: KeptReason }>;
  /** What should have gone and did not, with what the daemon said. */
  readonly failed: ReadonlyArray<SweptObject & { readonly error: string }>;
}

/** Removes the stale leftovers of every local provider on this daemon, and reports each labelled object it saw. */
export function sweepLeftovers(options: SweepOptions = {}): Promise<SweepReport> {
  return sweepLabelled(OWNER_LABEL_KEY, options);
}

/** A Docker timestamp in milliseconds, or null. Docker writes year 1 for a time that never happened; that is null too. */
function timeOf(text: string): number | null {
  const at = Date.parse(text.trim());
  return Number.isFinite(at) && at > 0 ? at : null;
}

/**
 * Since when a container that is not running has been dead, in milliseconds,
 * or null when that cannot be read. One that was created and never started
 * has no finish time, and is as old as its creation. One that ran is as old
 * as its end, and only as its end: with no finish time that reads, how long
 * it has been stopped is unknown, and its creation time says nothing of it.
 */
export function deadSince(status: string, created: string, finished: string): number | null {
  const madeAt = timeOf(created);
  if (madeAt === null) return null;
  if (status === 'created') return madeAt;
  const endedAt = timeOf(finished);
  return endedAt === null ? null : Math.max(madeAt, endedAt);
}

/** `sweepLeftovers` for any label key. Not exported from the package: its tests sweep under keys of their own. */
export async function sweepLabelled(key: string, options: SweepOptions = {}): Promise<SweepReport> {
  const staleMs = options.staleMs ?? SWEEP_STALE_MS;
  if (!Number.isFinite(staleMs) || staleMs < 0) throw new Error(`staleMs must be a count of milliseconds, zero or more; ${String(staleMs)} is not an age`);
  const executable = options.executable ?? 'docker';
  const cli = (args: string[]) => dockerCli(executable, args, { timeoutMs: options.timeoutMs ?? COMMAND_TIMEOUT_MS });
  const listed = async (args: string[], what: string): Promise<string[]> => {
    const result = await cli(args);
    if (result.exitCode !== 0) throw new Error(`the sweep could not list ${what}: ${result.stderr.trim()}`);
    return result.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  };

  // The daemon's clock, not this host's: every time compared with it below was written by the daemon.
  const [clock = ''] = await listed(['info', '--format', '{{.SystemTime}}'], "the daemon's time");
  const now = timeOf(clock);
  if (now === null) throw new Error(`the sweep could not read the daemon's time from ${JSON.stringify(clock)}, so it can judge no age and removes nothing`);
  const stale = (since: number): boolean => now - since >= staleMs;

  const removed: SweptObject[] = [];
  const kept: Array<SweptObject & { why: KeptReason }> = [];
  const failed: Array<SweptObject & { error: string }> = [];

  // Containers first: a network is free only once the dead containers on it are gone.
  for (const id of await listed(['ps', '--all', '--no-trunc', '--filter', `label=${key}`, '--format', '{{.ID}}'], 'labelled containers')) {
    const shown = await cli(['inspect', '--type', 'container', '--format', '{{.State.Status}}|{{.Created}}|{{.State.FinishedAt}}|{{.Name}}', id]);
    if (shown.exitCode !== 0) continue; // Gone since it was listed: its owner removed it.
    const [status = '', created = '', finished = '', rawName = ''] = shown.stdout.trim().split('|');
    const object: SweptObject = { kind: 'container', id, name: rawName.replace(/^\//u, '') };
    if (status !== 'exited' && status !== 'dead' && status !== 'created') {
      kept.push({ ...object, why: 'live' });
      continue;
    }
    const since = deadSince(status, created, finished);
    if (since === null) {
      kept.push({ ...object, why: 'unreadable' });
      continue;
    }
    if (!stale(since)) {
      kept.push({ ...object, why: 'fresh' });
      continue;
    }
    // No `--force`: the daemon refuses a container that is running by now.
    const gone = await cli(['rm', '--volumes', id]);
    if (gone.exitCode === 0 || /no such container/iu.test(gone.stderr)) {
      removed.push(object);
      continue;
    }
    const again = await cli(['inspect', '--type', 'container', '--format', '{{.State.Status}}', id]);
    const statusNow = again.stdout.trim();
    if (again.exitCode === 0 && statusNow !== 'exited' && statusNow !== 'dead' && statusNow !== 'created') kept.push({ ...object, why: 'live' });
    else failed.push({ ...object, error: gone.stderr.trim() });
  }

  for (const id of await listed(['network', 'ls', '--no-trunc', '--filter', `label=${key}`, '--format', '{{.ID}}'], 'labelled networks')) {
    const shown = await cli(['network', 'inspect', '--format', '{{.Created}}|{{.Name}}', id]);
    if (shown.exitCode !== 0) continue;
    const [created = '', name = ''] = shown.stdout.trim().split('|');
    const object: SweptObject = { kind: 'network', id, name };
    // Any container on it, running or not: a stopped one may be a live run's, a moment from being read and removed.
    const members = await cli(['ps', '--all', '--no-trunc', '--filter', `network=${id}`, '--format', '{{.ID}}']);
    if (members.exitCode !== 0) {
      kept.push({ ...object, why: 'unreadable' });
      continue;
    }
    if (members.stdout.trim() !== '') {
      kept.push({ ...object, why: 'in-use' });
      continue;
    }
    const madeAt = timeOf(created);
    if (madeAt === null) {
      kept.push({ ...object, why: 'unreadable' });
      continue;
    }
    if (!stale(madeAt)) {
      kept.push({ ...object, why: 'fresh' });
      continue;
    }
    // The daemon refuses a network that gained an endpoint since the listing.
    const gone = await cli(['network', 'rm', id]);
    if (gone.exitCode === 0 || /not found|no such network/iu.test(gone.stderr)) removed.push(object);
    else if (/active endpoints|in use/iu.test(gone.stderr)) kept.push({ ...object, why: 'in-use' });
    else failed.push({ ...object, error: gone.stderr.trim() });
  }

  return { removed, kept, failed };
}
