/**
 * The drive over a published version retries its install while the registry
 * catches up. A retry that reads npm's cached version list never sees the
 * new version, so each try must ask the registry again (5.0.0-rc.0's first
 * drive failed this way).
 */
import { expect, test } from 'vitest';
import { REGISTRY_INSTALL_ARGS } from '../src/registry/release.js';

test('each registry install try asks the registry, not npm\'s cache', () => {
  expect(REGISTRY_INSTALL_ARGS[0]).toBe('install');
  expect(REGISTRY_INSTALL_ARGS).toContain('--prefer-online');
  expect(REGISTRY_INSTALL_ARGS).not.toContain('--prefer-offline');
  expect(REGISTRY_INSTALL_ARGS).not.toContain('--offline');
});
