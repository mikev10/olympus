import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { globalSetup: ['./tools/gs.mjs'] } });
