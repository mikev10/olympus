/**
 * R33: chat as a trigger source. A mention of the app in a granted Slack
 * channel becomes an intake candidate that names its thread, and nothing more.
 *
 * Each assertion drives the real code: the policy validator in core, Slack's
 * signature check and extractor in `triggers`, the API's intake over the
 * filesystem Vault, its HTTP route, and admission.
 *
 * The bodies are in `docs/proof/r33/deliveries.json`. They are not captured:
 * each is written from Slack's documentation and signed under a test secret,
 * and the unit is not done until captured deliveries replace them (R33,
 * point 1). The first assertion checks each body's stored signature before
 * anything reads it; every other assertion signs a body again at the
 * runtime's clock, as a delivery arriving now would be, changing nothing else.
 */
import { readFileSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AdmissionOutcome, ChatTransport } from '@olympus-ai/api';
import type { AuthorTrust, CandidateId, ChatGrant, Policy, PolicyDocument, RoleId, RunId, TriggerKind, TriggerPolicy, TriggerSubscription } from '@olympus-ai/core';
import type { AdmissionRecord, ChatPostEntry, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { linePolicy, lineScope, readRecord, RIG_SCANNER, stubDriver, withLine, type LineRig } from './line.js';
import { withVaultDirs } from './local-vault.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');
const triggers = async () => import('@olympus-ai/triggers');


const SECRET_NAME = 'FACTORY_WEBHOOK_SLACK';
const TOKEN = 'conformance-token-of-at-least-thirty-two-chars';
const MENTIONS = 'slack-mentions';
const ISSUES = 'gh-issues';
/** The text each fixture's mention carries, which no field holds. */
const MARKER = 'R33-MARKER';
/** The mention's author in every fixture, whom the grant lists. */
const AUTHOR = 'U061F7AUR';
const WORKSPACE = 'T061EG9R6';
const CHANNEL = 'C123ABC456';

