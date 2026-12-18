/**
 * R32: what the view's API does that the registry's Docker-backed entries do
 * not reach: the orders in which an open, a close, a decided gate, and a stop
 * can meet, and an answer with no body. The provider here opens no container;
 * what one shows, and what it cannot reach, the registry proves on Docker.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { StubSandboxProvider, type SandboxHandle, type SandboxProvider, type ViewAnswer, type ViewOpening } from '@olympus-ai/sandbox';
import { hashedLockfile, standInNpmInstaller } from '@olympus-ai/adapters';
import type { EnforcementDecision, EvidenceBundle } from '@olympus-ai/vault';
import type { RunId } from '@olympus-ai/core';
import { answerHeaders } from '../src/preview.js';
import { createApiServer, startRun, treePath, type ApiServer, type BuiltGraph } from '../src/index.js';
import { HELLO_CHECK, makeWorkspace, policy, policyDocument, removeWorkspace, ROLES, runRequest, STATIC_ANALYSIS_CHECK, storeFor, stubComponents, writeChecks } from './harness.js';

const TOKEN = 't'.repeat(40);
const GRANT = { serve: ['node', 'server.mjs'] as [string, ...string[]], port: 8080, readyWithinMs: 1000, maxOpenMs: 60_000 };
const RUN = 'r32-view' as RunId;

/** A gate a test opens when it is ready for what waits on it to go on. */
function latch(): { readonly passed: Promise<void>; readonly open: () => void } {
  let open: () => void = () => undefined;
  const passed = new Promise<void>((resolve) => { open = resolve; });
  return { passed, open };
}

/** A provider whose view answers what a test sets, and that counts what it destroyed. */
class FakeViews implements SandboxProvider {
  readonly #stub = new StubSandboxProvider();
  readonly id = 'fake-views';
  readonly destroyed: SandboxHandle[] = [];
  provisioned = 0;
  answer: ViewAnswer = { kind: 'response', status: 200, headers: { 'content-type': 'text/plain' }, body: Buffer.from('ok') };
  opening: Promise<void> = Promise.resolve();
  /** Held while a read is being answered. */
  answering: Promise<void> = Promise.resolve();
  reads = 0;
  /** How many destroys fail before one works. */
  stuck = 0;
  readonly asked = latch();
  stop: (why: string) => void = () => undefined;

  capabilities() { return this.#stub.capabilities(); }
  provision(...args: Parameters<SandboxProvider['provision']>) { this.provisioned += 1; return this.#stub.provision(...args); }
  exec() { return Promise.resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 0 }); }
  destroy(h: SandboxHandle) {
    if (this.stuck > 0) {
      this.stuck -= 1;
      return Promise.reject(new Error('the daemon did not remove it'));
    }
    this.destroyed.push(h);
    return this.#stub.destroy(h);
  }
  async openView(): Promise<ViewOpening> {
    this.asked.open();
    await this.opening;
    const ended = new Promise<string>((resolve) => { this.stop = resolve; });
    return { ready: true, view: { read: async () => { this.reads += 1; await this.answering; return this.answer; }, close: () => Promise.resolve(), ended } };
  }
}

let workspace: string;
let components: BuiltGraph;
let views: FakeViews;
let server: ApiServer;
let url: string;

