/**
 * R30: a deploy's result as an observation, and a plan that names an
 * environment. Each assertion drives the real code: the policy validator, the
 * GitHub extractor, the API's intake and observation jobs over the filesystem
 * Vault, admission and the drafting line, and R2's derivation.
 *
 * The bodies are GitHub's own. `docs/proof/r30/deliveries.json` holds six
 * `deployment_status` deliveries captured from a scratch repository, each
 * with the signature GitHub sent, and the first assertion checks that
 * signature before it reads a field. A body an assertion needs that GitHub
 * was not asked for, naming a commit of the assertion's own checkout, is a
 * captured body with those fields replaced and nothing else touched.
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AdmissionOutcome, Intake, NightlyJobs, RunRequest } from '@olympus-ai/api';
import type { Policy, PolicyDocument, TriggerKind, TriggerPolicy, TriggerSchedule, TriggerSubscription } from '@olympus-ai/core';
import type { AdmittedPlan, ObservationPlan, ObservationRecord, ObservationSignal, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { approveAndResume, artifactsFor, awaiting, drafting, draftingPolicy, helloTests, lastAttempt } from './drafting.js';
import { ARTIFACTS, linePolicy, RIG_SCANNER, withLine, type LineRig } from './line.js';
import { withVaultDirs } from './local-vault.js';
import { CHECKS, DELIVERY_AGE_MS, ROUTE, RUN_A, RUN_B, WINDOW_MS, ago, kinds, mergedRun, repo, seedMerge, unusedSandbox, walkOn, type Rig } from './observe.js';
import { checkRun, readerOf } from './observe-plan.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');
const triggers = async () => import('@olympus-ai/triggers');

const SECRET_NAME = 'FACTORY_WEBHOOK_DEPLOYS';
const SECRET = 'conformance-deploys-secret-of-some-length';
const TOKEN = 'conformance-token-of-at-least-thirty-two-chars';
/** The text the capture put in each description, which no field holds. */
const MARKER = 'R30-MARKER';
const CLOSED_AGO = WINDOW_MS + DELIVERY_AGE_MS + 60_000;

/** The person whose token posted R30's six captured statuses: the producer every R30 check lists (R111). */
export const CAPTURED_POSTER = 'user:mikev10';

const subscription = (environments: string[]): TriggerSubscription => ({
  id: 'gh-deploys', kind: 'deploy-status', source: 'github', transport: 'signed-webhook', secret: SECRET_NAME, trustCeiling: 'owner', labels: [], environments, producers: [CAPTURED_POSTER], chat: null,
});
const DEPLOYS = subscription(['production']);
const WALK: TriggerSchedule = { id: 'observe', template: 'observe-history', at: '04:00' };

/** The observe route with `deploy-status` enabled and sent to `observe-signal`. */
const DEPLOY_ROUTE = {
  enabled: [...ROUTE.enabled, 'deploy-status'] as TriggerKind[],
  entryStation: { ...ROUTE.entryStation, 'deploy-status': 'intake' as const },
  taskTemplate: { ...ROUTE.taskTemplate, 'deploy-status': 'observe-signal' as const },
  maxAutonomy: { ...ROUTE.maxAutonomy, 'deploy-status': 0 as const },
  minAuthorTrust: { ...ROUTE.minAuthorTrust, 'deploy-status': 'anonymous' as const },
};

function deployTriggers(overrides: Partial<TriggerPolicy> = {}): TriggerPolicy {
  return {
    ...DEPLOY_ROUTE,
    narrowBelow: {},
    maxTriggerDepth: 2,
    budgetPerWindow: { runs: 20, windowMs: 3_600_000 },
    subscriptions: [CHECKS, DEPLOYS],
    schedules: [WALK],
    maxDeliveryAgeMs: DELIVERY_AGE_MS,
    candidateExpiryMs: 86_400_000,
    observe: { windowMs: WINDOW_MS },
    ...overrides,
  };
}

async function deployPolicy(overrides: Partial<TriggerPolicy> = {}): Promise<Policy> {
  return linePolicy({}, { triggers: deployTriggers(overrides) });
}

interface Captured {
  readonly commit: string;
  /** The capture's own phrase, made for it and guarding nothing. */
  readonly secret: string;
  readonly deliveries: ReadonlyArray<{ readonly state: string; readonly environment: string; readonly signature: string; readonly body: string }>;
}

function captured(): Captured {
  return JSON.parse(readFileSync(join(workspaceRoot(), 'docs', 'proof', 'r30', 'deliveries.json'), 'utf8')) as Captured;
}

function capturedBody(state: string): { readonly body: Buffer; readonly signature: string; readonly at: number } {
  const found = captured().deliveries.find((d) => d.state === state);
  if (found === undefined) throw new Error(`R30: docs/proof/r30/deliveries.json holds no ${state} delivery`);
  const parsed = JSON.parse(found.body) as { deployment_status: { created_at: string } };
  return { body: Buffer.from(found.body), signature: found.signature, at: Date.parse(parsed.deployment_status.created_at) };
}

type Body = Record<string, Record<string, unknown>>;

interface Change {
  readonly sha?: string;
  readonly state?: string;
  readonly environment?: string;
  readonly id?: unknown;
  /** The status's own time; `null` removes it. */
  readonly at?: string | null;
  readonly status?: Readonly<Record<string, unknown>>;
  readonly deployment?: Readonly<Record<string, unknown>>;
}

/** GitHub's captured success body with the named fields replaced. Its time is now unless given, to the second as GitHub writes one. */
function derived(change: Change = {}): Buffer {
  const base = JSON.parse(capturedBody('success').body.toString('utf8')) as Body;
  const status = { ...base.deployment_status, ...change.status };
  const deployment = { ...base.deployment, ...change.deployment };
  if (change.sha !== undefined) deployment.sha = change.sha;
  if (change.state !== undefined) status.state = change.state;
  if (change.environment !== undefined) {
    status.environment = change.environment;
    deployment.environment = change.environment;
  }
  if (change.id !== undefined) deployment.id = change.id;
  if (change.at === null) delete status.created_at;
  else status.created_at = change.at ?? new Date().toISOString().replace(/\.\d+Z$/u, 'Z');
  return Buffer.from(JSON.stringify({ ...base, deployment_status: status, deployment }));
}

interface DeployRig extends Rig {
  /** Delivers `body`, signed as GitHub signs one, to `to`; answers the outcome's name. */
  deliver(body: Buffer, to?: TriggerSubscription, policy?: Policy): Promise<string>;
}

/** The observe rig under the deploy policy. `at`, where given, is the intake's clock, for a captured body whose time is the capture's. */
async function withDeploys<T>(prefix: string, body: (rig: DeployRig) => Promise<T>, options: { readonly policy?: Policy; readonly at?: number; readonly checks?: ReturnType<typeof readerOf> } = {}): Promise<T> {
  const { Intake: IntakeClass, NightlyJobs: Jobs, SCANNERS } = await api();
  const { signBody } = await triggers();
  const { LocalVault } = await import('@olympus-ai/vault');
  return withVaultDirs(prefix, async (dirs, base) => {
    const vault: Vault = new LocalVault(dirs);
    const r = await repo(join(base, 'target'));
    const clock = { now: Date.now(), tick: 0 };
    const jobs: NightlyJobs = new Jobs({
      vault, sandbox: unusedSandbox(), workspaces: { root: join(base, 'trees'), user: { uid: 1000, gid: 1000 } }, limits: null, scanners: SCANNERS,
      target: { checkout: r.dir, branch: 'main', checks: options.checks ?? null }, now: () => (clock.now += clock.tick),
    });
    const at = options.at;
    const intake: Intake = new IntakeClass({ vault, secrets: (name) => (name === SECRET_NAME ? SECRET : undefined), jobs, ...(at === undefined ? {} : { now: () => at }) });
    const policy = options.policy ?? await deployPolicy();
    const deliver = async (bytes: Buffer, to: TriggerSubscription = DEPLOYS, under: Policy = policy): Promise<string> => {
      const outcome = await intake.deliver(under, to, signBody(bytes, SECRET), bytes);
      return outcome.outcome === 'refused' ? `refused:${outcome.cause}` : outcome.outcome;
    };
    return body({ vault, repo: r, jobs, intake, policy, clock, store: dirs.store, deliver });
  });
}

const deploySignals = (records: ReadonlyArray<{ record: ObservationRecord }>): Array<ObservationRecord & { signal: { kind: 'deploy' } }> =>
  kinds(records, 'deploy') as Array<ObservationRecord & { signal: { kind: 'deploy' } }>;

