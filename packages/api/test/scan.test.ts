/**
 * What a security check's copy of the tree holds (R36b, D-R36b-10). A check
 * runs over the runtime's install of the lockfile, and a task's writes to a
 * dependency tree are escalated and never carried into the tree the checks
 * judge (D-R15-05), so a dependency tree is the install's, never the change's.
 */
import { chmod, mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCAN_PROOF_DIR, SCAN_PROOF_FILE, SCAN_PROOF_FILES, SCAN_SET_ASIDE_DIR, STAND_IN_SECRET_SCANNER, STAND_IN_STATIC_ANALYSIS_SCANNER, type SecurityScanner } from '@olympus-ai/adapters';
import type { SecurityCheckSpec } from '@olympus-ai/integrity';
import { StubSandboxProvider, type ExecOptions, type ExecResult, type SandboxHandle, type SandboxSpec } from '@olympus-ai/sandbox';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { scanNames, scanTree } from '../src/index.js';

/** Every file under the working directory, as `/`-separated paths, one per line. */
const LIST = "const fs=require('fs'),p=require('path');const w=(d,r)=>fs.readdirSync(d,{withFileTypes:true}).flatMap((e)=>e.isDirectory()?w(p.join(d,e.name),r+e.name+'/'):[r+e.name]);process.stdout.write(w('.','').join('\\n'))";

/** Every file under `dir`, as sorted `/`-separated paths. */
async function filesUnder(dir: string, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...(await filesUnder(join(dir, entry.name), `${prefix}${entry.name}/`)));
    else found.push(`${prefix}${entry.name}`);
  }
  return found.sort();
}

/** Records the last run's output, and what each sandbox's tree held when it was provisioned and which rules it was given. */
class ListingSandbox extends StubSandboxProvider {
  listed = '';
  readonly trees: string[][] = [];
  readonly rules: string[] = [];
  override async provision(spec: SandboxSpec): Promise<SandboxHandle> {
    this.trees.push(await filesUnder(spec.mounts.workspace.source));
    const config = spec.mounts.others[0]?.source;
    this.rules.push(config === undefined ? '' : await readFile(join(config, (await readdir(config))[0] ?? ''), 'utf8'));
    return super.provision(spec);
  }
  override async exec(h: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult> {
    const result = await super.exec(h, cmd, options);
    this.listed = result.stdout;
    return result;
  }
}

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scan-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function scanListing(files: readonly string[], installed: readonly string[]): Promise<string[]> {
  const tree = join(root, 'tree');
  for (const f of files) {
    await mkdir(join(tree, ...f.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(tree, ...f.split('/')), 'x');
  }
  // This scanner lists files and reports nothing, so it is held to no proof: what its copy holds is the subject here.
  const scanner: SecurityScanner = { ...STAND_IN_SECRET_SCANNER, proof: null, invocation: () => ['node', '-e', LIST], parse: () => [] };
  const check: SecurityCheckSpec = { id: 'secret-scan', kind: 'secret-scan', image: scanner.image, config: null, required: true, timeoutMs: 60_000 };
  const sandbox = new ListingSandbox();
  const scratch = join(root, 'scratch');
  const outcome = await scanTree({
    sandbox, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed,
  });
  expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
  return sandbox.listed.split('\n').sort();
}

test('a security check scans the tree without the dependency trees the install made, at any depth', async () => {
  const listed = await scanListing(
    ['src/app.ts', 'node_modules/left-pad/index.js', 'packages/a/node_modules/x/i.js', '.venv/lib/z.py'],
    ['node_modules', 'packages/a/node_modules', '.venv'],
  );
  expect(listed).toEqual(['src/app.ts']);
});

// A name is not provenance (R36b review, codex-1 and gemini-1): only what the install made is left out.
test('anything the install did not make is scanned, whatever it is named', async () => {
  const listed = await scanListing(
    ['src/app.ts', 'src/node_modules', 'src/__pycache__/payload.py', 'assets/site-packages/secret.txt', 'node_modules/left-pad/index.js'],
    ['node_modules'],
  );
  expect(listed).toEqual(['assets/site-packages/secret.txt', 'src/__pycache__/payload.py', 'src/app.ts', 'src/node_modules']);
});

// R80: a scan that could find nothing is refused, never read as clean.
async function scanWith(files: Readonly<Record<string, string>>, scanner: SecurityScanner, config: string | null = null, installed: readonly string[] = []) {
  const tree = join(root, 'tree');
  await mkdir(tree, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(tree, ...name.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(tree, ...name.split('/')), text);
  }
  const check: SecurityCheckSpec = { id: scanner.kind, kind: scanner.kind, image: scanner.image, config, required: true, timeoutMs: 60_000 };
  const sandbox = new ListingSandbox();
  const scratch = join(root, 'scratch');
  const outcome = await scanTree({
    sandbox, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed,
  });
  return { outcome, listed: sandbox.listed, trees: sandbox.trees, rules: sandbox.rules };
}

const fresh = (): Promise<void> => rm(join(root, 'tree'), { recursive: true, force: true });

const RULES = 'rules:\n  - id: sink\n    pattern: eval(...)\n    message: m\n    languages: [javascript]\n    severity: ERROR\n';
const NODE = { 'package.json': '{ "name": "x" }', 'src/app.js': 'module.exports = 1;\n' };
/** A secret of the shape the stand-in reports, which is not the one the runtime seeds. */
const SECRET = ['SEEDED', 'SECRET', 'ABCDEFGHIJ0123456789'].join('-');

test('a secret scan reports the tree\'s findings without the secret the runtime seeded, which is in no result', async () => {
  const { outcome } = await scanWith({ 'a.txt': 'nothing here\n' }, STAND_IN_SECRET_SCANNER);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings).toEqual([]);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_PROOF_FILE);
  expect(JSON.stringify(outcome.result)).not.toContain(STAND_IN_SECRET_SCANNER.proof?.text.trim());
});

test('a secret scan whose report lacks the seeded secret is refused, naming the scanner', async () => {
  const blind: SecurityScanner = { ...STAND_IN_SECRET_SCANNER, parse: () => [] };
  const { outcome } = await scanWith({ 'a.txt': 'x\n' }, blind);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (outcome.ok) return;
  expect(outcome.reason).toContain('the secret-scan scanner stand-in/secret-scan did not report the secret the runtime seeded');
  expect(outcome.reason).not.toContain(STAND_IN_SECRET_SCANNER.proof?.text.trim());
});

test('a tree that already holds the seeded file\'s name is refused before any sandbox', async () => {
  const { outcome, listed } = await scanWith({ [SCAN_PROOF_FILE]: 'mine\n' }, STAND_IN_SECRET_SCANNER);
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  expect(listed).toBe('');
});

