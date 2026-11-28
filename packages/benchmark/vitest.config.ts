import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    // The tiers run under their own configs: one provisions containers for every item, the other calls a model.
    include: ['test/**/*.test.ts'],
    exclude: ['test/tiers/**'],
  },
});
