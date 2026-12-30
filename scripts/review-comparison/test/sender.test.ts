import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CliResult, RunCliOptions } from '../../review-runner/codex.ts';
import { claudeArgv, claudeEnv, parseClaudeStream } from '../claude-cli.ts';
import { methodSha256, parseMethod } from '../method.ts';
import { buildSample, listPopulation, sampleJson } from '../population.ts';
import { prepare, RUNS_DIR, send, type SenderDeps } from '../sender.ts';
import { bundleText, CODEX_MODEL, GEMINI_MODEL, memoryDir, methodMarkdown, nonceFor, pairFiles } from './fixtures.ts';

const MODEL = 'claude-test-c';
const UNITS = ['R1', 'R2', 'R3', 'R4', 'R5'];

let root: string;
let pair: string;
let calls: RunCliOptions[];
let reply: string;
let stream: (() => string) | null;

function writeRepo(method: string = methodMarkdown()): void {
  const files: Record<string, string> = {};
  for (const unit of UNITS) Object.assign(files, pairFiles(`2026-12-01-${unit}-x`));
  mkdirSync(join(root, 'docs/reviews'), { recursive: true });
  mkdirSync(join(root, 'docs/proof/r99'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'docs/reviews', name), text);
  writeFileSync(join(root, 'docs/proof/r99/method.md'), method);
  const sample = buildSample(listPopulation(memoryDir(files), { codex: CODEX_MODEL, gemini: GEMINI_MODEL }), parseMethod(method), methodSha256(method));
  writeFileSync(join(root, 'docs/proof/r99/sample.json'), sampleJson(sample));
  pair = sample.pairs[0]?.pair ?? '';
}

/** The echo the prompt asks for, as an honest reply gives it. */
function echo(stem: string): string {
  const bundle = bundleText(stem);
  const head = /HEAD: (\S+)/.exec(bundle)?.[1] ?? '';
  return `reviewed/X\n${head}\na.ts\n${nonceFor(stem)}\n\n## codex-1\nA finding.`;
}

function streamOf(options: { model?: string; extra?: readonly object[]; input?: number; keySource?: string; tools?: readonly string[] } = {}): string {
  const model = options.model ?? MODEL;
  const events: object[] = [
    { type: 'system', subtype: 'init', model, tools: options.tools ?? [], mcp_servers: [], slash_commands: [], skills: [], apiKeySource: options.keySource ?? 'none' },
    { type: 'assistant', message: { model, content: [{ type: 'text', text: reply }], usage: {} } },
    ...(options.extra ?? []),
    { type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } },
    {
      type: 'result', subtype: 'success', is_error: false, num_turns: 1, stop_reason: 'end_turn', result: reply,
      usage: { input_tokens: 2, cache_creation_input_tokens: options.input ?? 100_000, cache_read_input_tokens: 0, output_tokens: 10 },
      modelUsage: { [model]: {} },
    },
  ];
  return events.map((event) => JSON.stringify(event)).join('\n');
}

function deps(overrides: Partial<SenderDeps> = {}, failGit: (args: readonly string[]) => boolean = () => false): SenderDeps {
  return {
    repoRoot: root,
    homeDir: root,
    env: { PATH: '/bin', USERPROFILE: root, ANTHROPIC_API_KEY: 'sk-ant-api03-not-a-real-key-0123456789abcdefghij', CLAUDE_CODE_USE_BEDROCK: '1' },
    platform: 'linux',
    git: (args) => {
      if (failGit(args)) throw new Error('git failed');
      if (args[0] === 'ls-files') return 'tracked\n';
      if (args[0] === 'status') return '';
      if (args[0] === 'log') return 'abc\n';
      return '';
    },
    runCli: (options): Promise<CliResult> => {
      calls.push(options);
      if (options.args[0] === '--version') return Promise.resolve({ exitCode: 0, timedOut: false, stdout: '2.1.358 (Claude Code)\n', stderr: '' });
      return Promise.resolve({ exitCode: 0, timedOut: false, stdout: stream === null ? streamOf() : stream(), stderr: '' });
    },
    resolveClaude: () => '/bin/claude',
    makeScratch: () => mkdtempSync(join(tmpdir(), 'r99-test-scratch-')),
    removeScratch: (path) => {
      rmSync(path, { recursive: true, force: true });
    },
    log: () => undefined,
    ...overrides,
  };
}

