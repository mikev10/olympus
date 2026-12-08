import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENT_DEFINITION,
  AGENT_FILE,
  AGY_MODEL,
  AGY_OUTPUT_TOKENS,
  type AGY_SETTINGS,
  SUBSCRIPTION_PAYLOAD_BYTES,
  agyArgv,
  agyEnv,
  agyStdin,
  buildAgyScratch,
  parseAgyOutput,
  resolveAgy,
} from '../agy.ts';
import { listRecursive } from '../scratch.ts';

describe('the Antigravity CLI request (D-TOOLING-35)', () => {
  it('asks for the pinned model at the pinned thinking level', () => {
    expect(AGY_MODEL).toBe('gemini-4-neon-medium');
  });

  it('draws the payload line under the 191,580 bytes the CLI was measured to keep', () => {
    expect(SUBSCRIPTION_PAYLOAD_BYTES).toBe(180_000);
    expect(SUBSCRIPTION_PAYLOAD_BYTES).toBeLessThan(191_580);
  });

  it('reads the message from stdin, names the model and the agent, and carries no prompt in argv', () => {
    const argv = agyArgv();
    expect(argv.slice(0, 4)).toEqual(['--input-format', 'stream-json', '--output-format', 'stream-json']);
    expect(argv[argv.indexOf('--model') + 1]).toBe(AGY_MODEL);
    expect(argv[argv.indexOf('--agent') + 1]).toBe('reviewer');
    expect(argv).not.toContain('-p');
    expect(argv).not.toContain('--dangerously-skip-permissions');
  });

  it('denies every action the CLI documents, and asks before any tool', () => {
    const argv = agyArgv();
    // JSON-parse boundary: the settings this module just serialized.
    const settings = JSON.parse(argv[argv.indexOf('--settings') + 1] ?? '') as typeof AGY_SETTINGS;
    expect(settings.toolPermission).toBe('strict');
    expect([...settings.permissions.deny].sort()).toEqual(
      ['command(*)', 'download_url(*)', 'execute_url(*)', 'mcp(*)', 'read_file(*)', 'read_url(*)', 'write_file(*)'],
    );
    expect(settings.permissions).not.toHaveProperty('allow');
  });

  it('defines an agent with no tools, which is not a subagent', () => {
    expect(AGENT_DEFINITION).toContain('\ntools: []\n');
    expect(AGENT_DEFINITION).toContain('\nsubagent: false\n');
    expect(AGENT_DEFINITION).toContain('name: reviewer');
  });

  it('puts the whole payload in one JSON line', () => {
    const payload = 'line one\nline "two"\n<<<END>>>\n';
    const stdin = agyStdin(payload);
    expect(stdin.endsWith('\n')).toBe(true);
    expect(stdin.trimEnd()).not.toContain('\n');
    expect(JSON.parse(stdin)).toEqual({ event: 'user', message: { content: payload } });
  });

  it('gives the CLI a home that is the scratch folder, and no variable of the parent but SYSTEMROOT', () => {
    const env = agyEnv('C:\\scratch\\home', { SYSTEMROOT: 'C:\\Windows', GEMINI_API_KEY: 'k', PATH: 'p', USERPROFILE: 'C:\\Users\\x' });
    expect(env).toEqual({ USERPROFILE: 'C:\\scratch\\home', HOME: 'C:\\scratch\\home', SYSTEMROOT: 'C:\\Windows' });
    expect(agyEnv('/s/home', {})).toEqual({ USERPROFILE: '/s/home', HOME: '/s/home' });
  });
});

