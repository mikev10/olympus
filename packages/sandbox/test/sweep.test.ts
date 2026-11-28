/**
 * What a killed run leaves behind is found by its ownership label and removed
 * only once it is safely dead (#260).
 *
 * One daemon is shared by every session on the machine, so each case here
 * sweeps under a label key of its own: a sweep of the real key with no age to
 * wait for would remove what a neighbour's run stopped a moment ago. The real
 * key is swept once, at its real age, to show the two are wired together.
 *
 * These need Docker and call no model. They are not skipped on a host
 * without it: a suite that skipped itself would report green having checked
 * nothing.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, test } from 'vitest';
import { LocalDockerProvider, OWNER_LABEL_KEY, OWNER_LABEL_VALUE, SWEEP_STALE_MS, SandboxRefusal, sweepLeftovers } from '../src/index.js';
import { deadSince, sweepLabelled } from '../src/local/sweep.js';
import { TEST_IMAGE } from './image.js';

const run = promisify(execFile);
const docker = async (...args: string[]): Promise<string> => (await run('docker', args)).stdout.trim();

const HOUR_MS = 60 * 60 * 1000;
const containers: string[] = [];
const networks: string[] = [];
const scratch: string[] = [];

afterAll(async () => {
  for (const name of containers) await docker('rm', '--force', '--volumes', name).catch(() => undefined);
  for (const name of networks) await docker('network', 'rm', name).catch(() => undefined);
  for (const dir of scratch) await rm(dir, { recursive: true, force: true });
});

/** A label key no other run sweeps. */
function ownKey(): string {
  return `sandbox-sweep-test.k${randomUUID().slice(0, 12)}`;
}

function named(kind: string): string {
  return `sweep-test-${kind}-${randomUUID().slice(0, 12)}`;
}

async function exited(label: string | null, extra: string[] = []): Promise<string> {
  const name = named('exited');
  containers.push(name);
  await docker('run', '--name', name, ...(label === null ? [] : ['--label', `${label}=test`]), ...extra, TEST_IMAGE, 'true');
  return name;
}

async function running(label: string, extra: string[] = []): Promise<string> {
  const name = named('running');
  containers.push(name);
  await docker('run', '--detach', '--init', '--name', name, '--label', `${label}=test`, ...extra, TEST_IMAGE, 'sleep', '300');
  return name;
}

async function neverStarted(label: string): Promise<string> {
  const name = named('created');
  containers.push(name);
  await docker('create', '--name', name, '--label', `${label}=test`, TEST_IMAGE, 'true');
  return name;
}

async function network(label: string | null): Promise<string> {
  const name = named('net');
  networks.push(name);
  await docker('network', 'create', '--internal', ...(label === null ? [] : ['--label', `${label}=test`]), name);
  return name;
}

const containerExists = (name: string): Promise<boolean> => docker('inspect', '--type', 'container', '--format', '{{.Id}}', name).then(() => true, () => false);
const networkExists = (name: string): Promise<boolean> => docker('network', 'inspect', '--format', '{{.Id}}', name).then(() => true, () => false);

describe('the sweep removes only what is labelled and safely dead (#260)', () => {
  test('a labelled exited container is removed; a labelled running one and an unlabelled exited one are left alone', async () => {
    const key = ownKey();
    const dead = await exited(key);
    const live = await running(key);
    const stranger = await exited(null);

    const report = await sweepLabelled(key, { staleMs: 0 });

    expect(report.failed).toEqual([]);
    expect(report.removed.map((o) => o.name)).toEqual([dead]);
    expect(report.kept.map((o) => [o.name, o.why])).toEqual([[live, 'live']]);
    expect(await containerExists(dead)).toBe(false);
    expect(await containerExists(live)).toBe(true);
    expect(await containerExists(stranger)).toBe(true);
    expect((await docker('inspect', '--format', '{{.State.Running}}', live))).toBe('true');
  });

  test('a container that exited a moment ago is left alone: a live run stops its proxy and then reads its log', async () => {
    const key = ownKey();
    const justStopped = await exited(key);
    const justMade = await neverStarted(key);

    const report = await sweepLabelled(key, { staleMs: HOUR_MS });

    expect(report.removed).toEqual([]);
    expect(report.kept.map((o) => [o.name, o.why]).sort()).toEqual([[justMade, 'fresh'], [justStopped, 'fresh']].sort());
    expect(await containerExists(justStopped)).toBe(true);
    expect(await containerExists(justMade)).toBe(true);
  });

  test('a container created and never started is removed once it is stale', async () => {
    const key = ownKey();
    const made = await neverStarted(key);

    const report = await sweepLabelled(key, { staleMs: 0 });

    expect(report.removed.map((o) => o.name)).toEqual([made]);
    expect(await containerExists(made)).toBe(false);
  });

  test('a labelled network with nothing attached is removed; one in use, a fresh one, and an unlabelled one are left alone', async () => {
    const key = ownKey();
    const empty = await network(key);
    const joined = await network(key);
    const heldByStopped = await network(key);
    const stranger = await network(null);
    // Attached by a neighbour the sweep does not own: one running, one stopped.
    const member = await running(ownKey(), ['--network', joined]);
    await exited(null, ['--network', heldByStopped]);

    const report = await sweepLabelled(key, { staleMs: 0 });

    expect(report.failed).toEqual([]);
    expect(report.removed.map((o) => o.name)).toEqual([empty]);
    expect(report.kept.map((o) => [o.name, o.why]).sort()).toEqual([[heldByStopped, 'in-use'], [joined, 'in-use']].sort());
    expect(await networkExists(empty)).toBe(false);
    expect(await networkExists(joined)).toBe(true);
    expect(await networkExists(heldByStopped)).toBe(true);
    expect(await networkExists(stranger)).toBe(true);
    expect(await containerExists(member)).toBe(true);

    const fresh = await network(key);
    const later = await sweepLabelled(key, { staleMs: HOUR_MS });
    expect(later.removed).toEqual([]);
    expect(later.kept.map((o) => [o.name, o.why])).toContainEqual([fresh, 'fresh']);
    expect(await networkExists(fresh)).toBe(true);
  });

  test('a network is removed in the same sweep that removes the dead container holding it', async () => {
    const key = ownKey();
    const net = await network(key);
    const dead = await exited(key, ['--network', net]);

    const report = await sweepLabelled(key, { staleMs: 0 });

    expect(report.failed).toEqual([]);
    expect(report.removed.map((o) => [o.kind, o.name])).toEqual([['container', dead], ['network', net]]);
    expect(await networkExists(net)).toBe(false);
  });

  test('an age that is not a count of milliseconds is refused before anything is listed', async () => {
    for (const staleMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(sweepLabelled(ownKey(), { staleMs }), String(staleMs)).rejects.toThrow(/staleMs/);
    }
  });
});

