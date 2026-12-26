/**
 * The skills a person's own assistant session drives the CLI with (R133):
 * what `skills install` writes and refuses, what `init` and `host` start,
 * what a command says of skills of another version or of a host that does not
 * answer, and what each skill's own text holds it to.
 */
import { existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runCli, type CliIo } from '../src/cli.js';
import { RECORD, SHIPPED_SKILLS, SKILL_ROOTS, packageIdentity, shippedSkills } from '../src/skills.js';

/** The executable's name, spelled once and exactly: the I10 scan exempts it and nothing that embeds it. */
const CLI = 'olympus-ai';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'r133-home-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

interface Ran { readonly code: number; readonly out: string[]; readonly err: string[]; readonly sent: string[]; readonly started: string[][] }

async function cli(args: readonly string[], options: { fetch?: typeof fetch; host?: (args: readonly string[]) => Promise<number> } = {}): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const sent: string[] = [];
  const started: string[][] = [];
  const io: CliIo = {
    env: {},
    home,
    fetch: ((url: URL | string, init?: RequestInit) => {
      sent.push(String(url));
      return options.fetch === undefined ? Promise.resolve(new Response('{}', { status: 200 })) : options.fetch(url, init);
    }) as typeof fetch,
    out: (line) => { out.push(...line.split('\n')); },
    err: (line) => { err.push(...line.split('\n')); },
    host: (hostArgs) => {
      started.push([...hostArgs]);
      return options.host === undefined ? Promise.resolve(0) : options.host(hostArgs);
    },
  };
  const code = await runCli(args, io);
  return { code, out, err, sent, started };
}

/** Every skill directory the install should write, one per assistant per shipped skill. */
function expectedDirs(): string[] {
  return SKILL_ROOTS.flatMap((root) => shippedSkills().map((s) => join(home, ...root, s.name)));
}

function mtimes(): Map<string, number> {
  const out = new Map<string, number>();
  for (const dir of expectedDirs()) for (const f of readdirSync(dir)) out.set(join(dir, f), statSync(join(dir, f)).mtimeMs);
  return out;
}

describe('skills install', () => {
  test('writes every shipped skill where Claude Code and Codex each read them, with the bytes shipped, and names each directory', async () => {
    const ran = await cli(['skills', 'install']);
    expect(ran).toMatchObject({ code: 0, err: [], sent: [], started: [] });
    expect(ran.out).toEqual(expectedDirs().map((d) => `wrote ${d}`));
    for (const root of SKILL_ROOTS) {
      for (const skill of shippedSkills()) {
        for (const [rel, bytes] of skill.files) expect(readFileSync(join(home, ...root, skill.name, ...rel.split('/')))).toEqual(bytes);
        const record = JSON.parse(readFileSync(join(home, ...root, skill.name, RECORD), 'utf8')) as { package: string; version: string };
        expect(record).toMatchObject({ package: packageIdentity().name, version: packageIdentity().version });
      }
    }
  });

  test('a second run at the same version changes nothing, and says so', async () => {
    expect((await cli(['skills', 'install'])).code).toBe(0);
    const before = mtimes();
    await new Promise((done) => setTimeout(done, 30));
    const again = await cli(['skills', 'install']);
    expect(again.code).toBe(0);
    expect(again.out).toEqual([`the skills in ${home} are this version's already; nothing was written`]);
    expect(mtimes()).toEqual(before);
  });

  test('a skill it did not write is refused, by name, and nothing at all is written', async () => {
    const [first] = shippedSkills();
    if (first === undefined) throw new Error('no skill ships');
    const theirs = join(home, '.agents', 'skills', first.name);
    await mkdir(theirs, { recursive: true });
    await writeFile(join(theirs, 'SKILL.md'), 'the person\'s own skill\n');
    const ran = await cli(['skills', 'install']);
    expect(ran.code).toBe(1);
    expect(ran.err).toContain(`  ${theirs} holds a skill this command did not write`);
    expect(readFileSync(join(theirs, 'SKILL.md'), 'utf8')).toBe('the person\'s own skill\n');
    expect(existsSync(join(home, '.claude'))).toBe(false);
  });

  test('a skill it wrote that the person has since edited is refused, and the edit kept', async () => {
    expect((await cli(['skills', 'install'])).code).toBe(0);
    const [first] = shippedSkills();
    if (first === undefined) throw new Error('no skill ships');
    const edited = join(home, '.claude', 'skills', first.name, 'SKILL.md');
    await writeFile(edited, 'edited by the person\n');
    const ran = await cli(['skills', 'install']);
    expect(ran.code).toBe(1);
    expect(ran.err).toContain(`  ${dirname(edited)} has been changed since this command wrote it`);
    expect(readFileSync(edited, 'utf8')).toBe('edited by the person\n');
  });

  test('a skill it wrote at another version is replaced, and a file the old version had and this one does not is removed', async () => {
    expect((await cli(['skills', 'install'])).code).toBe(0);
    const [first] = shippedSkills();
    if (first === undefined) throw new Error('no skill ships');
    const dir = join(home, '.claude', 'skills', first.name);
    // An older install: another version, and a file this version does not ship.
    await writeFile(join(dir, 'old.md'), 'old\n');
    const record = JSON.parse(readFileSync(join(dir, RECORD), 'utf8')) as { files: Record<string, string> };
    const { createHash } = await import('node:crypto');
    await writeFile(join(dir, RECORD), JSON.stringify({ package: packageIdentity().name, version: '0.0.1', files: { ...record.files, 'old.md': createHash('sha256').update('old\n').digest('hex') } }));
    const ran = await cli(['skills', 'install']);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([`wrote ${dir}`]);
    expect(existsSync(join(dir, 'old.md'))).toBe(false);
    expect((JSON.parse(readFileSync(join(dir, RECORD), 'utf8')) as { version: string }).version).toBe(packageIdentity().version);
  });

  test('skills takes install and nothing else, and needs no server', async () => {
    expect((await cli(['skills'])).code).toBe(2);
    expect((await cli(['skills', 'remove'])).code).toBe(2);
    expect((await cli(['skills', 'install', 'extra'])).code).toBe(2);
  });
});

