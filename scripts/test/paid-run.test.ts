/**
 * `scripts/paid-run.ts` (D-TOOLING-47): one hold for every session, taken
 * before the week is summed. Each test runs the script as a session does, in
 * a scratch repository.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'paid-run.ts');
const DAY = 24 * 60 * 60 * 1000;

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), 'paid-run-'));
  dirs.push(root);
  const cwd = join(root, 'main');
  mkdirSync(cwd);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd });
  return cwd;
}

const handoff = (cwd: string): string => join(cwd, '.claude', 'handoff');
const ledger = (cwd: string): string => join(handoff(cwd), 'run-driver-ledger.jsonl');
const lines = (cwd: string): string[] => existsSync(ledger(cwd)) ? readFileSync(ledger(cwd), 'utf8').split('\n').filter((l) => l !== '') : [];
const line = (ago: number, kind = 'label', usd: unknown = 0.4): string => JSON.stringify({ at: new Date(Date.now() - ago).toISOString(), unit: 'R1', pr: 1, kind, usd });

function seed(cwd: string, text: string): void {
  mkdirSync(handoff(cwd), { recursive: true });
  writeFileSync(ledger(cwd), text);
}

function run(cwd: string, ...args: string[]): { code: number | null; out: string } {
  const ran = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  return { code: ran.status, out: ran.stdout + ran.stderr };
}

const reserve = (pr: number, kind = 'label'): string[] => ['reserve', '--pr', String(pr), '--unit', `R${String(pr)}`, '--kind', kind];

test('of sessions that ask at the same moment, one reserves and the rest are told who holds it', async () => {
  // Every process loads, waits for the same instant, then runs. Without the
  // wait they start far enough apart that a look followed by a write passes.
  for (let round = 0; round < 4; round += 1) {
    const cwd = repo();
    const start = `data:text/javascript,while(Date.now()<${String(Date.now() + 1_000)});`;
    const codes = await Promise.all([1, 2, 3, 4, 5, 6].map((pr) => new Promise<number | null>((done) => {
      spawn(process.execPath, ['--import', start, SCRIPT, ...reserve(pr)], { cwd, stdio: 'ignore' }).on('close', done);
    })));
    expect([...codes].sort()).toEqual([0, 3, 3, 3, 3, 3]);
    expect(lines(cwd)).toHaveLength(1);
    // Nothing half-made is left beside the hold.
    expect(readdirSync(handoff(cwd)).sort()).toEqual(['paid-run-hold.json', 'run-driver-ledger.jsonl']);
  }
}, 30_000);

test('a worktree and the main checkout share one hold and one ledger', () => {
  const cwd = repo();
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'base'], { cwd });
  const tree = join(cwd, '..', 'tree');
  execFileSync('git', ['worktree', 'add', '-q', '--detach', tree], { cwd });
  expect(run(tree, ...reserve(7)).code).toBe(0);
  expect(existsSync(join(tree, '.claude'))).toBe(false);
  expect(lines(cwd)).toHaveLength(1);
  const second = run(cwd, ...reserve(8));
  expect(second.code).toBe(3);
  expect(second.out).toContain('#7 (R7) for a paid run');
}, 30_000);

test('a merge and a paid run hold each other off, and only the holder releases', () => {
  const cwd = repo();
  expect(run(cwd, 'hold', '--pr', '5', '--unit', 'amend').code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(3);
  expect(lines(cwd)).toHaveLength(0);
  expect(run(cwd, 'release', '--pr', '6').code).toBe(3);
  expect(run(cwd, 'release', '--pr', '5').code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(run(cwd, 'hold', '--pr', '5', '--unit', 'amend').code).toBe(3);
}, 30_000);

test('the holder may rerun, and may not start a second labelled run', () => {
  const cwd = repo();
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(3);
  expect(run(cwd, ...reserve(6, 'rerun')).code).toBe(0);
  expect(run(cwd, ...reserve(7, 'rerun')).code).toBe(3);
  expect(lines(cwd)).toHaveLength(2);
}, 30_000);

test('the twentieth run fits the cap, the next is refused and holds nothing, and an approval is written down', () => {
  const cwd = repo();
  // Old lines, and lines of another kind, are not counted.
  seed(cwd, `${[line(8 * DAY), line(DAY, 'benchmark', 5), ...Array.from({ length: 19 }, () => line(DAY))].join('\n')}\n`);
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(run(cwd, 'release', '--pr', '6').code).toBe(0);
  const over = run(cwd, ...reserve(7));
  expect(over.code).toBe(4);
  expect(over.out).toContain('$8.40');
  expect(run(cwd, 'status').out).toMatch(/20 paid runs in 7 days, \$8\.00 of \$8\.00; room for 0\s+free/u);
  expect(run(cwd, ...reserve(7), '--approved', ' ').code).toBe(4);
  expect(run(cwd, ...reserve(7), '--approved', 'over cap, maintainer approved').code).toBe(0);
  expect(JSON.parse(lines(cwd).at(-1) ?? '')).toMatchObject({ pr: 7, unit: 'R7', kind: 'label', usd: 0.4, note: 'over cap, maintainer approved' });
}, 30_000);

test('a ledger line that cannot be read refuses, and takes no hold', () => {
  for (const bad of ['{"at":', line(DAY, 'label', '0.4'), JSON.stringify({ kind: 'label', usd: 0.4 })]) {
    const cwd = repo();
    seed(cwd, `${bad}\n`);
    expect(run(cwd, ...reserve(6)).code).toBe(1);
    expect(readdirSync(handoff(cwd))).toEqual(['run-driver-ledger.jsonl']);
    expect(lines(cwd)).toEqual([bad]);
  }
}, 30_000);

test('a hold that cannot be read counts as held', () => {
  const cwd = repo();
  seed(cwd, '');
  writeFileSync(join(handoff(cwd), 'paid-run-hold.json'), '');
  expect(run(cwd, ...reserve(6)).code).toBe(1);
  expect(run(cwd, 'release', '--pr', '6').code).toBe(1);
  expect(lines(cwd)).toHaveLength(0);
}, 30_000);

test('a ledger with no newline at its end keeps its last line whole', () => {
  const cwd = repo();
  const last = line(DAY);
  seed(cwd, last);
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(lines(cwd)).toHaveLength(2);
  expect(lines(cwd)[0]).toBe(last);
}, 30_000);

test('arguments it does not know are refused before anything is written', () => {
  const cwd = repo();
  for (const args of [[], ['reserve'], ['reserve', '--pr', '0', '--unit', 'R1', '--kind', 'label'], ['reserve', '--pr', '1', '--unit', 'R1', '--kind', 'benchmark'], ['hold', '--pr', '1'], ['release']]) {
    expect(run(cwd, ...args).code).toBe(1);
  }
  expect(existsSync(join(cwd, '.claude'))).toBe(false);
}, 30_000);
