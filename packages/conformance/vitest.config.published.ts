import { defineConfig } from 'vitest/config';
import { conformanceAliases } from './src/kit/paths.js';

/**
 * The drive over a published version (R46a), which the release workflow runs
 * after it publishes and nothing else runs: it installs from the registry.
 */
export default defineConfig({
  resolve: {
    alias: conformanceAliases(),
  },
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/published/*.test.ts'],
    reporters: ['verbose'],
  },
});
