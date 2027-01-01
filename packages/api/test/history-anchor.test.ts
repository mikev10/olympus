/**
 * R49 on the host's own path: the server, given the anchor the host builds
 * from `FACTORY_HISTORY_ANCHOR`, fires the integrity schedule from its own
 * timers over the filesystem Vault, and two nights leave two lines in the
 * file, the second naming the first as its previous, and a second record
 * whose coverage names the first's date and hash.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LocalDockerProvider } from '@olympus-ai/sandbox';
import { FileHistoryAnchor, LocalVault, type NightlyEntry } from '@olympus-ai/vault';
import { composeHost, createApiServer, loadPolicyFile, type ApiServer } from '../src/index.js';
import { makeWorkspace, removeWorkspace, stubComponents } from './harness.js';

const TOKEN = 'r49-history-anchor-token-0123456789abcdef';
const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'examples');
const DAY_MS = 86_400_000;

const TRIGGERS = `triggers:
  enabled: [human, scheduled]
  entryStation: { human: intake, scheduled: intake }
  taskTemplate: { scheduled: intake-candidate }
  maxAutonomy: { human: 1, scheduled: 0 }
  minAuthorTrust: { human: owner, scheduled: owner }
  narrowBelow: {}
  maxTriggerDepth: 1
  budgetPerWindow: { runs: 20, windowMs: 3600000 }
  schedules: [{ id: integrity, template: nightly-integrity, at: "02:00" }]
  maxDeliveryAgeMs: 3600000
  candidateExpiryMs: 86400000
`;

/** Lets the job's real file I/O run while `setTimeout` is faked: `setImmediate` is not. */
async function until(done: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 20_000; i += 1) {
    if (await done()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`R49: ${what} never happened`);
}

describe('the host takes the nightly baseline from its history anchor (R49)', () => {
  let server: ApiServer | undefined;
  let workspace: string | undefined;
  // The store, the anchor and the policy, kept apart from the workspace and removed with it.
  let side: string | undefined;

  afterEach(async () => {
    vi.useRealTimers();
    await server?.close();
    server = undefined;
    if (workspace !== undefined) await removeWorkspace(workspace);
    workspace = undefined;
    if (side !== undefined) await rm(side, { recursive: true, force: true });
    side = undefined;
    vi.restoreAllMocks();
  });

  test('two nights of the integrity schedule leave two chained lines, and GET /nightly returns the second record naming the first', async () => {
    workspace = await makeWorkspace('r49-host-anchor-');
    side = await mkdtemp(join(tmpdir(), 'r49-host-anchor-side-'));
    const store = join(side, 'store');
    await mkdir(store, { recursive: true });
    const anchorFile = join(side, 'anchor.jsonl');
    await writeFile(anchorFile, '');
    const policyFile = join(side, 'policy.yaml');
    const example = await readFile(join(EXAMPLES, 'policy.yaml'), 'utf8');
    await writeFile(policyFile, example.replace(/^triggers:\n(?: {2}.*\n)+/mu, TRIGGERS));
    expect((await loadPolicyFile(policyFile)).ok).toBe(true);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(Date.parse('2026-11-02T01:59:00Z'));
    const vault = new LocalVault({ store, artifacts: workspace });
    server = createApiServer({
      components: stubComponents(workspace, { vault }), token: TOKEN, principal: 'local',
      policyFile, rolesDirectory: join(EXAMPLES, 'roles'), historyAnchor: new FileHistoryAnchor(anchorFile),
    });
    const url = await server.listen(0, '127.0.0.1');
    const lines = async (): Promise<string[]> => (await readFile(anchorFile, 'utf8')).split('\n').filter((l) => l !== '');
    const fired = async (date: string): Promise<boolean> => (await vault.readTriggerDecisions()).some((d) => d.decision.key === date);

    await vi.advanceTimersByTimeAsync(60_000);
    await until(async () => (await lines()).length === 1 && (await fired('2026-11-02')), 'the first night');
    await vi.advanceTimersByTimeAsync(DAY_MS);
    await until(async () => (await lines()).length === 2 && (await fired('2026-11-03')), 'the second night');
    vi.useRealTimers();

    const [first, second] = (await lines()).map((l) => JSON.parse(l) as { date: string; record: string; previous: string | null });
    expect(first).toMatchObject({ date: '2026-11-02', previous: null });
    expect(second).toMatchObject({ date: '2026-11-03', previous: first?.record });

    const res = await fetch(`${url}/nightly`, { headers: { authorization: `Bearer ${TOKEN}` } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { records?: NightlyEntry[] } | NightlyEntry[];
    const entries = Array.isArray(body) ? body : body.records ?? [];
    const night = entries.find((e) => e.record.date === '2026-11-03');
    expect(night?.sha256).toBe(second?.record);
    expect(night?.record.integrity?.anchor).toEqual({ date: '2026-11-02', record: first?.record });
  });

  test('the host composes its sandbox provider with the anchor among the paths no sandbox may mount', async () => {
    side = await mkdtemp(join(tmpdir(), 'r49-host-anchor-side-'));
    const anchor = join(side, 'anchor.jsonl');
    await writeFile(anchor, '');
    const stopped = new Error('R49: composition stopped at the provider');
    const create = vi.spyOn(LocalDockerProvider, 'create').mockRejectedValue(stopped);
    await expect(composeHost({
      store: join(side, 'store'), repository: join(side, 'repository'), trees: join(side, 'trees'), modelKey: 'never-sent',
      git: { repository: 'o/r', baseBranch: 'main', token: 't' }, historyAnchor: anchor,
      // A host with uids runs sandboxes as its own user; one without must be told, as `init` tells it.
      ...(typeof process.getuid === 'function' ? {} : { containerUser: { uid: 1000, gid: 1000 } }),
    })).rejects.toBe(stopped);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].vaultPaths).toContain(anchor);
  });
});