describe('skills of another version', () => {
  test('a command names them on stderr with the command that refreshes them, and still runs', async () => {
    expect((await cli(['skills', 'install'])).code).toBe(0);
    const [first] = shippedSkills();
    if (first === undefined) throw new Error('no skill ships');
    const dir = join(home, '.agents', 'skills', first.name);
    const record = JSON.parse(readFileSync(join(dir, RECORD), 'utf8')) as Record<string, unknown>;
    await writeFile(join(dir, RECORD), JSON.stringify({ ...record, version: '5.0.0' }));
    const ran = await cli(['--url', 'http://127.0.0.1:1', '--token', 't', 'status', 'run-1']);
    expect(ran.code).toBe(0);
    expect(ran.sent).toHaveLength(1);
    expect(ran.err).toEqual([`the assistant skills installed for ${CLI} are another version's; refresh them with: ${CLI} skills install`, `  ${dir} (5.0.0)`]);
  });

  test('skills of this version, or none, say nothing', async () => {
    expect((await cli(['--url', 'http://127.0.0.1:1', '--token', 't', 'status', 'run-1'])).err).toEqual([]);
    expect((await cli(['skills', 'install'])).code).toBe(0);
    expect((await cli(['--url', 'http://127.0.0.1:1', '--token', 't', 'status', 'run-1'])).err).toEqual([]);
  });
});

describe('init and host start the install\'s own host program', () => {
  test('init passes its setup flags through, and installs no skill without --skills, naming the command instead', async () => {
    const ran = await cli(['init', '--base-branch', 'main', '--repository', '/r', '--config-dir', '/c']);
    expect(ran.code).toBe(0);
    expect(ran.started).toEqual([['init', '--base-branch', 'main', '--repository', '/r', '--config-dir', '/c']]);
    expect(existsSync(join(home, '.claude'))).toBe(false);
    expect(existsSync(join(home, '.agents'))).toBe(false);
  });

  test('init --skills installs the skills once setup has succeeded', async () => {
    const ran = await cli(['init', '--base-branch', 'main', '--skills']);
    expect(ran.code).toBe(0);
    expect(ran.started).toEqual([['init', '--base-branch', 'main']]);
    expect(ran.out).toEqual(expectedDirs().map((d) => `wrote ${d}`));
  });

  test('init --skills installs nothing when setup refused, and returns setup\'s exit code', async () => {
    const ran = await cli(['init', '--base-branch', 'main', '--skills'], { host: () => Promise.resolve(1) });
    expect(ran.code).toBe(1);
    expect(existsSync(join(home, '.claude'))).toBe(false);
  });

  test('host passes --env-file, and returns the host\'s exit code whatever it is', async () => {
    const ran = await cli(['--env-file', '/f/host.env', 'host'], { host: () => Promise.resolve(7) });
    expect(ran.code).toBe(7);
    expect(ran.started).toEqual([['--env-file', '/f/host.env']]);
    expect(ran.sent).toEqual([]);
  });
});

