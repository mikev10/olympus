/**
 * `integrate`'s one write outside the Vault: the run's accepted change pushed
 * to the remote, opened as a pull request, and merged after the human approved
 * the exit (D-I1b-01). The runtime does it from the host, with a token no
 * sandbox and no task is ever given (D-A-I1-07).
 *
 * Everything goes through the GitHub REST API. No `git` executable runs, so no
 * git config — which an agent could have written into a workspace's `.git` —
 * is ever executed (D-P8-04, D-I1b-02).
 *
 * What merges is what was verified, or nothing merges (D-I1b-03):
 * - every file `baseCommit` tracks must hash, as a git blob, to the same bytes
 *   and be the same kind, symlink or regular file, in the base the runtime
 *   snapshotted at admission;
 * - the base branch must still point at `baseCommit` when the pull request is
 *   opened and when it is merged, and the merge names the pushed commit, so a
 *   head moved in between is refused by GitHub itself;
 * - the pull request must target the base branch, and the merge commit must
 *   have `baseCommit` and the pushed commit as its parents.
 * Any failure throws, and the run halts at `integrate` (D-I1b-04).
 *
 * The acceptance tests a run drafted and a person approved are pushed with
 * the change (R63). They are the runtime's files, locked before the build and
 * in no builder's diff, so they are a commit of their own, parented on the
 * base commit, with the accepted diff as a second commit over it: who wrote
 * what stays visible, and the pull request names the first. Each is the bytes
 * of the tree the checks ran over and must hash to what the lock manifest
 * records, or nothing is pushed.
 */
import { createHash } from 'node:crypto';
import { lstat, readFile, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId, StationId } from '@olympus-ai/core';
import type { DiffEntry, IntegrationMerged, IntegrationOpened } from '@olympus-ai/vault';

/** An acceptance test the run locked, as the Vault's lock manifest records it. */
export interface LockedTest {
  readonly path: string;
  /** The SHA-256 the manifest holds for it. */
  readonly sha256: string;
  readonly lockedBy: StationId;
}

export interface OpenRequest {
  readonly runId: RunId;
  readonly baseCommit: string;
  /** The base the runtime snapshotted at admission. */
  readonly base: string;
  /** The tree the accepted diff was verified over; its bytes are what is pushed. */
  readonly tree: string;
  /** The accepted cumulative diff, relative to base. */
  readonly diff: readonly DiffEntry[];
  /** The run's admission time: the commits' dates, so a resume rebuilds the same commits. */
  readonly admittedAt: string;
  /**
   * The acceptance tests the run drafted and locked; empty for a run that was
   * admitted with its tests. Those the base commit does not already hold are
   * pushed as a commit of their own beneath the change (R63).
   */
  readonly lockedTests: readonly LockedTest[];
}

/** What opens and merges a run's pull request. Only `GitHubIntegrator` is attested by the graph builder (D-I1b-05). */
export interface Integrator {
  readonly repository: string;
  readonly baseBranch: string;
  /**
   * The domains the remote is reached on. Admission refuses a policy whose
   * egress allowlist names one of them or a host under one, so no sandbox the
   * line provisions can reach the remote (D-I1b-05).
   */
  readonly remoteDomains: readonly string[];
  open(req: OpenRequest): Promise<IntegrationOpened>;
  merge(opened: IntegrationOpened): Promise<IntegrationMerged>;
}

export interface GitHubIntegratorOptions {
  /** `owner/name`. */
  readonly repository: string;
  readonly baseBranch: string;
  /** A fine-grained token scoped to `repository`: contents and pull requests, read and write (D-I1b-06), and workflows where a run may add or edit a workflow file (D-R42-04). */
  readonly token: string;
  /** Defaults to `https://api.github.com`. */
  readonly apiBase?: string;
  /** Per request. Defaults to 30 s. */
  readonly timeoutMs?: number;
  /** The name and address both commits carry as author and committer (R92). Absent or null, `DEFAULT_COMMIT_IDENTITY`. */
  readonly identity?: CommitIdentity | null;
}

/**
 * The name and address a commit the runtime makes is authored and committed
 * as. It is a label for a service outside, such as a preview host that builds
 * only for its team's members (#370): no record reads it, and the run's
 * record and the commit messages say the runtime made the commit whatever it
 * holds (D-R92-05).
 */
