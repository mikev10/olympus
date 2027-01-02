/**
 * What a merged unit let through (R124, the first count). An escape is an
 * issue labelled `bug`, opened after the unit's squash commit, that names the
 * unit or cites a line `git blame` gives to that commit (D-R124-01, choice 1).
 * An issue with no type label cannot be classed by the rule, so it is listed
 * and in no count.
 */
import type { BlamedLine, Closer, CommitRecord, IssueRecord, MergedUnit, RunRecord } from './records.ts';

/** The type labels of "Issues: what stays open", rule 1. */
export const TYPE_LABELS = ['bug', 'enhancement', 'documentation', 'question'] as const;

export interface Escape {
  readonly issue: number;
  /** `names` when the issue names the unit, `line` when only a cited line ties them. */
  readonly by: 'names' | 'line';
  readonly open: boolean;
  readonly closer: Closer | null;
}

export interface UnitEscapes {
  readonly escapes: readonly Escape[];
  /** Issues opened after the merge that name the unit and carry no type label. */
  readonly notClassed: readonly number[];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when `text` names `id` and not a longer id that starts with it (R5 and not R5a or R50). */
export function namesUnit(text: string, id: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(id)}(?![A-Za-z0-9])`).test(text);
}

export interface LineCite {
  readonly path: string;
  readonly line: number;
  /**
   * What a link names: a commit, a short commit, a `reviewed/` tag or a
   * branch (codex-8, gemini-6). Null for a bare `path:line`. A bare cite and a
   * branch link are read at the `v2` of the issue's opening.
   */
  readonly at: string | null;
}

export type CiteRef = 'commit' | 'short' | 'tag' | 'branch';

export function citeRef(at: string): CiteRef {
  if (/^[0-9a-f]{40}$/.test(at)) return 'commit';
  if (/^[0-9a-f]{7,39}$/.test(at)) return 'short';
  if (at.startsWith('reviewed/')) return 'tag';
  return 'branch';
}

const LINK = /\/blob\/((?:reviewed\/)?[A-Za-z0-9_.-]+)\/([A-Za-z0-9_./-]+)#L(\d+)/g;
// A path with at least one directory, so a bare file name (which could be anywhere) is not read as one.
const BARE = /(?<![A-Za-z0-9_./-])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+):(\d+)/g;

export function lineCites(text: string): LineCite[] {
  const out: LineCite[] = [];
  const withoutLinks = text.replace(LINK, (_match, at: string, path: string, line: string) => {
    out.push({ path, line: Number(line), at });
    return ' ';
  });
  for (const match of withoutLinks.matchAll(BARE)) {
    const path = match[1];
    const line = match[2];
    if (path === undefined || line === undefined || path.includes('://')) continue;
    out.push({ path, line: Number(line), at: null });
  }
  // Links were read first; keep the order they appear in by path within each kind.
  return [...out.filter((c) => c.at === null), ...out.filter((c) => c.at !== null)];
}

const ms = (iso: string): number => Date.parse(iso);

/**
 * What a closing comment names as the fix: the unit it says delivered it
 * (`Delivered by R44a`, `Fixed in R18`, `reviewed/R89`), else the first pull
 * request it names. Null when it names neither.
 */
export function closingNamed(comment: string): string | null {
  const unit = /\b(?:delivered by|fixed in|fixed by|closed by)\s+(?:unit\s+)?([A-Z][0-9]+[a-z]?)\b/i.exec(comment)?.[1]
    ?? /\breviewed\/([A-Z][0-9]+[a-z]?)\b/.exec(comment)?.[1];
  if (unit !== undefined) return unit;
  const pull = /(?<![A-Za-z0-9&])#(\d+)\b/.exec(comment)?.[1];
  return pull === undefined ? null : `#${pull}`;
}

/** The unit ids `docs/plan/STATUS.md` lists, so a tag that names no unit (`reviewed/TOOLING`) is not read as one. */
export function statusIds(text: string): Set<string> {
  return new Set([...text.matchAll(/^\| ([A-Z][0-9]+[a-z]?) \|/gm)].map((m) => m[1] ?? ''));
}

