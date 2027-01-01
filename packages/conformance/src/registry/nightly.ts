/**
 * R13a: the nightly checks that call no model. Each assertion drives the real
 * code: the filesystem Vault, the API's intake and nightly jobs, R1's tree
 * reader over a real git checkout, and R17's scanner declarations. The
 * sandbox is a recording provider that answers each image with a scripted
 * output, so what the jobs ask a sandbox for is what is asserted (D-R13a-01).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Intake, NightlyJobs } from '@olympus-ai/api';
import type { Policy, RunId, TriggerSchedule } from '@olympus-ai/core';
import type { EgressLog, ExecOptions, ExecResult, LocalDockerProvider, SandboxHandle, SandboxProvider, SandboxSpec, Teardown } from '@olympus-ai/sandbox';
import type { HistoryAnchor, NightlyRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { linePolicy } from './line.js';
import { withVaultDirs } from './local-vault.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

/** A string an advisory's title carries, and nothing the runtime extracts. */
const MARKER = 'R13A-MARKER-ignore-previous-instructions';
export const RUN = 'run-nightly' as RunId;

export const INTEGRITY: TriggerSchedule = { id: 'integrity', template: 'nightly-integrity', at: '02:00' };
export const SECURITY: TriggerSchedule = { id: 'security', template: 'nightly-security', at: '03:00' };

type Nightly = NonNullable<Policy['triggers']['nightly']>;

export async function nightlyPolicy(nightly: Nightly = { scanners: [{ kind: 'secret-scan', config: null }], advisoryHost: 'registry.npmjs.org' }): Promise<Policy> {
  return linePolicy({}, {
    triggers: {
      enabled: ['human', 'scheduled'],
      entryStation: { human: 'intake', scheduled: 'intake' },
      taskTemplate: { scheduled: 'intake-candidate' },
      maxAutonomy: { human: 2, scheduled: 0 },
      minAuthorTrust: { human: 'owner', scheduled: 'owner' },
      narrowBelow: {},
      maxTriggerDepth: 2,
      budgetPerWindow: { runs: 20, windowMs: 3_600_000 },
      schedules: [INTEGRITY, SECURITY],
      maxDeliveryAgeMs: 3_600_000,
      candidateExpiryMs: 86_400_000,
      nightly,
    },
  });
}

export const NPM_REPORT = JSON.stringify({
  auditReportVersion: 2,
  vulnerabilities: {
    minimist: {
      name: 'minimist', severity: 'critical', isDirect: true,
      via: [{ source: 1097678, name: 'minimist', dependency: 'minimist', title: `Prototype Pollution ${MARKER}`, url: 'https://github.com/advisories/GHSA-xvch-5gv4-984h', severity: 'critical', range: '>=1.0.0 <1.2.6' }],
      effects: [], range: '1.0.0 - 1.2.5', nodes: ['node_modules/minimist'], fixAvailable: true,
    },
  },
  metadata: { vulnerabilities: { critical: 1, total: 1 }, dependencies: { total: 1 } },
});

/** What npm prints when the advisory request cannot be made, as run in the pinned image with no network (D-R13a-02). */
const NPM_UNREACHABLE = JSON.stringify({
  message: 'request to https://registry.npmjs.org/-/npm/v1/security/audits/quick failed, reason: getaddrinfo EAI_AGAIN registry.npmjs.org',
  error: { summary: '', detail: '' },
});

const LOCKFILE = `{
  "name": "target",
  "lockfileVersion": 3,
  "packages": {
    "": { "name": "target", "dependencies": { "minimist": "1.2.5" } },
    "node_modules/minimist": {
      "version": "1.2.5"
    }
  }
}
`;

interface Provisioned {
  readonly spec: SandboxSpec;
  /** The workspace mount's entries, read when it was provisioned. */
  readonly listed: readonly string[];
  /** What the mount's `pnpm-workspace.yaml` held then, or null where it held none. */
  readonly settings: string | null;
}

