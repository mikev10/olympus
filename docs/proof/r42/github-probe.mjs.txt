// R42 probe for #331 and #354, second run. Reads PROBE_TOKEN and PROBE_REPO (owner/name) from the environment.
// Creates branches under factory/probe-* and blocked/probe-*, never writes to the default branch, and deletes what it made.
// Prints statuses and GitHub's messages only; the token is never printed.
const token = process.env.PROBE_TOKEN;
const repo = process.env.PROBE_REPO;
if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
  console.error('Set PROBE_TOKEN (Contents + Pull requests read/write only) and PROBE_REPO (owner/name).');
  process.exit(2);
}
const api = `https://api.github.com/repos/${repo}`;
const call = async (method, path, body) => {
  const res = await fetch(api + path, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'probe' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, json, permissions: res.headers.get('x-accepted-github-permissions') };
};
const brief = (r) => ({ status: r.status, message: r.json?.message ?? null, accepted: r.permissions });
const rulesFor = async (ref) => {
  const r = await call('GET', `/rules/branches/${ref.split('/').map(encodeURIComponent).join('/')}`);
  return r.status === 200 ? r.json.map((rule) => `${rule.type} (ruleset ${String(rule.ruleset_id)})`) : brief(r);
};

const out = { repo, at: new Date().toISOString(), steps: {} };
const info = await call('GET', '');
if (info.status !== 200) { out.steps.repo = brief(info); console.log(JSON.stringify(out, null, 2)); process.exit(1); }
const base = info.json.default_branch;
out.defaultBranch = base;
out.private = info.json.private;
const branch = await call('GET', `/branches/${base}`);
out.defaultBranchProtected = branch.json?.protected ?? null;
out.defaultBranchRules = await rulesFor(base);
const head = branch.json.commit.sha;
const baseTree = branch.json.commit.commit.tree.sha;
const stamp = Date.now();

/** Builds a commit over the default branch's head with one tree entry, then creates `prefix/probe-name-stamp` at it. */
const attempt = async (name, prefix, entry) => {
  const step = {};
  let sha = null;
  if (entry.content !== undefined) {
    const blob = await call('POST', '/git/blobs', { content: entry.content, encoding: 'utf-8' });
    step.blob = brief(blob);
    if (blob.status !== 201) return step;
    sha = blob.json.sha;
  }
  const tree = await call('POST', '/git/trees', { base_tree: baseTree, tree: [{ path: entry.path, mode: '100644', type: 'blob', sha }] });
  step.tree = brief(tree);
  if (tree.status !== 201) return step;
  const commit = await call('POST', '/git/commits', { message: `probe: ${name}`, tree: tree.json.sha, parents: [head] });
  step.commit = brief(commit);
  if (commit.status !== 201) return step;
  const ref = `${prefix}/probe-${name}-${stamp}`;
  step.rulesOnBranchName = await rulesFor(ref);
  const created = await call('POST', '/git/refs', { ref: `refs/heads/${ref}`, sha: commit.json.sha });
  step.createRef = brief(created);
  if (created.status === 201) step.deleteRef = brief(await call('DELETE', `/git/refs/heads/${ref}`));
  return step;
};

const WORKFLOW = 'name: probe\non: workflow_dispatch\njobs:\n  noop:\n    runs-on: ubuntu-latest\n    steps:\n      - run: "true"\n';
// #354: the default branch carries a rule; does it govern a new factory/ branch? And does a rule whose pattern matches the new branch?
out.steps.runBranchUnderNoRule = await attempt('plain', 'factory', { path: 'olympus-probe.txt', content: 'probe\n' });
out.steps.runBranchUnderItsOwnRule = await attempt('plain', 'blocked', { path: 'olympus-probe.txt', content: 'probe\n' });
// #331: adding, editing, and removing a workflow file.
out.steps.workflowAdded = await attempt('wf-add', 'factory', { path: '.github/workflows/olympus-probe.yml', content: WORKFLOW });
out.steps.workflowEdited = await attempt('wf-edit', 'factory', { path: '.github/workflows/existing.yml', content: WORKFLOW });
out.steps.workflowRemoved = await attempt('wf-remove', 'factory', { path: '.github/workflows/existing.yml' });
// A file beside the workflows directory, to see how far the rule reaches.
out.steps.otherDotGithubFile = await attempt('dotgithub', 'factory', { path: '.github/olympus-probe.txt', content: 'probe\n' });
console.log(JSON.stringify(out, null, 2));
