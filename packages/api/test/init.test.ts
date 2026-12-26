/**
 * `init`'s parts (R36b). What it writes is copied from the shipped examples,
 * which R36a's tests admit, so the copies are held equal to them here; the
 * whole of `init` against admission is the conformance suite's.
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { PYPI_REGISTRIES } from '@olympus-ai/adapters';
import { DEFAULT_RUBRICS_DIRECTORY } from '../src/rubrics.js';
import { commitFixture } from '@olympus-ai/conformance/git';
import { COMMIT_IDENTITY_LINES, githubRepository, INIT_GRAPH, initReport, initSetup, SECOND_FAMILY_LINES, SECOND_FAMILY_SEATS, SETUP_DIRECTORY, stackManifest, stackPolicy } from '../src/init.js';
import { parseCodexSeats } from '../src/host/compose.js';
import { mergeEnvFile, readHostConfig } from '../src/host/config.js';
import { buildManifest, parseDeclarations, parseGraph, parseManifest } from '../src/index.js';

const EXAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'examples');

async function sameDirectory(a: string, b: string): Promise<void> {
  const files = (await readdir(a)).sort();
  expect(files).toEqual((await readdir(b)).sort());
  for (const f of files) expect(await readFile(join(a, f), 'utf8'), f).toBe(await readFile(join(b, f), 'utf8'));
}

describe('what init copies', () => {
  // The declarations are held to their shape, so the role is the one place the drafter learns every
  // field; its example must be one the runtime accepts, and builds a manifest it accepts from (R60).
  test("the test drafter's example declarations.json is one the runtime accepts and builds a manifest from", async () => {
    const role = await readFile(join(SETUP_DIRECTORY, 'roles', 'test-drafter.md'), 'utf8');
    const block = /```json\n([\s\S]*?)```/u.exec(role);
    expect(block, 'the role shows a declarations.json').not.toBeNull();
    const parsed = parseDeclarations(JSON.parse(block?.[1] ?? ''), 'declarations');
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
    const manifest = buildManifest(parsed.declarations, 'src/lib', { timeoutMs: 600_000, propertyRuns: 100 }, () => undefined);
    expect(parseManifest(manifest, { alone: false })).toMatchObject({ ok: true });
    for (const field of ['path', 'onBase', 'deniesRule', 'reproduces', 'command']) expect(role, field).toContain(`\`${field}\``);
    // Tests are read from the test directory at the tree's root; one written under `.drafts/` is discarded (D-R36b-11).
    expect(role).toMatch(/root of your working directory, not under `\.drafts\/`/u);
    expect(parsed.declarations[0]?.path).not.toMatch(/^\.drafts\//u);
  });

  test('the policy, the roles, and the rubrics are the shipped examples, byte for byte', async () => {
    expect(await readFile(join(SETUP_DIRECTORY, 'policy.yaml'), 'utf8')).toBe(await readFile(join(EXAMPLES, 'policy.yaml'), 'utf8'));
    await sameDirectory(join(SETUP_DIRECTORY, 'roles'), join(EXAMPLES, 'roles'));
    await sameDirectory(DEFAULT_RUBRICS_DIRECTORY, join(EXAMPLES, 'rubrics'));
  });

  // A real build spent its 200,000 tokens reading the repository before it wrote anything (#192,
  // D-R36b-12). This holds the allowance, not which bound is met first: on read-heavy work a cache
  // read costs so little that the token bound still is (R36b review, codex-4, gemini-2).
  test('every seat that reads the repository has room to read a small one: at least 1,000,000 tokens', async () => {
    const policy = await readFile(join(SETUP_DIRECTORY, 'policy.yaml'), 'utf8');
    for (const seat of ['builder', 'reviewer', 'spec-drafter', 'test-drafter', 'planner']) {
      const block = new RegExp(`\\n  ${seat}:\\n[\\s\\S]*?budget: \\{ maxTokens: (\\d+), maxCostUsd: ([\\d.]+)`, 'u').exec(policy);
      expect(block, seat).not.toBeNull();
      expect(Number(block?.[1]), seat).toBeGreaterThanOrEqual(1_000_000);
    }
  });

  test('a Python stack gets the Python registries and protects pyproject.toml; Node.js gets the policy unchanged', async () => {
    const shipped = await readFile(join(SETUP_DIRECTORY, 'policy.yaml'), 'utf8');
    expect(stackPolicy(shipped, 'node')).toBe(shipped);
    const python = stackPolicy(shipped, 'python');
    expect(python).toContain(`installRegistries: [${PYPI_REGISTRIES.join(', ')}]`);
    expect(python).toContain('  - "pyproject.toml"');
    expect(python).not.toContain('installRegistries: [registry.npmjs.org]');
  });
});

describe('the run files init writes', () => {
  test('the manifest parses beside drafted tests, and the graph is one build task and its review', () => {
    const parsed = parseManifest(stackManifest(), { alone: false });
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    // Alone, it has nothing failing on the base: drafted tests supply that.
    expect(parseManifest(stackManifest()).ok).toBe(false);
    expect(INIT_GRAPH.tasks.map((t) => t.station)).toEqual(['build', 'review']);
    const graph = parseGraph(JSON.parse(JSON.stringify(INIT_GRAPH)), { runId: 'r' as never, baseCommit: 'a'.repeat(40), workspace: '/w', reviewSeats: 1 });
    expect(graph.ok, JSON.stringify(graph)).toBe(true);
  });
});

describe('the merge target', () => {
  test('is read from a GitHub remote, https or ssh, and nothing else', () => {
    expect(githubRepository('https://github.com/mikev10/my-recipes.git')).toBe('mikev10/my-recipes');
    expect(githubRepository('git@github.com:owner/name.git')).toBe('owner/name');
    expect(githubRepository('ssh://git@github.com/owner/name')).toBe('owner/name');
    expect(githubRepository('https://gitlab.com/owner/name.git')).toBeNull();
    expect(githubRepository('https://github.com/owner')).toBeNull();
  });
});

describe('the second model family init offers (R64, #209)', () => {
  test('every line is a comment, so a host started on the file as written seats one family as before', () => {
    for (const line of SECOND_FAMILY_LINES) expect(line.startsWith('#'), line).toBe(true);
    const merged = mergeEnvFile('host.env', SECOND_FAMILY_LINES.join('\n'), {});
    expect(merged).toEqual({ ok: true, env: {} });
  });

  test('uncommented and given a key, the two lines are a pair the host accepts, naming the recommended seats', () => {
    const lines = SECOND_FAMILY_LINES.filter((line) => /^# FACTORY_CODEX_(?:SEATS|KEY)=/u.test(line)).map((line) => line.slice(2));
    expect(lines).toEqual([`FACTORY_CODEX_SEATS=${SECOND_FAMILY_SEATS.join(',')}`, 'FACTORY_CODEX_KEY=']);
    // The key line is empty: init writes no secret.
    const merged = mergeEnvFile('host.env', `${lines[0] ?? ''}\nFACTORY_CODEX_KEY=sk-by-hand`, {});
    if (!merged.ok) throw new Error(merged.problems.join('; '));
    expect(parseCodexSeats(merged.env.FACTORY_CODEX_SEATS ?? '', merged.env.FACTORY_CODEX_KEY ?? '')).toEqual({ key: 'sk-by-hand', seats: ['specCritic', 'testCritic', 'planCritic', 'reviewer', 'testDrafter'] });
  });

  test('the comment says what the seats buy and what they cost', () => {
    const text = SECOND_FAMILY_LINES.join('\n');
    expect(text).toMatch(/What it buys:/u);
    expect(text).toMatch(/What it costs:.*OpenAI account/u);
  });
});

/** The client's executable name, exactly: the one spelling the name scan exempts. */
const CLI = 'olympus-ai';

