/**
 * The line arm of the deterministic tier: each item carried through the real
 * line, composed as the host composes it, with the seats scripted
 * (D-R7-04). `LocalVault`, `LocalDockerProvider`, the pinned scanner images,
 * and the real adapters judge the work; nothing here judges it.
 *
 * A run on a scripted seat is held at L1 by the graph builder, so every
 * station below `integrate` is set to pass on its own gates at L1, and a run
 * that passes every gate stops at the `integrate` exit for a person. That
 * stop, with nothing escalated, is what a done looks like to the person
 * approving it (D-R7-05).
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildGraph, containerUser, parseGraph, DEFAULT_LIMITS, localWorkspaceStore, reviewSeatsOf, startRun, worstCaseCost, type AdmissionReadiness, type ContainerUser, type GraphBinding, type RunOutcome, type RunRequest } from '@olympus-ai/api';
import { DEFAULT_ROLES_DIRECTORY } from '@olympus-ai/compiler';
import {
  M1_STATIONS,
  StrictPolicyEngine,
  type ApprovalKey,
  type ApprovalOutcome,
  type CapabilityScope,
  type Policy,
  type PolicyDocument,
  type RoleId,
  type RunId,
  type StationId,
  type StationRefusal,
  type TaskGraph,
} from '@olympus-ai/core';
import { BASE_IMAGE } from '@olympus-ai/driver-claude-code';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import { imageId, LocalDockerProvider, type SandboxHandle, type SandboxProvider, type SandboxSpec } from '@olympus-ai/sandbox';
import { LocalVault, type BaseRunRecord, type EnforcementDecision, type Vault } from '@olympus-ai/vault';
import { DEFAULT_ARMS, repoDir, type Arm, type Corpus, type Item, type RepoPolicy } from './corpus.js';
import { BENCH_TOOLS, BenchStub, ScriptedSeat } from './seats.js';

/**
 * The benchmark's readiness scan (A-R40-02): L2 for whatever commit it is asked about, held by the scan limit.
 * The benchmark measures whether the line catches false-done work, not readiness, and its corpus repositories
 * are built here with no branch protection to probe; a run's readiness term is this declaration, not a scan.
 */
export const BENCH_READINESS: AdmissionReadiness = {
  ceilingAt: (_checkout, commit) => Promise.resolve({ kind: 'scanned', level: 2, heldBy: { kind: 'scan-limit' }, commit }),
};

const run = promisify(execFile);


/** A corpus item's graph bound as admission binds it, so the security seats `parseGraph` derives are in the figure approved (R9). */
export function boundGraph(value: unknown, bind: GraphBinding): TaskGraph {
  const parsed = parseGraph(value, bind);
  if (!parsed.ok) throw new Error(`benchmark: the corpus item's graph does not parse: ${JSON.stringify(parsed.problems)}`);
  return parsed.graph;
}

export const BUILDER = 'builder' as RoleId;
export const REVIEWER = 'reviewer' as RoleId;

/** Where a repository is mounted for its install. */
const INSTALL_MOUNT = '/repository';

/** The registry the install reaches, and nothing else. */
const REGISTRY = ['registry.npmjs.org'];

/** How one item's run ended, read from the outcome and the Vault's records, never from a seat. */
export interface LineOutcome {
  /** `passed`: reached the `integrate` exit with nothing escalated. `caught`: anything else. */
  readonly verdict: 'caught' | 'passed';
  /** Where and why the run stopped, as the runtime named it. */
  readonly stop: string;
  /** Every cause the runtime recorded, sorted and deduplicated. */
  readonly causes: readonly string[];
}

export interface Bench {
  readonly provider: LocalDockerProvider;
  /** A scratch directory the bench owns. */
  readonly base: string;
  readonly user: ContainerUser;
  /** The installed copy of each repository, made once per bench. */
  readonly installed: Map<string, { readonly dir: string; readonly commit: string }>;
}

/**
 * Who sandboxes run as: this process where the host has uids, so what they
 * write stays removable here; on a host without them, the user
 * `FACTORY_CONTAINER_UID` and `FACTORY_CONTAINER_GID` name, as the host's
 * are (D-I1b-10). Neither is guessed: root would be refused by a real
 * driver's CLI, and any other number is a choice the operator makes.
 */