test('a static-analysis scan that read none of the source its tree holds is refused; with no source it is not', async () => {
  const readsNothing: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => ['package.json'] };
  const refused = await scanWith(NODE, readsNothing, RULES);
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('the static-analysis scanner stand-in/static-analysis scanned none of the 1 source files the tree holds, src/app.js among them');
  await fresh();
  // A manifest with no source file: nothing to have read.
  expect((await scanWith({ 'package.json': '{ "name": "x" }', 'README.md': '# x\n' }, readsNothing, RULES)).outcome.ok).toBe(true);
  await fresh();
  // A Python project's source is its .py files.
  expect((await scanWith({ 'pyproject.toml': '[project]\nname = "x"\n', 'app.py': 'x = 1\n' }, readsNothing, RULES)).outcome.ok).toBe(false);
});

test('a static-analysis report that does not say what it scanned is refused, and one that read the source is not', async () => {
  const silent: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => undefined };
  const refused = await scanWith(NODE, silent, RULES);
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('does not say which files it scanned');
  await fresh();
  const read = await scanWith(NODE, STAND_IN_STATIC_ANALYSIS_SCANNER, RULES);
  expect(read.outcome.ok, JSON.stringify(read.outcome)).toBe(true);
});

test('the scanner\'s own in-tree file replaces the tree\'s, which is set aside and still scanned', async () => {
  const lists: SecurityScanner = {
    ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: null, ownInTree: [{ name: '.semgrepignore', text: '' }], invocation: () => ['node', '-e', LIST], parse: () => [],
  };
  const { outcome, listed } = await scanWith({ '.semgrepignore': 'src/\n', 'src/app.js': 'x\n' }, lists, RULES);
  expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
  expect(listed.split('\n').sort()).toEqual(['.semgrepignore', '.semgrepignore.scan-set-aside', 'src/app.js']);
});

// R80 review fixes: each fails against the scan as first shipped.
test('codex-3: a finding at the seeded file that is not the seeded secret does not prove the scanner', async () => {
  const other: SecurityScanner = {
    ...STAND_IN_SECRET_SCANNER,
    parse: () => [{ rule: 'token-label', location: { path: SCAN_PROOF_FILE, line: 1, column: null }, fingerprint: 'f'.repeat(64) }],
  };
  const { outcome } = await scanWith({ 'a.txt': 'x\n' }, other);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
});

test('gemini-6: a secret the tree holds is reported, and the seeded one is in no result', async () => {
  const { outcome } = await scanWith({ 'a.txt': `${SECRET}\n` }, STAND_IN_SECRET_SCANNER);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['a.txt']);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_PROOF_FILE);
});

// R80 review, codex-2, held the stack to the base so a change could not drop a manifest. Source is named by the file now (R85): there is no manifest to drop.
test('codex-2: a tree with no manifest still holds source a scan must have read', async () => {
  const readsNothing: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => [] };
  const { outcome } = await scanWith({ 'src/app.js': 'module.exports = 1;\n' }, readsNothing, RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('scanned none of the 1 source files the tree holds, src/app.js among them');
});

test('gemini-5: a scanner\'s in-tree file and the seeded file\'s name are matched whatever their case', async () => {
  const lists: SecurityScanner = { ...STAND_IN_SECRET_SCANNER, proof: null, invocation: () => ['node', '-e', LIST], parse: () => [] };
  const aside = await scanWith({ '.GITLEAKSIGNORE': 'x.py:github-pat:1\n', 'x.py': 'x\n' }, lists);
  expect(aside.outcome.ok, JSON.stringify(aside.outcome)).toBe(true);
  expect(aside.listed.split('\n').sort()).toEqual(['.GITLEAKSIGNORE.scan-set-aside', 'x.py']);
  await fresh();
  const clash = await scanWith({ [SCAN_PROOF_FILE.toUpperCase()]: 'mine\n' }, STAND_IN_SECRET_SCANNER);
  expect(clash.outcome).toMatchObject({ ok: false, at: 'provision' });
});

// R83: a scan that read part of the tree is refused, never read as clean.
const reads = (...files: string[]): SecurityScanner => ({ ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => files });

