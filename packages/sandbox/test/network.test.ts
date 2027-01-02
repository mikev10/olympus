/**
 * A network the daemon refuses over its addresses is asked for again, a
 * bounded number of times, and every other answer is refused at once (#529,
 * R135). The daemon here is a stand-in: the refusal could not be made on
 * purpose (D-R135-01), so its answers are given rather than waited for.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type * as DockerModule from '../src/local/docker.js';
import type { CliResult } from '../src/local/docker.js';
import { NETWORK_ASKINGS, NETWORK_ASKING_PAUSE_MS, createSandboxNetwork } from '../src/local/docker.js';
import { proxyNames, startProxy } from '../src/local/proxy.js';
import { checkRelay, relayNames, startRelay } from '../src/local/relay.js';
import { TEST_BUDGET, TEST_METER, UPSTREAM_ORIGIN } from './upstream.js';

/** The daemon's answer in #529's log, for a network it handed a range another network holds. */
const OVERLAP = (name: string): string =>
  `Error response from daemon: cannot create network 2edc47eeec90 (br-2edc47eeec90): conflicts with network 7b02b50615d0 (br-7b02b50615d0): networks have overlapping IPv4 (asked for ${name})`;

/**
 * A daemon whose answers to `network create` are given per network name, in
 * order; once a name's answers run out it is made. It keeps the networks it
 * made, so what is left behind can be counted, and every call it was asked.
 */
class StandInDaemon {
  readonly calls: string[][] = [];
  readonly networks = new Set<string>();
  /** For each name, the stderr of each refused asking, in order. */
  readonly refusals = new Map<string, string[]>();
  /** Names a refused asking leaves a network under anyway. */
  readonly leaves = new Set<string>();
  /** What `network inspect` shows of an internal network. */
  shown = '[{"Subnet":"192.168.0.0/20"}]|false|isolated';
  /** An answer to `network rm` other than the daemon's own, when set. */
  removal: string | undefined;

  answer(args: readonly string[]): CliResult {
    this.calls.push([...args]);
    const name = args[args.length - 1] ?? '';
    if (args[0] === 'network' && args[1] === 'create') {
      const queued = this.refusals.get(name) ?? [];
      const refusal = queued.shift();
      if (refusal !== undefined) {
        if (this.leaves.has(name)) this.networks.add(name);
        return failed(refusal);
      }
      if (this.networks.has(name)) return failed(`Error response from daemon: network with name ${name} already exists`);
      this.networks.add(name);
      return ok('');
    }
    // A read-back of a network the daemon does not hold is refused as the daemon refuses it, so a read-back
    // of the wrong name, or one made before the network, cannot pass on what `shown` says (gemini-4).
    if (args[0] === 'network' && args[1] === 'inspect') {
      if (!this.networks.has(name)) return failed(`Error response from daemon: network ${name} not found`);
      const format = args[args.indexOf('--format') + 1] ?? '';
      for (const field of ['.IPAM.Config', '.EnableIPv6', 'gateway_mode_ipv4']) {
        if (!format.includes(field)) return failed(`the stand-in reads back no ${field} from the format ${format}`);
      }
      return ok(this.shown);
    }
    if (args[0] === 'network' && args[1] === 'rm') {
      if (this.removal !== undefined) return failed(this.removal);
      if (!this.networks.delete(name)) return failed(`Error response from daemon: network ${name} not found`);
      return ok(name);
    }
    if (args[0] === 'run' || args[0] === 'create') return failed('the stand-in starts no container');
    return ok('');
  }

  /** How many times a network of this name was asked for. */
  askings(name: string): number {
    return this.calls.filter((c) => c[0] === 'network' && c[1] === 'create' && c[c.length - 1] === name).length;
  }

  /** How many times this network was asked to be removed. */
  removals(name: string): number {
    return this.calls.filter((c) => c[0] === 'network' && c[1] === 'rm' && c[c.length - 1] === name).length;
  }
}

function ok(stdout: string): CliResult {
  return { exitCode: 0, stdout, stderr: '', durationMs: 0 };
}

function failed(stderr: string): CliResult {
  return { exitCode: 1, stdout: '', stderr, durationMs: 0 };
}

let daemon = new StandInDaemon();

