/**
 * Who may start a paid CI run or merge into `v2` right now, and what the
 * week's paid runs have cost (D-TOOLING-47, D-TOOLING-48):
 *
 *     node scripts/paid-run.ts status
 *     node scripts/paid-run.ts reserve --pr <n> --unit <id> --kind label [--approved "<the maintainer's words>"]
 *     node scripts/paid-run.ts reserve --pr <n> --unit <id> --kind rerun --token <token> [--approved "<...>"]
 *     node scripts/paid-run.ts hold --pr <n> --unit <id>
 *     node scripts/paid-run.ts check --pr <n> --token <token>
 *     node scripts/paid-run.ts release --pr <n> --token <token>
 *     node scripts/paid-run.ts release --pr <n> --approved "<the maintainer's words>"
 *
 * There is one hold for every session of this clone, a file beside the
 * ledger in the main checkout. `reserve` takes it, sums the week, and writes
 * the ledger line; `hold` takes it for a merge that starts no paid run. It is
 * kept until `release`, so no merge lands under a paid run and no paid run
 * starts under a merge.
 *
 * Taking the hold prints a token, once. The file keeps the token's hash, so
 * a second session on the same pull request cannot read it there, and
 * without it can neither rerun under the hold nor release it. A hold whose
 * token is lost is released with `--approved`, on the maintainer's words.
 *
 * Every command that changes something runs under a lock, so nobody writes
 * between a look at the hold or a sum of the week and what follows from it.
 *
 * Exit codes: 0 done, 1 refused because something is wrong (a bad argument,
 * a ledger line that cannot be read), 3 held by another session, or not held
 * by this one, 4 the run would pass the cap. Every refusal changes nothing.
 *
 * What it cannot see: a label added by hand, by somebody on another machine,
 * or from a second clone, which has a hold and a ledger of its own.
 * `merge-unit` and `open-prs` still ask GitHub about those. Nor can it tell
 * who wrote the words given to `--approved`.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

const RUN_CENTS = 40;
const CAP_CENTS = 800;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LOCK_WAIT_MS = 5_000;
const COUNTED: readonly unknown[] = ['label', 'rerun'];
const USAGE = 'usage: paid-run.ts status | reserve --pr <n> --unit <id> --kind label|rerun [--token <token>] [--approved "<words>"] | hold --pr <n> --unit <id> | check --pr <n> --token <token> | release --pr <n> --token <token>|--approved "<words>"';

class Refusal extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

interface Hold { readonly pr: number; readonly unit: string; readonly at: string; readonly for: string; readonly token?: string }

/** The main checkout's handoff directory, whichever worktree this runs in: one ledger per maintainer. */
function handoff(): string {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (git.status !== 0) throw new Refusal(1, `git could not name the repository: ${git.stderr.trim()}`);
  return join(dirname(git.stdout.trim()), '.claude', 'handoff');
}

const coded = (error: unknown, ...codes: string[]): boolean =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' && codes.includes(error.code);

function record(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : undefined;
  } catch {
    return undefined;
  }
}

/** The week's paid runs. A line that cannot be read refuses: skipping it would show room that is not there. */
function week(ledger: string, now: number): { runs: number; cents: number } {
  let runs = 0;
  let cents = 0;
  const text = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '';
  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    if (line.trim() === '') continue;
    const entry = record(line);
    const at = typeof entry?.at === 'string' ? Date.parse(entry.at) : NaN;
    const usd = entry?.usd;
    if (Number.isNaN(at) || typeof entry?.kind !== 'string') throw new Refusal(1, `${ledger}:${String(index + 1)} cannot be read as a ledger line; correct it first`);
    // A benchmark's spend is approved one at a time and is not under this cap (D-TOOLING-30). Any other kind is a slip that would hide a run.
    if (!COUNTED.includes(entry.kind) && !entry.kind.startsWith('benchmark')) throw new Refusal(1, `${ledger}:${String(index + 1)} is of the kind ${JSON.stringify(entry.kind)}, which is not known; correct it first`);
    if (!COUNTED.includes(entry.kind) || now - at >= WEEK_MS) continue;
    if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) throw new Refusal(1, `${ledger}:${String(index + 1)} names no cost; correct it first`);
    runs += 1;
    cents += Math.round(usd * 100);
  }
  return { runs, cents };
}

function readHold(path: string): Hold | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    // Read, not looked for first: `status` takes no lock, and a hold can be released between the two.
    if (coded(error, 'ENOENT')) return undefined;
    throw error;
  }
  const held = record(text);
  if (typeof held?.pr !== 'number' || typeof held.unit !== 'string' || typeof held.at !== 'string' || typeof held.for !== 'string') {
    throw new Refusal(1, `${path} is there and cannot be read, so it counts as held; look at it before removing it`);
  }
  return { pr: held.pr, unit: held.unit, at: held.at, for: held.for, ...(typeof held.token === 'string' ? { token: held.token } : {}) };
}

const named = (held: Hold): string => `#${String(held.pr)} (${held.unit}) for ${held.for} since ${held.at}`;
const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

const hashed = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Refuses unless the hold is there, for this pull request, and taken with this token. */
function own(path: string, pr: number, token: string | undefined): Hold {
  const held = readHold(path);
  if (held === undefined) throw new Refusal(3, `#${String(pr)} holds nothing; its hold was released`);
  if (held.pr !== pr) throw new Refusal(3, `held by ${named(held)}, not by #${String(pr)}`);
  if (token === undefined || held.token !== hashed(token)) {
    throw new Refusal(3, `held by ${named(held)}, and ${token === undefined ? 'no token was given' : 'this is not its token'}: another session may have taken it`);
  }
  return held;
}

