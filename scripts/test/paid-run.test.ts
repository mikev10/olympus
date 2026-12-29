/**
 * `scripts/paid-run.ts` (D-TOOLING-47, D-TOOLING-48): one hold for every
 * session, known by the token it was given, taken before the week is summed.
 * Each test runs the script as a session does, in a scratch repository.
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

/** The token a command printed when it took the hold. */
function token(ran: { out: string }): string {
  const found = /^token: ([0-9a-f-]{36})$/mu.exec(ran.out)?.[1];
  if (found === undefined) throw new Error(`no token in ${JSON.stringify(ran.out)}`);
  return found;
}

/** Runs each argument list in a process of its own, all of them held until one instant. */
function together(cwd: string, commands: readonly string[][]): Promise<Array<number | null>> {
  const start = `data:text/javascript,while(Date.now()<${String(Date.now() + 1_000)});`;
  return Promise.all(commands.map((args) => new Promise<number | null>((done) => {
    spawn(process.execPath, ['--import', start, SCRIPT, ...args], { cwd, stdio: 'ignore' }).on('close', done);
  })));
}

const reserve = (pr: number, kind = 'label'): string[] => ['reserve', '--pr', String(pr), '--unit', `R${String(pr)}`, '--kind', kind];

test('of sessions that ask at the same moment, one reserves and the rest are told who holds it', async () => {
  // Every process loads, waits for the same instant, then runs. Without the
  // wait they start far enough apart that a look followed by a write passes.
  for (let round = 0; round < 4; round += 1) {
    const cwd = repo();
    const codes = await together(cwd, [1, 2, 3, 4, 5, 6].map((pr) => reserve(pr)));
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
  const held = run(cwd, 'hold', '--pr', '5', '--unit', 'amend');
  expect(held.code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(3);
  expect(lines(cwd)).toHaveLength(0);
  expect(run(cwd, 'release', '--pr', '6', '--token', token(held)).code).toBe(3);
  expect(run(cwd, 'release', '--pr', '5', '--token', token(held)).code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(run(cwd, 'hold', '--pr', '5', '--unit', 'amend').code).toBe(3);
}, 30_000);

test('the holder may rerun, and may not start a second labelled run', () => {
  const cwd = repo();
  const first = run(cwd, ...reserve(6));
  expect(first.code).toBe(0);
  expect(run(cwd, ...reserve(6)).code).toBe(3);
  const again = run(cwd, ...reserve(6, 'rerun'), '--token', token(first));
  expect(again.code).toBe(0);
  // The rerun is under the hold already taken, so it hands out no second token.
  expect(again.out).not.toContain('token:');
  expect(run(cwd, ...reserve(7, 'rerun'), '--token', token(first)).code).toBe(3);
  expect(lines(cwd)).toHaveLength(2);
}, 30_000);

test('a second session on the same pull request can neither rerun under the hold nor release it, and changes nothing', () => {
  const cwd = repo();
  const first = run(cwd, ...reserve(6));
  const other = '00000000-0000-4000-8000-000000000000';
  const before = readFileSync(join(handoff(cwd), 'paid-run-hold.json'), 'utf8');
  for (const args of [reserve(6, 'rerun'), [...reserve(6, 'rerun'), '--token', other], ['release', '--pr', '6'], ['release', '--pr', '6', '--token', other], ['check', '--pr', '6', '--token', other]]) {
    const ran = run(cwd, ...args);
    expect(ran.code).toBe(3);
    expect(ran.out).not.toContain(token(first));
  }
  expect(readFileSync(join(handoff(cwd), 'paid-run-hold.json'), 'utf8')).toBe(before);
  // Neither the hold nor what anybody can ask for gives the token away.
  expect(before).not.toContain(token(first));
  expect(run(cwd, 'status').out).not.toContain(token(first));
  expect(run(cwd, 'check', '--pr', '6', '--token', token(first)).code).toBe(0);
  expect(run(cwd, 'check', '--pr', '7', '--token', token(first)).code).toBe(3);
  expect(lines(cwd)).toHaveLength(1);
}, 30_000);

test('a hold taken for a merge admits no rerun, by the session that took it either', () => {
  const cwd = repo();
  const held = run(cwd, 'hold', '--pr', '6', '--unit', 'R6');
  expect(run(cwd, ...reserve(6, 'rerun'), '--token', token(held)).code).toBe(3);
  expect(lines(cwd)).toHaveLength(0);
}, 30_000);

test('a token whose hold is gone reruns nothing, releases nothing, and does not pass a check', () => {
  const cwd = repo();
  const old = token(run(cwd, ...reserve(6)));
  expect(run(cwd, 'release', '--pr', '6', '--token', old).code).toBe(0);
  expect(run(cwd, ...reserve(6, 'rerun'), '--token', old).code).toBe(3);
  expect(run(cwd, 'check', '--pr', '6', '--token', old).code).toBe(3);
  // The same pull request, held again by another session.
  const next = token(run(cwd, ...reserve(6)));
  expect(next).not.toBe(old);
  expect(run(cwd, 'release', '--pr', '6', '--token', old).code).toBe(3);
  expect(run(cwd, 'check', '--pr', '6', '--token', next).code).toBe(0);
  expect(lines(cwd)).toHaveLength(2);
}, 30_000);

test('a hold whose token is lost is released on the maintainer\'s words alone, for the pull request it names', () => {
  const cwd = repo();
  expect(run(cwd, ...reserve(6)).code).toBe(0);
  expect(run(cwd, 'release', '--pr', '6', '--approved', ' ').code).toBe(3);
  expect(run(cwd, 'release', '--pr', '7', '--approved', 'left behind').code).toBe(3);
  expect(run(cwd, 'release', '--pr', '6', '--approved', 'left behind').code).toBe(0);
  // One written before holds had tokens is released the same way, and no other.
  writeFileSync(join(handoff(cwd), 'paid-run-hold.json'), JSON.stringify({ pr: 8, unit: 'R8', at: new Date().toISOString(), for: 'a merge' }));
  expect(run(cwd, 'release', '--pr', '8').code).toBe(3);
  expect(run(cwd, 'release', '--pr', '8', '--approved', 'left behind').code).toBe(0);
  expect(run(cwd, 'status').out).toContain('free');
}, 30_000);

test('reruns asked for at the same moment do not pass the cap between them', async () => {
  for (let round = 0; round < 4; round += 1) {
    const cwd = repo();
    seed(cwd, `${Array.from({ length: 18 }, () => line(DAY)).join('\n')}\n`);
    const held = token(run(cwd, ...reserve(6)));
    const codes = await together(cwd, Array.from({ length: 6 }, () => [...reserve(6, 'rerun'), '--token', held]));
    expect([...codes].sort()).toEqual([0, 4, 4, 4, 4, 4]);
    expect(lines(cwd)).toHaveLength(20);
    expect(readdirSync(handoff(cwd)).sort()).toEqual(['paid-run-hold.json', 'run-driver-ledger.jsonl']);
  }
}, 30_000);

test('a command waits for one that is changing the hold, and refuses where that one never ends', async () => {
  const cwd = repo();
  seed(cwd, '');
  const lock = join(handoff(cwd), 'paid-run-lock');
  writeFileSync(lock, 'pid 1');
  const waiting = together(cwd, [reserve(6)]);
  await new Promise((done) => setTimeout(done, 2_000));
  expect(lines(cwd)).toHaveLength(0);
  rmSync(lock);
  expect(await waiting).toEqual([0]);
  writeFileSync(lock, 'pid 1');
  const refused = run(cwd, ...reserve(6, 'rerun'));
  expect(refused.code).toBe(3);
  expect(refused.out).toContain('paid-run-lock');
  expect(existsSync(lock)).toBe(true);
  expect(lines(cwd)).toHaveLength(1);
}, 30_000);

test('the twentieth run fits the cap, the next is refused and holds nothing, and an approval is written down', () => {
  const cwd = repo();
  // Old lines, and lines of another kind, are not counted.
  seed(cwd, `${[line(8 * DAY), line(DAY, 'benchmark', 5), ...Array.from({ length: 19 }, () => line(DAY))].join('\n')}\n`);
  const last = run(cwd, ...reserve(6));
  expect(last.code).toBe(0);
  expect(run(cwd, 'release', '--pr', '6', '--token', token(last)).code).toBe(0);
  const over = run(cwd, ...reserve(7));
  expect(over.code).toBe(4);
  expect(over.out).toContain('$8.40');
  expect(run(cwd, 'status').out).toMatch(/20 paid runs in 7 days, \$8\.00 of \$8\.00; room for 0\s+free/u);
  expect(run(cwd, ...reserve(7), '--approved', ' ').code).toBe(4);
  expect(run(cwd, ...reserve(7), '--approved', 'over cap, maintainer approved').code).toBe(0);
  expect(JSON.parse(lines(cwd).at(-1) ?? '')).toMatchObject({ pr: 7, unit: 'R7', kind: 'label', usd: 0.4, note: 'over cap, maintainer approved' });
}, 30_000);

test('a ledger line that cannot be read refuses, and takes no hold', () => {
  for (const bad of ['{"at":', line(DAY, 'label', '0.4'), JSON.stringify({ kind: 'label', usd: 0.4 }), line(DAY, 'rerrun')]) {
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
  expect(run(cwd, 'release', '--pr', '6', '--approved', 'left behind').code).toBe(1);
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
  for (const args of [[], ['reserve'], ['reserve', '--pr', '0', '--unit', 'R1', '--kind', 'label'], ['reserve', '--pr', '1', '--unit', 'R1', '--kind', 'benchmark'], ['hold', '--pr', '1'], ['release'], ['check', '--pr', '1']]) {
    expect(run(cwd, ...args).code).toBe(1);
  }
  expect(existsSync(join(cwd, '.claude'))).toBe(false);
}, 30_000);
