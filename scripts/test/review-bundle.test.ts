/**
 * The review bundle generator (D-TOOLING-46), run against throwaway
 * repositories. Each case is a way R46b's external review found code could
 * reach neither reviewer while the old checks passed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-bundle.sh');

/** Git's own bash: on Windows, `bash` on the PATH is WSL's, which cannot run git for Windows. */
function bash(): string {
  if (process.platform !== 'win32') return 'bash';
  const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  const found = resolve(exec, '..', '..', '..', 'bin', 'bash.exe');
  if (!existsSync(found)) throw new Error(`no bash beside git at ${found}`);
  return found;
}

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function put(cwd: string, path: string, text: string): void {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), text);
}

/** A repository whose base commit holds `files`, tagged `reviewed/X` so the base has a slash, as real ones do. */
function repo(files: Record<string, string>): string {
  const cwd = mkdtempSync(join(tmpdir(), 'review-bundle-'));
  dirs.push(cwd);
  git(cwd, 'init', '-q', '-b', 'main');
  git(cwd, 'config', 'user.email', 'test@example.invalid');
  git(cwd, 'config', 'user.name', 'test');
  git(cwd, 'config', 'core.autocrlf', 'false');
  for (const [path, text] of Object.entries(files)) put(cwd, path, text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'base');
  git(cwd, 'tag', 'reviewed/X');
  return cwd;
}

function commit(cwd: string): void {
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'change');
}

function build(cwd: string): { code: number; bundle: string; stderr: string } {
  const out = join(cwd, '..', `${cwd.split(/[\\/]/u).at(-1) ?? 'x'}.bundle.txt`);
  dirs.push(out);
  const ran = spawnSync(bash(), [SCRIPT, 'reviewed/X', out], { cwd, encoding: 'utf8' });
  return { code: ran.status ?? -1, bundle: existsSync(out) ? readFileSync(out, 'utf8') : '', stderr: ran.stderr };
}

const sections = (bundle: string): string[] => [...bundle.matchAll(/^===== (.*) =====$/gmu)].map((m) => m[1] ?? '');

test('a modified file under a dot-directory goes in as a diff, not whole, with the base tag holding a slash', () => {
  const cwd = repo({ '.claude/skills/x/SKILL.md': 'one\ntwo\nthree\n' });
  put(cwd, '.claude/skills/x/SKILL.md', 'one\nTWO\nthree\n');
  commit(cwd);
  const { code, bundle } = build(cwd);
  expect(code).toBe(0);
  expect(bundle).toMatch(/^diff --git a\/\.claude\/skills\/x\/SKILL\.md/mu);
  expect(bundle).toMatch(/^-two$/mu);
  expect(bundle).toMatch(/^\+TWO$/mu);
});

test('a deleted file is a section showing what was removed', () => {
  const cwd = repo({ 'test/guard.test.ts': 'expect(guard()).toBe(true);\n', 'a.ts': 'x\n' });
  rmSync(join(cwd, 'test/guard.test.ts'));
  commit(cwd);
  const { code, bundle } = build(cwd);
  expect(code).toBe(0);
  expect(sections(bundle)).toEqual(['test/guard.test.ts']);
  expect(bundle).toMatch(/^-expect\(guard\(\)\)\.toBe\(true\);$/mu);
});

test('a changelog is left out only where the release tool writes one, and every left-out path is named', () => {
  const cwd = repo({ 'CHANGELOG.md': '# root\n', 'packages/a/package.json': '{}\n', 'packages/a/CHANGELOG.md': '# a\n' });
  put(cwd, 'CHANGELOG.md', '# root\n\n## 2\n');
  put(cwd, 'packages/a/CHANGELOG.md', '# a\n\n## 2\n');
  put(cwd, 'packages/a/src/CHANGELOG.md', 'run me\n');
  put(cwd, 'scripts/CHANGELOG.md', 'echo hidden\n');
  commit(cwd);
  const { code, bundle } = build(cwd);
  expect(code).toBe(0);
  expect(sections(bundle).sort()).toEqual(['packages/a/src/CHANGELOG.md', 'scripts/CHANGELOG.md']);
  expect(bundle).toContain('=== EXCLUDED ===\nM CHANGELOG.md\nM packages/a/CHANGELOG.md\n');
  expect(bundle).toContain('echo hidden');
});

test('a new file goes in as committed, not as the working tree holds it', () => {
  const cwd = repo({ 'a.ts': 'x\n' });
  put(cwd, 'b.ts', 'committed\n');
  commit(cwd);
  put(cwd, 'b.ts', 'uncommitted\n');
  const { code, bundle } = build(cwd);
  expect(code).toBe(0);
  expect(bundle).toContain('committed\n');
  expect(bundle).not.toContain('uncommitted');
});

test('a path outside plain ASCII is a section of its own', () => {
  const cwd = repo({ 'a.ts': 'x\n' });
  put(cwd, 'café.ts', 'export const c = 1;\n');
  commit(cwd);
  const { code, bundle } = build(cwd);
  expect(code).toBe(0);
  expect(sections(bundle)).toEqual(['café.ts']);
});

test('a line in a changed file shaped like a section header fails the build, naming the mismatch', () => {
  const cwd = repo({ 'a.ts': 'x\n' });
  put(cwd, 'b.md', 'text\n===== a/fake.ts =====\nmore\n');
  commit(cwd);
  const { code, stderr } = build(cwd);
  expect(code).toBe(1);
  expect(stderr).toMatch(/FAIL: the sections are not the changed paths/u);
});

test('a line in a changed file shaped like the end nonce fails the build', () => {
  const cwd = repo({ 'a.ts': 'x\n' });
  put(cwd, 'b.md', `=== BUNDLE END === ${'0'.repeat(32)}\n`);
  commit(cwd);
  const { code, stderr } = build(cwd);
  expect(code).toBe(1);
  expect(stderr).toMatch(/FAIL: the nonce line appears more than once/u);
});

test('a base that names no commit is refused before anything is written', () => {
  const cwd = repo({ 'a.ts': 'x\n' });
  const out = join(cwd, '..', 'none.bundle.txt');
  const ran = spawnSync(bash(), [SCRIPT, 'reviewed/NOPE', out], { cwd, encoding: 'utf8' });
  expect(ran.status).toBe(1);
  expect(existsSync(out)).toBe(false);
});