function written(): readonly string[] {
  const dir = join(root, RUNS_DIR);
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'r99-test-repo-'));
  calls = [];
  stream = null;
  writeRepo();
  reply = echo(pair);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the sender refuses before anything is sent, and writes nothing', () => {
  async function refused(run: () => Promise<unknown>, message: RegExp): Promise<void> {
    await expect(run()).rejects.toThrow(message);
    expect(calls).toEqual([]);
    expect(written()).toEqual([]);
  }

  it('a pair outside the sample', async () => {
    await refused(() => send({ pair: '2026-12-01-R9-x', run: 1, dryRun: false }, deps()), /not in the committed sample/);
  });

  it('a method that is uncommitted, changed or unpushed', async () => {
    await refused(() => send({ pair, run: 1, dryRun: false }, deps({}, (args) => args[0] === 'ls-files')), /method\.md is not committed/);
    const dirty = deps({ git: (args) => (args[0] === 'status' && args.includes('docs/proof/r99/method.md') ? ' M docs/proof/r99/method.md\n' : args[0] === 'ls-files' ? 'x\n' : args[0] === 'log' ? 'abc\n' : '') });
    await refused(() => send({ pair, run: 1, dryRun: false }, dirty), /method\.md has uncommitted changes/);
    await refused(() => send({ pair, run: 1, dryRun: false }, deps({}, (args) => args[0] === 'merge-base')), /is not pushed/);
  });

  it('a sample drawn under another method', async () => {
    writeFileSync(join(root, 'docs/proof/r99/method.md'), methodMarkdown({ seed: 'another' }));
    await refused(() => send({ pair, run: 1, dryRun: false }, deps()), /drawn under another method/);
  });

  it('a payload whose hash is not the existing manifests\'', async () => {
    writeFileSync(join(root, 'docs/reviews', `${pair}-review-prompt.txt`), 'Another prompt.\n');
    await refused(() => send({ pair, run: 1, dryRun: false }, deps()), /not the one the codex manifest records/);
  });

  it('a run past the method\'s count', async () => {
    await refused(() => send({ pair, run: 4, dryRun: false }, deps()), /past the method's 3 runs/);
  });

  it('a request past the bound', async () => {
    mkdirSync(join(root, RUNS_DIR), { recursive: true });
    for (let i = 0; i < 12; i += 1) writeFileSync(join(root, RUNS_DIR, `x-${String(i)}.run.json`), '{}');
    await expect(send({ pair, run: 1, dryRun: false }, deps())).rejects.toThrow(/bound is 12/);
    expect(calls).toEqual([]);
  });

  it('a pair and run already counted', async () => {
    await send({ pair, run: 1, dryRun: false }, deps());
    calls = [];
    const before = written();
    await expect(send({ pair, run: 1, dryRun: false }, deps())).rejects.toThrow(/already records a counted review/);
    expect(calls).toEqual([]);
    expect(written()).toEqual(before);
  });

  it('a third attempt at a run that did not count', async () => {
    stream = () => streamOf({ model: 'claude-other' });
    await send({ pair, run: 1, dryRun: false }, deps());
    await send({ pair, run: 1, dryRun: false }, deps());
    expect(written()).toEqual([
      `${pair}-run1.attempt-1.md`, `${pair}-run1.attempt-1.run.json`, `${pair}-run1.attempt-1.session.jsonl`,
      `${pair}-run1.md`, `${pair}-run1.run.json`, `${pair}-run1.session.jsonl`,
    ]);
    calls = [];
    await expect(send({ pair, run: 1, dryRun: false }, deps())).rejects.toThrow(/has had its 2 attempts/);
    expect(calls).toEqual([]);
  });

  it('a dry run sends nothing and writes nothing', async () => {
    const lines: string[] = [];
    await send({ pair, run: 1, dryRun: true }, deps({ log: (line) => lines.push(line) }));
    expect(calls).toEqual([]);
    expect(written()).toEqual([]);
    expect(lines.join('\n')).toMatch(/12 left under the bound of 12/);
  });
});