interface Fixture {
  readonly name: string;
  readonly timestamp: string;
  readonly signature: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

interface Fixtures {
  readonly captured: boolean;
  readonly secret: string;
  readonly deliveries: readonly Fixture[];
}

function fixtures(): Fixtures {
  return JSON.parse(readFileSync(join(workspaceRoot(), 'docs', 'proof', 'r33', 'deliveries.json'), 'utf8')) as Fixtures;
}

let held: string | undefined;
/** The fixtures' test secret, read when an assertion first runs and never at load. */
const secret = (): string => (held ??= fixtures().secret);
const SECRETS = (name: string): string | undefined => (name === SECRET_NAME ? secret() : undefined);

function fixture(name: string): Fixture {
  const found = fixtures().deliveries.find((d) => d.name === name);
  if (found === undefined) throw new Error(`R33: docs/proof/r33/deliveries.json holds no ${name} delivery`);
  return found;
}

type Body = Record<string, unknown> & { event?: Record<string, unknown> };

/** A fixture's body with the named top-level and event fields replaced; `null` removes one. */
function derived(name: string, top: Readonly<Record<string, unknown>> = {}, event: Readonly<Record<string, unknown>> = {}): Buffer {
  const body = JSON.parse(fixture(name).body) as Body;
  const apply = (from: Readonly<Record<string, unknown>>, change: Readonly<Record<string, unknown>>): Record<string, unknown> =>
    Object.fromEntries(Object.entries({ ...from, ...change }).filter(([, value]) => value !== null));
  const changed = apply(body, top);
  if (body.event !== undefined) changed.event = apply(body.event, event);
  return Buffer.from(JSON.stringify(changed));
}

const GRANT: ChatGrant = { workspace: WORKSPACE, channels: [CHANNEL], authors: [{ user: AUTHOR, trust: 'collaborator' }], post: null };

function chatSubscription(change: Partial<TriggerSubscription> = {}): TriggerSubscription {
  return {
    id: MENTIONS, kind: 'chat', source: 'slack', transport: 'signed-webhook', secret: SECRET_NAME, trustCeiling: 'owner', labels: [], environments: [], producers: [], chat: GRANT, ...change,
  };
}

const ISSUE_SUBSCRIPTION: TriggerSubscription = {
  id: ISSUES, kind: 'issue', source: 'github', transport: 'signed-webhook', secret: SECRET_NAME, trustCeiling: 'owner', labels: [], environments: [], producers: [], chat: null,
};

/** The line's two roles, admitting `human` and `chat`, under a trigger policy that enables `chat` with its whole route. */
export async function chatPolicy(triggerOverrides: Partial<TriggerPolicy> = {}): Promise<Policy> {
  const kinds: TriggerKind[] = ['human', 'chat', 'issue'];
  return linePolicy({}, {
    roles: {
      ['builder' as RoleId]: { ...lineScope(['build', 'verify'], 'standard'), triggerKinds: kinds },
      ['reviewer' as RoleId]: { ...lineScope(['review'], 'deep'), triggerKinds: kinds },
    },
    triggers: {
      enabled: ['human', 'chat', 'issue'],
      entryStation: { human: 'intake', chat: 'intake', issue: 'intake' },
      taskTemplate: { chat: 'intake-candidate', issue: 'intake-candidate' },
      maxAutonomy: { human: 2, chat: 1, issue: 1 },
      minAuthorTrust: { human: 'owner', chat: 'collaborator', issue: 'collaborator' },
      narrowBelow: {},
      maxTriggerDepth: 2,
      budgetPerWindow: { runs: 20, windowMs: 3_600_000 },
      subscriptions: [chatSubscription(), ISSUE_SUBSCRIPTION],
      schedules: [],
      maxDeliveryAgeMs: 3_600_000,
      candidateExpiryMs: 86_400_000,
      ...triggerOverrides,
    },
  });
}

/** Unix seconds at `ms`, as Slack's timestamp header carries them. */
const seconds = (ms: number): string => String(Math.floor(ms / 1000));

async function signed(body: Buffer, at: number = Date.now()): Promise<{ readonly signature: string; readonly timestamp: string }> {
  const { signSlack } = await triggers();
  const timestamp = seconds(at);
  return { signature: signSlack(body, timestamp, secret()), timestamp };
}

/** Delivers `body` to the chat subscription through the API's intake, signed at the clock it is delivered at. */
async function deliver(vault: Vault, policy: Policy, body: Buffer, options: { readonly subscription?: TriggerSubscription; readonly now?: number } = {}) {
  const { Intake } = await api();
  const now = options.now ?? Date.now();
  const intake = new Intake({ vault, secrets: SECRETS, now: () => now });
  const { signature, timestamp } = await signed(body, now);
  return intake.deliver(policy, options.subscription ?? chatSubscription(), signature, body, timestamp);
}

async function localVault(dirs: { store: string; artifacts: string }): Promise<Vault> {
  const { LocalVault } = await import('@olympus-ai/vault');
  return new LocalVault(dirs);
}

/** Every line written to the process's two streams while `work` runs, which is where the console writes too. */
async function logged<T>(work: () => Promise<T>): Promise<{ readonly result: T; readonly lines: string }> {
  const lines: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  const keep = (chunk: unknown): boolean => {
    lines.push(typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
    return true;
  };
  process.stdout.write = keep;
  process.stderr.write = keep;
  try {
    return { result: await work(), lines: lines.join('\n') };
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
}

/** The text of every file under `dir`. */
async function storeText(dir: string): Promise<string> {
  const parts: string[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) parts.push(await readFile(join(entry.parentPath, entry.name), 'utf8'));
  }
  return parts.join('\n');
}

/** A server over the rig, with `policy` as its policy file, and a poster to it. */
async function serve(rig: LineRig, policy: Policy) {
  const { createApiServer } = await api();
  const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
  await writeFile(policyFile, JSON.stringify(policy));
  const server = createApiServer({ readiness: RIG_SCANNER, components: await rig.components(), token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles, secrets: SECRETS });
  const address = await server.listen(0, '127.0.0.1');
  const post = async (subscription: string, body: Buffer, headers: Readonly<Record<string, string>>) => {
    const res = await fetch(`${address}/events/${subscription}`, { method: 'POST', body, headers });
    return { status: res.status, type: res.headers.get('content-type') ?? '', noRetry: res.headers.get('x-slack-no-retry'), text: await res.text() };
  };
  return { server, post };
}

async function slackHeaders(body: Buffer, at?: number): Promise<Record<string, string>> {
  const { signature, timestamp } = await signed(body, at);
  return { 'x-slack-signature': signature, 'x-slack-request-timestamp': timestamp };
}

/** Admits a run of the hello fixture from `candidate` under `policy`, and drives nothing. */
async function admitFrom(rig: LineRig, policy: Policy, candidate: CandidateId): Promise<AdmissionOutcome> {
  const { admitRun } = await api();
  const components = await rig.components({ driver: await stubDriver(), reviewer: await stubDriver({ family: 'other' }) });
  return admitRun(await rig.request(components, { policy, candidate }));
}

function expectOutcome(got: { readonly outcome: string; readonly cause?: string }, outcome: string, cause: string | undefined, what: string): void {
  if (got.outcome !== outcome || got.cause !== cause) throw new Error(`R33: ${what} came to ${JSON.stringify(got)}, not ${outcome}${cause === undefined ? '' : ` (${cause})`}`);
}

// ---------------------------------------------------------------------------

const SIGNATURE_VERIFIED_AND_FRESH = runtime({
  id: 'I5.chat-signature-is-verified-and-fresh',
  title: "a Slack delivery verifies only under Slack's scheme over its timestamp and exact bytes, is refused as stale before its body is parsed, and a GitHub signature on a Slack subscription or a Slack one on a GitHub subscription verifies nothing",
  timeoutMs: 120_000,
  run: async () => {
    const { slackSignatureVerifies, signBody, SLACK_TOLERANCE_MS } = await triggers();
    // Each fixture's own signature verifies, and one byte changed anywhere does not.
    for (const d of fixtures().deliveries) {
      const body = Buffer.from(d.body);
      if (slackSignatureVerifies(body, d.signature, d.timestamp, secret()) !== Number(d.timestamp) * 1000) throw new Error(`I5: the ${d.name} fixture's signature does not verify`);
      const flipped = Buffer.from(body);
      flipped[0] = (flipped[0] ?? 0) ^ 1;
      if (slackSignatureVerifies(flipped, d.signature, d.timestamp, secret()) !== null) throw new Error(`I5: ${d.name} verified with a byte of its body changed`);
      if (slackSignatureVerifies(body, d.signature, String(Number(d.timestamp) + 1), secret()) !== null) throw new Error(`I5: ${d.name} verified with its timestamp changed`);
      const last = d.signature.at(-1) === '0' ? '1' : '0';
      if (slackSignatureVerifies(body, `${d.signature.slice(0, -1)}${last}`, d.timestamp, secret()) !== null) throw new Error(`I5: ${d.name} verified with its signature changed`);
      // A signature of the body alone, GitHub's scheme or Slack's prefix over it, verifies nothing.
      const alone = signBody(body, secret()).replace(/^sha256=/u, 'v0=');
      if (slackSignatureVerifies(body, alone, d.timestamp, secret()) !== null) throw new Error(`I5: ${d.name} verified with a signature of the body alone`);
      if (slackSignatureVerifies(body, d.signature, d.timestamp, '') !== null) throw new Error('I5: an empty secret verified a delivery');
      for (const bad of ['', '-1', '1.5', ' 1515449522', '1'.repeat(13)]) {
        if (slackSignatureVerifies(body, d.signature, bad, secret()) !== null) throw new Error(`I5: a timestamp of ${JSON.stringify(bad)} verified`);
      }
    }
    await withVaultDirs('r33-fresh-', async (dirs) => {
      const vault = await localVault(dirs);
      const policy = await chatPolicy();
      // Not JSON: a body that were parsed would be refused as `schema`, so `stale` shows it never was.
      const junk = Buffer.from(`${MARKER} not json {`);
      const now = Date.now();
      const old = now - SLACK_TOLERANCE_MS - 2_000;
      const { Intake } = await api();
      const intake = new Intake({ vault, secrets: SECRETS, now: () => now });
      const late = await signed(junk, old);
      expectOutcome(await intake.deliver(policy, chatSubscription(), late.signature, junk, late.timestamp), 'refused', 'stale', 'a delivery signed past five minutes ago under a one-hour policy');
      // The policy's lower age applies.
      const tight = await chatPolicy({ maxDeliveryAgeMs: 60_000 });
      const minute = await signed(Buffer.from(`${MARKER} {`), now - 120_000);
      expectOutcome(await intake.deliver(tight, chatSubscription(), minute.signature, Buffer.from(`${MARKER} {`), minute.timestamp), 'refused', 'stale', 'a delivery two minutes old under a one-minute policy');
      // From the future too.
      const ahead = await signed(Buffer.from(`${MARKER} ahead {`), now + SLACK_TOLERANCE_MS + 2_000);
      expectOutcome(await intake.deliver(policy, chatSubscription(), ahead.signature, Buffer.from(`${MARKER} ahead {`), ahead.timestamp), 'refused', 'stale', 'a delivery signed past five minutes ahead');
      // Sent again, a recorded body is a replay whatever timestamp it is signed with.
      const body = derived('mention');
      expectOutcome(await deliver(vault, policy, body, { now }), 'candidate', undefined, 'the mention');
      expectOutcome(await deliver(vault, policy, body, { now: now + 1_000 }), 'refused', 'replayed', 'the mention signed again a second later');
    });
    await withLine('r33-schemes-', async (rig) => {
      const policy = await chatPolicy();
      const { server, post } = await serve(rig, policy);
      try {
        const body = derived('mention');
        const github = { 'x-hub-signature-256': signBody(body, secret()) };
        const slack = await slackHeaders(body);
        const onSlack = await post(MENTIONS, body, github);
        if (onSlack.status !== 401 || onSlack.noRetry !== '1') throw new Error(`I5: GitHub's header on a Slack subscription answered ${String(onSlack.status)}, retry header ${String(onSlack.noRetry)}`);
        const onGithub = await post(ISSUES, body, slack);
        if (onGithub.status !== 401 || onGithub.noRetry !== null) throw new Error(`I5: Slack's headers on a GitHub subscription answered ${String(onGithub.status)}, retry header ${String(onGithub.noRetry)}`);
        const right = await post(MENTIONS, body, slack);
        if (right.status !== 202 || right.noRetry !== null) throw new Error(`I5: the mention under Slack's own headers answered ${String(right.status)}: ${right.text}`);
        // Every refusal on a Slack subscription, counted or recorded, tells Slack not to retry it.
        const again = await post(MENTIONS, body, await slackHeaders(body));
        if (again.status !== 409 || again.noRetry !== '1') throw new Error(`I5: the mention sent again answered ${String(again.status)}, retry header ${String(again.noRetry)}`);
      } finally {
        await server.close();
      }
    });
  },
});

const EXTRACTS_ITS_FIELDS_ONLY = runtime({
  id: 'I7.chat-extracts-its-fields-only',
  title: "a mention yields exactly its five fields; the message's text, the user's id and every other string of the body are in no decision, no field, no log line and no answer; a field outside its class refuses the delivery and names the field, never the value",
  run: async () => {
    await withVaultDirs('r33-fields-', async (dirs) => {
      const vault = await localVault(dirs);
      const policy = await chatPolicy();
      const top = await logged(() => deliver(vault, policy, derived('mention')));
      const thread = await logged(() => deliver(vault, policy, derived('mention-in-thread')));
      if (top.result.outcome !== 'candidate' || thread.result.outcome !== 'candidate') throw new Error(`I7: the two mentions came to ${JSON.stringify([top.result, thread.result])}`);
      const read = async (id: string) => {
        const entry = await vault.readCandidate(id as CandidateId);
        if (entry?.candidate == null) throw new Error(`I7: no candidate ${id}`);
        return { ...entry, candidate: entry.candidate };
      };
      const a = await read(top.result.candidate);
      const b = await read(thread.result.candidate);
      const want = (got: Readonly<Record<string, string>>, expected: Readonly<Record<string, string>>, what: string): void => {
        if (JSON.stringify(Object.keys(got).sort()) !== JSON.stringify(Object.keys(expected).sort()) || Object.entries(expected).some(([k, v]) => got[k] !== v)) {
          throw new Error(`I7: ${what} extracted ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`);
        }
      };
      want(a.candidate.extracted, { workspace: WORKSPACE, channel: CHANNEL, thread: '1515449522.000016', mention: '1515449522.000016', authorTrust: 'collaborator' }, 'a mention at the top of a channel');
      want(b.candidate.extracted, { workspace: WORKSPACE, channel: CHANNEL, thread: '1515449000.000100', mention: '1515449600.000200', authorTrust: 'collaborator' }, 'a mention inside a thread');
      if (a.candidate.kind !== 'chat' || a.candidate.schema !== 'chat' || a.candidate.lineage.depth !== 0) throw new Error(`I7: the candidate is ${a.candidate.kind} under ${a.candidate.schema} at depth ${String(a.candidate.lineage.depth)}`);
      // Every string of the body but the five values: none reaches a record, a field, a log line or an answer.
      const body = JSON.parse(fixture('mention').body) as Body;
      const strings: string[] = [MARKER, AUTHOR];
      const walk = (v: unknown): void => {
        if (typeof v === 'string') strings.push(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (typeof v === 'object' && v !== null) Object.entries(v).forEach(([k, x]) => { if (!['team_id', 'channel', 'ts', 'event_ts', 'type'].includes(k)) walk(x); });
      };
      walk(body);
      const outside = (await vault.readTriggerDecisions()).map((e) => ({ decision: e.decision, candidate: e.candidate === null ? null : { ...e.candidate, body: null } }));
      const seen = JSON.stringify({ outside, answers: [top.result, thread.result] }) + top.lines + thread.lines;
      const leaked = strings.filter((s) => s.length >= 6 && seen.includes(s));
      if (leaked.length > 0) throw new Error(`I7: ${JSON.stringify(leaked)} reached a decision, a field, a log line or an answer`);
      // A value outside its class refuses the whole delivery, naming the field and never the value.
      const odd = `${MARKER}.1`;
      const refused = await deliver(vault, policy, derived('mention', {}, { ts: odd, event_ts: odd }));
      expectOutcome(refused, 'refused', 'schema', 'a mention whose time is out of class');
      const entries = await vault.readTriggerDecisions();
      const last = entries.find((e) => e.decision.outcome.kind === 'refused' && e.decision.outcome.cause === 'schema');
      const defects = last?.decision.outcome.kind === 'refused' && last.decision.outcome.cause === 'schema' ? last.decision.outcome.defects : [];
      if (!defects.some((d) => d.field === 'mention') || JSON.stringify(defects).includes(MARKER)) throw new Error(`I7: the out-of-class refusal recorded ${JSON.stringify(defects)}`);
    });
  },
});

const NEEDS_ITS_GRANT = runtime({
  id: 'I4.chat-needs-its-grant',
  title: "a chat delivery for no subscription is refused before it is read; with the kind not enabled it is not-enabled; from another workspace it is refused as workspace; in a channel the grant does not list it is ignored with nothing extracted; and a policy whose chat subscription has no grant, no channel or a github source, or whose other subscription carries a grant, does not validate",
  timeoutMs: 120_000,
  run: async () => {
    await withLine('r33-unnamed-', async (rig) => {
      const { server, post } = await serve(rig, await chatPolicy());
      try {
        const junk = Buffer.from(`${MARKER} not json {`);
        const answer = await post('no-such-subscription', junk, await slackHeaders(junk));
        if (answer.status !== 404) throw new Error(`I4: a delivery for no subscription answered ${String(answer.status)}`);
        if ((await (await localVault(rig.dirs)).readTriggerDecisions()).length !== 0) throw new Error('I4: a delivery for no subscription wrote a record');
      } finally {
        await server.close();
      }
    });
    await withVaultDirs('r33-grant-', async (dirs) => {
      const vault = await localVault(dirs);
      const policy = await chatPolicy();
      const off = { ...policy, triggers: { ...policy.triggers, enabled: policy.triggers.enabled.filter((k) => k !== 'chat') } };
      expectOutcome(await deliver(vault, off, derived('mention', { event_id: 'Ev-off' })), 'refused', 'not-enabled', 'a mention with chat not enabled');
      expectOutcome(await deliver(vault, policy, derived('mention', { team_id: 'T999OTHER9' })), 'refused', 'workspace', 'a mention from another workspace');
      // Nothing more of a body from another workspace is read: a field out of class there is never reached.
      expectOutcome(await deliver(vault, policy, derived('mention', { team_id: 'T999OTHER9', event_id: 'Ev-2' }, { channel: 'not a channel' })), 'refused', 'workspace', 'a mention from another workspace with a channel out of class');
      expectOutcome(await deliver(vault, policy, derived('mention', { team_id: null, event_id: 'Ev-3' })), 'refused', 'workspace', 'a mention that names no workspace');
      const before = (await vault.readTriggerDecisions()).filter((e) => e.candidate !== null).length;
      expectOutcome(await deliver(vault, policy, Buffer.from(fixture('unlisted-channel').body)), 'ignored', undefined, 'a mention in a channel the grant does not list');
      const entries = await vault.readTriggerDecisions();
      if (entries.filter((e) => e.candidate !== null).length !== before) throw new Error('I4: a mention in an unlisted channel recorded a candidate');
      if (JSON.stringify(entries.map((e) => e.decision)).includes('C999ZZZ999')) throw new Error('I4: the unlisted channel reached a record');
    });
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    const route = {
      enabled: ['human', 'chat'] as TriggerKind[],
      entryStation: { human: 'intake' as const, chat: 'intake' as const },
      taskTemplate: { chat: 'intake-candidate' as const },
      maxAutonomy: { human: 2 as const, chat: 1 as const },
      minAuthorTrust: { human: 'owner' as const, chat: 'collaborator' as const },
      maxDeliveryAgeMs: 3_600_000,
      candidateExpiryMs: 86_400_000,
    };
    const withSubscriptions = (subscriptions: unknown[]): PolicyDocument => ({
      ...DEFAULT_POLICY_DOCUMENT, triggers: { ...DEFAULT_POLICY_DOCUMENT.triggers, ...route, subscriptions: subscriptions as TriggerSubscription[] },
    });
    const valid = validatePolicyDocument(withSubscriptions([chatSubscription()]));
    if (!valid.ok) throw new Error(`I4: a chat subscription with its grant was refused: ${JSON.stringify(valid.defects)}`);
    const { chat: _omit, ...noKey } = chatSubscription();
    const refusals: ReadonlyArray<readonly [string, unknown[]]> = [
      ['a chat subscription with no grant', [chatSubscription({ chat: null })]],
      ['a chat subscription with its grant key absent', [noKey]],
      ['a chat subscription listing no channel', [chatSubscription({ chat: { ...GRANT, channels: [] } })]],
      ['a chat subscription listing a channel twice', [chatSubscription({ chat: { ...GRANT, channels: [CHANNEL, CHANNEL] } })]],
      ['a chat subscription whose workspace is out of class', [chatSubscription({ chat: { ...GRANT, workspace: 'my workspace' } })]],
      ['a chat subscription with a github source', [chatSubscription({ source: 'github' })]],
      ['an issue subscription with a slack source', [{ ...ISSUE_SUBSCRIPTION, source: 'slack' }]],
      ['an issue subscription carrying a chat grant', [{ ...ISSUE_SUBSCRIPTION, chat: GRANT }]],
      ['a chat grant whose post names a webhook secret', [chatSubscription({ chat: { ...GRANT, post: SECRET_NAME } })]],
    ];
    for (const [what, subscriptions] of refusals) {
      const kinds = subscriptions.some((s) => (s as TriggerSubscription).kind === 'issue');
      const doc = withSubscriptions(subscriptions);
      const checked = validatePolicyDocument(kinds ? { ...doc, triggers: { ...doc.triggers, enabled: [...route.enabled, 'issue'], entryStation: { ...route.entryStation, issue: 'intake' }, taskTemplate: { ...route.taskTemplate, issue: 'intake-candidate' }, maxAutonomy: { ...route.maxAutonomy, issue: 1 }, minAuthorTrust: { ...route.minAuthorTrust, issue: 'owner' } } } : doc);
      if (checked.ok) throw new Error(`I4: ${what} validated`);
    }
  },
});

const TRUST_IS_THE_GRANTS = runtime({
  id: 'I4.chat-trust-is-the-grants',
  title: "a mention's author trust is the grant's for a listed user, capped by the subscription's ceiling; an unlisted user and a mention with no user are anonymous; and a run from an anonymous candidate is refused under a floor above it",
  timeoutMs: 120_000,
  run: async () => {
    await withVaultDirs('r33-trust-', async (dirs) => {
      const vault = await localVault(dirs);
      const policy = await chatPolicy();
      const trustOf = async (body: Buffer, subscription?: TriggerSubscription): Promise<AuthorTrust> => {
        const got = await deliver(vault, policy, body, subscription === undefined ? {} : { subscription });
        if (got.outcome !== 'candidate') throw new Error(`I4: the mention came to ${JSON.stringify(got)}`);
        const entry = await vault.readCandidate(got.candidate);
        if (entry?.candidate == null || entry.candidate.extracted.authorTrust !== entry.candidate.authorTrust) throw new Error('I4: the candidate\'s trust and its field differ');
        return entry.candidate.authorTrust;
      };
      const checks: ReadonlyArray<readonly [string, Buffer, AuthorTrust, TriggerSubscription?]> = [
        ['a listed user', derived('mention', { event_id: 'Ev-a' }), 'collaborator'],
        ['a listed user under an outside ceiling', derived('mention', { event_id: 'Ev-b' }), 'outside', chatSubscription({ trustCeiling: 'outside' })],
        ['a listed user granted owner under a collaborator ceiling', derived('mention', { event_id: 'Ev-c' }), 'collaborator', chatSubscription({ trustCeiling: 'collaborator', chat: { ...GRANT, authors: [{ user: AUTHOR, trust: 'owner' }] } })],
        ['an unlisted user', derived('mention', { event_id: 'Ev-d' }, { user: 'U999UNLISTED' }), 'anonymous'],
        ['a mention with no user', derived('mention', { event_id: 'Ev-e' }, { user: null }), 'anonymous'],
      ];
      for (const [what, body, want, subscription] of checks) {
        const got = await trustOf(body, subscription);
        if (got !== want) throw new Error(`I4: ${what} was given ${got}, not ${want}`);
      }
    });
    await withLine('r33-floor-', async (rig) => {
      const policy = await chatPolicy();
      const got = await deliver(await localVault(rig.dirs), policy, derived('mention', {}, { user: 'U999UNLISTED' }));
      if (got.outcome !== 'candidate') throw new Error(`I4: the unlisted mention came to ${JSON.stringify(got)}`);
      const outcome = await admitFrom(rig, policy, got.candidate);
      if (outcome.ok || outcome.reason !== 'trigger-refused' || outcome.cause !== 'trust') throw new Error(`I4: a run from an anonymous candidate under a collaborator floor came to ${JSON.stringify(outcome)}`);
    });
  },
});

const STARTS_NOTHING = runtime({
  id: 'I7.chat-starts-nothing',
  title: 'a mention records one candidate, counts against the budget, starts no run and seats no model; a policy that routes chat to any template but intake-candidate does not validate',
  run: async () => {
    await withVaultDirs('r33-nothing-', async (dirs) => {
      const vault = await localVault(dirs);
      const policy = await chatPolicy({ budgetPerWindow: { runs: 1, windowMs: 3_600_000 } });
      expectOutcome(await deliver(vault, policy, derived('mention')), 'candidate', undefined, 'the first mention');
      const entries = await vault.readTriggerDecisions();
      if (entries.length !== 1 || entries.filter((e) => e.candidate !== null).length !== 1) throw new Error(`I7: one mention wrote ${String(entries.length)} decisions`);
      expectOutcome(await deliver(vault, policy, derived('mention-in-thread')), 'refused', 'budget', 'a second mention over a budget of one');
      if ((await vault.listRuns()).length !== 0) throw new Error('I7: a mention started a run');
    });
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    const routed = (template: string): PolicyDocument => ({
      ...DEFAULT_POLICY_DOCUMENT,
      triggers: {
        ...DEFAULT_POLICY_DOCUMENT.triggers,
        enabled: ['human', 'chat'], entryStation: { human: 'intake', chat: 'intake' }, taskTemplate: { chat: template } as TriggerPolicy['taskTemplate'],
        maxAutonomy: { human: 2, chat: 1 }, minAuthorTrust: { human: 'owner', chat: 'collaborator' }, maxDeliveryAgeMs: 3_600_000, candidateExpiryMs: 86_400_000,
      },
    });
    if (!validatePolicyDocument(routed('intake-candidate')).ok) throw new Error('I7: chat routed to intake-candidate was refused');
    for (const template of ['bug-fix', 'observe-signal', 'nightly-integrity']) {
      const checked = validatePolicyDocument(routed(template));
      if (checked.ok || !checked.defects.some((d) => d.path === 'triggers.taskTemplate.chat')) throw new Error(`I7: chat routed to ${template} validated`);
    }
  },
});

const HANDSHAKE_ANSWERS_THE_SENDER_ALONE = runtime({
  id: 'I7.chat-handshake-answers-the-sender-alone',
  title: "a verified, fresh, new handshake on a Slack subscription is answered with its challenge as plain text and recorded as ignored; an unverified, stale or replayed one, one on a GitHub subscription, and one whose challenge is outside its class are answered with no byte of the body; the challenge is in no record and no log line",
  timeoutMs: 120_000,
  run: async () => {
    const { signBody, SLACK_TOLERANCE_MS } = await triggers();
    await withLine('r33-handshake-', async (rig) => {
      const { server, post } = await serve(rig, await chatPolicy());
      const body = Buffer.from(fixture('handshake').body);
      const challenge = (JSON.parse(fixture('handshake').body) as { challenge: string }).challenge;
      try {
        const { result: answered, lines } = await logged(async () => post(MENTIONS, body, await slackHeaders(body)));
        if (answered.status !== 200 || !answered.type.startsWith('text/plain') || answered.text !== challenge) {
          throw new Error(`I7: the handshake answered ${String(answered.status)} ${answered.type}: ${answered.text}`);
        }
        const without = async (what: string, got: Promise<{ readonly status: number; readonly text: string }>, status: number): Promise<void> => {
          const answer = await got;
          if (answer.status !== status || answer.text.includes(challenge)) throw new Error(`I7: ${what} answered ${String(answer.status)}: ${answer.text}`);
        };
        await without('a handshake sent again', post(MENTIONS, body, await slackHeaders(body)), 409);
        await without('an unverified handshake', post(MENTIONS, body, { ...(await slackHeaders(body)), 'x-slack-signature': `v0=${'0'.repeat(64)}` }), 401);
        const fresh = Buffer.from(fixture('handshake').body.replace(challenge, `${challenge}x`));
        await without('a stale handshake', post(MENTIONS, fresh, await slackHeaders(fresh, Date.now() - SLACK_TOLERANCE_MS - 5_000)), 422);
        await without('a handshake on a GitHub subscription', post(ISSUES, fresh, { 'x-hub-signature-256': signBody(fresh, secret()) }), 422);
        const outside = Buffer.from(JSON.stringify({ token: 'x', challenge: `${MARKER} <b>hi</b>`, type: 'url_verification' }));
        const refusedOutside = await post(MENTIONS, outside, await slackHeaders(outside));
        if (refusedOutside.status !== 422 || refusedOutside.text.includes(MARKER)) throw new Error(`I7: a challenge out of class answered ${String(refusedOutside.status)}: ${refusedOutside.text}`);
        const vault = await localVault(rig.dirs);
        const decisions = await vault.readTriggerDecisions();
        if (!decisions.some((e) => e.decision.source === MENTIONS && e.decision.outcome.kind === 'ignored' && e.candidate === null)) throw new Error('I7: the handshake was not recorded as ignored');
        const store = await storeText(rig.dirs.store);
        if (store.includes(challenge) || store.includes(MARKER) || lines.includes(challenge)) throw new Error('I7: the challenge reached a record or a log line');
      } finally {
        await server.close();
      }
    });
  },
});

const RUN_NAMES_ITS_THREAD = runtime({
  id: 'I2.chat-run-names-its-thread',
  title: "from the admission record of a run admitted from a chat candidate, the workspace, the channel and the thread are read with no other lookup, and they are the delivery's",
  timeoutMs: 120_000,
  run: async () => {
    await withLine('r33-thread-', async (rig) => {
      const policy = await chatPolicy({ minAuthorTrust: { human: 'owner', chat: 'collaborator', issue: 'collaborator' } });
      const vault = await localVault(rig.dirs);
      const got = await deliver(vault, policy, derived('mention-in-thread'));
      if (got.outcome !== 'candidate') throw new Error(`I2: the mention came to ${JSON.stringify(got)}`);
      const outcome = await admitFrom(rig, policy, got.candidate);
      if (!outcome.ok) throw new Error(`I2: the run from the chat candidate was refused: ${JSON.stringify(outcome)}`);
      const state = await rig.state();
      const record = await readRecord<AdmissionRecord>(vault, state.admission);
      if (record.run.trigger.kind !== 'chat') throw new Error(`I2: the run's trigger is ${record.run.trigger.kind}`);
      const entry = await vault.readCandidate(record.run.trigger.eventId as CandidateId);
      const fields = entry?.candidate?.extracted;
      if (fields?.workspace !== WORKSPACE || fields.channel !== CHANNEL || fields.thread !== '1515449000.000100') {
        throw new Error(`I2: the run's candidate names ${JSON.stringify(fields)}, not the delivery's thread`);
      }
    });
  },
});






// ---------------------------------------------------------------------------
// Part 2: what the runtime posts into a candidate's thread.

const TOKEN_NAME = 'FACTORY_CHAT_TOKEN_SLACK';
/** A token for the listener alone; the platform is never asked. */
const CHAT_TOKEN = 'r33-chat-token-for-the-local-listener';
const TOKENS = (name: string): string | undefined => (name === TOKEN_NAME ? CHAT_TOKEN : undefined);
const POSTING: ChatGrant = { ...GRANT, post: TOKEN_NAME };

interface Heard {
  readonly address: string;
  readonly authorization: string | undefined;
  readonly body: string;
}

/** A listener standing where the one address is: every request a post makes is kept, and answered as `answer` says. */
function listener(answer: (n: number) => { readonly status: number; readonly body: unknown } = () => ({ status: 200, body: { ok: true } })) {
  const heard: Heard[] = [];
  const transport: ChatTransport = (address, request) => {
    heard.push({ address, authorization: request.headers.authorization, body: request.body });
    const { status, body } = answer(heard.length);
    return Promise.resolve({ status, json: () => Promise.resolve(body) });
  };
  return { heard, transport, count: (): number => heard.length };
}

/** Waits until the Vault holds `count` posts with their results, or a few seconds pass. */
async function posts(vault: Vault, count: number): Promise<readonly ChatPostEntry[]> {
  for (let i = 0; i < 100; i += 1) {
    const all = await vault.readChatPosts();
    if (all.length >= count && all.every((p) => p.result !== null)) return all;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return vault.readChatPosts();
}

/** Every file under `dir` but the chat posts, by path and bytes. */
async function storeBytes(dir: string): Promise<string> {
  const parts: string[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile() && !path.split(/[\\/]/u).includes('posts')) parts.push(`${path}\n${await readFile(path, 'utf8')}`);
  }
  return parts.sort().join('\n');
}

const POST_NEEDS_ITS_GRANT = runtime({
  id: 'I4.chat-post-needs-its-grant',
  title: "with a grant's post null, or its token's variable unset, the listener receives nothing; the token is a host variable with the chat prefix, which no sandbox is given, the host reads no other name as one, and it is in no record and no log line",
  run: async () => {
    const { ChatPoster, chatTokens, providerCredentials } = await api();
    const { CHAT_TOKEN_PREFIX, WEBHOOK_SECRET_PREFIX } = await core();
    const held = Object.keys(providerCredentials('model-key', null));
    if (held.some((name) => name.startsWith(CHAT_TOKEN_PREFIX))) throw new Error(`I4: the sandbox provider holds ${held.join(', ')}`);
    const read = chatTokens({ ANTHROPIC_API_KEY: 'model', [SECRET_NAME]: 'webhook', [TOKEN_NAME]: CHAT_TOKEN });
    if (read('ANTHROPIC_API_KEY') !== undefined || read(SECRET_NAME) !== undefined || read(CHAT_TOKEN_PREFIX) !== undefined || read(`${WEBHOOK_SECRET_PREFIX}X`) !== undefined) {
      throw new Error('I4: the host reads a variable without the chat prefix as a token');
    }
    if (read(TOKEN_NAME) !== CHAT_TOKEN) throw new Error('I4: the host does not read a prefixed token');
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    const granted = (post: string): PolicyDocument => ({
      ...DEFAULT_POLICY_DOCUMENT,
      triggers: {
        ...DEFAULT_POLICY_DOCUMENT.triggers,
        enabled: ['human', 'chat'], entryStation: { human: 'intake', chat: 'intake' }, taskTemplate: { chat: 'intake-candidate' },
        maxAutonomy: { human: 2, chat: 1 }, minAuthorTrust: { human: 'owner', chat: 'collaborator' }, maxDeliveryAgeMs: 3_600_000, candidateExpiryMs: 86_400_000,
        subscriptions: [chatSubscription({ chat: { ...GRANT, post } })],
      },
    });
    if (!validatePolicyDocument(granted(TOKEN_NAME)).ok) throw new Error('I4: a post naming a prefixed token was refused');
    for (const name of ['ANTHROPIC_API_KEY', SECRET_NAME, CHAT_TOKEN_PREFIX]) {
      if (validatePolicyDocument(granted(name)).ok) throw new Error(`I4: a post naming ${name} validated`);
    }
    const cases: ReadonlyArray<readonly [string, ChatGrant, (name: string) => string | undefined, number]> = [
      ['a grant whose post is null', GRANT, TOKENS, 0],
      ["a grant whose token's variable is unset", POSTING, () => undefined, 0],
      ['a grant whose token is set', POSTING, TOKENS, 1],
    ];
    for (const [what, grant, tokens, sends] of cases) {
      await withVaultDirs('r33-post-grant-', async (dirs) => {
        const vault = await localVault(dirs);
        const { heard, transport } = listener();
        const policy = await chatPolicy({ subscriptions: [chatSubscription({ chat: grant })] });
        const { Intake } = await api();
        const intake = new Intake({ vault, secrets: SECRETS, chat: new ChatPoster({ vault, tokens, transport }) });
        const { lines } = await logged(async () => {
          const body = derived('mention');
          const { signature, timestamp } = await signed(body);
          expectOutcome(await intake.deliver(policy, chatSubscription({ chat: grant }), signature, body, timestamp), 'candidate', undefined, `the mention under ${what}`);
          await posts(vault, grant.post === null ? 0 : 1);
        });
        if (heard.length !== sends) throw new Error(`I4: under ${what} the listener received ${String(heard.length)} requests, not ${String(sends)}`);
        const recorded = await vault.readChatPosts();
        if (grant.post === null && recorded.length !== 0) throw new Error('I4: a grant with no post recorded one');
        if (grant.post !== null && sends === 0 && (recorded[0]?.result?.outcome !== 'failed' || recorded[0].result.cause !== 'no-token')) {
          throw new Error(`I4: a post with its token unset was recorded as ${JSON.stringify(recorded)}`);
        }
        if (sends === 1 && heard[0]?.authorization !== `Bearer ${CHAT_TOKEN}`) throw new Error('I4: the post did not carry its token as a bearer');
        if (sends === 1 && heard.some((h) => h.body.includes(CHAT_TOKEN))) throw new Error("I4: the token is in a post's body");
        if ((await storeText(dirs.store)).includes(CHAT_TOKEN) || lines.includes(CHAT_TOKEN)) throw new Error('I4: the token reached a record or a log line');
      });
    }
  },
});

const POST_SAYS_DERIVED_STATUS_ONLY = runtime({
  id: 'I2.chat-post-says-derived-status-only',
  title: "a chat candidate's three posts, recorded, admitted and ended, each match their sentence byte for byte around the candidate's id, the run's id and an ending, go to the one address in the candidate's thread with no markup and no unfurl, carry none of the payload, and the ending posted is the one the runtime derives for the run",
  timeoutMs: 240_000,
  run: async () => {
    const { CHAT_POST_ADDRESS, chatPostText, createApiServer, readRunRecords } = await api();
    await withLine('r33-posts-', async (rig) => {
      const policy = await chatPolicy({ subscriptions: [chatSubscription({ chat: POSTING })] });
      const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
      await writeFile(policyFile, JSON.stringify(policy));
      const { heard, transport } = listener();
      const components = await rig.components({ driver: await stubDriver(), reviewer: await stubDriver({ family: 'other' }) });
      const server = createApiServer({ readiness: RIG_SCANNER, components, token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles, secrets: SECRETS, chatTokens: TOKENS, chatTransport: transport });
      const address = await server.listen(0, '127.0.0.1');
      const vault = await localVault(rig.dirs);
      try {
        const body = derived('mention-in-thread');
        const delivered = await fetch(`${address}/events/${MENTIONS}`, { method: 'POST', body, headers: await slackHeaders(body) });
        const { candidate } = await delivered.json() as { candidate: CandidateId };
        await posts(vault, 1);
        const req = await rig.request(components, { policy, candidate });
        const created = await fetch(`${address}/runs`, {
          method: 'POST',
          headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
          body: JSON.stringify({ workspace: req.workspace, baseCommit: req.baseCommit, requestedLevel: req.requestedLevel, artifacts: req.artifacts, approvedCostUsd: req.approvedCostUsd, candidate }),
        });
        const { runId } = await created.json() as { runId: RunId };
        if (created.status !== 201 && created.status !== 200) throw new Error(`I2: the run from the chat candidate answered ${String(created.status)}`);
        // The run is driven in the background; a run left waiting is cancelled, so it ends either way.
        let all = await posts(vault, 3);
        if (all.length < 3) {
          await fetch(`${address}/runs/${runId}/cancel`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } });
          all = await posts(vault, 3);
        }
        const { ending } = await readRunRecords(vault, runId);
        if (ending === 'unfinished') throw new Error('I2: the run did not end');
        const expected = [
          chatPostText('recorded', candidate, null, null),
          chatPostText('admitted', candidate, runId, null),
          chatPostText('ended', candidate, runId, ending),
        ];
        const thread = '1515449000.000100';
        const sent = heard.map((h) => JSON.parse(h.body) as Record<string, unknown>);
        if (heard.length !== 3 || heard.some((h) => h.address !== CHAT_POST_ADDRESS)) throw new Error(`I2: the listener heard ${JSON.stringify(heard.map((h) => h.address))}`);
        expected.forEach((text, i) => {
          const want = JSON.stringify({ channel: CHANNEL, thread_ts: thread, text, mrkdwn: false, unfurl_links: false, unfurl_media: false });
          if (heard[i]?.body !== want) throw new Error(`I2: post ${String(i + 1)} was ${String(heard[i]?.body)}, not ${want}`);
        });
        if (JSON.stringify(sent).includes(MARKER) || JSON.stringify(sent).includes(AUTHOR)) throw new Error('I2: the payload reached a post');
        if (all.some((p) => p.result?.outcome !== 'sent')) throw new Error(`I2: the posts were recorded as ${JSON.stringify(all)}`);
        const ended = all.find((p) => p.record.kind === 'ended');
        if (ended?.record.ending !== ending || ended.record.run !== runId) throw new Error(`I2: the ended post names ${JSON.stringify(ended?.record)}, not the derived ${ending}`);
      } finally {
        await server.close();
      }
    });
  },
});

const POST_CHANGES_NOTHING = runtime({
  id: 'I5.chat-post-changes-nothing',
  title: "a run's records, ending and report are byte for byte the same with its ending's post sent, failed, and not granted; a failed post is recorded with its cause and not sent again; a post whose record cannot be written is not sent",
  timeoutMs: 120_000,
  run: async () => {
    const { ChatPoster, cancelRun, readRunRecords, runReport } = await api();
    await withLine('r33-nothing-changes-', async (rig) => {
      const policy = await chatPolicy({ subscriptions: [chatSubscription({ chat: POSTING })] });
      const vault = await localVault(rig.dirs);
      const got = await deliver(vault, policy, derived('mention'));
      if (got.outcome !== 'candidate') throw new Error(`I5: the mention came to ${JSON.stringify(got)}`);
      const outcome = await admitFrom(rig, policy, got.candidate);
      if (!outcome.ok) throw new Error(`I5: the run was refused: ${JSON.stringify(outcome)}`);
      const components = await rig.components();
      const cancelled = await cancelRun({ runId: rig.runId, by: 'conformance', vault, workspaces: components.workspaces });
      if (!cancelled.ok) throw new Error(`I5: the cancel was refused: ${JSON.stringify(cancelled)}`);
      const snapshot = async (): Promise<string> => JSON.stringify({
        store: await storeBytes(rig.dirs.store),
        ending: (await readRunRecords(vault, rig.runId)).ending,
        report: await runReport(vault, components.workspaces, rig.runId),
      });
      const before = await snapshot();
      const notGranted = await chatPolicy({ subscriptions: [chatSubscription()] });
      const failing = listener(() => ({ status: 500, body: {} }));
      const sending = listener();
      const ended = (p: InstanceType<typeof ChatPoster>, under: Policy) => p.post(under, got.candidate, 'ended', rig.runId, 'cancelled');
      await ended(new ChatPoster({ vault, tokens: TOKENS, transport: sending.transport }), notGranted);
      if (sending.count() !== 0 || (await vault.readChatPosts()).length !== 0) throw new Error('I5: a post that was not granted was made or recorded');
      if ((await snapshot()) !== before) throw new Error("I5: a post not granted changed the run's records");
      await ended(new ChatPoster({ vault, tokens: TOKENS, transport: failing.transport }), policy);
      const failed = await vault.readChatPosts();
      if (failing.count() !== 1 || failed[0]?.result?.outcome !== 'failed' || failed[0].result.cause !== 'http') throw new Error(`I5: the failed post was recorded as ${JSON.stringify(failed)}`);
      if ((await snapshot()) !== before) throw new Error("I5: a failed post changed the run's records");
      // Not sent again: neither by a second call, nor by a poster whose transport would succeed.
      await ended(new ChatPoster({ vault, tokens: TOKENS, transport: failing.transport }), policy);
      await ended(new ChatPoster({ vault, tokens: TOKENS, transport: sending.transport }), policy);
      if (failing.count() !== 1 || sending.count() !== 0 || (await vault.readChatPosts()).length !== 1) throw new Error('I5: a failed post was sent again');
      // A post that is sent: the admitted post, which was never recorded, changes nothing either.
      await new ChatPoster({ vault, tokens: TOKENS, transport: sending.transport }).post(policy, got.candidate, 'admitted', rig.runId, null);
      if (sending.count() !== 1) throw new Error(`I5: the admitted post reached the listener ${String(sending.count())} times`);
      if ((await snapshot()) !== before) throw new Error("I5: a sent post changed the run's records");
      // A post whose record cannot be written is not sent.
      const refusing = new Proxy(vault, {
        get(target, key, receiver) {
          if (key === 'recordChatPost') return () => Promise.reject(new Error('the store refuses the write'));
          const value: unknown = Reflect.get(target, key, receiver);
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
      });
      const unwritten = listener();
      await new ChatPoster({ vault: refusing, tokens: TOKENS, transport: unwritten.transport }).post(policy, got.candidate, 'recorded', null, null);
      if (unwritten.heard.length !== 0) throw new Error('I5: a post whose record could not be written was sent');
    });
  },
});

export const R33_I2: readonly LocalAssertion[] = [RUN_NAMES_ITS_THREAD, POST_SAYS_DERIVED_STATUS_ONLY];
export const R33_I4: readonly LocalAssertion[] = [NEEDS_ITS_GRANT, TRUST_IS_THE_GRANTS, POST_NEEDS_ITS_GRANT];
export const R33_I5: readonly LocalAssertion[] = [SIGNATURE_VERIFIED_AND_FRESH, POST_CHANGES_NOTHING];
export const R33_I7: readonly LocalAssertion[] = [EXTRACTS_ITS_FIELDS_ONLY, STARTS_NOTHING, HANDSHAKE_ANSWERS_THE_SENDER_ALONE];
