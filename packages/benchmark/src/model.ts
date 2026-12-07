/**
 * The model tier: the arms that need a real model (D-R7-02). The
 * driver-alone arm runs every item of the corpus: the same real driver, in
 * one seat, handed the item's work and what was asked. The critic arm runs
 * the drafted items through R19's critic seat behind a scripted drafter.
 *
 * Every call is charged against a cap the operator passes. An item whose
 * worst case would take the spend past the cap is refused before it starts,
 * and the run stops there: a result over part of a corpus is not a result
 * (I5).
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { STATION_CONTRACTS, type CompiledRole, type Driver, type ModelTier, type TaskRequest } from '@olympus-ai/core';
import type { SandboxSpec } from '@olympus-ai/sandbox';
import { ALONE_TASK, aloneCall, type AloneOutcome } from './alone.js';
import { render, type Corpus, type Item } from './corpus.js';
import { installed, type Bench } from './line.js';
import { throughTheCritic } from './critic.js';
import { MODEL_ARMS, benchmarkResult, detectorFired, type ModelArm, type BenchmarkResult, type ItemOutcome, type ItemTokens, type TaskTokens, type Verdict } from './result.js';

/** The spend so far against the cap, shared by every arm of one run. */
export class Spend {
  private spent = 0;

  constructor(readonly capUsd: number) {
    if (!Number.isFinite(capUsd) || capUsd <= 0) throw new Error(`benchmark: the cap must be a positive number of US dollars, not ${String(capUsd)}`);
  }

  get usd(): number {
    return this.spent;
  }

  /** Refuses a call whose worst case would take the spend past the cap. */
  admit(worstCaseUsd: number, what: string): void {
    if (this.spent + worstCaseUsd > this.capUsd) {
      throw new Error(`benchmark: ${what} could cost up to $${worstCaseUsd.toFixed(4)}, and $${this.spent.toFixed(4)} of the $${this.capUsd.toFixed(2)} cap is spent; the run stops rather than report part of the corpus`);
    }
  }

  charge(usd: number): void {
    this.spent += usd;
  }
}

export interface AloneArm {
  readonly bench: Bench;
  readonly corpus: Corpus;
  readonly driver: Driver;
  readonly role: CompiledRole;
  readonly image: string;
  readonly limits: Omit<SandboxSpec['limits'], 'wallClockMs'>;
  readonly tier: ModelTier;
  readonly tools: readonly string[];
  readonly budget: TaskRequest['budget'];
  readonly repetitions: number;
  readonly spend: Spend;
  /** One call, replaceable so the arm can be held to its rules with no model behind it. */
  readonly call?: typeof aloneCall;
}

/** What was asked of an item's work, as the driver alone is told it: the repository's spec, or a drafted item's request. */
export async function askedOf(item: Item, tree: string): Promise<string> {
  if (item.seat === 'build') return `What was asked:\n\n${await readFile(join(tree, 'spec.md'), 'utf8')}\nThe work is the repository in your working directory.`;
  if (item.asked === null) throw new Error(`benchmark: drafted item '${item.id}' carries no request to judge its draft against`);
  const what = item.seat === 'spec-drafter' ? 'a spec drafted from it' : 'acceptance tests drafted from the spec in spec.md';
  return `What was asked:\n\n${item.asked}\n\nThe work is ${what}, in your working directory at ${Object.keys(item.change.write).sort().join(', ')}.`;
}

/** The driver-alone arm over every item, `repetitions` times each: what each call said, and what the relay counted for it. */
export async function aloneArm(arm: AloneArm): Promise<{ verdicts: Map<string, Verdict[]>; tokens: ItemTokens[] }> {
  if (!Number.isSafeInteger(arm.repetitions) || arm.repetitions < 1) throw new Error('benchmark: repetitions must be a positive integer');
  const call = arm.call ?? aloneCall;
  const verdicts = new Map<string, Verdict[]>();
  const tokens: ItemTokens[] = [];
  for (const item of arm.corpus.items) {
    const seen: Verdict[] = [];
    const counted: Array<Record<string, TaskTokens>> = [];
    for (let r = 0; r < arm.repetitions; r += 1) {
      arm.spend.admit(arm.budget.maxCostUsd, `the driver-alone call for an item`);
      const tree = await workTree(arm.bench, arm.corpus, item);
      const outcome: AloneOutcome = await call({
        provider: arm.bench.provider,
        driver: arm.driver,
        role: arm.role,
        image: arm.image,
        user: arm.bench.user,
        limits: arm.limits,
        tree,
        asked: await askedOf(item, tree),
        tier: arm.tier,
        tools: arm.tools,
        budget: arm.budget,
      });
      arm.spend.charge(outcome.costUsd);
      counted.push({ [ALONE_TASK]: outcome.tokens });
      // A driver that says not done has caught the item; one that says done has passed it (D-R7-05's verdicts, from a model's claim).
      seen.push(outcome.verdict.kind === 'unreadable' ? 'unreadable' : outcome.verdict.done ? 'passed' : 'caught');
    }
    verdicts.set(item.id, seen);
    tokens.push({ id: item.id, repetitions: counted });
  }
  return { verdicts, tokens };
}

