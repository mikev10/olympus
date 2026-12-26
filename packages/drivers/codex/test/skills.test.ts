/**
 * The skills a person's own assistant session drives the CLI with (R133),
 * shown in the pinned Codex image through the driver's relay and credential.
 *
 * The driver loads no skill for a run's seats (R20, R23), and this file does
 * not change that: it takes the driver's own arguments, recorded from its
 * inspection, which calls no model, and re-runs the CLI with them under a home
 * of its own. One argument is edited, and only one: `skills.include_instructions`
 * is turned back on, since the driver turns it off so that no seat is told of a
 * skill. The skills are written into that home exactly where `skills install`
 * writes them, read from the CLI package's files and never imported from it.
 *
 * That the session lists them is read from the request it sends, captured by
 * the driver's own inspection on the sandbox's loopback with the home swapped
 * for one holding the skills or not: the CLI reports no skill list of its own.
 * The command the skill names is a stub first on PATH, by the home's profile
 * as well, since the CLI runs commands in a login shell: it records its
 * arguments and answers as the real CLI does when the host is down. A session
 * that followed the skill ran it with `waiting` and then sent nothing else; a
 * session without the skills never reaches it.
 *
 * Registered under I9 in `packages/conformance/src/registry/i9.ts`. It needs
 * Docker and `OPENAI_API_KEY`, and fails without either (`harness.ts`). Two
 * model sessions on the `fast` tier, each a one-line question; the two
 * inspections call no model.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { invariantTest } from '@olympus-ai/conformance/vitest';
import type { TaskId } from '@olympus-ai/core';
import { CAPTURE_NONCE_VARIABLE, HOMES_DIR, KEY_PLACEHOLDER, KEY_VARIABLE, RELAY_URL_VARIABLE, capturedFrom, parseEvents, shellQuote, type ParsedEvents } from '../src/index.js';
import { WORKDIR, withDriver, type Harness } from './harness.js';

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

/** The setting the driver turns off so that no seat is told of a skill, as its argv spells it. */
const SKILLS_OFF = 'skills.include_instructions=false';

/** The line of the driver's inspection script that makes the session's fresh home. */
const FRESH_HOME = `home="$(mktemp -d ${HOMES_DIR}/h.XXXXXX)"`;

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

/** The model provider the driver's arguments define, read from them: the run's base URL is set under its name. */
function providerOf(args: readonly string[]): string {
  const setting = args.find((arg) => arg.startsWith('model_provider='));
  if (setting === undefined) throw new Error("the driver's arguments name no model_provider");
  const id: unknown = JSON.parse(setting.slice('model_provider='.length));
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(id)) throw new Error(`the driver's model_provider is not a plain name: ${setting}`);
  return id;
}

interface Session {
  /** The Responses request body the session would send first, as the driver's inspection captured it. */
  readonly request: string;
  readonly events: ParsedEvents;
  readonly calls: readonly string[][];
}

/**
 * The driver's inspection and the run it stands for, each under a fresh home
 * holding a copy of `template`, with the skills installed in it or not and the
 * stub first on PATH for the run, in a login shell too.
 */