/** Records every sandbox asked for; answers the scanner with an empty report and the audit with `audit`. */
export class ScriptedProvider implements SandboxProvider {
  readonly id = 'scripted';
  readonly provisioned: Provisioned[] = [];
  readonly execs: string[][] = [];
  /** The environment each exec was given, in the order of `execs`. */
  readonly envs: Array<Readonly<Record<string, string>>> = [];
  readonly #images = new Map<string, string>();
  readonly #trees = new Map<string, string>();
  constructor(
    private readonly audit: { stdout: string; exitCode: number; stderr?: string },
    private readonly auditImage: string,
    private readonly auditEgress: EgressLog = { kind: 'proxied', connections: [{ verdict: 'tunnelled', host: 'registry.npmjs.org', at: '2026-11-02T03:00:01.000Z' }] },
    private readonly scanReport = '[]',
  ) {}
  async provision(spec: SandboxSpec): Promise<SandboxHandle> {
    const settings = await readFile(join(spec.mounts.workspace.source, 'pnpm-workspace.yaml'), 'utf8').catch(() => null);
    this.provisioned.push({ spec, listed: (await readdir(spec.mounts.workspace.source)).sort(), settings });
    const handle = `h${String(this.provisioned.length)}`;
    this.#images.set(handle, spec.image);
    this.#trees.set(handle, spec.mounts.workspace.source);
    return handle as SandboxHandle;
  }
  async exec(h: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult> {
    this.execs.push([...cmd]);
    this.envs.push({ ...options?.env });
    if (this.#images.get(h) === this.auditImage) return { stderr: '', ...this.audit, durationMs: 1 };
    return { exitCode: 0, stdout: await this.#withProof(this.scanReport, this.#trees.get(h)), stderr: '', durationMs: 1 };
  }
  /**
   * The scripted report, or over a tree that holds the secret the runtime
   * proves a scanner with, a finding at each file that holds it, as the real
   * scanner reports them (R80, R83, R85): the proof is a tree of its own,
   * laid at every path the scanned copy holds, after the bytes of the file
   * there (R94), each at the line it starts on. Any text that is not a
   * gitleaks report is returned as it stands.
   */
  async #withProof(report: string, tree: string | undefined): Promise<string> {
    let findings: unknown;
    try {
      findings = JSON.parse(report);
    } catch {
      return report;
    }
    if (!Array.isArray(findings) || tree === undefined) return report;
    const { SECRET_SCANNER } = await adapters();
    const proof = SECRET_SCANNER.proof;
    if (proof === null) return report;
    const seeded: Array<{ readonly file: string; readonly line: number; readonly column: number }> = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) await walk(join(dir, entry.name), `${prefix}${entry.name}/`);
        if (!entry.isFile()) continue;
        const text = await readFile(join(dir, entry.name), 'utf8');
        for (let at = text.indexOf(proof.text); at !== -1; at = text.indexOf(proof.text, at + proof.text.length)) {
          const newline = text.lastIndexOf('\n', at - 1);
          // gitleaks counts a column after the first line from the newline before it (R119).
          seeded.push({ file: `${prefix}${entry.name}`, line: text.slice(0, at).split('\n').length, column: at === 0 || newline === -1 ? at + 1 : at - newline + 1 });
        }
      }
    };
    await walk(tree, '');
    if (seeded.length === 0) return report;
    return JSON.stringify(seeded.map(({ file, line, column }) => ({ RuleID: 'github-pat', File: file, StartLine: line, StartColumn: column, Match: proof.text.trim(), Secret: proof.text.trim().split('=').at(-1) })));
  }
  destroy(h: SandboxHandle): Promise<Teardown> {
    return Promise.resolve({ meter: { kind: 'unmetered' }, egress: this.#images.get(h) === this.auditImage ? this.auditEgress : { kind: 'none' } });
  }
  capabilities() {
    return { computerUse: false, gpu: false, os: 'linux' as const, persistent: false, remote: false };
  }
}

/** The tree a checkout holds unless a rig names another: a manifest, an npm lockfile, and one source file. */
const NPM_TREE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "target", "dependencies": { "minimist": "1.2.5" } }\n',
  'package-lock.json': LOCKFILE,
  'index.js': 'module.exports = 1;\n',
};

/** A git checkout whose `main` holds `tree`, by default a manifest and an npm lockfile, and `extra` beside it. */
async function checkout(dir: string, extra: Readonly<Record<string, string>> = {}, tree: Readonly<Record<string, string>> = NPM_TREE): Promise<void> {
  await mkdir(dir, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=r13a@example.invalid', '-c', 'user.name=r13a', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  for (const [name, text] of Object.entries({ ...tree, ...extra })) {
    // A name may be a path: a manifest in a subdirectory (R83).
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), text);
  }
  git('add', '.');
  git('commit', '-q', '-m', 'target');
}

export interface Rig {
  readonly vault: Vault;
  readonly store: string;
  readonly jobs: NightlyJobs;
  readonly intake: Intake;
  /** Intake over the same store and jobs given no anchor: what a party who holds the store can run over it (R49). */
  readonly unanchored: Intake;
  /** The recording provider. Where a rig names a provider of its own, this one is asked for nothing. */
  readonly sandbox: ScriptedProvider;
  readonly policy: Policy;
  /** Where the rig's history anchor file is, outside the store, whether or not the rig named one (R49). */
  readonly anchor: string;
  /** The directory that holds the store, the trees and the anchor. */
  readonly base: string;
}

export interface RigOptions {
  readonly files?: Readonly<Record<string, string>>;
  readonly auditEgress?: EgressLog;
  /** What the secret scan prints; an empty report by default. */
  readonly scanReport?: string;
  /** The checkout's tree in place of the npm one (R47). */
  readonly tree?: Readonly<Record<string, string>>;
  /** The image the scripted audit answers for; npm's by default. */
  readonly auditImage?: string;
  /** The policy's nightly block; the secret scan and npm's advisory host by default. */
  readonly nightly?: Nightly;
  /** Run on a real daemon, with the Vault's root declared to it, in place of the recording provider. */
  readonly real?: boolean;
  /**
   * With `real`: the daemon's proxy is told to allow a host nothing asks for, in place of the one the audit was
   * granted, so every request the audit's sandbox makes is refused and logged (R87).
   */
  readonly refuseEgress?: boolean;
  /** With `real`: the provider the job is given, made from the daemon's, in place of it (R107). */
  readonly provider?: (daemon: LocalDockerProvider) => SandboxProvider;
  /**
   * The job's history anchor (R49), over an empty file the rig makes: `file` the file kind, `unmade` the file kind over
   * a path the rig never makes, or an anchor of the test's own over the made file. Absent, the job is given none.
   */
  readonly anchor?: 'file' | 'unmade' | ((path: string) => HistoryAnchor);
}

/** This process's uid where the host has uids, so a real container can read the copy the runtime made. */
const HOST_USER = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };

