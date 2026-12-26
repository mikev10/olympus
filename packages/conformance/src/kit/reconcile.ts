/**
 * Execution reconciliation (`I8.external-assertion-execution-reconciled`).
 *
 * An `ExternalAssertion` is a claim with three parts: a package, a file, and
 * an assertion id. Until this module existed the registry could only check
 * that all three were *present* — the package exists, the file exists, the
 * file quotes the id — and presence is satisfied by a comment, a skipped
 * test, or a test that runs and fails. So the registry refused every external
 * assertion rather than count one on that evidence.
 *
 * What it checks now is that the test ran and passed, read from the report the
 * owning package's own suite wrote (`run-report.ts`), bound to the tree by a
 * content hash. Every way that can fail is its own refusal with its own
 * message, because "not reconciled" collapses a missing report and a failing
 * test into one word and the two call for different work.
 *
 * Fail closed (I5). Nothing here has a fallback: a report that is absent, from
 * another tree, from another package, or written by a kit that did not know a
 * field this one needs is a refusal, never a reason to accept the assertion on
 * weaker evidence.
 */
import { createHash } from 'node:crypto';
import {
  RUN_REPORT_PATH,
  RUN_REPORT_VERSION,
  SHARD_REPORT_DIR,
  packageTreeHash,
  readRunReport,
  readShardReports,
  runReportFile,
  workspaceTreeHash,
  type ConformanceRunReport,
  type ShardReport,
} from './run-report.js';
import type { ProvenanceRefusal, ProvenanceVerdict } from './provenance.js';
import { INVARIANT_IDS, type ExternalAssertion, type InvariantId, type LocalAssertion } from './types.js';
import { conformanceRoot, workspacePackages, type WorkspacePackage } from './workspace.js';

/**
 * Why an external assertion was not accepted. The five the P5 acceptance
 * criteria name are `report-missing`, `tree-changed`, `id-not-run`,
 * `test-skipped`, and `test-failed`; the rest are structural defects in the
 * registry record or the report itself, which are worth telling apart from a
 * test that simply did not pass.
 */
export type ReconciliationRefusal =
  | 'package-unknown'
  | 'report-missing'
  | 'report-version'
  | 'report-foreign'
  | 'tree-changed'
  | 'tree-moved-during-run'
  | 'title-mismatch'
  | 'id-not-run'
  | 'id-ran-twice'
  | 'file-mismatch'
  | 'test-skipped'
  | 'test-failed'
  | 'test-incomplete'
  | 'entry-outside-shard'
  | ProvenanceRefusal;

export interface ReconciliationAccepted {
  readonly ok: true;
  /** Package and file the passing test actually ran in. */
  readonly ranIn: string;
  /** What the report it was read from rests on, where the evaluation was given records to say (R108). */
  readonly restsOn?: string;
}

export interface ReconciliationRefused {
  readonly ok: false;
  readonly refusal: ReconciliationRefusal;
  /** One line, naming the id, what was looked for, and what was found. */
  readonly detail: string;
}

export type ReconciliationVerdict = ReconciliationAccepted | ReconciliationRefused;

export interface ReconcileOptions {
  /** The workspace packages to resolve names against. Default: the real workspace. */
  readonly packages?: readonly WorkspacePackage[];
  /**
   * Whose word the package's report is (R108): given in CI, where a report
   * counts only on GitHub's records of the jobs that handed it over and
   * produced it. Absent, a report is taken as written on this machine.
   */
  readonly provenance?: (packageName: string, report: ConformanceRunReport, file: string) => ProvenanceVerdict;
}

function refuse(refusal: ReconciliationRefusal, detail: string): ReconciliationRefused {
  return { ok: false, refusal, detail };
}

/**
 * Whether the owning package ran this assertion and it passed.
 *
 * The tree hash is recomputed here rather than trusted from the report: a
 * report carries the hash of the tree it was written from, and comparing it
 * against the tree as it is now is the whole of the freshness check. Edit a
 * source file after the run and the two differ, which is a refusal and not an
 * approximation of one.
 */
