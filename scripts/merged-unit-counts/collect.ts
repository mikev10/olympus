/**
 * Reads the records from git and GitHub. Every file is read from the git
 * objects at one commit, so the counts say which `v2` they are of; GitHub's
 * issues, runs and comments are read as they stand when the script runs.
 * The judgments file is read at the same commit, so a count is never of a
 * judgment nobody committed (gemini-1).
 */
import { spawnSync } from 'node:child_process';
import { reversalCandidates, decisionEntries, type ReversalCandidate } from './asked.ts';
import { citeRef, closingNamed, lineCites, statusIds, TYPE_LABELS } from './escapes.ts';

/** The branch units merge into; its push runs are the ones read. */
export const BRANCH = 'v2';
import { parseJudgments } from './judgments.ts';
import type { BlamedLine, Closer, CommentRecord, CommitRecord, DecisionFile, Inputs, IssueRecord, MergedUnit, RunRecord } from './records.ts';
import { readTriage, type TriageTable } from './triage-table.ts';

/**
 * The overnight lanes' comments start with "Overnight" (D-R124-01, choice 2).
 * Markdown around the word, as in `**Overnight:**`, `> Overnight` or a
 * heading, does not hide one (codex-6, gemini-8). The same pattern runs in
 * `gh`'s jq has no lookahead, so it fetches on the looser
 * `COMMENT_FETCH` and this check runs on what it returns.
 */
export const COMMENT_START = /^[\s#*_>`-]*overnight(?![a-z])/i;
const COMMENT_FETCH = '^[\\s#*_>`-]*overnight';

export function startsOvernight(body: string): boolean {
  return COMMENT_START.test(body);
}
/** D-TOOLING-09 (`100ba95c`): from this day a unit records its choices and goes on without asking. */
export const CUTOFF = '2026-10-26T00:00:00Z';

function run(command: string, args: readonly string[], allowFail = false): string {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.error !== undefined) throw new Error(`${command} ${args[0] ?? ''}: ${result.error.message}`);
  if (result.status !== 0) {
    if (allowFail) return '';
    throw new Error(`${command} ${args.join(' ')} exited ${String(result.status)}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

const git = (...args: string[]): string => run('git', args);

export function repoName(): string {
  return run('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
}

function mergedUnits(ref: string): { units: MergedUnit[]; unlisted: string[] } {
  const listed = statusIds(git('show', `${ref}:docs/plan/STATUS.md`));
  const reachable = new Set(git('rev-list', ref).split('\n').filter((l) => l !== ''));
  const out: MergedUnit[] = [];
  const unlisted: string[] = [];
  for (const line of git('for-each-ref', '--format=%(refname:strip=2)%00%(*objectname)%00%(objectname)', 'refs/tags/reviewed').split('\n')) {
    if (line === '') continue;
    const [name = '', peeled = '', object = ''] = line.split('\0');
    const commit = peeled !== '' ? peeled : object;
    if (!reachable.has(commit)) continue;
    if (!listed.has(name.replace(/^reviewed\//, ''))) {
      unlisted.push(name);
      continue;
    }
    const [date = '', subject = ''] = git('log', '-1', '--format=%cI%x00%s', commit).trim().split('\0');
    out.push({ id: name.replace(/^reviewed\//, ''), commit, mergedAt: new Date(date).toISOString(), subject });
  }
  return { units: out, unlisted: unlisted.sort() };
}

function files(ref: string, dir: string, pattern: RegExp): Array<{ path: string; text: string }> {
  return git('ls-tree', '--name-only', `${ref}:${dir}`)
    .split('\n')
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => ({ path: name, text: git('show', `${ref}:${dir}/${name}`) }));
}

const ISSUES = `query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 50, after: $endCursor, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title body createdAt state
        labels(first: 20) { nodes { name } }
        comments(last: 1) { nodes { body } }
        timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
          nodes { ... on ClosedEvent { closer { __typename ... on Commit { oid } ... on PullRequest { number mergeCommit { oid } } } } }
        }
      }
    }
  }
}`;

interface IssueNode {
  number: number; title: string; body: string; createdAt: string; state: 'OPEN' | 'CLOSED';
  labels: { nodes: Array<{ name: string }> };
  comments: { nodes: Array<{ body: string }> };
  timelineItems: { nodes: Array<{ closer?: { __typename: string; oid?: string; number?: number; mergeCommit?: { oid: string } | null } | null }> };
}

function issues(repo: string): IssueRecord[] {
  const [owner = '', name = ''] = repo.split('/');
  const text = run('gh', ['api', 'graphql', '--paginate', '-f', `query=${ISSUES}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '--jq', '.data.repository.issues.nodes[]']);
  return text.split('\n').filter((l) => l !== '').map((l) => {
    const node = JSON.parse(l) as IssueNode;
    const c = node.timelineItems.nodes[0]?.closer ?? null;
    let closer: Closer | null = null;
    if (c?.__typename === 'Commit' && c.oid !== undefined) closer = { kind: 'commit', oid: c.oid };
    if (c?.__typename === 'PullRequest' && c.number !== undefined) closer = { kind: 'pull', number: c.number, mergeCommit: c.mergeCommit?.oid ?? null };
    const last = node.comments.nodes[0]?.body;
    const named = node.state === 'CLOSED' && closer === null && last !== undefined ? closingNamed(last) : null;
    if (named !== null) closer = { kind: 'named', by: named };
    return { number: node.number, title: node.title, body: node.body, createdAt: node.createdAt, state: node.state, labels: node.labels.nodes.map((n) => n.name), closer };
  });
}

