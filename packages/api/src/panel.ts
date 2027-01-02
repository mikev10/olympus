/**
 * The review panel (R31): which driver fills each seat, what admission
 * refuses before a base is taken, and the record the runtime combines the
 * seats' findings into. No model is called here. The policy names each
 * seat's family and the host names its driver (D-R31-01); the record is
 * built from records the runtime wrote, and adds and drops nothing (I2).
 */
import {
  panelSeatId, panelSeatOf, StrictPolicyEngine, STATION_CONTRACTS, tierFor, tierRank,
  type Driver, type ModelFamily, type ModelTier, type Policy, type ReviewSeat, type RoleId, type RunId, type RunState, type StationContractTable, type Task, type TaskId, type VaultRef,
} from '@olympus-ai/core';
import type { FindingRef, PanelEntry, PanelRefusedFinding, PanelSeat, ReviewFindingsRecord, ReviewPanelRecord, Vault } from '@olympus-ai/vault';
import type { ComponentGraph, RunOutcome } from './run.js';
import { classTiers } from './review-depth.js';

const engine = new StrictPolicyEngine();

/** The driver that fills seat `seat` (from 1) of a review panel: `reviewer` for seat one, a panel driver after. */
export function panelDriver(components: Pick<ComponentGraph, 'reviewer' | 'panel'>, seat: number): Driver | undefined {
  if (seat === 1) return components.reviewer;
  return (components.panel ?? [])[seat - 2];
}

/**
 * The driver a review-station task runs on: the security seat's and seat
 * one's is `reviewer`, a later seat's its panel driver. Undefined only for a
 * later seat the components hold no driver for, which admission refuses.
 */
export function reviewDriverOf(components: Pick<ComponentGraph, 'reviewer' | 'panel'>, task: Pick<Task, 'id' | 'station'>): Driver | undefined {
  const seat = panelSeatOf(task);
  return seat === null ? components.reviewer : panelDriver(components, seat.seat);
}

/** The seat a review-station task fills and the family the policy names for it, or null where the policy names no panel or the task is the security seat. */
export function seatFamilyOf(policy: Pick<Policy, 'reviewPanel'>, task: Pick<Task, 'id' | 'station'>): { readonly seat: number; readonly family: ModelFamily } | null {
  const seat = panelSeatOf(task);
  if (seat === null || policy.reviewPanel === null) return null;
  const family = policy.reviewPanel.families[seat.seat - 1];
  // `parseGraph` derives no seat past the policy's count, so a seat with no family is not one this policy seats.
  if (family === undefined) throw new Error(`panel: task ${task.id} fills seat ${String(seat.seat)}, and the policy names ${String(policy.reviewPanel.families.length)}`);
  return { seat: seat.seat, family };
}

type PolicyRefused = Extract<RunOutcome, { reason: 'policy-refused' }>;

function refused(role: RoleId | null, detail: string): PolicyRefused {
  return { ok: false, reason: 'policy-refused', station: 'review', role, refusal: { ok: false, reason: 'capability-missing', detail } };
}

/**
 * Whether the panel the policy names can be filled as named, checked at
 * admission before a base is taken or a model is paid for (R31, I5). For
 * each role the run seats at `review`, each seat is held against the driver
 * the host named for it, at the model that driver resolves the role's
 * starting tier to: a seat with no driver, a driver whose family is not the
 * seat's, and two seats that are one reviewer (one driver at one model, the
 * role being every seat's) are each refused, naming the seat. A contract that
 * requires a panel refuses a policy that names none. A host that names more
 * seats than the policy is not refused.
 */