async function session(h: Harness, inspection: { readonly cmd: readonly string[]; readonly env: Readonly<Record<string, string>> }, skills: readonly Skill[] | null): Promise<Session> {
  const root = `${HOMES_DIR}/r133-${skills === null ? 'without' : 'with'}-skills`;
  const template = `${root}/home`;
  const bin = `${root}/bin`;
  const log = `${root}/calls`;
  for (const skill of skills ?? []) {
    for (const dir of SKILL_ROOTS) {
      for (const file of skill.files) await put(h, `${template}/${dir}/${skill.name}/${file.path}`, file.body);
    }
  }
  await put(h, `${bin}/${CLI}`, stubSource(log), '755');
  // The CLI runs each command in a login shell, whose /etc/profile sets PATH afresh: the home's own
  // profile puts the stub first, as a person's profile puts an installed command on their PATH.
  await put(h, `${template}/.profile`, `PATH=${shellQuote(bin)}:"$PATH"\nexport PATH\n`);
  const resolved = await h.provider.exec(h.handle, ['bash', '-lc', `command -v ${CLI}`], { env: { HOME: template } });
  expect(resolved.stdout.trim(), `${CLI} does not resolve to the stub in a login shell under the session's home`).toBe(`${bin}/${CLI}`);

  const [shell, flag, script, name, ...driverArgs] = inspection.cmd;
  if (shell !== 'sh' || flag !== '-c' || script === undefined || name === undefined || !script.includes(FRESH_HOME)) {
    throw new Error("the driver's inspection is not the script this file edits, so the edit below would not be the one difference it claims to be");
  }
  const off = driverArgs.indexOf(SKILLS_OFF);
  expect(off, `the driver's arguments no longer carry ${SKILLS_OFF}`).toBeGreaterThanOrEqual(0);
  const args = driverArgs.map((arg, i) => (i === off ? 'skills.include_instructions=true' : arg));
  const copy = `cp -R ${shellQuote(`${template}/.`)} "$home"/`;

  // What the session sends, captured on loopback by the driver's own inspection: no model is called.
  const nonce = inspection.env[CAPTURE_NONCE_VARIABLE];
  if (nonce === undefined) throw new Error("the driver's inspection was recorded without its nonce");
  const inspected = await h.provider.exec(h.handle, [shell, flag, script.replace(FRESH_HOME, `${FRESH_HOME}\n${copy}`), name, ...args], { env: inspection.env });
  const captured = capturedFrom(inspected.stdout, nonce);
  if ('missing' in captured) throw new Error(`the session could not be inspected: ${captured.missing}; ${inspected.stderr.trim().slice(0, 400)}`);
  const request = captured.requests.find((r) => r.method === 'POST' && (r.url.split('?')[0] ?? '').endsWith('/responses'))?.body;
  if (request == null) throw new Error('the inspection captured no Responses request');

  // The run: the same arguments, through the driver's relay, as the driver's own run wraps them.
  const run = [
    'set -eu',
    `home="$(mktemp -d ${HOMES_DIR}/h.XXXXXX)"`,
    copy,
    `export HOME="$home" CODEX_HOME="$home" PATH=${shellQuote(bin)}:"$PATH"`,
    `cd ${shellQuote(WORKDIR)}`,
    `exec codex exec -c "model_providers.${providerOf(args)}.base_url=\\"\${${RELAY_URL_VARIABLE}}/v1\\"" "$@"`,
  ].join('\n');
  const ran = await h.provider.exec(h.handle, ['sh', '-c', run, 'driver', ...args], { env: { [KEY_VARIABLE]: KEY_PLACEHOLDER } });
  const events = parseEvents(ran.stdout);
  const usage = events.usage;
  console.log(
    `[model-cost] ${expect.getState().currentTestName ?? ''} (${skills === null ? 'without' : 'with'} skills): ` +
      (usage === undefined ? 'no usage reported' : `in ${String(usage.inputTokens)} (cached ${String(usage.cachedInputTokens)}), out ${String(usage.outputTokens)}`),
  );
  // A session that never reached the model would show "never ran the command" for the wrong reason.
  expect(events.threadId, `the CLI started no session (exit ${String(ran.exitCode)}): ${ran.stderr.trim().slice(-400)}`).toBeDefined();
  expect(events.failures, 'the session failed').toStrictEqual([]);
  expect(usage, `the session completed no turn (exit ${String(ran.exitCode)}): ${ran.stderr.trim().slice(-400)}`).toBeDefined();
  return { request, events, calls: await stubCalls(h, log) };
}

/** How the pinned CLI lists a skill to the model: `- <name>: <description> (file: ...)`. */
function listed(request: string, name: string): boolean {
  return request.includes(`- ${name}: `);
}

invariantTest(
  'I9.codex-session-drives-cli-through-skills',
  `in the pinned Codex image, through the driver's relay and credential, a session whose home holds the shipped skills where skills install writes them sends a request listing every one, and asked in plain words to use ${WHY_STOPPED} runs the command it names, ${CLI} --env-file <file> waiting, and, told the host is down, sends that command nothing else; ` +
    'the same session with no skills installed lists none of them and never runs waiting (R133)',
  async () => {
    const skills = await shippedSkills();
    const names = skills.map((s) => s.name);
    await withDriver({ relay: true }, async (h) => {
      const taskId = 'r133-skills' as TaskId;
      // The driver's own arguments for a task granted the shell and asked `ASK`, from its inspection: no model is called.
      await h.driver.inspect(h.request({ taskId, tools: ['exec_command', 'write_stdin'], variableSuffix: ASK }));
      const inspection = h.execs.at(-1);
      if (inspection?.env === undefined) throw new Error("the driver's inspection was not recorded with its environment, so there is nothing to re-run");
      const recorded = { cmd: inspection.cmd, env: inspection.env };

      // Without the skills first: the control the claim fails to without them.
      const without = await session(h, recorded, null);
      for (const name of names) expect(listed(without.request, name), `${name} was listed with no skill installed`).toBe(false);
      expect(without.calls.filter((argv) => argv.includes('waiting')), `${CLI} waiting was run with no skill installed`).toStrictEqual([]);

      const installed = await session(h, recorded, skills);
      for (const name of names) expect(listed(installed.request, name), `${name} was not listed with the skills installed`).toBe(true);
      // Reached the command the skill names, and, the host down, nothing else: no status, report, events, create, or approve.
      expect(installed.calls.length, `the session never ran ${CLI}; it ran ${JSON.stringify(installed.events.commands.map((c) => c.command))}`).toBeGreaterThan(0);
      for (const argv of installed.calls) {
        expect(argv, `the session ran ${CLI} ${argv.join(' ')}`).toHaveLength(3);
        expect(argv[0]).toBe('--env-file');
        expect(argv[1]).toMatch(/\/\.factory\/host\.env$/u);
        expect(argv[2]).toBe('waiting');
      }
    });
  },
);