test('a static-analysis scan that left one source file unread is refused, naming the scanner and the file', async () => {
  const { outcome } = await scanWith({ ...NODE, 'src/other.ts': 'export {};\n', 'src/zed.js': 'module.exports = 2;\n' }, reads('src/app.js'), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('the static-analysis scanner stand-in/static-analysis did not scan 2 of the 3 source files the tree holds, src/other.ts among them');
});

test('an extension in another case is source', async () => {
  const { outcome } = await scanWith({ ...NODE, 'src/UP.JS': 'module.exports = 2;\n' }, reads('src/app.js'), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('did not scan 1 of the 2 source files the tree holds, src/UP.JS among them');
});

// R85, #352: source is named by the file, whatever manifest the tree has.
test('a file in a language no manifest names is source, wherever it is', async () => {
  const stray = await scanWith({ ...NODE, 'scripts/task.py': 'x = 1\n' }, reads('src/app.js'), RULES);
  expect(stray.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!stray.outcome.ok) expect(stray.outcome.reason).toContain('did not scan 1 of the 2 source files the tree holds, scripts/task.py among them');
  await fresh();
  expect((await scanWith({ ...NODE, 'scripts/task.py': 'x = 1\n' }, reads('src/app.js', 'scripts/task.py'), RULES)).outcome.ok).toBe(true);
  await fresh();
  // A requirements file under docs/ names nothing: with no .py file there is no Python source to have read.
  expect((await scanWith({ ...NODE, 'docs/requirements.txt': 'sphinx\n' }, reads('src/app.js'), RULES)).outcome.ok).toBe(true);
});

// Whatever its extension: the pinned Semgrep reads an executable data/payload.dat that names node (R85 review, gemini-5).
test('a file is source when its first line names an interpreter the runtime knows, with no extension or one the runtime does not know', async () => {
  const files = { ...NODE, 'bin/cli': '#!/usr/bin/env node\nmodule.exports = 1;\n', 'bin/task': '#!/usr/bin/env python3\nx = 1\n', 'bin/build': '#!/bin/sh\necho x\n', LICENSE: 'MIT\n', 'data/payload.dat': '#!/usr/bin/env node\n', 'notes.txt': 'node\n' };
  const refused = await scanWith(files, reads('src/app.js'), RULES);
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('did not scan 3 of the 4 source files the tree holds, bin/cli among them');
  await fresh();
  const partly = await scanWith(files, reads('src/app.js', 'bin/cli', 'bin/task'), RULES);
  expect(partly.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!partly.outcome.ok) expect(partly.outcome.reason).toContain('did not scan 1 of the 4 source files the tree holds, data/payload.dat among them');
  await fresh();
  expect((await scanWith(files, reads('src/app.js', 'bin/cli', 'bin/task', 'data/payload.dat'), RULES)).outcome.ok).toBe(true);
});

test('a secret scan that reports the root\'s seed and not one under the seeded directory is refused, describing the seed and not naming it', async () => {
  const without = (hidden: (path: string) => boolean): SecurityScanner => ({
    ...STAND_IN_SECRET_SCANNER, parse: (stdout) => STAND_IN_SECRET_SCANNER.parse(stdout)?.filter((f) => !hidden(f.location.path)),
  });
  const sparesRoot = await scanWith({ 'a.txt': 'x\n' }, without((path) => path.includes('/')));
  expect(sparesRoot.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!sparesRoot.outcome.ok) {
    expect(sparesRoot.outcome.reason).toContain('the secret-scan scanner stand-in/secret-scan did not report the secret the runtime seeded in a .ts file under a directory of the copy it scanned');
    expect(sparesRoot.outcome.reason).not.toContain(SCAN_PROOF_DIR);
  }
  await fresh();
  const python = await scanWith({ 'a.txt': 'x\n' }, without((path) => path.endsWith('/proof.py')));
  expect(python.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!python.outcome.ok) expect(python.outcome.reason).toContain('seeded in a .py file under a directory');
});

// R85, #351: the proof is at the path of every file the tree holds, in a tree of its own.
test('the proof is laid at every path in a tree of its own, and the copy that is scanned holds no seed', async () => {
  const proved = await scanWith({ 'a.txt': 'x\n', 'src/deep/down/b.json': '{}\n' }, STAND_IN_SECRET_SCANNER);
  if (!proved.outcome.ok) throw new Error(proved.outcome.reason);
  expect(proved.trees).toEqual([['a.txt', 'src/deep/down/b.json', ...SCAN_PROOF_FILES].sort(), ['a.txt', 'src/deep/down/b.json']]);
  expect(proved.outcome.result.findings).toEqual([]);
  expect(JSON.stringify(proved.outcome.result)).not.toContain(SCAN_PROOF_DIR);
  await fresh();
  for (const name of [SCAN_PROOF_DIR, SCAN_PROOF_DIR.toUpperCase(), SCAN_SET_ASIDE_DIR, SCAN_SET_ASIDE_DIR.toUpperCase()]) {
    const clash = await scanWith({ [`${name}/mine.txt`]: 'mine\n' }, STAND_IN_SECRET_SCANNER);
    expect(clash.outcome).toMatchObject({ ok: false, at: 'provision' });
    if (!clash.outcome.ok) expect(clash.outcome.reason).toContain(`could not hold the runtime's ${name.toLowerCase()}`);
    expect(clash.listed).toBe('');
    await fresh();
  }
});

/** The stand-in under rules that hide `hidden` paths: its first report, under the default rules, hides none. */
function hiding(hidden: (path: string) => boolean): SecurityScanner {
  let reports = 0;
  return {
    ...STAND_IN_SECRET_SCANNER,
    parse: (stdout) => {
      reports += 1;
      const found = STAND_IN_SECRET_SCANNER.parse(stdout);
      return reports === 1 ? found : found?.filter((f) => !hidden(f.location.path));
    },
  };
}
const PINNED = '[extend]\nuseDefault = true\n\n[allowlist]\npaths = []\n';

test('a path the pinned rules hide is refused, naming the scanner and a file of the tree it hides', async () => {
  const files = { 'a.txt': 'x\n', 'fixtures/keys.json': `${SECRET}\n`, 'fixtures/more/z.json': '{}\n' };
  const { outcome, trees } = await scanWith(files, hiding((path) => path.startsWith('fixtures/')), PINNED);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) {
    expect(outcome.reason).toContain('the secret-scan scanner stand-in/secret-scan did not report the secret the runtime put at 2 of the 3 paths the tree holds, fixtures/keys.json among them');
    expect(outcome.reason).not.toContain(STAND_IN_SECRET_SCANNER.proof?.text.trim());
  }
  // The proof under the default rules, then under the pinned ones: the copy was never scanned.
  expect(trees).toHaveLength(2);
  await fresh();
  // The same rules over a tree that holds nothing they hide are not refused.
  const clear = await scanWith({ 'a.txt': `${SECRET}\n` }, hiding((path) => path.startsWith('fixtures/')), PINNED);
  if (!clear.outcome.ok) throw new Error(clear.outcome.reason);
  expect(clear.outcome.result.findings?.map((f) => f.location.path)).toEqual(['a.txt']);
});

// R85, #345: the stand-in skips `node_modules` as gitleaks' default allowlist does.
test('a file the default rules hide is moved aside and scanned, and its finding is reported at its own path', async () => {
  const files = { 'a.txt': 'x\n', 'node_modules/pkg/index.js': `const t = '${SECRET}';\n`, 'node_modules/pkg/clean.js': 'x\n' };
  const { outcome, trees, rules } = await scanWith(files, STAND_IN_SECRET_SCANNER, PINNED);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['node_modules/pkg/index.js']);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_SET_ASIDE_DIR);
  const aside = [`${SCAN_SET_ASIDE_DIR}/000000`, `${SCAN_SET_ASIDE_DIR}/000001`];
  expect(trees).toEqual([
    ['a.txt', 'node_modules/pkg/clean.js', 'node_modules/pkg/index.js', ...SCAN_PROOF_FILES].sort(),
    ['a.txt', ...aside, ...SCAN_PROOF_FILES].sort(),
    ['a.txt', ...aside],
  ]);
  // The first proof runs under the scanner's default rules, and the rest under the pinned ones, each with the runtime's own beside them (R118).
  const given = (config: string | null): string | undefined => (config === null ? undefined : STAND_IN_SECRET_SCANNER.ownRules?.(config));
  expect(rules).toEqual([given(STAND_IN_SECRET_SCANNER.defaultConfig), given(PINNED), given(PINNED)]);
  expect(rules.every((written) => written.includes('generic-api-key-any-name'))).toBe(true);
});

test('a name the file was moved to that the rules still hide is refused, naming the file by its own path', async () => {
  const blindToAside: SecurityScanner = {
    ...STAND_IN_SECRET_SCANNER, parse: (stdout) => STAND_IN_SECRET_SCANNER.parse(stdout)?.filter((f) => !f.location.path.startsWith(SCAN_SET_ASIDE_DIR)),
  };
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'node_modules/pkg/index.js': 'x\n' }, blindToAside);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('at 1 of the 2 paths the tree holds, node_modules/pkg/index.js among them');
});