export function panelRefusal(
  policy: Policy, components: Pick<ComponentGraph, 'reviewer' | 'panel'>, reviewRoles: readonly RoleId[], contracts: StationContractTable = STATION_CONTRACTS,
  ran: readonly ReviewSeat[] = [],
): PolicyRefused | undefined {
  const panel = policy.reviewPanel;
  if (panel === null) {
    if (contracts.review.exitGate.requiresPanel) {
      return refused(null, 'the review contract requires a review panel, and the policy names none: set reviewPanel.families, one model family for each seat');
    }
    // One reviewer: its driver resolves each tier a risk class can raise a review task to, or the class is refused here (R73, I5).
    for (const role of reviewRoles) {
      for (const { name, tier } of raisedTiers(policy, role)) {
        const why = resolution(components.reviewer, tier);
        if (why !== undefined) return refused(role, `risk class '${name}' raises role ${role} at review to the tier ${tier}, and the reviewer's driver ${components.reviewer.id} cannot resolve it: ${why}`);
      }
    }
    return undefined;
  }
  for (const role of reviewRoles) {
    const start = startingTier(policy, role);
    // The role's starting tier, then each tier a risk class can raise it to, each held as the starting tier is (R73, I5).
    for (const at of [{ name: null, tier: start }, ...raisedTiers(policy, role)]) {
      const tier = at.tier;
      const by = at.name === null ? '' : `risk class '${at.name}' raises role ${role} at review to the tier ${tier}, and `;
      const seen = new Map<string, number>();
      for (const [i, family] of panel.families.entries()) {
        const seat = i + 1;
        const name = seat === 1 ? 'reviewer' : `reviewer${String(seat)}`;
        const driver = panelDriver(components, seat);
        if (driver === undefined) return refused(role, `review panel seat ${String(seat)} has no driver: the policy names ${String(panel.families.length)} seats, and the host names no driver for the seat '${name}'`);
        const why = resolution(driver, tier);
        if (why !== undefined) return refused(role, `${by}review panel seat ${String(seat)}'s driver ${driver.id} cannot resolve the tier ${tier}: ${why}`);
        const model = driver.resolveModel(tier);
        if (model.family !== family) {
          return refused(role, `${by}review panel seat ${String(seat)} is named for the family '${family}', and the host's '${name}' driver ${driver.id} resolves role ${role} to ${model.model} of the family '${model.family}'`);
        }
        const key = JSON.stringify([driver.provenanceId(), model.provider, model.family, model.model, model.version]);
        const earlier = seen.get(key);
        if (earlier !== undefined) {
          return refused(role, `${by}review panel seats ${String(earlier)} and ${String(seat)} are one reviewer: the same driver ${driver.id} at the same model ${model.model}, under the same role; a panel's seats are distinct reviewers`);
        }
        seen.set(key, seat);
      }
    }
  }
  // On a resume, a seat that ran before the stop is the reviewer its record names, whatever the host names now: a seat
  // still to run on that same reviewer would be one reviewer twice (codex-6).
  for (const done of ran) {
    const at = done.kind === 'review' ? panelSeatOf({ id: done.task, station: 'review' }) : null;
    if (at === null || at.seat > panel.families.length) continue;
    const was = JSON.stringify([done.reviewer.driver, done.reviewer.model.provider, done.reviewer.model.family, done.reviewer.model.model, done.reviewer.model.version]);
    for (const role of reviewRoles) {
      // At the starting tier and at each tier a class can raise a seat to, as above: the seat that ran may have run raised (R73, gemini-1).
      const tiers = [startingTier(policy, role), ...raisedTiers(policy, role).map((raised) => raised.tier)];
      for (let seat = 1; seat <= panel.families.length; seat += 1) {
        const task = seat === 1 ? at.review : panelSeatId(at.review, seat);
        if (seat === at.seat || ran.some((r) => r.kind === 'review' && r.task === task)) continue;
        const driver = panelDriver(components, seat);
        if (driver === undefined) continue;
        const model = tiers.map((tier) => driver.resolveModel(tier)).find((m) => JSON.stringify([driver.provenanceId(), m.provider, m.family, m.model, m.version]) === was);
        if (model !== undefined) {
          return refused(role, `review panel seats ${String(Math.min(at.seat, seat))} and ${String(Math.max(at.seat, seat))} are one reviewer: seat ${String(at.seat)} of ${at.review} ran on ${driver.id} at ${model.model} before the stop, and the host names that reviewer for seat ${String(seat)}; a panel's seats are distinct reviewers`);
        }
      }
    }
  }
  return undefined;
}

/**
 * Whether every seat at `review` the host would fill is of a family the
 * policy's `reviewFamilies` allows, checked at admission before a base is
 * taken or a model is paid for, and on a resume where the panel's check is
 * (A-R101-02, I5). For each role the run seats at `review`, at its starting
 * tier and at each tier a risk class can raise it to, the `reviewer` driver,
 * which fills seat one and the security seat, and the driver of each later
 * seat the policy's panel names, are asked for their model. A model whose
 * declared family the list does not hold refuses the run, naming the seat
 * as the host names it, the driver, the model, its family and the list; a
 * seat with no driver, or a driver that cannot resolve the tier, is refused
 * too, so this holds every seat it binds without resting on `panelRefusal`.
 * The family is the one the driver declares, never read from its id or its
 * model's name (I6). With no list it refuses nothing, and it never selects
 * a driver. An escalation's tiers are held where the seat runs.
 */
export function reviewFamiliesRefusal(
  policy: Policy, components: Pick<ComponentGraph, 'reviewer' | 'panel'>, reviewRoles: readonly RoleId[],
): PolicyRefused | undefined {
  const allowed = policy.reviewFamilies;
  if (allowed === null) return undefined;
  const seats = policy.reviewPanel === null ? 1 : policy.reviewPanel.families.length;
  const list = allowed.map((f) => `'${f}'`).join(', ');
  for (const role of reviewRoles) {
    for (const at of [{ name: null, tier: startingTier(policy, role) }, ...raisedTiers(policy, role)]) {
      const by = at.name === null ? '' : `risk class '${at.name}' raises role ${role} at review to the tier ${at.tier}, and `;
      for (let seat = 1; seat <= seats; seat += 1) {
        const name = seat === 1 ? 'reviewer' : `reviewer${String(seat)}`;
        const driver = panelDriver(components, seat);
        if (driver === undefined) return refused(role, `reviewFamilies allows ${list}, and the host names no driver for the seat '${name}'`);
        const why = resolution(driver, at.tier);
        if (why !== undefined) return refused(role, `${by}the host's '${name}' driver ${driver.id} cannot resolve the tier ${at.tier}: ${why}`);
        const model = driver.resolveModel(at.tier);
        if (!allowed.includes(model.family)) {
          const seated = seat === 1 ? `'${name}' driver, which fills seat one and the security seat,` : `'${name}' driver`;
          return refused(role, `${by}the host's ${seated} ${driver.id} resolves role ${role} to ${model.model} of the family '${model.family}', and reviewFamilies allows ${list}`);
        }
      }
    }
  }
  return undefined;
}