export interface CommitIdentity {
  readonly name: string;
  readonly email: string;
}

/** Who the runtime's commits are from when the host names no one. */
export const DEFAULT_COMMIT_IDENTITY: CommitIdentity = Object.freeze({ name: 'Factory runtime', email: 'runtime@factory.invalid' });

/**
 * One `local@domain`: a dot-atom local part, and a domain of two or more
 * labels. It takes GitHub's noreply form and refuses a bare host, a quoted
 * local part and an address literal, none of which a preview host matches to
 * a member (D-R92-03).
 */
const ADDRESS = /^(?!\.)(?!.*\.\.)[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+(?<!\.)@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/u;

/**
 * The punctuation git takes off both ends of a name and of an address before
 * it writes them (`ident.c`, measured on git 2.49). A full stop is not in it:
 * `Smith Jr.` is carried as written.
 */
const STRIPPED = ',:;"\'\\';

/**
 * What is wrong with an identity, by field, each as one sentence; empty when
 * nothing is. A name git's author line does not carry as written (nothing a
 * reader could see, padded, begun or ended with punctuation git strips, or
 * holding `<`, `>` or a control character) and an address that is not one are
 * refused at start-up, not met mid-run (I5). GitHub writes the commit, and
 * what it does to a name git would change was not measured; none reaches it.
 */
export function commitIdentityProblems(identity: CommitIdentity): ReadonlyArray<{ readonly field: 'name' | 'email'; readonly problem: string }> {
  const problems: Array<{ field: 'name' | 'email'; problem: string }> = [];
  const { name, email } = identity;
  if (/^[\s\p{Cf}]*$/u.test(name)) problems.push({ field: 'name', problem: 'the name is blank' });
  else if (name.trim() !== name) problems.push({ field: 'name', problem: `the name ${JSON.stringify(name)} begins or ends with whitespace, which git strips` });
  else if (STRIPPED.includes(name.charAt(0)) || STRIPPED.includes(name.charAt(name.length - 1))) {
    problems.push({ field: 'name', problem: `the name ${JSON.stringify(name)} begins or ends with one of ${STRIPPED}, which git strips` });
  }
  if (/[<>\p{Cc}]/u.test(name)) problems.push({ field: 'name', problem: `the name ${JSON.stringify(name)} holds <, > or a control character, which a commit's author line cannot carry` });
  if (!ADDRESS.test(email)) problems.push({ field: 'email', problem: `${JSON.stringify(email)} is not an address of the form name@domain.tld` });
  else if (email.startsWith("'")) problems.push({ field: 'email', problem: `${JSON.stringify(email)} begins with ', which git strips` });
  return problems;
}

const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** A run id is already a safe directory name (`LocalVault`); a ref also may not hold `..` or end in `.lock` or `.`. */
function branchFor(runId: RunId): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId) || runId.includes('..') || runId.endsWith('.lock') || runId.endsWith('.')) {
    throw new Error(`integrate: run id ${runId} cannot name a git branch`);
  }
  return `factory/${runId}`;
}

