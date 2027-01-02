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
        comments(last: 5) { nodes { body } }
        timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
          nodes { ... on ClosedEvent { closer { __typename ... on Commit { oid } ... on PullRequest { number mergeCommit { oid } } } } }
        }
      }
    }
  }
}`;


// What `gh` returns is checked before it is used, so a shape GitHub changes
// fails loudly here and not as a wrong count later (gemini-14).
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
function field<T>(v: unknown, path: string, key: string, check: (x: unknown) => x is T, what: string): T {
  if (!isObj(v)) throw new Error(`github: ${path} is not an object`);
  const x = v[key];
  if (!check(x)) throw new Error(`github: ${path}.${key} is not ${what}`);
  return x;
}
const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const isArr = (x: unknown): x is unknown[] => Array.isArray(x);
const isStrOrNull = (x: unknown): x is string | null => x === null || typeof x === 'string';
const nodes = (v: unknown, path: string, key: string): unknown[] => field(field(v, path, key, isObj, 'an object'), `${path}.${key}`, 'nodes', isArr, 'a list');

/** One issue from the GraphQL query. The last five comments are read, newest first, for one that names what closed it. */
export function issueFromNode(node: unknown): IssueRecord {
  const number = field(node, 'issue', 'number', isNum, 'a whole number');
  const at = `issue #${String(number)}`;
  const state = field(node, at, 'state', (x): x is 'OPEN' | 'CLOSED' => x === 'OPEN' || x === 'CLOSED', 'OPEN or CLOSED');
  const event = nodes(node, at, 'timelineItems')[0];
  const c = isObj(event) && isObj(event.closer) ? event.closer : null;
  let closer: Closer | null = null;
  if (c !== null && c.__typename === 'Commit') closer = { kind: 'commit', oid: field(c, `${at} closer`, 'oid', isStr, 'a string') };
  if (c !== null && c.__typename === 'PullRequest') {
    const merge = c.mergeCommit;
    closer = { kind: 'pull', number: field(c, `${at} closer`, 'number', isNum, 'a whole number'), mergeCommit: isObj(merge) ? field(merge, `${at} closer.mergeCommit`, 'oid', isStr, 'a string') : null };
  }
  if (state === 'CLOSED' && closer === null) {
    const bodies = nodes(node, at, 'comments').map((n, i) => field(n, `${at} comment ${String(i)}`, 'body', isStr, 'a string')).reverse();
    const named = bodies.map(closingNamed).find((x) => x !== null);
    if (named !== undefined) closer = { kind: 'named', by: named };
  }
  return {
    number,
    title: field(node, at, 'title', isStr, 'a string'),
    body: field(node, at, 'body', isStr, 'a string'),
    createdAt: field(node, at, 'createdAt', isStr, 'a string'),
    state,
    labels: nodes(node, at, 'labels').map((n, i) => field(n, `${at} label ${String(i)}`, 'name', isStr, 'a string')),
    closer,
  };
}

export function runFromLine(line: string): RunRecord {
  const v: unknown = JSON.parse(line);
  return { name: field(v, 'run', 'name', isStr, 'a string'), conclusion: field(v, 'run', 'conclusion', isStrOrNull, 'a string or null') };
}

function issues(repo: string): IssueRecord[] {
  const [owner = '', name = ''] = repo.split('/');
  const text = run('gh', ['api', 'graphql', '--paginate', '-f', `query=${ISSUES}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '--jq', '.data.repository.issues.nodes[]']);
  return text.split('\n').filter((l) => l !== '').map((l) => issueFromNode(JSON.parse(l)));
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
    out.set(sha, text.split('\n').filter((l) => l !== '').map(runFromLine));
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
    .map((l): { id: number; issue: number; createdAt: string; body: string } => {
      const v: unknown = JSON.parse(l);
      return { id: field(v, 'comment', 'id', isNum, 'a whole number'), issue: field(v, 'comment', 'issue', isNum, 'a whole number'), createdAt: field(v, 'comment', 'createdAt', isStr, 'a string'), body: field(v, 'comment', 'body', isStr, 'a string') };
    })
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