export function reconcileExternalAssertion(
  assertion: ExternalAssertion,
  options: ReconcileOptions = {},
): ReconciliationVerdict {
  const packages = options.packages ?? workspacePackages();
  const pkg = packages.find((p) => p.name === assertion.package);
  if (pkg === undefined) {
    return refuse(
      'package-unknown',
      `${assertion.id}: no workspace package named ${assertion.package}; the registry points at a package that does not exist`,
    );
  }

  const report = readRunReport(pkg.dir);
  if (report === undefined) {
    return refuse(
      'report-missing',
      `${assertion.id}: ${assertion.package} has no ${RUN_REPORT_PATH}. Run that package's tests (pnpm test) before the registry; `
        + 'an assertion nobody ran is not coverage',
    );
  }
  if (report.version !== RUN_REPORT_VERSION) {
    return refuse(
      'report-version',
      `${assertion.id}: ${assertion.package} wrote a version ${String(report.version)} report and this kit reads version `
        + `${String(RUN_REPORT_VERSION)}; run that package's tests again`,
    );
  }
  if (report.package !== assertion.package) {
    return refuse(
      'report-foreign',
      `${assertion.id}: ${RUN_REPORT_PATH} under ${assertion.package} says it was written by ${report.package}`,
    );
  }

  const current = packageTreeHash(pkg.dir);
  if (current !== report.treeHash) {
    return refuse(
      'tree-changed',
      `${assertion.id}: ${assertion.package} has changed since its tests ran (report ${report.treeHash.slice(0, 12)}, `
        + `tree ${current.slice(0, 12)}); the report is evidence about other bytes than the ones being evaluated`,
    );
  }

  // The inputs did not move while the run was happening. A report whose two
  // hashes disagree describes results from one tree carrying the identity of
  // another, and neither is evidence about the tree in front of us.
  if (report.startedFromHash !== report.treeHash) {
    return refuse(
      'tree-moved-during-run',
      `${assertion.id}: ${assertion.package} started its run against ${report.startedFromHash.slice(0, 12)} and ended against `
        + `${report.treeHash.slice(0, 12)}; the source changed while the tests were running, so the results belong to neither tree`,
    );
  }

  const carrying = report.tests.filter((t) => t.id === assertion.id);
  if (carrying.length === 0) {
    return refuse(
      'id-not-run',
      `${assertion.id}: ${assertion.package} ran ${String(report.tests.length)} assertion test(s) and none carried this id. `
        + 'A file that quotes an id has not run it',
    );
  }

  const notPassed = carrying.find((t) => t.state !== 'passed');
  if (notPassed !== undefined) {
    const refusal: ReconciliationRefusal =
      notPassed.state === 'skipped' ? 'test-skipped' : notPassed.state === 'failed' ? 'test-failed' : 'test-incomplete';
    return refuse(
      refusal,
      `${assertion.id}: ${assertion.package} reported '${notPassed.name}' as ${notPassed.state} in ${notPassed.module}`,
    );
  }

  const inNamedFile = carrying.find((t) => t.module === assertion.file);
  if (inNamedFile === undefined) {
    const ran = [...new Set(carrying.map((t) => t.module))].join(', ');
    return refuse(
      'file-mismatch',
      `${assertion.id}: the registry says ${assertion.package} ${assertion.file}, and it passed in ${ran}`,
    );
  }

  // The test that passed is the assertion the registry registered, not merely
  // a passing test whose name carries the id. Matching on the id alone proved
  // "a test in this file quoted this id", which `test('[driver.hooks] x', () =>
  // {})` satisfies, and so does any test nested under a describe block named
  // for the id. The name `invariantTest` builds is `[id] title`, so requiring
  // it binds the report to the registry's own words -- and a title that drifts
  // between the two is then a refusal rather than a silent divergence.
  const expected = `[${assertion.id}] ${assertion.title}`;
  if (inNamedFile.name !== expected) {
    return refuse(
      'title-mismatch',
      `${assertion.id}: the registry registers '${expected}' and ${assertion.package} reported '${inNamedFile.name}'. `
        + 'A passing test carrying the id is not the assertion unless it is the one the registry names',
    );
  }

  if (options.provenance !== undefined) {
    const basis = options.provenance(assertion.package, report, runReportFile(pkg.dir));
    if (!basis.ok) return refuse(basis.refusal, `${assertion.id}: ${basis.detail}`);
    return { ok: true, ranIn: `${assertion.package} ${inNamedFile.module}`, restsOn: basis.restsOn };
  }
  return { ok: true, ranIn: `${assertion.package} ${inNamedFile.module}` };
}

/**
 * The invariants whose entries run from more than one file, and how many
 * (R132). One file runs its whole invariant, and one share is then as long
 * as that file; I5's grew past every other share's time several times over.
 * Changing a count moves entries between that invariant's files and nothing
 * else, and the workflow must then give every one of its files to a share.
 */
export const ENTRY_PARTS: Readonly<Partial<Record<InvariantId, number>>> = { I5: 4 };

/**
 * How many files run the invariant's entries, or undefined for its one file.
 * A count that splits nothing throws: read as it stands, 0 names no file at
 * all and 1.5 a file that cannot exist, and the entries are refused far from
 * the number that is wrong.
 */
