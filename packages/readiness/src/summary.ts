/**
 * A report as what to fix (R42, #142): every ceiling-bearing probe that is
 * not supported, with the level it holds the repository below, and every
 * other probe that is not supported, which holds nothing.
 *
 * Derived here, beside the derivation, from the lists it reads, so a client
 * that prints it holds no copy of them. It reads the report and adds no
 * observation: a summary grants nothing and lowers nothing (I4).
 */
import { L0_PROBES, L1_PROBES, L2_PROBES, PROBES } from './probes.js';
import type { HeldBy, ProbeId, ProbeOutcome, ReadinessReport, ScanLevel } from './types.js';

/** `missing` is a probe the report holds no result for: it derives as not supported, and is named (I5). */
export type GapOutcome = Exclude<ProbeOutcome, 'supported'> | 'missing';

export interface SummaryGap {
  readonly probe: ProbeId;
  readonly outcome: GapOutcome;
  readonly detail: string;
}

export interface CeilingGap extends SummaryGap {
  /** The level the repository cannot reach while this probe is not supported. */
  readonly holdsBelow: Exclude<ScanLevel, 0>;
}

export interface ReadinessSummary {
  readonly commit: string;
  readonly level: ScanLevel;
  readonly heldBy: HeldBy;
  /** Every ceiling-bearing probe that is not supported, in derivation order. */
  readonly gaps: readonly CeilingGap[];
  /** Every other probe that is not supported. None of them holds a ceiling. */
  readonly advisory: readonly SummaryGap[];
  readonly collectedBy: 'runtime';
}

const HOLDS_BELOW: ReadonlyMap<ProbeId, Exclude<ScanLevel, 0>> = new Map<ProbeId, Exclude<ScanLevel, 0>>([
  ...L0_PROBES.map((id): [ProbeId, 1] => [id, 1]),
  ...[...L1_PROBES, ...L2_PROBES].map((id): [ProbeId, 2] => [id, 2]),
]);

export function summarize(report: ReadinessReport): ReadinessSummary {
  const gaps: CeilingGap[] = [];
  const advisory: SummaryGap[] = [];
  for (const { id } of PROBES) {
    const mine = report.probes.filter((p) => p.probe === id);
    // As the derivation reads it: every result for the probe must pass, and none at all is a gap.
    const failing = mine.find((p) => p.outcome !== 'supported');
    if (mine.length > 0 && failing === undefined) continue;
    const gap: SummaryGap = failing === undefined
      ? { probe: id, outcome: 'missing', detail: 'the report holds no result for this probe' }
      : { probe: id, outcome: failing.outcome === 'supported' ? 'missing' : failing.outcome, detail: failing.detail };
    const holdsBelow = HOLDS_BELOW.get(id);
    if (holdsBelow === undefined) advisory.push(gap);
    else gaps.push({ ...gap, holdsBelow });
  }
  return { commit: report.commit, level: report.ceiling.level, heldBy: report.ceiling.heldBy, gaps, advisory, collectedBy: 'runtime' };
}