export function escapesOf(units: readonly MergedUnit[], issues: readonly IssueRecord[], blames: readonly BlamedLine[]): Map<string, UnitEscapes> {
  const out = new Map<string, UnitEscapes>();
  for (const unit of units) {
    const escapes: Escape[] = [];
    const notClassed: number[] = [];
    for (const issue of issues) {
      if (ms(issue.createdAt) <= ms(unit.mergedAt)) continue;
      const named = namesUnit(`${issue.title}\n${issue.body}`, unit.id);
      const byLine = blames.some((b) => b.issue === issue.number && b.blamedTo === unit.commit);
      if (!named && !byLine) continue;
      const typed = issue.labels.some((l) => (TYPE_LABELS as readonly string[]).includes(l));
      if (!typed) {
        notClassed.push(issue.number);
        continue;
      }
      if (!issue.labels.includes('bug')) continue;
      escapes.push({ issue: issue.number, by: named ? 'names' : 'line', open: issue.state === 'OPEN', closer: issue.closer });
    }
    escapes.sort((a, b) => a.issue - b.issue);
    notClassed.sort((a, b) => a - b);
    out.set(unit.id, { escapes, notClassed });
  }
  return out;
}

export type RunClass = 'failed' | 'unfinished' | 'passed' | 'no-ci' | 'none';

const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
const PASSED = new Set(['success', 'skipped', 'neutral']);

/** A failed run wins; a run that did not finish is not a pass; no run at all is its own class. */
/** The workflow whose success a pass needs: `.github/workflows/ci.yml`, which runs the checks on a push to `v2`. */
export const CI_WORKFLOW = 'CI';

/**
 * A pass needs the CI workflow itself to succeed. Runs that all finished
 * without failing, with no CI success among them (CI absent, or skipped),
 * are `no-ci`: another workflow's success is not CI's (codex-10, gemini-9).
 */
export function runClass(runs: readonly RunRecord[]): RunClass {
  if (runs.length === 0) return 'none';
  if (runs.some((r) => r.conclusion !== null && FAILED.has(r.conclusion))) return 'failed';
  if (!runs.every((r) => r.conclusion !== null && PASSED.has(r.conclusion))) return 'unfinished';
  return runs.some((r) => r.name === CI_WORKFLOW && r.conclusion === 'success') ? 'passed' : 'no-ci';
}

/** The later `v2` commits that revert the unit: by `git revert`'s own line, or by quoting its subject. */
/**
 * Whether a commit reverts the unit: `git revert`'s own line naming the
 * squash commit (in full or by a prefix of seven or more), a subject quoting
 * the unit's with or without its `(#N)`, or GitHub's `Reverts owner/repo#N`
 * for the unit's pull request (gemini-11).
 */
function reverts(c: CommitRecord, unit: MergedUnit): boolean {
  const named = [...c.body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)].some((m) => unit.commit.startsWith(m[1] ?? '-'));
  const bare = unit.subject.replace(/\s*\(#\d+\)$/, '');
  const quoted = c.subject.startsWith(`Revert "${unit.subject}"`) || c.subject.startsWith(`Revert "${bare}`);
  const pr = /\(#(\d+)\)$/.exec(unit.subject)?.[1];
  const button = pr !== undefined && new RegExp(`\\bReverts\\s+(?:[\\w.-]+/[\\w.-]+)?#${pr}\\b`).test(c.body);
  return named || quoted || button;
}

/**
 * The commits after the unit's merge that revert it. `commits` is the
 * first-parent log, newest first, so "after" is a position and not a clock;
 * a unit whose commit is not in the log falls back to the dates.
 */
export function revertsOf(unit: MergedUnit, commits: readonly CommitRecord[]): string[] {
  const at = commits.findIndex((c) => c.commit === unit.commit);
  const later = at >= 0 ? commits.slice(0, at) : commits.filter((c) => ms(c.date) > ms(unit.mergedAt));
  return later.filter((c) => reverts(c, unit)).map((c) => c.commit);
}

/** First-parent commits whose subject starts `Revert` and that revert no unit read, for a person to place. */
export function unplacedReverts(units: readonly MergedUnit[], commits: readonly CommitRecord[]): string[] {
  return commits.filter((c) => /^revert\b/i.test(c.subject) && !units.some((u) => reverts(c, u))).map((c) => c.commit);
}

/**
 * Every issue labelled `bug`, opened after the first merge, that the rule
 * ties to no unit. The rule's matches are candidates, not a clean bill for
 * the rest, so the rest is listed for a person to attribute (codex-3).
 */
export function unattributed(units: readonly MergedUnit[], issues: readonly IssueRecord[], blames: readonly BlamedLine[]): number[] {
  const first = Math.min(...units.map((u) => ms(u.mergedAt)));
  return issues
    .filter((issue) => issue.labels.includes('bug') && ms(issue.createdAt) > first)
    .filter((issue) => !units.some((unit) => ms(issue.createdAt) > ms(unit.mergedAt)
      && (namesUnit(`${issue.title}\n${issue.body}`, unit.id) || blames.some((b) => b.issue === issue.number && b.blamedTo === unit.commit))))
    .map((issue) => issue.number)
    .sort((a, b) => a - b);
}