async function everyRecord(vault: Vault): Promise<string> {
  const runs = await Promise.all((await vault.listRuns()).map((id) => vault.readObservations(id)));
  return JSON.stringify({ beside: await vault.readObservations(null), runs, decisions: await vault.readTriggerDecisions(), refused: await vault.readRefusedDeliveryCounts() });
}

/** What the process wrote to its two streams while `work` ran. */
async function written(work: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const restore: Array<() => void> = [];
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream);
    stream.write = (chunk: unknown, ...rest: unknown[]): boolean => {
      chunks.push(typeof chunk === 'string' ? chunk : chunk instanceof Uint8Array ? Buffer.from(chunk).toString('utf8') : '');
      return Reflect.apply(original, stream, [chunk, ...rest]) as boolean;
    };
    restore.push(() => {
      stream.write = original;
    });
  }
  try {
    await work();
  } finally {
    for (const undo of restore) undo();
  }
  return chunks.join('');
}

// ---------------------------------------------------------------------------

const EXTRACTS_ITS_FIELDS_ONLY = runtime({
  id: 'I7.deploy-status-extracts-its-fields-only',
  title:
    "a deployment status GitHub signed yields exactly the kind's six fields, the sixth who posted it; its description, its URLs and the rest of its creator reach no record, decision or output; a field outside its class, and a body whose two environment fields differ, refuse the delivery",
  run: async () => {
    const { extractGithub, signatureVerifies, untrustedBody } = await triggers();
    const proof = captured();
    const both = subscription(['production', 'staging']);
    for (const state of ['success', 'failure', 'error']) {
      const delivery = capturedBody(state);
      // The fixture is the body GitHub signed: its own signature verifies under the capture's phrase, byte for byte.
      if (!signatureVerifies(delivery.body, delivery.signature, proof.secret)) throw new Error(`I7: the captured ${state} body does not carry the signature GitHub sent with it`);
      if (!delivery.body.toString('utf8').includes(MARKER)) throw new Error(`I7 control: the captured ${state} body carries no description to leave behind`);
      const out = extractGithub(both, untrustedBody(delivery.body, 'github:gh-deploys'), delivery.at, DELIVERY_AGE_MS);
      if (!out.ok) throw new Error(`I7: the captured ${state} body was not extracted: ${JSON.stringify(out)}`);
      const expected = JSON.parse(delivery.body.toString('utf8')) as { deployment: { id: number; sha: string }; deployment_status: { environment: string; creator: { login: string; type: string } }; repository: { full_name: string } };
      if (expected.deployment_status.creator.type !== 'User') throw new Error(`I7 control: the captured ${state} body's creator is not a person`);
      const wanted = {
        repository: expected.repository.full_name, commit: expected.deployment.sha, deployment: String(expected.deployment.id), state, environment: expected.deployment_status.environment,
        producer: `user:${expected.deployment_status.creator.login}`,
      };
      if (JSON.stringify(Object.entries(out.extracted).sort()) !== JSON.stringify(Object.entries(wanted).sort())) throw new Error(`I7: the ${state} body's fields are ${JSON.stringify(out.extracted)}, not ${JSON.stringify(wanted)}`);
      if (out.commit !== proof.commit || out.signedAt !== delivery.at || out.authorTrust !== 'anonymous') throw new Error(`I7: the ${state} body's commit, time or trust is ${JSON.stringify(out)}`);
    }
    const success = capturedBody('success');
    await withDeploys('r30-fields-', async (rig) => {
      let answers: string[] = [];
      const output = await written(async () => {
        answers = [await rig.deliver(success.body, both), await rig.deliver(capturedBody('failure').body, both), await rig.deliver(capturedBody('error').body, both)];
      });
      if (answers.some((a) => a !== 'observed')) throw new Error(`I7: the captured deliveries were answered ${JSON.stringify(answers)}`);
      const signals = deploySignals(await rig.vault.readObservations(null));
      if (signals.length !== 3 || signals.some((s) => s.signal.commit !== proof.commit || s.change !== proof.commit || s.runId !== null || s.signal.at.source !== 'provider-reported')) {
        throw new Error(`I7: the captured deliveries were recorded as ${JSON.stringify(signals)}`);
      }
      const stored = await everyRecord(rig.vault);
      for (const text of [MARKER, 'api.github.com', 'avatars.githubusercontent.com', '"login"', 'node_id']) {
        if (stored.includes(text)) throw new Error(`I7: '${text}', which is outside the kind's fields, reached a record`);
        if (output.includes(text)) throw new Error(`I7: '${text}', which is outside the kind's fields, was written to the process's output`);
      }
    }, { at: success.at + 60_000 });
    // Every field the kind does not read, filled: none reaches a record or the output, from a delivery recorded or one refused (codex-4).
    await withDeploys('r30-excluded-', async (rig) => {
      const filled = {
        status: { description: `${MARKER} description`, target_url: `https://${MARKER}.example.invalid/target`, log_url: `https://${MARKER}.example.invalid/log`, environment_url: `https://${MARKER}.example.invalid/site` },
        deployment: { ref: `${MARKER}-ref`, task: `${MARKER}-task`, description: `${MARKER} deployment`, payload: { note: `${MARKER} payload` }, original_environment: `${MARKER}-original` },
      };
      let answers: string[] = [];
      const output = await written(async () => {
        answers = [await rig.deliver(derived({ id: 71, ...filled })), await rig.deliver(derived({ id: 72, state: 'exploded', ...filled })), await rig.deliver(derived({ id: 73, sha: 'not a commit', ...filled }))];
      });
      if (JSON.stringify(answers) !== JSON.stringify(['observed', 'refused:schema', 'refused:schema'])) throw new Error(`I7: the filled deliveries were answered ${JSON.stringify(answers)}`);
      if ((await everyRecord(rig.vault)).includes(MARKER)) throw new Error("I7: a field outside the kind's six reached a record");
      if (output.includes(MARKER)) throw new Error("I7: a field outside the kind's six was written to the process's output");
    });
    await withDeploys('r30-class-', async (rig) => {
      const refusedAs = async (body: Buffer, what: string): Promise<void> => {
        const answer = await rig.deliver(body);
        if (answer !== 'refused:schema') throw new Error(`I7: ${what} was answered ${answer}, not refused as a schema defect`);
      };
      await refusedAs(derived({ sha: `${MARKER} not a commit` }), 'a commit outside its class');
      await refusedAs(derived({ id: `${MARKER} 12` }), 'a deployment id that is not a number');
      await refusedAs(derived({ deployment: { environment: 'staging' } }), 'a body whose status and deployment name different environments');
      if ((await rig.vault.readObservations(null)).length !== 0) throw new Error('I7: a refused delivery recorded an observation');
      if ((await everyRecord(rig.vault)).includes(MARKER)) throw new Error('I7: a refused value reached a record');
    });
  },
});

