import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/**/*.test.ts'],
    // A scan provisions several containers, and the fixtures that declare a
    // test framework install it from the registry. Generous rather than
    // absent: a hung daemon must still end the run.
    testTimeout: 600_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
