/**
 * What the host composes from its settings, held where a setting could be
 * read and then dropped on the way to the component it is for (R92 review:
 * codex-2, gemini-2). The sandbox and the image need a daemon, so those two
 * are replaced; the integrator is the one `composeHost` builds.
 */
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import { withFakeGitHub } from '@olympus-ai/conformance/fake-github';
import { LocalDockerProvider, StubSandboxProvider } from '@olympus-ai/sandbox';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { composeHost } from '../src/host/compose.js';
import { readHostConfig } from '../src/host/config.js';
import { DEFAULT_COMMIT_IDENTITY } from '../src/index.js';

vi.mock('@olympus-ai/driver-claude-code', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  ensureImage: () => Promise.resolve(`sha256:${'0'.repeat(64)}`),
}));

const TOKEN = 'compose-token';
const HAS_UIDS = typeof process.getuid === 'function';
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'host-compose-'));
  vi.spyOn(LocalDockerProvider, 'create').mockResolvedValue(new StubSandboxProvider() as unknown as LocalDockerProvider);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

/** Who the commit is from that the integrator composed from `extra`'s environment sends, read from its request. */
async function commitFrom(extra: Record<string, string>): Promise<unknown> {
  const base = join(root, 'base');
  const tree = join(root, 'tree');
  await mkdir(base);
  await writeFile(join(base, 'hello.txt'), 'hello');
  await cp(base, tree, { recursive: true });
  await writeFile(join(tree, 'feature.txt'), 'feature');
  return withFakeGitHub(base, { token: TOKEN }, async (github, baseCommit) => {
    const read = readHostConfig({
      FACTORY_API_TOKEN: 'client-token-of-at-least-32-characters', FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: join(root, 'policy.yaml'), FACTORY_ROLES_DIR: join(root, 'roles'), FACTORY_VAULT_STORE: join(root, 'store'),
      FACTORY_REPOSITORY: join(root, 'repository'), FACTORY_TREES: join(root, 'trees'), ANTHROPIC_API_KEY: 'never-sent',
      FACTORY_GIT_REPOSITORY: github.repository, FACTORY_GIT_BASE_BRANCH: github.baseBranch, FACTORY_GIT_TOKEN: TOKEN,
      // A host with uids runs sandboxes as its own user; one without must be told, as `init` tells it.
      ...(HAS_UIDS ? {} : { FACTORY_CONTAINER_UID: '1000', FACTORY_CONTAINER_GID: '1000' }), ...extra,
    }, { uids: HAS_UIDS });
    if (!read.ok) throw new Error(read.problems.join('\n'));
    const { settings } = read;
    const graph = await composeHost({
      store: settings.store, repository: settings.repository, trees: settings.trees, modelKey: settings.modelKey, git: settings.git,
      ...(settings.containerUser === undefined ? {} : { containerUser: settings.containerUser }),
    });
    const sent: Array<{ author: { name: string; email: string }; committer: { name: string; email: string } }> = [];
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).replace('https://api.github.com', github.apiBase);
      if (init?.method === 'POST' && url.endsWith('/git/commits') && typeof init.body === 'string') sent.push(JSON.parse(init.body) as (typeof sent)[number]);
      return real(url, init);
    });
    const { integrator } = graph;
    if (!integrator) throw new Error('the host composed no integrator');
    await integrator.open({
      runId: 'run-composed' as RunId, baseCommit, base, tree, diff: [{ path: 'feature.txt', change: 'added', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [],
    });
    expect(sent).toHaveLength(1);
    return [sent[0]?.author, sent[0]?.committer].map((w) => ({ name: w?.name, email: w?.email }));
  });
}

test('the identity in the host\'s environment is the one on the commit the composed integrator sends', async () => {
  const named = { name: 'Preview Member', email: '12345+member@users.noreply.github.com' };
  expect(await commitFrom({ FACTORY_COMMIT_NAME: named.name, FACTORY_COMMIT_EMAIL: named.email })).toEqual([named, named]);
});

test('with none in the environment, the composed integrator\'s commit is the runtime\'s', async () => {
  expect(await commitFrom({})).toEqual([DEFAULT_COMMIT_IDENTITY, DEFAULT_COMMIT_IDENTITY]);
});
