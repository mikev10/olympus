/**
 * Review depth by risk class (R73). A policy names classes of paths, and a
 * class fixes the least review a change touching it gets: a floor under the
 * review seats' tier, how many of the panel's seats review it, and whether
 * a person approves the `review` exit. Which classes a change touches is
 * read from the paths of the accepted diff and from nothing else, so no
 * model has a say in how hard its change is judged (I2). The strictest of
 * the touched classes applies on each of the three, and none can go below
 * the policy's default (I5).
 */
import picomatch from 'picomatch';
import { tierRank, type ModelTier, type Policy } from '@olympus-ai/core';

/** What the classification of one accepted diff says. */
export interface ReviewDepth {
  /** The classes the diff touches, by name, in name order, each with how many of the diff's paths it matched. */
  readonly classes: ReadonlyArray<{ readonly name: string; readonly matched: number }>;
  /** The highest tier a touched class sets, or null where none sets one: a floor under each review task's tier. */
  readonly tier: ModelTier | null;
  /** How many of the panel's seats review the change: the default, or more where a touched class asks; 1 with no panel. */
  readonly seats: number;
  /** `human-required` where a touched class says so, else null. */
  readonly approval: 'human-required' | null;
  /** The touched classes that require a person, by name: what the `review` exit names as the reason it waits. */
  readonly approvalClasses: readonly string[];
}

/** The panel's default seat count: every seat where the policy sets none, one reviewer with no panel. */
export function defaultSeats(policy: Pick<Policy, 'reviewPanel'>): number {
  return policy.reviewPanel === null ? 1 : policy.reviewPanel.seats;
}

/**
 * Classifies the paths of an accepted diff under the policy's risk classes
 * (A-R73-02). A class is touched when any path matches any of its globs, a
 * removed path as much as an added one, matched as protected paths are
 * (`{ dot: true }`). A rename is the two paths the diff names for it. The
 * inputs are the policy and the paths: a task's claim, a result, a finding,
 * a role and a model's name are not parameters, so none can move the depth.
 */
export function classifyReview(policy: Pick<Policy, 'riskClasses' | 'reviewPanel'>, paths: readonly string[]): ReviewDepth {
  const classes: Array<{ name: string; matched: number }> = [];
  let tier: ModelTier | null = null;
  let seats = defaultSeats(policy);
  const approvalClasses: string[] = [];
  for (const name of Object.keys(policy.riskClasses).sort()) {
    const cls = policy.riskClasses[name];
    // Keys of the policy's own map, read back by name.
    if (cls === undefined) continue;
    const isMatch = picomatch([...cls.paths], { dot: true });
    const matched = paths.filter((path) => isMatch(path)).length;
    if (matched === 0) continue;
    classes.push({ name, matched });
    if (cls.reviewTier !== undefined && (tier === null || tierRank(cls.reviewTier) > tierRank(tier))) tier = cls.reviewTier;
    // Validation holds a class's seats to the panel's families; the bound is held here too, so no count past it is ever asked for.
    if (cls.reviewSeats !== undefined && policy.reviewPanel !== null) seats = Math.max(seats, Math.min(cls.reviewSeats, policy.reviewPanel.families.length));
    if (cls.approval === 'human-required') approvalClasses.push(name);
  }
  return { classes, tier, seats, approval: approvalClasses.length > 0 ? 'human-required' : null, approvalClasses };
}

/** Each class that sets a tier, in name order, with its tier: what admission holds every seat to (A-R73-02). */
export function classTiers(policy: Pick<Policy, 'riskClasses'>): Array<{ readonly name: string; readonly tier: ModelTier }> {
  return Object.keys(policy.riskClasses).sort().flatMap((name) => {
    const tier = policy.riskClasses[name]?.reviewTier;
    return tier === undefined ? [] : [{ name, tier }];
  });
}
