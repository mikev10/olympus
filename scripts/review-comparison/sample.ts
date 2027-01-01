import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { METHOD_PATH, methodSha256, parseMethod } from './method.ts';
import { buildSample, listPopulation, type ReviewsDir, sampleJson } from './population.ts';

/**
 * `node scripts/review-comparison/sample.ts` writes `docs/proof/r99/sample.json`
 * from the method and the review records. Run again, it writes the same file.
 *
 * `--list <codex model> <gemini model>` prints the population for that pair of
 * models and writes nothing: what the maintainer states the authors of before
 * the method is written.
 */

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REVIEWS_DIR = 'docs/reviews';
export const SAMPLE_PATH = 'docs/proof/r99/sample.json';

export function reviewsDir(root: string): ReviewsDir {
  const dir = join(root, REVIEWS_DIR);
  return {
    list: () => readdirSync(dir),
    read: (name) => {
      const path = join(dir, name);
      return existsSync(path) ? readFileSync(path, 'utf8') : null;
    },
  };
}

export function main(argv: readonly string[], root: string = REPO_ROOT): number {
  if (argv[0] === '--list') {
    const [, codex, gemini] = argv;
    if (codex === undefined || gemini === undefined || argv.length !== 3) {
      console.error('usage: node scripts/review-comparison/sample.ts [--list <codex model> <gemini model>]');
      return 2;
    }
    const population = listPopulation(reviewsDir(root), { codex, gemini });
    for (const entry of population.included) {
      console.log(`${entry.unit}\t${entry.pair}\t${String(entry.payloadBytes)} bytes\tHEAD ${entry.head}`);
    }
    console.log(`${String(population.included.length)} pairs in the population; ${String(population.excluded.length)} left out`);
    return 0;
  }
  if (argv.length !== 0) {
    console.error('usage: node scripts/review-comparison/sample.ts [--list <codex model> <gemini model>]');
    return 2;
  }
  const methodText = readFileSync(join(root, METHOD_PATH), 'utf8');
  const method = parseMethod(methodText);
  const population = listPopulation(reviewsDir(root), method.models);
  const sample = buildSample(population, method, methodSha256(methodText));
  writeFileSync(join(root, SAMPLE_PATH), sampleJson(sample));
  console.log(`wrote ${SAMPLE_PATH}: ${String(sample.pairs.length)} of ${String(sample.population)} pairs`);
  return 0;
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