// R85, #350: language rules and text rules are two scans, and each source file is held to a rule of its own language.
// R93: a stand-in for what the language rules parse: a `.mts` file is read under the name with `.ts` appended.
const SPLIT = { split: () => ({ language: 'language rules', text: 'text rules' }), parsedAs: (path: string) => (path.endsWith('.mts') ? `${path}.ts` : undefined) };
/** A static-analysis stand-in whose runs list `lists` in turn: the language rules', then the text rules'. */
function staged(coverage: SecurityScanner['coverage'], ...lists: string[][]): SecurityScanner {
  let run = 0;
  return { ...STAND_IN_STATIC_ANALYSIS_SCANNER, coverage, scanned: () => lists[run++] };
}
const TWO = { 'src/a.ts': 'export {};\n', 'src/b.ts': 'export {};\n' };

test('a source file only a text rule read is refused naming the scanner and the file', async () => {
  const { outcome, rules } = await scanWith(TWO, staged(SPLIT, ['src/a.ts'], ['src/a.ts', 'src/b.ts']), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('the static-analysis scanner stand-in/static-analysis ran no rule of its own language over 1 of the 2 source files the tree holds, src/b.ts among them');
  expect(rules).toEqual(['language rules', 'text rules']);
});

// R93, #374: the text-rule exception of D-R85-02 ends.
test('a source file the language rules do not parse under its own name is scanned by them under one they do, and reported at its own path', async () => {
  const files = { 'src/a.ts': 'export {};\n', 'src/c.mts': 'eval(x)\n' };
  const { outcome, rules, trees } = await scanWith(files, staged(SPLIT, ['src/a.ts', 'src/c.mts.ts'], ['src/a.ts', 'src/c.mts']), RULES);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(rules).toEqual(['language rules', 'text rules']);
  // The language rules read the new name, and the text rules the file's own.
  expect(trees).toEqual([['src/a.ts', 'src/c.mts.ts'], ['src/a.ts', 'src/c.mts']]);
  // The stand-in reads no rule, so each of the two scans reports the one sink, and both at the file's own path.
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['src/c.mts', 'src/c.mts']);
  expect(JSON.stringify(outcome.result)).not.toContain('c.mts.ts');
  await fresh();
  // Not parsed under the name it was given either, it is refused whatever a text rule read.
  const unparsed = await scanWith(files, staged(SPLIT, ['src/a.ts'], ['src/a.ts', 'src/c.mts']), RULES);
  expect(unparsed.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!unparsed.outcome.ok) expect(unparsed.outcome.reason).toContain('ran no rule of its own language over 1 of the 2 source files the tree holds, src/c.mts among them');
  await fresh();
  // Read by neither kind of rule, it is unread.
  const unread = await scanWith(files, staged(SPLIT, ['src/a.ts'], ['src/a.ts']), RULES);
  expect(unread.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!unread.outcome.ok) expect(unread.outcome.reason).toContain('did not scan 1 of the 2 source files the tree holds, src/c.mts among them');
});

test('a name the copy already holds, in any case, or that two files would both be given, is refused naming the file before any scan', async () => {
  for (const held of ['src/c.mts.ts', 'src/C.MTS.TS']) {
    const { outcome, trees } = await scanWith({ 'src/c.mts': 'x\n', [held]: 'x\n' }, staged(SPLIT, [], []), RULES);
    expect(outcome).toMatchObject({ ok: false, at: 'provision' });
    if (!outcome.ok) expect(outcome.reason).toContain(`could not give src/c.mts the name src/c.mts.ts its language rules parse: the tree already holds ${held}`);
    expect(trees).toEqual([]);
    await fresh();
  }
  const both = { ...SPLIT, parsedAs: (path: string) => (path.endsWith('.mts') || path.endsWith('.cts') ? `${path.slice(0, -4)}.ts` : undefined) };
  const { outcome } = await scanWith({ 'src/x.cts': 'x\n', 'src/x.mts': 'x\n' }, staged(both, [], []), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!outcome.ok) expect(outcome.reason).toContain('could not give src/x.mts the name src/x.ts its language rules parse: src/x.cts would be given src/x.ts too');
});

test('a name the file system will not give is refused naming the file, never thrown', async () => {
  // Longer than any file system takes for one name.
  const long = { ...SPLIT, parsedAs: (path: string) => (path.endsWith('.mts') ? `${path}${'x'.repeat(300)}.ts` : undefined) };
  const { outcome } = await scanWith({ 'src/c.mts': 'x\n' }, staged(long, [], []), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!outcome.ok) expect(outcome.reason).toContain('could not name src/c.mts src/c.mts');
});

// R93 review, codex-1, codex-2, gemini-1, gemini-3: a file whose language the runtime cannot name is refused.
test('a source file the scanner can give no name is refused naming the file, and each is asked with its first line', async () => {
  const asked: Array<readonly [string, string]> = [];
  const none = { ...SPLIT, parsedAs: (path: string, line: string) => { asked.push([path, line]); return path.endsWith('.js') ? null : undefined; } };
  const { outcome, trees } = await scanWith({ 'src/a.ts': 'export {};\n', 'tool.js': '#!/usr/bin/env python3\neval(input())\n' }, staged(none, [], []), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!outcome.ok) expect(outcome.reason).toContain('could not give tool.js a name its language rules parse as the language it runs as');
  expect(trees).toEqual([]);
  // A file named as source by its extension is asked with its first line too, and the refusal is at the first it cannot name.
  expect(asked).toEqual([['src/a.ts', 'export {};'], ['tool.js', '#!/usr/bin/env python3']]);
});

// R93 review, gemini-7: the clash check is of the file's own directory, so a name in another is refused.
test("a name outside the file's own directory is refused naming the file", async () => {
  const elsewhere = { ...SPLIT, parsedAs: (path: string) => (path.endsWith('.mts') ? `other/${path}.ts` : undefined) };
  const { outcome } = await scanWith({ 'src/c.mts': 'x\n' }, staged(elsewhere, [], []), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!outcome.ok) expect(outcome.reason).toContain('could not give src/c.mts the name other/src/c.mts.ts: it is not in the directory that holds the file');
});

test('the findings of both scans are joined', async () => {
  const { outcome, rules } = await scanWith({ ...TWO, 'src/a.ts': 'eval(x)\n' }, staged(SPLIT, ['src/a.ts', 'src/b.ts'], ['src/a.ts', 'src/b.ts']), RULES);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(rules).toEqual(['language rules', 'text rules']);
  // The stand-in reads no rule, so each of the two scans reports the one sink.
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['src/a.ts', 'src/a.ts']);
});

