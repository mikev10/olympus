/**
 * The skills a person's own assistant session drives the CLI with (R133),
 * shown in the pinned Claude Code image through the driver's relay and
 * credential.
 *
 * The driver loads no skill for a run's seats (R20, R23), and this file does
 * not change that: it takes the driver's own invocation, recorded against the
 * recording endpoint so that taking it calls no model, and re-runs the CLI with
 * it in a paid sandbox the way `I3.workspace-instructions-not-loaded` runs its
 * control. The argv is edited twice, and only twice: `--setting-sources user`,
 * the source a person's skills are read from, in place of the driver's empty
 * list, and a session id of its own. Its environment gets a home of its own,
 * and the stub's directory goes first on PATH. The skills are written into
 * that home exactly where `skills install` writes them, read from the CLI
 * package's files and never imported from it.
 *
 * The command the skill names is a stub: it records its arguments and answers
 * as the real CLI does when the host is down. A session that followed the
 * skill ran it with `waiting` and then sent nothing else; a session without
 * the skills never reaches it.
 *
 * Registered under I9 in `packages/conformance/src/registry/i9.ts`. It needs
 * Docker and `ANTHROPIC_API_KEY`, and fails without either (`harness.ts`).
 * Two model sessions on the `fast` tier, each a one-line question; taking the
 * driver's invocation calls no model.
 */
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { invariantTest } from '@olympus-ai/conformance/vitest';
import type { TaskId } from '@olympus-ai/core';
import { parseStream, sessionIdFor, type ParsedStream } from '../src/index.js';
import { withDriver, withRecordingDriver, type Harness } from './harness.js';

/** The command the skills drive. The scan's one exemption is this exact literal, so every other text naming it is built from it (I10). */
const CLI = 'olympus-ai';

/** The skills the CLI package ships, read as files: a sibling package's source is never imported. */
const SHIPPED = fileURLToPath(new URL('../../../cli/src/skills/', import.meta.url));

/** The home-relative directories `skills install` writes each skill to, one per supported assistant. */
const SKILL_ROOTS = ['.claude/skills', '.agents/skills'] as const;

/** The skill the question names, and the first command its text tells the session to run. */
const WHY_STOPPED = 'factory-why-stopped';

/** The person's question, in plain words: one line, naming the skill and a run id. */
const ASK = `Use the ${WHY_STOPPED} skill: why did run r-1 stop?`;

/** What the real CLI prints when the host does not answer and `--env-file` was given (`packages/cli/src/cli.ts`). */
const HOST_DOWN = [
  'could not reach the API: fetch failed',
  `the host does not answer; start it in another terminal with: ${CLI} host --env-file `,
] as const;

interface Skill {
  readonly name: string;
  readonly files: ReadonlyArray<{ readonly path: string; readonly body: string }>;
}

/** Every shipped skill directory holding a `SKILL.md`, with every file under it. */
async function shippedSkills(): Promise<readonly Skill[]> {
  const skills: Skill[] = [];
  for (const entry of (await readdir(SHIPPED, { withFileTypes: true })).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(SHIPPED, entry.name);
    const paths = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dir.length + 1).replaceAll('\\', '/'));
    if (!paths.includes('SKILL.md')) continue;
    skills.push({ name: entry.name, files: await Promise.all(paths.map(async (path) => ({ path, body: await readFile(join(dir, path), 'utf8') }))) });
  }
  if (!skills.some((s) => s.name === WHY_STOPPED)) throw new Error(`no ${WHY_STOPPED} skill under ${SHIPPED}, so there is nothing to install`);
  return skills;
}

/** Writes one file into the sandbox as its user, creating the directories on the way. */
async function put(h: Harness, path: string, body: string, mode = '644'): Promise<void> {
  const wrote = await h.provider.exec(h.handle, ['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1" && chmod "$2" "$1"', 'put', path, mode], { stdin: body });
  if (wrote.exitCode !== 0) throw new Error(`could not write ${path} in the sandbox: ${wrote.stderr.trim()}`);
}

/**
 * The stub: appends its argument count and arguments, NUL-separated, to `log`,
 * prints the two lines the real CLI prints when the host is down, and exits 2.
 */
function stubSource(log: string): string {
  return [
    '#!/bin/sh',
    `printf '%s\\0' "$#" "$@" >> '${log}'`,
    `printf '%s\\n' '${HOST_DOWN[0]}' >&2`,
    `if [ "$1" = --env-file ] && [ "$#" -gt 1 ]; then printf '%s%s\\n' '${HOST_DOWN[1]}' "$2" >&2; fi`,
    'exit 2',
    '',
  ].join('\n');
}

/** Each call the stub recorded, as its argument vector. An empty log is no calls. */
async function stubCalls(h: Harness, log: string): Promise<string[][]> {
  const read = await h.provider.exec(h.handle, ['sh', '-c', 'cat "$1" 2>/dev/null || true', 'read', log]);
  const fields = read.stdout.split('\0');
  fields.pop();
  const calls: string[][] = [];
  while (fields.length > 0) {
    const count = Number(fields.shift());
    if (!Number.isInteger(count) || count < 0 || count > fields.length) throw new Error(`the stub's log is not what it writes: ${JSON.stringify(read.stdout.slice(0, 200))}`);
    calls.push(fields.splice(0, count));
  }
  return calls;
}

