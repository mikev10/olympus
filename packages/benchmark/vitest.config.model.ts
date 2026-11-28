import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/tiers/model.tier.ts'],
    testTimeout: 7_200_000,
    hookTimeout: 1_200_000,
    fileParallelism: false,
  },
});