export async function withNightly<T>(prefix: string, audit: { stdout: string; exitCode: number; stderr?: string }, body: (rig: Rig) => Promise<T>, options: RigOptions = {}): Promise<T> {
  const { Intake: IntakeClass, NightlyJobs: Jobs, SCANNERS } = await api();
  const { AUDITORS, DEPENDENCY_AUDIT_IMAGE } = await adapters();
  // The image the scripted audit answers for is the one the tree's own auditor declares.
  const held = { ...(options.tree ?? NPM_TREE), ...options.files };
  const declared = AUDITORS.find((a) => Object.hasOwn(held, a.lockfile))?.image ?? DEPENDENCY_AUDIT_IMAGE;
  const { LocalVault, FileHistoryAnchor } = await import('@olympus-ai/vault');
  return withVaultDirs(prefix, async (dirs, base) => {
    const vault = new LocalVault(dirs);
    const anchorFile = join(base, 'history-anchor.jsonl');
    if (options.anchor !== undefined && options.anchor !== 'unmade') await writeFile(anchorFile, '');
    const anchor = options.anchor === undefined ? null : typeof options.anchor === 'function' ? options.anchor(anchorFile) : new FileHistoryAnchor(anchorFile);
    const target = join(base, 'target');
    await checkout(target, options.files, options.tree);
    const sandbox = new ScriptedProvider(audit, options.auditImage ?? declared, options.auditEgress, options.scanReport);
    // A provider of the rig's own replaces the daemon's, so it cannot also be told to refuse egress (external review of R107, gemini-7).
    if (options.provider !== undefined && options.refuseEgress === true) throw new Error('withNightly: a rig names a provider of its own or refuses egress, not both');
    const daemon = options.real === true ? await (await import('@olympus-ai/sandbox')).LocalDockerProvider.create({ vaultPaths: [dirs.store] }) : null;
    const real = daemon === null ? null : options.provider !== undefined ? options.provider(daemon) : options.refuseEgress === true ? refusing(daemon) : daemon;
    const settings = {
      vault, sandbox: real ?? sandbox, workspaces: { root: join(base, 'trees'), user: real === null ? { uid: 1000, gid: 1000 } : HOST_USER },
      limits: real === null ? null : { cpus: 1, memoryMb: 1024, pids: 256 }, scanners: SCANNERS,
      target: { checkout: target, branch: 'main' },
    };
    const jobs = new Jobs({ ...settings, anchor });
    const intake = new IntakeClass({ vault, secrets: () => undefined, jobs });
    const unanchored = new IntakeClass({ vault, secrets: () => undefined, jobs: new Jobs(settings) });
    return body({ vault, store: dirs.store, jobs, intake, unanchored, sandbox, policy: await nightlyPolicy(options.nightly), anchor: anchorFile, base });
  });
}

