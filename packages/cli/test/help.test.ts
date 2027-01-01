/**
 * Per-command help (R35, #126): `<command> --help` prints one line per flag,
 * from the same table the parser reads, and needs no server.
 */
import { describe, expect, test } from 'vitest';
import { COMMANDS, GLOBAL_FLAGS, runCli, type CliIo } from '../src/cli.js';

/** The executable's name, spelled once and exactly: the I10 scan exempts it and nothing that embeds it. */
const CLI = 'olympus-ai';

function io(): CliIo & { readonly lines: string[]; readonly errors: string[]; readonly calls: string[] } {
  const lines: string[] = [];
  const errors: string[] = [];
  const calls: string[] = [];
  return {
    lines, errors, calls, env: {},
    fetch: ((url: URL | string) => { calls.push(String(url)); return Promise.resolve(new Response('{}', { status: 200 })); }) as typeof fetch,
    out: (line) => { lines.push(...line.split('\n')); },
    err: (line) => { errors.push(...line.split('\n')); },
  };
}

describe('<command> --help', () => {
  for (const command of COMMANDS) {
    test(`${command.name} --help prints one line per flag and reaches no server`, async () => {
      const out = io();
      expect(await runCli([command.name, '--help'], out)).toBe(0);
      expect(out.calls).toEqual([]);
      expect(out.lines[0]).toMatch(new RegExp(`^usage: ${CLI} ${command.name}\\b`, 'u'));
      for (const [name, flag] of Object.entries({ ...command.flags, ...GLOBAL_FLAGS })) {
        const matching = out.lines.filter((l) => new RegExp(`^  --${name}\\b`, 'u').test(l));
        expect(matching, `--${name}`).toHaveLength(1);
        expect(matching[0]).toContain(flag.help);
      }
      const flagLines = out.lines.filter((l) => /^ {2}--/u.test(l));
      expect(flagLines).toHaveLength(Object.keys(command.flags).length + Object.keys(GLOBAL_FLAGS).length);
    });
  }

  test('the top-level usage names every command in the table', async () => {
    const out = io();
    expect(await runCli(['--help'], out)).toBe(0);
    for (const command of COMMANDS) expect(out.lines.some((l) => l.startsWith(`  ${command.name} `))).toBe(true);
  });

  test('the parser accepts exactly the flags the table names', async () => {
    for (const command of COMMANDS) {
      for (const [name, flag] of Object.entries(command.flags)) {
        const out = io();
        const args = flag.type === 'boolean' ? [`--${name}`] : [`--${name}`, 'x'];
        await runCli([command.name, ...args, '--url', 'http://127.0.0.1:1', '--token', 't'], out);
        expect(out.errors.join('\n'), `${command.name} --${name}`).not.toMatch(/Unknown option/u);
      }
      const out = io();
      expect(await runCli([command.name, '--not-a-flag', '--url', 'http://127.0.0.1:1', '--token', 't'], out)).toBe(2);
      expect(out.errors.join('\n')).toMatch(/Unknown option '--not-a-flag'/u);
    }
  });

  test('readiness asks the API for the revision it is given, and prints the report the stream ends with', async () => {
    const out = io();
    const report = { commit: 'c', ceiling: { kind: 'scanned' } };
    const sse = [
      'event: started', 'data: {"revision":"main","commit":"c"}', '',
      ': scanning', '',
      'event: report', `data: ${JSON.stringify(report)}`, '', '',
    ].join('\n');
    const calls: string[] = [];
    const streaming = { ...out, fetch: ((u: URL | string) => { calls.push(String(u)); return Promise.resolve(new Response(sse, { status: 200 })); }) as typeof fetch };
    expect(await runCli(['readiness', '--revision', 'main', '--url', 'http://127.0.0.1:1', '--token', 't'], streaming)).toBe(0);
    expect(calls).toEqual(['http://127.0.0.1:1/readiness?revision=main']);
    expect(JSON.parse(out.lines.join('\n'))).toEqual(report);
    expect(out.errors[0]).toMatch(/^scanning c/u);
  });

  test('a scan that fails exits 1, saying why', async () => {
    const out = io();
    const sse = ['event: started', 'data: {"commit":"c"}', '', 'event: failed', 'data: {"message":"no policy"}', '', ''].join('\n');
    const streaming = { ...out, fetch: (() => Promise.resolve(new Response(sse, { status: 200 }))) as typeof fetch };
    expect(await runCli(['readiness', '--url', 'http://127.0.0.1:1', '--token', 't'], streaming)).toBe(1);
    expect(out.errors).toContain('the scan failed: no policy');
    expect(out.lines).toEqual([]);
  });

  describe('readiness --manifest (R64)', () => {
    const report = { commit: 'c', ceiling: { kind: 'scanned' } };
    const finished = { checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 120000, outcome: 'finished', durationMs: 900, findings: 0 };
    const events = (...blocks: Array<[string, unknown]>): string => [...blocks.flatMap(([name, data]) => [`event: ${name}`, `data: ${JSON.stringify(data)}`, '']), ''].join('\n');
    const asked = (out: ReturnType<typeof io>, sse: string): { io: ReturnType<typeof io>; calls: Array<{ url: string; method: string | undefined; body: unknown }> } => {
      const calls: Array<{ url: string; method: string | undefined; body: unknown }> = [];
      const fetching = ((u: URL | string, init?: RequestInit) => {
        calls.push({ url: String(u), method: init?.method, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
        return Promise.resolve(new Response(sse, { status: 200 }));
      }) as typeof fetch;
      return { io: { ...out, fetch: fetching }, calls };
    };
    const args = ['--url', 'http://127.0.0.1:1', '--token', 't'];

    test('posts the manifest and the revision, and prints what each security check did with the report', async () => {
      const out = io();
      const security = { ok: true, commit: 'c', checks: [finished] };
      const { io: streaming, calls } = asked(out, events(['started', { commit: 'c' }], ['security', security], ['report', report]));
      expect(await runCli(['readiness', '--manifest', '.factory/verify.json', '--revision', 'main', ...args], streaming)).toBe(0);
      expect(calls).toEqual([{ url: 'http://127.0.0.1:1/readiness', method: 'POST', body: { manifest: '.factory/verify.json', revision: 'main' } }]);
      expect(JSON.parse(out.lines.join('\n'))).toEqual({ ...report, securityChecks: security });
    });

    test('a security check that did not finish inside its timeout is said on stderr, and exits 1', async () => {
      const out = io();
      const stopped = { checkId: 'static-analysis', kind: 'static-analysis', timeoutMs: 180000, outcome: 'no-result', at: 'exec', detail: 'it exceeded its wall-clock limit of 180000ms' };
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['security', { ok: true, commit: 'c', checks: [finished, stopped] }], ['report', report]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors).toContain('security check static-analysis produced no result (its timeout is 180000ms): it exceeded its wall-clock limit of 180000ms');
      // The report is still printed: the scan ran, and the pre-check gates nothing.
      expect(JSON.parse(out.lines.join('\n'))).toMatchObject(report);
    });

    test('a security check whose report could not be read is said on stderr, and exits 1', async () => {
      const out = io();
      const unread = { checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 120000, outcome: 'unreadable', durationMs: 5, exitCode: 3, detail: 'the scanner exited 3, which is not an exit it ends a whole scan with' };
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['security', { ok: true, commit: 'c', checks: [unread] }], ['report', report]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors).toContain('security check secret-scan wrote no report the runtime could read: the scanner exited 3, which is not an exit it ends a whole scan with');
    });

    test('a refused manifest prints every problem and exits 1, with no report', async () => {
      const out = io();
      const problems = [{ path: 'manifest.checks', code: 'missing', message: 'manifest.checks pins no secret-scan check; every run is scanned for it' }];
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['refused', { problems }]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors).toContain('  manifest.checks: manifest.checks pins no secret-scan check; every run is scanned for it');
      expect(out.lines).toEqual([]);
    });

    test('a host that answers with a report and no pre-check is not read as a pass', async () => {
      const out = io();
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['report', report]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors.join('\n')).toMatch(/without running the security checks/u);
    });

    // R64 review, codex-3 and gemini-4: a pre-check the CLI cannot read as each check's outcome is not a pass.
    test.each([
      ['an empty object', {}],
      ['no checks', { ok: true, checks: [] }],
      ['checks that are not a list', { ok: true, checks: 'none' }],
      ['a pre-check that says it did not run', { ok: false, checks: [finished] }],
      ['null', null],
      ['a check that is null', { ok: true, checks: [null] }],
      ['a check with an outcome that is not one', { ok: true, checks: [{ ...finished, outcome: 'fine' }] }],
    ])('a security event holding %s exits 1 and says it could not be read', async (_name, security) => {
      const out = io();
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['security', security], ['report', report]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors.join('\n')).toMatch(/could not be read as each security check's outcome/u);
    });

    // R64 review, gemini-7: only a scan that ran is said against its timeout.
    test('a security check whose sandbox was not provisioned is not said to have run out of time', async () => {
      const out = io();
      const unprovisioned = { checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 120000, outcome: 'no-result', at: 'provision', detail: 'its sandbox could not be provisioned: no such image' };
      const { io: streaming } = asked(out, events(['started', { commit: 'c' }], ['security', { ok: true, commit: 'c', checks: [unprovisioned] }], ['report', report]));
      expect(await runCli(['readiness', '--manifest', 'verify.json', ...args], streaming)).toBe(1);
      expect(out.errors).toContain('security check secret-scan could not be run: its sandbox could not be provisioned: no such image');
    });

    test('without the flag, stderr says the security checks were not run', async () => {
      const out = io();
      const { io: streaming, calls } = asked(out, events(['started', { commit: 'c' }], ['report', report]));
      expect(await runCli(['readiness', ...args], streaming)).toBe(0);
      expect(calls).toEqual([{ url: 'http://127.0.0.1:1/readiness', method: undefined, body: undefined }]);
      expect(out.errors.join('\n')).toMatch(/the security checks were not run: name the manifest with --manifest/u);
      expect(JSON.parse(out.lines.join('\n'))).toEqual(report);
    });
  });
});