/** Runs `change` while no other process runs one. A lock that stays is never taken by age: the maintainer looks. */
function locked(dir: string, change: () => void): void {
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, 'paid-run-lock');
  const until = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      writeFileSync(lock, `pid ${String(process.pid)} since ${new Date().toISOString()}\n`, { flag: 'wx' });
      break;
    } catch (error) {
      // Windows answers EPERM for a file whose deletion has not finished.
      if (!coded(error, 'EEXIST', 'EPERM')) throw error;
      if (Date.now() >= until) throw new Refusal(3, `${lock} has been there for ${String(LOCK_WAIT_MS / 1000)} seconds; where the process it names is gone, the maintainer removes it`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try {
    change();
  } finally {
    unlinkSync(lock);
  }
}

/** Takes the hold or refuses, and gives its token. The content is written before the link, so nobody reads a half-made hold. */
function take(path: string, hold: Omit<Hold, 'token'>): string {
  const token = randomUUID();
  const made = `${path}.${randomUUID()}`;
  writeFileSync(made, `${JSON.stringify({ ...hold, token: hashed(token) })}\n`, { flag: 'wx' });
  try {
    linkSync(made, path);
  } catch (error) {
    if (!coded(error, 'EEXIST')) throw error;
    const held = readHold(path);
    throw new Refusal(3, held === undefined ? 'the hold was released a moment ago; ask again' : `held by ${named(held)}`);
  } finally {
    unlinkSync(made);
  }
  return token;
}

function main(argv: string[]): void {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { pr: { type: 'string' }, unit: { type: 'string' }, kind: { type: 'string' }, token: { type: 'string' }, approved: { type: 'string' } },
  });
  const [command, ...rest] = positionals;
  if (rest.length > 0) throw new Refusal(1, USAGE);
  const dir = handoff();
  const ledger = join(dir, 'run-driver-ledger.jsonl');
  const path = join(dir, 'paid-run-hold.json');
  const approved = (values.approved ?? '').trim() !== '';

  if (command === 'status') {
    const { runs, cents } = week(ledger, Date.now());
    const held = readHold(path);
    console.log(`${String(runs)} paid runs in 7 days, ${dollars(cents)} of ${dollars(CAP_CENTS)}; room for ${String(Math.max(0, Math.floor((CAP_CENTS - cents) / RUN_CENTS)))}`);
    console.log(held === undefined ? 'free' : `held by ${named(held)}`);
    return;
  }

  if (values.pr === undefined || !/^[1-9]\d*$/u.test(values.pr)) throw new Refusal(1, USAGE);
  const pr = Number(values.pr);

  if (command === 'check') {
    if (values.token === undefined) throw new Refusal(1, USAGE);
    console.log(`held by ${named(own(path, pr, values.token))}`);
    return;
  }

  if (command === 'release') {
    if (!existsSync(path)) { console.log('nothing was held'); return; }
    locked(dir, () => {
      // On the maintainer's words the token is not asked for; the pull request still is.
      const held = approved ? readHold(path) : own(path, pr, values.token);
      if (held === undefined) { console.log('nothing was held'); return; }
      if (held.pr !== pr) throw new Refusal(3, `held by ${named(held)}, not by #${String(pr)}`);
      unlinkSync(path);
      console.log(`released ${named(held)}`);
    });
    return;
  }

  const unit = values.unit;
  if (unit === undefined || unit === '') throw new Refusal(1, USAGE);

  if (command === 'hold') {
    locked(dir, () => {
      const token = take(path, { pr, unit, at: new Date().toISOString(), for: 'a merge' });
      console.log(`held for #${String(pr)}\ntoken: ${token}`);
    });
    return;
  }

  const kind = values.kind;
  if (command !== 'reserve' || (kind !== 'label' && kind !== 'rerun')) throw new Refusal(1, USAGE);
  locked(dir, () => {
    const at = new Date();
    // A rerun with a token goes on under the hold that token took. Anything
    // else takes the hold, and is refused where there is one: a label under
    // its own hold is a session that stopped part way and has to look first.
    const continues = kind === 'rerun' && values.token !== undefined;
    if (continues && own(path, pr, values.token).for !== 'a paid run') throw new Refusal(3, `#${String(pr)} is held for a merge, which starts no paid run; release it and reserve`);
    const token = continues ? undefined : take(path, { pr, unit, at: at.toISOString(), for: 'a paid run' });
    try {
      const { runs, cents } = week(ledger, at.getTime());
      const total = `${String(runs)} paid runs in 7 days, ${dollars(cents)}; one more makes ${dollars(cents + RUN_CENTS)} against a cap of ${dollars(CAP_CENTS)}`;
      if (cents + RUN_CENTS > CAP_CENTS && !approved) throw new Refusal(4, total);
      const note = values.approved === undefined ? {} : { note: values.approved };
      const text = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '';
      const gap = text === '' || text.endsWith('\n') ? '' : '\n';
      appendFileSync(ledger, `${gap}${JSON.stringify({ at: at.toISOString(), unit, pr, kind, usd: RUN_CENTS / 100, ...note })}\n`);
      console.log(`reserved for #${String(pr)}. ${total}${token === undefined ? '' : `\ntoken: ${token}`}`);
    } catch (error) {
      if (token !== undefined) unlinkSync(path);
      throw error;
    }
  });
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof Refusal ? error.code : 1;
}