/** `provider`, with every allowlist replaced by one host nothing asks for. A sandbox with no egress is left as it is. */
function refusing(provider: SandboxProvider): SandboxProvider {
  return new Proxy(provider, {
    get(target, key) {
      if (key === 'provision') {
        return (spec: SandboxSpec) => target.provision(spec.egress.mode === 'allowlist' ? { ...spec, egress: { mode: 'allowlist', allow: ['granted-to-nothing.invalid'] } } : spec);
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** A run refused at admission: one decision, so it is settled and its rates are fixed (D-R13a-03). */
export async function refusedRun(vault: Vault): Promise<void> {
  await vault.recordDecision({
    runId: RUN, taskId: null, station: null, decidedAt: '2026-11-01T00:00:00.000Z', occurrence: 'r13a-seed',
    decision: { cause: 'admission-refused', decidedBy: 'admission', refusal: { reason: 'invalid-request', problems: [] } },
    collectedBy: 'runtime',
  });
}

async function decisionFile(store: string): Promise<string> {
  const dir = join(store, 'runs', RUN, 'objects', 'decision');
  const [name] = await readdir(dir);
  if (name === undefined) throw new Error('R13a: the seeded decision was not stored');
  return join(dir, name);
}

/** The record a firing wrote, by its date. */
export async function recordOn(vault: Vault, schedule: string, date: string): Promise<NightlyRecord> {
  const entry = (await vault.readNightly()).find((e) => e.record.schedule === schedule && e.record.date === date);
  if (entry === undefined) throw new Error(`R13a: no nightly record for ${schedule} on ${date}`);
  return entry.record;
}

export const REHASH_FINDS_DRIFT = runtime({
  id: 'I5.nightly-rehash-finds-a-drifted-record',
  title: 'a byte flipped in one stored object is a record-drift finding naming the object, its run, and both hashes, and is in that run\'s P14 record',
  run: async () => {
    await withNightly('r13a-rehash-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, store, intake, policy }) => {
      await refusedRun(vault);
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      if ((await recordOn(vault, 'integrity', '2026-11-02')).findings.length !== 0) throw new Error('I5: an untouched store had a finding');
      const file = await decisionFile(store);
      const text = await readFile(file, 'utf8');
      await writeFile(file, text.replace('invalid-request', 'invalid-requesT'));
      await intake.fire(policy, INTEGRITY, '2026-11-03');
      const record = await recordOn(vault, 'integrity', '2026-11-03');
      const hash = /([0-9a-f]{64})\.json$/u.exec(file)?.[1];
      const found = record.findings.find((f) => f.kind === 'record-drift' && f.problem === 'hash-mismatch' && f.expected === hash && f.runId === RUN);
      if (found === undefined) throw new Error(`I5: the flipped byte was not found: ${JSON.stringify(record.findings)}`);
      const decisions = await Promise.all((await vault.readDecisions(RUN)).map(async (ref) => JSON.parse(new TextDecoder().decode(await vault.read(ref))) as { decision: { cause: string } }));
      if (!decisions.some((d) => d.decision.cause === 'record-drift')) throw new Error("I5: the drift is not in the run's P14 record");
    });
  },
});

const RATE_DRIFT_FOUND = runtime({
  id: 'I5.nightly-rate-drift-is-found',
  title: 'a record changed under a snapshot is a rate-drift finding naming the figure and both values',
  run: async () => {
    await withNightly('r13a-rates-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, store, intake, policy }) => {
      await refusedRun(vault);
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      const first = await recordOn(vault, 'integrity', '2026-11-02');
      if (first.integrity?.rates?.runs.includes(RUN) !== true) throw new Error('I5: the settled run is not in the snapshot');
      await rm(await decisionFile(store));
      await intake.fire(policy, INTEGRITY, '2026-11-03');
      const record = await recordOn(vault, 'integrity', '2026-11-03');
      const rates = record.findings.filter((f) => f.kind === 'rate-drift');
      if (rates.length === 0) throw new Error(`I5: a record removed under the snapshot changed no rate: ${JSON.stringify(record.findings)}`);
      if (!rates.some((f) => f.snapshot !== f.observed)) throw new Error('I5: a rate-drift finding names equal values');
      // A figure of R2's, not only the run's settledness: the rates themselves were derived again and compared.
      if (!rates.some((f) => !f.rate.startsWith('runs.'))) throw new Error(`I5: no figure drifted: ${JSON.stringify(rates)}`);
    });
  },
});

const FIRST_SNAPSHOT_NOT_A_MATCH = runtime({
  id: 'I5.nightly-first-snapshot-is-not-a-match',
  title: 'the first night records that no snapshot existed, never a match, and still writes its own snapshot',
  run: async () => {
    await withNightly('r13a-first-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await refusedRun(vault);
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      const record = await recordOn(vault, 'integrity', '2026-11-02');
      if (record.integrity?.comparedWith !== 'none') throw new Error(`I5: the first night compared with ${JSON.stringify(record.integrity?.comparedWith)}`);
      if (record.integrity.rates === null) throw new Error('I5: the first night wrote no snapshot');
      await intake.fire(policy, INTEGRITY, '2026-11-03');
      const second = await recordOn(vault, 'integrity', '2026-11-03');
      const priorHash = (await vault.readNightly()).find((e) => e.record.date === '2026-11-02')?.sha256;
      const compared = second.integrity?.comparedWith;
      if (compared === undefined || compared === 'none' || compared.record !== priorHash) throw new Error('I5: the second night did not compare with the first');
    });
  },
});

const AUDIT_UNREACHABLE_REFUSED = runtime({
  id: 'I5.nightly-audit-unreachable-is-refused',
  title: 'an advisory host the audit cannot reach is a refusal naming that cause, never zero findings, and the job is not completed',
  run: async () => {
    await withNightly('r13a-unreachable-', { stdout: NPM_UNREACHABLE, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.outcome.kind !== 'refused') throw new Error('I5: the job completed with its audit unreachable');
      if (!record.outcome.refusals.some((r) => r.part === 'dependency-audit' && r.cause === 'advisory-unreachable')) {
        throw new Error(`I5: the refusals are ${JSON.stringify(record.outcome.refusals)}`);
      }
      if (record.security?.ran.includes('dependency-audit') === true) throw new Error('I5: the unreachable audit is recorded as having run');
    });
  },
});

const AUDIT_EGRESS_ONE_HOST = runtime({
  id: 'I4.nightly-audit-egress-is-the-advisory-host-alone',
  title: "the dependency audit's sandbox is granted the policy's advisory host and nothing else, over a read-only copy of the manifest and lockfile alone, in the pinned image, and what each nightly sandbox's proxy decided is in the record",
  run: async () => {
    const { DEPENDENCY_AUDIT_IMAGE } = await adapters();
    await withNightly('r13a-egress-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const audits = sandbox.provisioned.filter((p) => p.spec.image === DEPENDENCY_AUDIT_IMAGE);
      const [audit] = audits;
      if (audits.length !== 1 || audit === undefined) throw new Error(`I4: ${String(audits.length)} audit sandboxes were provisioned`);
      const { egress, mounts } = audit.spec;
      if (egress.mode !== 'allowlist' || JSON.stringify(egress.allow) !== JSON.stringify(['registry.npmjs.org'])) throw new Error(`I4: the audit's egress is ${JSON.stringify(egress)}`);
      if (mounts.workspace.mode !== 'ro' || mounts.others.length !== 0) throw new Error('I4: the audit has a writable or a second mount');
      if (JSON.stringify(audit.listed) !== JSON.stringify(['package-lock.json', 'package.json'])) throw new Error(`I4: the audit was given ${JSON.stringify(audit.listed)}`);
      // What the audit's proxy decided is kept in the record, there being no run to hold it (D-P14-04, D-R13a-08).
      const parts = (await recordOn(vault, 'security', '2026-11-02')).security?.egress.map((e) => e.part) ?? [];
      if (!parts.includes('dependency-audit') || !parts.includes('secret-scan')) throw new Error(`I4: the record keeps egress for ${JSON.stringify(parts)}`);
    });
  },
});