/** The sha a git blob of these bytes has. */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${String(bytes.byteLength)}\0`).update(bytes).digest('hex');
}

/** A file's bytes as git stores them: a symlink's are its target. Null when the path holds neither. */
async function blobOf(root: string, path: string): Promise<{ bytes: Uint8Array; symlink: boolean } | null> {
  const at = join(root, ...path.split('/'));
  let stat;
  try {
    stat = await lstat(at);
  } catch {
    return null;
  }
  if (stat.isSymbolicLink()) return { bytes: new TextEncoder().encode(await readlink(at)), symlink: true };
  if (!stat.isFile()) return null;
  return { bytes: await readFile(at), symlink: false };
}

const SYMLINK = '120000';

/** A file's kind as git names it. */
function kindOf(symlink: boolean): string {
  return symlink ? 'a symlink' : 'a regular file';
}

interface TreeEntry {
  readonly path: string;
  readonly mode: string;
  readonly type: string;
  readonly sha: string;
}

/**
 * Every file `baseCommit` tracks, compared with the base snapshot by git blob
 * sha and by kind, symlink or regular file, since a symlink's blob is its
 * target text. Untracked files in the snapshot are not compared, and neither
 * is the executable bit (D-I1b-03, known limits).
 */
export async function baseMismatches(base: string, tracked: readonly TreeEntry[]): Promise<string[]> {
  const problems: string[] = [];
  for (const entry of tracked) {
    if (entry.type === 'tree') continue;
    if (entry.type !== 'blob') {
      problems.push(`${entry.path} is a ${entry.type}, which the runtime does not snapshot`);
      continue;
    }
    const blob = await blobOf(base, entry.path);
    if (blob === null) problems.push(`${entry.path} is tracked at the base commit and absent from the base the run was built over`);
    else if (gitBlobSha(blob.bytes) !== entry.sha) problems.push(`${entry.path} differs between the base commit and the base the run was built over`);
    else if ((entry.mode === SYMLINK) !== blob.symlink) {
      problems.push(`${entry.path} is ${kindOf(entry.mode === SYMLINK)} at the base commit and ${kindOf(blob.symlink)} in the base the run was built over`);
    }
  }
  return problems;
}

/**
 * What the pull request says of the run's locked tests: the commit that
 * carries them, and each with its hash and the station that locked it, so a
 * reviewer can hold the files they see to the run's record (R63).
 */
export function testsNote(tests: readonly LockedTest[], commit: string | null): string {
  if (tests.length === 0) return '';
  const lines = [...tests].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((t) => `- \`${t.path}\`, sha256 \`${t.sha256}\`, locked at \`${t.lockedBy}\``);
  const where = commit === null
    ? 'The base commit already holds each with the same bytes, so none is added here.'
    : `They are commit \`${commit}\`, written by the runtime beneath the change, byte for byte as recorded; the base commit already holds any that commit does not add.`;
  return `\n\nThe acceptance tests this change was verified against were locked before its build. ${where}\n\n${lines.join('\n')}`;
}

/** A request GitHub did not answer with success, with the status it gave. */
class GitHubError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Where GitHub keeps workflow files: a tree that writes one needs the Workflows permission as well as Contents (D-R42-04). */
const WORKFLOWS_DIR = '.github/workflows/';

/**
 * A refusal of the change's tree, with what the runtime knows beside it
 * (#408). GitHub answers 403 to a tree that adds or edits a workflow file
 * from a token that holds Contents and not Workflows, and its message names
 * neither the permission nor the files (measured for R42,
 * `docs/proof/r42/github-answers.md`). So a 403 for a change that writes a
 * workflow file names the permission to check and the files, and keeps
 * GitHub's answer as `#call` recorded it, its first 300 characters: a 403
 * has other causes, and the answer is what tells them apart. Removing a workflow file was accepted without the
 * permission, so a change that only removes one is left as it was, as is
 * every other failure.
 */
function treeRefusal(error: unknown, diff: readonly DiffEntry[]): unknown {
  if (!(error instanceof GitHubError) || error.status !== 403) return error;
  const written = diff.filter((change) => change.change !== 'removed' && change.path.startsWith(WORKFLOWS_DIR)).map((change) => change.path).sort();
  if (written.length === 0) return error;
  const files = written.length === 1 ? 'a workflow file' : 'workflow files';
  return new GitHubError(
    `integrate: GitHub refused the change's tree with 403, and the accepted change adds or edits ${files} (${written.join(', ')}). `
    + 'GitHub gives this answer to a token without "Workflows: Read and write" when a tree writes a workflow file, so check that permission first. '
    + `This attempt created no branch and no pull request. ${error.message.replace(/^integrate: /u, '')}`,
    error.status,
  );
}

export class GitHubIntegrator implements Integrator {
  readonly repository: string;
  readonly baseBranch: string;
  readonly remoteDomains: readonly string[];
  readonly #token: string;
  readonly #api: string;
  readonly #timeoutMs: number;
  readonly #identity: CommitIdentity;

