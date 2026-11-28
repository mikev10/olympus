import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/**/*.test.ts'],
    // The paid suite calls the model; it runs only under its own config, in CI's run-driver step (D-I1a-07).
    exclude: ['test/paid/**', '**/node_modules/**'],
  },
});