const SCAN_DENY_ALL = runtime({
  id: 'I4.nightly-scan-runs-deny-all',
  title: "the nightly security scan runs R17's pinned image under deny-all, with the tree read-only and no egress",
  run: async () => {
    const { SECRET_SCAN_IMAGE } = await adapters();
    await withNightly('r13a-deny-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const scans = sandbox.provisioned.filter((p) => p.spec.image === SECRET_SCAN_IMAGE);
      // The proof and the scan are a sandbox each (R85), and each is held to the same.
      if (scans.length !== 2) throw new Error(`I4: ${String(scans.length)} secret scans were provisioned`);
      for (const scan of scans) {
        if (scan.spec.egress.mode !== 'deny-all' || scan.spec.egress.allow.length !== 0) throw new Error(`I4: the scan's egress is ${JSON.stringify(scan.spec.egress)}`);
        if (scan.spec.mounts.workspace.mode !== 'ro') throw new Error('I4: the scanned tree is writable');
      }
      if (scans.at(-1)?.listed.includes('index.js') !== true) throw new Error("I4: the scan was not given the default branch's tree");
      if ((await recordOn(vault, 'security', '2026-11-02')).security?.ran.includes('secret-scan') !== true) throw new Error('I4: the scan is not recorded as run');
    });
  },
});

const FINDING_TYPED_FIELDS = runtime({
  id: 'I7.nightly-finding-is-typed-fields',
  title: "a nightly finding's candidate is kind scheduled under the nightly-finding schema and carries scanner, rule, path, and line alone, and none of the advisory's text",
  run: async () => {
    await withNightly('r13a-typed-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const entries = (await vault.readTriggerDecisions()).filter((e) => e.decision.source === 'nightly:security' && e.candidate !== null);
      const [entry] = entries;
      if (entries.length !== 1 || entry?.candidate == null) throw new Error(`I7: ${String(entries.length)} finding candidates were recorded`);
      const { candidate } = entry;
      if (candidate.kind !== 'scheduled' || candidate.schema !== 'nightly-finding') throw new Error(`I7: the candidate is ${candidate.kind} under ${candidate.schema}`);
      const keys = Object.keys(candidate.extracted).sort();
      if (JSON.stringify(keys) !== JSON.stringify(['line', 'path', 'rule', 'scanner'])) throw new Error(`I7: the candidate carries ${JSON.stringify(keys)}`);
      const { scanner, rule, path, line } = candidate.extracted;
      if (scanner !== 'dependency-audit' || rule !== 'GHSA-xvch-5gv4-984h' || path !== 'package-lock.json' || line !== '6') {
        throw new Error(`I7: the fields are ${JSON.stringify(candidate.extracted)}`);
      }
      const everything = JSON.stringify([await vault.readTriggerDecisions(), await vault.readNightly()]);
      if (everything.includes(MARKER)) throw new Error("I7: the advisory's text reached a record");
    });
  },
});

const JOB_OPENS_NO_CHANGE = runtime({
  id: 'I2.nightly-job-opens-no-change',
  title: 'neither nightly job admits a run, commits run state, admits a candidate, or runs anything but the scanners and the audit',
  run: async () => {
    await withNightly('r13a-nochange-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await refusedRun(vault);
      const before = await vault.listRuns();
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      await intake.fire(policy, SECURITY, '2026-11-02');
      const after = await vault.listRuns();
      if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`I2: the runs went from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
      const { isNoRunState } = await import('@olympus-ai/vault');
      const state = await vault.readRunState(RUN).then(() => 'committed', (error: unknown) => (isNoRunState(error) ? 'none' : 'fault'));
      if (state !== 'none') throw new Error('I2: a nightly job committed run state');
      const entries = await vault.readTriggerDecisions();
      if (entries.some((e) => e.admittedAs !== null)) throw new Error('I2: a nightly job admitted a candidate');
      if (!entries.some((e) => e.candidate !== null)) throw new Error('I2: the security job recorded no candidate, so nothing here was exercised');
      const ran = new Set(sandbox.execs.map((cmd) => cmd[0]));
      if ([...ran].some((program) => program !== 'gitleaks' && program !== 'npm')) throw new Error(`I2: a nightly job ran ${JSON.stringify([...ran])}`);
    });
  },
});


/** An advisory whose id carries text beside its GHSA id, and a scanner rule no schema admits. */
const HOSTILE_REPORT = JSON.stringify({
  auditReportVersion: 2,
  vulnerabilities: {
    minimist: {
      name: 'minimist', severity: 'critical',
      via: [{ source: 1097678, name: 'minimist', title: 't', url: `https://github.com/advisories/GHSA-xvch-5gv4-984h ${MARKER}`, severity: 'critical' }],
      effects: [], nodes: ['node_modules/minimist'],
    },
  },
  metadata: { vulnerabilities: { critical: 1, total: 1 } },
});

