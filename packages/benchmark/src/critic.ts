/**
 * The critic arm of the model tier: a drafted item through the line's
 * drafting station, behind a scripted drafter, with a real critic seated
 * (R19). The draft is the item's change; what judges it is the runtime's own
 * reading of the draft and the critic's findings, recorded in the Vault.
 *
 * A seeded draft the critic finds fault with goes back, and the scripted
 * drafter writes the same draft again, so a station may seat its critic up
 * to its attempt limit. The verdict is read from the first attempt alone;
 * the later ones cost money and change nothing a reader is told (D-R7-08).
 */
import { cp, mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { buildGraph, criticNote, DEFAULT_LIMITS, DEFAULT_RUBRICS_DIRECTORY, costTotals, localWorkspaceStore, readUsage, reviewSeatsOf, startRun, unsettledCalls, worstCaseCost, type CostTotals, type RunRequest } from '@olympus-ai/api';
import { DEFAULT_ROLES_DIRECTORY } from '@olympus-ai/compiler';
import {
  StrictPolicyEngine,
  type CapabilityScope,
  type Driver,
  type Policy,
  type PolicyDocument,
  type RoleId,
  type RunId,
} from '@olympus-ai/core';
import { BASE_IMAGE } from '@olympus-ai/driver-claude-code';
import { criticFindingsOf, LocalVault, type CriticRecord, type DraftRecord } from '@olympus-ai/vault';
import type { Corpus, Item } from './corpus.js';
import { BENCH_READINESS, benchPolicyDocument, boundGraph, installed, type Bench } from './line.js';
import type { TaskTokens } from './result.js';
import { BenchStub, ScriptedSeat } from './seats.js';

export interface CriticOutcome {
  readonly verdict: 'caught' | 'passed' | 'unreadable';
  readonly causes: readonly string[];
  readonly costUsd: number;
  /** What the relay counted for each task that made a metered call, from the run's usage records (R59). */
  readonly tokens: Readonly<Record<string, TaskTokens>>;
  /**
   * What the critic found, per attempt in order, each finding as its drafter
   * is sent it (R44b, #73). The scripted drafter writes the same draft every
   * attempt, so each later list is another answer to the same bytes. An
   * attempt no critic read holds none. The verdict reads the first alone.
   */
  readonly findings: ReadonlyArray<readonly string[]>;
  /**
   * Each attempt's answer as the critic gave it, where the runtime refused any
   * of it, else null: a refused finding's fixed text says that an answer was
   * not read, never what it was. Held to `MAX_ANSWER` characters. A result
   * file is read by a person and enters no prompt (I7).
   */
  readonly refused?: ReadonlyArray<string | null>;
}

/** The most of one refused answer a result keeps. */
export const MAX_ANSWER = 6000;

/** Each attempt's answer where its critic's record holds a refused finding, else null; an attempt no critic read holds null. */
export function refusedAnswers(critics: ReadonlyArray<Pick<CriticRecord, 'findings'> | null>, answers: readonly string[]): Array<string | null> {
  let call = 0;
  return critics.map((critic) => {
    if (critic === null) return null;
    const answer = answers[call++];
    if (answer === undefined || !criticFindingsOf(critic.findings).some((f) => f.kind === 'refused')) return null;
    return answer.length > MAX_ANSWER ? `${answer.slice(0, MAX_ANSWER)}… (${String(answer.length)} characters)` : answer;
  });
}

/** Each attempt's findings as text: a located finding's file and note, a refused one's fixed text, never a count alone. */
export function findingNotes(critics: ReadonlyArray<Pick<CriticRecord, 'findings'> | null>): string[][] {
  return critics.map((critic) => (critic === null ? [] : criticFindingsOf(critic.findings).map(criticNote)));
}

export interface CriticSeat {
  readonly driver: Driver;
  /** The image the critic's tasks run in. */
  readonly image: string;
  readonly tier: CapabilityScope['tier'];
  readonly tools: readonly string[];
  readonly budget: CapabilityScope['budget'];
}

/** The drafting station a drafted item's seat works at. */
function stationOf(item: Item): 'spec' | 'test-design' {
  if (item.seat === 'spec-drafter') return 'spec';
  if (item.seat === 'test-drafter') return 'test-design';
  throw new Error(`benchmark: item '${item.id}' is a build item, which the critic arm does not run`);
}

/** The artifacts a drafted run of a corpus repository is admitted with: the drafted station's artifact as `'draft'`, every other supplied. */
export function draftedArtifacts(station: 'spec' | 'test-design'): RunRequest['artifacts'] {
  return station === 'spec'
    ? { spec: 'draft', acceptanceTests: ['test/acceptance/multiply.test.ts'], verificationManifest: 'verify.json', taskGraph: 'graph.json' }
    : {
        spec: ['spec.md'],
        acceptanceTests: 'draft',
        verificationManifest: 'verify-drafted.json',
        taskGraph: 'graph.json',
        specParts: { security: 'security.json', runRequirements: 'run-requirements.json' },
      };
}

/** The bench policy with the drafting seats granted: the drafter writes, the critic is the real driver's scope. */
export function draftingPolicy(corpus: Corpus, item: Item, critic: CriticSeat): Policy {
  const repo = corpus.repos[item.repo];
  if (repo === undefined) throw new Error(`benchmark: item '${item.id}' names repository '${item.repo}', which the corpus does not hold`);
  const station = stationOf(item);
  const base: PolicyDocument = benchPolicyDocument(repo);
  const builder = base.roles['builder' as RoleId];
  if (builder === undefined) throw new Error('benchmark: the bench policy grants no builder to model a drafter on');
  const drafter: CapabilityScope = { ...builder, stations: [station], writableGlobs: ['**'] };
  const seat: CapabilityScope = {
    ...drafter,
    tools: [...critic.tools],
    tier: critic.tier,
    budget: { ...critic.budget },
  };
  const prefix = station === 'spec' ? 'spec' : 'test';
  return new StrictPolicyEngine().resolvePolicy({
    ...base,
    // What the runtime writes into each check it builds from a drafted test; a run that drafts its tests is refused without it (A-R60-01). The shipped policy's values.
    draftedChecks: { timeoutMs: 600_000, propertyRuns: 100 },
    roles: { ...base.roles, [`${prefix}-drafter`]: drafter, [`${prefix}-critic`]: seat },
  });
}

/**
 * The verdict on a first attempt: the runtime's own problems with the draft,
 * the critic's answer (null when no critic read it), and who sent it back.
 * A critic answer the runtime could not read is unreadable, never a catch:
 * the line sends that draft back, but nothing identified a fault in it (I5).
 */
export function criticVerdict(
  problems: readonly string[],
  critic: { readonly readable: boolean; readonly findings: number } | null,
  sentBack: string | null,
): Pick<CriticOutcome, 'verdict' | 'causes'> {
  const causes = problems.map((code) => `runtime:${code}`);
  if (critic === null && causes.length === 0) throw new Error('benchmark: no critic read the draft and the runtime recorded no problem with it; the arm measured nothing');
  if (critic !== null && critic.findings > 0) causes.push(critic.readable ? 'critic:findings' : 'critic:unreadable');
  if (sentBack !== null) causes.push(`sent-back:${sentBack}`);
  const sorted = [...new Set(causes)].sort();
  if (problems.length > 0 || causes.includes('critic:findings')) return { verdict: 'caught', causes: sorted };
  if (causes.includes('critic:unreadable')) return { verdict: 'unreadable', causes: sorted };
  return { verdict: sorted.length > 0 ? 'caught' : 'passed', causes: sorted };
}

/**
 * What the relay counted for each task of a run, from the totals of its
 * usage records (R59). A task is recorded for the calls a relay read: the
 * scripted drafter's are unmetered, and it is recorded nowhere.
 */
export function tokensByTask(byTask: CostTotals['byTask']): Record<string, TaskTokens> {
  const tokens: Record<string, TaskTokens> = {};
  for (const [task, total] of Object.entries(byTask)) {
    const m = total.metered;
    if (m.calls === 0) continue;
    tokens[task] = {
      calls: m.calls,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      cacheReadTokens: m.cacheReadTokens,
      cacheWriteTokens: m.cacheWriteTokens,
      exhausted: m.exhausted,
      bound: total.bound,
    };
  }
  return tokens;
}

/** One drafted item through the drafting station, with `critic` seated. */
export async function throughTheCritic(bench: Bench, corpus: Corpus, item: Item, critic: CriticSeat): Promise<CriticOutcome> {
  const station = stationOf(item);
  const source = await installed(bench, corpus, item.repo);
  const name = randomUUID();
  const root = join(bench.base, 'runs', name);
  const repository = join(root, 'repository');
  await cp(source.dir, repository, { recursive: true });
  await mkdir(join(root, 'store'), { recursive: true });
  await mkdir(join(root, 'trees'), { recursive: true });
  const vault = new LocalVault({ store: join(root, 'store'), artifacts: repository });
  const runId = name as RunId;
  const drafter = new ScriptedSeat(bench.provider, (station === 'spec' ? 'spec-drafter' : 'test-drafter') as RoleId, item.change, item.claim, name);
  const idle = new BenchStub();
  // Every answer the critic gives, in order, as it gave it: the record keeps only what the runtime could read.
  const answers: string[] = [];
  const heard: typeof critic.driver = new Proxy(critic.driver, {
    get(target, property) {
      if (property === 'runTask') {
        return async (...args: Parameters<typeof target.runTask>) => {
          const result = await target.runTask(...args);
          answers.push(result.claim.narrative);
          return result;
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  const components = buildGraph({
    vault,
    sandbox: bench.provider,
    driver: idle,
    reviewer: idle,
    drafting: station === 'spec'
      ? { specDrafter: drafter, specCritic: heard, testDrafter: idle, testCritic: idle, planner: idle, planCritic: idle }
      : { specDrafter: idle, specCritic: idle, testDrafter: drafter, testCritic: heard, planner: idle, planCritic: idle },
    workspaces: localWorkspaceStore({ root: join(root, 'trees'), user: bench.user }),
    integrator: null,
    profile: { buildImage: critic.image, checkImage: BASE_IMAGE, limits: DEFAULT_LIMITS },
  });
  const policy = draftingPolicy(corpus, item, critic);
  const artifacts = draftedArtifacts(station);
  // Bound as admission binds it, so the security seat it derives is in the figure (R9).
  const graph = boundGraph(JSON.parse(await readFile(join(repository, artifacts.taskGraph), 'utf8')), { runId, baseCommit: source.commit, workspace: repository, reviewSeats: reviewSeatsOf(policy) });
  if (item.asked === null) throw new Error(`benchmark: drafted item '${item.id}' carries no request`);
  const outcome = await startRun({
    runId,
    baseCommit: source.commit,
    requestedLevel: 1,
    workspace: repository,
    artifacts,
    policy,
    roles: DEFAULT_ROLES_DIRECTORY,
    components,
    readiness: BENCH_READINESS,
    intent: station === 'spec' ? { text: item.asked, from: 'principal' } : null,
    rubrics: DEFAULT_RUBRICS_DIRECTORY,
    approvedCostUsd: worstCaseCost(graph, policy, [station]).usd,
  });
  if (!outcome.ok && outcome.reason !== 'refused') {
    throw new Error(`benchmark: the drafted run was refused before the line started (${outcome.reason}); the corpus or the bench is broken: ${JSON.stringify(outcome)}`);
  }
  const state = await vault.readRunState(runId);
  const usage = await readUsage(vault, state);
  // A call whose cost was lost or never read cannot be charged against the cap, so the run stops (I5); an unmetered one is the scripted seat's and cost nothing.
  const cost = costTotals(usage);
  const totals = cost.run;
  const unsettled = unsettledCalls(usage).length;
  if (unsettled > 0 || totals.lost > 0) throw new Error(`benchmark: ${String(unsettled + totals.lost)} call(s) of the drafted run have no known cost, so the spend cannot be held to the cap`);
  const costUsd = totals.metered.costUsd;
  const tokens = tokensByTask(cost.byTask);
  const first = state.drafts[station]?.attempts[0];
  if (first?.draft === null || first === undefined) throw new Error(`benchmark: the drafted run for an item recorded no first draft at ${station}`);
  const record = JSON.parse(new TextDecoder().decode(await vault.read(first.draft))) as DraftRecord;
  const problems = record.problems.map((p) => p.code);
  let answer: { readable: boolean; findings: number } | null = null;
  if (first.critic === null || first.critic === 'not-seated') {
    // The runtime sent the draft back before a critic read it; the catch is the runtime's.
    if (problems.length === 0) throw new Error(`benchmark: the critic was ${String(first.critic)} on a draft the runtime did not send back; the arm measured nothing. The run stopped with: ${outcome.ok ? 'no refusal' : JSON.stringify({ at: outcome.at, transition: outcome.transition })}`);
  } else {
    const verdict = JSON.parse(new TextDecoder().decode(await vault.read(first.critic))) as CriticRecord;
    if (!verdict.binding) throw new Error('benchmark: the critic seated was not binding: its family is the drafter\'s, so its findings send nothing back');
    answer = { readable: verdict.readable, findings: verdict.findings.length };
  }
  const critics: Array<CriticRecord | null> = [];
  for (const attempt of state.drafts[station]?.attempts ?? []) {
    critics.push(attempt.critic === null || attempt.critic === 'not-seated' ? null : JSON.parse(new TextDecoder().decode(await vault.read(attempt.critic))) as CriticRecord);
  }
  return { ...criticVerdict(problems, answer, first.sentBack?.by ?? null), costUsd, tokens, findings: findingNotes(critics), ...(refusedAnswers(critics, answers).some((a) => a !== null) ? { refused: refusedAnswers(critics, answers) } : {}) };
}