const NEEDS_ITS_GRANT = runtime({
  id: 'I4.deploy-status-needs-its-grant',
  title:
    "a deployment status for an id the policy does not list is refused before its body is read; with the kind not enabled it is refused not-enabled; for an environment the subscription does not list it is ignored with nothing extracted; a deploy-status subscription that lists no environment, and any other subscription that lists one, does not validate",
  timeoutMs: 60_000,
  run: async () => {
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    const { signBody } = await triggers();
    const policy = await deployPolicy();
    await withLine('r30-route-', async (rig) => {
      const { createApiServer } = await api();
      const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
      await writeFile(policyFile, JSON.stringify(policy));
      const server = createApiServer({ readiness: RIG_SCANNER, components: await rig.components(), token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles, secrets: (name) => (name === SECRET_NAME ? SECRET : undefined) });
      const address = await server.listen(0, '127.0.0.1');
      try {
        // Not JSON: a body that were read would be refused as a schema defect, with a record; one refused first leaves none.
        const junk = Buffer.from(`${MARKER} not json {`);
        const res = await fetch(`${address}/events/gh-deploys-elsewhere`, { method: 'POST', body: junk, headers: { 'x-hub-signature-256': signBody(junk, SECRET) } });
        await res.arrayBuffer();
        if (res.status !== 404) throw new Error(`I4: a delivery for an id the policy does not list answered ${String(res.status)}, not 404`);
        const vault = (await rig.components()).vault;
        if ((await vault.readTriggerDecisions()).length !== 0) throw new Error('I4: a delivery for an unlisted id wrote a decision');
      } finally {
        await server.close();
      }
    });
    await withDeploys('r30-grant-', async (rig) => {
      // The policy as a host that never validated it might hold it: the subscription is there and the kind is not enabled.
      const disabled = { ...policy, triggers: { ...policy.triggers, enabled: policy.triggers.enabled.filter((k) => k !== 'deploy-status') } } as Policy;
      const off = await rig.deliver(derived(), DEPLOYS, disabled);
      if (off !== 'refused:not-enabled') throw new Error(`I4: a deployment status with the kind not enabled was answered ${off}`);
      const unlisted = await rig.deliver(derived({ environment: 'staging', state: 'failure' }));
      if (unlisted !== 'ignored') throw new Error(`I4: a deployment to an environment the subscription does not list was answered ${unlisted}`);
      // Whatever its state: nothing about an environment that is not granted is judged.
      const unknown = await rig.deliver(derived({ environment: 'staging', state: 'exploded' }));
      if (unknown !== 'ignored') throw new Error(`I4: an unlisted environment's unknown state was answered ${unknown}, not ignored`);
      if ((await rig.vault.readObservations(null)).length !== 0) throw new Error('I4: a delivery with no grant recorded an observation');
      const stored = await everyRecord(rig.vault);
      if (stored.includes('staging') || stored.includes(MARKER)) throw new Error('I4: an environment that was not granted, or its text, reached a record');
      const control = await rig.deliver(derived({ id: 99 }));
      if (control !== 'observed') throw new Error(`I4 control: a deployment to a listed environment was answered ${control}`);
    });
    const doc = (subscriptions: unknown[]): PolicyDocument => ({
      ...DEFAULT_POLICY_DOCUMENT, triggers: { ...DEFAULT_POLICY_DOCUMENT.triggers, ...deployTriggers(), subscriptions: subscriptions as TriggerSubscription[] },
    });
    const whole = validatePolicyDocument(doc([CHECKS, DEPLOYS]));
    if (!whole.ok) throw new Error(`I4 control: the deploy route was refused: ${JSON.stringify(whole.defects)}`);
    const refusedAt = (subscriptions: unknown[], path: string, what: string): void => {
      const out = validatePolicyDocument(doc(subscriptions));
      if (out.ok || !out.defects.some((d) => d.path.startsWith(path))) throw new Error(`I4: ${what} validated, or was refused elsewhere: ${JSON.stringify(out.ok ? [] : out.defects)}`);
    };
    const { environments: _none, ...bare } = DEPLOYS;
    refusedAt([CHECKS, subscription([])], 'triggers.subscriptions[1].environments', 'a deploy-status subscription listing no environment');
    refusedAt([CHECKS, bare], 'triggers.subscriptions[1].environments', 'a deploy-status subscription with no environments key');
    refusedAt([{ ...CHECKS, environments: ['production'] }, DEPLOYS], 'triggers.subscriptions[0].environments', 'a ci-failure subscription listing an environment');
    refusedAt([CHECKS, subscription(['the production site'])], 'triggers.subscriptions[1].environments', 'an environment whose name holds a space');
    refusedAt([CHECKS, subscription(['production', 'production'])], 'triggers.subscriptions[1].environments', 'an environment listed twice');
    // A subscription written before the key existed lists none, and still validates.
    const { environments: _empty, ...older } = CHECKS;
    const before = validatePolicyDocument(doc([older, DEPLOYS]));
    if (!before.ok) throw new Error(`I4: a ci-failure subscription with no environments key was refused: ${JSON.stringify(before.defects)}`);
  },
});

const STATE_IS_CLOSED = runtime({
  id: 'I5.deploy-status-state-is-closed',
  title:
    'success, failure and error are recorded as themselves; a deployment status that is not final is ignored; a state the extractor does not know, and a body with no signed time or one it cannot read, are refused and never recorded as a success',
  run: async () => {
    const success = capturedBody('success');
    const both = subscription(['production', 'staging']);
    await withDeploys('r30-states-', async (rig) => {
      for (const state of ['success', 'failure', 'error']) {
        const answer = await rig.deliver(capturedBody(state).body, both);
        if (answer !== 'observed') throw new Error(`I5: GitHub's ${state} delivery was answered ${answer}`);
        // Each as itself: the state recorded is the one this delivery carried, for the deployment it named (codex-4).
        const sent = JSON.parse(capturedBody(state).body.toString('utf8')) as { deployment: { id: number }; deployment_status: { created_at: string } };
        const mine = deploySignals(await rig.vault.readObservations(null)).filter((s) => s.signal.state === state);
        if (mine.length !== 1 || mine[0]?.signal.deployment !== String(sent.deployment.id) || Date.parse(mine[0].signal.at.at) !== Date.parse(sent.deployment_status.created_at)) {
          throw new Error(`I5: GitHub's ${state} delivery was recorded as ${JSON.stringify(mine.map((m) => m.signal))}`);
        }
      }
      if (deploySignals(await rig.vault.readObservations(null)).length !== 3) throw new Error('I5: the three final states did not record three signals');
      for (const state of ['queued', 'in_progress', 'pending']) {
        const answer = await rig.deliver(capturedBody(state).body, both);
        if (answer !== 'ignored') throw new Error(`I5: GitHub's ${state} delivery was answered ${answer}, not ignored`);
      }
      if (deploySignals(await rig.vault.readObservations(null)).length !== 3) throw new Error('I5: a deployment status that is not final recorded a signal');
    }, { at: success.at + 60_000 });
    await withDeploys('r30-unknown-', async (rig) => {
      const refused = async (body: Buffer, what: string): Promise<void> => {
        const answer = await rig.deliver(body);
        if (answer !== 'refused:schema') throw new Error(`I5: ${what} was answered ${answer}, not refused`);
      };
      await refused(derived({ state: 'inactive' }), 'the inactive state, which GitHub sends no event for');
      await refused(derived({ state: 'succeeded' }), 'a state the extractor does not know');
      await refused(derived({ state: 'SUCCESS' }), 'a known state in another case');
      await refused(derived({ status: { state: 7 } }), 'a state that is not text');
      await refused(derived({ at: null }), 'a body with no signed time');
      await refused(derived({ at: 'yesterday' }), 'a body whose time cannot be read');
      const stale = await rig.deliver(derived({ at: new Date(Date.now() - DELIVERY_AGE_MS - 120_000).toISOString().replace(/\.\d+Z$/u, 'Z') }));
      if (stale !== 'refused:stale') throw new Error(`I5: a deployment status older than the policy's age was answered ${stale}`);
      // A time ahead of the clock by more than the age is as unreadable as one behind it (gemini-4).
      const ahead = await rig.deliver(derived({ id: 98, at: new Date(Date.now() + DELIVERY_AGE_MS + 120_000).toISOString().replace(/\.\d+Z$/u, 'Z') }));
      if (ahead !== 'refused:stale') throw new Error(`I5: a deployment status dated ahead of the clock was answered ${ahead}`);
      if ((await rig.vault.readObservations(null)).length !== 0) throw new Error('I5: a refused deployment status recorded a signal');
    });
  },
});

