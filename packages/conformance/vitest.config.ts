import { configDefaults, defineConfig } from 'vitest/config';
import { conformanceAliases } from './src/kit/paths.js';

export default defineConfig({
  resolve: {
    // One map, two readers: the tsconfig `paths` the fixtures typecheck
    // against also decides what a runtime assertion's import() resolves to,
    // so `import('@olympus-ai/api')` reaches the published entry without a
    // package.json dependency and so without a workspace cycle (D-F3-04).
    alias: conformanceAliases(),
  },
  test: {
    // Before any test, what a killed run left on the shared daemon is removed (#260).
    globalSetup: ['../sandbox/test/sweep-setup.ts'],
    include: ['test/**/*.test.ts'],
    // The registry's own entries run under vitest.config.entries.ts, which writes
    // the shard report test/registry.test.ts reads (R78), and that file runs
    // under vitest.config.registry.ts, which loads no application code (R81).
    // The drive over a published version installs from the registry and runs under
    // vitest.config.published.ts, from the release workflow alone (R46a).
    exclude: [...configDefaults.exclude, 'test/registry/**', 'test/registry.test.ts', 'test/published/**'],
    // Fixture compilation loads @types/node once per worker; allow for it.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