export function entryPartsOf(invariant: InvariantId, counts: typeof ENTRY_PARTS = ENTRY_PARTS): number | undefined {
  const parts = counts[invariant];
  if (parts !== undefined && (!Number.isInteger(parts) || parts < 2)) {
    throw new Error(`ENTRY_PARTS splits ${invariant} into ${String(parts)}: a split is a whole number of parts, two or more, and an invariant run from one file is left out`);
  }
  return parts;
}

/** An entry's part of its invariant, from 1: the first four bytes of its id's SHA-256, modulo the count. */
function partOf(id: string, parts: number): number {
  return 1 + (createHash('sha256').update(id).digest().readUInt32BE(0) % parts);
}

function partFile(invariant: InvariantId, part: number): string {
  return `test/registry/${invariant}.part-${String(part)}.test.ts`;
}

/**
 * The entry file that runs a local entry, relative to the conformance
 * package: an invariant's entries run in its own file, or in one of its
 * parts' files where `ENTRY_PARTS` splits it, and every capability claim's
 * in the claims file (`test/registry/entries.ts`). The evaluation holds
 * every entry id to its owner's prefix, so the id alone names the file, and
 * no report can choose it. A file laid out otherwise leaves its entries
 * refused, not counted.
 */
export function entryFileOf(id: string): string {
  const invariant = INVARIANT_IDS.find((i) => id.startsWith(`${i}.`));
  if (invariant === undefined) return 'test/registry/claims.test.ts';
  const parts = entryPartsOf(invariant);
  return parts === undefined ? `test/registry/${invariant}.test.ts` : partFile(invariant, partOf(id, parts));
}

/** Every file that runs an invariant's entries, in part order. */
export function entryFilesOf(invariant: InvariantId): readonly string[] {
  const parts = entryPartsOf(invariant);
  if (parts === undefined) return [`test/registry/${invariant}.test.ts`];
  return Array.from({ length: parts }, (_, i) => partFile(invariant, i + 1));
}

/** The package whose entry files write shard reports. */
const SHARD_REPORT_PACKAGE = '@olympus-ai/conformance';

export interface LocalReconcileOptions {
  /** The shard reports to read. Default: every report under the conformance package. */
  readonly reports?: readonly ShardReport[];
  /** The hash of the tree being evaluated. Default: the workspace as it is now. */
  readonly treeHash?: string;
  /**
   * The entry files each shard's job was given, by shard name (R108), read
   * from the workflow in CI. Given, a report under a name it lacks, or one
   * that carries an entry from a file its shard was not given, vouches for
   * nothing. Absent, any report may carry any entry, as on one machine.
   */
  readonly assignment?: ReadonlyMap<string, readonly string[]>;
  /** Whose word each shard's report is (R108), as for a package's: given in CI. */
  readonly provenance?: (shard: ShardReport) => ProvenanceVerdict;
}

/**
 * Whether one of the registry's own entries ran and passed in a shard (R78).
 *
 * The registry's entries run as several files so several runners can share
 * them, and the evaluation no longer runs in the process that ran them. So a
 * local entry is held to what an external one is: a report says it ran, under
 * the registry's own title, passed, and did so against these bytes. A shard
 * that did not run leaves no report, and every entry it owned is refused as
 * not run; the gate does not depend on anything noticing a job is absent.
 *
 * One entry, one report. An entry two reports carry is refused even when both
 * passed: accepting it would let a passing copy stand in for one that did not,
 * and a split that runs an entry twice is a mistake to see.
 *
 * The reports and the hash are read once, when the reconciler is made.
 */
