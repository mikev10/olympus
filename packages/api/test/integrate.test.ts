import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import { withFakeGitHub, type FakeGitHub } from '@olympus-ai/conformance/fake-github';
import type { IntegrationOpened } from '@olympus-ai/vault';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { baseMismatches, DEFAULT_COMMIT_IDENTITY, GitHubIntegrator, gitBlobSha, reachesRemote, type CommitIdentity, type LockedTest, type OpenRequest } from '../src/index.js';

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'integrate-'));
  await writeFile(join(root, 'hello.txt'), 'hello\n');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('gitBlobSha', () => {
  test('is the sha git gives a blob of the same bytes', () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(gitBlobSha(new TextEncoder().encode('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });
});

describe('baseMismatches', () => {
  const hello = { path: 'hello.txt', mode: '100644', type: 'blob', sha: 'ce013625030ba8dba906f756967f9e9ca394464a' };

  test('a tracked file with the same bytes matches; a directory entry is not compared', async () => {
    expect(await baseMismatches(root, [hello, { path: 'src', mode: '040000', type: 'tree', sha: '0'.repeat(40) }])).toEqual([]);
  });

  test('a tracked file that differs, is absent, or is a submodule is named (D-I1b-03)', async () => {
    const problems = await baseMismatches(root, [
      { ...hello, sha: '1'.repeat(40) },
      { ...hello, path: 'absent.txt' },
      { path: 'vendor', mode: '160000', type: 'commit', sha: '2'.repeat(40) },
    ]);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/hello\.txt differs/);
    expect(problems[1]).toMatch(/absent\.txt is tracked/);
    expect(problems[2]).toMatch(/vendor is a commit/);
  });

  test('a tracked symlink the base holds as a regular file of the same text is named (codex-3)', async () => {
    const problems = await baseMismatches(root, [{ ...hello, mode: '120000' }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/hello\.txt is a symlink at the base commit and a regular file/u);
  });

  test.skipIf(process.platform === 'win32')('a symlink is compared by its target, as git stores it', async () => {
    await symlink('hello.txt', join(root, 'link'));
    expect(await baseMismatches(root, [{ path: 'link', mode: '120000', type: 'blob', sha: gitBlobSha(new TextEncoder().encode('hello.txt')) }])).toEqual([]);
  });

  test.skipIf(process.platform === 'win32')('a tracked regular file the base holds as a symlink of the same text is named (codex-3)', async () => {
    await symlink('hello.txt', join(root, 'file-as-link'));
    const problems = await baseMismatches(root, [{ path: 'file-as-link', mode: '100644', type: 'blob', sha: gitBlobSha(new TextEncoder().encode('hello.txt')) }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/file-as-link is a regular file at the base commit and a symlink/u);
  });
});

describe('reachesRemote', () => {
  test('the remote domain and every host under it reach the remote; a lookalike does not (D-I1b-05)', () => {
    const domains = ['github.com', 'githubusercontent.com'];
    expect(reachesRemote('github.com', domains)).toBe(true);
    expect(reachesRemote('API.GitHub.com.', domains)).toBe(true);
    expect(reachesRemote('objects.githubusercontent.com', domains)).toBe(true);
    expect(reachesRemote('notgithub.com', domains)).toBe(false);
    expect(reachesRemote('registry.npmjs.org', domains)).toBe(false);
  });
});

describe('GitHubIntegrator', () => {
  test('refuses a repository that is not owner/name, and an empty token', () => {
    expect(() => new GitHubIntegrator({ repository: 'no-owner', baseBranch: 'main', token: 't' })).toThrow(/owner\/name/);
    expect(() => new GitHubIntegrator({ repository: 'a/b', baseBranch: 'main', token: '' })).toThrow(/token/);
  });

  test('names GitHub and its API host as the remote, and keeps the token out of every enumerable field', () => {
    const integrator = new GitHubIntegrator({ repository: 'a/b', baseBranch: 'main', token: 'secret-token-value' });
    expect(integrator.remoteDomains).toEqual(expect.arrayContaining(['github.com', 'api.github.com']));
    expect(JSON.stringify(integrator)).not.toContain('secret-token-value');
  });
});

describe('GitHubIntegrator against a GitHub server', () => {
  const token = 'integrate-test-token';
  const runId = 'run-integrate' as RunId;

  /** A base of `hello.txt`, a verified tree that adds `feature.txt`, and the pull request opened over them. */
  async function opened<T>(body: (github: FakeGitHub, integrator: GitHubIntegrator, record: IntegrationOpened, reopen: () => Promise<IntegrationOpened>) => Promise<T>): Promise<T> {
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    try {
      await writeFile(join(base, 'hello.txt'), 'hello\n');
      await cp(base, tree, { recursive: true });
      await writeFile(join(tree, 'feature.txt'), 'feature\n');
      return await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token, apiBase: github.apiBase });
        const reopen = async (): Promise<IntegrationOpened> => integrator.open({ runId, baseCommit, base, tree, diff: [{ path: 'feature.txt', change: 'added', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [] });
        const record = await reopen();
        return body(github, integrator, record, reopen);
      });
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  }

  test('a merge whose record was lost is found merged over the base commit and recorded again (control)', async () => {
    await opened(async (_github, integrator, record) => {
      const first = await integrator.merge(record);
      const again = await integrator.merge(record);
      expect(again.mergeCommit).toBe(first.mergeCommit);
    });
  });

  test('a push that lands between the base check and the merge halts the run (codex-1)', async () => {
    await opened(async (github, integrator, record) => {
      github.beforeNextMerge = () => github.moveBase();
      await expect(integrator.merge(record)).rejects.toThrow(/not over .* the commit the run was verified over/u);
    });
  });

  test('a pull request merged by someone else after the base moved is not recorded as the run\'s merge (gemini-1)', async () => {
    await opened(async (github, integrator, record) => {
      github.moveBase();
      github.mergeAsSomeoneElse(record.pullRequest);
      await expect(integrator.merge(record)).rejects.toThrow(/not over .* the commit the run was verified over/u);
    });
  });

  test.skipIf(process.platform === 'win32')('a changed path is published as the type the verified tree holds, not the base\'s (codex-3)', async () => {
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    try {
      await symlink('production', join(base, 'config'));
      await writeFile(join(tree, 'config'), 'staging');
      await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token, apiBase: github.apiBase });
        const record = await integrator.open({ runId, baseCommit, base, tree, diff: [{ path: 'config', change: 'modified', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [] });
        expect(github.files(record.commit).get('config')?.mode).toBe('100644');
      });
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  });

  test('a pull request retargeted to another branch is refused at open and at merge (gemini-2)', async () => {
    await opened(async (github, integrator, record, reopen) => {
      github.retarget(record.pullRequest, 'elsewhere');
      await expect(reopen()).rejects.toThrow(/targets elsewhere, not main/u);
      await expect(integrator.merge(record)).rejects.toThrow(/targets elsewhere, not main/u);
      expect(github.pulls()[0]?.merged).toBe(false);
    });
  });
});

describe('the acceptance tests a run locked ship with its change (R63)', () => {
  const token = 'integrate-tests-token';
  const runId = 'run-ships-tests' as RunId;
  const TEST = 'checks/feature.check.cjs';
  const BYTES = 'process.exit(0);';
  const locked: LockedTest = { path: TEST, sha256: createHash('sha256').update(BYTES).digest('hex'), lockedBy: 'test-design' };

  /**
   * A base commit of `hello.txt`, the run's base and verified tree with the
   * locked test written in by the runtime, and a build that adds
   * `feature.txt`. `committed` puts the test in the base commit too.
   */
  async function shipping<T>(body: (github: FakeGitHub, open: (over?: Partial<OpenRequest>) => Promise<IntegrationOpened>, tree: string, baseCommit: string) => Promise<T>, committed = false): Promise<T> {
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    const lay = async (): Promise<void> => {
      await mkdir(join(base, 'checks'), { recursive: true });
      await writeFile(join(base, ...TEST.split('/')), BYTES);
    };
    try {
      await writeFile(join(base, 'hello.txt'), 'hello');
      if (committed) await lay();
      return await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        await lay();
        await cp(base, tree, { recursive: true });
        await writeFile(join(tree, 'feature.txt'), 'feature');
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token, apiBase: github.apiBase });
        const open = async (over: Partial<OpenRequest> = {}): Promise<IntegrationOpened> => integrator.open({
          runId, baseCommit, base, tree, diff: [{ path: 'feature.txt', change: 'added', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [locked], ...over,
        });
        return body(github, open, tree, baseCommit);
      });
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  }

  const writes = (github: FakeGitHub): number => github.requests.filter((r) => r.method !== 'GET').length;

  test('the tests are a commit of their own on the base commit, the change is the commit over it, and the description names both', async () => {
    await shipping(async (github, open, _tree, baseCommit) => {
      const record = await open();
      const [testsCommit] = github.parents(record.commit);
      expect(github.parents(record.commit)).toHaveLength(1);
      expect(github.parents(testsCommit ?? '')).toEqual([baseCommit]);
      expect([...github.files(testsCommit ?? '').keys()].sort()).toEqual([TEST, 'hello.txt']);
      expect([...github.files(record.commit).keys()].sort()).toEqual([TEST, 'feature.txt', 'hello.txt']);
      expect(new TextDecoder().decode(github.files(record.commit).get(TEST)?.bytes)).toBe(BYTES);
      const body = github.pulls()[0]?.body ?? '';
      for (const named of [testsCommit ?? 'no tests commit', TEST, locked.sha256, 'test-design']) expect(body).toContain(named);
      // A resume builds the same two commits and opens nothing again.
      expect((await open()).commit).toBe(record.commit);
      expect(github.pulls()).toHaveLength(1);
    });
  });

  test('a test the base commit already holds with the locked bytes is not pushed again, and the description says so', async () => {
    await shipping(async (github, open, _tree, baseCommit) => {
      const record = await open();
      expect(github.parents(record.commit)).toEqual([baseCommit]);
      const body = github.pulls()[0]?.body ?? '';
      expect(body).toContain(TEST);
      expect(body).toContain('already holds each');
    }, true);
  });

  test('a locked test whose bytes in the verified tree are not the locked ones stops the push before anything is written (I5)', async () => {
    await shipping(async (github, open, tree) => {
      await writeFile(join(tree, ...TEST.split('/')), 'process.exit(1);');
      await expect(open()).rejects.toThrow(/not the [0-9a-f]{64} the run locked/u);
      expect(writes(github)).toBe(0);
    });
  });

  test('a locked test absent from the verified tree, or one the accepted diff changes, stops the push (I3)', async () => {
    await shipping(async (github, open, tree) => {
      await expect(open({ diff: [{ path: 'feature.txt', change: 'added', sha256: null }, { path: TEST, change: 'modified', sha256: null }] })).rejects.toThrow(/the accepted diff changes it/u);
      await rm(join(tree, ...TEST.split('/')));
      await expect(open()).rejects.toThrow(/is not in the tree the change was verified over/u);
      expect(github.pulls()).toHaveLength(0);
    });
  });

  test('a run that locked no tests of its own pushes one commit and says nothing of tests', async () => {
    await shipping(async (github, open, _tree, baseCommit) => {
      const record = await open({ lockedTests: [] });
      expect(github.parents(record.commit)).toEqual([baseCommit]);
      expect(github.files(record.commit).has(TEST)).toBe(false);
      expect(github.pulls()[0]?.body ?? '').not.toContain('acceptance tests');
    });
  });
});

describe('a workflow file GitHub refuses a token that lacks Workflows (#408)', () => {
  const token = 'integrate-workflows-token';
  const runId = 'run-workflow-file' as RunId;
  const ADDED = '.github/workflows/ci.yml';
  const EDITED = '.github/workflows/existing.yml';
  /** GitHub's answer to such a tree from a token with Contents and Pull requests alone, as R42 measured it (`docs/proof/r42/github-answers.md`). */
  const MEASURED = 'Resource not accessible by personal access token';

  type TreeEntry = { readonly path: string; readonly sha: string | null };
  /** Refusals beside the tree's: any request `other` gives a status for, a `message` other than the measured one, and a locked test to ship. */
  type Refusals = { readonly other?: (method: string, url: string) => number | null; readonly message?: string; readonly locked?: boolean };
  const LOCKED = 'checks/feature.check.cjs';
  const LOCKED_BYTES = 'process.exit(0);';

  /**
   * The fake GitHub behind a server that answers `POST /git/trees` itself
   * wherever `answer` gives a status for the tree's entries, and any request
   * `other` gives a status for, with `message` (GitHub's measured one unless
   * given), and hands every other request on unchanged.
   */
  async function behind<T>(github: FakeGitHub, answer: (entries: readonly TreeEntry[]) => number | null, body: (apiBase: string) => Promise<T>, over: Refusals = {}): Promise<T> {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const sent = Buffer.concat(chunks);
        const url = req.url ?? '/';
        const method = req.method ?? 'GET';
        const status = over.other?.(method, url) ?? (method === 'POST' && url.endsWith('/git/trees') ? answer((JSON.parse(sent.toString('utf8')) as { tree: TreeEntry[] }).tree) : null);
        if (status !== null) {
          res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ message: over.message ?? MEASURED }));
          return;
        }
        const headers: Record<string, string> = { authorization: req.headers.authorization ?? '' };
        if (sent.length > 0) headers['content-type'] = 'application/json';
        fetch(`${github.apiBase}${url}`, { method: req.method ?? 'GET', headers, ...(sent.length > 0 ? { body: sent } : {}) })
          .then(async (answered) => { res.writeHead(answered.status, { 'content-type': 'application/json' }).end(await answered.text()); })
          .catch((error: unknown) => { res.writeHead(502).end(error instanceof Error ? error.message : 'error'); });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      return await body(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
    } finally {
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
  }

  /** As GitHub does without Workflows: a tree that writes a file under `.github/workflows/` is refused, and one that removes it is not. */
  const withoutWorkflows = (entries: readonly TreeEntry[]): number | null => (entries.some((e) => e.sha !== null && e.path.startsWith('.github/workflows/')) ? 403 : null);

  /**
   * A base commit that holds one workflow file and one other file, a verified
   * tree that adds a workflow file, edits the existing one, adds a file
   * elsewhere under `.github/`, adds one under a sibling of the workflows
   * directory and adds `feature.txt`, and an `open` for any accepted diff over
   * them, which ships a locked test where `over.locked` says so.
   */
  async function workflowRun<T>(answer: (entries: readonly TreeEntry[]) => number | null, body: (open: (diff: OpenRequest['diff']) => Promise<IntegrationOpened>, github: FakeGitHub) => Promise<T>, over: Refusals = {}): Promise<T> {
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    try {
      await mkdir(join(base, '.github', 'workflows'), { recursive: true });
      await writeFile(join(base, 'hello.txt'), 'hello');
      await writeFile(join(base, ...EDITED.split('/')), 'on: push');
      return await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        await cp(base, tree, { recursive: true });
        await writeFile(join(tree, 'feature.txt'), 'feature');
        await writeFile(join(tree, ...ADDED.split('/')), 'on: pull_request');
        await writeFile(join(tree, ...EDITED.split('/')), 'on: [push, pull_request]');
        await writeFile(join(tree, '.github', 'notes.txt'), 'notes');
        await mkdir(join(tree, '.github', 'workflows-other'), { recursive: true });
        await writeFile(join(tree, '.github', 'workflows-other', 'ci.yml'), 'not a workflow');
        const lockedTests: LockedTest[] = [];
        if (over.locked === true) {
          for (const dir of [base, tree]) {
            await mkdir(join(dir, 'checks'), { recursive: true });
            await writeFile(join(dir, ...LOCKED.split('/')), LOCKED_BYTES);
          }
          lockedTests.push({ path: LOCKED, sha256: createHash('sha256').update(LOCKED_BYTES).digest('hex'), lockedBy: 'test-design' });
        }
        return behind(github, answer, async (apiBase) => {
          const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token, apiBase });
          return body((diff) => integrator.open({ runId, baseCommit, base, tree, diff, admittedAt: new Date(0).toISOString(), lockedTests }), github);
        }, over);
      });
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  }

  const feature = { path: 'feature.txt', change: 'added', sha256: null } as const;

  test('a refused tree that adds a workflow file names the Workflows permission and the file, and keeps GitHub\'s own answer', async () => {
    await workflowRun(withoutWorkflows, async (open, github) => {
      const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      expect(refused).toBeInstanceOf(Error);
      const message = refused instanceof Error ? refused.message : '';
      expect(message).toContain('Workflows: Read and write');
      expect(message).toContain(ADDED);
      expect(message).toContain(`GitHub answered POST /git/trees with 403`);
      expect(message).toContain(MEASURED);
      expect(message).toContain('created no branch and no pull request');
      expect(github.requests.filter((r) => r.method === 'POST' && (r.path.endsWith('/git/refs') || r.path.endsWith('/pulls')))).toEqual([]);
      expect(github.pulls()).toHaveLength(0);
    });
  });

  test('every workflow file the change adds or edits is named, and no other file is', async () => {
    await workflowRun(withoutWorkflows, async (open) => {
      const diff = [feature, { path: EDITED, change: 'modified', sha256: null }, { path: ADDED, change: 'added', sha256: null }, { path: '.github/notes.txt', change: 'added', sha256: null }] as const;
      const refused = await open(diff).then(() => null, (error: unknown) => error);
      const message = refused instanceof Error ? refused.message : '';
      expect(message).toContain(`${ADDED}, ${EDITED}`);
      expect(message).not.toContain('notes.txt');
      expect(message).not.toContain('feature.txt');
    });
  });

  test('removing a workflow file, and adding another file under .github/, are accepted without it, as measured', async () => {
    await workflowRun(withoutWorkflows, async (open, github) => {
      const record = await open([feature, { path: EDITED, change: 'removed', sha256: null }, { path: '.github/notes.txt', change: 'added', sha256: null }]);
      expect([...github.files(record.commit).keys()].sort()).toEqual(['.github/notes.txt', 'feature.txt', 'hello.txt']);
    });
  });

  test('a 403 for a change that writes no workflow file is GitHub\'s answer and nothing more', async () => {
    await workflowRun(() => 403, async (open) => {
      for (const diff of [[feature], [feature, { path: EDITED, change: 'removed', sha256: null }]] as const) {
        const refused = await open(diff).then(() => null, (error: unknown) => error);
        const message = refused instanceof Error ? refused.message : '';
        expect(message).toBe(`integrate: GitHub answered POST /git/trees with 403: ${JSON.stringify({ message: MEASURED })}`);
      }
    });
  });

  test('another refusal of a tree that adds a workflow file is not put down to the permission', async () => {
    await workflowRun(() => 422, async (open) => {
      const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      const message = refused instanceof Error ? refused.message : '';
      expect(message).toBe(`integrate: GitHub answered POST /git/trees with 422: ${JSON.stringify({ message: MEASURED })}`);
    });
  });

  test('another refusal whose answer mentions 403 is still not put down to the permission: the status decides', async () => {
    const message = 'Forbidden: 403 from an upstream check';
    await workflowRun(() => 422, async (open) => {
      const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      expect(refused instanceof Error ? refused.message : '').toBe(`integrate: GitHub answered POST /git/trees with 422: ${JSON.stringify({ message })}`);
    }, { message });
  });

  test('a change of one workflow file alone, refused, names the permission and the file', async () => {
    await workflowRun(withoutWorkflows, async (open) => {
      const refused = await open([{ path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      const message = refused instanceof Error ? refused.message : '';
      expect(message).toContain('Workflows: Read and write');
      expect(message).toContain(ADDED);
    });
  });

  test('a refused change that adds one workflow file and removes another names only the one it adds', async () => {
    await workflowRun(withoutWorkflows, async (open) => {
      const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }, { path: EDITED, change: 'removed', sha256: null }]).then(() => null, (error: unknown) => error);
      const message = refused instanceof Error ? refused.message : '';
      expect(message).toContain(`adds or edits a workflow file (${ADDED})`);
      expect(message).not.toContain(EDITED);
    });
  });

  test('a 403 for a file under a sibling of the workflows directory is GitHub\'s answer and nothing more', async () => {
    await workflowRun(() => 403, async (open) => {
      const refused = await open([feature, { path: '.github/workflows-other/ci.yml', change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      expect(refused instanceof Error ? refused.message : '').toBe(`integrate: GitHub answered POST /git/trees with 403: ${JSON.stringify({ message: MEASURED })}`);
    });
  });

  test('a 403 after the change\'s tree, for the branch or the pull request, is GitHub\'s answer and nothing more', async () => {
    for (const path of ['/git/refs', '/pulls']) {
      await workflowRun(() => null, async (open) => {
        const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
        expect(refused instanceof Error ? refused.message : '').toBe(`integrate: GitHub answered POST ${path} with 403: ${JSON.stringify({ message: MEASURED })}`);
      }, { other: (method, url) => (method === 'POST' && url.endsWith(path) ? 403 : null) });
    }
  });

  test('a 403 for the tree of the locked tests, before the change\'s, is GitHub\'s answer and nothing more', async () => {
    await workflowRun((entries) => (entries.some((e) => e.path === LOCKED) ? 403 : null), async (open) => {
      const refused = await open([feature, { path: ADDED, change: 'added', sha256: null }]).then(() => null, (error: unknown) => error);
      expect(refused instanceof Error ? refused.message : '').toBe(`integrate: GitHub answered POST /git/trees with 403: ${JSON.stringify({ message: MEASURED })}`);
    }, { locked: true });
  });
});

describe('the identity the runtime\'s commits carry (R92, #370)', () => {
  const token = 'integrate-identity-token';
  const runId = 'run-identity' as RunId;
  const TEST = 'checks/feature.check.cjs';
  const BYTES = 'process.exit(0);';
  const locked: LockedTest = { path: TEST, sha256: createHash('sha256').update(BYTES).digest('hex'), lockedBy: 'test-design' };
  const NAMED: CommitIdentity = { name: 'Preview Member', email: '12345+member@users.noreply.github.com' };

  interface SentCommit { readonly message: string; readonly author: { readonly name: string; readonly email: string }; readonly committer: { readonly name: string; readonly email: string } }

  /**
   * A run that drafted its tests, so `integrate` makes both of its commits,
   * opened and merged with the integrator built over `identity`. The commits
   * are read from the requests `integrate` sends, as GitHub receives them.
   */
  async function integrated(identity: CommitIdentity | null | undefined): Promise<{ commits: SentCommit[]; pulls: string[]; opened: IntegrationOpened; merged: unknown }> {
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    const commits: SentCommit[] = [];
    const pulls: string[] = [];
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === 'POST' && url.endsWith('/git/commits') && typeof init.body === 'string') commits.push(JSON.parse(init.body) as SentCommit);
      if (init?.method === 'POST' && url.endsWith('/pulls') && typeof init.body === 'string') pulls.push(init.body);
      return real(input, init);
    });
    try {
      await writeFile(join(base, 'hello.txt'), 'hello');
      return await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        await mkdir(join(base, 'checks'), { recursive: true });
        await writeFile(join(base, ...TEST.split('/')), BYTES);
        await cp(base, tree, { recursive: true });
        await writeFile(join(tree, 'feature.txt'), 'feature');
        const integrator = new GitHubIntegrator({
          repository: github.repository, baseBranch: github.baseBranch, token, apiBase: github.apiBase,
          ...(identity === undefined ? {} : { identity }),
        });
        const opened = await integrator.open({
          runId, baseCommit, base, tree, diff: [{ path: 'feature.txt', change: 'added', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [locked],
        });
        const merged = await integrator.merge(opened);
        return { commits, pulls, opened, merged };
      });
    } finally {
      spy.mockRestore();
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  }

  const who = (c: SentCommit): Array<{ name: string; email: string }> => [c.author, c.committer].map(({ name, email }) => ({ name, email }));

  test('a configured identity is the author and the committer of both commits integrate makes', async () => {
    const { commits } = await integrated(NAMED);
    expect(commits).toHaveLength(2);
    for (const commit of commits) expect(who(commit)).toEqual([NAMED, NAMED]);
  });

  test('with no identity configured, both commits are the runtime\'s as before', async () => {
    expect(DEFAULT_COMMIT_IDENTITY).toEqual({ name: 'Factory runtime', email: 'runtime@factory.invalid' });
    for (const identity of [undefined, null]) {
      const { commits } = await integrated(identity);
      expect(commits).toHaveLength(2);
      for (const commit of commits) expect(who(commit)).toEqual([DEFAULT_COMMIT_IDENTITY, DEFAULT_COMMIT_IDENTITY]);
    }
  });

  test('the record, the pull request and both commit messages are the same with and without an identity, but for the commit ids, and hold neither name nor address', async () => {
    const plain = await integrated(null);
    const named = await integrated(NAMED);
    const ids = new Set([plain.opened.commit, named.opened.commit]);
    expect(ids.size).toBe(2);
    const strip = (record: unknown): unknown => JSON.parse(JSON.stringify(record, (key, value: unknown) => (key === 'commit' || key === 'mergeCommit' ? '<id>' : value)));
    expect(strip(named.opened)).toEqual(strip(plain.opened));
    expect(strip(named.merged)).toEqual(strip(plain.merged));
    expect(named.opened.collectedBy).toBe('runtime');
    for (const record of [named.opened, named.merged]) {
      expect(JSON.stringify(record)).not.toContain(NAMED.name);
      expect(JSON.stringify(record)).not.toContain(NAMED.email);
    }
    const sent = (run: typeof plain): string[] => run.pulls.map((p) => p.replace(/They are commit `[0-9a-f]{40}`/u, 'They are commit `<id>`'));
    expect(named.pulls).toHaveLength(1);
    expect(sent(named)).toEqual(sent(plain));
    expect(named.commits.map((c) => c.message)).toEqual(plain.commits.map((c) => c.message));
    expect(named.commits.map((c) => c.message).join('\n')).toMatch(/Written by the runtime[\s\S]*merged by the runtime/u);
  });

  test('an identity a commit cannot carry, or that a preview host could not match, is refused when the integrator is built', () => {
    const build = (identity: CommitIdentity): GitHubIntegrator => new GitHubIntegrator({ repository: 'o/r', baseBranch: 'main', token: 't', identity });
    expect(() => build(NAMED)).not.toThrow();
    expect(() => build({ name: 'Ops Bot', email: 'ops.bot@example.co.uk' })).not.toThrow();
    for (const name of ['', '   ', ' Padded', 'Padded ', 'Angle <bracket', 'Angle > bracket', 'Line\nbreak', 'Tab\tname', 'Null\0name']) {
      expect(() => build({ name, email: NAMED.email }), JSON.stringify(name)).toThrow(/^integrate: the commit identity is refused: the name /u);
    }
    // What git takes off the ends of a name or an address, so the commit would carry another (R92 review: gemini-1).
    for (const name of ['Comma,', ':colon', 'semi;', '"Quoted"', "'quoted", 'back\\', ',,,']) {
      expect(() => build({ name, email: NAMED.email }), JSON.stringify(name)).toThrow(/^integrate: the commit identity is refused: the name .* begins or ends with/u);
    }
    expect(() => build({ name: NAMED.name, email: "'me@example.com" })).toThrow(/^integrate: the commit identity is refused: .* begins with ', which git strips/u);
    // Nothing a reader could see is a blank name.
    for (const name of ['\u200b', '\u2060 \u200b']) expect(() => build({ name, email: NAMED.email }), JSON.stringify(name)).toThrow(/the name is blank/u);
    // What git carries as written is taken: a final full stop, punctuation inside a name, a joiner between letters.
    for (const name of ['Smith Jr.', "Ada O'Neil", 'Lovelace, Ada', 'a\u200cb']) expect(() => build({ name, email: "o'neil@example.com" }), JSON.stringify(name)).not.toThrow();
    for (const email of ['', 'no-at-sign', '@example.com', 'me@', 'me@localhost', 'two@@example.com', 'a@b@example.com', 'sp ace@example.com', 'me@exa mple.com',
      '<me@example.com>', '.lead@example.com', 'trail.@example.com', 'dou..ble@example.com', 'me@-host.example.com', 'me@host-.example.com', 'me@example..com',
      'me@[192.0.2.1]', '"quoted"@example.com', 'line\n@example.com']) {
      expect(() => build({ name: NAMED.name, email }), JSON.stringify(email)).toThrow(/^integrate: the commit identity is refused: .* is not an address/u);
    }
  });
});