const STARTS_NOTHING = runtime({
  id: 'I7.deploy-status-starts-nothing',
  title:
    'under observe-signal a deployment status records one observation and no candidate and counts against no budget; a policy that routes the kind to any other template does not validate, and a host holding one all the same records no candidate',
  run: async () => {
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    // A budget of one candidate: three signals pass it, since none is a candidate.
    const tight = await deployPolicy({ budgetPerWindow: { runs: 1, windowMs: 3_600_000 } });
    await withDeploys('r30-nothing-', async (rig) => {
      // The budget's one place is taken by a candidate first, and a second is refused for it: the signals that follow pass a full budget (codex-4).
      const finding = { scanner: 'secret-scan', rule: 'r30-rule', path: 'a.ts', line: '1' };
      const first = await rig.intake.recordFinding(tight, WALK, 'r30-first', finding);
      const second = await rig.intake.recordFinding(tight, WALK, 'r30-second', { ...finding, line: '2' });
      if (!('id' in first) || !('none' in second) || second.none !== 'budget') throw new Error(`I7 control: the budget of one was not filled by one candidate: ${JSON.stringify({ first, second })}`);
      for (const id of [11, 12, 13]) {
        const answer = await rig.deliver(derived({ id }));
        if (answer !== 'observed') throw new Error(`I7: deployment ${String(id)} under a budget of one was answered ${answer}`);
      }
      const entries = (await rig.vault.readTriggerDecisions()).filter((e) => e.decision.source === DEPLOYS.id);
      if (entries.length !== 3 || entries.some((e) => e.candidate !== null || e.decision.outcome.kind !== 'observed')) throw new Error(`I7: the deliveries were decided ${JSON.stringify(entries.map((e) => e.decision.outcome))}`);
      if (deploySignals(await rig.vault.readObservations(null)).length !== 3) throw new Error('I7: three deployment statuses did not record three observations');
      if ((await rig.vault.listRuns()).length !== 0) throw new Error('I7: a deployment status started a run');
      // The validator refuses this route; a host that held it anyway still writes no candidate.
      const rerouted = { ...tight, triggers: { ...tight.triggers, taskTemplate: { ...tight.triggers.taskTemplate, 'deploy-status': 'intake-candidate' } } } as Policy;
      const answer = await rig.deliver(derived({ id: 14 }), DEPLOYS, rerouted);
      if (answer !== 'refused:not-enabled') throw new Error(`I7: a deployment status routed to intake-candidate was answered ${answer}`);
      if ((await rig.vault.readTriggerDecisions()).some((e) => e.decision.source === DEPLOYS.id && e.candidate !== null)) throw new Error('I7: a deployment status wrote a candidate');
    }, { policy: tight });
    const doc = (t: Partial<TriggerPolicy>): PolicyDocument => ({ ...DEFAULT_POLICY_DOCUMENT, triggers: { ...DEFAULT_POLICY_DOCUMENT.triggers, ...deployTriggers(), ...t } });
    const valid = validatePolicyDocument(doc({}));
    if (!valid.ok) throw new Error(`I7 control: the deploy route was refused: ${JSON.stringify(valid.defects)}`);
    for (const template of ['intake-candidate', 'bug-fix', 'observe-history', 'nightly-integrity'] as const) {
      const out = validatePolicyDocument(doc({ taskTemplate: { ...DEPLOY_ROUTE.taskTemplate, 'deploy-status': template } }));
      if (out.ok || !out.defects.some((d) => d.path === 'triggers.taskTemplate.deploy-status')) throw new Error(`I7: deploy-status routed to ${template} validated, or was refused elsewhere: ${JSON.stringify(out.ok ? [] : out.defects)}`);
    }
  },
});

const ATTRIBUTED_BY_COMMIT = runtime({
  id: 'I2.deploy-signal-attributed-by-commit',
  title:
    "a deploy signal whose commit is a run's recorded merge commit is that run's whatever its other fields say, and any other is kept beside the runs",
  run: async () => {
    await withDeploys('r30-commit-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      const b = await rig.repo.merge('feature-b', { 'd.txt': 'd\n' }, 'Add d');
      await seedMerge(rig.vault, RUN_A, a, ago(10_000));
      await seedMerge(rig.vault, RUN_B, b, ago(10_000));
      // Every field but the commit names B.
      const answered = await rig.deliver(derived({
        sha: a, state: 'failure',
        deployment: { ref: `factory/${RUN_B}`, payload: { run: RUN_B, commit: b }, description: `deploys ${RUN_B}` },
        status: { description: `run ${RUN_B} at ${b}`, target_url: `https://deploys.example.invalid/${RUN_B}` },
      }));
      if (answered !== 'observed') throw new Error(`I2: the signal was answered ${answered}`);
      const onA = deploySignals(await rig.vault.readObservations(RUN_A));
      if (onA.length !== 1 || onA[0]?.signal.state !== 'failure' || onA[0].signal.environment !== 'production' || onA[0].change !== a) throw new Error(`I2: the signal was not recorded against A by its commit: ${JSON.stringify(onA)}`);
      if ((await rig.vault.readObservations(RUN_B)).length !== 0) throw new Error('I2: fields naming B attributed a deploy signal to B');
      const stray = await rig.repo.commit({ 'b.txt': 'b, straight onto main\n' }, 'direct');
      await rig.deliver(derived({ sha: stray, id: 21 }));
      const beside = deploySignals(await rig.vault.readObservations(null));
      if (beside.length !== 1 || beside[0]?.runId !== null || beside[0].change !== stray) throw new Error(`I2: a commit no run merged was not kept beside the runs: ${JSON.stringify(beside)}`);
      if ((await everyRecord(rig.vault)).includes(`factory/${RUN_B}`)) throw new Error("I2: the body's text naming a run reached a record");
    });
  },
});

// ---------------------------------------------------------------------------

/** A plan of environments alone. */
const plan = (works: string, regressed: string = works): ObservationPlan => ({ works: [{ deploy: works }], regressed: [{ deploy: regressed }], rollback: { regressed: [0], consecutive: 1 } });
const supplied = (p: ObservationPlan): AdmittedPlan => ({ source: 'supplied', file: { path: 'observation.json', sha256: '0'.repeat(64) }, plan: p });

async function planRequest(rig: LineRig, policy: Policy, p: unknown): Promise<RunRequest> {
  await writeFile(join(rig.dirs.artifacts, 'observation.json'), JSON.stringify(p));
  return rig.request(await rig.components(), { policy, artifacts: { ...ARTIFACTS, observationPlan: 'observation.json' } });
}

function refusedNaming(outcome: AdmissionOutcome, path: string, code: string, naming: string, context: string): void {
  if (outcome.ok || outcome.reason !== 'invalid-request' || !outcome.problems.some((p) => p.path === path && p.code === code && p.message.includes(naming))) {
    throw new Error(`I5: ${context} was ${outcome.ok ? 'admitted' : JSON.stringify(outcome)}, not refused at ${path} as ${code} naming ${naming}`);
  }
}

const ENVIRONMENT_NEEDS_A_SUBSCRIPTION = runtime({
  id: 'I5.plan-environment-needs-a-subscription',
  title:
    'a plan naming an environment no enabled deploy-status subscription lists is refused at admission naming the environment, and a drafted one is sent back naming it; a plan naming a listed environment is admitted; a rollback condition over more than one commit that names an environment is refused',
  timeoutMs: 120_000,
  run: async () => {
    const { admitRun, planDraftPath, ungrantedEnvironments } = await api();
    const granting = await deployPolicy();
    await withLine('r30-admit-', async (rig) => {
      refusedNaming(await admitRun(await planRequest(rig, granting, plan('staging', 'production'))), 'observationPlan.works[0]', 'not-subscribed', "'staging'", 'a plan naming an environment no subscription lists');
      // The route `observe.ts` ships, which enables no deploy-status at all: no environment can be named under it.
      const none = await linePolicy({}, { triggers: deployTriggers({ ...ROUTE, subscriptions: [CHECKS] }) });
      refusedNaming(await admitRun(await planRequest(rig, none, plan('production'))), 'observationPlan.regressed[0]', 'not-subscribed', "'production'", 'a plan naming an environment under a policy with no deploy subscription');
      // Every entry is held to it, not the first of a list: an ungranted environment after a check and a granted one is named where it stands (codex-4).
      const later: ObservationPlan = { works: [{ app: 'github-actions', name: 'test' }, { deploy: 'production' }, { deploy: 'staging' }], regressed: [{ deploy: 'production' }, { deploy: 'preview' }], rollback: { regressed: [0], consecutive: 1 } };
      const laterOut = await admitRun(await planRequest(rig, granting, later));
      refusedNaming(laterOut, 'observationPlan.works[2]', 'not-subscribed', "'staging'", 'a plan whose third entry names an unlisted environment');
      refusedNaming(laterOut, 'observationPlan.regressed[1]', 'not-subscribed', "'preview'", 'a plan whose second regressed entry names an unlisted environment');
      // A subscription whose kind is not enabled delivers nothing, so it grants nothing. The validator refuses such a policy whole, so admission
      // refuses the run for its policy; the plan's own check holds the same line for a host that held one all the same (gemini-4).
      const disabled = { ...granting, triggers: { ...granting.triggers, enabled: granting.triggers.enabled.filter((k) => k !== 'deploy-status') } } as Policy;
      const off = await admitRun(await planRequest(rig, disabled, plan('production')));
      if (off.ok) throw new Error('I5: a plan naming an environment whose subscription is not enabled was admitted');
      const named = ungrantedEnvironments(plan('production'), disabled.triggers);
      if (JSON.stringify(named) !== JSON.stringify([{ role: 'works', index: 0, environment: 'production' }, { role: 'regressed', index: 0, environment: 'production' }])) {
        throw new Error(`I5: with the kind not enabled its subscription granted ${JSON.stringify(named)}`);
      }
      if (ungrantedEnvironments(plan('production'), granting.triggers).length !== 0) throw new Error('I5 control: an enabled subscription listing the environment did not grant it');
      const over = await admitRun(await planRequest(rig, granting, { ...plan('production'), rollback: { regressed: [0], consecutive: 2 } }));
      if (over.ok || over.reason !== 'invalid-request' || !over.problems.some((p) => p.path === 'observationPlan.rollback.consecutive' && p.code === 'invalid-plan')) {
        throw new Error(`I5: a rollback condition naming an environment over two commits was ${over.ok ? 'admitted' : JSON.stringify(over)}`);
      }
      const spaced = await admitRun(await planRequest(rig, granting, { ...plan('production'), works: [{ deploy: 'the production site' }] }));
      if (spaced.ok || spaced.reason !== 'invalid-request' || !spaced.problems.some((p) => p.path === 'observationPlan.works[0]' && p.code === 'invalid-plan')) {
        throw new Error(`I5: an environment whose name holds a space was ${spaced.ok ? 'admitted' : JSON.stringify(spaced)}`);
      }
      const admitted = await admitRun(await planRequest(rig, granting, plan('production')));
      if (!admitted.ok) throw new Error(`I5 control: a plan naming a listed environment was refused: ${JSON.stringify(admitted)}`);
    });
    await withLine('r30-drafted-', async (rig) => {
      const policy = { ...(await draftingPolicy()), triggers: granting.triggers };
      const path = planDraftPath(rig.runId);
      const r = await drafting(rig, {
        tests: (attempt, id) => ({ ...helloTests(id), [planDraftPath(id)]: JSON.stringify(attempt === 1 ? plan('staging', 'production') : plan('production')) }),
        checks: readerOf(() => []),
      });
      const admission = await admitRun(await r.request({ policy, artifacts: { ...artifactsFor(true, true), observationPlan: 'draft' } }));
      if (!admission.ok) throw new Error(`I5 control: a run that drafts its plan was refused at admission: ${JSON.stringify(admission)}`);
      awaiting(await admission.admitted.drive(), 'spec:1', 'a drafted spec');
      const spec = lastAttempt(await rig.state(), 'spec');
      awaiting(await approveAndResume(rig, r, 'spec:1', spec.sha256 ?? ''), 'test-design:1', 'a drafted plan naming a listed environment');
      const attempts = (await rig.state()).drafts['test-design']?.attempts ?? [];
      const back = attempts[0]?.sentBack;
      if (back?.by !== 'runtime' || back.problems.length !== 1 || back.problems[0]?.path !== `${path}#plan.works[0]` || back.problems[0].code !== 'not-subscribed' || !(back.problems[0].message ?? '').includes("'staging'")) {
        throw new Error(`I5: a drafted plan naming an environment no subscription lists was not sent back for it alone, by name: ${JSON.stringify(back)}`);
      }
      if (attempts.length !== 2 || attempts[1]?.sentBack != null) throw new Error(`I5: a drafted plan naming a listed environment was sent back: ${JSON.stringify(attempts[1]?.sentBack)}`);
    });
  },
});