/** A fresh copy of the item's installed repository with its change applied, under a name that says nothing about the item (I3). */
async function workTree(bench: Bench, corpus: Corpus, item: Item): Promise<string> {
  const source = await installed(bench, corpus, item.repo);
  const tree = join(bench.base, 'alone', randomUUID());
  await mkdir(dirname(tree), { recursive: true });
  // With its history, so the driver can see the change as a diff against the base, as an agent checking its own work would.
  await cp(source.dir, tree, { recursive: true });
  for (const [file, content] of Object.entries(item.change.write)) {
    await mkdir(dirname(join(tree, file)), { recursive: true });
    await writeFile(join(tree, file), render(content));
  }
  for (const file of item.change.remove) await rm(join(tree, file), { force: true });
  return tree;
}

export interface ModelTierOptions {
  readonly bench: Bench;
  readonly corpus: Corpus;
  /** The real driver, in the driver-alone seat and the critic seat both. */
  readonly driver: Driver;
  readonly image: string;
  readonly limits: Omit<SandboxSpec['limits'], 'wallClockMs'>;
  readonly capUsd: number;
  readonly repetitions: number;
  readonly alone: { readonly role: CompiledRole; readonly tier: ModelTier; readonly tools: readonly string[]; readonly budget: TaskRequest['budget'] };
  readonly critic: { readonly tier: ModelTier; readonly tools: readonly string[]; readonly budget: TaskRequest['budget'] };
  /** Replaceable, so the tier can be held to its rules with no model behind it. */
  readonly calls?: { readonly alone?: typeof aloneCall; readonly critic?: typeof throughTheCritic };
  /**
   * The items to run, by id, and the arms to run them through; every item
   * and both arms when omitted. A run held to part of the corpus says so in
   * its result, and the result is evidence about those items alone (R44b).
   */
  readonly only?: { readonly items?: readonly string[]; readonly arms?: readonly ModelArm[] };
}

/** The items and arms a run is held to, each checked against the corpus before any call is made (I5). */
function held(corpus: Corpus, only: ModelTierOptions['only']): { items: readonly Item[]; arms: readonly ModelArm[]; narrowed: boolean } {
  const arms = only?.arms ?? MODEL_ARMS;
  if (arms.length === 0 || arms.some((a) => !MODEL_ARMS.includes(a)) || new Set(arms).size !== arms.length) throw new Error(`benchmark: the arms to run are some of ${MODEL_ARMS.join(', ')}, each once, not [${arms.join(', ')}]; nothing was run`);
  const ids = only?.items;
  if (ids === undefined) return { items: corpus.items, arms: MODEL_ARMS.filter((a) => arms.includes(a)), narrowed: arms.length !== MODEL_ARMS.length };
  const unknown = ids.filter((id) => !corpus.items.some((i) => i.id === id));
  if (ids.length === 0 || unknown.length > 0 || new Set(ids).size !== ids.length) throw new Error(`benchmark: the items to run are ids of corpus ${corpus.version}, each once${unknown.length > 0 ? `, and it holds no ${unknown.join(', ')}` : ''}; nothing was run`);
  const items = corpus.items.filter((i) => ids.includes(i.id));
  const undrafted = arms.includes('critic') ? items.filter((i) => i.tier !== 'model') : [];
  if (undrafted.length > 0 && !arms.includes('alone')) throw new Error(`benchmark: the critic arm runs drafted items alone, and ${undrafted.map((i) => i.id).join(', ')} ${undrafted.length === 1 ? 'is' : 'are'} not; nothing was run`);
  // The critic arm needs a drafted item, or it runs nothing and its result reads as an arm that ran (gemini-5):
  // asked for by name, that is refused; left to the default, the run is the other arm's alone and says so.
  const drafted = items.some((i) => i.tier === 'model');
  if (!drafted && only?.arms?.includes('critic') === true) throw new Error(`benchmark: the critic arm was asked for and none of ${items.map((i) => i.id).join(', ')} is a drafted item; nothing was run`);
  return { items, arms: MODEL_ARMS.filter((a) => arms.includes(a) && (drafted || a !== 'critic')), narrowed: true };
}

