/**
 * The three counts of R124, as a function of the records. Nothing here reads
 * git, GitHub or the disk, so a rerun on the same records gives the same
 * result, and a rerun on a later `v2` changes only what the later records add.
 */
import { escapesOf, revertsOf, runClass, unattributed, unplacedReverts, type Escape, type RunClass } from './escapes.ts';
import type { CommentClass, EscapeCheck, Reread, ReversalClass } from './judgments.ts';
import type { BlamedLine, Inputs } from './records.ts';
import { picked, RATES, SALT } from './sample.ts';

export interface UnitRow {
  readonly id: string;
  readonly commit: string;
  readonly mergedAt: string;
  readonly escapes: readonly Escape[];
  readonly notClassed: readonly number[];
  readonly run: RunClass;
  readonly reverts: readonly string[];
}

export interface RejectedFinding {
  readonly key: string;
  readonly file: string;
  readonly unit: string | null;
  readonly line: number;
  readonly finding: string;
  readonly whole: boolean;
}

export interface CommentRow {
  readonly id: number;
  readonly issue: number;
  readonly createdAt: string;
  readonly firstLine: string;
  readonly judged: CommentClass | null;
}

export interface Result {
  readonly head: string;
  readonly cutoff: string;
  readonly units: readonly UnitRow[];
  /** Escape attributions in the person's sample, keyed `<unit>#<issue>`. */
  readonly escapeSample: readonly string[];
  /** Commits whose subject starts `Revert` that revert no unit read. */
  readonly unplacedReverts: readonly string[];
  /** Lines an issue cites that could not be blamed, so tie it to no unit. */
  readonly unblamed: readonly BlamedLine[];
  /** Issues labelled `bug`, opened after a merge, that the rule ties to no unit. */
  readonly unattributed: readonly number[];
  readonly escapeChecks: ReadonlyArray<{ readonly key: string; readonly check: EscapeCheck | null }>;
  readonly rejected: {
    readonly files: number;
    readonly unread: ReadonlyArray<{ readonly file: string; readonly line: number; readonly reason: string }>;
    readonly rows: number;
    readonly findings: readonly RejectedFinding[];
    readonly sample: readonly string[];
    readonly rereads: ReadonlyArray<{ readonly key: string } & Reread>;
    /** Read again, but not in the sample, so in no figure. */
    /** Rejected findings in a record that names no merged unit, so no squash commit to draw them on. */
    readonly undrawn: readonly string[];
    readonly offSample: readonly string[];
    /** In the sample, but read against a commit that is not the unit's squash commit, so in no figure. */
    readonly wrongCommit: readonly string[];
  };
  /** What a merged unit should have left and did not, or a record that was not read (codex-5, gemini-7). */
  readonly records: {
    readonly noTriage: readonly string[];
    readonly noDecisions: readonly string[];
    readonly unlisted: readonly string[];
    readonly strays: readonly string[];
  };
  readonly asked: {
    readonly comments: {
      readonly rows: readonly CommentRow[];
      readonly judged: number;
      readonly unjudged: readonly number[];
      readonly questions: number;
      readonly asRecommended: number;
      readonly otherwise: number;
      readonly noAnswer: number;
    };
    readonly decisions: {
      readonly units: number;
      readonly entries: number;
      /** Entries in the records of units merged after the cutoff. */
      readonly entriesAfterCutoff: number;
    };
    readonly reversals: {
      readonly candidates: ReadonlyArray<{ readonly key: string; readonly file: string; readonly line: number; readonly text: string; readonly judged: ReversalClass | null }>;
      readonly unjudged: readonly string[];
      readonly atGate: number;
      /** Of those, the ones in the record of a unit merged after the cutoff: a decision made without asking, reversed at the gate. */
      readonly atGateAfterCutoff: number;
      readonly elsewhere: number;
      readonly bySession: number;
      readonly notReversals: number;
      /** Paragraphs that record a reversal another paragraph records, so in no figure above. */
      readonly repeats: number;
      /** Reversals at the gate in a record that names no unit, so in no unit's figure. */
      readonly notPlaced: readonly string[];
    };
  };
  /** A judgment whose key names no record the script read. */
  readonly orphans: readonly string[];
}