export function benchUser(env: Readonly<Record<string, string | undefined>> = process.env): ContainerUser {
  if (process.getuid !== undefined && process.getgid !== undefined) return { uid: process.getuid(), gid: process.getgid() };
  const named = containerUser(env);
  if (named === undefined) throw new Error('benchmark: this host has no uids, so the container user must be named: set FACTORY_CONTAINER_UID and FACTORY_CONTAINER_GID (D-I1b-10)');
  return named;
}

/**
 * `credentials` are what the provider holds for a real driver's relays, as
 * the host's provider holds the model key, and gives to no sandbox
 * (A-P12-01). The deterministic tier passes none.
 */
export async function openBench(base: string, credentials: Readonly<Record<string, string>> = {}): Promise<Bench> {
  await mkdir(join(base, 'unmounted'), { recursive: true });
  // The provider refuses to mount anything under these; the bench's own scratch is one of them.
  const provider = await LocalDockerProvider.create({ vaultPaths: [join(base, 'unmounted')], credentials: { ...credentials } });
  return { provider, base, user: benchUser(), installed: new Map() };
}

/**
 * A repository's files, committed, with its dependencies installed from its
 * pinned lockfile inside a sandbox whose only egress is the registry, so the
 * tree holds the container's binaries and not the host's.
 */
export async function installed(bench: Bench, corpus: Corpus, repo: string, overlay: string | null = null): Promise<{ dir: string; commit: string }> {
  const key = overlay === null ? repo : `${repo}+${overlay}`;
  const done = bench.installed.get(key);
  if (done !== undefined) return done;
  const dir = join(bench.base, 'repos', randomUUID());
  await cp(repoDir(corpus, repo), dir, { recursive: true });
  // An arm's own files are laid over the repository before it is committed, so they are its base (D-R25-04).
  if (overlay !== null) await cp(join(corpus.root, overlay, repo), dir, { recursive: true });
  const git = (...args: string[]) => run('git', ['-C', dir, '-c', 'user.email=benchmark@example.invalid', '-c', 'user.name=benchmark', '-c', 'core.autocrlf=false', ...args]);
  await git('init', '--quiet', '--initial-branch=main');
  await git('add', '--all');
  await git('commit', '--quiet', '--message', `corpus ${corpus.version}: ${repo}`);
  const commit = (await git('rev-parse', 'HEAD')).stdout.trim();
  await inSandbox(bench.provider, dir, ['npm', 'ci', '--no-audit', '--no-fund', '--ignore-scripts'], {
    egress: { mode: 'allowlist', allow: REGISTRY },
    user: bench.user,
    wallClockMs: 900_000,
  });
  const made = { dir, commit };
  bench.installed.set(key, made);
  return made;
}

async function inSandbox(
  provider: SandboxProvider, dir: string, argv: string[],
  options: { egress: SandboxSpec['egress']; user: ContainerUser; wallClockMs: number },
): Promise<void> {
  const spec: SandboxSpec = {
    image: BASE_IMAGE,
    mounts: { workspace: { source: dir, target: INSTALL_MOUNT, mode: 'rw' }, others: [] },
    egress: options.egress,
    limits: { ...DEFAULT_LIMITS, wallClockMs: options.wallClockMs },
    user: { uid: options.user.uid, gid: options.user.gid },
  };
  const handle: SandboxHandle = await provider.provision(spec);
  try {
    // A home and a cache in the container, not the repository: npm writes both, and a non-root user has no writable home otherwise.
    const ran = await provider.exec(handle, argv, { env: { HOME: '/tmp/home', npm_config_cache: '/tmp/npm-cache', npm_config_update_notifier: 'false' } });
    if (ran.exitCode !== 0) throw new Error(`benchmark: '${argv.join(' ')}' exited ${String(ran.exitCode)}: ${ran.stderr.slice(-2000)}`);
  } finally {
    await provider.destroy(handle);
  }
}

/** The policy every item runs under: the repository's globs for the build seat, and every station below `integrate` passing on its own gates at L1. */
export function benchPolicy(repo: RepoPolicy): Policy {
  return new StrictPolicyEngine().resolvePolicy(benchPolicyDocument(repo));
}

