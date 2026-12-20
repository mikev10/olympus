/**
 * The drive over a published version (R46a). Not part of any suite: the
 * release workflow runs it, after it publishes, under
 * `vitest.config.published.ts`, with the version in `RELEASE_VERSION`. A run
 * with no version fails; it never passes having installed nothing.
 */
import { test } from 'vitest';
import { assertPublishedInstallRuns } from '../../src/registry/release.js';

test('the published version, installed from the registry into an empty directory, runs as the packed tarball does', async () => {
  const version = process.env.RELEASE_VERSION;
  if (version === undefined || version === '') throw new Error('RELEASE_VERSION is not set, so there is no published version to install');
  await assertPublishedInstallRuns(version);
}, 1_800_000);