describe('what init prints next (R64)', () => {
  const lines = initReport({ ok: true, repository: '/repo', stack: 'vitest@4', envFile: '/cfg/host.env', manifest: '/repo/.factory/verify.json', graph: '/repo/.factory/graph.json', written: [] });

  test('the readiness command that runs the security checks once comes after the host starts and before the run', () => {
    // The command a person types first is the CLI's; factory-host is named beside it as the same program (R133).
    const host = lines.findIndex((line) => line.trim() === `${CLI} host --env-file /cfg/host.env`);
    expect(lines[host - 1]).toMatch(/factory-host is the same program/u);
    const ready = lines.findIndex((line) => line.endsWith(' --env-file /cfg/host.env readiness --manifest .factory/verify.json'));
    const create = lines.findIndex((line) => line.includes(' create --workspace /repo '));
    expect(host).toBeGreaterThan(-1);
    expect(ready).toBeGreaterThan(host);
    expect(create).toBeGreaterThan(ready);
    expect(lines.join('\n')).toMatch(/spends no API credit/u);
  });

  test('the skills command is among the next commands, with the flag that installs them in the same command (R133)', () => {
    const skills = lines.findIndex((line) => line.trim() === `${CLI} skills install`);
    expect(skills).toBeGreaterThan(-1);
    expect(lines[skills - 1]).toContain(`${CLI} init --skills`);
  });

  // The policy init writes grants planning (R90, #256), so the flag it names is one that policy admits.
  test('the run it prints is given its graph, and one line says --draft-plan may replace --graph, after the create command', () => {
    const create = lines.findIndex((line) => line.includes(' create --workspace /repo '));
    expect(lines[create]).toMatch(/--graph \.factory\/graph\.json$/u);
    expect(lines[create]).not.toMatch(/--draft-plan/u);
    const drafted = lines.findIndex((line) => line.includes('--draft-plan in place of --graph'));
    expect(drafted).toBeGreaterThan(create);
    expect(lines[drafted]).toMatch(/one build task/u);
    expect(lines[drafted]).toMatch(/higher cost to approve/u);
  });

  test('the second family is named in one line, with what it buys and what it costs', () => {
    const line = lines.find((l) => l.includes('second model family'));
    expect(line).toMatch(/\/cfg\/host\.env, commented out/u);
    expect(line).toMatch(/independent/u);
    expect(line).toMatch(/OpenAI account/u);
  });
});

