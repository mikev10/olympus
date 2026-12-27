/**
 * Who may start a paid CI run or merge into `v2` right now, and what the
 * week's paid runs have cost (D-TOOLING-47):
 *
 *     node scripts/paid-run.ts status
 *     node scripts/paid-run.ts reserve --pr <n> --unit <id> --kind label|rerun [--approved "<the maintainer's words>"]
 *     node scripts/paid-run.ts hold --pr <n> --unit <id>
 *     node scripts/paid-run.ts release --pr <n>
 *
 * There is one hold for every session on this machine, a file beside the
 * ledger in the main checkout. It is made with a hard link, which fails when
 * the name is taken, so of two sessions asking at the same moment one gets it
 * and the other is told who has it. `reserve` takes the hold, sums the week,
 * and writes the ledger line, in that order: nobody else can write a line
 * between the sum and the write. `hold` takes it for a merge that starts no
 * paid run. It is kept until `release`, so no merge lands under a paid run
 * and no paid run starts under a merge.
 *
 * Exit codes: 0 done, 1 refused because something is wrong (a bad argument,
 * a ledger line that cannot be read), 3 held by another pull request, 4 the
 * run would pass the cap. Every refusal changes nothing.
 *
 * What it cannot see: a label added by hand, or by somebody on another
 * machine. `merge-unit` and `open-prs` still ask GitHub about those.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

const RUN_CENTS = 40;
const CAP_CENTS = 800;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const COUNTED: readonly unknown[] = ['label', 'rerun'];
const USAGE = 'usage: paid-run.ts status | reserve --pr <n> --unit <id> --kind label|rerun [--approved "<words>"] | hold --pr <n> --unit <id> | release --pr <n>';

class Refusal extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

interface Hold { readonly pr: number; readonly unit: string; readonly at: string; readonly for: string }

/** The main checkout's handoff directory, whichever worktree this runs in: one ledger per maintainer. */
function handoff(): string {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (git.status !== 0) throw new Refusal(1, `git could not name the repository: ${git.stderr.trim()}`);
  return join(dirname(git.stdout.trim()), '.claude', 'handoff');
}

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
    if (!COUNTED.includes(entry.kind) || now - at >= WEEK_MS) continue;
    if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) throw new Refusal(1, `${ledger}:${String(index + 1)} names no cost; correct it first`);
    runs += 1;
    cents += Math.round(usd * 100);
  }
  return { runs, cents };
}

function readHold(path: string): Hold | undefined {
  if (!existsSync(path)) return undefined;
  const held = record(readFileSync(path, 'utf8'));
  if (typeof held?.pr !== 'number' || typeof held.unit !== 'string' || typeof held.at !== 'string' || typeof held.for !== 'string') {
    throw new Refusal(1, `${path} is there and cannot be read, so it counts as held; look at it before removing it`);
  }
  return { pr: held.pr, unit: held.unit, at: held.at, for: held.for };
}

const named = (held: Hold): string => `#${String(held.pr)} (${held.unit}) for ${held.for} since ${held.at}`;
const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** Takes the hold or refuses. The content is written before the link, so nobody reads a half-made hold. */
function take(path: string, hold: Hold): void {
  const made = `${path}.${randomUUID()}`;
  writeFileSync(made, `${JSON.stringify(hold)}\n`, { flag: 'wx' });
  try {
    linkSync(made, path);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    const held = readHold(path);
    throw new Refusal(3, held === undefined ? 'the hold was released a moment ago; ask again' : `held by ${named(held)}`);
  } finally {
    unlinkSync(made);
  }
}

function main(argv: string[]): void {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { pr: { type: 'string' }, unit: { type: 'string' }, kind: { type: 'string' }, approved: { type: 'string' } },
  });
  const [command, ...rest] = positionals;
  if (rest.length > 0) throw new Refusal(1, USAGE);
  const dir = handoff();
  const ledger = join(dir, 'run-driver-ledger.jsonl');
  const path = join(dir, 'paid-run-hold.json');
  const now = new Date();

  if (command === 'status') {
    const { runs, cents } = week(ledger, now.getTime());
    const held = readHold(path);
    console.log(`${String(runs)} paid runs in 7 days, ${dollars(cents)} of ${dollars(CAP_CENTS)}; room for ${String(Math.max(0, Math.floor((CAP_CENTS - cents) / RUN_CENTS)))}`);
    console.log(held === undefined ? 'free' : `held by ${named(held)}`);
    return;
  }

  if (values.pr === undefined || !/^[1-9]\d*$/u.test(values.pr)) throw new Refusal(1, USAGE);
  const pr = Number(values.pr);

  if (command === 'release') {
    const held = readHold(path);
    if (held === undefined) { console.log('nothing was held'); return; }
    if (held.pr !== pr) throw new Refusal(3, `held by ${named(held)}, not by #${String(pr)}`);
    unlinkSync(path);
    console.log(`released ${named(held)}`);
    return;
  }

  const unit = values.unit;
  if (unit === undefined || unit === '') throw new Refusal(1, USAGE);

  if (command === 'hold') {
    mkdirSync(dir, { recursive: true });
    take(path, { pr, unit, at: now.toISOString(), for: 'a merge' });
    console.log(`held for #${String(pr)}`);
    return;
  }

  const kind = values.kind;
  if (command !== 'reserve' || (kind !== 'label' && kind !== 'rerun')) throw new Refusal(1, USAGE);
  mkdirSync(dir, { recursive: true });
  // A rerun is of the run this pull request already holds. A label is a new
  // run, and refuses even under its own hold: that is a second session on the
  // same pull request, or one that stopped part way and has to look first.
  const held = readHold(path);
  const continues = kind === 'rerun' && held?.pr === pr;
  if (!continues) take(path, { pr, unit, at: now.toISOString(), for: 'a paid run' });
  try {
    const { runs, cents } = week(ledger, now.getTime());
    const total = `${String(runs)} paid runs in 7 days, ${dollars(cents)}; one more makes ${dollars(cents + RUN_CENTS)} against a cap of ${dollars(CAP_CENTS)}`;
    if (cents + RUN_CENTS > CAP_CENTS && (values.approved ?? '').trim() === '') throw new Refusal(4, total);
    const note = values.approved === undefined ? {} : { note: values.approved };
    const text = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '';
    const gap = text === '' || text.endsWith('\n') ? '' : '\n';
    appendFileSync(ledger, `${gap}${JSON.stringify({ at: now.toISOString(), unit, pr, kind, usd: RUN_CENTS / 100, ...note })}\n`);
    console.log(`reserved for #${String(pr)}. ${total}`);
  } catch (error) {
    if (!continues) unlinkSync(path);
    throw error;
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof Refusal ? error.code : 1;
}