describe('what the tool is started with', () => {
  it('holds no key and no provider switch from the sender\'s own environment', async () => {
    await send({ pair, run: 1, dryRun: false }, deps());
    for (const call of calls) {
      expect(call.env).not.toHaveProperty('ANTHROPIC_API_KEY');
      expect(call.env).not.toHaveProperty('CLAUDE_CODE_USE_BEDROCK');
    }
    expect(claudeEnv({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_CODE_USE_VERTEX: '1', ANTHROPIC_BASE_URL: 'u', PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });

  it('gives no tools, names one model and no fallback, and sends the payload on stdin', async () => {
    const argv = claudeArgv(MODEL);
    expect(argv[argv.indexOf('--tools') + 1]).toBe('');
    expect(argv.filter((arg) => arg === '--model')).toHaveLength(1);
    expect(argv[argv.indexOf('--model') + 1]).toBe(MODEL);
    expect(argv).not.toContain('--fallback-model');
    expect(argv).not.toContain('--bare');
    await send({ pair, run: 1, dryRun: false }, deps());
    const review = calls.find((call) => call.args[0] !== '--version');
    expect(review?.args).toEqual(argv);
    expect(review?.stdin).toContain(`<<<BEGIN REVIEW BUNDLE ${nonceFor(pair)}>>>`);
  });

  it('holds no path to an API', () => {
    const dir = join(import.meta.dirname, '..');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8');
      expect(source, file).not.toMatch(/https?:\/\/|api\.anthropic|fetch\(/);
    }
  });
});

describe('what a run writes', () => {
  function manifest(): Record<string, unknown> {
    return JSON.parse(readFileSync(join(root, RUNS_DIR, `${pair}-run1.run.json`), 'utf8')) as Record<string, unknown>;
  }

  it('a counted run writes three files under the runs folder and none elsewhere', async () => {
    const reviewsBefore = readdirSync(join(root, 'docs/reviews')).sort();
    const result = await send({ pair, run: 1, dryRun: false }, deps());
    expect(result.outcome).toBe('counted');
    expect(written()).toEqual([`${pair}-run1.md`, `${pair}-run1.run.json`, `${pair}-run1.session.jsonl`]);
    expect(readdirSync(join(root, 'docs/reviews')).sort()).toEqual(reviewsBefore);
    expect(readFileSync(join(root, RUNS_DIR, `${pair}-run1.md`), 'utf8')).toBe(reply);
    expect(manifest()).toMatchObject({ outcome: 'counted', modelReported: MODEL, vendor: 'anthropic', run: 1, attempt: 1 });
    expect(readFileSync(join(root, RUNS_DIR, `${pair}-run1.session.jsonl`), 'utf8')).not.toContain('A finding.');
  });

  it.each([
    ['an answer from another model', () => streamOf({ model: 'claude-other' }), 'FAILED'],
    ['a tool step', () => streamOf({ extra: [{ type: 'assistant', message: { model: MODEL, content: [{ type: 'tool_use', name: 'Bash' }] } }] }), 'FAILED'],
    ['a tool\'s result', () => streamOf({ extra: [{ type: 'user', message: {} }] }), 'FAILED'],
    ['a stream event it does not know', () => streamOf({ extra: [{ type: 'stream_event' }] }), 'FAILED'],
    ['an init that lists a tool', () => streamOf({ tools: ['Read'] }), 'FAILED'],
    ['a short input count', () => streamOf({ input: 10 }), 'INTEGRITY_FAILED'],
  ])('%s is not counted', async (_why, make, expected) => {
    stream = make;
    const result = await send({ pair, run: 1, dryRun: false }, deps());
    expect(result.outcome).toBe(expected);
    expect(manifest().outcome).toBe(expected);
  });

  it('a missing echo is not counted', async () => {
    reply = 'No echo here.';
    expect((await send({ pair, run: 1, dryRun: false }, deps())).outcome).toBe('INTEGRITY_FAILED');
  });

  it('a timeout is not counted', async () => {
    const timedOut = deps({
      runCli: (options) => {
        calls.push(options);
        return Promise.resolve({ exitCode: null, timedOut: true, stdout: '', stderr: '' });
      },
    });
    expect((await send({ pair, run: 1, dryRun: false }, timedOut)).outcome).toBe('FAILED');
  });

  it('a run under a key is not counted, and says the unit stops', async () => {
    stream = () => streamOf({ keySource: 'ANTHROPIC_API_KEY' });
    const result = await send({ pair, run: 1, dryRun: false }, deps());
    expect(result).toEqual({ outcome: 'FAILED', billed: true });
  });

  it('a reply that holds a secret variable\'s value is not written', async () => {
    const key = 'sk-ant-api03-not-a-real-key-0123456789abcdefghij';
    reply = `${echo(pair)}\n${key}`;
    const result = await send({ pair, run: 1, dryRun: false }, deps());
    expect(result.outcome).toBe('FAILED');
    expect(written()).toEqual([`${pair}-run1.run.json`]);
    expect(readFileSync(join(root, RUNS_DIR, `${pair}-run1.run.json`), 'utf8')).not.toContain(key);
  });

  it('records the method\'s hash, and the payload\'s', async () => {
    await send({ pair, run: 1, dryRun: false }, deps());
    const method = readFileSync(join(root, 'docs/proof/r99/method.md'), 'utf8');
    expect(manifest().methodSha256).toBe(methodSha256(method));
    expect(prepare({ pair, run: 2, dryRun: false }, deps()).entry.payloadSha256).toBe(manifest().payloadSha256);
  });
});

describe('the stream reader', () => {
  it('names a fault for a second model anywhere in the run, though the reply names the one asked for', () => {
    const lines = streamOf().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    const result = lines[lines.length - 1];
    if (result === undefined) throw new Error('the stream has a result');
    result.modelUsage = { [MODEL]: {}, 'claude-side': {} };
    const run = parseClaudeStream(lines.map((line) => JSON.stringify(line)).join('\n'), MODEL);
    expect(run.faults).toContain(`the run names a model other than ${MODEL} (claude-side)`);
  });
});