describe('a host that does not answer', () => {
  test('is said with the command that starts it, and nothing more is sent', async () => {
    const env = join(home, 'host.env');
    await writeFile(env, 'FACTORY_LISTEN_PORT=1\nFACTORY_API_TOKEN=t\n');
    const ran = await cli(['--env-file', env, 'waiting'], { fetch: () => Promise.reject(new TypeError('fetch failed')) });
    expect(ran.code).toBe(2);
    expect(ran.sent).toHaveLength(1);
    expect(ran.err).toEqual(['could not reach the API: fetch failed', `the host does not answer; start it in another terminal with: ${CLI} host --env-file ${env}`]);
  });
});

/** The skills as shipped, by name. */
function skillText(name: string): string {
  return readFileSync(join(SHIPPED_SKILLS, name, 'SKILL.md'), 'utf8');
}

/** The numbered steps of a skill, each as its text, in order. */
function steps(text: string): string[] {
  const body = text.split('\n## Steps\n')[1]?.split('\n## ')[0] ?? '';
  return body.split(/\n(?=\d+\. )/u).filter((s) => /^\d+\. /u.test(s));
}

/**
 * Whether a step that asks the person, and waits for their answer, comes
 * before the first step that sends `flag`: the property that a person's
 * answer gates what is sent.
 */
export function askedBefore(text: string, flag: string): boolean {
  const all = steps(text);
  const sends = all.findIndex((s) => s.includes(flag));
  const asks = all.findIndex((s) => /^\d+\. \*\*Ask the person\*\*/u.test(s) && s.includes('Wait for their answer'));
  return sends !== -1 && asks !== -1 && asks < sends;
}

/** Each step that runs a command against the host, by the command's verb. */
function hostCommands(text: string): string[] {
  return [...text.matchAll(/^ {3}olympus-ai --env-file \S+ (\S+)/gmu)].map((m) => m[1] ?? '');
}

const SUBAGENTS = 'A subagent may be handed a file to read, with a file-reading tool and no\nother: never a shell, and never this command.';

describe('what each skill holds itself to', () => {
  test('each shipped skill is a directory with a SKILL.md whose name is the directory\'s and whose description says when to use it', () => {
    for (const skill of shippedSkills()) {
      const text = skillText(skill.name);
      expect(text.startsWith(`---\nname: ${skill.name}\ndescription: `)).toBe(true);
      expect(text).toMatch(/\ndescription: .+ Use when .+\n---\n/u);
    }
  });

  test('each skill checks that the host answers before anything else is sent to it, and on no answer shows the start command and stops', () => {
    for (const skill of shippedSkills()) {
      const text = skillText(skill.name);
      expect(hostCommands(text)[0], skill.name).toBe('waiting');
      const check = steps(text).find((s) => s.includes(' waiting\n')) ?? '';
      expect(check).toContain('If it prints `the host does not answer`, show the person the line it\n   printed that starts the host, and stop.');
      expect(check).toContain('Send');
      expect(check).toMatch(/Do not start the host yourself/u);
      // No skill starts the host, reads its secrets, or asks for a key.
      expect(text).not.toMatch(/^ {3}olympus-ai\b.* host\b/mu);
      expect(text).not.toMatch(/^ {3}(?:cat|type|source|\.) .*host\.env/mu);
    }
  });

  test('every skill hands a subagent a file and a file-reading tool, and never a shell or the command', () => {
    for (const skill of shippedSkills()) expect(skillText(skill.name), skill.name).toContain(SUBAGENTS);
  });

  test('the start-run skill sends --approve-cost only after it has asked the person, and fails the check when the question is removed', () => {
    const text = skillText('factory-start-run');
    expect(askedBefore(text, '--approve-cost')).toBe(true);
    expect(text).toContain('**Only if the person answered yes to that figure**');
    // The same skill with its question taken out: the check is what catches it.
    const removed = text.replace(/\n4\. \*\*Ask the person\*\*[\s\S]*?Wait for their answer\.\n/u, '\n');
    expect(removed).not.toBe(text);
    expect(askedBefore(removed, '--approve-cost')).toBe(false);
  });

  test('the why-stopped skill sends nothing that changes a run', () => {
    expect(hostCommands(skillText('factory-why-stopped'))).toEqual(['waiting', 'status', 'report', 'events']);
  });
});