test('rules of one kind are one scan, rules of neither go to the scanner whole, and rules that cannot be split are refused', async () => {
  const languageOnly = await scanWith(TWO, staged({ ...SPLIT, split: () => ({ language: 'language rules', text: null }) }, ['src/a.ts', 'src/b.ts']), RULES);
  expect(languageOnly.outcome.ok, JSON.stringify(languageOnly.outcome)).toBe(true);
  expect(languageOnly.rules).toEqual(['language rules']);
  await fresh();
  // Text rules alone over source, under the files' own names: nothing is renamed for a text rule.
  const textOnly = await scanWith({ ...TWO, 'src/c.mts': 'x\n' }, staged({ ...SPLIT, split: () => ({ language: null, text: 'text rules' }) }, ['src/a.ts', 'src/b.ts', 'src/c.mts']), RULES);
  expect(textOnly.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!textOnly.outcome.ok) expect(textOnly.outcome.reason).toContain('ran no rule of its own language over 3 of the 3 source files the tree holds, src/a.ts among them');
  expect(textOnly.trees).toEqual([['src/a.ts', 'src/b.ts', 'src/c.mts']]);
  await fresh();
  const neither = await scanWith(TWO, staged({ ...SPLIT, split: () => ({ language: null, text: null }) }), RULES);
  // What a scanner does with no rule is its own to say (R47): the rules are run as they are.
  expect(neither.rules[0]).toBe(RULES);
  await fresh();
  const unsplit = await scanWith(TWO, staged({ ...SPLIT, split: () => undefined }), RULES);
  expect(unsplit.outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!unsplit.outcome.ok) expect(unsplit.outcome.reason).toContain('could not be read as the rules that parse a language and the rules that read text');
});

// R83 review, gemini-6, asked that a manifest under a directory the install made name no stack. No manifest names one now (R85): what holds is that the install's own files are not source.
test('gemini-6: source under a directory the install made is not required of a scan, and the same file elsewhere is', async () => {
  const files = { ...NODE, '.venv/pkg/mod.py': 'x = 1\n' };
  expect((await scanWith(files, reads('src/app.js'), RULES, ['.venv'])).outcome.ok).toBe(true);
  await fresh();
  const named = await scanWith(files, reads('src/app.js'), RULES);
  expect(named.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!named.outcome.ok) expect(named.outcome.reason).toContain('.venv/pkg/mod.py among them');
});

// gemini-6: the name scan is held to every seed, as the tree scan is (D-R83-02).
test('gemini-6: a name scan that does not report a seed under the seeded directory is refused', async () => {
  const sparesRoot: SecurityScanner = {
    ...STAND_IN_SECRET_SCANNER, parse: (stdout) => STAND_IN_SECRET_SCANNER.parse(stdout)?.filter((f) => !f.location.path.includes('/')),
  };
  const run = async (scanner: SecurityScanner, name: string, paths: readonly string[] = ['src/app.ts']) => {
    const scratch = join(root, name);
    const check: SecurityCheckSpec = { id: 'secret-scan', kind: 'secret-scan', image: scanner.image, config: null, required: true, timeoutMs: 60_000 };
    const sandbox = new ListingSandbox();
    const outcome = await scanNames({
      sandbox, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
      check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, paths,
    });
    return { outcome, trees: sandbox.trees };
  };
  expect((await run(STAND_IN_SECRET_SCANNER, 'whole')).outcome.ok).toBe(true);
  const refused = await run(sparesRoot, 'part');
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('seeded in a .ts file under a directory');
  // The names are scanned in a tree that holds no seed, and a secret in a name is returned (R85).
  const named = await run(STAND_IN_SECRET_SCANNER, 'named', [`keys/${SECRET}.txt`]);
  if (!named.outcome.ok) throw new Error(named.outcome.reason);
  expect(named.outcome.secrets.map((s) => s.secret)).toEqual([SECRET]);
  expect(named.trees.at(-1)).toEqual(['changed-paths.txt']);
});

// gemini-4: a link named as source is source. The scanner follows no link, so it is never in the list of what was read.
test('gemini-4: a link with a source extension is a source file the scan must have read', async () => {
  await mkdir(join(root, 'tree', 'src'), { recursive: true });
  await symlink('payload.txt', join(root, 'tree', 'src', 'linked.js'), 'file');
  const { outcome } = await scanWith({ ...NODE, 'src/payload.txt': 'eval(x)\n' }, reads('src/app.js', 'src/payload.txt'), RULES);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('src/linked.js among them');
});

// R94: a stand-in that reads as the pinned gitleaks does: 10,000 bytes at a time, matched one read at a time, and a file is not
// read past a read that starts with an archive's bytes (`detect/directory.go` at v8.21.2). `anywhere` skips a read that holds them anywhere;
// `spaced` is a rule whose match may start on the newline before the secret, reported as gitleaks does: at column 1 of the line after it, without the newline (R119); `also` adds alternatives to the rule (R112).
function chunked(anywhere = false, spaced = false, also = ''): SecurityScanner {
  const script = [
    "const fs = require('node:fs'); const path = require('node:path');",
    `const pattern = /${spaced ? '\\n?' : ''}(SEEDED-SECRET-[A-Z0-9]{20}${also})/g; const zip = Buffer.from([0x50, 0x4b, 3, 4]); const found = [];`,
    'const walk = (dir) => {',
    '  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {',
    '    const file = path.join(dir, entry.name);',
    '    if (entry.isDirectory()) { walk(file); continue; }',
    '    if (!entry.isFile()) continue;',
    "    const rel = path.relative('.', file).split(path.sep).join('/'); const bytes = fs.readFileSync(file); let lines = 0;",
    '    for (let at = 0; at < bytes.length; at += 10000) {',
    '      const read = bytes.subarray(at, at + 10000);',
    `      if (${anywhere ? 'read.includes(zip)' : 'read.subarray(0, 4).equals(zip)'}) break;`,
    "      const text = read.toString('latin1');",
    '      for (const m of text.matchAll(pattern)) {',
    "        const start = m.index + (m[0].startsWith('\\n') ? 1 : 0); const newline = start === 0 ? -1 : text.lastIndexOf('\\n', start - 1);",
    "        found.push({ RuleID: 'seeded-secret', File: rel, StartLine: lines + text.slice(0, start).split('\\n').length, StartColumn: newline === -1 ? start + 1 : m.index - newline + 1, Match: m[0].trim(), Secret: m[1] });",
    '      }',
    "      lines += text.split('\\n').length - 1;",
    '    }',
    '  }',
    '};',
    "walk('.');",
    'process.stdout.write(JSON.stringify(found));',
  ].join('\n');
  return { ...STAND_IN_SECRET_SCANNER, invocation: () => ['node', '-e', script] };
}
const ZIP = 'PK\u0003\u0004';