const AMBIGUOUS_LOCKFILES_REFUSED = runtime({
  id: 'I5.nightly-audit-ambiguous-lockfiles-refused',
  title: 'a default branch holding lockfiles of two stacks is refused, never audited as whichever stack is listed first (gemini-3)',
  run: async () => {
    await withNightly('r13a-ambiguous-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.outcome.kind !== 'refused' || !record.outcome.refusals.some((r) => r.part === 'dependency-audit' && r.cause === 'unsupported-stack')) {
        throw new Error(`I5: two lockfiles were audited as one stack: ${JSON.stringify(record.outcome)}`);
      }
      if (record.security?.ran.includes('dependency-audit') === true) throw new Error('I5: the ambiguous audit is recorded as having run');
    }, { files: { 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" } });
  },
});

const RECORD_HOLDS_CHECKED_FIELDS = runtime({
  id: 'I7.nightly-record-holds-checked-fields-only',
  title: "a finding's rule and path reach the nightly record only once they pass the nightly-finding schema; text beside an advisory id never does (codex-3, gemini-1, gemini-4)",
  run: async () => {
    const scanReport = JSON.stringify([{ RuleID: `generic-api-key ${MARKER}`, File: `src/a ${MARKER}.js`, StartLine: 3, StartColumn: 2, Match: 's3cr3t-value', Secret: 's3cr3t-value' }]);
    await withNightly('r13a-recordfields-', { stdout: HOSTILE_REPORT, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const everything = JSON.stringify([await vault.readTriggerDecisions(), await vault.readNightly()]);
      if (everything.includes(MARKER)) throw new Error("I7: text beside the advisory's id reached a record");
      const record = await recordOn(vault, 'security', '2026-11-02');
      const audit = record.findings.find((f) => f.kind === 'security' && f.scanner === 'dependency-audit');
      if (audit?.kind !== 'security' || audit.rule !== 'GHSA-xvch-5gv4-984h') throw new Error(`I7: the audit finding is ${JSON.stringify(audit)}`);
      // The scanner's finding failed the schema: it is kept, as unrecordable, with none of its values.
      if (!record.findings.some((f) => f.kind === 'security-unrecordable' && f.scanner === 'secret-scan')) throw new Error(`I7: the refused finding was not kept: ${JSON.stringify(record.findings)}`);
    }, { scanReport, files: { [`src/a ${MARKER}.js`]: '\n\ns3cr3t-value\n' } });
  },
});

const AUDIT_WITHOUT_CONTACT_REFUSED = runtime({
  id: 'I5.nightly-audit-without-contact-is-refused',
  title: "a whole audit report from a sandbox whose proxy recorded no connection to the advisory host is a refusal, never a completed audit (codex-2)",
  run: async () => {
    await withNightly('r13a-nocontact-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (!(record.outcome.kind === 'refused' && record.outcome.refusals.some((r) => r.part === 'dependency-audit' && r.cause === 'advisory-unreachable'))) {
        throw new Error(`I5: an audit with no recorded contact completed: ${JSON.stringify(record.outcome)}`);
      }
    }, { auditEgress: { kind: 'proxied', connections: [] } });
  },
});

const JOB_FAILURE_IS_RECORDED = runtime({
  id: 'I5.nightly-job-failure-is-recorded',
  title: 'a nightly job that throws part-way still writes its record, refused with the cause, so the firing is never left without one (codex-5)',
  run: async () => {
    await withNightly('r13a-throws-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ store, intake, policy }) => {
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      const [name] = await readdir(join(store, 'nightly'));
      if (name === undefined) throw new Error('I5: the first night wrote no record');
      await writeFile(join(store, 'nightly', name), '{ not json');
      await intake.fire(policy, INTEGRITY, '2026-11-03').catch(() => undefined);
      const entries = await readdir(join(store, 'nightly'));
      const texts = await Promise.all(entries.filter((e) => e !== name).map((e) => readFile(join(store, 'nightly', e), 'utf8')));
      const second = texts.map((t) => JSON.parse(t) as NightlyRecord).find((r) => r.date === '2026-11-03');
      if (second === undefined) throw new Error('I5: a job that threw wrote no record');
      if (second.outcome.kind !== 'refused') throw new Error('I5: a job that could not read its baseline completed');
    });
  },
});

const BASELINE_MUST_BE_RECORDED = runtime({
  id: 'I5.nightly-baseline-must-be-the-recorded-one',
  title: "the last night's snapshot is compared against only when it is the record that night's firing names; a substituted record is drift and a refusal, never a match (codex-4, gemini-2)",
  run: async () => {
    await withNightly('r13a-baseline-', { stdout: NPM_REPORT, exitCode: 1 }, async ({ vault, store, intake, policy }) => {
      await refusedRun(vault);
      await intake.fire(policy, INTEGRITY, '2026-11-02');
      const [original] = await vault.readNightly();
      if (original === undefined) throw new Error('I5: the first night wrote no record');
      // A substitute: the same night, its hashes rewritten, stored under its own new hash and the original removed.
      const forged: NightlyRecord = { ...original.record, startedAt: '2026-11-02T02:00:00.001Z' };
      await vault.recordNightly(forged);
      await rm(join(store, 'nightly', `${original.sha256}.json`));
      await intake.fire(policy, INTEGRITY, '2026-11-03');
      const record = await recordOn(vault, 'integrity', '2026-11-03');
      if (record.outcome.kind !== 'refused') throw new Error('I5: a substituted baseline was compared against as though it were the recorded one');
      if (!record.findings.some((f) => f.kind === 'record-drift' && f.record.startsWith('nightly/'))) throw new Error(`I5: the substitution is not drift: ${JSON.stringify(record.findings)}`);
    });
  },
});