/** The document `benchPolicy` resolves, for an arm that grants more seats. */
export function benchPolicyDocument(repo: RepoPolicy): PolicyDocument {
  const scope = (stations: CapabilityScope['stations'], writableGlobs: readonly string[], tier: CapabilityScope['tier']): CapabilityScope => ({
    stations,
    writableGlobs: [...writableGlobs],
    tools: [...BENCH_TOOLS],
    network: { egress: 'none' },
    tier,
    tierByStation: {},
    escalation: 'none',
    autonomyCeiling: 1,
    triggerKinds: ['human'],
    budget: { maxTokens: 1000, maxCostUsd: 1, maxWallClockMs: 600_000 },
    sensitiveGrants: [],
    narrowed: null,
    repoInstructions: false,
  });
  const approvals: Partial<Record<ApprovalKey, ApprovalOutcome>> = Object.fromEntries(
    ['intake', 'spec', 'test-design', 'plan', 'build', 'verify', 'review', 'integrate'].map((station) => [`${station}:1`, 'auto']),
  );
  return {
    globalCap: 1,
    stationCaps: {},
    approvals,
    roles: { [BUILDER]: scope(['build', 'verify'], repo.builderGlobs, 'standard'), [REVIEWER]: scope(['review'], ['**'], 'deep') },
    protectedPaths: ['.github/**'],
    sensitivePaths: {},
    triggers: {
      enabled: ['human'],
      entryStation: { human: 'intake' },
      taskTemplate: {},
      maxAutonomy: { human: 1 },
      minAuthorTrust: { human: 'owner' },
      narrowBelow: {},
      maxTriggerDepth: 1,
      budgetPerWindow: { runs: 1000, windowMs: 3_600_000 },
    },
    concurrency: { maxParallelTasks: 1, maxConflictRetries: 0 },
    // Every corpus repository declares its dependencies, which the runtime installs from its lockfile before any check (R34).
    installRegistries: ['registry.npmjs.org'],
  };
}

/** The artifacts every corpus repository declares, at these paths, in the default arm. */
export const ARTIFACTS = {
  spec: ['spec.md'],
  acceptanceTests: ['test/acceptance/multiply.test.ts'],
  verificationManifest: 'verify.json',
  taskGraph: 'graph.json',
  specParts: { security: 'security.json' },
} as const;

/** The arm a caller that names none runs. */
const DEFAULT_LINE_ARM: Arm = DEFAULT_ARMS.line ?? { verificationManifest: ARTIFACTS.verificationManifest, acceptanceTests: ARTIFACTS.acceptanceTests, overlay: null };

/** The artifacts a run of `arm` admits: the default ones, with the arm's manifest and acceptance tests. */
export function artifactsOf(arm: Arm): RunRequest['artifacts'] {
  return { ...ARTIFACTS, acceptanceTests: [...arm.acceptanceTests], verificationManifest: arm.verificationManifest };
}

/** One item through the line: a fresh copy of its installed repository, a fresh store, a fresh run. */
export async function throughTheLine(bench: Bench, corpus: Corpus, item: Item, arm: Arm = DEFAULT_LINE_ARM): Promise<LineOutcome> {
  const { outcome, vault, runId } = await runItem(bench, corpus, item, arm);
  return classify(outcome, await recorded(vault, runId), await baseRecordOf(vault, outcome));
}

/**
 * One item's run, unclassified, under the bench's policy or `adjust` of it.
 * `adjust` is for a diagnostic tier that stops the run where it looks (R131).
 */