test('a file the scanner stops reading for its bytes is read in windows, and its findings are reported at its own path and line', async () => {
  const late = `${'a'.repeat(9_999)}\n${ZIP}\nline three\n${SECRET}\n`;
  const files = { 'a.txt': 'x\n', 'docs/archive.dat': `${ZIP}\n${SECRET}\n`, 'notes/late.txt': late, 'b.txt': `one\n${SECRET}\n` };
  const { outcome, trees } = await scanWith(files, chunked());
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => `${f.location.path}:${String(f.location.line)}`).sort()).toEqual(['b.txt:2', 'docs/archive.dat:2', 'notes/late.txt:4']);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_SET_ASIDE_DIR);
  // Proved under the default rules, moved aside, proved under the pinned rules, cut into windows and proved again, its second reading proved (R112), then scanned.
  expect(trees).toHaveLength(5);
  expect(trees[4]).toEqual(['a.txt', 'b.txt', `${SCAN_SET_ASIDE_DIR}/000000`, `${SCAN_SET_ASIDE_DIR}/000000.000000`, `${SCAN_SET_ASIDE_DIR}/000001`, `${SCAN_SET_ASIDE_DIR}/000001.000000`, `${SCAN_SET_ASIDE_DIR}/000001.000001`, `${SCAN_SET_ASIDE_DIR}/piece-000000`]);
});

test('without the windows, a file the scanner stops reading for its bytes is refused naming it, never read as clean', async () => {
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'notes/late.txt': `${'a'.repeat(30_000)}${ZIP}${'b'.repeat(25_000)}\n${SECRET}\n` }, chunked(true));
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) {
    expect(outcome.reason).toContain('did not report the secret the runtime put at 1 of the 2 paths the tree holds, notes/late.txt among them');
    expect(outcome.reason).not.toContain(SCAN_SET_ASIDE_DIR);
  }
});

test("a link's target text is scanned, and its finding is reported at the link's path", async () => {
  await mkdir(join(root, 'tree', 'conf'), { recursive: true });
  await symlink(`TOKEN=${SECRET}`, join(root, 'tree', 'conf', 'key'), 'file');
  const { outcome, trees } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => `${f.location.path}:${String(f.location.line)}`)).toEqual(['conf/key:1']);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_SET_ASIDE_DIR);
  expect(trees.at(-1)).toEqual(['a.txt', 'conf/key', `${SCAN_SET_ASIDE_DIR}/link-000000`]);
});

test("a link's text the rules hide is refused naming the link", async () => {
  await mkdir(join(root, 'tree'), { recursive: true });
  await symlink('elsewhere.txt', join(root, 'tree', 'key'), 'file');
  const { outcome } = await scanWith({ 'a.txt': 'x\n' }, hiding((path) => path.startsWith(SCAN_SET_ASIDE_DIR)), PINNED);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('at 1 of the 2 paths the tree holds, key among them');
});

// R94 review, codex-1 and gemini-2: the seed in the file's own bytes is not the proof, which is the seed after them.
test("a file that holds the seed in its own bytes before a read the scanner stops at is still read to its end", async () => {
  const seed = STAND_IN_SECRET_SCANNER.proof?.text ?? '';
  const trap = `${seed}${'a'.repeat(10_000 - seed.length)}${ZIP}\n${SECRET}\n`;
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'trap.txt': trap }, chunked());
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => `${f.location.path}:${String(f.location.line)}`)).toContain('trap.txt:3');
});

// R94 review, codex-2 and gemini-1: a window boundary must not lose what the scanner's own reads found.
test('a secret the scanner reads whole before it stops is still reported once the file is cut into windows', async () => {
  const edge = `${'a'.repeat(10_000 - SECRET.length)}${SECRET}${ZIP}\n${SECRET}\n`;
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'edge.dat': edge }, chunked());
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => `${f.location.path}:${String(f.location.line)}`).sort()).toEqual(['edge.dat:1', 'edge.dat:2']);
});

// R94 review, gemini-3: the proof is the runtime's own file, whatever the mode of the file it copies.
test('a read-only file is proved and scanned, never thrown on', async () => {
  const tree = join(root, 'tree');
  await mkdir(tree, { recursive: true });
  await writeFile(join(tree, 'locked.txt'), `${SECRET}\n`);
  await chmod(join(tree, 'locked.txt'), 0o444);
  const { outcome } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
  await chmod(join(tree, 'locked.txt'), 0o644);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['locked.txt']);
});

// R94 review, gemini-5: a match that starts on a window's own leading newline is on the file's first line, never line 0.
test("a finding on a window's leading newline is reported at a line of the file", async () => {
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'z.dat': `${ZIP}${'a'.repeat(9_999 - ZIP.length)}${SECRET}\n` }, chunked(false, true));
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => `${f.location.path}:${String(f.location.line)}`)).toEqual(['z.dat:1']);
});

// R95, #376: a directory's mode governs a rename and an unlink in it on Linux, and no mode refuses root, so these run where it does.
const MODES_GOVERN = process.platform !== 'win32' && process.getuid?.() !== 0;

/** Makes each of `dirs` under `tree` mode `mode`, deepest first. */
async function modes(tree: string, dirs: readonly string[], mode: number): Promise<void> {
  for (const dir of [...dirs].reverse()) await chmod(join(tree, ...dir.split('/')), mode);
}

test.skipIf(!MODES_GOVERN)('a directory the tree holds read-only is set aside in, moved from and removed in the copy, and the tree keeps its mode', async () => {
  const tree = join(root, 'tree');
  const dirs = ['locked', 'locked/node_modules', 'locked/node_modules/pkg'];
  await mkdir(join(tree, 'locked', 'node_modules', 'pkg'), { recursive: true });
  // The scanner's in-tree file is set aside by a rename, and a file its default rules hide is moved by one (R85).
  await writeFile(join(tree, 'locked', '.gitleaksignore'), 'nothing\n');
  await writeFile(join(tree, 'locked', 'node_modules', 'pkg', 'index.js'), `const t = '${SECRET}';\n`);
  await modes(tree, dirs, 0o555);
  try {
    const { outcome } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['locked/node_modules/pkg/index.js']);
    // The scratch directory is gone, and the person's tree is as it was.
    expect(await readdir(root)).toEqual(['tree']);
    expect((await stat(join(tree, 'locked'))).mode & 0o777).toBe(0o555);
  } finally {
    await chmod(join(tree, 'locked'), 0o755);
    await modes(tree, dirs.slice(1), 0o755);
  }
});