function blames(ref: string, list: readonly IssueRecord[]): BlamedLine[] {
  const out: BlamedLine[] = [];
  for (const issue of list) {
    // Only an issue the escape rule could count or list is worth a blame.
    const typed = issue.labels.some((l) => (TYPE_LABELS as readonly string[]).includes(l));
    if (typed && !issue.labels.includes('bug')) continue;
    for (const cite of lineCites(`${issue.title}\n${issue.body}`)) {
      const opened = (): string => run('git', ['rev-list', '-1', '--first-parent', `--before=${issue.createdAt}`, ref]).trim();
      const kind = cite.at === null ? 'branch' : citeRef(cite.at);
      const at = cite.at === null || kind === 'branch' ? opened()
        : kind === 'commit' ? cite.at
          : run('git', ['rev-parse', '--verify', '--quiet', `${cite.at}^{commit}`], true).trim();
      // A line that cannot be blamed is kept with no commit, and listed (codex-8, gemini-6).
      const porcelain = at === '' ? '' : run('git', ['blame', '--porcelain', '-L', `${String(cite.line)},${String(cite.line)}`, at, '--', cite.path], true);
      const sha = /^([0-9a-f]{40}) /.exec(porcelain)?.[1] ?? null;
      out.push({ issue: issue.number, path: cite.path, line: cite.line, at, blamedTo: sha });
    }
  }
  return out;
}

function runs(repo: string, commits: readonly string[]): Map<string, RunRecord[]> {
  const out = new Map<string, RunRecord[]>();
  for (const sha of commits) {
    const text = run('gh', ['api', '--paginate', `repos/${repo}/actions/runs?head_sha=${sha}&event=push&per_page=100`, '--jq', `.workflow_runs[] | select(.head_branch == ${JSON.stringify(BRANCH)}) | {name, conclusion}`]);
    out.set(sha, text.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as RunRecord));
  }
  return out;
}

function commits(ref: string): CommitRecord[] {
  return git('log', '--first-parent', '--format=%H%x00%cI%x00%s%x00%b%x1e', ref)
    .split('\x1e')
    .map((r) => r.replace(/^\n/, ''))
    .filter((r) => r !== '')
    .map((r) => {
      const [commit = '', date = '', subject = '', body = ''] = r.split('\0');
      return { commit, date: new Date(date).toISOString(), subject, body };
    });
}

function comments(repo: string): CommentRecord[] {
  const jq = `.[] | select(.body | test(${JSON.stringify(COMMENT_FETCH)}; "i")) | {id, issue: (.issue_url | split("/") | last | tonumber), createdAt: .created_at, body}`;
  return run('gh', ['api', '--paginate', `repos/${repo}/issues/comments?per_page=100`, '--jq', jq])
    .split('\n').filter((l) => l !== '')
    .map((l) => JSON.parse(l) as { id: number; issue: number; createdAt: string; body: string })
    .filter((c) => startsOvernight(c.body))
    .map((c) => ({ id: c.id, issue: c.issue, createdAt: c.createdAt, firstLine: c.body.trimStart().split(/\r?\n/)[0] ?? '' }));
}

export const JUDGMENTS = 'docs/counts/judgments.json';

export function collect(ref: string, repo: string): Inputs {
  const head = git('rev-parse', `${ref}^{commit}`).trim();
  const { units, unlisted } = mergedUnits(head);
  const ids = new Set(units.map((u) => u.id));
  const issueList = issues(repo);
  const reviews = files(head, 'docs/reviews', /-triage\.md$/);
  const decisionFiles = files(head, 'docs/decisions', /\.md$/);
  const triage: TriageTable[] = reviews.map((f) => readTriage(f.path, f.text));
  const decisions: DecisionFile[] = decisionFiles
    .map((f) => ({ file: f.path, unit: f.path.replace(/\.md$/, ''), text: f.text }))
    .filter((f) => ids.has(f.unit))
    .map((f) => ({ file: f.file, unit: f.unit, entries: decisionEntries(f.unit, f.text) }));
  const reversals: ReversalCandidate[] = [
    ...decisionFiles.flatMap((f) => reversalCandidates(`docs/decisions/${f.path}`, f.text)),
    ...reviews.flatMap((f) => reversalCandidates(`docs/reviews/${f.path}`, f.text)),
  ];
  return {
    head,
    cutoff: CUTOFF,
    units,
    issues: issueList,
    blames: blames(head, issueList),
    runs: runs(repo, units.map((u) => u.commit)),
    commits: commits(head),
    triage,
    comments: comments(repo),
    decisions,
    reversals,
    judgments: parseJudgments(git('show', `${head}:${JUDGMENTS}`)),
    unlisted,
    strays: git('ls-tree', '--name-only', `${head}:docs/reviews`).split('\n')
      .filter((name) => /triage/i.test(name) && !name.endsWith('-triage.md')).sort(),
  };
}