describe('what the table makes the parser send (review: codex-6)', () => {
  test('create sends every flag the table names into the body, repeated flags as lists', async () => {
    const bodies: unknown[] = [];
    const out = io();
    const capture = { ...out, fetch: ((_u: URL | string, init?: RequestInit) => { bodies.push(JSON.parse(init?.body as string)); return Promise.resolve(new Response('{}', { status: 201 })); }) as typeof fetch };
    const args = [
      'create', '--workspace', '/w', '--base-commit', 'c', '--level', '1',
      '--spec', 'a.md', '--spec', 'b.md', '--tests', 't1.md', '--tests', 't2.md',
      '--manifest', 'verify.json', '--graph', 'graph.json', '--security-part', 's.json', '--run-requirements', 'r.json', '--questions', 'q.json',
      '--acceptance-manifest', 'am.json', '--approve-cost', '2.5', '--intent', 'why',
      '--url', 'http://127.0.0.1:1', '--token', 't',
    ];
    expect(await runCli(args, capture)).toBe(0);
    expect(bodies).toEqual([{
      workspace: '/w', baseCommit: 'c', requestedLevel: 1,
      artifacts: {
        spec: ['a.md', 'b.md'], acceptanceTests: ['t1.md', 't2.md'], verificationManifest: 'verify.json', taskGraph: 'graph.json',
        acceptanceManifest: 'am.json', specParts: { security: 's.json', runRequirements: 'r.json', questions: 'q.json' },
      },
      approvedCostUsd: 2.5, intent: 'why',
    }]);
  });

  test('the drafting flags send draft, and approve, reject, and outcomes send what they were given', async () => {
    const sent: Array<{ url: string; body: unknown }> = [];
    const out = io();
    const capture = { ...out, fetch: ((u: URL | string, init?: RequestInit) => { sent.push({ url: String(u), body: init?.body === undefined ? null : JSON.parse(init.body as string) }); return Promise.resolve(new Response('{}', { status: 200 })); }) as typeof fetch };
    const target = ['--url', 'http://127.0.0.1:1', '--token', 't'];
    await runCli(['create', '--workspace', '/w', '--base-commit', 'c', '--level', '1', '--draft-spec', '--draft-tests', '--intent', 'i', '--manifest', 'm', '--graph', 'g', '--run-requirements', 'r', ...target], capture);
    await runCli(['approve', 'run-1', 'spec:1', '--draft', 'h', ...target], capture);
    await runCli(['reject', 'run-1', 'test-design:1', '--draft', 'h', '--reason', 'not-runnable', '--notes', 'n', ...target], capture);
    await runCli(['outcomes', '--from', '2026-01-01', '--to', '2026-02-01', ...target], capture);
    expect(sent[0]?.body).toMatchObject({ artifacts: { spec: 'draft', acceptanceTests: 'draft' }, intent: 'i' });
    expect(sent[1]).toEqual({ url: 'http://127.0.0.1:1/runs/run-1/approve', body: { key: 'spec:1', draft: 'h' } });
    expect(sent[2]).toEqual({ url: 'http://127.0.0.1:1/runs/run-1/reject', body: { key: 'test-design:1', draft: 'h', notes: 'n', reason: 'not-runnable' } });
    expect(sent[3]?.url).toBe('http://127.0.0.1:1/outcomes?from=2026-01-01&to=2026-02-01');
  });

  test('--draft-plan sends draft for the task graph and needs no --graph; naming both is refused before any request (R5a)', async () => {
    const sent: unknown[] = [];
    const out = io();
    const capture = { ...out, fetch: ((_: URL | string, init?: RequestInit) => { sent.push(init?.body === undefined ? null : JSON.parse(init.body as string)); return Promise.resolve(new Response('{}', { status: 200 })); }) as typeof fetch };
    const create = ['create', '--workspace', '/w', '--base-commit', 'c', '--level', '1', '--spec', 's.md', '--tests', 't.md', '--manifest', 'm', '--url', 'http://127.0.0.1:1', '--token', 't'];
    expect(await runCli([...create, '--draft-plan'], capture)).toBe(0);
    expect(sent[0]).toMatchObject({ artifacts: { spec: ['s.md'], acceptanceTests: ['t.md'], taskGraph: 'draft' } });
    expect(await runCli([...create, '--draft-plan', '--graph', 'g.json'], capture)).not.toBe(0);
    expect(await runCli(create, capture)).not.toBe(0);
    expect(sent).toHaveLength(1);
  });

  test('--draft-mockup sends draft for the mockup beside a drafted spec, and is refused before any request without --draft-spec (R75)', async () => {
    const sent: unknown[] = [];
    const out = io();
    const capture = { ...out, fetch: ((_: URL | string, init?: RequestInit) => { sent.push(init?.body === undefined ? null : JSON.parse(init.body as string)); return Promise.resolve(new Response('{}', { status: 200 })); }) as typeof fetch };
    const target = ['--url', 'http://127.0.0.1:1', '--token', 't'];
    const drafted = ['create', '--workspace', '/w', '--base-commit', 'c', '--level', '1', '--draft-spec', '--intent', 'i', '--tests', 't.md', '--manifest', 'm', '--graph', 'g', '--run-requirements', 'r', ...target];
    expect(await runCli([...drafted, '--draft-mockup'], capture)).toBe(0);
    expect(sent[0]).toMatchObject({ artifacts: { spec: 'draft', mockup: 'draft' } });
    expect(await runCli(drafted, capture)).toBe(0);
    expect(sent[1]).not.toHaveProperty('artifacts.mockup');
    const supplied = ['create', '--workspace', '/w', '--base-commit', 'c', '--level', '1', '--spec', 's.md', '--tests', 't.md', '--manifest', 'm', '--graph', 'g', '--draft-mockup', ...target];
    expect(await runCli(supplied, capture)).toBe(2);
    expect(sent).toHaveLength(2);
  });
});