describe('how long a container has been dead is read, never assumed (#260)', () => {
  const CREATED = '2026-11-28T10:00:00.000000000Z';
  const FINISHED = '2026-11-28T11:00:00.123456789Z';
  // What Docker writes for a time that never happened.
  const NEVER = '0001-01-01T00:00:00Z';

  test('a container that ran is as old as its end', () => {
    expect(deadSince('exited', CREATED, FINISHED)).toBe(Date.parse(FINISHED));
    expect(deadSince('dead', CREATED, FINISHED)).toBe(Date.parse(FINISHED));
  });

  test('a container that never started is as old as its creation', () => {
    expect(deadSince('created', CREATED, NEVER)).toBe(Date.parse(CREATED));
  });

  test('a container that ran and has no finish time that reads has no age, however old its creation', () => {
    // Codex-5: its creation time stood in for the missing end, so an old container with an unknown end was removed.
    for (const status of ['exited', 'dead']) {
      for (const finished of [NEVER, '', 'not a time']) {
        expect(deadSince(status, CREATED, finished), `${status} ${JSON.stringify(finished)}`).toBeNull();
      }
    }
  });

  test('a container whose creation time does not read has no age', () => {
    for (const status of ['created', 'exited', 'dead']) expect(deadSince(status, 'not a time', FINISHED), status).toBeNull();
  });
});

describe('the provider labels what it creates, asked or not (#260)', () => {
  test('every container and network of a provision carries the ownership label, and the sweep at its real age leaves them', async () => {
    const base = await mkdtemp(join(tmpdir(), 'sweep-test-'));
    scratch.push(base);
    const provider = await LocalDockerProvider.create({ vaultPaths: [] });
    const handle = await provider.provision({
      image: TEST_IMAGE,
      mounts: { workspace: { source: base, target: '/workspace', mode: 'rw' }, others: [] },
      egress: { mode: 'allowlist', allow: ['example.com'] },
      limits: { cpus: 0.5, memoryMb: 256, pids: 64, wallClockMs: 60_000 },
      user: { uid: 0, gid: 0 },
    });
    try {
      const controls = provider.appliedControls(handle);
      if (controls.egress.mode !== 'allowlist') throw new Error('expected an allowlist sandbox');
      const proxy = controls.egress.proxy;
      for (const name of [controls.containerId, proxy.name]) {
        expect(await docker('inspect', '--type', 'container', '--format', `{{index .Config.Labels "${OWNER_LABEL_KEY}"}}`, name), name).toBe(OWNER_LABEL_VALUE);
      }
      for (const name of [proxy.internalNetwork, proxy.outboundNetwork]) {
        expect(await docker('network', 'inspect', '--format', `{{index .Labels "${OWNER_LABEL_KEY}"}}`, name), name).toBe(OWNER_LABEL_VALUE);
      }

      const report = await sweepLeftovers();
      expect(SWEEP_STALE_MS).toBe(30 * 60 * 1000);
      const mine = [controls.containerId, proxy.name];
      expect(report.removed.filter((o) => mine.includes(o.id) || mine.includes(o.name))).toEqual([]);
      expect(report.kept.filter((o) => o.name === proxy.internalNetwork || o.name === proxy.outboundNetwork).map((o) => o.why)).toEqual(['in-use', 'in-use']);
      expect(await docker('inspect', '--format', '{{.State.Running}}', controls.containerId)).toBe('true');
    } finally {
      await provider.destroy(handle);
    }
  });

  test('a caller may not name the ownership label itself', async () => {
    const refusal = await LocalDockerProvider.create({ vaultPaths: [], labels: { [OWNER_LABEL_KEY]: 'someone-else' } }).then(() => null, (error: unknown) => error);
    expect(refusal).toBeInstanceOf(SandboxRefusal);
    expect((refusal as SandboxRefusal).layer).toBe('labels');
  });
});
