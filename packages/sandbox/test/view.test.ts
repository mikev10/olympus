/**
 * The view (A-R32-03): a client in the sandbox's network namespace and out of
 * its filesystem and process tree, held open for a person's reads and gone
 * with the sandbox. The Docker-backed tests require a daemon and fail without
 * one, as the rest of this package's Docker-backed suites do.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { EGRESS_PROXY_IMAGE, LocalDockerProvider, SandboxRefusal, StubSandboxProvider, type SandboxHandle, type SandboxProvider, type SandboxView, type ViewAnswer, type ViewRead, type ViewRequest } from '../src/index.js';
import { checkViewRead, checkViewRequest, readViewAnswer, VIEW_BODY_LIMIT_BYTES, VIEW_RESPONSE_MS, VIEW_WAITING_MAX, viewRunArgs } from '../src/local/view.js';

const run = promisify(execFile);

/** Answers `/` with every byte value, `/big` over the cap, `/full` at it, `/echo` with the query, `/cut` by dropping the connection, and `/trickle` with a byte a second and no end. */
const SERVER = `
const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
require('node:http').createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/big') return res.end(Buffer.alloc(${String(VIEW_BODY_LIMIT_BYTES + 1)}, 120));
  if (path === '/full') return res.end(Buffer.alloc(${String(VIEW_BODY_LIMIT_BYTES)}, 120));
  if (path === '/echo') return res.end(req.method + ' ' + req.url);
  if (path === '/cut') return req.socket.destroy();
  if (path === '/trickle') { const t = setInterval(() => res.write('x'), 1000); req.socket.on('close', () => clearInterval(t)); return; }
  res.setHeader('content-type', 'application/octet-stream');
  res.end(every);
}).listen(8080, '127.0.0.1');
`;

const ready: ViewRequest = { port: 8080, readyWithinMs: 20_000 };
const get = (path: string): ViewRead => ({ method: 'GET', path });

let provider: LocalDockerProvider;
let base: string;
const live: SandboxHandle[] = [];

async function sandbox(serve: boolean): Promise<SandboxHandle> {
  const h = await provider.provision({
    image: EGRESS_PROXY_IMAGE,
    mounts: { workspace: { source: join(base, 'workspace'), target: '/workspace', mode: 'ro' }, others: [] },
    egress: { mode: 'deny-all', allow: [] },
    limits: { cpus: 0.5, memoryMb: 256, pids: 64, wallClockMs: 60_000 },
    user: { uid: 0, gid: 0 },
  });
  live.push(h);
  if (serve) expect((await provider.exec(h, ['node', '--eval', SERVER], { detach: true })).exitCode).toBe(0);
  return h;
}

async function viewed(h: SandboxHandle): Promise<SandboxView> {
  const opened = await provider.openView(h, ready);
  if (!opened.ready) throw new Error('the view never became ready');
  return opened.view;
}

/** The clients in `h`'s network namespace. Other suites open views on this daemon, so the name alone does not say whose one is. */
async function clients(h: SandboxHandle): Promise<string[]> {
  const { stdout } = await run('docker', ['ps', '--all', '--filter', 'name=view-', '--format', '{{.Names}}']);
  const out: string[] = [];
  for (const name of stdout.split(/\r?\n/).filter((line) => line !== '')) {
    const mode = await run('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', name]).then((r) => r.stdout.trim(), () => '');
    if (mode === `container:${h}`) out.push(name);
  }
  return out;
}

function shown(answer: ViewAnswer): unknown {
  return answer.kind === 'response' ? [answer.status, Buffer.from(answer.body).toString('latin1')] : answer.kind;
}

beforeAll(async () => {
  provider = await LocalDockerProvider.create({ vaultPaths: [] });
});

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'sandbox-view-'));
  await mkdir(join(base, 'workspace'));
});

afterEach(async () => {
  for (const h of live.splice(0)) await provider.destroy(h).catch(() => undefined);
  await rm(base, { recursive: true, force: true });
});

