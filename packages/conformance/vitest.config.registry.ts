import { defineConfig } from 'vitest/config';

/**
 * The registry's evaluation (R81): `test/registry.test.ts`, and nothing else.
 *
 * It reads the reports every suite and every shard wrote, so it loads no code
 * a change to an application package could have written: no `globalSetup`, no
 * setup file, and no alias to a sibling package. A sibling is reachable from
 * this package only through the alias the other two configurations build
 * (D-F3-04), so a value import of one anywhere in the evaluation's load path
 * fails to resolve here rather than running. Every application import the
 * registry's modules make at load is type-only, and each assertion loads what
 * it runs inside its own `run` (D-R81-02).
 *
 * I8.registry-evaluation-loads-no-application-code holds this file to that.
 */
export default defineConfig({
  test: {
    include: ['test/registry.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