const ms = (iso: string): number => Date.parse(iso);

/** The unit whose record a candidate line is in: `docs/decisions/<id>.md` or `docs/reviews/<date>-<id>-...-triage.md`. */
export function candidateUnit(file: string): string | null {
  return /^docs\/decisions\/([A-Z][0-9]+[a-z]?)\.md$/.exec(file)?.[1]
    ?? /^docs\/reviews\/\d{4}-\d{2}-\d{2}-([A-Z][0-9]+[a-z]?)-.*-triage\.md$/.exec(file)?.[1]
    ?? null;
}

export function count(inputs: Inputs): Result {
  const units = [...inputs.units].sort((a, b) => ms(a.mergedAt) - ms(b.mergedAt) || a.id.localeCompare(b.id));
  const escapes = escapesOf(units, inputs.issues, inputs.blames);
  const rows: UnitRow[] = units.map((unit) => {
    const found = escapes.get(unit.id) ?? { escapes: [], notClassed: [] };
    return {
      id: unit.id,
      commit: unit.commit,
      mergedAt: unit.mergedAt,
      escapes: found.escapes,
      notClassed: found.notClassed,
      run: runClass(inputs.runs.get(unit.commit) ?? []),
      reverts: revertsOf(unit, inputs.commits),
    };
  });
  // A pick is drawn on the unit's squash commit as well as the record's key.
  // The squash commit does not exist until the merge, so whoever writes a
  // triage or a closing comment before it cannot tell which records will be
  // picked (codex-2, gemini-2).
  const escapeSample = rows.flatMap((row) => row.escapes
    .map((e) => `${row.id}#${String(e.issue)}`)
    .filter((key) => picked(SALT, `escape:${row.commit}:${key}`, RATES.escapes)));

  const unread: Array<{ file: string; line: number; reason: string }> = [];
  const findings: RejectedFinding[] = [];
  let rowCount = 0;
  const seen = new Set<string>();
  for (const table of [...inputs.triage].sort((a, b) => a.file.localeCompare(b.file))) {
    for (const u of table.unread) unread.push({ file: table.file, ...u });
    rowCount += table.rows.length;
    for (const row of table.rows) {
      if (row.outcome === 'other') continue;
      const key = `${table.file}#${row.finding}`;
      if (seen.has(key)) {
        unread.push({ file: table.file, line: row.line, reason: `finding ${row.finding} is a second row of the same name` });
        continue;
      }
      seen.add(key);
      findings.push({ key, file: table.file, unit: table.unit, line: row.line, finding: row.finding, whole: row.outcome === 'rejected' });
    }
  }
  const unitCommit = new Map(units.map((u) => [u.id, u.commit]));
  const drawnOn = (f: RejectedFinding): string | undefined => (f.unit === null ? undefined : unitCommit.get(f.unit));
  const sample = findings.filter((f) => {
    const commit = drawnOn(f);
    return commit !== undefined && picked(SALT, `rejected:${commit}:${f.key}`, RATES.rejected);
  }).map((f) => f.key);
  const undrawn = findings.filter((f) => drawnOn(f) === undefined).map((f) => f.key);
  const inSample = new Set(sample);
  const findingUnit = new Map(findings.map((f) => [f.key, f.unit]));
  const againstMerge = (key: string, commit: string): boolean => {
    const unit = findingUnit.get(key);
    return unit !== null && unit !== undefined && unitCommit.get(unit) === commit;
  };
  const picks = Object.entries(inputs.judgments.rereads).filter(([key]) => inSample.has(key));
  const rereads = picks
    .filter(([key, r]) => againstMerge(key, r.commit))
    .map(([key, r]) => ({ key, ...r }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const wrongCommit = picks.filter(([key, r]) => !againstMerge(key, r.commit)).map(([key]) => key).sort();
  const offSample = Object.keys(inputs.judgments.rereads).filter((key) => seen.has(key) && !inSample.has(key)).sort();

  const commentRows: CommentRow[] = [...inputs.comments]
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt) || a.id - b.id)
    .map((c) => ({ ...c, judged: inputs.judgments.comments[String(c.id)] ?? null }));
  const judgedComments = commentRows.filter((c) => c.judged !== null);
  const questions = judgedComments.filter((c) => c.judged?.kind === 'question');

  const mergedAfter = new Set(units.filter((u) => ms(u.mergedAt) > ms(inputs.cutoff)).map((u) => u.id));
  const reversalRows = inputs.reversals.map((c) => ({ ...c, judged: inputs.judgments.reversals[c.key] ?? null }));
  // A `sameAs` must name a paragraph that was read and that is not itself a
  // repeat; one that does not is listed, and its paragraph counts on its own.
  const candidateKeys = new Set(inputs.reversals.map((c) => c.key));
  const validSameAs = (target: string | undefined): boolean =>
    target !== undefined && candidateKeys.has(target) && inputs.judgments.reversals[target]?.sameAs === undefined;
  const distinct = reversalRows.filter((r) => !validSameAs(r.judged?.sameAs));
  const by = (cls: ReversalClass['by']): number => distinct.filter((r) => r.judged?.by === cls).length;
  const atGateAfterCutoff = distinct.filter((r) => r.judged?.by === 'maintainer-at-gate' && mergedAfter.has(candidateUnit(r.file) ?? '')).length;
  const badSameAs = reversalRows
    .filter((r) => r.judged?.sameAs !== undefined && !validSameAs(r.judged.sameAs))
    .map((r) => `reversals.sameAs: ${r.key}`);

  const known = {
    rereads: seen,
    comments: new Set(inputs.comments.map((c) => String(c.id))),
    reversals: new Set(inputs.reversals.map((c) => c.key)),
    escapeChecks: new Set(escapeSample),
  };
  const orphans = [...(Object.keys(known) as Array<keyof typeof known>).flatMap((name) =>
    Object.keys(inputs.judgments[name]).filter((key) => !known[name].has(key)).sort().map((key) => `${name}: ${key}`)), ...badSameAs];

  return {
    head: inputs.head,
    cutoff: inputs.cutoff,
    units: rows,
    escapeSample,
    unblamed: inputs.blames.filter((b) => b.blamedTo === null),
    unplacedReverts: unplacedReverts(units, inputs.commits),
    records: {
      noTriage: units.filter((u) => !inputs.triage.some((t) => t.unit === u.id)).map((u) => u.id),
      noDecisions: units.filter((u) => !inputs.decisions.some((d) => d.unit === u.id)).map((u) => u.id),
      unlisted: inputs.unlisted,
      strays: inputs.strays,
    },
    unattributed: unattributed(units, inputs.issues, inputs.blames),
    escapeChecks: escapeSample.map((key) => ({ key, check: inputs.judgments.escapeChecks[key] ?? null })),
    rejected: { files: inputs.triage.length, unread, rows: rowCount, findings, sample, undrawn, rereads, offSample, wrongCommit },
    asked: {
      comments: {
        rows: commentRows,
        judged: judgedComments.length,
        unjudged: commentRows.filter((c) => c.judged === null).map((c) => c.id),
        questions: questions.length,
        asRecommended: questions.filter((c) => c.judged?.outcome === 'as-recommended').length,
        otherwise: questions.filter((c) => c.judged?.outcome === 'otherwise').length,
        noAnswer: questions.filter((c) => c.judged?.outcome === 'no-answer-recorded').length,
      },
      decisions: {
        units: inputs.decisions.length,
        entries: inputs.decisions.reduce((n, d) => n + d.entries, 0),
        entriesAfterCutoff: inputs.decisions.filter((d) => mergedAfter.has(d.unit)).reduce((n, d) => n + d.entries, 0),
      },
      reversals: {
        candidates: reversalRows,
        unjudged: reversalRows.filter((r) => r.judged === null).map((r) => r.key),
        atGate: by('maintainer-at-gate'),
        atGateAfterCutoff,
        elsewhere: by('maintainer-elsewhere'),
        bySession: by('session'),
        notReversals: by('not-a-reversal'),
        repeats: reversalRows.length - distinct.length,
        notPlaced: distinct.filter((r) => r.judged?.by === 'maintainer-at-gate' && candidateUnit(r.file) === null).map((r) => r.key),
      },
    },
    orphans,
  };
}