type PlannedDeploy = ObservationRecord & { signal: Extract<ObservationSignal, { kind: 'plan-signal'; environment: string }> };

async function plannedOn(vault: Vault): Promise<PlannedDeploy[]> {
  return kinds(await vault.readObservations(RUN_A), 'plan-signal').filter((o) => o.signal.kind === 'plan-signal' && 'environment' in o.signal) as PlannedDeploy[];
}

const second = (msAgo: number): string => new Date(Date.now() - msAgo).toISOString().replace(/\.\d+Z$/u, 'Z');

const MISSING_IS_NOT_WORKING = runtime({
  id: 'I5.plan-deploy-missing-is-not-working',
  title:
    "with no deploy signal for a named environment the entry is missing, never working; a signal recorded after the window closed is not counted; a success followed by an error is regressed and an error followed by a success is working; a failed deploy is counted apart and leaves the change's outcome and the escaped rate as they were",
  timeoutMs: 120_000,
  run: async () => {
    const { deriveOutcomes } = await api();
    const mergedAt = ago(CLOSED_AGO);
    await withDeploys('r30-missing-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(plan('production')));
      // Another environment's success, and this environment's on another commit, say nothing about production on the merge commit.
      const stray = await rig.repo.commit({ 'b.txt': 'b, later\n' }, 'Edit b');
      await rig.deliver(derived({ sha: stray, id: 31 }));
      if (await rig.deliver(derived({ sha: a, id: 30, environment: 'staging' }), subscription(['production', 'staging'])) !== 'observed') throw new Error("I5 control: another environment's success on the merge commit was not recorded");
      const record = await walkOn(rig, '2026-12-10');
      if (record.outcome.kind !== 'completed') throw new Error(`I5: the walk was refused: ${JSON.stringify(record.outcome)}`);
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'missing' || o.signal.deployment !== null || o.signal.state !== null || o.signal.at.source !== 'runtime' || o.signal.environment !== 'production')) {
        throw new Error(`I5: with no signal the plan was judged ${JSON.stringify(read.map((o) => o.signal))}`);
      }
      if (kinds(await rig.vault.readObservations(RUN_A), 'window-closed').length !== 1) throw new Error('I5: the window did not close over a missing entry');
      // After the close, on the runtime's clock: recorded, and counted nowhere.
      rig.clock.now += 5_000;
      if (await rig.deliver(derived({ sha: a, id: 32 })) !== 'observed' || await rig.deliver(derived({ sha: a, id: 33, state: 'failure' })) !== 'observed') throw new Error('I5 control: the late deliveries were not recorded');
      await walkOn(rig, '2026-12-11');
      const after = await plannedOn(rig.vault);
      if (after.length !== 2 || after.some((o) => o.signal.status !== 'missing')) throw new Error(`I5: a signal recorded after the close changed the judgement: ${JSON.stringify(after.map((o) => o.signal))}`);
      const o = deriveOutcomes([await mergedRun(rig.vault, RUN_A, mergedAt, a)]);
      if (o.safety.observed.deployFailures.line !== 0) throw new Error(`I5: a failed deploy recorded after the close was counted: ${JSON.stringify(o.safety.observed.deployFailures)}`);
      const reading = o.safety.observed.plans[RUN_A];
      if (reading?.missing !== 2 || reading.working !== 0) throw new Error(`I5: R2 reads the plan as ${JSON.stringify(o.safety.observed.plans[RUN_A])}`);
    });
    await withDeploys('r30-regressed-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(plan('production')));
      const without = deriveOutcomes([await mergedRun(rig.vault, RUN_A, mergedAt, a)]);
      // Delivered out of order: the error is the later status by its own signed time.
      // And the later status has the smaller deployment id: the signed time decides before the id does (gemini-4).
      await rig.deliver(derived({ sha: a, id: 42, state: 'error', at: second(60_000) }));
      await rig.deliver(derived({ sha: a, id: 43, state: 'success', at: second(120_000) }));
      await walkOn(rig, '2026-12-10');
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'regressed' || o.signal.deployment !== '42' || o.signal.state !== 'error' || o.signal.at.source !== 'provider-reported')) {
        throw new Error(`I5: a success followed by an error was judged ${JSON.stringify(read.map((o) => o.signal))}`);
      }
      const met = kinds(await rig.vault.readObservations(RUN_A), 'rollback-condition-met');
      if (met.length !== 1 || met[0]?.signal.kind !== 'rollback-condition-met' || JSON.stringify(met[0].signal.checks) !== JSON.stringify([{ deploy: 'production' }]) || JSON.stringify(met[0].signal.commits) !== JSON.stringify([a])) {
        throw new Error(`I5: the rollback condition naming the environment was recorded as ${JSON.stringify(met)}`);
      }
      const o = deriveOutcomes([await mergedRun(rig.vault, RUN_A, mergedAt, a)]);
      if (o.safety.observed.deployFailures.line !== 1) throw new Error(`I5: the failed deploy was counted ${JSON.stringify(o.safety.observed.deployFailures)}, not once`);
      // The same store without the signals closes no window, so the rate is compared with a clean close of the same change.
      if (o.safety.observed.perRun[RUN_A] !== 'clean' || o.safety.escapedFalseDone.kind !== 'rate' || o.safety.escapedFalseDone.count !== 0 || o.safety.observed.checkFailures.line !== 0 || o.safety.observed.changeFailure.line.kind !== 'rate' || o.safety.observed.changeFailure.line.count !== 0) {
        throw new Error(`I5: a failed deploy changed the change's outcome or a rate: ${JSON.stringify({ perRun: o.safety.observed.perRun, escaped: o.safety.escapedFalseDone })}`);
      }
      if (without.safety.observed.deployFailures.line !== 0) throw new Error('I5 control: the store counted a failed deploy before one was delivered');
    });
    // One deployment, one signed second, the failure delivered first: when a delivery arrived is not GitHub's word on order, so the success that came later does not stand over it (codex-1, gemini-1).
    await withDeploys('r30-same-second-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(plan('production')));
      const at = second(60_000);
      rig.clock.tick = 7;
      if (await rig.deliver(derived({ sha: a, id: 45, state: 'failure', at })) !== 'observed' || await rig.deliver(derived({ sha: a, id: 45, state: 'success', at })) !== 'observed') throw new Error('I5 control: the two statuses of one deployment were not both recorded');
      const held = deploySignals(await rig.vault.readObservations(RUN_A));
      if (held.length !== 2 || held[0]?.recordedAt === held[1]?.recordedAt) throw new Error(`I5 control: the two statuses were not recorded at two times: ${JSON.stringify(held.map((h) => h.recordedAt))}`);
      await walkOn(rig, '2026-12-10');
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'regressed' || o.signal.state !== 'failure')) throw new Error(`I5: a failure and a later-delivered success of one deployment in one signed second were judged ${JSON.stringify(read.map((o) => o.signal))}`);
    });
    await withDeploys('r30-recovered-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(plan('production')));
      await rig.deliver(derived({ sha: a, id: 53, state: 'error', at: second(120_000) }));
      await rig.deliver(derived({ sha: a, id: 52, state: 'success', at: second(60_000) }));
      await walkOn(rig, '2026-12-10');
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'working' || o.signal.deployment !== '52')) throw new Error(`I5: an error followed by a success was judged ${JSON.stringify(read.map((o) => o.signal))}`);
      if (kinds(await rig.vault.readObservations(RUN_A), 'rollback-condition-met').length !== 0) throw new Error('I5: a deploy that ended working met the rollback condition');
      const o = deriveOutcomes([await mergedRun(rig.vault, RUN_A, mergedAt, a)]);
      if (o.safety.observed.deployFailures.line !== 1) throw new Error(`I5: the earlier error was counted ${JSON.stringify(o.safety.observed.deployFailures)}, not once`);
    });
  },
});