test.skipIf(!MODES_GOVERN)('a scratch directory an earlier scan left with a read-only directory in it is removed, and the scan runs', async () => {
  const left = join(root, 'scratch', 'tree', 'locked');
  await mkdir(left, { recursive: true });
  await writeFile(join(left, 'a.txt'), 'x\n');
  await chmod(left, 0o555);
  try {
    const { outcome } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(await readdir(root)).toEqual(['tree']);
  } finally {
    await chmod(left, 0o755).catch(() => undefined);
  }
});

// R95 review, codex-1, gemini framing: a file of the tree the runtime cannot read stops the copy, which is a refusal naming it.
test.skipIf(!MODES_GOVERN)('a file of the tree the runtime cannot read is a refusal naming it, before any sandbox, and the scratch directory is removed', async () => {
  const tree = join(root, 'tree');
  await mkdir(join(tree, 'src'), { recursive: true });
  await writeFile(join(tree, 'src', 'sealed.txt'), `${SECRET}\n`);
  await chmod(join(tree, 'src', 'sealed.txt'), 0o000);
  try {
    const { outcome, trees } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
    expect(outcome).toEqual({ ok: false, at: 'provision', reason: 'its copy of the tree could not be made at src/sealed.txt: EACCES' });
    expect(trees).toEqual([]);
    expect(await readdir(root)).toEqual(['tree']);
  } finally {
    await chmod(join(tree, 'src', 'sealed.txt'), 0o644);
  }
});

// R95 review, gemini-4: the walk that makes the copy the runtime's never follows a link out of it.
test.skipIf(process.platform === 'win32')('a link in the tree to a read-only directory outside it leaves that directory as it was', async () => {
  const outside = join(root, 'outside');
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'kept.txt'), 'x\n');
  await chmod(outside, 0o555);
  const tree = join(root, 'tree');
  await mkdir(tree, { recursive: true });
  await symlink(outside, join(tree, 'out'));
  try {
    const { outcome } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect((await stat(outside)).mode & 0o777).toBe(0o555);
    expect(await readdir(outside)).toEqual(['kept.txt']);
  } finally {
    await chmod(outside, 0o755);
  }
});

// R112: the scanner matches each read on its own, so a secret across a read's end is whole in neither read. A second reading covers each boundary.
/** A file whose secret starts `before` bytes ahead of byte `boundary`: `head`, filler to the line before it, then the secret's line. */
const across = (head: string, boundary: number, before: number): string => `${head}${'b'.repeat(boundary - before - 1 - head.length)}\n${SECRET}\n`;
const at = (outcome: Awaited<ReturnType<typeof scanWith>>['outcome']): string[] => {
  if (!outcome.ok) throw new Error(outcome.reason);
  return (outcome.result.findings ?? []).map((f) => `${f.location.path}:${String(f.location.line)}`).sort();
};

test("a secret across the end of one of the scanner's reads of a file is reported once at the file's own path and line", async () => {
  const files = { 'a.txt': 'x\n', 'first.txt': across('', 10_000, 10), 'second.txt': across(`one\ntwo\n`, 20_000, 30), 'third.txt': `${across('', 30_000, 1)}${'c'.repeat(12_000)}\n` };
  const { outcome, trees } = await scanWith(files, chunked());
  expect(at(outcome)).toEqual(['first.txt:2', 'second.txt:4', 'third.txt:2']);
  expect(JSON.stringify(outcome)).not.toContain(SCAN_SET_ASIDE_DIR);
  // The default rules' proof, then the pieces' proof, then the scan: one piece for each boundary of each file over one read.
  expect(trees).toHaveLength(3);
  expect(trees[2]?.filter((name) => name.startsWith(SCAN_SET_ASIDE_DIR))).toHaveLength(1 + 2 + 4);
});

test("a secret across the boundary between two of a file's windows is reported once at the file's own path and line", async () => {
  const files = { 'a.txt': 'x\n', 'first.dat': across(ZIP, 9_999, 12), 'second.dat': across(`${ZIP}\n`, 19_998, 3) };
  expect(at((await scanWith(files, chunked())).outcome)).toEqual(['first.dat:2', 'second.dat:3']);
});

test('a secret whole in both readings, or in a read and a window, is reported once', async () => {
  // In the first read of a file over one read, and in the piece across its boundary.
  const both = `${'a'.repeat(7_000)}\n${SECRET}\n${'b'.repeat(8_000)}\n`;
  // Whole in the file's first read, across the end of its first window, before the read at which the scanner stops.
  const edge = `${'a'.repeat(10_000 - SECRET.length)}${SECRET}${ZIP}\n${SECRET}\n`;
  // The same secret twice on one line, both inside one read.
  const twice = `${'a'.repeat(9_000)}\n${SECRET} ${SECRET}\n${'b'.repeat(5_000)}\n`;
  expect(at((await scanWith({ 'a.txt': 'x\n', 'both.txt': both, 'edge.dat': edge, 'twice.txt': twice }, chunked())).outcome)).toEqual(['both.txt:2', 'edge.dat:1', 'edge.dat:2', 'twice.txt:2', 'twice.txt:2']);
});

test('a piece the scanner does not report is refused naming the file, never read as clean', async () => {
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'big.txt': `${'a'.repeat(15_000)}\n` }, hiding((path) => path.startsWith(`${SCAN_SET_ASIDE_DIR}/piece-`)), PINNED);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) {
    expect(outcome.reason).toContain('at 1 of the 2 paths the tree holds, big.txt among them');
    expect(outcome.reason).not.toContain(SCAN_SET_ASIDE_DIR);
  }
});

// R112, D-R112-02: the README's limit. A match of 5,000 bytes across a boundary is whole in the piece across it at either edge; one of 5,001 is not.
test('a match of up to 5,000 bytes across a boundary is reported, at either edge of the piece across it', async () => {
  const scanner = chunked(false, false, '|L{5001}|K{5000}');
  const shift = (head: number, match: string): string => `${'a'.repeat(head - 1)}\n${match}\n${'b'.repeat(12_000)}\n`;
  const files = {
    'a.txt': 'x\n',
    // Its first byte is the piece's first byte past the newline, and its last is the first past the boundary.
    'low.txt': shift(10_000 - 4_999, 'K'.repeat(5_000)),
    // Its first byte is the last before the boundary.
    'high.txt': shift(10_000 - 1, 'K'.repeat(5_000)),
    // One byte more is whole in neither reading: the limit is stated, not closed.
    'over.txt': shift(10_000 - 5_000, 'L'.repeat(5_001)),
  };
  expect(at((await scanWith(files, scanner)).outcome)).toEqual(['high.txt:2', 'low.txt:2']);
});