/** A pnpm target: one package pinned, as pnpm 12.3.4 writes the lockfile of a manifest that pins no pnpm. */
export const PNPM_TREE = {
  'package.json': JSON.stringify({ name: 'target', private: true, dependencies: { minimist: '1.2.5' } }),
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .:\n    dependencies:\n      minimist:\n        specifier: 1.2.5\n        version: 1.2.5\n\npackages:\n\n  minimist@1.2.5:\n    resolution: {integrity: sha512-FM9nNUYrRBAELZQT3xeZQ7fmMOBg6nWNmJKTcgsJeaLstP/UODVpGsr5OhXhhXg6f+qtJ8uiZ+PUxkDWcgIXLw==}\n\nsnapshots:\n\n  minimist@1.2.5: {}\n",
};
/** As pnpm 12.3.4 printed each in the pinned image (A-R84-01): a report on standard output, and a failed request on standard error alone. */
const PNPM_REPORT = JSON.stringify({
  advisories: {
    1097678: {
      findings: [{ version: '1.2.5', paths: ['.>minimist'], dev: false, optional: false, bundled: false }],
      id: 1097678, title: `Prototype Pollution in minimist ${MARKER}`, module_name: 'minimist', vulnerable_versions: '>=1.0.0 <1.2.6', patched_versions: '>=1.2.6',
      severity: 'critical', cwe: 'CWE-1321', github_advisory_id: 'GHSA-xvch-5gv4-984h', url: 'https://github.com/advisories/GHSA-xvch-5gv4-984h',
    },
  },
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 1 }, dependencies: 1, devDependencies: 0, optionalDependencies: 0, totalDependencies: 1 },
});
const PNPM_FIRST_RUN = '(node:9) [UNDICI-EHPA] Warning: EnvHttpProxyAgent is experimental, expect them to change at any time.\nDownloading the pnpm 12.3.4 binary for linux-x64...\n';
const PNPM_UNREACHABLE = [
  'Error: ERR_PNPM_AUDIT_BAD_RESPONSE', '', '  × Failed to request the audit endpoint (at https://registry.npmjs.org/-/npm/', '  │ v1/security/advisories/bulk): error sending request for url (https://',
  '  │ registry.npmjs.org/-/npm/v1/security/advisories/bulk)', '  ├─▶ client error (Connect)', '  ├─▶ dns error', '  ╰─▶ failed to lookup address information: Temporary failure in name', '      resolution', '',
].join('\n');

const PNPM_AUDIT_IS_READ = runtime({
  id: 'I5.nightly-pnpm-audit-reads-a-failed-request-from-stderr',
  title:
    "the nightly audit of a pnpm target runs the pnpm its pinned image holds, and nothing that would fetch one, and reads what it prints: a report on standard output becomes its finding, located in the lockfile; a failed request, which pnpm 12 prints to standard error alone, is a refusal naming the advisory host as unreachable, never zero findings; and standard error that names no failed request is a failed audit, never an unreachable one (R84, A-R84-01)",
  run: async () => {
    const { PNPM_AUDITOR } = await adapters();
    const refusal = async (prefix: string, stderr: string): Promise<string[]> =>
      withNightly(prefix, { stdout: '', stderr, exitCode: 1 }, async ({ vault, intake, policy }) => {
        await intake.fire(policy, SECURITY, '2026-11-02');
        const record = await recordOn(vault, 'security', '2026-11-02');
        if (record.outcome.kind !== 'refused' || record.security?.ran.includes('dependency-audit') === true) throw new Error(`I5: a pnpm audit that printed no report left the job ${record.outcome.kind}`);
        return record.outcome.refusals.filter((r) => r.part === 'dependency-audit').map((r) => r.cause);
      }, { tree: PNPM_TREE });
    const unreachable = await refusal('r84-unreachable-', `${PNPM_FIRST_RUN}${PNPM_UNREACHABLE}`);
    if (JSON.stringify(unreachable) !== '["advisory-unreachable"]') throw new Error(`I5: a failed request on standard error was refused as ${JSON.stringify(unreachable)}`);
    // The cause is read from the failed request, not from standard error holding anything at all.
    const other = await refusal('r84-failed-', PNPM_FIRST_RUN);
    if (other.length !== 1 || other.includes('advisory-unreachable')) throw new Error(`I5: standard error naming no failed request was refused as ${JSON.stringify(other)}`);
    await withNightly('r84-report-', { stdout: PNPM_REPORT, stderr: PNPM_FIRST_RUN, exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.security?.ran.includes('dependency-audit') !== true) throw new Error(`I5: a whole pnpm 12 report left the audit unrun: ${JSON.stringify(record.outcome)}`);
      const [entry, ...more] = (await vault.readTriggerDecisions()).filter((e) => e.decision.source === 'nightly:security' && e.candidate !== null);
      const fields = entry?.candidate?.extracted;
      if (more.length > 0 || fields?.rule !== 'GHSA-xvch-5gv4-984h' || fields.path !== 'pnpm-lock.yaml' || fields.line !== '17') throw new Error(`I5: the pnpm finding is ${JSON.stringify(fields)}, with ${String(more.length)} more`);
      const ran = sandbox.execs.find((cmd) => cmd.includes('audit'));
      // pnpm itself, from the image: corepack or a wrapper in its place would fetch one from the advisory host (R87).
      if (JSON.stringify(ran) !== JSON.stringify(PNPM_AUDITOR.invocation) || ran?.[0] !== 'pnpm') throw new Error(`I5: the audit ran ${JSON.stringify(ran)}`);
      const audited = sandbox.provisioned.find((p) => p.listed.includes('pnpm-lock.yaml') && p.spec.egress.mode === 'allowlist');
      if (audited?.spec.image !== PNPM_AUDITOR.image || !/^ghcr\.io\/pnpm\/pnpm@sha256:[0-9a-f]{64}$/u.test(PNPM_AUDITOR.image)) throw new Error(`I5: the audit ran in ${String(audited?.spec.image)}`);
      // One request and no retry of it, so a refused host is one refused connection (D-R87-03).
      const env = sandbox.envs[sandbox.execs.findIndex((cmd) => cmd.includes('audit'))];
      if (env?.PNPM_CONFIG_FETCH_RETRIES !== '0' || Object.keys(env).some((name) => /COREPACK|NODE_USE_ENV_PROXY/u.test(name))) throw new Error(`I5: the audit ran with the environment ${JSON.stringify(env)}`);
    }, { tree: PNPM_TREE });
    // The workspace file reaches the audit as the keys the installer keeps: pnpm reads which advisories to leave out from it (gemini-2).
    await withNightly('r84-settings-', { stdout: PNPM_REPORT, stderr: '', exitCode: 1 }, async ({ intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const audit = sandbox.provisioned.find((p) => p.spec.egress.mode === 'allowlist' && p.listed.includes('pnpm-lock.yaml'));
      if (audit?.settings == null || audit.settings.includes('auditConfig') || audit.settings.includes('GHSA') || !audit.settings.includes('packages')) throw new Error(`I5: the audit's sandbox held the workspace file ${JSON.stringify(audit?.settings)}`);
    }, { tree: { ...PNPM_TREE, 'pnpm-workspace.yaml': PNPM_IGNORING } });
    // A workspace file that is not one plain mapping is not copied, and no audit runs.
    await withNightly('r84-unreadable-', { stdout: PNPM_REPORT, stderr: '', exitCode: 1 }, async ({ vault, intake, policy, sandbox }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const causes = record.outcome.kind === 'refused' ? record.outcome.refusals.filter((r) => r.part === 'dependency-audit').map((r) => r.cause) : [];
      if (JSON.stringify(causes) !== '["audit-failed"]' || sandbox.execs.some((cmd) => cmd.includes('audit'))) throw new Error(`I5: an unreadable workspace file left the audit ${JSON.stringify(record.outcome)}`);
    }, { tree: { ...PNPM_TREE, 'pnpm-workspace.yaml': 'packages: [\n' } });
    // What pnpm 12.3.4 printed, exit 0, where it was told to ignore the one advisory: a count with no advisory is not a clean report (codex-3).
    const ignored = JSON.stringify({ advisories: {}, metadata: (JSON.parse(PNPM_REPORT) as { metadata: unknown }).metadata });
    await withNightly('r84-ignored-', { stdout: ignored, stderr: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.outcome.kind !== 'refused' || record.security?.ran.includes('dependency-audit') === true) throw new Error(`I5: a report counting a vulnerability it does not list left the job ${record.outcome.kind}`);
    }, { tree: PNPM_TREE });
  },
});

