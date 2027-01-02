/**
 * The records the three counts of R124 are made from. `collect.ts` reads them
 * from git and GitHub; everything else is a function of them, so a test can
 * hand in its own.
 */
import type { Judgments } from './judgments.ts';
import type { TriageTable } from './triage-table.ts';
import type { ReversalCandidate } from './asked.ts';

/** A merged unit: its `reviewed/<id>` tag and the squash commit it points at. */
export interface MergedUnit {
  readonly id: string;
  readonly commit: string;
  /** The squash commit's committer date, ISO 8601. */
  readonly mergedAt: string;
  readonly subject: string;
}

/** What closed an issue, from its last closed event. */
export type Closer =
  | { readonly kind: 'commit'; readonly oid: string }
  | { readonly kind: 'pull'; readonly number: number; readonly mergeCommit: string | null }
  /** Closed by hand with a comment that names the unit or the pull request that delivered the fix. */
  | { readonly kind: 'named'; readonly by: string };

export interface IssueRecord {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly createdAt: string;
  readonly state: 'OPEN' | 'CLOSED';
  readonly labels: readonly string[];
  /** Null for an open issue, and for one closed with no commit or pull request named. */
  readonly closer: Closer | null;
}

/** A `path:line` an issue cites, and the commit `git blame` gives that line to. */
export interface BlamedLine {
  readonly issue: number;
  readonly path: string;
  readonly line: number;
  /** The commit the line was read at; empty when what the link names did not resolve. */
  readonly at: string;
  /** Null when the line could not be blamed: the link did not resolve, or the path or the line is not in the tree at `at`. */
  readonly blamedTo: string | null;
}

export interface RunRecord {
  readonly name: string;
  /** GitHub's conclusion; null while the run has not finished. */
  readonly conclusion: string | null;
}

/** A first-parent commit of `v2`, read for reverts. */
export interface CommitRecord {
  readonly commit: string;
  readonly subject: string;
  readonly body: string;
  readonly date: string;
}

/** A comment whose body starts with the overnight prefix. */
export interface CommentRecord {
  readonly id: number;
  /** The issue or pull request it is on. */
  readonly issue: number;
  readonly createdAt: string;
  readonly firstLine: string;
}

/** The decision headings in one unit's record. */
export interface DecisionFile {
  readonly file: string;
  readonly unit: string;
  readonly entries: number;
}

export interface Inputs {
  /** The `v2` commit the records were read at. */
  readonly head: string;
  /** From this date a unit decided without asking (D-TOOLING-09). */
  readonly cutoff: string;
  readonly units: readonly MergedUnit[];
  readonly issues: readonly IssueRecord[];
  readonly blames: readonly BlamedLine[];
  /** Runs of the push to `v2`, by the commit they ran on. */
  readonly runs: ReadonlyMap<string, readonly RunRecord[]>;
  readonly commits: readonly CommitRecord[];
  readonly triage: readonly TriageTable[];
  readonly comments: readonly CommentRecord[];
  readonly decisions: readonly DecisionFile[];
  readonly reversals: readonly ReversalCandidate[];
  readonly judgments: Judgments;
  /** `reviewed/*` tags on the commit read that `STATUS.md` lists as no unit, so in no count. */
  readonly unlisted: readonly string[];
  /** Files under `docs/reviews/` that say "triage" in their name but are not read as a triage record. */
  readonly strays: readonly string[];
}
