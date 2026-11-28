/**
 * Runs once before a package's tests: removes what a killed run left on the
 * daemon every session on this machine shares (#260). Named as `globalSetup`
 * by each vitest config whose tests start containers.
 *
 * It never stops the tests. The sweep is housekeeping, not a check: nothing
 * passes because of it, and a suite that needs Docker fails on its own on a
 * host without one. What it removed, and what it could not, goes to stderr.
 */
import { sweepLeftovers } from '../src/index.js';

export default async function sweepBeforeTests(): Promise<void> {
  try {
    const report = await sweepLeftovers();
    for (const gone of report.removed) process.stderr.write(`sweep: removed the ${gone.kind} ${gone.name}, left by an earlier run\n`);
    for (const stuck of report.failed) process.stderr.write(`sweep: could not remove the ${stuck.kind} ${stuck.name}: ${stuck.error}\n`);
  } catch (error) {
    process.stderr.write(`sweep: nothing was swept: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}