/** The tier role `role` starts at at `review`, before any escalation or class. */
function startingTier(policy: Policy, role: RoleId): ModelTier {
  const resolved = engine.resolveCapabilities(role, 'review', policy);
  // `policyRefusal` resolved every role the run seats at review before this is asked.
  if (!resolved.ok) throw new Error(`panel: role ${role} has no scope at review: ${resolved.detail}`);
  return tierFor(resolved.scope, 'review', { iterations: 0, retries: 0, starts: 0, conflicts: [] });
}

/** Each risk class that would raise role `role` above its starting tier at `review`, with the tier it raises it to (R73). */
function raisedTiers(policy: Policy, role: RoleId): Array<{ readonly name: string; readonly tier: ModelTier }> {
  const start = startingTier(policy, role);
  return classTiers(policy).filter(({ tier }) => tierRank(tier) > tierRank(start));
}

/** Why `driver` cannot resolve `tier`, or undefined where it can: a driver refuses a tier it has no model for by throwing. */
function resolution(driver: Driver, tier: ModelTier): string | undefined {
  try {
    driver.resolveModel(tier);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Every review task of a graph the policy's panel seats: each one the graph named, not a derived seat. */
export function panelledReviews(policy: Pick<Policy, 'reviewPanel'>, tasks: ReadonlyArray<Pick<Task, 'id' | 'station'>>): TaskId[] {
  if (policy.reviewPanel === null) return [];
  return tasks.filter((t) => panelSeatOf(t)?.seat === 1).map((t) => t.id);
}

/**
 * The panel record for review task `review`, combined from each seat's
 * findings record: the one beside the result run state committed for the
 * seat (R28). Null where a seat has none, which leaves the panel unwritten
 * and the exit refused. Each distinct category, path and line is one entry
 * linking every located seat finding that named it; every refused finding is
 * listed with its cause. Nothing is ranked, merged across lines, or dropped.
 */
export async function combinePanel(vault: Vault, runId: RunId, review: TaskId, seats: number, results: RunState['results']): Promise<ReviewPanelRecord | null> {
  const tasks = Array.from({ length: seats }, (_, i) => (i === 0 ? review : panelSeatId(review, i + 1)));
  const read: Array<{ ref: VaultRef; record: ReviewFindingsRecord }> = [];
  for (const ref of await vault.readReviewFindings(runId)) {
    read.push({ ref, record: JSON.parse(new TextDecoder().decode(await vault.read(ref))) as ReviewFindingsRecord });
  }
  const panelSeats: PanelSeat[] = [];
  const entries = new Map<string, PanelEntry & { links: FindingRef[] }>();
  const refusedFindings: PanelRefusedFinding[] = [];
  for (const task of tasks) {
    const committed = Object.hasOwn(results, task) ? results[task] : undefined;
    const found = committed === undefined ? undefined : read.find(({ record }) => record.taskId === task && record.seat === 'review' && record.result.hash === committed.hash);
    if (found === undefined) return null;
    panelSeats.push({ task, findings: found.ref, readable: found.record.readable });
    found.record.findings.forEach((f, index) => {
      const finding: FindingRef = { source: { kind: 'review', record: found.ref }, index };
      if (f.kind === 'refused') {
        refusedFindings.push({ finding, cause: f.cause });
        return;
      }
      const place = JSON.stringify([f.category, f.path, f.line]);
      const entry = entries.get(place) ?? { category: f.category, path: f.path, line: f.line, links: [] };
      entry.links.push(finding);
      entries.set(place, entry);
    });
  }
  return { runId, taskId: review, seats: panelSeats, entries: [...entries.values()], refused: refusedFindings, collectedBy: 'runtime' };
}

/**
 * Each review task the policy's panel seats whose panel record is neither
 * held nor combinable from its seats' findings records: what the exit from
 * `review` waits for. It reads and writes nothing, so a reader of a run's
 * standing asks what the line would, and they agree (codex-5, gemini-5).
 */
export async function panelsUncombined(vault: Vault, runId: RunId, policy: Pick<Policy, 'reviewPanel'>, tasks: ReadonlyArray<Pick<Task, 'id' | 'station'>>, results: RunState['results'], seats: number): Promise<TaskId[]> {
  const missing: TaskId[] = [];
  // One seat called for is one reviewer, and no panel record is combined for it, as the line combines none (R73, D-R73-09).
  if (seats < 2) return missing;
  for (const review of panelledReviews(policy, tasks)) {
    if ((await vault.readReviewPanel(runId, review)) !== null) continue;
    // The seats the classification of the accepted diff called for, as the line combines them (R73).
    if ((await combinePanel(vault, runId, review, seats, results)) === null) missing.push(review);
  }
  return missing;
}