describe('a run resumed at integrate under another identity (R92, D-R92-05)', () => {
  test('builds another commit, and is refused rather than forced over its branch', async () => {
    const token = 'integrate-resume-token';
    const base = await mkdtemp(join(tmpdir(), 'integrate-base-'));
    const tree = await mkdtemp(join(tmpdir(), 'integrate-tree-'));
    try {
      await writeFile(join(base, 'hello.txt'), 'hello\n');
      await cp(base, tree, { recursive: true });
      await writeFile(join(tree, 'feature.txt'), 'feature\n');
      await withFakeGitHub(base, { token }, async (github, baseCommit) => {
        const open = (identity: CommitIdentity | null): Promise<IntegrationOpened> => new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token, apiBase: github.apiBase, identity }).open({
          runId: 'run-resumed' as RunId, baseCommit, base, tree, diff: [{ path: 'feature.txt', change: 'added', sha256: null }], admittedAt: new Date(0).toISOString(), lockedTests: [],
        });
        const first = await open(null);
        expect((await open(null)).commit).toBe(first.commit);
        await expect(open({ name: 'Preview Member', email: 'member@example.com' })).rejects.toThrow(`integrate: factory/run-resumed already exists at ${first.commit}`);
        expect(github.head('factory/run-resumed')).toBe(first.commit);
      });
    } finally {
      await rm(base, { recursive: true, force: true });
      await rm(tree, { recursive: true, force: true });
    }
  });
});