describe('the commit identity init offers (R92, #370)', () => {
  test('every line is a comment, so a host started on the file as written carries the runtime\'s own identity as before', () => {
    for (const line of COMMIT_IDENTITY_LINES) expect(line.startsWith('#'), line).toBe(true);
    expect(mergeEnvFile('host.env', COMMIT_IDENTITY_LINES.join('\n'), {})).toEqual({ ok: true, env: {} });
  });

  test('uncommented and filled in, the two lines are the pair the host carries to its commits', () => {
    const lines = COMMIT_IDENTITY_LINES.filter((line) => /^# FACTORY_COMMIT_(?:NAME|EMAIL)=/u.test(line)).map((line) => line.slice(2));
    expect(lines).toEqual(['FACTORY_COMMIT_NAME=', 'FACTORY_COMMIT_EMAIL=']);
    const merged = mergeEnvFile('host.env', 'FACTORY_COMMIT_NAME=Preview Member\nFACTORY_COMMIT_EMAIL=12345+member@users.noreply.github.com', {});
    if (!merged.ok) throw new Error(merged.problems.join('; '));
    expect(merged.env).toEqual({ FACTORY_COMMIT_NAME: 'Preview Member', FACTORY_COMMIT_EMAIL: '12345+member@users.noreply.github.com' });
  });

  test('the comment says what the identity is for, and that the record still says the runtime made the commit', () => {
    const text = COMMIT_IDENTITY_LINES.join('\n');
    expect(text).toMatch(/Factory runtime <runtime@factory\.invalid>/u);
    expect(text).toMatch(/preview host/u);
    expect(text).toMatch(/still says the runtime made/u);
  });

  test('init writes the lines into host.env, and the host started on the file as written names no identity', async () => {
    const root = await mkdtemp(join(tmpdir(), 'init-identity-'));
    try {
      const repository = join(root, 'repo');
      const calc = join(EXAMPLES, '..', 'corpus', 'v1', 'repos', 'calc');
      await mkdir(join(repository, 'test'), { recursive: true });
      for (const file of ['package.json', 'package-lock.json']) await cp(join(calc, file), join(repository, file));
      await cp(join(calc, 'src'), join(repository, 'src'), { recursive: true });
      await cp(join(calc, 'test', 'math.test.ts'), join(repository, 'test', 'math.test.ts'));
      commitFixture(repository);
      execFileSync('git', ['-C', repository, 'remote', 'add', 'origin', 'https://github.com/example/calc.git'], { stdio: 'ignore' });
      const outcome = await initSetup({ repository, configDirectory: join(root, 'config'), baseBranch: 'trial', hostHasUids: true });
      if (!outcome.ok) throw new Error(JSON.stringify(outcome));
      const text = await readFile(outcome.envFile, 'utf8');
      expect(text).toContain(COMMIT_IDENTITY_LINES.join('\n'));
      const merged = mergeEnvFile(outcome.envFile, text, { ANTHROPIC_API_KEY: 'k', FACTORY_GIT_TOKEN: 't' });
      if (!merged.ok) throw new Error(merged.problems.join('; '));
      const read = readHostConfig(merged.env, { uids: true });
      expect(read.ok && read.settings.git.identity).toBe(null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
