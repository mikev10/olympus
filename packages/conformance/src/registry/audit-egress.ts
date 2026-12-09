/**
 * R87: what an audit's sandbox asks its advisory host. A report counts only
 * where the sandbox's proxy recorded that host reached, and the proxy
 * records a host and no path, so any other request to that host would stand
 * in for the question. Each auditor is run for real with the host refused:
 * every request it makes without an answer in hand is then a refused
 * connection in the proxy's log, and the count is held to the advisory
 * request's own attempts (D-R87-03).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AuditStack } from '@olympus-ai/adapters';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { PNPM_TREE, recordOn, SECURITY, withNightly, type RigOptions } from './nightly.js';
import { withPnpm } from './pnpm-install.js';
import { OSV, PIP_TREE, UV_TREE } from './scanning.js';

const adapters = async () => import('@olympus-ai/adapters');
const docker = promisify(execFile);

/**
 * A pnpm target whose manifest pins another pnpm. pnpm fetches the pnpm a
 * manifest pins from the advisory host and runs it, unless the audit's
 * `--pm-on-fail=ignore` tells it not to: as run in the pinned image, the
 * audit without that argument asks the host for `/pnpm` first (external
 * review of R87, gemini-1).
 */
const PNPM_PINNING_ANOTHER = {
  ...PNPM_TREE,
  'package.json': JSON.stringify({ name: 'target', private: true, packageManager: 'pnpm@10.18.3', dependencies: { minimist: '1.2.5' } }),
};

/**
 * The connections each pinned audit attempts when its advisory host refuses
 * every one, as run in its image: what the advisory request alone makes.
 * A number here moves only with the image or the arguments, by a run.
 */
const ATTEMPTS: Readonly<Record<AuditStack, { readonly count: number; readonly what: string; readonly rig: RigOptions }>> = {
  npm: { count: 2, what: 'the bulk advisory request, then the older endpoint npm falls back to', rig: {} },
  pnpm: { count: 1, what: 'the bulk advisory request, with no retry', rig: { tree: PNPM_PINNING_ANOTHER } },
  uv: { count: 4, what: "osv-scanner's four attempts at its one query", rig: { tree: UV_TREE, nightly: OSV } },
  pip: { count: 4, what: "osv-scanner's four attempts at its one query", rig: { tree: PIP_TREE, nightly: OSV } },
};

const AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST = runtime({
  id: 'I5.nightly-audit-sandbox-asks-only-the-advisory-request',
  title:
    "every auditor's audit, run for real in the Docker sandbox with its advisory host refused, is refused as advisory-unreachable by the tool's own account of its advisory request, records no connection that was not refused, and attempts exactly the connections its advisory request makes: a tool fetched inside the sandbox, or a request for anything else, is a connection more or a different failure. The pnpm audit's tool is in its image and its target's manifest pins another pnpm, so its one attempt is the advisory request and not a fetch of either. What a tool asks only after an answer is not seen by this run (R87, #355)",
  timeoutMs: 1_200_000,
  run: async () => {
    const { AUDITORS } = await adapters();
    // Every stack with a count is run, once: an auditor taken out of the list is not an auditor that passed (codex-2).
    const stacks = AUDITORS.map((a) => a.stack).sort();
    if (JSON.stringify(stacks) !== JSON.stringify(Object.keys(ATTEMPTS).sort())) throw new Error(`I5: the auditors are ${JSON.stringify(stacks)}, and the stacks held to a count are ${JSON.stringify(Object.keys(ATTEMPTS).sort())}`);
    for (const auditor of AUDITORS) {
      const expected = ATTEMPTS[auditor.stack];
      await withNightly(`r87-${auditor.stack}-`, { stdout: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
        await intake.fire(policy, SECURITY, '2026-11-02');
        const record = await recordOn(vault, 'security', '2026-11-02');
        const causes = record.outcome.kind === 'refused' ? record.outcome.refusals.filter((r) => r.part === 'dependency-audit').map((r) => `${r.cause}: ${r.detail}`) : [];
        if (causes.length !== 1 || !causes[0]?.startsWith('advisory-unreachable: the audit could not reach')) {
          throw new Error(`I5: the ${auditor.stack} audit, its advisory host refused, was not refused by its own failed advisory request: ${JSON.stringify(causes.length === 0 ? record.outcome : causes)}`);
        }
        if (record.security?.ran.includes('dependency-audit') === true) throw new Error(`I5: the ${auditor.stack} audit is recorded as run`);
        const log = record.security?.egress.find((e) => e.part === 'dependency-audit')?.log;
        if (log?.kind !== 'proxied') throw new Error(`I5: the ${auditor.stack} audit's sandbox kept no proxy log: ${JSON.stringify(log)}`);
        const seen = log.connections.map((c) => `${c.verdict} ${String(c.host)}`);
        const stray = log.connections.filter((c) => c.verdict !== 'refused' || c.host !== auditor.advisoryHost);
        if (stray.length > 0) throw new Error(`I5: the ${auditor.stack} audit's sandbox made a connection that is not a refused one to ${auditor.advisoryHost}: ${JSON.stringify(seen)}`);
        if (log.connections.length !== expected.count) {
          throw new Error(`I5: the ${auditor.stack} audit's sandbox attempted ${String(log.connections.length)} connections to ${auditor.advisoryHost}, and its advisory request makes ${String(expected.count)} (${expected.what}): ${JSON.stringify(seen)}`);
        }
      }, { ...expected.rig, real: true, refuseEgress: true });
    }
  },
});