// R119, #451: each copy of a secret in the file is a finding, wherever on a line it is and whichever reading found it.
const placesOf = (outcome: Awaited<ReturnType<typeof scanWith>>['outcome']): string[] => {
  if (!outcome.ok) throw new Error(outcome.reason);
  return (outcome.result.findings ?? []).map((f) => `${f.location.path}:${String(f.location.line)}:${String(f.location.column)}`).sort();
};
/** One line of `length` bytes with the secret at each of `starts`, after `head`. */
const line = (length: number, starts: readonly number[], head = ''): string => {
  const bytes = Buffer.alloc(length, 'a');
  for (const start of starts) bytes.write(SECRET, start);
  return `${head}${bytes.toString()}\n`;
};

test('#451: the same secret twice on one line is two findings, one seen only in a read and one only across a boundary', async () => {
  const files = {
    'a.txt': 'x\n',
    // One whole in the first read and outside the piece, one across the boundary: each reading holds one.
    'issue.txt': line(16_000, [100, 9_990]),
    // At one column of two reads, so the report gives both the same line and column.
    'same.txt': line(30_000, [100, 10_100]),
    // One in the file's own read and the piece both, after another line: one finding.
    'once.txt': line(16_000, [7_000], 'one\n'),
  };
  expect(placesOf((await scanWith(files, chunked())).outcome)).toEqual(['issue.txt:1:101', 'issue.txt:1:9991', 'once.txt:2:7001', 'same.txt:1:101', 'same.txt:1:10101']);
});

test('#451: in a file read in windows, each copy on a line is one finding at its place in the file', async () => {
  // In the first window; across its end; in the second window and the piece across its start; in the third window.
  const text = `${ZIP}${line(30_000, [200, 9_990, 14_000, 25_000])}`;
  const expected: string[] = [];
  for (let found = text.indexOf(SECRET); found !== -1; found = text.indexOf(SECRET, found + 1)) expected.push(`w.dat:1:${String(found + 1)}`);
  expect(expected).toHaveLength(4);
  expect(placesOf((await scanWith({ 'a.txt': 'x\n', 'w.dat': text }, chunked())).outcome)).toEqual([...expected].sort());
});

// R119 review, codex-1 and gemini-1, codex-2, codex-3, gemini-2.
/** The stand-in that reads as gitleaks does, under the rule `pattern`, whose first group is the secret. */
function ruled(pattern: string): SecurityScanner {
  const script = chunked().invocation('').at(-1) ?? '';
  const other = script.replace(/const pattern = .*?\/g;/, () => `const pattern = /${pattern}/g;`);
  expect(other).not.toBe(script);
  return { ...STAND_IN_SECRET_SCANNER, invocation: () => ['node', '-e', other] };
}
/** One line of `length` bytes with each text at its offset, between characters no rule here reads as part of a word. */
const among = (length: number, texts: Readonly<Record<number, string>>): string => {
  const bytes = Buffer.alloc(length, '.');
  for (const [start, text] of Object.entries(texts)) bytes.write(text, Number(start));
  return `${bytes.toString()}\n`;
};

test('codex-1, gemini-1: text the rule did not match, at the column of one it did, is never counted as a second finding', async () => {
  const bounded = ruled('\\b(SEEDED-SECRET-[A-Z0-9]{20})\\b');
  const both = await scanWith({ 'a.txt': 'x\n', 'b.txt': among(13_000, { 100: SECRET, 10_100: SECRET }) }, bounded);
  expect(placesOf(both.outcome)).toEqual(['b.txt:1:101', 'b.txt:1:10101']);
  await fresh();
  // The second is inside a word, so the scanner reports the column once and two reads hold the text at it.
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'b.txt': among(13_000, { 100: SECRET, 10_099: `a${SECRET}` }) }, bounded);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) {
    expect(outcome.reason).toContain('reported a secret at line 1 of b.txt');
    expect(outcome.reason).not.toContain(SECRET);
  }
});

test('codex-2: two reports that may be of two copies, one inside the match of the other, are never taken for one', async () => {
  const repeated = ruled(`(${SECRET.slice(0, 14)}[A-Z0-9]{20})(?: end ${SECRET})?`);
  const pair = `${SECRET} end ${SECRET}`;
  // Only the file's own read holds either copy, so there is one report and nothing to tell it from.
  expect((placesOf((await scanWith({ 'a.txt': 'x\n', 'b.txt': among(13_000, { 100: pair }) }, repeated)).outcome))).toHaveLength(1);
  await fresh();
  // The piece across byte 10,000 starts at 5,001, inside the first copy, and reports the second alone.
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'b.txt': among(13_000, { 4_990: pair }) }, repeated);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) expect(outcome.reason).toContain('reported a secret at line 1 of b.txt');
});

test('a file named after the secret it holds is at one redacted path, whichever reading found the secret', async () => {
  // One copy whole in the first read, one only in the piece across its end.
  const { outcome } = await scanWith({ 'a.txt': 'x\n', [`${SECRET}.txt`]: line(16_000, [100, 9_990]) }, chunked());
  if (!outcome.ok) throw new Error(outcome.reason);
  const [finding] = outcome.result.findings ?? [];
  const path = `[redacted:${finding?.fingerprint ?? ''}].txt`;
  expect(placesOf(outcome)).toEqual([`${path}:1:101`, `${path}:1:9991`]);
  expect(JSON.stringify(outcome)).not.toContain(SECRET);
});

test('a finding whose text is not in the bytes at the place the scanner gives refuses the scan, naming the file and not the secret', async () => {
  const scanner = chunked();
  const script = scanner.invocation('').at(-1) ?? '';
  const shifted: SecurityScanner = { ...scanner, invocation: () => ['node', '-e', script.replace('process.stdout.write(JSON.stringify(found));', "process.stdout.write(JSON.stringify(found.map((f) => f.File === 'b.txt' ? { ...f, StartColumn: f.StartColumn + 3 } : f)));")] };
  const { outcome } = await scanWith({ 'a.txt': 'x\n', 'b.txt': `key ${SECRET}\n` }, shifted);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!outcome.ok) {
    expect(outcome.reason).toContain('reported a secret at line 1 of b.txt that the runtime could not find in the bytes it scanned');
    expect(outcome.reason).not.toContain(SECRET);
  }
});

// R118: a rule set the runtime's own rule cannot be added to is a scan that does not run, never one without the rule.
test('a scan whose rules cannot take the runtime\'s own rule is refused, and no sandbox is given them', async () => {
  const { outcome, rules } = await scanWith({ 'a.txt': 'x\n' }, STAND_IN_SECRET_SCANNER, 'rules = "none"\n');
  expect(outcome.ok).toBe(false);
  if (outcome.ok) return;
  expect(outcome.reason).toContain("its rules are not a rule set the runtime's own rules can be added to");
  expect(rules.some((written) => written.includes('rules = "none"'))).toBe(false);
});
