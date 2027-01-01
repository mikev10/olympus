import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { outcomeOf, type OutcomeFacts } from '../review-runner/evidence.ts';
import { sha256 } from '../review-runner/payload.ts';
import { figuresJson } from './figures.ts';
import { findingsJson, unitFindings, type UnitFindings } from './findings.ts';
import { METHOD_PATH, methodSha256, parseMethod, type Method } from './method.ts';
import { buildSample, listPopulation, sampleJson, type Sample } from './population.ts';
import { REVIEWS_DIR, reviewsDir, SAMPLE_PATH } from './sample.ts';

/**
 * `node scripts/review-comparison/records.ts findings|figures|check`.
 *
 * - `findings` writes `docs/proof/r99/findings.json` from the sampled units'
 *   triages and this unit's own triage files.
 * - `figures` writes `docs/proof/r99/figures.json` from that file alone.
 * - `check` writes nothing, and fails where a committed record is not what
 *   the scripts and the runner's `outcomeOf` give.
 */

export const RUNS_DIR = 'docs/proof/r99/runs';
export const TRIAGE_DIR = 'docs/proof/r99/triage';
export const FINDINGS_PATH = 'docs/proof/r99/findings.json';
export const FIGURES_PATH = 'docs/proof/r99/figures.json';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

interface Loaded {
  readonly method: Method;
  readonly methodText: string;
  readonly sample: Sample;
}

function load(root: string): Loaded {
  const methodText = readFileSync(join(root, METHOD_PATH), 'utf8');
  const method = parseMethod(methodText);
  const sample = buildSample(listPopulation(reviewsDir(root), method.models), method, methodSha256(methodText));
  return { method, methodText, sample };
}

/** The runs whose manifest records a counted review, by pair: what has a triage file. */
function countedRuns(root: string): ReadonlyMap<string, readonly number[]> {
  const dir = join(root, RUNS_DIR);
  const byPair = new Map<string, number[]>();
  if (!existsSync(dir)) return byPair;
  for (const name of readdirSync(dir)) {
    const match = /^(.+)-run(\d+)\.run\.json$/.exec(name);
    if (match === null) continue;
    const manifest = JSON.parse(readFileSync(join(dir, name), 'utf8')) as { outcome?: unknown };
    if (manifest.outcome !== 'counted') continue;
    const pair = match[1] ?? '';
    byPair.set(pair, [...(byPair.get(pair) ?? []), Number(match[2])]);
  }
  return byPair;
}

export function buildFindings(root: string): readonly UnitFindings[] {
  const { sample } = load(root);
  const counted = countedRuns(root);
  return sample.pairs.map((entry) => {
    const triage = readFileSync(join(root, REVIEWS_DIR, `${entry.pair}-triage.md`), 'utf8');
    const runs = new Map<number, string>();
    for (const run of counted.get(entry.pair) ?? []) {
      runs.set(run, readFileSync(join(root, TRIAGE_DIR, `${entry.pair}-run${String(run)}.md`), 'utf8'));
    }
    return unitFindings(entry.unit, entry.pair, triage, runs);
  });
}

export function check(root: string, git: (args: readonly string[]) => string): readonly string[] {
  const problems: string[] = [];
  const { method, methodText, sample } = load(root);
  const hash = methodSha256(methodText);
  if (readFileSync(join(root, SAMPLE_PATH), 'utf8') !== sampleJson(sample)) problems.push(`${SAMPLE_PATH} is not what the method gives`);

  const dir = join(root, RUNS_DIR);
  const manifests = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.run.json')).sort() : [];
  if (manifests.length > method.requestBound) problems.push(`${String(manifests.length)} manifests, over the bound of ${String(method.requestBound)}`);
  const hashes = new Map(sample.pairs.map((entry) => [entry.pair, entry.payloadSha256]));
  for (const name of manifests) {
    const manifest = JSON.parse(readFileSync(join(dir, name), 'utf8')) as OutcomeFacts & {
      outcome?: unknown; pair?: unknown; methodSha256?: unknown; payloadSha256?: unknown; replySha256?: unknown;
    };
    if (manifest.outcome !== outcomeOf(manifest)) problems.push(`${name}: its outcome is not what outcomeOf gives`);
    if (manifest.methodSha256 !== hash) problems.push(`${name}: its method hash is not the method's`);
    if (typeof manifest.pair !== 'string' || hashes.get(manifest.pair) !== manifest.payloadSha256) problems.push(`${name}: its payload hash is not the sample's for its pair`);
    const reply = join(dir, name.replace(/\.run\.json$/, '.md'));
    const replyHash = existsSync(reply) ? sha256(readFileSync(reply)) : null;
    if (replyHash !== manifest.replySha256) problems.push(`${name}: its reply's SHA-256 is not the one it records`);
  }
  for (const [pair, runs] of countedRuns(root)) {
    for (const run of runs) {
      if (!existsSync(join(root, TRIAGE_DIR, `${pair}-run${String(run)}.md`))) problems.push(`${pair} run ${String(run)} counted and has no triage file`);
    }
  }

  if (manifests.length > 0) {
    const methodLast = git(['log', '-1', '--format=%H', '--', METHOD_PATH]).trim();
    const firstManifest = git(['log', '--diff-filter=A', '--reverse', '--format=%H', '--', `${RUNS_DIR}/*.run.json`]).trim().split('\n')[0] ?? '';
    if (methodLast === '' || firstManifest === '') {
      problems.push('the method or the first manifest is not committed');
    } else {
      try {
        git(['merge-base', '--is-ancestor', methodLast, firstManifest]);
        if (methodLast === firstManifest) problems.push('the method was committed with the first manifest, not before it');
      } catch {
        problems.push('the method was changed after the first manifest was committed');
      }
    }
  }
  return problems;
}

export function main(argv: readonly string[], root: string = REPO_ROOT): number {
  const git = (args: readonly string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const [command] = argv;
  if (argv.length !== 1) {
    console.error('usage: node scripts/review-comparison/records.ts findings|figures|check');
    return 2;
  }
  if (command === 'findings') {
    writeFileSync(join(root, FINDINGS_PATH), findingsJson(buildFindings(root)));
    console.log(`wrote ${FINDINGS_PATH}`);
    return 0;
  }
  if (command === 'figures') {
    const { method } = load(root);
    const { units } = JSON.parse(readFileSync(join(root, FINDINGS_PATH), 'utf8')) as { units: readonly UnitFindings[] };
    writeFileSync(join(root, FIGURES_PATH), figuresJson(units, { seed: method.seed, resamples: method.resamples, runs: method.runsPerBundle }));
    console.log(`wrote ${FIGURES_PATH}`);
    return 0;
  }
  if (command === 'check') {
    const problems = check(root, git);
    for (const problem of problems) console.error(problem);
    console.log(problems.length === 0 ? 'the committed records hold' : `${String(problems.length)} problem(s)`);
    return problems.length === 0 ? 0 : 1;
  }
  console.error('usage: node scripts/review-comparison/records.ts findings|figures|check');
  return 2;
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`refused: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