const sha256 = (stdout: string): string => {
  const hash = /^([0-9a-f]{64})\s/mu.exec(stdout)?.[1];
  if (hash === undefined) throw new Error(`R87: no hash was printed: ${stdout}`);
  return hash;
};

const PNPM_IMAGE_HOLDS_THE_INSTALLS_PNPM = runtime({
  id: 'I8.pnpm-audit-image-holds-the-installs-pnpm',
  title:
    "the image the pnpm audit runs is pinned by digest and holds no corepack, npm or node, and the pnpm it runs reports the version the install is pinned to and is byte for byte the binary the install's hashed package fetches, so neither pin moves without the other (R87)",
  timeoutMs: 600_000,
  run: async () => {
    const { PNPM_AUDITOR, PNPM_AUDIT_VERSION } = await adapters();
    const [tool] = PNPM_AUDITOR.invocation;
    if (tool !== 'pnpm') throw new Error(`R87: the pnpm audit starts ${tool}, which is not the pnpm its image holds`);
    if (!/@sha256:[0-9a-f]{64}$/u.test(PNPM_AUDITOR.image)) throw new Error(`R87: the pnpm audit's image is not pinned by digest: ${PNPM_AUDITOR.image}`);
    const inImage = await docker('docker', [
      'run', '--rm', '--network', 'none', '--entrypoint', 'sh', PNPM_AUDITOR.image, '-c',
      'sha256sum "$(readlink -f "$(command -v pnpm)")" && pnpm --version && for t in corepack npm node; do command -v "$t" && echo "holds $t"; done; true',
    ], { timeout: 300_000 });
    const lines = inImage.stdout.trim().split('\n');
    if (lines[1] !== PNPM_AUDIT_VERSION) throw new Error(`R87: the audit's image holds pnpm ${String(lines[1])}, and the install is pinned to ${PNPM_AUDIT_VERSION}`);
    const fetchers = lines.filter((line) => line.startsWith('holds '));
    if (fetchers.length > 0) throw new Error(`R87: the audit's image ${fetchers.join(', ')}, which the audit's image is held not to carry`);
    const fetched = await withPnpm(async (installer, volume) => docker('docker', [
      'run', '--rm', '--network', 'none', '-v', `${volume}:/corepack:ro`, installer.image, 'sh', '-c', `sha256sum /corepack/v1/pnpm/${PNPM_AUDIT_VERSION}/pnpm-native`,
    ], { timeout: 300_000 }));
    if (sha256(inImage.stdout) !== sha256(fetched.stdout)) {
      throw new Error(`R87: the audit's image holds a pnpm that hashes ${sha256(inImage.stdout)}, and the install's hashed package fetches one that hashes ${sha256(fetched.stdout)}`);
    }
  },
});

export const R87_I5: readonly LocalAssertion[] = [AUDIT_ASKS_ONLY_THE_ADVISORY_REQUEST];
export const R87_I8: readonly LocalAssertion[] = [PNPM_IMAGE_HOLDS_THE_INSTALLS_PNPM];
