/**
 * What a security check's copy of the tree holds (R36b, D-R36b-10). A check
 * runs over the runtime's install of the lockfile, and a task's writes to a
 * dependency tree are escalated and never carried into the tree the checks
 * judge (D-R15-05), so a dependency tree is the install's, never the change's.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCAN_PROOF_FILE, STAND_IN_SECRET_SCANNER, STAND_IN_STATIC_ANALYSIS_SCANNER, type SecurityScanner } from '@olympus-ai/adapters';
import type { SecurityCheckSpec } from '@olympus-ai/integrity';
import { StubSandboxProvider, type ExecOptions, type ExecResult, type SandboxHandle } from '@olympus-ai/sandbox';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { scanTree } from '../src/index.js';

/** Every file under the working directory, as `/`-separated paths, one per line. */
const LIST = "const fs=require('fs'),p=require('path');const w=(d,r)=>fs.readdirSync(d,{withFileTypes:true}).flatMap((e)=>e.isDirectory()?w(p.join(d,e.name),r+e.name+'/'):[r+e.name]);process.stdout.write(w('.','').join('\\n'))";

class ListingSandbox extends StubSandboxProvider {
  listed = '';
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
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed, stack: tree,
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
async function scanWith(files: Readonly<Record<string, string>>, scanner: SecurityScanner, config: string | null = null, stack?: string) {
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
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed: [], stack: stack ?? tree,
  });
  return { outcome, listed: sandbox.listed };
}

const RULES = 'rules:\n  - id: sink\n    pattern: eval(...)\n    message: m\n    languages: [javascript]\n    severity: ERROR\n';
const NODE = { 'package.json': '{ "name": "x" }', 'src/app.js': 'module.exports = 1;\n' };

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

test('a static-analysis scan that read none of the source its tree holds is refused; with no source of its stack it is not', async () => {
  const readsNothing: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => ['package.json'] };
  const refused = await scanWith(NODE, readsNothing, RULES);
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('the static-analysis scanner stand-in/static-analysis scanned none of the 1 source files the tree holds, src/app.js among them');
  await rm(join(root, 'tree'), { recursive: true, force: true });
  // No manifest: no stack, so no source of one. And a manifest with no source file: nothing to have read.
  expect((await scanWith({ 'src/app.js': 'module.exports = 1;\n' }, readsNothing, RULES)).outcome.ok).toBe(true);
  await rm(join(root, 'tree'), { recursive: true, force: true });
  expect((await scanWith({ 'package.json': '{ "name": "x" }', 'README.md': '# x\n' }, readsNothing, RULES)).outcome.ok).toBe(true);
  await rm(join(root, 'tree'), { recursive: true, force: true });
  // A Python project's source is its .py files.
  expect((await scanWith({ 'pyproject.toml': '[project]\nname = "x"\n', 'app.py': 'x = 1\n' }, readsNothing, RULES)).outcome.ok).toBe(false);
});

test('a static-analysis report that does not say what it scanned is refused, and one that read the source is not', async () => {
  const silent: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => undefined };
  const refused = await scanWith(NODE, silent, RULES);
  expect(refused.outcome).toMatchObject({ ok: false, at: 'exec' });
  if (!refused.outcome.ok) expect(refused.outcome.reason).toContain('does not say which files it scanned');
  await rm(join(root, 'tree'), { recursive: true, force: true });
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
    parse: () => [{ rule: 'token-label', location: { path: SCAN_PROOF_FILE, line: 1 }, fingerprint: 'f'.repeat(64) }],
  };
  const { outcome } = await scanWith({ 'a.txt': 'x\n' }, other);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
});

test('gemini-6: a secret the tree holds is still reported once the seeded one is removed', async () => {
  const { outcome } = await scanWith({ 'a.txt': `${['SEEDED', 'SECRET', 'ABCDEFGHIJ0123456789'].join('-')}\n` }, STAND_IN_SECRET_SCANNER);
  if (!outcome.ok) throw new Error(outcome.reason);
  expect(outcome.result.findings?.map((f) => f.location.path)).toEqual(['a.txt']);
  expect(JSON.stringify(outcome.result)).not.toContain(SCAN_PROOF_FILE);
});

test('codex-2: the source a scan must have read is named by the stack tree, not by a manifest the scanned tree holds or lacks', async () => {
  const stack = join(root, 'base');
  await mkdir(stack, { recursive: true });
  await writeFile(join(stack, 'package.json'), '{ "name": "x" }');
  const readsNothing: SecurityScanner = { ...STAND_IN_STATIC_ANALYSIS_SCANNER, scanned: () => [] };
  // The scanned tree has dropped its manifest; the base still names the stack.
  const { outcome } = await scanWith({ 'src/app.js': 'module.exports = 1;\n' }, readsNothing, RULES, stack);
  expect(outcome).toMatchObject({ ok: false, at: 'exec' });
});

test('gemini-5: a scanner\'s in-tree file and the seeded file\'s name are matched whatever their case', async () => {
  const lists: SecurityScanner = { ...STAND_IN_SECRET_SCANNER, proof: null, invocation: () => ['node', '-e', LIST], parse: () => [] };
  const aside = await scanWith({ '.GITLEAKSIGNORE': 'x.py:github-pat:1\n', 'x.py': 'x\n' }, lists);
  expect(aside.outcome.ok, JSON.stringify(aside.outcome)).toBe(true);
  expect(aside.listed.split('\n').sort()).toEqual(['.GITLEAKSIGNORE.scan-set-aside', 'x.py']);
  await rm(join(root, 'tree'), { recursive: true, force: true });
  const clash = await scanWith({ [SCAN_PROOF_FILE.toUpperCase()]: 'mine\n' }, STAND_IN_SECRET_SCANNER);
  expect(clash.outcome).toMatchObject({ ok: false, at: 'provision' });
});