export function localReconciler(options: LocalReconcileOptions = {}): (assertion: LocalAssertion) => ReconciliationVerdict {
  const reports = options.reports ?? readShardReports(conformanceRoot());
  const current = options.treeHash ?? workspaceTreeHash();
  const { assignment, provenance } = options;
  const bases = new Map<ShardReport, ProvenanceVerdict>();
  const carriers = new Map<string, Array<{ shard: ShardReport; test: ShardReport['report']['tests'][number] }>>();
  for (const shard of reports) {
    for (const test of shard.report.tests) {
      const list = carriers.get(test.id) ?? [];
      list.push({ shard, test });
      carriers.set(test.id, list);
    }
  }

  return (assertion) => {
    if (reports.length === 0) {
      return refuse(
        'report-missing',
        `${assertion.id}: no shard report under ${SHARD_REPORT_DIR}. Run the registry's entry files before the registry; `
          + 'an entry nobody ran is not coverage',
      );
    }
    const carrying = carriers.get(assertion.id) ?? [];
    // One entry, one report, whatever files the reports name (R132): an entry
    // two files of its invariant both report is run twice, not relabelled
    // once, and the refusal names every copy. Counting the copies trusts
    // nothing a report says but the id it carries.
    const [only, second] = carrying;
    if (second !== undefined) {
      return refuse(
        'id-ran-twice',
        `${assertion.id}: carried ${String(carrying.length)} times (${carrying.map((c) => `${c.shard.name} ${c.test.module}`).join(', ')}); `
          + 'an entry runs in exactly one shard, so one copy cannot vouch for another',
      );
    }
    // Before anything else a report says about the entry. Which file runs an
    // entry is the registry's to say, not the report's: a report naming
    // another file for it has relabelled one shard's entry as its own.
    const file = entryFileOf(assertion.id);
    const relabelled = carrying.find((c) => c.test.module !== file);
    if (relabelled !== undefined) {
      return refuse(
        'entry-outside-shard',
        `${assertion.id}: shard ${relabelled.shard.name} reported it from ${relabelled.test.module}, and only ${file} runs it; `
          + 'a shard vouches only for the entries of the files its job ran',
      );
    }
    // And a shard that carries an entry it was not given is vouching for
    // another shard's work.
    const outside = assignment === undefined ? undefined : carrying.find((c) => assignment.get(c.shard.name)?.includes(c.test.module) !== true);
    if (outside !== undefined && assignment !== undefined) {
      const given = assignment.get(outside.shard.name);
      const owner = [...assignment].find(([, files]) => files.includes(outside.test.module))?.[0];
      return refuse(
        'entry-outside-shard',
        `${assertion.id}: shard ${outside.shard.name} reported it from ${outside.test.module}, ${
          given === undefined ? 'and the workflow names no such shard' : `which the workflow gives to ${owner === undefined ? 'no shard' : `shard ${owner}`}`
        }; a shard vouches only for the files its job ran`,
      );
    }
    if (only === undefined) {
      return refuse(
        'id-not-run',
        `${assertion.id}: ${String(reports.length)} shard report(s) (${reports.map((r) => r.name).join(', ')}) and none carried this entry. `
          + 'A shard that did not run, or a file no shard was given, ran nothing',
      );
    }
    const { shard, test } = only;
    const { report } = shard;
    if (report.version !== RUN_REPORT_VERSION) {
      return refuse(
        'report-version',
        `${assertion.id}: shard ${shard.name} wrote a version ${String(report.version)} report and this kit reads version ${String(RUN_REPORT_VERSION)}`,
      );
    }
    if (report.package !== SHARD_REPORT_PACKAGE) {
      return refuse('report-foreign', `${assertion.id}: shard ${shard.name}'s report says it was written by ${report.package}`);
    }
    if (report.treeHash !== current) {
      return refuse(
        'tree-changed',
        `${assertion.id}: the workspace has changed since shard ${shard.name} ran (report ${report.treeHash.slice(0, 12)}, `
          + `tree ${current.slice(0, 12)}); the report is evidence about other bytes than the ones being evaluated`,
      );
    }
    if (report.startedFromHash !== report.treeHash) {
      return refuse(
        'tree-moved-during-run',
        `${assertion.id}: shard ${shard.name} started against ${report.startedFromHash.slice(0, 12)} and ended against `
          + `${report.treeHash.slice(0, 12)}; the source changed while it ran, so the results belong to neither tree`,
      );
    }
    if (test.state !== 'passed') {
      const refusal: ReconciliationRefusal =
        test.state === 'skipped' ? 'test-skipped' : test.state === 'failed' ? 'test-failed' : 'test-incomplete';
      return refuse(refusal, `${assertion.id}: shard ${shard.name} reported '${test.name}' as ${test.state} in ${test.module}`);
    }
    // The registry's own words, as for an external entry: the entry files name
    // each test `[id] title` under its group's heading.
    const expected = `[${assertion.id}] ${assertion.title}`;
    if (test.name !== expected && !test.name.endsWith(` > ${expected}`)) {
      return refuse(
        'title-mismatch',
        `${assertion.id}: the registry registers '${expected}' and shard ${shard.name} reported '${test.name}'`,
      );
    }
    if (provenance !== undefined) {
      const basis = bases.get(shard) ?? provenance(shard);
      bases.set(shard, basis);
      if (!basis.ok) return refuse(basis.refusal, `${assertion.id}: ${basis.detail}`);
      return { ok: true, ranIn: `${shard.name} ${test.module}`, restsOn: basis.restsOn };
    }
    return { ok: true, ranIn: `${shard.name} ${test.module}` };
  };
}
