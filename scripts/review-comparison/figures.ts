import type { Finding, UnitFindings } from './findings.ts';
import { seededRandom } from './population.ts';

/**
 * The figures, computed from the table of findings and nothing else (R99,
 * "The figures"). Every share carries its two counts and a 95% interval made
 * by resampling units, not findings, since the findings of one bundle are not
 * independent. Each figure is given twice: with "holds in part" counted as
 * holding, and with those rows left out.
 */

export interface Share {
  readonly numerator: number;
  readonly denominator: number;
  /** Null where the denominator is 0. */
  readonly share: number | null;
  /** The 2.5th and 97.5th percentiles over the resamples whose denominator was not 0. */
  readonly interval: readonly [number, number] | null;
  /** Resamples whose denominator was not 0. */
  readonly resamples: number;
}

interface Part {
  readonly num: number;
  readonly den: number;
}

export type Variant = 'in-part-holds' | 'in-part-left-out';

export interface FigureOptions {
  readonly seed: string;
  readonly resamples: number;
  readonly runs: number;
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** A pooled share over units, with its interval from resampling units with replacement. */
export function pooledShare(parts: readonly Part[], seed: string, resamples: number): Share {
  const numerator = parts.reduce((sum, part) => sum + part.num, 0);
  const denominator = parts.reduce((sum, part) => sum + part.den, 0);
  const random = seededRandom(seed);
  const shares: number[] = [];
  if (parts.length > 0) {
    for (let i = 0; i < resamples; i += 1) {
      let num = 0;
      let den = 0;
      for (let draws = parts.length; draws > 0; draws -= 1) {
        const part = parts[Math.floor(random() * parts.length)];
        if (part === undefined) throw new Error('unreachable: the index is inside the parts');
        num += part.num;
        den += part.den;
      }
      if (den > 0) shares.push(num / den);
    }
  }
  shares.sort((a, b) => a - b);
  const at = (q: number): number => shares[Math.min(shares.length - 1, Math.floor(q * shares.length))] ?? 0;
  return {
    numerator,
    denominator,
    share: denominator === 0 ? null : round(numerator / denominator),
    interval: shares.length === 0 ? null : [round(at(0.025)), round(at(0.975))],
    resamples: shares.length,
  };
}

export function reviewers(runs: number): readonly string[] {
  return ['codex', 'gemini', ...Array.from({ length: runs }, (_, i) => `run${String(i + 1)}`)];
}

function raisedBy(finding: Finding, reviewer: string): boolean {
  if (reviewer === 'codex') return finding.codex;
  if (reviewer === 'gemini') return finding.gemini;
  return finding.runs.includes(Number(reviewer.slice(3)));
}

/** Whether a reviewer was there for a unit: the two existing ones always, a run where its triage exists. */
function present(unit: UnitFindings, reviewer: string): boolean {
  return reviewer === 'codex' || reviewer === 'gemini' || unit.runRows[reviewer.slice(3)] !== undefined;
}

function view(unit: UnitFindings, variant: Variant): { readonly findings: readonly Finding[]; readonly holds: (finding: Finding) => boolean } {
  const findings = variant === 'in-part-holds' ? unit.findings : unit.findings.filter((finding) => finding.verdict !== 'holds-in-part');
  return { findings, holds: (finding) => finding.verdict === 'holds' || finding.verdict === 'holds-in-part' };
}

export interface Figures {
  readonly variant: Variant;
  readonly units: number;
  /** 1: of the findings already known to hold, how many each run raised, and how many any run raised. */
  readonly knownHeldRaised: Readonly<Record<string, Share>>;
  /** 2: new findings each run raised that hold. */
  readonly newHolding: Readonly<Record<string, number>>;
  /** 3: of each run's findings, how many do not hold. */
  readonly notHolding: Readonly<Record<string, Share>>;
  /** 4: for each ordered pair "a>b", the share of a's findings that hold which b also raised. */
  readonly overlap: Readonly<Record<string, Share>>;
  /** 5: the same share between two runs of the new reviewer. */
  readonly selfOverlap: Readonly<Record<string, Share>>;
  /** 6: findings that hold which only one reviewer raised; the new reviewer by its first run. */
  readonly onlyOne: Readonly<Record<string, number>>;
}

export function computeFigures(units: readonly UnitFindings[], options: FigureOptions, variant: Variant): Figures {
  const runNames = reviewers(options.runs).slice(2);
  let label = 0;
  const share = (parts: readonly Part[]): Share => {
    label += 1;
    return pooledShare(parts, `${options.seed}:figures:${variant}:${String(label)}`, options.resamples);
  };

  const knownHeldRaised: Record<string, Share> = {};
  for (const reviewer of [...runNames, 'any-run']) {
    knownHeldRaised[reviewer] = share(
      units
        .filter((unit) => reviewer === 'any-run' || present(unit, reviewer))
        .map((unit) => {
          const v = view(unit, variant);
          const known = v.findings.filter((finding) => (finding.codex || finding.gemini) && v.holds(finding));
          const raised = known.filter((finding) => (reviewer === 'any-run' ? finding.runs.length > 0 : raisedBy(finding, reviewer)));
          return { num: raised.length, den: known.length };
        }),
    );
  }

  const newHolding: Record<string, number> = {};
  const notHolding: Record<string, Share> = {};
  for (const reviewer of runNames) {
    newHolding[reviewer] = units.reduce((sum, unit) => {
      const v = view(unit, variant);
      return sum + v.findings.filter((finding) => !finding.codex && !finding.gemini && v.holds(finding) && raisedBy(finding, reviewer)).length;
    }, 0);
    notHolding[reviewer] = share(
      units
        .filter((unit) => present(unit, reviewer))
        .map((unit) => {
          const rows = (unit.runRows[reviewer.slice(3)] ?? []).filter((row) => variant === 'in-part-holds' || row.verdict !== 'holds-in-part');
          return { num: rows.filter((row) => row.verdict === 'does-not-hold').length, den: rows.length };
        }),
    );
  }

  const overlap: Record<string, Share> = {};
  const selfOverlap: Record<string, Share> = {};
  const all = reviewers(options.runs);
  for (const a of all) {
    for (const b of all) {
      if (a === b) continue;
      const result = share(
        units
          .filter((unit) => present(unit, a) && present(unit, b))
          .map((unit) => {
            const v = view(unit, variant);
            const held = v.findings.filter((finding) => v.holds(finding) && raisedBy(finding, a));
            return { num: held.filter((finding) => raisedBy(finding, b)).length, den: held.length };
          }),
      );
      if (a.startsWith('run') && b.startsWith('run')) selfOverlap[`${a}>${b}`] = result;
      else overlap[`${a}>${b}`] = result;
    }
  }

  const onlyOne: Record<string, number> = { codex: 0, gemini: 0, run1: 0 };
  for (const unit of units) {
    if (!present(unit, 'run1')) continue;
    const v = view(unit, variant);
    for (const finding of v.findings.filter(v.holds)) {
      const by = ['codex', 'gemini', 'run1'].filter((reviewer) => raisedBy(finding, reviewer));
      const only = by[0];
      if (by.length === 1 && only !== undefined) onlyOne[only] = (onlyOne[only] ?? 0) + 1;
    }
  }

  return { variant, units: units.length, knownHeldRaised, newHolding, notHolding, overlap, selfOverlap, onlyOne };
}

export function figuresJson(units: readonly UnitFindings[], options: FigureOptions): string {
  const figures = (['in-part-holds', 'in-part-left-out'] as const).map((variant) => computeFigures(units, options, variant));
  return `${JSON.stringify({ seed: options.seed, resamples: options.resamples, runs: options.runs, figures }, null, 2)}\n`;
}
