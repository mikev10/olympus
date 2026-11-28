import { defineConfig } from 'vitest/config';
import { conformanceAliases } from './src/kit/paths.js';

/**
 * The registry's own entries (R78): `test/registry/*.test.ts`, one file per
 * group, which the package's ordinary configuration leaves out. A run under
 * this file writes a shard report, and `test/registry.test.ts` then evaluates
 * the registry against every report. Name files on the command line to run
 * some of them; CI gives each runner its share that way.
 */
export default defineConfig({
  resolve: {
    alias: conformanceAliases(),
  },
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/registry/*.test.ts'],
    // One file at a time, as the entries ran when they were one file: they
    // share a Docker daemon, and several hold wall-clock limits.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Verbose, so every entry's time is in the log; the second writes the shard report.
    reporters: ['verbose', './src/kit/shard-reporter.ts'],
  },
});