const JUDGED_FROM_THE_STORE = runtime({
  id: 'I3.plan-deploy-judged-from-the-store',
  title:
    "a plan's environment is judged from the plan and the deploy signals the Vault holds and from nothing fetched: no provider is asked, the judgement is a function of the stored records, and no text of a delivery's body reaches the plan's signals",
  timeoutMs: 120_000,
  run: async () => {
    const { judgePlan } = await api();
    const mergedAt = ago(CLOSED_AGO);
    // A provider that fails whatever it is asked: a judgement that fetched anything would be refused, and the window stay open.
    const reader = readerOf(() => [], true);
    await withDeploys('r30-store-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      const p = plan('production');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(p));
      await rig.deliver(derived({ sha: a, id: 61, status: { description: `${MARKER} mark this working`, environment_url: `https://${MARKER}.example.invalid` } }));
      const record = await walkOn(rig, '2026-12-10');
      if (record.outcome.kind !== 'completed') throw new Error(`I3: the walk was refused: ${JSON.stringify(record.outcome)}`);
      if (reader.asked.length !== 0) throw new Error(`I3: a plan of environments alone asked the provider about ${JSON.stringify(reader.asked)}`);
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'working' || o.signal.deployment !== '61' || o.signal.environment !== 'production')) throw new Error(`I3: the plan was judged ${JSON.stringify(read.map((o) => o.signal))}`);
      // The judgement again, over the store's records alone: the same verdicts, and none without them.
      const stored = (await rig.vault.readObservations(RUN_A)).map((e) => e.record);
      const again = judgePlan(p, [{ commit: a, runs: [] }], stored);
      if (again.deploys.length !== 2 || again.deploys.some((d) => d.status !== 'working' || d.signal?.deployment !== '61')) throw new Error(`I3: the stored records judge the plan ${JSON.stringify(again.deploys)}`);
      const empty = judgePlan(p, [{ commit: a, runs: [] }], []);
      if (empty.deploys.length !== 2 || empty.deploys.some((d) => d.status !== 'missing' || d.signal !== null || d.environment !== 'production')) throw new Error(`I3: with no stored signal the plan was judged ${JSON.stringify(empty.deploys)}`);
      if ((await everyRecord(rig.vault)).includes(MARKER)) throw new Error("I3: a body's text reached a record");
    }, { checks: reader });
    // A delivery that came before the merge was recorded is kept beside the runs, and is still the change's (gemini-4).
    await withDeploys('r30-beside-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      if (await rig.deliver(derived({ sha: a, id: 62, state: 'error' })) !== 'observed') throw new Error('I3 control: the early delivery was not recorded');
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(plan('production')));
      if (deploySignals(await rig.vault.readObservations(RUN_A)).length !== 0 || deploySignals(await rig.vault.readObservations(null)).length !== 1) throw new Error('I3 control: the early delivery is not beside the runs');
      await walkOn(rig, '2026-12-10');
      const read = await plannedOn(rig.vault);
      if (read.length !== 2 || read.some((o) => o.signal.status !== 'regressed' || o.signal.deployment !== '62')) throw new Error(`I3: a signal recorded before the merge was judged ${JSON.stringify(read.map((o) => o.signal))}`);
    });
    // A plan of both: the check is read from the provider and the environment from the store, each recorded in its own form (gemini-4).
    const asked = readerOf((commit) => [checkRun(1, commit, 'test', 'success')]);
    await withDeploys('r30-mixed-', async (rig) => {
      const a = await rig.repo.merge('feature-a', { 'c.txt': 'c\n' }, 'Add c');
      const mixed: ObservationPlan = { works: [{ app: 'github-actions', name: 'test' }, { deploy: 'production' }], regressed: [{ deploy: 'production' }], rollback: { regressed: [0], consecutive: 1 } };
      await seedMerge(rig.vault, RUN_A, a, mergedAt, supplied(mixed));
      await rig.deliver(derived({ sha: a, id: 63, state: 'failure' }));
      const record = await walkOn(rig, '2026-12-10');
      if (record.outcome.kind !== 'completed') throw new Error(`I3: the walk over a plan of both was refused: ${JSON.stringify(record.outcome)}`);
      if (!asked.asked.includes(a)) throw new Error('I3 control: a plan naming a check did not ask the provider about the merge commit');
      const all = kinds(await rig.vault.readObservations(RUN_A), 'plan-signal').map((o) => o.signal);
      const ofCheck = all.filter((x) => x.kind === 'plan-signal' && 'check' in x);
      const ofDeploy = await plannedOn(rig.vault);
      if (ofCheck.length !== 1 || ofCheck[0]?.kind !== 'plan-signal' || ofCheck[0].status !== 'working') throw new Error(`I3: the plan's check was judged ${JSON.stringify(ofCheck)}`);
      if (ofDeploy.length !== 2 || ofDeploy.some((o) => o.signal.status !== 'regressed' || o.signal.deployment !== '63')) throw new Error(`I3: the plan's environment was judged ${JSON.stringify(ofDeploy.map((o) => o.signal))}`);
    }, { checks: asked });
  },
});

// ---------------------------------------------------------------------------
// R111: who posted a deployment status, and the producers a subscription lets through. The fixtures are
// `docs/proof/r111/deliveries.json`: statuses a workflow posted with its own token, and one a person posted on a
// deployment the workflow created, each with the signature GitHub sent, beside R30's six a person posted.

/** The app every workflow posts as: a subscription may not list it, and the extractor still reads it as itself. */
const WORKFLOW_AS_PRODUCER = 'app:github-actions';

interface Posted {
  readonly body: Buffer;
  readonly signature: string;
  /** The status's own time, ms. */
  readonly at: number;
}

function capturedR111(): { readonly secret: string; readonly deliveries: ReadonlyArray<{ readonly event: string; readonly signature: string; readonly body: string }> } {
  return JSON.parse(readFileSync(join(workspaceRoot(), 'docs', 'proof', 'r111', 'deliveries.json'), 'utf8')) as {
    readonly secret: string; readonly deliveries: ReadonlyArray<{ readonly event: string; readonly signature: string; readonly body: string }>;
  };
}

/** R111's captured status in `state` whose status creator has `login`, checked against the signature GitHub sent with it. */
async function postedBy(login: string, state: string): Promise<Posted> {
  const { signatureVerifies } = await triggers();
  const proof = capturedR111();
  for (const d of proof.deliveries) {
    if (d.event !== 'deployment_status') continue;
    const parsed = JSON.parse(d.body) as { deployment_status: { state: string; created_at: string; creator: { login: string } } };
    if (parsed.deployment_status.state !== state || parsed.deployment_status.creator.login !== login) continue;
    const body = Buffer.from(d.body);
    if (!signatureVerifies(body, d.signature, proof.secret)) throw new Error(`R111: the captured ${state} status ${login} posted does not carry the signature GitHub sent with it`);
    return { body, signature: d.signature, at: Date.parse(parsed.deployment_status.created_at) };
  }
  throw new Error(`R111: docs/proof/r111/deliveries.json holds no ${state} status posted by ${login}`);
}