describe('resolveAgy', () => {
  const present = (): boolean => true;
  const absent = (): boolean => false;

  it('finds the place Google\'s installer uses on Windows', () => {
    expect(resolveAgy({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\Users\\x', present)).toBe(join('C:\\L', 'agy', 'bin', 'agy.exe'));
  });

  it('is null when the CLI is not installed, which is not an error', () => {
    expect(resolveAgy({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\Users\\x', absent)).toBeNull();
    expect(resolveAgy({}, 'win32', 'C:\\Users\\x', present)).toBeNull();
    expect(resolveAgy({}, 'linux', '/home/x', absent)).toBeNull();
  });

  it('takes AGY_BIN over the default, and refuses one that names no file', () => {
    expect(resolveAgy({ AGY_BIN: '/opt/agy' }, 'linux', '/home/x', present)).toBe('/opt/agy');
    expect(() => resolveAgy({ AGY_BIN: '/opt/agy' }, 'linux', '/home/x', absent)).toThrow(/AGY_BIN/);
  });
});

describe('buildAgyScratch', () => {
  it('builds an empty home and a work folder holding the agent definition alone', () => {
    const scratch = buildAgyScratch();
    try {
      expect(listRecursive(scratch.configHome)).toEqual([]);
      expect(listRecursive(scratch.workDir)).toEqual([AGENT_FILE]);
      expect(readFileSync(join(scratch.workDir, AGENT_FILE), 'utf8')).toBe(AGENT_DEFINITION);
    } finally {
      rmSync(scratch.root, { recursive: true, force: true });
    }
    expect(existsSync(scratch.root)).toBe(false);
  });
});

describe('parseAgyOutput', () => {
  const line = (event: unknown): string => JSON.stringify(event);
  const usage = { input_tokens: 41869, output_tokens: 30573, thinking_tokens: 27662, cache_read_tokens: 0, total_tokens: 72442 };
  const init = line({ event: 'init', conversation_id: 'c-1', init: { model: 'gemini-4-neon-medium', tools: ['run_command'] } });
  const user = line({ event: 'step_update', step_update: { step_index: 0, state: 'DONE', step_type: 'user_input' } });
  const answer = line({ event: 'step_update', step_update: { step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'ok' } });
  const result = line({ event: 'result', result: { status: 'SUCCESS', response: 'the review', usage } });

  it('reads the model, the status, the reply, and the counts of a plain run, with no tool step', () => {
    expect(parseAgyOutput([init, user, answer, result].join('\n'))).toEqual({
      reply: 'the review',
      model: 'gemini-4-neon-medium',
      status: 'SUCCESS',
      usage,
      toolSteps: 0,
      toolNames: [],
      conversationId: 'c-1',
      faults: [],
    });
  });

  it('finds a fault in a stream it cannot read whole (D-TOOLING-36)', () => {
    const faults = (lines: readonly string[]): readonly string[] => parseAgyOutput(lines.join('\n')).faults;
    expect(faults([init, user, answer, result])).toEqual([]);
    expect(faults([init, user, 'not json', answer, result])).toEqual(['1 line of the stream is not a JSON object']);
    expect(faults([init, user, '[1]', '7', answer, result])).toEqual(['2 lines of the stream are not JSON objects']);
    const renamed = line({ event: 'tool_call', tool_call: { name: 'run_command' } });
    expect(faults([init, user, renamed, line({ step: 1 }), answer, result])).toEqual([
      'the stream holds events this runner does not know (none, tool_call)',
    ]);
  });

  it('finds a fault where the message or the reply is not among the steps, so no steps is not no tools', () => {
    const faults = (lines: readonly string[]): readonly string[] => parseAgyOutput(lines.join('\n')).faults;
    expect(faults([init, result])).toEqual(['the stream has no user_input step', 'the stream has no agent_response step']);
    expect(faults([init, user, result])).toEqual(['the stream has no agent_response step']);
  });

  it('finds a fault in a reply that was cut, or whose length nobody reported', () => {
    const ended = (response: string, counts: Record<string, number>): readonly string[] =>
      parseAgyOutput([init, user, answer, line({ event: 'result', result: { status: 'SUCCESS', response, usage: counts } })].join('\n')).faults;
    expect(ended('a review <truncated 52748 bytes> and more', usage)).toEqual(["the reply holds the CLI's truncation marker"]);
    expect(ended('a review', { ...usage, output_tokens: AGY_OUTPUT_TOKENS })).toEqual([
      `the reply used all ${String(AGY_OUTPUT_TOKENS)} output tokens a reply may, so it may be cut`,
    ]);
    expect(ended('a review', { ...usage, output_tokens: AGY_OUTPUT_TOKENS - 1 })).toEqual([]);
    expect(ended('a review', { input_tokens: 5 })).toEqual(['the result reports no output token count']);
  });

  it('does not count the tools the CLI lists in init: only a step is a tool the model reached for', () => {
    expect(parseAgyOutput([init, result].join('\n')).toolSteps).toBe(0);
  });

  it('counts each tool step once across its updates, refused or not, and names them', () => {
    const tool = (index: number, state: string, name: string): string =>
      line({ event: 'step_update', step_update: { step_index: index, state, step_type: 'tool', tool_name: name } });
    const parsed = parseAgyOutput(
      [init, user, tool(2, 'ACTIVE', 'read_file'), tool(2, 'ERROR', 'read_file'), tool(4, 'ACTIVE', 'run_command'), tool(4, 'DONE', 'run_command'), result].join('\r\n'),
    );
    expect(parsed.toolSteps).toBe(2);
    expect(parsed.toolNames).toEqual(['read_file', 'run_command']);
  });

  it('counts a step of a kind it does not know, or of no kind, as a tool', () => {
    const odd = line({ event: 'step_update', step_update: { step_index: 3, state: 'DONE', step_type: 'browser' } });
    const none = line({ event: 'step_update', step_update: { step_index: 5, state: 'DONE' } });
    expect(parseAgyOutput([init, odd, none, result].join('\n')).toolSteps).toBe(2);
  });

  it('reports nothing it was not given: no result, an empty reply, and lines that are not JSON', () => {
    expect(parseAgyOutput('')).toMatchObject({ reply: null, model: null, status: null, usage: null, toolSteps: 0, toolNames: [], conversationId: null });
    const empty = line({ event: 'result', result: { status: 'SUCCESS', response: '  \n' } });
    expect(parseAgyOutput(['not json', init, empty].join('\n'))).toMatchObject({ reply: null, status: 'SUCCESS', usage: null });
  });

  it('keeps only the numbers of the usage it is given', () => {
    const odd = line({ event: 'result', result: { status: 'SUCCESS', response: 'r', usage: { input_tokens: 5, note: 'text', nested: { a: 1 } } } });
    expect(parseAgyOutput(odd).usage).toEqual({ input_tokens: 5 });
  });
});