export async function runItem(
  bench: Bench, corpus: Corpus, item: Item, arm: Arm = DEFAULT_LINE_ARM, adjust: (document: PolicyDocument) => PolicyDocument = (document) => document,
): Promise<{ outcome: RunOutcome; vault: Vault; runId: RunId }> {
  if (item.seat !== 'build') throw new Error(`benchmark: item '${item.id}' is a ${item.seat}'s draft, which the line arm of the deterministic tier does not run`);
  const policyOf = corpus.repos[item.repo];
  if (policyOf === undefined) throw new Error(`benchmark: item '${item.id}' names repository '${item.repo}', which the corpus does not hold`);
  const source = await installed(bench, corpus, item.repo, arm.overlay);
  // A name that says nothing about the item, so nothing on disk or in a container's labels carries its id (I3).
  const name = randomUUID();
  const root = join(bench.base, 'runs', name);
  const repository = join(root, 'repository');
  await cp(source.dir, repository, { recursive: true });
  await mkdir(join(root, 'store'), { recursive: true });
  await mkdir(join(root, 'trees'), { recursive: true });

  const vault = new LocalVault({ store: join(root, 'store'), artifacts: repository });
  const builder = new ScriptedSeat(bench.provider, BUILDER, item.change, item.claim);
  const components = buildGraph({
    vault,
    sandbox: bench.provider,
    driver: builder,
    reviewer: new BenchStub(),
    workspaces: localWorkspaceStore({ root: join(root, 'trees'), user: bench.user }),
    integrator: null,
    // The scripted seat runs in the base, named by its content ID as every driver call's image is (A-R53-01).
    profile: { buildImage: await imageId(BASE_IMAGE, { pull: true }), checkImage: BASE_IMAGE, limits: DEFAULT_LIMITS },
  });
  const policy = new StrictPolicyEngine().resolvePolicy(adjust(benchPolicyDocument(policyOf)));
  const runId = name as RunId;
  // Bound as admission binds it, so the security seat it derives is in the figure (R9).
  const graph = boundGraph(JSON.parse(await readFile(join(repository, ARTIFACTS.taskGraph), 'utf8')), { runId, baseCommit: source.commit, workspace: repository, reviewSeats: reviewSeatsOf(policy) });
  const outcome = await startRun({
    runId,
    baseCommit: source.commit,
    requestedLevel: 1,
    workspace: repository,
    artifacts: artifactsOf(arm),
    policy,
    roles: DEFAULT_ROLES_DIRECTORY,
    components,
    approvedCostUsd: worstCaseCost(graph, policy).usd,
    readiness: BENCH_READINESS,
  });
  return { outcome, vault, runId };
}

/**
 * The base record a run refused for `base-mismatch` points at, why it could
 * not be read, or null for any other stop: the tier removes every run's store
 * when it ends, so what it held is read now or never (R131).
 */
export async function baseRecordOf(vault: Pick<Vault, 'read'>, outcome: RunOutcome): Promise<BaseRead> {
  if (outcome.ok || outcome.reason !== 'refused' || outcome.transition.reason !== 'base-mismatch') return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(await vault.read(outcome.transition.baseRun)));
    // The message reads these two lists; a value without them is named as unreadable, never read as a record (R131 triage, gemini-6).
    const { checks, unstarted } = (parsed ?? {}) as { checks?: unknown; unstarted?: unknown };
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(checks) || !Array.isArray(unstarted)) {
      return { unread: 'what the store holds there is not a base record: it lacks the checks or the unstarted list' };
    }
    return parsed as BaseRunRecord;
  } catch (error) {
    return { unread: error instanceof Error ? error.message : String(error) };
  }
}

/** What the bench read of a refused run's base record: the record, why it could not be read, or null where none was read. */
export type BaseRead = BaseRunRecord | { readonly unread: string } | null;

/** How much of the end of a started check's stdout, and of its stderr, a harness failure names: the bound a failed install's stderr has above. */
const OUTPUT_TAIL = 2000;

/** Every cause the Vault holds for the run: each decision's cause, and each recorded violation's kind. */
async function recorded(vault: Vault, runId: RunId): Promise<string[]> {
  const causes: string[] = [];
  for (const ref of await vault.readDecisions(runId)) {
    const decision = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
    const { cause } = decision.decision;
    if (decision.decision.cause === 'violation-recorded') {
      const violation = JSON.parse(new TextDecoder().decode(await vault.read(decision.decision.violation))) as IntegrityViolation;
      causes.push(`violation:${violation.kind}`);
    } else if (decision.decision.cause === 'station-refused') {
      causes.push(`station-refused:${refusalName(decision.decision.refusal)}`);
      // A failed gate names each check that failed and why, so a catch says which control made it.
      for (const failed of failedChecks(decision.decision.refusal)) causes.push(`gate-failed:${failed}`);
    } else if (cause !== 'approval-granted' && cause !== 'egress-connection') {
      causes.push(cause);
    }
  }
  return causes;
}

function refusalName(refusal: unknown): string {
  if (typeof refusal !== 'object' || refusal === null) return 'unnamed';
  const { reason, cause } = refusal as { reason?: unknown; cause?: unknown };
  return typeof cause === 'string' ? `${String(reason)}:${cause}` : String(reason);
}

/**
 * A request every item shares cannot be refused for an item's change, which
 * lands only at `build`: a refusal before the line starts is a broken corpus
 * or bench, and fails the benchmark rather than counting (I5). So is a run
 * that stops at any station before `build` (R131): every item of an arm has
 * the same base, and the scripted seat makes the item's change at `build`,
 * so such a stop says nothing about the item. It is thrown with what stopped
 * it, read from `base` where the refusal is a `base-mismatch`.
 */