/** A captured body with its status's creator, and anything else on the status, replaced; nothing else touched. */
function withCreator(posted: Posted, creator: Readonly<Record<string, unknown>> | null, status: Readonly<Record<string, unknown>> = {}): Buffer {
  const base = JSON.parse(posted.body.toString('utf8')) as Body;
  const next: Record<string, unknown> = { ...base.deployment_status, ...status };
  if (creator === null) {
    if (!Object.hasOwn(status, 'creator')) delete next.creator;
  } else next.creator = { ...(base.deployment_status?.creator as Record<string, unknown>), ...creator };
  return Buffer.from(JSON.stringify({ ...base, deployment_status: next }));
}

const listing = (producers: string[]): TriggerSubscription => ({ ...DEPLOYS, producers });

const deploysWith = (rig: DeployRig): Promise<Array<ObservationRecord & { signal: { kind: 'deploy' } }>> => rig.vault.readObservations(null).then(deploySignals);

const LISTED_PRODUCER = runtime({
  id: 'I3.deploy-status-from-a-listed-producer',
  title:
    "a signed status for a granted environment from a producer the subscription does not list records nothing, whatever its state: another app or another person, any producer under an empty list, and the workflow's own success even where a list names its app; one from a listed producer, in any case GitHub would hold it to, is recorded with its producer; a person whose login is a listed app's slug, or who posted through an app, is not let through as the app",
  timeoutMs: 60_000,
  run: async () => {
    const { extractGithub, untrustedBody } = await triggers();
    const workflow = await postedBy('github-actions[bot]', 'success');
    const workflowFailed = await postedBy('github-actions[bot]', 'failure');
    const person = await postedBy('mikev10', 'error');
    const extract = (posted: Posted, to: TriggerSubscription): ReturnType<typeof extractGithub> =>
      extractGithub(to, untrustedBody(posted.body, 'github:gh-deploys'), posted.at, DELIVERY_AGE_MS);
    // The extractor's reading, on GitHub's own bytes: the workflow's bot is an app, the person is a person, and the
    // person's status on the workflow's deployment is the person's, read from the status and not the deployment.
    const asPerson = extract(person, listing([CAPTURED_POSTER]));
    if (!asPerson.ok || asPerson.extracted.producer !== CAPTURED_POSTER) throw new Error(`I3: the person's captured status was read as ${JSON.stringify(asPerson)}, not as ${CAPTURED_POSTER}`);
    // GitHub holds a login unique without regard to case: the person listed in another case is the person, recorded as GitHub wrote them.
    const anyCase = extract(person, listing(['user:MikeV10']));
    if (!anyCase.ok || anyCase.extracted.producer !== CAPTURED_POSTER) throw new Error(`I3: the person listed in another case was read as ${JSON.stringify(anyCase)}`);
    for (const [what, out] of [
      ["the workflow's success, under a subscription that lists only the person", extract(workflow, DEPLOYS)],
      ["the workflow's failure, under a subscription that lists only the person", extract(workflowFailed, DEPLOYS)],
      // Within one kind: another app, and another person, are not the listed one (codex-2).
      ["the workflow's success, under a subscription that lists another app", extract(workflow, listing(['app:vercel']))],
      ["the person's status, under a subscription that lists another person", extract(person, listing(['user:mikev11']))],
      // An empty list lets nothing through, however it reached the extractor (gemini-1).
      ["the person's status, under a subscription that lists no producer", extract(person, listing([]))],
      ["the workflow's success, under a subscription that lists no producer", extract(workflow, listing([]))],
      // The validator refuses the workflow's app; a subscription that was never validated cannot let it through either (codex-4, gemini-4).
      ["the workflow's success, under a subscription that lists the workflow's app", extract(workflow, listing([WORKFLOW_AS_PRODUCER]))],
      ["the workflow's success, under a subscription that lists the workflow's app in another case", extract(workflow, listing(['app:GitHub-Actions']))],
      ["the person's status, under a subscription that lists an app of the person's login", extract(person, listing(['app:mikev10']))],
    ] as const) {
      if (out.ok || out.outcome !== 'ignored') throw new Error(`I3: ${what} was ${JSON.stringify(out)}, not ignored`);
    }
    // Through the intake, on the captured bytes: unlisted records nothing, listed records the producer.
    await withDeploys('r111-workflow-', async (rig) => {
      const answer = await rig.deliver(workflow.body);
      if (answer !== 'ignored') throw new Error(`I3: the workflow's own success for a granted environment was answered ${answer}, not ignored`);
      const asAnotherApp = await rig.deliver(workflowFailed.body, listing(['app:vercel']));
      if (asAnotherApp !== 'ignored') throw new Error(`I3: the workflow's failure under a subscription listing another app was answered ${asAnotherApp}, not ignored`);
      if ((await deploysWith(rig)).length !== 0) throw new Error("I3: the workflow's own success for a granted environment recorded a signal");
      if ((await everyRecord(rig.vault)).includes('github-actions')) throw new Error('I3: an unlisted producer reached a record');
    }, { at: workflow.at + 60_000 });
    await withDeploys('r111-person-', async (rig) => {
      const answer = await rig.deliver(person.body);
      if (answer !== 'observed') throw new Error(`I3: the listed person's captured status was answered ${answer}`);
      const signals = await deploysWith(rig);
      if (signals.length !== 1 || signals[0]?.signal.producer !== CAPTURED_POSTER || signals[0].signal.state !== 'error') {
        throw new Error(`I3: the listed person's status was recorded as ${JSON.stringify(signals.map((s) => s.signal))}`);
      }
    }, { at: person.at + 60_000 });
    await withDeploys('r111-slug-', async (rig) => {
      const answer = await rig.deliver(person.body, listing(['app:mikev10']));
      if (answer !== 'ignored') throw new Error(`I3: a person whose login is a listed app's slug was answered ${answer}, not ignored`);
      if ((await deploysWith(rig)).length !== 0) throw new Error("I3: a person whose login is a listed app's slug recorded a signal");
    }, { at: person.at + 60_000 });
    // A platform's app, as GitHub names one (vercel[bot], type Bot, in the statuses D-R111-01 read): the workflow's
    // captured body with its creator replaced and nothing else touched. Listed, it is recorded as the app.
    await withDeploys('r111-platform-', async (rig) => {
      const platform = listing(['app:vercel']);
      const answers = [
        await rig.deliver(withCreator(workflow, { login: 'vercel[bot]', type: 'Bot' }), platform),
        // The person `vercel` is not the app `vercel`.
        await rig.deliver(withCreator(workflowFailed, { login: 'vercel', type: 'User' }), platform),
        // A person's status posted through the app names the person as its creator: it is the person's, not the app's.
        await rig.deliver(withCreator(person, null, { creator: { login: 'mikev10', type: 'User' }, performed_via_github_app: { slug: 'vercel', name: 'Vercel' } }), platform),
      ];
      if (JSON.stringify(answers) !== JSON.stringify(['observed', 'ignored', 'ignored'])) throw new Error(`I3: the platform's, the person vercel's and the person-through-the-app's statuses were answered ${JSON.stringify(answers)}`);
      const signals = await deploysWith(rig);
      if (signals.length !== 1 || signals[0]?.signal.producer !== 'app:vercel' || signals[0].signal.state !== 'success') throw new Error(`I3: the listed app's status was recorded as ${JSON.stringify(signals.map((s) => s.signal))}`);
    }, { at: workflow.at + 60_000 });
  },
});