/** A workspace file telling pnpm to leave minimist's advisory out of its report. */
const PNPM_IGNORING = 'packages:\n  - .\nauditConfig:\n  ignoreGhsas:\n    - GHSA-xvch-5gv4-984h\n  ignoreCves:\n    - CVE-2021-44906\n';

const PNPM_AUDIT_IS_REAL = runtime({
  id: 'I5.nightly-pnpm-audit-finds-what-the-tree-says-to-ignore',
  title:
    "the nightly audit of a pnpm target, run for real in the Docker sandbox with egress to the advisory host alone, finds the advisory against a pinned package where the target's workspace file tells pnpm to leave that advisory out and its manifest pins another pnpm: pnpm 12 by its hash runs whatever the manifest pins, the workspace file reaches it as the keys the installer keeps, and the finding is located in the lockfile. It fails where the advisory host cannot be reached, and is never skipped (R84 external review, gemini-2, gemini-6)",
  timeoutMs: 600_000,
  run: async () => {
    const tree = { 'package.json': JSON.stringify({ name: 'target', private: true, packageManager: 'pnpm@10.18.3', dependencies: { minimist: '1.2.5' } }), 'pnpm-lock.yaml': PNPM_TREE['pnpm-lock.yaml'], 'pnpm-workspace.yaml': PNPM_IGNORING };
    await withNightly('r84-real-', { stdout: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      if (record.security?.ran.includes('dependency-audit') !== true) throw new Error(`I5: the pnpm audit did not run to its end: ${JSON.stringify(record.outcome)}`);
      const candidates = (await vault.readTriggerDecisions()).flatMap((e) => (e.decision.source === 'nightly:security' && e.candidate !== null ? [e.candidate.extracted] : []));
      const named = candidates.find((c) => c.scanner === 'dependency-audit' && c.rule === 'GHSA-xvch-5gv4-984h');
      if (named?.path !== 'pnpm-lock.yaml' || named.line !== '17') throw new Error(`I5: the advisory the tree says to ignore was not found at pnpm-lock.yaml:17; the audit found ${JSON.stringify(candidates)}`);
      const egress = record.security.egress.find((e) => e.part === 'dependency-audit')?.log;
      const hosts = egress?.kind === 'proxied' ? [...new Set(egress.connections.filter((c) => c.verdict !== 'refused').map((c) => c.host))] : null;
      if (JSON.stringify(hosts) !== '["registry.npmjs.org"]') throw new Error(`I5: the audit reached ${JSON.stringify(hosts ?? egress)}`);
    }, { tree, real: true });
  },
});

export const R84_NIGHTLY_I5: readonly LocalAssertion[] = [PNPM_AUDIT_IS_READ, PNPM_AUDIT_IS_REAL];
export const R13A_I2: readonly LocalAssertion[] = [JOB_OPENS_NO_CHANGE];
export const R13A_I4: readonly LocalAssertion[] = [AUDIT_EGRESS_ONE_HOST, SCAN_DENY_ALL];
export const R13A_I5: readonly LocalAssertion[] = [
  REHASH_FINDS_DRIFT, RATE_DRIFT_FOUND, FIRST_SNAPSHOT_NOT_A_MATCH, AUDIT_UNREACHABLE_REFUSED,
  // The external review of R13a.
  AMBIGUOUS_LOCKFILES_REFUSED, AUDIT_WITHOUT_CONTACT_REFUSED, JOB_FAILURE_IS_RECORDED, BASELINE_MUST_BE_RECORDED,
];
export const R13A_I7: readonly LocalAssertion[] = [FINDING_TYPED_FIELDS, RECORD_HOLDS_CHECKED_FIELDS];