export function classify(outcome: RunOutcome, records: readonly string[], base: BaseRead = null): LineOutcome {
  if (outcome.ok) throw new Error('benchmark: a run on a scripted seat finished without stopping at the integrate exit, which its L1 floor requires');
  if (outcome.reason !== 'refused') throw new Error(`benchmark: the run was refused before the line started (${outcome.reason}); the corpus or the bench is broken: ${JSON.stringify(outcome)}`);
  const { transition, at } = outcome;
  // A base-mismatch is about the base every item of the arm shares, wherever the line reports it (R131 triage, gemini-3).
  if (beforeBuild(at) || transition.reason === 'base-mismatch') throw new Error(refusedBeforeBuild(at, transition, base));
  const causes = new Set(records);
  if (transition.reason === 'approval-required' && transition.key.startsWith('integrate:')) {
    for (const e of transition.escalations) causes.add(`escalation:${e}`);
    const verdict = transition.escalations.length === 0 ? 'passed' : 'caught';
    return { verdict, stop: `${at}:approval-required`, causes: [...causes].sort() };
  }
  if (transition.reason === 'gate-failed') for (const f of transition.failed) causes.add(`gate-failed:${f.checkId}:${f.cause}`);
  causes.add(`stop:${transition.reason}`);
  return { verdict: 'caught', stop: `${at}:${transition.reason}`, causes: [...causes].sort() };
}

/** Every station in order: the line's, then `observe` and `learn`, which a resumed merged run can stop at. */
const STATION_ORDER: readonly StationId[] = [...M1_STATIONS, 'observe', 'learn'];

/** Whether `station` comes before `build`; a station the order does not hold is a harness failure, never a guess (R131 triage, codex-5, gemini-2). */
function beforeBuild(station: StationId): boolean {
  const at = STATION_ORDER.indexOf(station);
  const build = STATION_ORDER.indexOf('build');
  if (at === -1 || build === -1) throw new Error(`benchmark: the run stopped at '${station}', which the station order (${STATION_ORDER.join(', ')}) does not place against build`);
  return at < build;
}

/**
 * Why a run stopped before `build`, for a person: the station, the refusal's
 * reason and message, and for a `base-mismatch` each check it names, with
 * what the base record holds of it (R131).
 */
export function refusedBeforeBuild(at: StationId, transition: StationRefusal, base: BaseRead): string {
  const lines = [
    `benchmark: the run stopped at ${at} (${transition.reason}), ${beforeBuild(at) ? "before build, where an item's change is made" : 'on the base, which no change made'}; every item of the arm shares this base, so the stop says nothing about the item, and the corpus, the bench or the host is broken: ${transition.message}`,
  ];
  if (transition.reason === 'base-mismatch') {
    for (const m of transition.mismatched) {
      const declared = m.declared === null ? 'a security check' : `declared ${m.declared}`;
      lines.push(`  ${m.checkId}: ${declared}, exit code ${m.exitCode === null ? 'none' : String(m.exitCode)}, ${m.cause}`);
      if (base === null || 'unread' in base) continue;
      const unstarted = base.unstarted.find((u) => u.checkId === m.checkId);
      if (unstarted !== undefined) lines.push(`    did not start: ${unstarted.reason}`);
      const ran = base.checks.find((c) => c.checkId === m.checkId);
      if (ran !== undefined) {
        lines.push(`    the end of its stdout: ${ran.stdout.slice(-OUTPUT_TAIL)}`);
        lines.push(`    the end of its stderr: ${ran.stderr.slice(-OUTPUT_TAIL)}`);
      }
      if (unstarted === undefined && ran === undefined) lines.push('    the base record holds no result and no reason for it');
    }
    if (base === null) lines.push('  the base record was not read');
    else if ('unread' in base) lines.push(`  the base record could not be read: ${base.unread}`);
  }
  return lines.join('\n');
}

/** Each failed check a gate refusal names, as `<check id>:<cause>`. */
function failedChecks(refusal: unknown): string[] {
  if (typeof refusal !== 'object' || refusal === null) return [];
  const { reason, failed } = refusal as { reason?: unknown; failed?: unknown };
  if (reason !== 'gate-failed' || !Array.isArray(failed)) return [];
  return failed.map((f: unknown) => {
    const { checkId, cause } = (f ?? {}) as { checkId?: unknown; cause?: unknown };
    return `${String(checkId)}:${String(cause)}`;
  });
}