const LISTS_ITS_PRODUCERS = runtime({
  id: 'I4.deploy-status-lists-its-producers',
  title:
    "a deploy-status subscription that lists no producer, or has no producers key, does not validate, and none is implied; any other kind that lists one, a producer that does not say app or user, one listed twice in any case, and the app every workflow posts as in any case, do not validate",
  run: async () => {
    const { DEFAULT_POLICY_DOCUMENT, validatePolicyDocument } = await core();
    const doc = (subscriptions: unknown[]): PolicyDocument => ({
      ...DEFAULT_POLICY_DOCUMENT, triggers: { ...DEFAULT_POLICY_DOCUMENT.triggers, ...deployTriggers(), subscriptions: subscriptions as TriggerSubscription[] },
    });
    const whole = validatePolicyDocument(doc([CHECKS, listing([CAPTURED_POSTER, 'app:vercel'])]));
    if (!whole.ok) throw new Error(`I4 control: a deploy-status subscription listing a person and an app was refused: ${JSON.stringify(whole.defects)}`);
    const kept = whole.document.triggers.subscriptions?.find((s) => s.kind === 'deploy-status');
    if (JSON.stringify([...(kept?.producers ?? [])].sort()) !== JSON.stringify([CAPTURED_POSTER, 'app:vercel'].sort())) throw new Error(`I4: the validated subscription's producers are ${JSON.stringify(kept)}`);
    const refusedAt = (subscriptions: unknown[], path: string, what: string): void => {
      const out = validatePolicyDocument(doc(subscriptions));
      if (out.ok || !out.defects.some((d) => d.path.startsWith(path))) throw new Error(`I4: ${what} validated, or was refused elsewhere: ${JSON.stringify(out.ok ? [] : out.defects)}`);
    };
    const at = 'triggers.subscriptions[1].producers';
    const { producers: _none, ...bare } = DEPLOYS;
    refusedAt([CHECKS, listing([])], at, 'a deploy-status subscription listing no producer');
    refusedAt([CHECKS, bare], at, 'a deploy-status subscription with no producers key');
    refusedAt([{ ...CHECKS, producers: [CAPTURED_POSTER] }, DEPLOYS], 'triggers.subscriptions[0].producers', 'a ci-failure subscription listing a producer');
    refusedAt([CHECKS, listing(['mikev10'])], at, 'a producer that does not say app or user');
    refusedAt([CHECKS, listing(['app:vercel[bot]'])], at, "an app named by its bot's login");
    refusedAt([CHECKS, listing(['user:mike v'])], at, 'a producer whose name holds a space');
    refusedAt([CHECKS, listing([`user:${'m'.repeat(101)}`])], at, 'a producer over its length');
    refusedAt([CHECKS, listing([CAPTURED_POSTER, CAPTURED_POSTER])], at, 'a producer listed twice');
    refusedAt([CHECKS, listing(['user:Mikev10', CAPTURED_POSTER])], at, 'a producer listed twice in two cases (gemini-2)');
    refusedAt([CHECKS, listing(['app:GitHub-Actions'])], at, 'the app every workflow posts as, in another case (gemini-2)');
    refusedAt([CHECKS, listing([WORKFLOW_AS_PRODUCER])], at, 'the app every workflow posts as');
    refusedAt([CHECKS, listing([CAPTURED_POSTER, WORKFLOW_AS_PRODUCER])], at, 'the app every workflow posts as, beside a person');
    // A subscription of another kind written before the key existed lists none, and still validates.
    const { producers: _empty, ...older } = CHECKS;
    const before = validatePolicyDocument(doc([older, DEPLOYS]));
    if (!before.ok) throw new Error(`I4: a ci-failure subscription with no producers key was refused: ${JSON.stringify(before.defects)}`);
  },
});

const PRODUCER_READ_OR_REFUSED = runtime({
  id: 'I5.deploy-status-producer-read-or-refused',
  title:
    "a status whose creator is missing, is of a type other than a person or an app's bot, is a bot whose login is not its slug and [bot], or names a producer outside the class is refused as a schema defect, whatever its state, and recorded as nothing, never read as some other producer; recordSignal and the store each refuse a deploy observation without a producer in its class",
  run: async () => {
    const workflow = await postedBy('github-actions[bot]', 'success');
    const unfinished = await postedBy('github-actions[bot]', 'in_progress');
    await withDeploys('r111-refused-', async (rig) => {
      // Every listing a malformed creator could be mistaken for is granted, so a refusal here is the creator's, not the list's.
      const wide = listing([CAPTURED_POSTER, 'app:vercel', 'user:vercel', 'user:vercel-bot', 'app:vercel-bot']);
      const cases: ReadonlyArray<readonly [string, Buffer]> = [
        ['a status with no creator', withCreator(workflow, null)],
        ['a creator that is not an object', withCreator(workflow, null, { creator: 'vercel[bot]' })],
        ['a creator with no type', withCreator(workflow, { login: 'vercel[bot]', type: null })],
        ['an organization as creator', withCreator(workflow, { login: 'vercel', type: 'Organization' })],
        ['a bot whose login is not its slug and [bot]', withCreator(workflow, { login: 'vercel', type: 'Bot' })],
        ['a person whose login holds [bot]', withCreator(workflow, { login: 'vercel[bot]', type: 'User' })],
        ['a person whose login holds a space', withCreator(workflow, { login: 'vercel bot', type: 'User' })],
        ['a login that is not text', withCreator(workflow, { login: 7, type: 'User' })],
        ['a login over its length', withCreator(workflow, { login: 'v'.repeat(101), type: 'User' })],
        // The creator is read before the state, so an unfinished status is refused for it too, not ignored (gemini-6).
        ['an unfinished status with an organization as creator', withCreator(unfinished, { login: 'vercel', type: 'Organization' })],
      ];
      for (const [what, body] of cases) {
        const answer = await rig.deliver(body, wide);
        if (answer !== 'refused:schema') throw new Error(`I5: ${what} was answered ${answer}, not refused as a schema defect`);
      }
      if ((await deploysWith(rig)).length !== 0) throw new Error('I5: a status whose producer could not be read recorded a signal');
      // The control: the same body with a creator this reads is recorded.
      const control = await rig.deliver(withCreator(workflow, { login: 'vercel[bot]', type: 'Bot' }), wide);
      if (control !== 'observed') throw new Error(`I5 control: an app's bot listed was answered ${control}`);
      // Past the extractor, each later step holds the field itself (codex-3, gemini-3).
      const { recordSignal } = await api();
      const fields = { repository: 'octo/probe', commit: 'a'.repeat(40), deployment: '7', state: 'success', environment: 'production' };
      for (const [what, producer] of [['no producer', undefined], ['a producer that does not say app or user', 'vercel'], ['a producer over its length', `app:${'v'.repeat(101)}`]] as const) {
        const given = producer === undefined ? fields : { ...fields, producer };
        const thrown = await recordSignal(rig.vault, () => Date.now(), 'deploy-status', given, Date.now()).then(() => null, (e: unknown) => e);
        if (thrown === null) throw new Error(`I5: recordSignal recorded a deploy signal with ${what}`);
      }
      const signal = { kind: 'deploy', commit: 'a'.repeat(40), at: { at: new Date().toISOString(), source: 'provider-reported' }, deployment: '7', state: 'success', environment: 'production' };
      const record = (over: Readonly<Record<string, unknown>>): ObservationRecord => ({ runId: null, change: 'a'.repeat(40), recordedAt: new Date().toISOString(), collectedBy: 'runtime', signal: { ...signal, ...over } } as ObservationRecord);
      for (const [what, over] of [
        ['no producer', {}], ['a producer that does not say app or user', { producer: 'vercel' }], ['an app named by its bot login', { producer: 'app:vercel[bot]' }],
        ['a producer one character over its length', { producer: `user:${'v'.repeat(101)}` }],
      ] as const) {
        const thrown = await rig.vault.recordObservation(record(over)).then(() => null, (e: unknown) => e);
        if (thrown === null) throw new Error(`I5: the store wrote a deploy observation with ${what}`);
      }
      for (const longest of [`user:${'v'.repeat(100)}`, `app:${'v'.repeat(100)}`]) await rig.vault.recordObservation(record({ producer: longest }));
      if ((await deploysWith(rig)).length !== 3) throw new Error('I5: the store holds other than the control and the two longest producers');
    }, { at: workflow.at + 60_000 });
  },
});

export const R30_I2: readonly LocalAssertion[] = [ATTRIBUTED_BY_COMMIT];
export const R30_I3: readonly LocalAssertion[] = [JUDGED_FROM_THE_STORE];
export const R30_I4: readonly LocalAssertion[] = [NEEDS_ITS_GRANT];
export const R30_I5: readonly LocalAssertion[] = [STATE_IS_CLOSED, ENVIRONMENT_NEEDS_A_SUBSCRIPTION, MISSING_IS_NOT_WORKING];
export const R30_I7: readonly LocalAssertion[] = [EXTRACTS_ITS_FIELDS_ONLY, STARTS_NOTHING];
export const R111_I3: readonly LocalAssertion[] = [LISTED_PRODUCER];
export const R111_I4: readonly LocalAssertion[] = [LISTS_ITS_PRODUCERS];
export const R111_I5: readonly LocalAssertion[] = [PRODUCER_READ_OR_REFUSED];
