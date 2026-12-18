/**
 * The vitest reporter that writes a shard report (R78): what one run of the
 * registry's entry files ran, for `test/registry.test.ts` to reconcile every
 * local entry against (`reconcile.ts`, `localReconciler`).
 *
 * A run is named by `CONFORMANCE_SHARD`. CI names each runner's share, and the
 * job that evaluates the registry collects every share's report. A run with
 * no name is the whole registry on one machine: it writes `local`, and first
 * removes every report an earlier run left, so a report from another split
 * cannot sit beside it and claim the same entries.
 *
 * The hash is over every package in the workspace, taken before the first
 * test module loads and again at the end, as the package reporter's is.
 *
 * Named in `vitest.config.entries.ts` by path, and the default export is what
 * lets it be: see `reporter.ts`.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Reporter, TestModule } from 'vitest/node';
import { producedByFromEnvironment, type ProducedBy } from './job-records.js';
import { reportedTests } from './reporter.js';
import {
  RUN_REPORT_VERSION,
  SHARD_REPORT_DIR,
  WHOLE_RUN_SHARD,
  isShardName,
  workspaceTreeHash,
  writeShardReport,
} from './run-report.js';
import { conformanceRoot } from './workspace.js';

/** The environment variable that names a shard. */
export const SHARD_ENV = 'CONFORMANCE_SHARD';

export interface RegistryShardReporterOptions {
  /** The conformance package root. Default: this package. */
  readonly conformanceDir?: string;
  /** The shard's name, or undefined for a whole run. Default: `CONFORMANCE_SHARD`. */
  readonly shard?: string | undefined;
  /** The workspace hash. Default: the real workspace's. */
  readonly treeHash?: () => string;
  /** The CI run writing it. Default: from GitHub's variables, absent off CI. */
  readonly producedBy?: ProducedBy | undefined;
}

export class RegistryShardReporter implements Reporter {
  private readonly conformanceDir: string;
  private readonly shard: string | undefined;
  private readonly treeHash: () => string;
  private readonly producedBy: ProducedBy | undefined;
  private startedFromHash: string | undefined;

  constructor(options: RegistryShardReporterOptions = {}) {
    this.conformanceDir = options.conformanceDir ?? conformanceRoot();
    this.shard = 'shard' in options ? options.shard : process.env[SHARD_ENV];
    this.treeHash = options.treeHash ?? workspaceTreeHash;
    this.producedBy = 'producedBy' in options ? options.producedBy : producedByFromEnvironment();
    // Refused before any test runs: a name that is empty or a path would
    // otherwise surface after minutes of entries, as a report nobody can find.
    if (this.shard !== undefined && (!isShardName(this.shard) || this.shard === WHOLE_RUN_SHARD)) {
      throw new Error(
        `conformance: ${SHARD_ENV}=${JSON.stringify(this.shard)} is not a shard name (lower-case letters, digits, and hyphens, and not '${WHOLE_RUN_SHARD}')`,
      );
    }
  }

  onTestRunStart(): void {
    if (this.shard === undefined) rmSync(join(this.conformanceDir, SHARD_REPORT_DIR), { recursive: true, force: true });
    this.startedFromHash = this.treeHash();
  }

  onTestRunEnd(testModules: readonly TestModule[]): void {
    writeShardReport(this.conformanceDir, this.shard ?? WHOLE_RUN_SHARD, {
      version: RUN_REPORT_VERSION,
      package: '@olympus-ai/conformance',
      startedFromHash: this.startedFromHash ?? '',
      treeHash: this.treeHash(),
      generatedAt: new Date().toISOString(),
      tests: reportedTests(testModules),
      // In CI, the run that wrote it, bound to this job by its records (R108).
      ...(this.producedBy === undefined ? {} : { producedBy: this.producedBy }),
    });
  }
}

export default RegistryShardReporter;