// The proxy and the relay reach the daemon only through `dockerCli`; here it is the stand-in.
vi.mock('../src/local/docker.js', async (importOriginal) => {
  const original = await importOriginal<typeof DockerModule>();
  return {
    ...original,
    dockerCli: (_executable: string, args: string[]): Promise<CliResult> => Promise.resolve(daemon.answer(args)),
  };
});

/** A `run` as the proxy and the relay make one: any exit but 0 is thrown, with the daemon's words. */
function runOn(standIn: StandInDaemon): (args: string[]) => Promise<string> {
  return (args) => {
    const result = standIn.answer(args);
    if (result.exitCode !== 0) return Promise.reject(new Error(`docker ${args[0] ?? ''} exited ${String(result.exitCode)}: ${result.stderr.trim()}`));
    return Promise.resolve(result.stdout.trim());
  };
}

/** A pause that takes no time and remembers each wait it was asked for. */
function pauses(): { readonly waited: number[]; readonly pause: (ms: number) => Promise<void> } {
  const waited: number[] = [];
  return {
    waited,
    pause: (ms) => {
      waited.push(ms);
      return Promise.resolve();
    },
  };
}

const OPTIONS = { executable: 'docker', image: 'egress-proxy:test', timeoutMs: 1000, labels: ['--label', 'sandbox.test=network'] } as const;

beforeEach(() => {
  daemon = new StandInDaemon();
});