async function call(method: string, path: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${url}/runs/${RUN}${path}`, { method, headers: { authorization: `Bearer ${TOKEN}`, ...headers } });
}

async function recorded(): Promise<string[]> {
  const out: string[] = [];
  for (const ref of await components.vault.readDecisions(RUN)) {
    const { decision } = JSON.parse(Buffer.from(await components.vault.read(ref)).toString('utf8')) as EnforcementDecision;
    if (decision.cause === 'preview-opened') out.push('opened');
    if (decision.cause === 'preview-closed') out.push(`closed:${decision.reason}:${String(decision.reads)}`);
    if (decision.cause === 'preview-refused') out.push(`refused:${decision.reason}`);
  }
  return out;
}

beforeEach(async () => {
  workspace = await makeWorkspace('r32-preview-');
  views = new FakeViews();
  const line = stubComponents(workspace);
  const stopped = await startRun(runRequest(RUN, workspace, line, { policy: policy({ preview: GRANT }) }));
  expect(stopped.ok).toBe(false);
  components = stubComponents(workspace, { vault: line.vault, sandbox: views });
  const policyFile = `${workspace}.policy.yaml`;
  await writeFile(policyFile, JSON.stringify(policyDocument()));
  server = createApiServer({ components, token: TOKEN, principal: 'local-operator', policyFile, rolesDirectory: ROLES });
  url = await server.listen(0, '127.0.0.1');
});

afterEach(async () => {
  await server.close();
  await removeWorkspace(workspace);
});

describe('a view and what can end it', () => {
  test('a view closed while it opens is refused as stopped, its sandbox is destroyed, and another can be opened', async () => {
    const gate = latch();
    views.opening = gate.passed;
    const opening = call('POST', '/preview');
    await views.asked.passed;
    const closing = call('DELETE', '/preview');
    // The close has destroyed the sandbox and waits on the open before either returns.
    for (let i = 0; i < 200 && views.destroyed.length === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
    gate.open();
    const [opened, closed] = await Promise.all([opening, closing]);
    expect([opened.status, closed.status]).toEqual([409, 200]);
    expect(await opened.json()).toMatchObject({ refusal: { reason: 'stopped' } });
    expect([views.provisioned, views.destroyed.length]).toEqual([1, 1]);
    expect(await recorded()).toEqual(['refused:stopped']);
    expect((await call('POST', '/preview')).status).toBe(201);
  });

  test('two opens at once open one view, and two closes record one closing', async () => {
    const answers = await Promise.all([call('POST', '/preview'), call('POST', '/preview')]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(views.provisioned).toBe(1);
    const closes = await Promise.all([call('DELETE', '/preview'), call('DELETE', '/preview')]);
    expect(closes.some((c) => c.status === 200)).toBe(true);
    expect((await recorded()).filter((r) => r.startsWith('closed'))).toEqual(['closed:requested:0']);
    expect(views.destroyed).toHaveLength(1);
    expect((await call('DELETE', '/preview')).status).toBe(404);
  });

  test('a sandbox that stops and a stopped service each close it with their own reason and the reads it served', async () => {
    expect((await call('POST', '/preview')).status).toBe(201);
    expect(await (await call('GET', '/preview/')).text()).toBe('ok');
    views.stop('its container stopped');
    for (let i = 0; i < 200 && (await recorded()).length < 2; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect((await call('GET', '/preview/')).status).toBe(409);
    expect((await call('POST', '/preview')).status).toBe(201);
    await server.close();
    expect(await recorded()).toEqual(['opened', 'closed:sandbox-stopped:1', 'opened', 'closed:server-stopped:0']);
    expect(views.destroyed).toHaveLength(2);
  });
});

describe('a view that cannot be closed, and a read that comes too soon or too late', () => {
  test('a sandbox that could not be removed is not recorded as closed: the close says so, no read is answered, no other view opens, and asking again closes it (codex-2)', async () => {
    await call('POST', '/preview');
    views.stuck = 1;
    const failed = await call('DELETE', '/preview');
    expect([failed.status, ((await failed.json()) as { message: string }).message]).toEqual([500, expect.stringContaining('could not be removed')]);
    expect(await recorded()).toEqual(['opened']);
    expect([(await call('GET', '/preview/')).status, (await call('POST', '/preview')).status]).toEqual([409, 409]);
    expect((await call('DELETE', '/preview')).status).toBe(200);
    expect(await recorded()).toEqual(['opened', 'refused:already-open', 'closed:requested:0']);
    expect((await call('POST', '/preview')).status).toBe(201);
  });

  test('an open that came to nothing keeps the run\'s place until its sandbox is gone (codex-2)', async () => {
    views.opening = Promise.reject(new Error('no client'));
    views.opening.catch(() => undefined);
    views.stuck = 1;
    expect((await call('POST', '/preview')).status).toBe(409);
    views.opening = Promise.resolve();
    expect(await (await call('POST', '/preview')).json()).toMatchObject({ refusal: { reason: 'already-open' } });
    expect((await call('DELETE', '/preview')).status).toBe(200);
    expect((await call('POST', '/preview')).status).toBe(201);
  });

  test('an answer that arrives once the view is closing is not handed on, and not counted (codex-5)', async () => {
    await call('POST', '/preview');
    const gate = latch();
    views.answering = gate.passed;
    const reading = call('GET', '/preview/');
    for (let i = 0; i < 200 && views.reads === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect((await call('DELETE', '/preview')).status).toBe(200);
    gate.open();
    expect((await reading).status).toBe(409);
    expect(await recorded()).toEqual(['opened', 'closed:requested:0']);
  });
});

describe('the accepted tree of a run that installed dependencies (gemini-2)', () => {
  const INSTALLED = 'r32-installed' as RunId;

  test('opens as verify left it, and not once a file inside a dependency tree has changed', async () => {
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'r32', devDependencies: { vitest: '4.1.11' } }));
    await mkdir(join(workspace, 'node_modules', 'vitest'), { recursive: true });
    await writeFile(join(workspace, 'node_modules', 'vitest', 'vitest.mjs'), 'process.exit(0)\n');
    await writeFile(join(workspace, 'package-lock.json'), hashedLockfile('r32', ['node_modules/vitest']));
    await writeChecks(workspace, [HELLO_CHECK, STATIC_ANALYSIS_CHECK]);
    const parts = { ...stubComponents(workspace, { vault: components.vault }), installers: [standInNpmInstaller(workspace)] };
    const outcome = await startRun(runRequest(INSTALLED, workspace, parts, { policy: policy({ preview: GRANT, installRegistries: ['registry.npmjs.org'] }) }));
    if (outcome.ok || outcome.reason !== 'refused') throw new Error(JSON.stringify(outcome));
    const [ref] = outcome.state?.evidenceRefs ?? [];
    if (ref === undefined) throw new Error('the run left no evidence');
    const bundle = JSON.parse(Buffer.from(await components.vault.read(ref)).toString('utf8')) as EvidenceBundle;
    expect(bundle.install).not.toBeNull();

    const at = `${url}/runs/${INSTALLED}/preview`;
    const headers = { authorization: `Bearer ${TOKEN}` };
    expect((await fetch(at, { method: 'POST', headers })).status).toBe(201);
    expect((await fetch(at, { method: 'DELETE', headers })).status).toBe(200);
    await writeFile(join(treePath(storeFor(workspace), INSTALLED, bundle.diffSha256), 'node_modules', 'vitest', 'vitest.mjs'), 'process.exit(1)\n');
    const refused = await fetch(at, { method: 'POST', headers });
    expect([refused.status, await refused.json()]).toEqual([409, expect.objectContaining({ refusal: { reason: 'tree-changed', startExitCode: null } })]);
  });
});

describe('what an answer carries', () => {
  test.each([[204], [304]])('a %i is handed on with no body and no length', async (status) => {
    views.answer = { kind: 'response', status, headers: {}, body: Buffer.alloc(0) };
    await call('POST', '/preview');
    const answer = await call('GET', '/preview/');
    expect([answer.status, answer.headers.get('content-length'), await answer.text()]).toEqual([status, null, '']);
    expect(answer.headers.get('content-security-policy')).toBe(`sandbox; default-src ${url}/runs/${RUN}/preview/ data: 'unsafe-inline'`);
  });

  test('a status that is no final answer, no answer, and an oversized one are each 502', async () => {
    await call('POST', '/preview');
    for (const answer of [
      { kind: 'response', status: 101, headers: {}, body: Buffer.alloc(0) },
      { kind: 'response', status: 999, headers: {}, body: Buffer.alloc(0) },
      { kind: 'no-response', reason: 'connect ECONNREFUSED' },
      { kind: 'oversized', status: 200, headers: {}, limitBytes: 10 },
    ] satisfies ViewAnswer[]) {
      views.answer = answer;
      const res = await call('GET', '/preview/');
      expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([502, 'no-answer']);
    }
  });

  test('the content type and encoding are the only headers kept, and one that is no header value is dropped', () => {
    const root = '/runs/r/preview/';
    const inert = { 'content-security-policy': "sandbox; default-src http://127.0.0.1:7300/runs/r/preview/ data: 'unsafe-inline'", 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
    expect(answerHeaders({ 'content-type': 'text/html', 'content-encoding': 'gzip', location: '/x', 'set-cookie': 'a=1', 'content-security-policy': 'none' }, '127.0.0.1:7300', root)).toEqual({ 'content-type': 'text/html', 'content-encoding': 'gzip', ...inert });
    expect(answerHeaders({ 'content-type': 'text/html\u00e9' }, '127.0.0.1:7300', root)).toEqual(inert);
    // A host that is no one host names no source, so the page fetches nothing.
    for (const host of [undefined, '', '*', "a.invalid 'unsafe-eval'", 'a.invalid; script-src *', 'a.invalid/x']) {
      expect(answerHeaders({}, host, root)['content-security-policy']).toBe("sandbox; default-src data: 'unsafe-inline'");
    }
  });
});