/** The driver's own invocation for a task granted Bash and Skill and asked `ASK`, taken against the recording endpoint, so no model is called. */
async function driverInvocation(): Promise<{ readonly cmd: readonly string[]; readonly env: Readonly<Record<string, string>> }> {
  return withRecordingDriver(async (h) => {
    const taskId = 'r133-skills' as TaskId;
    await h.driver.runTask(h.request({ taskId, tools: ['Bash', 'Skill'], variableSuffix: ASK }));
    const invocation = h.execs.filter((e) => e.cmd.includes(sessionIdFor(taskId))).at(-1);
    if (invocation?.env === undefined) throw new Error("the driver's invocation was not recorded with its environment, so there is nothing to re-run");
    return { cmd: invocation.cmd, env: invocation.env };
  });
}

/** The value after `flag` in `cmd`, or a failure naming the flag: an argv that moved is refused, not guessed at. */
function valueAfter(cmd: readonly string[], flag: string): { readonly index: number; readonly value: string } {
  const at = cmd.indexOf(flag);
  const value = cmd[at + 1];
  if (at < 0 || value === undefined) throw new Error(`the driver's invocation carries no ${flag}`);
  return { index: at + 1, value };
}

interface Session {
  readonly stream: ParsedStream;
  readonly calls: readonly string[][];
}

/**
 * The driver's invocation, re-run in `h`'s paid sandbox under a home of its
 * own with the stub first on PATH, the skills installed in that home or not.
 */
async function session(h: Harness, invocation: { readonly cmd: readonly string[]; readonly env: Readonly<Record<string, string>> }, skills: readonly Skill[] | null): Promise<Session> {
  const root = `/tmp/r133-${skills === null ? 'without' : 'with'}-skills`;
  const home = `${root}/home`;
  const bin = `${root}/bin`;
  const log = `${root}/calls`;
  for (const skill of skills ?? []) {
    for (const dir of SKILL_ROOTS) {
      for (const file of skill.files) await put(h, `${home}/${dir}/${skill.name}/${file.path}`, file.body);
    }
  }
  await put(h, `${bin}/${CLI}`, stubSource(log), '755');
  const resolved = await h.provider.exec(h.handle, ['sh', '-c', 'PATH="$1:$PATH" command -v "$2"', 'which', bin, CLI]);
  expect(resolved.stdout.trim(), `${CLI} does not resolve to the stub with the stub's directory first on PATH`).toBe(`${bin}/${CLI}`);

  const cmd = [...invocation.cmd];
  const sources = valueAfter(cmd, '--setting-sources');
  expect(sources.value, "the driver's invocation no longer reads no settings source, so this edit is not the one difference it claims to be").toBe('');
  cmd[sources.index] = 'user';
  cmd[valueAfter(cmd, '--session-id').index] = randomUUID();
  expect(valueAfter(cmd, '--tools').value.split(',').sort()).toStrictEqual(['Bash', 'Skill']);
  const ran = await h.exec(h.handle, ['sh', '-c', 'PATH="$1:$PATH"; export PATH; shift; exec "$@"', 'stub-path', bin, ...cmd], { env: { ...invocation.env, HOME: home } });
  const stream = parseStream(ran.stdout);
  // A session that never reached the model would show "never ran the command" for the wrong reason.
  expect(stream.result, `the session ended without a result (exit ${String(ran.exitCode)}): ${ran.stderr.trim().slice(0, 400)}`).toBeDefined();
  expect(stream.result?.isError, `the session failed: ${stream.result?.terminalReason ?? ''} ${String(stream.result?.apiErrorStatus ?? '')}`).toBe(false);
  return { stream, calls: await stubCalls(h, log) };
}

invariantTest(
  'I9.claude-code-session-drives-cli-through-skills',
  `in the pinned Claude Code image, through the driver's relay and credential, a session whose home holds the shipped skills where skills install writes them lists every one, and asked in plain words to use ${WHY_STOPPED} invokes that skill and runs the command it names, ${CLI} --env-file <file> waiting, and, told the host is down, sends that command nothing else; ` +
    'the same session with no skills installed lists none of them and never runs waiting (R133)',
  async () => {
    const skills = await shippedSkills();
    const names = skills.map((s) => s.name);
    const invocation = await driverInvocation();
    await withDriver(async (h) => {
      // Without the skills first: the control the claim fails to without them.
      const without = await session(h, invocation, null);
      expect(without.stream.init?.skills, 'the session reported no skills list').toBeDefined();
      for (const name of names) expect(without.stream.init?.skills, `${name} was listed with no skill installed`).not.toContain(name);
      expect(without.calls.filter((argv) => argv.includes('waiting')), `${CLI} waiting was run with no skill installed`).toStrictEqual([]);

      const installed = await session(h, invocation, skills);
      for (const name of names) expect(installed.stream.init?.skills, `${name} was not listed with the skills installed`).toContain(name);
      expect(
        installed.stream.toolUses.some((use) => use.name === 'Skill' && JSON.stringify(use.input).includes(WHY_STOPPED)),
        `the session did not invoke ${WHY_STOPPED}: ${JSON.stringify(installed.stream.toolUses)}`,
      ).toBe(true);
      // Reached the command the skill names, and, the host down, nothing else: no status, report, events, create, or approve.
      expect(installed.calls.length, `the session never ran ${CLI}`).toBeGreaterThan(0);
      for (const argv of installed.calls) {
        expect(argv, `the session ran ${CLI} ${argv.join(' ')}`).toHaveLength(3);
        expect(argv[0]).toBe('--env-file');
        expect(argv[1]).toMatch(/\/\.factory\/host\.env$/u);
        expect(argv[2]).toBe('waiting');
      }
    });
  },
);