  constructor(options: GitHubIntegratorOptions) {
    if (!REPOSITORY.test(options.repository)) throw new Error(`integrate: ${options.repository} is not owner/name`);
    if (options.baseBranch === '' || options.baseBranch.includes('..')) throw new Error('integrate: the base branch is not a branch name');
    if (options.token === '') throw new Error('integrate: no token');
    // Checked here as well as at start-up, so no caller can carry an identity GitHub would refuse into a run (D-R92-04).
    const identity = options.identity ?? DEFAULT_COMMIT_IDENTITY;
    const wrong = commitIdentityProblems(identity);
    if (wrong.length > 0) throw new Error(`integrate: the commit identity is refused: ${wrong.map((w) => w.problem).join('; ')}`);
    this.#identity = Object.freeze({ name: identity.name, email: identity.email });
    this.repository = options.repository;
    this.baseBranch = options.baseBranch;
    this.#token = options.token;
    this.#api = (options.apiBase ?? 'https://api.github.com').replace(/\/+$/u, '');
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    const apiHost = new URL(this.#api).hostname.toLowerCase();
    this.remoteDomains = Object.freeze([...new Set(['github.com', 'githubusercontent.com', apiHost])]);
  }

  async open(req: OpenRequest): Promise<IntegrationOpened> {
    const branch = branchFor(req.runId);
    if (req.diff.length === 0) throw new Error(`integrate: run ${req.runId} accepted no change, so there is nothing to merge`);
    await this.#baseUnmoved(req.baseCommit);

    const baseTree = (await this.#call<{ tree: { sha: string } }>('GET', `/git/commits/${req.baseCommit}`)).tree.sha;
    const listing = await this.#call<{ tree: TreeEntry[]; truncated: boolean }>('GET', `/git/trees/${baseTree}?recursive=1`);
    if (listing.truncated) throw new Error(`integrate: the tree of ${req.baseCommit} is too large to list whole, so the base cannot be compared`);
    const mismatches = await baseMismatches(req.base, listing.tree);
    if (mismatches.length > 0) {
      throw new Error(`integrate: the base commit is not the base the run was verified over (D-I1b-03): ${mismatches.slice(0, 10).join('; ')}`);
    }

    // The locked tests, held to the manifest before anything is written to the remote (R63, I3, I5).
    const shipped: Array<{ path: string; bytes: Uint8Array }> = [];
    for (const test of [...req.lockedTests].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
      if (req.diff.some((change) => change.path === test.path)) {
        throw new Error(`integrate: ${test.path} is an acceptance test the run locked and the accepted diff changes it; refused rather than merged (R63)`);
      }
      const verified = await blobOf(req.tree, test.path);
      if (verified === null) throw new Error(`integrate: ${test.path} is an acceptance test the run locked and is not in the tree the change was verified over`);
      if (verified.symlink) throw new Error(`integrate: ${test.path} is an acceptance test the run locked and is a symlink in the tree the change was verified over`);
      const actual = createHash('sha256').update(verified.bytes).digest('hex');
      if (actual !== test.sha256) {
        throw new Error(`integrate: ${test.path} is ${actual} in the tree the change was verified over, not the ${test.sha256} the run locked; refused rather than merged (R63)`);
      }
      // One the base commit already holds with these bytes is not pushed again.
      if (listing.tree.some((e) => e.path === test.path && e.type === 'blob' && e.sha === gitBlobSha(verified.bytes))) continue;
      shipped.push({ path: test.path, bytes: verified.bytes });
    }

    const modes = new Map(listing.tree.map((e) => [e.path, e.mode]));
    const entries: Array<{ path: string; mode: string; type: 'blob'; sha: string | null }> = [];
    for (const change of [...req.diff].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
      if (change.change === 'removed') {
        entries.push({ path: change.path, mode: modes.get(change.path) ?? '100644', type: 'blob', sha: null });
        continue;
      }
      const verified = await blobOf(req.tree, change.path);
      if (verified === null) throw new Error(`integrate: ${change.path} is in the accepted diff and not in the tree it was verified over`);
      const blob = await this.#call<{ sha: string }>('POST', '/git/blobs', { content: Buffer.from(verified.bytes).toString('base64'), encoding: 'base64' });
      if (blob.sha !== gitBlobSha(verified.bytes)) throw new Error(`integrate: the remote stored ${change.path} as other bytes than were sent`);
      // The kind is the verified tree's; a regular file keeps the base's executable bit, which is not compared (D-I1b-03).
      const mode = verified.symlink ? SYMLINK : modes.get(change.path) === '100755' ? '100755' : '100644';
      entries.push({ path: change.path, mode, type: 'blob', sha: blob.sha });
    }
    // The host's identity, or the runtime's own; the messages below say the runtime wrote both commits either way (R92).
    const who = { name: this.#identity.name, email: this.#identity.email, date: req.admittedAt };

    // The tests commit: the runtime's files, beneath the change and apart from it (R63).
    const tests: Array<{ path: string; mode: string; type: 'blob'; sha: string }> = [];
    for (const test of shipped) {
      const blob = await this.#call<{ sha: string }>('POST', '/git/blobs', { content: Buffer.from(test.bytes).toString('base64'), encoding: 'base64' });
      if (blob.sha !== gitBlobSha(test.bytes)) throw new Error(`integrate: the remote stored ${test.path} as other bytes than were sent`);
      tests.push({ path: test.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    let parent = req.baseCommit;
    let parentTree = baseTree;
    let testsCommit: string | null = null;
    if (tests.length > 0) {
      const testsTree = await this.#call<{ sha: string }>('POST', '/git/trees', { base_tree: baseTree, tree: tests });
      testsCommit = (await this.#call<{ sha: string }>('POST', '/git/commits', {
        message: `factory: run ${req.runId}, acceptance tests\n\nThe tests the run locked before its build, byte for byte as recorded. Written by the runtime; no builder could write them.`,
        tree: testsTree.sha,
        parents: [req.baseCommit],
        author: who,
        committer: who,
      })).sha;
      parent = testsCommit;
      parentTree = testsTree.sha;
    }

    const tree = await this.#call<{ sha: string }>('POST', '/git/trees', { base_tree: parentTree, tree: entries }).catch((error: unknown) => {
      throw treeRefusal(error, req.diff);
    });
    const commit = (await this.#call<{ sha: string }>('POST', '/git/commits', {
      message: `factory: run ${req.runId}\n\nBuilt over ${req.baseCommit}. Every check and review gate passed; merged by the runtime after a human approved integrate.`,
      tree: tree.sha,
      parents: [parent],
      author: who,
      committer: who,
    })).sha;

    const existing = await this.#call<{ object: { sha: string } } | null>('GET', `/git/ref/heads/${branch}`, undefined, true);
    if (existing === null) await this.#call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit });
    else if (existing.object.sha !== commit) {
      throw new Error(`integrate: ${branch} already exists at ${existing.object.sha}, not at the commit this run built (${commit}); refused rather than forced`);
    }

    const owner = this.repository.split('/')[0] ?? '';
    const found = await this.#call<PullRequest[]>('GET', `/pulls?state=all&head=${encodeURIComponent(`${owner}:${branch}`)}`);
    const pull = found.find((p) => p.head.ref === branch) ?? await this.#call<PullRequest>('POST', '/pulls', {
      title: `factory: run ${req.runId}`,
      head: branch,
      base: this.baseBranch,
      body: `Opened by the factory runtime for run \`${req.runId}\`, built over \`${req.baseCommit}\`. It merges after a human approves the run's integrate gate.${testsNote(req.lockedTests, testsCommit)}`,
    });
    this.#targetsBase(pull);
    if (pull.state === 'closed' && pull.merged_at === null) throw new Error(`integrate: pull request #${String(pull.number)} was closed without merging`);
    if (pull.head.sha !== commit) throw new Error(`integrate: pull request #${String(pull.number)} is at ${pull.head.sha}, not at ${commit}`);
    return {
      runId: req.runId,
      kind: 'opened',
      repository: this.repository,
      baseBranch: this.baseBranch,
      baseCommit: req.baseCommit,
      branch,
      commit,
      pullRequest: pull.number,
      url: pull.html_url,
      collectedBy: 'runtime',
    };
  }

  async merge(opened: IntegrationOpened): Promise<IntegrationMerged> {
    if (opened.repository !== this.repository) throw new Error(`integrate: the run opened its pull request on ${opened.repository}, not ${this.repository}`);
    const pull = await this.#call<PullRequest>('GET', `/pulls/${String(opened.pullRequest)}`);
    this.#targetsBase(pull);
    if (pull.head.sha !== opened.commit) throw new Error(`integrate: pull request #${String(pull.number)} moved to ${pull.head.sha} from ${opened.commit}`);
    let mergeCommit: string;
    let mergedAt: string | null;
    if (pull.merged_at !== null) {
      // Merged by an earlier drive whose record was lost to a stop: the same act, recorded now.
      if (pull.merge_commit_sha === null) throw new Error(`integrate: pull request #${String(pull.number)} is merged and names no merge commit`);
      mergeCommit = pull.merge_commit_sha;
      mergedAt = pull.merged_at;
    } else {
      if (pull.state !== 'open') throw new Error(`integrate: pull request #${String(pull.number)} is closed`);
      await this.#baseUnmoved(opened.baseCommit);
      const merged = await this.#call<{ merged: boolean; sha: string }>('PUT', `/pulls/${String(opened.pullRequest)}/merge`, { sha: opened.commit, merge_method: 'merge' });
      if (!merged.merged) throw new Error(`integrate: GitHub did not merge pull request #${String(opened.pullRequest)}`);
      mergeCommit = merged.sha;
      // The merge answer carries no time; GitHub's, read back, is what a resume would read too (A-R2-01).
      mergedAt = (await this.#call<PullRequest>('GET', `/pulls/${String(opened.pullRequest)}`)).merged_at;
    }
    if (mergedAt === null) throw new Error(`integrate: GitHub reports pull request #${String(pull.number)} merged with no merge time`);
    // Either way, the merge must be over the commit the run was verified over. GitHub's merge pins the
    // head and not the base, so a push between `#baseUnmoved` and the merge is merged in; this refuses
    // to record it, and the run halts (D-I1b-04). The merge itself is not undone (D-I1b-13).
    const parents = (await this.#call<{ parents: Array<{ sha: string }> }>('GET', `/git/commits/${mergeCommit}`)).parents.map((p) => p.sha);
    if (parents.length !== 2 || parents[0] !== opened.baseCommit || parents[1] !== opened.commit) {
      throw new Error(`integrate: pull request #${String(pull.number)} merged as ${mergeCommit} over ${parents.join(', ')}, not over ${opened.baseCommit}, the commit the run was verified over (D-I1b-03)`);
    }
    return { ...opened, kind: 'merged', mergeCommit, mergedAt };
  }

  /** The pull request merges into the base branch, not another a collaborator retargeted it to. */
  #targetsBase(pull: PullRequest): void {
    if (pull.base.ref !== this.baseBranch) throw new Error(`integrate: pull request #${String(pull.number)} targets ${pull.base.ref}, not ${this.baseBranch}`);
  }

  /** The base branch still points at the commit the run was built over ("evidence is void if the base moves"). */
  async #baseUnmoved(baseCommit: string): Promise<void> {
    const head = await this.#call<{ object: { sha: string } }>('GET', `/git/ref/heads/${this.baseBranch}`);
    if (head.object.sha !== baseCommit) {
      throw new Error(`integrate: ${this.baseBranch} moved to ${head.object.sha} from ${baseCommit}, the commit the run was verified over (D-I1b-03)`);
    }
  }

  /** One request. A 404 is null only where `absentIsNull`; any other failure throws, without the token. */
  async #call<T>(method: string, path: string, body?: unknown, absentIsNull = false): Promise<T> {
    const response = await fetch(`${this.#api}/repos/${this.repository}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.#token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    if (absentIsNull && response.status === 404) return null as T;
    const text = await response.text();
    if (!response.ok) throw new GitHubError(`integrate: GitHub answered ${method} ${path} with ${String(response.status)}: ${text.slice(0, 300)}`, response.status);
    return JSON.parse(text) as T;
  }
}

interface PullRequest {
  readonly number: number;
  readonly html_url: string;
  readonly state: 'open' | 'closed';
  readonly merged_at: string | null;
  readonly merge_commit_sha: string | null;
  readonly head: { readonly ref: string; readonly sha: string };
  readonly base: { readonly ref: string };
}

/** Whether an egress host is one of the remote's domains or lies under one. */
export function reachesRemote(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/u, '');
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}
