/**
 * The one supported way to run Olympus from a checkout (R35, #55): build every
 * released package to JavaScript, pack the one package the release publishes
 * (R46a, `scripts/release-pack.ts`), and install that tarball into an empty
 * directory. The result is what a user gets from the registry:
 * `node_modules/.bin/factory-host` and `node_modules/.bin/olympus-ai`, both
 * JavaScript, neither reaching back into the checkout.
 *
 *     node scripts/local-release.ts <empty directory>
 *
 * The conformance assertion `I9.packaged-host-runs` runs this script and then
 * the two executables it installed, so the path a user follows is the path
 * that is tested. Publishing to npm is the release workflow's, on a tag the
 * maintainer creates, and is not done here.
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, packRelease, run } from './release-pack.ts';

export { releasedPackages, run, type ReleasedPackage } from './release-pack.ts';

/**
 * Builds, packs, and installs into `target`, which must be absent or empty:
 * a directory that already holds an install could hide a file the tarball
 * lacks. The one tarball is installed by path. It names no workspace package,
 * so none is looked up on the registry; third-party dependencies come from it
 * as a user's install would.
 */
export function localRelease(target: string, root: string = ROOT): void {
  const dest = resolve(target);
  if (existsSync(dest) && readdirSync(dest).length > 0) throw new Error(`local-release: ${dest} is not empty`);
  const packed = packRelease(join(dest, 'tarballs'), { root });
  const dependencies = { [packed.name]: `file:./tarballs/${basename(packed.file)}` };
  writeFileSync(join(dest, 'package.json'), `${JSON.stringify({ name: 'factory-local-release', private: true, dependencies }, null, 2)}\n`);
  run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], dest);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (target === undefined || target === '') {
    process.stderr.write('usage: node scripts/local-release.ts <empty directory>\n');
    process.exitCode = 2;
  } else {
    try {
      localRelease(target);
      // The CLI's executable name, spelled exactly once: the one form the I10 scan exempts.
      const cli = 'olympus-ai';
      process.stdout.write(`installed into ${resolve(target)}: node_modules/.bin/factory-host and node_modules/.bin/${cli}\n`);
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
  }
}