describe('a network the daemon refuses over its addresses is asked for again (#529)', () => {
  test('refused once and made on the second asking, it is made, and is listed as made once', async () => {
    for (const kind of ['internal', 'outbound'] as const) {
      daemon = new StandInDaemon();
      daemon.refusals.set('n', [OVERLAP('n')]);
      const created: string[] = [];
      const { waited, pause } = pauses();
      await createSandboxNetwork(runOn(daemon), 'n', created, [], { kind, pause });
      expect(created, kind).toStrictEqual(['n']);
      expect(daemon.askings('n'), kind).toBe(2);
      expect(waited, kind).toStrictEqual([NETWORK_ASKING_PAUSE_MS]);
      expect([...daemon.networks], kind).toStrictEqual(['n']);
    }
    // The bound and the pause are numbers the unit chose, checked as numbers, so neither can drop to nothing unseen (codex-5).
    expect(NETWORK_ASKINGS).toBe(3);
    expect(NETWORK_ASKING_PAUSE_MS).toBe(1000);
  });

  test('the pause between askings holds the process open, so a one-shot caller is not ended mid-pause (gemini-2)', async () => {
    daemon.refusals.set('n', [OVERLAP('n')]);
    const timers = (): number => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
    const before = timers();
    const seen = { removed: false };
    const run = runOn(daemon);
    const watched = (args: string[]): Promise<string> => {
      if (args[1] === 'rm') seen.removed = true;
      return run(args);
    };
    const started = performance.now();
    const made = createSandboxNetwork(watched, 'n', [], []);
    while (!seen.removed) await new Promise((resolve) => setImmediate(resolve));
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    const during = timers();
    await made;
    // The real pause: a timer that keeps the event loop alive, for about the second it says.
    expect(during).toBe(before + 1);
    expect(performance.now() - started).toBeGreaterThanOrEqual(NETWORK_ASKING_PAUSE_MS - 50);
  }, 10_000);

  test('only an answer that the named network is not there counts as nothing left; another "not found" refuses at once (codex-4)', async () => {
    for (const answer of [
      'Error response from daemon: error while removing network: n: endpoint 4c1e not found',
      'Error response from daemon: network other-network not found',
    ]) {
      daemon = new StandInDaemon();
      daemon.refusals.set('n', [OVERLAP('n')]);
      daemon.removal = answer;
      const refused = createSandboxNetwork(runOn(daemon), 'n', [], [], pauses());
      await expect(refused, answer).rejects.toThrow('could not be removed');
      expect(daemon.askings('n'), answer).toBe(1);
    }
    // The daemon's own answer for a name it does not hold, and the older wording, are nothing left.
    for (const answer of ['Error response from daemon: network n not found', 'Error: No such network: n']) {
      daemon = new StandInDaemon();
      daemon.refusals.set('n', [OVERLAP('n')]);
      daemon.removal = answer;
      const created: string[] = [];
      await createSandboxNetwork(runOn(daemon), 'n', created, [], pauses());
      expect(daemon.askings('n'), answer).toBe(2);
      expect(created, answer).toStrictEqual(['n']);
    }
  });

  test('what a refused asking left under the name is removed before the next asking', async () => {
    daemon.refusals.set('n', [OVERLAP('n')]);
    daemon.leaves.add('n');
    const created: string[] = [];
    await createSandboxNetwork(runOn(daemon), 'n', created, [], pauses());
    const asked = daemon.calls.map((c) => c.slice(0, 2).join(' '));
    expect(asked.slice(0, 3)).toStrictEqual(['network create', 'network rm', 'network create']);
    expect(created).toStrictEqual(['n']);
    expect([...daemon.networks]).toStrictEqual(['n']);
  });

  test('refused every time, it is refused after the bound, naming how many askings and the daemon\'s last answer', async () => {
    const answers = Array.from({ length: NETWORK_ASKINGS }, (_, i) => `${OVERLAP('n')} #${String(i + 1)}`);
    daemon.refusals.set('n', [...answers]);
    daemon.leaves.add('n');
    const created: string[] = [];
    const { waited, pause } = pauses();
    const refused = createSandboxNetwork(runOn(daemon), 'n', created, [], { pause });
    await expect(refused).rejects.toThrow(`each of the ${String(NETWORK_ASKINGS)} times it was asked for`);
    await expect(refused).rejects.toThrow(answers[answers.length - 1] ?? '');
    expect(daemon.askings('n')).toBe(NETWORK_ASKINGS);
    expect(waited).toHaveLength(NETWORK_ASKINGS - 1);
    // Nothing is listed as made, and nothing a refused asking left is still there.
    expect(created).toStrictEqual([]);
    expect(daemon.removals('n')).toBe(NETWORK_ASKINGS);
    expect([...daemon.networks]).toStrictEqual([]);
  });

  test('any other answer is refused on the first asking, with one asking made', async () => {
    for (const answer of [
      'Error response from daemon: network with name n already exists',
      'Error response from daemon: all predefined address pools have been fully subnetted',
      'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?',
    ]) {
      daemon = new StandInDaemon();
      daemon.refusals.set('n', [answer, answer]);
      const created: string[] = [];
      const { waited, pause } = pauses();
      await expect(createSandboxNetwork(runOn(daemon), 'n', created, [], { pause }), answer).rejects.toThrow(answer);
      expect(daemon.askings('n'), answer).toBe(1);
      expect(daemon.removals('n'), answer).toBe(0);
      expect(waited, answer).toStrictEqual([]);
      expect(created, answer).toStrictEqual([]);
    }
  });

  test('a removal of what a refused asking left that fails for another reason refuses at once, with both answers', async () => {
    daemon.refusals.set('n', [OVERLAP('n')]);
    daemon.removal = 'Error response from daemon: error while removing network: network n has active endpoints';
    const created: string[] = [];
    const refused = createSandboxNetwork(runOn(daemon), 'n', created, [], pauses());
    await expect(refused).rejects.toThrow('networks have overlapping IPv4');
    await expect(refused).rejects.toThrow('has active endpoints');
    expect(daemon.askings('n')).toBe(1);
    expect(created).toStrictEqual([]);
  });

  test('the read-back still refuses an internal network with a gateway, with IPv6, or without the isolated mode, after a second asking too', async () => {
    for (const shown of [
      '[{"Subnet":"192.168.0.0/20","Gateway":"192.168.0.1"}]|false|isolated',
      '[{"Subnet":"192.168.0.0/20"}]|false|<no value>',
      '[{"Subnet":"192.168.0.0/20"}]|true|isolated',
      // A gateway in any shape is a gateway: one that is not a string is not read as none (gemini-7).
      '[{"Subnet":"192.168.0.0/20","Gateway":3232235521}]|false|isolated',
      '[{"Subnet":"192.168.0.0/20","Gateway":{"ip":"192.168.0.1"}}]|false|isolated',
      '[{"Subnet":"192.168.0.0/20","Gateway":null}]|false|isolated',
    ]) {
      daemon = new StandInDaemon();
      daemon.shown = shown;
      daemon.refusals.set('n', [OVERLAP('n')]);
      const created: string[] = [];
      await expect(createSandboxNetwork(runOn(daemon), 'n', created, [], pauses()), shown).rejects.toThrow(/with the host on it/u);
      // Read back on the network that was made, which is left listed for the caller's cleanup.
      expect(created, shown).toStrictEqual(['n']);
      expect(daemon.askings('n'), shown).toBe(2);
    }
  });

  test('an outbound network is an ordinary bridge and is not read back; an internal one is internal, isolated, and read back', async () => {
    await createSandboxNetwork(runOn(daemon), 'out', [], ['--label', 'x=y'], { kind: 'outbound', pause: pauses().pause });
    await createSandboxNetwork(runOn(daemon), 'in', [], ['--label', 'x=y'], { pause: pauses().pause });
    expect(daemon.calls).toStrictEqual([
      ['network', 'create', '--driver', 'bridge', '--label', 'x=y', 'out'],
      ['network', 'create', '--internal', '--driver', 'bridge', '--opt', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', '--label', 'x=y', 'in'],
      expect.arrayContaining(['network', 'inspect', 'in']),
    ]);
  });
});

describe("the proxy's and the relay's outbound networks follow the same rule", () => {
  // The stand-in starts no container, so a start that got past both networks ends on the container's refusal, not a network's.
  test('the proxy asks again for an outbound network refused over its addresses, and its teardown removes each network once', async () => {
    const names = proxyNames('p');
    daemon.refusals.set(names.outbound, [OVERLAP(names.outbound)]);
    await expect(startProxy('p', ['example.com'], OPTIONS)).rejects.toThrow('the stand-in starts no container');
    expect(daemon.askings(names.internal)).toBe(1);
    expect(daemon.askings(names.outbound)).toBe(2);
    expect(daemon.removals(names.internal)).toBe(1);
    // One removal after the refused asking, which found nothing, and one by the teardown.
    expect(daemon.removals(names.outbound)).toBe(2);
    expect([...daemon.networks]).toStrictEqual([]);
  });

  test('the relay that makes its own networks asks again for an outbound network refused over its addresses, and its teardown removes each once', async () => {
    const names = relayNames('r');
    daemon.refusals.set(names.outbound, [OVERLAP(names.outbound)]);
    const plan = checkRelay(
      { upstream: UPSTREAM_ORIGIN, paths: ['/v1/messages'], header: 'x-api-key', scheme: 'raw', credential: 'model', urlVariable: 'MODEL_BASE_URL', budget: TEST_BUDGET, meter: TEST_METER, serverTools: [] },
      new Set(['model']),
      new Set(),
    );
    await expect(startRelay('r', plan, 'not-a-secret', undefined, undefined, OPTIONS)).rejects.toThrow('the stand-in starts no container');
    expect(daemon.askings(names.internal)).toBe(1);
    expect(daemon.askings(names.outbound)).toBe(2);
    expect(daemon.removals(names.internal)).toBe(1);
    expect(daemon.removals(names.outbound)).toBe(2);
    expect([...daemon.networks]).toStrictEqual([]);
  });

  test('the proxy asks again for an internal network refused over its addresses, and reads back the one that was made (gemini-4)', async () => {
    const names = proxyNames('i');
    daemon.refusals.set(names.internal, [OVERLAP(names.internal)]);
    await expect(startProxy('i', ['example.com'], OPTIONS)).rejects.toThrow('the stand-in starts no container');
    expect(daemon.askings(names.internal)).toBe(2);
    expect(daemon.askings(names.outbound)).toBe(1);
    expect(daemon.calls.filter((c) => c[1] === 'inspect' && c[c.length - 1] === names.internal)).toHaveLength(1);
    expect([...daemon.networks]).toStrictEqual([]);
  }, 10_000);

  test('an outbound network refused every time refuses the proxy after the bound, naming the count and the last answer', async () => {
    const names = proxyNames('q');
    daemon.refusals.set(names.outbound, Array.from({ length: NETWORK_ASKINGS }, () => OVERLAP(names.outbound)));
    await expect(startProxy('q', ['example.com'], OPTIONS)).rejects.toThrow(`each of the ${String(NETWORK_ASKINGS)} times it was asked for; its last answer: docker network exited 1: ${OVERLAP(names.outbound)}`);
    expect(daemon.askings(names.outbound)).toBe(NETWORK_ASKINGS);
    expect([...daemon.networks]).toStrictEqual([]);
  }, 10_000);
});
