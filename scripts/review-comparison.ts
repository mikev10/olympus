import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultDeps, parseArgs, Refusal, send, type SenderDeps } from './review-comparison/sender.ts';

/**
 * `node scripts/review-comparison.ts <pair> <run> [--dry-run]`: R99's sender.
 * It sends one sampled pair's committed payload to the same-family reviewer
 * the method names, under the maintainer's subscription, and writes under
 * `docs/proof/r99/runs/`. The review runner is imported, never changed.
 *
 * Exit codes: 0 counted or dry run; 1 refused or failed; 2 usage; 3 the run
 * was not counted; 4 the run did not use the subscription, which stops the unit.
 */
export async function main(argv: readonly string[], deps: SenderDeps = defaultDeps(join(dirname(fileURLToPath(import.meta.url)), '..'))): Promise<number> {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  try {
    const result = await send(args, deps);
    if (result.billed) return 4;
    return result.outcome === 'counted' || result.outcome === 'dry-run' ? 0 : 3;
  } catch (err) {
    console.error(err instanceof Refusal ? err.message : `failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) process.exitCode = await main(process.argv.slice(2));