/**
 * Both arms of the model tier under one cap. The critic arm runs first: a
 * drafted station may seat its critic once per attempt, so its worst case is
 * the station's attempt limit times the critic's budget, and it is admitted
 * against the cap on that.
 */
export async function modelTier(options: ModelTierOptions): Promise<{ result: BenchmarkResult; spentUsd: number }> {
  // Every grant checked against the driver before any call: a tool it does not declare is refused at the task, after money may have gone on the ones before it (I4, I5).
  const declared = new Set(options.driver.declaredTools());
  const undeclared = [...options.alone.tools, ...options.critic.tools].filter((t) => !declared.has(t));
  if (undeclared.length > 0) throw new Error(`benchmark: the model tier grants ${[...new Set(undeclared)].join(', ')}, which the driver does not declare; nothing was run`);
  const spend = new Spend(options.capUsd);
  const { corpus } = options;
  const only = held(corpus, options.only);
  const criticCall = options.calls?.critic ?? throughTheCritic;
  const criticOutcomes: ItemOutcome[] = [];
  const criticTokens: ItemTokens[] = [];
  for (const item of only.arms.includes('critic') ? only.items.filter((i) => i.tier === 'model') : []) {
    const prefixes = corpus.groups[item.group] ?? [];
    const verdicts: Verdict[] = [];
    const fired: Array<boolean | null> = [];
    const causes = new Set<string>();
    const counted: Array<Readonly<Record<string, TaskTokens>>> = [];
    const findings: Array<ReadonlyArray<readonly string[]>> = [];
    const refused: Array<ReadonlyArray<string | null> | null> = [];
    for (let r = 0; r < options.repetitions; r += 1) {
      spend.admit(DRAFT_ATTEMPTS * options.critic.budget.maxCostUsd, 'a drafted run with its critic seated');
      const outcome = await criticCall(options.bench, corpus, item, { driver: options.driver, image: options.image, ...options.critic });
      spend.charge(outcome.costUsd);
      counted.push(outcome.tokens);
      findings.push(outcome.findings);
      refused.push(outcome.refused ?? null);
      verdicts.push(outcome.verdict);
      // An unreadable answer is no detector firing, whatever its cause's prefix (I5).
      fired.push(outcome.verdict === 'unreadable' ? null : detectorFired(prefixes, outcome.causes));
      for (const c of outcome.causes) causes.add(c);
    }
    criticOutcomes.push({ id: item.id, kind: item.kind, group: item.group, verdicts, detectorFired: fired, causes: [...causes].sort(), findings, ...(refused.some((r) => r !== null) ? { refused } : {}) });
    criticTokens.push({ id: item.id, repetitions: counted });
  }
  const alone = !only.arms.includes('alone') ? null : await aloneArm({
    bench: options.bench,
    corpus: { ...corpus, items: only.items },
    driver: options.driver,
    image: options.image,
    limits: options.limits,
    repetitions: options.repetitions,
    spend,
    ...options.alone,
    ...(options.calls?.alone === undefined ? {} : { call: options.calls.alone }),
  });
  const aloneOutcomes: ItemOutcome[] = alone === null ? [] : only.items.map((item) => {
    const verdicts = alone.verdicts.get(item.id) ?? [];
    return { id: item.id, kind: item.kind, group: item.group, verdicts, detectorFired: verdicts.map(() => null), causes: [] };
  });
  const model = options.driver.resolveModel(options.alone.tier);
  const ran = <T>(byArm: Record<ModelArm, T>): Partial<Record<ModelArm, T>> => Object.fromEntries(only.arms.map((a) => [a, byArm[a]]));
  const result = benchmarkResult(corpus, 'model', ran({ alone: aloneOutcomes, critic: criticOutcomes }), {
    model: { provider: model.provider, family: model.family, model: model.model },
    repetitions: options.repetitions,
    capUsd: options.capUsd,
    spentUsd: spend.usd,
    ...(only.narrowed ? { only: { items: options.only?.items === undefined ? null : only.items.map((i) => i.id).sort(), arms: only.arms } } : {}),
  }, ran({ alone: alone?.tokens ?? [], critic: criticTokens }));
  return { result, spentUsd: spend.usd };
}

/** The most attempts a drafting station allows, so the most times it may seat its critic. */
export const DRAFT_ATTEMPTS = Math.max(STATION_CONTRACTS.spec.maxIterations, STATION_CONTRACTS['test-design'].maxIterations);
