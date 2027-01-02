/**
 * A diagnostic, not a measurement: the base of each line arm, run `RUNS`
 * times through the real line, stopped once `test-design` has run the
 * declared checks over it, so nothing is built (R131). Every item of an arm
 * shares its base, so a run refused there is the deterministic tier's fault
 * of #484 showing, and what stopped it is printed whole. Run with
 * `TIER=base pnpm --filter @olympus-ai/benchmark run deterministic`; it is
 * not run by CI.
 *
 * **Needs what the deterministic tier needs:** a Docker daemon, the pinned
 * images, and the npm registry. It fails without them and is never skipped.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { CURRENT_CORPUS, loadCorpus, type Corpus } from '../../src/corpus.js';
import { baseRecordOf, openBench, refusedBeforeBuild, runItem, type Bench } from '../../src/line.js';

const RUNS = Number(process.env.RUNS ?? '40');
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error(`benchmark: RUNS is '${String(process.env.RUNS)}', not a whole number of runs`);

const corpus: Corpus = await loadCorpus(CURRENT_CORPUS);
/** Ten minutes a base run, generous rather than absent, so a hung daemon still ends the tier (I5); the config's one hour holds 40 runs of one arm, not of two. */
const TIMEOUT_MS = RUNS * Object.keys(corpus.arms).length * 600_000;

let base: string;
let bench: Bench;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'benchmark-base-'));
  bench = await openBench(base);
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

test('the base of each line arm, run again and again, does on every run what its checks declare', async () => {
  const item = corpus.items.find((i) => i.tier === 'deterministic' && i.seat === 'build');
  if (item === undefined) throw new Error('benchmark: the corpus holds no deterministic build item to carry a base');
  const faults: string[] = [];
  for (const [name, arm] of Object.entries(corpus.arms)) {
    for (let n = 1; n <= RUNS; n += 1) {
      const started = Date.now();
      // `plan` is blocked, so a run whose base did what it declared stops there, having built nothing.
      const { outcome, vault } = await runItem(bench, corpus, item, arm, (document) => ({
        ...document,
        approvals: { ...document.approvals, 'plan:1': 'blocked' },
      }));
      const seconds = Math.round((Date.now() - started) / 1000);
      if (!outcome.ok && outcome.reason === 'refused' && outcome.at === 'plan' && outcome.transition.reason === 'approval-blocked') {
        process.stderr.write(`base ${name} ${String(n)}/${String(RUNS)}: did what it declared, ${String(seconds)} s\n`);
        continue;
      }
      const message = !outcome.ok && outcome.reason === 'refused'
        ? refusedBeforeBuild(outcome.at, outcome.transition, await baseRecordOf(vault, outcome))
        : `the run ended ${JSON.stringify(outcome)}`;
      process.stderr.write(`base ${name} ${String(n)}/${String(RUNS)}: FAULT after ${String(seconds)} s\n${message}\n`);
      faults.push(`${name} run ${String(n)}: ${message}`);
    }
  }
  expect(faults).toEqual([]);
}, TIMEOUT_MS);