describe('openView', () => {
  test('answers every byte as it was sent, in the order asked, and goes on after an oversized body and a cut connection', async () => {
    const view = await viewed(await sandbox(true));
    const [bytes, echoed, big, cut, full, head] = await Promise.all([
      view.read(get('/')), view.read(get('/echo?a=1&b=%20')), view.read(get('/big')), view.read(get('/cut')), view.read(get('/full')), view.read({ method: 'HEAD', path: '/echo' }),
    ]);
    expect(bytes.kind === 'response' && [...bytes.body]).toEqual(Array.from({ length: 256 }, (_, i) => i));
    expect(shown(echoed)).toEqual([200, 'GET /echo?a=1&b=%20']);
    expect(big).toMatchObject({ kind: 'oversized', status: 200, limitBytes: VIEW_BODY_LIMIT_BYTES });
    expect(cut.kind).toBe('no-response');
    expect(full.kind === 'response' && full.body.byteLength).toBe(VIEW_BODY_LIMIT_BYTES);
    expect(shown(head)).toEqual([200, '']);
  }, 60_000);

  test('an answer that never ends is given up on within the bound, reads waiting behind it are held to the same bound from when they were asked, reads past the most that wait are told so, and the view goes on (codex-3, gemini-3, gemini-4)', async () => {
    const view = await viewed(await sandbox(true));
    const asked = Date.now();
    const first = view.read(get('/trickle'));
    const behind = Array.from({ length: VIEW_WAITING_MAX - 1 }, () => view.read(get('/echo')));
    const over = await view.read(get('/echo'));
    expect(Date.now() - asked).toBeLessThan(VIEW_RESPONSE_MS);
    const stalled = await first;
    expect(stalled).toMatchObject({ kind: 'no-response', reason: expect.stringContaining('within') as string });
    expect(over).toMatchObject({ kind: 'no-response', reason: expect.stringContaining('waiting') as string });
    // Their time went while they waited, so none is sent: a server that stalls cannot hold a read longer than one that does not.
    expect((await Promise.all(behind)).map((a) => a.kind)).toEqual(behind.map(() => 'no-response'));
    const stalls = [view.read(get('/trickle')), view.read(get('/trickle')), view.read(get('/echo'))];
    const again = Date.now();
    expect((await Promise.all(stalls)).map((a) => a.kind)).toEqual(['no-response', 'no-response', 'no-response']);
    expect(Date.now() - again).toBeLessThan(VIEW_RESPONSE_MS + 3000);
    expect(Date.now() - asked).toBeGreaterThan(VIEW_RESPONSE_MS);
    expect(shown(await view.read(get('/echo')))).toEqual([200, 'GET /echo']);
  }, 60_000);

  test('a sandbox whose container stops ends the view with no read to find it, and a read then is refused with the view already ended (codex-4, gemini-1)', async () => {
    const h = await sandbox(true);
    const view = await viewed(h);
    await run('docker', ['kill', h]);
    await view.ended;
    expect(await clients(h)).toEqual([]);
    await expect(view.read(get('/'))).rejects.toThrow(SandboxRefusal);
  }, 20_000);

  test('a read that finds the sandbox gone is refused only once the view has ended (gemini-1)', async () => {
    const h = await sandbox(true);
    const view = await viewed(h);
    let ended = false;
    void view.ended.then(() => { ended = true; });
    await run('docker', ['kill', h]);
    await expect(view.read(get('/'))).rejects.toThrow(SandboxRefusal);
    expect(ended).toBe(true);
  }, 20_000);

  test('closing removes the client and leaves the sandbox; a read after it is refused, and a second view opens', async () => {
    const h = await sandbox(true);
    const view = await viewed(h);
    expect(await clients(h)).toHaveLength(1);
    await Promise.all([view.close(), view.close()]);
    expect(await clients(h)).toEqual([]);
    await view.ended;
    await expect(view.read(get('/'))).rejects.toThrow(SandboxRefusal);
    expect((await provider.exec(h, ['true'])).exitCode).toBe(0);
    expect(shown(await (await viewed(h)).read(get('/echo')))).toEqual([200, 'GET /echo']);
  }, 60_000);

  test('destroying the sandbox removes the client, ends the view, and refuses the read it took with it', async () => {
    const h = await sandbox(true);
    const view = await viewed(h);
    await provider.destroy(h);
    live.splice(live.indexOf(h), 1);
    await view.ended;
    expect(await clients(h)).toEqual([]);
    await expect(view.read(get('/'))).rejects.toThrow();
  }, 60_000);

  test('a port nothing listens on is reported not ready, with no client left, and a sandbox destroyed while it waits fails the open', async () => {
    const h = await sandbox(false);
    expect(await provider.openView(h, { port: 8080, readyWithinMs: 300 })).toEqual({ ready: false });
    expect(await clients(h)).toEqual([]);
    const waiting = provider.openView(h, ready).then(() => 'opened', () => 'failed');
    for (let i = 0; i < 100 && (await clients(h)).length === 0; i += 1) await new Promise((r) => setTimeout(r, 50));
    await provider.destroy(h);
    live.splice(live.indexOf(h), 1);
    expect(await waiting).toBe('failed');
    expect(await clients(h)).toEqual([]);
  }, 60_000);
});

describe('what the client is started with and asked', () => {
  test('it joins the sandbox\'s network and nothing else: no mount, no published port, no capability, and no path on its command line', () => {
    const args = viewRunArgs('view-x', 'c1', 'image', ['--label', 'a=b'], ready);
    expect(args.slice(args.indexOf('--network'), args.indexOf('--network') + 2)).toEqual(['--network', 'container:c1']);
    for (const flag of ['--mount', '--volume', '-v', '--publish', '-p', '--publish-all', '-P', '--privileged', '--pid', '--cap-add']) expect(args).not.toContain(flag);
    expect(args).toContain('--read-only');
    expect(args[args.indexOf('--cap-drop') + 1]).toBe('ALL');
    expect(args[args.indexOf('--user') + 1]).toBe('65534:65534');
  });

  test.each([
    ['a POST', { method: 'POST', path: '/' }],
    ['a lower-case method', { method: 'get', path: '/' }],
    ['a URL', { method: 'GET', path: 'http://example.invalid/' }],
    ['a path with a line break', { method: 'GET', path: '/a\r\nx: y' }],
    ['a path with a space', { method: 'GET', path: '/a b' }],
    ['no path', { method: 'GET', path: '' }],
  ])('%s is refused', (_, read) => {
    expect(() => { checkViewRead(read as ViewRead); }).toThrow(SandboxRefusal);
  });

  test.each([[{ port: 0, readyWithinMs: 1 }], [{ port: 65_536, readyWithinMs: 1 }], [{ port: 80.5, readyWithinMs: 1 }], [{ port: 80, readyWithinMs: 0 }]])('a request of %j is refused', (request) => {
    expect(() => { checkViewRequest(request); }).toThrow(SandboxRefusal);
  });

  test.each([['not JSON'], ['null'], ['[]'], ['{"kind":"response","status":"200","headers":{},"body":""}'], ['{"kind":"response","status":200,"headers":{"a":1},"body":""}'], ['{"kind":"other"}']])('an answer of %s is the client breaking, and throws', (line) => {
    expect(() => readViewAnswer(line)).toThrow();
  });

  test('the stub has no view to open', () => {
    const stub: SandboxProvider = new StubSandboxProvider();
    expect('openView' in stub).toBe(false);
  });
});
