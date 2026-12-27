/**
 * Schema validation for the authored policy document: the narrowing from an
 * already-parsed `unknown` to a `PolicyDocument`.
 *
 * I4: a document is accepted only when every key is one the contract names and
 * every value sits in its domain. An unknown key is a refusal, never a value
 * to ignore — a typo in a grant is a grant that silently does not exist, and a
 * typo in a cap is a cap that silently does not apply.
 *
 * I5: this module refuses. It never repairs a value, drops an offending key, or
 * substitutes a default for a malformed one. The only defaulting anywhere in
 * this package is `resolvePolicy` filling an *omitted* approval with
 * `human-required` (R-F2-08), which is a different thing from mending a
 * present-but-wrong one.
 *
 * These types live beside the implementation rather than in `policy/types.ts`,
 * which is an F2 contract file, because `PolicyRefusal`'s three reasons do not
 * describe a malformed document (D-P3-02).
 *
 * Where the bytes came from is not this module's concern: it takes a parsed
 * value. The YAML loader and its hardening are owed to P9 (D-P3-01).
 */
import type { Budget, ModelFamily } from '../driver/contract.js';
import type {
  AuthorTrust, AutonomyLevel, ModelTier, RoleId, StationId, TriggerKind,
} from '../run/types.js';
import {
  isApprovalKey, isApprovalOutcome, isAuthorTrust, isAutonomyLevel,
  isModelTier, isStationId, isTriggerKind, tierRank,
} from './constants.js';
import type {
  ApprovalKey, ApprovalOutcome, CapabilityScope, EscalationGrant, PolicyDocument, TriggerPolicy,
  ChatAuthor, ChatGrant, LearningPolicy, NightlyPolicy, NightlyScanner, ObservePolicy, TriggerSchedule, TriggerSubscription,
  DraftedChecksGrant, NarrowedScope, PlanningGrant, PreviewGrant, ReviewPanelGrant, RiskClass, SensitiveClass,
} from './types.js';
import { REVIEWING_ROLES } from '../station/contracts.js';
import {
  BUG_FIX_KINDS, CHAR_CLASSES, CHAT_ID_CLASS, ENVIRONMENT_CLASS, LABEL_CLASS, PRODUCER_CLASS, WORKFLOW_PRODUCER, producerKey, SIGNAL_KINDS, SIGNAL_ONLY_KINDS, TEMPLATE_IDS, hasFieldSchema, isJobTemplate, isObserveTemplate, isRunTemplate, isSignalTemplate, isTemplateId,
  type RunTemplateId, type TemplateId,
} from '../trigger/schemas.js';

/** One thing wrong, at the path it is wrong at. */
export interface PolicyDefect {
  /** Dotted path from the document root: `roles.builder.network.egress`. */
  readonly path: string;
  readonly problem: string;
}

/**
 * Validation either yields a document or the complete list of what is wrong
 * with the input. Every defect is reported, not just the first: a policy file
 * fixed one message at a time is a policy file read many times.
 */
export type DocumentValidation =
  | { readonly ok: true; readonly document: PolicyDocument }
  | { readonly ok: false; readonly defects: readonly PolicyDefect[] };

/**
 * Key lists derived from total records over the contract interfaces, for the
 * same reason as the union lists in constants.ts: a field added to
 * `PolicyDocument` makes this a compile error until the validator knows about
 * it. Written as an array beside the interface, a new field would instead
 * arrive as an "unknown key" and every document carrying it would be refused.
 */
const DOCUMENT_KEYS: Readonly<Record<keyof PolicyDocument, true>> = {
  globalCap: true, stationCaps: true, approvals: true, roles: true,
  protectedPaths: true, sensitivePaths: true, triggers: true, concurrency: true, installRegistries: true,
  propertyPerAuthorizationRule: true, planning: true, draftedChecks: true, reviewPanel: true, riskClasses: true, preview: true,
};

const SCOPE_KEYS: Readonly<Record<keyof CapabilityScope, true>> = {
  stations: true, writableGlobs: true, tools: true, network: true,
  tier: true, tierByStation: true, escalation: true, autonomyCeiling: true, triggerKinds: true, budget: true,
  sensitiveGrants: true, narrowed: true, repoInstructions: true,
};

const NARROWED_KEYS: Readonly<Record<keyof NarrowedScope, true>> = { tools: true, network: true, autonomyCeiling: true };

/** A sensitive class's name: an identifier, so it reads the same in a grant, a record, and a log (A-R10-01). */
const SENSITIVE_CLASS = /^[a-z][a-z0-9-]*$/u;

function isSensitiveClass(value: unknown): value is SensitiveClass {
  return typeof value === 'string' && SENSITIVE_CLASS.test(value) && !RESERVED_ROLE_IDS.includes(value);
}

const ESCALATION_KEYS: Readonly<Record<keyof Exclude<EscalationGrant, 'none'>, true>> = {
  afterFailedGates: true, ceiling: true,
};

const NETWORK_KEYS: Readonly<Record<keyof CapabilityScope['network'], true>> = { egress: true };

const BUDGET_KEYS: Readonly<Record<keyof Budget, true>> = {
  maxTokens: true, maxCostUsd: true, maxWallClockMs: true,
};

const TRIGGER_KEYS: Readonly<Record<keyof TriggerPolicy, true>> = {
  enabled: true, entryStation: true, taskTemplate: true, maxAutonomy: true,
  minAuthorTrust: true, narrowBelow: true, maxTriggerDepth: true, budgetPerWindow: true,
  subscriptions: true, schedules: true, maxDeliveryAgeMs: true, candidateExpiryMs: true, nightly: true, observe: true, learning: true,
  runTemplates: true,
};

const RUN_TEMPLATE_IDS: readonly RunTemplateId[] = ['bug-fix'];

const OBSERVE_KEYS: Readonly<Record<keyof ObservePolicy, true>> = { windowMs: true };
const LEARNING_KEYS: Readonly<Record<keyof LearningPolicy, true>> = { windowMs: true, leastSample: true };

const NIGHTLY_KEYS: Readonly<Record<keyof NightlyPolicy, true>> = { scanners: true, advisoryHost: true };
const NIGHTLY_SCANNER_KEYS: Readonly<Record<'kind' | 'config', true>> = { kind: true, config: true };

/**
 * The hosts a dependency audit may be granted, closed in code (D-A-NR-08):
 * the npm registry, which serves the advisories both `npm audit` and
 * `pnpm audit` read, and OSV's API, which the Python audit asks (A-R47-01).
 * A policy edit cannot point the audit's egress anywhere else, and an audit
 * runs only where the policy names the host its own auditor declares.
 */
export const ADVISORY_HOSTS: readonly string[] = Object.freeze(['registry.npmjs.org', 'api.osv.dev']);

const SUBSCRIPTION_KEYS: Readonly<Record<keyof TriggerSubscription, true>> = {
  id: true, kind: true, source: true, transport: true, secret: true, trustCeiling: true, labels: true, environments: true, producers: true, chat: true,
};

const SCHEDULE_KEYS: Readonly<Record<keyof TriggerSchedule, true>> = { id: true, template: true, at: true };

/** The bounds D-R22-02 and D-R22-04 set: a delivery at most seven days old, a candidate waiting at most thirty. */
export const MAX_DELIVERY_AGE_CAP_MS = 7 * 24 * 3_600_000;
export const CANDIDATE_EXPIRY_CAP_MS = 30 * 24 * 3_600_000;

/** The longest a change may be watched after its merge (D-R8a-05). */
export const OBSERVE_WINDOW_CAP_MS = 90 * 24 * 3_600_000;

/** How far back the learning loop may read admissions (R11, D-R11-03): as long as a change may be watched. */
export const LEARNING_WINDOW_CAP_MS = 90 * 24 * 3_600_000;

/**
 * The fewest runs a learning proposal may rest on, whatever a policy says
 * (R11, D-R11-03). Below five, a one-sided 95% bound cannot separate two
 * rates at all, the reason `MIN_ESTIMATE_SAMPLE` is five too. A policy may
 * raise it, to at most `LEARNING_LEAST_SAMPLE_CAP`, and never lower it.
 */
export const LEARNING_LEAST_SAMPLE_FLOOR = 5;
export const LEARNING_LEAST_SAMPLE_CAP = 10_000;

/** A subscription's secret is a host variable with this prefix, so no other host secret can be named as one (D-A-TF-05). */
export const WEBHOOK_SECRET_PREFIX = 'FACTORY_WEBHOOK_';
const SECRET_NAME = /^FACTORY_WEBHOOK_[A-Z0-9_]+$/u;
/**
 * A chat grant's token is a host variable with this prefix (R33). It differs from the webhook's, so neither
 * secret can be named as the other, and no other host secret can be named as either.
 */
export const CHAT_TOKEN_PREFIX = 'FACTORY_CHAT_TOKEN_';
const CHAT_TOKEN_NAME = /^FACTORY_CHAT_TOKEN_[A-Z0-9_]+$/u;
const CHAT_GRANT_KEYS: Readonly<Record<keyof ChatGrant, true>> = { workspace: true, channels: true, authors: true, post: true };
const CHAT_AUTHOR_KEYS: Readonly<Record<keyof ChatAuthor, true>> = { user: true, trust: true };
const DAILY_TIME = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u;

const WINDOW_KEYS: Readonly<Record<keyof TriggerPolicy['budgetPerWindow'], true>> = {
  runs: true, windowMs: true,
};

const CONCURRENCY_KEYS: Readonly<Record<keyof PolicyDocument['concurrency'], true>> = {
  maxParallelTasks: true, maxConflictRetries: true,
};

const DRAFTED_CHECKS_KEYS: Readonly<Record<keyof DraftedChecksGrant, true>> = { timeoutMs: true, propertyRuns: true };

const REVIEW_PANEL_KEYS: Readonly<Record<keyof ReviewPanelGrant, true>> = { families: true, seats: true };

const RISK_CLASS_KEYS: Readonly<Record<keyof RiskClass, true>> = { paths: true, reviewTier: true, reviewSeats: true, approval: true };

const PREVIEW_KEYS: Readonly<Record<keyof PreviewGrant, true>> = { serve: true, port: true, readyWithinMs: true, maxOpenMs: true };

/** The longest a view's server has to accept a connection, and the longest a view's sandbox lives (A-R32-02, D-R32-07). */
export const PREVIEW_READY_CAP_MS = 5 * 60_000;
export const PREVIEW_OPEN_CAP_MS = 3_600_000;

/**
 * The most seats a review panel may name (A-R31-02, D-R31-01): the host
 * builds three drivers, so a fourth seat could only repeat a driver at one
 * model, which admission refuses as one reviewer seated twice.
 */
export const REVIEW_PANEL_MAX_SEATS = 3;

/** A model family as a driver declares one: the endpoint file's alphabet, compared as written (I6). */
const MODEL_FAMILY = /^[a-z0-9][a-z0-9._-]*$/u;

/** Whether `value` is a model family a driver could declare. */
export function isModelFamily(value: unknown): value is ModelFamily {
  return typeof value === 'string' && MODEL_FAMILY.test(value);
}

const PLANNING_KEYS: Readonly<Record<keyof PlanningGrant, true>> = {
  maxBuildTasks: true, roles: true,
};

/**
 * Keys that are never a role id. `Object.fromEntries` would store `__proto__`
 * as an own property rather than invoking the setter, so this is not the only
 * thing standing between a document and prototype pollution; a role by one of
 * these names is nonsense regardless, and refusing it by name says so.
 */
const RESERVED_ROLE_IDS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows to `unknown[]` rather than `Array.isArray`'s `any[]`. */
function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (isArray(value)) return 'an array';
  if (typeof value === 'string') return `the string ${JSON.stringify(value)}`;
  if (typeof value === 'number') return `the number ${String(value)}`;
  if (typeof value === 'boolean') return `the boolean ${String(value)}`;
  return `a value of type ${typeof value}`;
}

function child(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function keysOf(set: Readonly<Record<string, true>>): readonly string[] {
  return Object.keys(set);
}

/**
 * Checks that `value` is an object carrying no key outside `allowed`, and
 * returns it for field reading. Missing keys are reported by the field
 * readers, so each problem produces exactly one defect.
 */
function shape(
  value: unknown, path: string, allowed: readonly string[], defects: PolicyDefect[],
): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(value)) {
    defects.push({
      path: path === '' ? '(document)' : path,
      problem: `expected an object with the keys ${allowed.join(', ')}; found ${describe(value)}`,
    });
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      defects.push({
        path: child(path, key),
        problem: `unknown key; the keys allowed here are ${allowed.join(', ')}`,
      });
    }
  }
  return value;
}

type Guard<T> = (value: unknown) => value is T;

/** Reads one required field and narrows it, or reports why it could not. */
function read<T>(
  record: Readonly<Record<string, unknown>>, key: string, path: string,
  expected: string, guard: Guard<T>, defects: PolicyDefect[],
): T | undefined {
  const at = child(path, key);
  if (!Object.hasOwn(record, key)) {
    defects.push({ path: at, problem: `required key is missing; expected ${expected}` });
    return undefined;
  }
  const value = record[key];
  if (!guard(value)) {
    defects.push({ path: at, problem: `expected ${expected}, found ${describe(value)}` });
    return undefined;
  }
  return value;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Every element must pass, or the whole array is refused. */
function readArray<T>(
  record: Readonly<Record<string, unknown>>, key: string, path: string,
  element: string, guard: Guard<T>, defects: PolicyDefect[],
): T[] | undefined {
  const raw = read(record, key, path, `an array of ${element}`, isArray, defects);
  if (raw === undefined) return undefined;
  const at = child(path, key);
  const out: T[] = [];
  let ok = true;
  for (const [index, entry] of raw.entries()) {
    if (guard(entry)) {
      out.push(entry);
      continue;
    }
    ok = false;
    defects.push({ path: `${at}[${String(index)}]`, problem: `expected ${element}, found ${describe(entry)}` });
  }
  return ok ? out : undefined;
}

/**
 * A sparse map keyed by a closed union: `stationCaps`, and the four per-kind
 * maps inside `triggers`. An unrecognised key is a defect, not an entry to
 * drop, because a cap keyed by a misspelt station is a cap that does not
 * apply.
 */
function readPartialMap<K extends string, V>(
  record: Readonly<Record<string, unknown>>, key: string, path: string,
  keyKind: string, keyGuard: Guard<K>, valueKind: string, valueGuard: Guard<V>,
  defects: PolicyDefect[],
): Partial<Record<K, V>> | undefined {
  const raw = read(record, key, path, `an object keyed by ${keyKind}`, isRecord, defects);
  if (raw === undefined) return undefined;
  const at = child(path, key);
  const out: Partial<Record<K, V>> = {};
  let ok = true;
  for (const [entryKey, entryValue] of Object.entries(raw)) {
    if (!keyGuard(entryKey)) {
      ok = false;
      defects.push({ path: child(at, entryKey), problem: `not ${keyKind}` });
      continue;
    }
    if (!valueGuard(entryValue)) {
      ok = false;
      defects.push({ path: child(at, entryKey), problem: `expected ${valueKind}, found ${describe(entryValue)}` });
      continue;
    }
    out[entryKey] = entryValue;
  }
  return ok ? out : undefined;
}

function validateBudget(value: unknown, path: string, defects: PolicyDefect[]): Budget | undefined {
  const record = shape(value, path, keysOf(BUDGET_KEYS), defects);
  if (record === undefined) return undefined;
  const maxTokens = read(record, 'maxTokens', path, 'a non-negative integer', isNonNegativeInteger, defects);
  const maxCostUsd = read(record, 'maxCostUsd', path, 'a non-negative number', isNonNegativeNumber, defects);
  const maxWallClockMs = read(record, 'maxWallClockMs', path, 'a non-negative integer', isNonNegativeInteger, defects);
  if (maxTokens === undefined || maxCostUsd === undefined || maxWallClockMs === undefined) return undefined;
  return { maxTokens, maxCostUsd, maxWallClockMs };
}

/**
 * Characters that mean an entry is not one host: the glob wildcards, a path or
 * prefix-length separator, a backslash, and any whitespace. The rule this
 * enforces is narrow and statable — *an egress entry denotes a single host* —
 * rather than a hostname grammar, which belongs to whichever unit can actually
 * enforce an allowlist (D-P3-08).
 */
const NOT_ONE_HOST = /[*?/\\\s]/u;

export function isHostLiteral(value: string): boolean {
  return !NOT_ONE_HOST.test(value);
}

/**
 * `egress` is `'none'` or an explicit host list (I4: the contract admits no
 * wildcard). An empty list is accepted and means the same as `'none'` by
 * granting nothing; `'all'`, `'*'`, or any other bare string is refused.
 *
 * Refusing the bare `'*'` while accepting `['*']` was the hole: the authored
 * form then reads as an explicit allowlist while denoting every host, and a
 * consumer that treats entries as patterns would grant the whole network from
 * a policy that looks restrictive. Entries carrying a wildcard, a path, a
 * prefix length, or whitespace are refused here so the list means what it
 * looks like.
 */
function validateEgress(
  value: unknown, path: string, defects: PolicyDefect[],
): CapabilityScope['network'] | undefined {
  const record = shape(value, path, keysOf(NETWORK_KEYS), defects);
  if (record === undefined) return undefined;
  const at = child(path, 'egress');
  if (!Object.hasOwn(record, 'egress')) {
    defects.push({ path: at, problem: `required key is missing; expected 'none' or an array of host strings` });
    return undefined;
  }
  const egress = record.egress;
  if (egress === 'none') return { egress: 'none' };
  if (isArray(egress)) {
    const hosts = egress.filter(isNonEmptyString);
    if (hosts.length !== egress.length) {
      defects.push({ path: at, problem: 'every egress entry must be a non-empty host string' });
      return undefined;
    }
    const notHosts = hosts.filter((host) => !isHostLiteral(host));
    if (notHosts.length > 0) {
      defects.push({
        path: at,
        problem:
          'an egress entry names one host and carries no wildcard, path, prefix length, or whitespace; refused: '
          + notHosts.map((host) => JSON.stringify(host)).join(', '),
      });
      return undefined;
    }
    return { egress: hosts };
  }
  defects.push({
    path: at,
    problem: `expected 'none' or an array of host strings, found ${describe(egress)}; there is no wildcard`,
  });
  return undefined;
}

/**
 * `'none'`, or a grant with a positive failure count and a ceiling tier
 * (A-R14-01). Required, like every scope key: a scope that does not say
 * whether it escalates is refused rather than read as not escalating.
 */
function validateEscalation(record: Readonly<Record<string, unknown>>, path: string, defects: PolicyDefect[]): EscalationGrant | undefined {
  const at = child(path, 'escalation');
  if (!Object.hasOwn(record, 'escalation')) {
    defects.push({ path: at, problem: `required key is missing; expected 'none' or { afterFailedGates, ceiling }` });
    return undefined;
  }
  const value = record.escalation;
  if (value === 'none') return 'none';
  if (!isRecord(value)) {
    defects.push({ path: at, problem: `expected 'none' or { afterFailedGates, ceiling }, found ${describe(value)}` });
    return undefined;
  }
  const grant = shape(value, at, keysOf(ESCALATION_KEYS), defects);
  if (grant === undefined) return undefined;
  const afterFailedGates = read(grant, 'afterFailedGates', at, 'a positive integer', isPositiveInteger, defects);
  const ceiling = read<ModelTier>(grant, 'ceiling', at, `one of 'fast', 'standard', 'deep'`, isModelTier, defects);
  if (afterFailedGates === undefined || ceiling === undefined) return undefined;
  return { afterFailedGates, ceiling };
}

/**
 * What the per-station tiers and the escalation ceiling mean together. A tier
 * for a station the role may not act at applies nowhere, as a cap keyed by a
 * misspelt station would; a ceiling below a tier the role starts at would
 * cap nothing it could reach. Both are refused rather than read as meaning
 * something (I5).
 */
function tierDefects(scope: CapabilityScope, path: string, defects: PolicyDefect[]): void {
  for (const station of Object.keys(scope.tierByStation)) {
    if (!scope.stations.includes(station as StationId)) {
      defects.push({ path: child(child(path, 'tierByStation'), station), problem: `the role may not act at '${station}', so a tier for it applies nowhere` });
    }
  }
  if (scope.escalation === 'none') return;
  const { ceiling } = scope.escalation;
  const starting = [scope.tier, ...Object.values(scope.tierByStation)];
  const above = starting.filter((tier) => tierRank(tier) > tierRank(ceiling));
  if (above.length > 0) {
    defects.push({
      path: child(child(path, 'escalation'), 'ceiling'),
      problem: `the ceiling '${ceiling}' is below the tier '${above[0] ?? ceiling}' the role starts at; a ceiling caps escalation and never lowers a tier`,
    });
  }
}

function validateScope(value: unknown, path: string, defects: PolicyDefect[]): CapabilityScope | undefined {
  const record = shape(value, path, keysOf(SCOPE_KEYS), defects);
  if (record === undefined) return undefined;
  const stations = readArray<StationId>(record, 'stations', path, 'one of the ten station ids', isStationId, defects);
  const writableGlobs = readArray<string>(record, 'writableGlobs', path, 'a non-empty glob string', isNonEmptyString, defects);
  const tools = readArray<string>(record, 'tools', path, 'a non-empty tool name', isNonEmptyString, defects);
  const tier = read<ModelTier>(record, 'tier', path, `one of 'fast', 'standard', 'deep'`, isModelTier, defects);
  const tierByStation = readPartialMap<StationId, ModelTier>(
    record, 'tierByStation', path, 'a station id', isStationId, `one of 'fast', 'standard', 'deep'`, isModelTier, defects,
  );
  const escalation = validateEscalation(record, path, defects);
  const autonomyCeiling = read<AutonomyLevel>(record, 'autonomyCeiling', path, 'an autonomy level 0-3', isAutonomyLevel, defects);
  const triggerKinds = readArray<TriggerKind>(record, 'triggerKinds', path, 'a trigger kind', isTriggerKind, defects);
  const network = Object.hasOwn(record, 'network')
    ? validateEgress(record.network, child(path, 'network'), defects)
    : undefined;
  if (!Object.hasOwn(record, 'network')) {
    defects.push({ path: child(path, 'network'), problem: `required key is missing; expected { egress }` });
  }
  const budget = Object.hasOwn(record, 'budget')
    ? validateBudget(record.budget, child(path, 'budget'), defects)
    : undefined;
  if (!Object.hasOwn(record, 'budget')) {
    defects.push({ path: child(path, 'budget'), problem: 'required key is missing; expected a budget' });
  }
  if (
    stations === undefined || writableGlobs === undefined || tools === undefined
    || tier === undefined || tierByStation === undefined || escalation === undefined
    || autonomyCeiling === undefined || triggerKinds === undefined
    || network === undefined || budget === undefined
  ) return undefined;
  // Absent from a document written before R10: no grant, and no narrowed scope (A-R10-01, I4).
  const sensitiveGrants = Object.hasOwn(record, 'sensitiveGrants')
    ? readArray<SensitiveClass>(record, 'sensitiveGrants', path, 'a sensitive class name', isSensitiveClass, defects)
    : [];
  const narrowed = !Object.hasOwn(record, 'narrowed') || record.narrowed === null
    ? null
    : validateNarrowed(record.narrowed, child(path, 'narrowed'), defects);
  // Absent from a document written before R24: the role receives no repository instructions (A-R24-02, I4).
  const repoInstructions = Object.hasOwn(record, 'repoInstructions')
    ? read<boolean>(record, 'repoInstructions', path, 'true or false', (x): x is boolean => typeof x === 'boolean', defects)
    : false;
  if (sensitiveGrants === undefined || narrowed === undefined || repoInstructions === undefined) return undefined;
  const scope: CapabilityScope = {
    stations, writableGlobs, tools, network, tier, tierByStation, escalation, autonomyCeiling, triggerKinds, budget, sensitiveGrants, narrowed, repoInstructions,
  };
  const before = defects.length;
  tierDefects(scope, path, defects);
  narrowedDefects(scope, child(path, 'narrowed'), defects);
  return defects.length === before ? scope : undefined;
}

function validateNarrowed(value: unknown, path: string, defects: PolicyDefect[]): NarrowedScope | undefined {
  const record = shape(value, path, keysOf(NARROWED_KEYS), defects);
  if (record === undefined) return undefined;
  const tools = readArray<string>(record, 'tools', path, 'a non-empty tool name', isNonEmptyString, defects);
  const autonomyCeiling = read<AutonomyLevel>(record, 'autonomyCeiling', path, 'an autonomy level 0-3', isAutonomyLevel, defects);
  const network = Object.hasOwn(record, 'network') ? validateEgress(record.network, child(path, 'network'), defects) : undefined;
  if (!Object.hasOwn(record, 'network')) defects.push({ path: child(path, 'network'), problem: 'required key is missing; expected { egress }' });
  if (tools === undefined || autonomyCeiling === undefined || network === undefined) return undefined;
  return { tools, network, autonomyCeiling };
}

/**
 * A narrowed scope only takes away (A-R10-01, I4): every tool and host it
 * names is one the role already has, and its ceiling is no higher. A wider one
 * is refused, never clipped to fit.
 */
function narrowedDefects(scope: CapabilityScope, path: string, defects: PolicyDefect[]): void {
  const narrowed = scope.narrowed;
  if (narrowed === null) return;
  const extraTools = narrowed.tools.filter((tool) => !scope.tools.includes(tool));
  if (extraTools.length > 0) {
    defects.push({ path: child(path, 'tools'), problem: `a narrowed scope may not grant a tool the role lacks: ${extraTools.join(', ')}` });
  }
  const own = scope.network.egress === 'none' ? [] : scope.network.egress;
  const extraHosts = narrowed.network.egress === 'none' ? [] : narrowed.network.egress.filter((host) => !own.includes(host));
  if (extraHosts.length > 0) {
    defects.push({ path: child(child(path, 'network'), 'egress'), problem: `a narrowed scope may not reach a host the role cannot: ${extraHosts.join(', ')}` });
  }
  if (narrowed.autonomyCeiling > scope.autonomyCeiling) {
    defects.push({
      path: child(path, 'autonomyCeiling'),
      problem: `a narrowed ceiling of L${String(narrowed.autonomyCeiling)} is above the role's own L${String(scope.autonomyCeiling)}`,
    });
  }
}

function validateTriggers(value: unknown, path: string, defects: PolicyDefect[]): TriggerPolicy | undefined {
  const record = shape(value, path, keysOf(TRIGGER_KEYS), defects);
  if (record === undefined) return undefined;
  const enabled = readArray<TriggerKind>(record, 'enabled', path, 'a trigger kind', isTriggerKind, defects);
  const entryStation = readPartialMap<TriggerKind, StationId>(
    record, 'entryStation', path, 'a trigger kind', isTriggerKind, 'a station id', isStationId, defects,
  );
  // I7: a template is one the closed registry in code names; a payload can never name one (A-R22-02).
  const taskTemplate = readPartialMap<TriggerKind, TemplateId>(
    record, 'taskTemplate', path, 'a trigger kind', isTriggerKind, `a registered template (${TEMPLATE_IDS.join(', ')})`, isTemplateId, defects,
  );
  const maxAutonomy = readPartialMap<TriggerKind, AutonomyLevel>(
    record, 'maxAutonomy', path, 'a trigger kind', isTriggerKind, 'an autonomy level 0-3', isAutonomyLevel, defects,
  );
  const minAuthorTrust = readPartialMap<TriggerKind, AuthorTrust>(
    record, 'minAuthorTrust', path, 'a trigger kind', isTriggerKind, 'an author trust level', isAuthorTrust, defects,
  );
  // Absent from a document written before R10: every entry is the floor, so nothing is narrowed by trust (A-R10-01).
  const narrowBelow = Object.hasOwn(record, 'narrowBelow')
    ? readPartialMap<TriggerKind, AuthorTrust>(record, 'narrowBelow', path, 'a trigger kind', isTriggerKind, 'an author trust level', isAuthorTrust, defects)
    : {};
  const maxTriggerDepth = read(record, 'maxTriggerDepth', path, 'a non-negative integer', isNonNegativeInteger, defects);
  const window = Object.hasOwn(record, 'budgetPerWindow')
    ? shape(record.budgetPerWindow, child(path, 'budgetPerWindow'), keysOf(WINDOW_KEYS), defects)
    : undefined;
  if (!Object.hasOwn(record, 'budgetPerWindow')) {
    defects.push({ path: child(path, 'budgetPerWindow'), problem: 'required key is missing; expected { runs, windowMs }' });
  }
  const windowPath = child(path, 'budgetPerWindow');
  const runs = window === undefined
    ? undefined
    : read(window, 'runs', windowPath, 'a non-negative integer', isNonNegativeInteger, defects);
  const windowMs = window === undefined
    ? undefined
    : read(window, 'windowMs', windowPath, 'a positive integer', isPositiveInteger, defects);
  const subscriptions = Object.hasOwn(record, 'subscriptions')
    ? readList(record, 'subscriptions', path, validateSubscription, defects)
    : [];
  const schedules = Object.hasOwn(record, 'schedules')
    ? readList(record, 'schedules', path, validateSchedule, defects)
    : [];
  const maxDeliveryAgeMs = optionalBounded(record, 'maxDeliveryAgeMs', path, MAX_DELIVERY_AGE_CAP_MS, '7 days', defects);
  const candidateExpiryMs = optionalBounded(record, 'candidateExpiryMs', path, CANDIDATE_EXPIRY_CAP_MS, '30 days', defects);
  const nightly = Object.hasOwn(record, 'nightly') ? validateNightly(record.nightly, child(path, 'nightly'), defects) ?? null : undefined;
  const observe = Object.hasOwn(record, 'observe') ? validateObserve(record.observe, child(path, 'observe'), defects) ?? null : undefined;
  const learning = Object.hasOwn(record, 'learning') ? validateLearning(record.learning, child(path, 'learning'), defects) ?? null : undefined;
  // Absent from a document written before R16: a person's run names no template (A-R16-01).
  const runTemplates = Object.hasOwn(record, 'runTemplates')
    ? readArray<RunTemplateId>(record, 'runTemplates', path, `a run template (${RUN_TEMPLATE_IDS.join(', ')})`, isRunTemplate, defects)
    : undefined;
  if (runTemplates !== undefined && new Set(runTemplates).size !== runTemplates.length) {
    defects.push({ path: child(path, 'runTemplates'), problem: 'a template is listed more than once' });
  }
  if (
    enabled === undefined || entryStation === undefined || taskTemplate === undefined
    || maxAutonomy === undefined || minAuthorTrust === undefined || narrowBelow === undefined || maxTriggerDepth === undefined
    || runs === undefined || windowMs === undefined || subscriptions === undefined || schedules === undefined
    || maxDeliveryAgeMs === null || candidateExpiryMs === null || nightly === null || observe === null || learning === null
    || (Object.hasOwn(record, 'runTemplates') && runTemplates === undefined)
  ) return undefined;
  const triggers: TriggerPolicy = {
    enabled, entryStation, taskTemplate, maxAutonomy, minAuthorTrust, narrowBelow,
    maxTriggerDepth, budgetPerWindow: { runs, windowMs }, subscriptions, schedules,
    ...(runTemplates === undefined ? {} : { runTemplates }),
    ...(maxDeliveryAgeMs === undefined ? {} : { maxDeliveryAgeMs }),
    ...(candidateExpiryMs === undefined ? {} : { candidateExpiryMs }),
    ...(nightly === undefined ? {} : { nightly }),
    ...(observe === undefined ? {} : { observe }),
    ...(learning === undefined ? {} : { learning }),
  };
  const before = defects.length;
  routeDefects(triggers, path, defects);
  return defects.length === before ? triggers : undefined;
}

/**
 * An optional positive integer at most `cap`: undefined when absent, null
 * when present and wrong (the defect already reported).
 */
function optionalBounded(
  record: Readonly<Record<string, unknown>>, key: string, path: string, cap: number, capText: string, defects: PolicyDefect[],
): number | undefined | null {
  if (!Object.hasOwn(record, key)) return undefined;
  const value = read(record, key, path, `a positive integer of milliseconds, at most ${capText}`, isPositiveInteger, defects);
  if (value === undefined) return null;
  if (value > cap) {
    defects.push({ path: child(path, key), problem: `at most ${String(cap)} (${capText}); found ${String(value)}` });
    return null;
  }
  return value;
}

/** An array whose every element a validator accepts, or undefined with each element's defects reported. */
function readList<T>(
  record: Readonly<Record<string, unknown>>, key: string, path: string,
  validate: (value: unknown, path: string, defects: PolicyDefect[]) => T | undefined, defects: PolicyDefect[],
): T[] | undefined {
  const raw = read(record, key, path, 'an array', isArray, defects);
  if (raw === undefined) return undefined;
  const out: T[] = [];
  let ok = true;
  for (const [index, entry] of raw.entries()) {
    const value = validate(entry, `${child(path, key)}[${String(index)}]`, defects);
    if (value === undefined) ok = false;
    else out.push(value);
  }
  return ok ? out : undefined;
}

/**
 * The nightly sweep's selection (A-R13a-06): at least one scanner, each kind
 * once; static analysis with rules of its own, since its scanner has none;
 * and an advisory host from `ADVISORY_HOSTS` alone.
 */
function validateNightly(value: unknown, path: string, defects: PolicyDefect[]): NightlyPolicy | undefined {
  const record = shape(value, path, keysOf(NIGHTLY_KEYS), defects);
  if (record === undefined) return undefined;
  const scanners = readList(record, 'scanners', path, validateNightlyScanner, defects);
  const advisoryHost = read(
    record, 'advisoryHost', path, `one of ${ADVISORY_HOSTS.join(', ')}`, (v): v is string => typeof v === 'string' && ADVISORY_HOSTS.includes(v), defects,
  );
  if (scanners === undefined || advisoryHost === undefined) return undefined;
  if (scanners.length === 0) {
    defects.push({ path: child(path, 'scanners'), problem: 'names no scanner; a sweep that runs none would record nothing found' });
    return undefined;
  }
  const kinds = scanners.map((s) => s.kind);
  if (new Set(kinds).size !== kinds.length) {
    defects.push({ path: child(path, 'scanners'), problem: 'names a scanner kind more than once' });
    return undefined;
  }
  return { scanners, advisoryHost };
}

/** The observation window (D-R8a-05): a positive integer of milliseconds, at most 90 days. */
function validateObserve(value: unknown, path: string, defects: PolicyDefect[]): ObservePolicy | undefined {
  const record = shape(value, path, keysOf(OBSERVE_KEYS), defects);
  if (record === undefined) return undefined;
  if (!Object.hasOwn(record, 'windowMs')) {
    defects.push({ path: child(path, 'windowMs'), problem: 'required key is missing; no window is implied' });
    return undefined;
  }
  const windowMs = optionalBounded(record, 'windowMs', path, OBSERVE_WINDOW_CAP_MS, '90 days', defects);
  return typeof windowMs === 'number' ? { windowMs } : undefined;
}

/** The learning loop's window and least sample (R11): both required, the sample never below the floor in code (D-R11-03). */
function validateLearning(value: unknown, path: string, defects: PolicyDefect[]): LearningPolicy | undefined {
  const record = shape(value, path, keysOf(LEARNING_KEYS), defects);
  if (record === undefined) return undefined;
  let missing = false;
  for (const key of ['windowMs', 'leastSample'] as const) {
    if (!Object.hasOwn(record, key)) {
      defects.push({ path: child(path, key), problem: 'required key is missing; none is implied' });
      missing = true;
    }
  }
  if (missing) return undefined;
  const windowMs = optionalBounded(record, 'windowMs', path, LEARNING_WINDOW_CAP_MS, '90 days', defects);
  const leastSample = read(record, 'leastSample', path, `an integer from ${String(LEARNING_LEAST_SAMPLE_FLOOR)} to ${String(LEARNING_LEAST_SAMPLE_CAP)}`, isPositiveInteger, defects);
  if (leastSample !== undefined && (leastSample < LEARNING_LEAST_SAMPLE_FLOOR || leastSample > LEARNING_LEAST_SAMPLE_CAP)) {
    defects.push({
      path: child(path, 'leastSample'),
      problem: `at least ${String(LEARNING_LEAST_SAMPLE_FLOOR)}, the floor in code, and at most ${String(LEARNING_LEAST_SAMPLE_CAP)}; found ${String(leastSample)}`,
    });
    return undefined;
  }
  return typeof windowMs === 'number' && leastSample !== undefined ? { windowMs, leastSample } : undefined;
}

function validateNightlyScanner(value: unknown, path: string, defects: PolicyDefect[]): NightlyScanner | undefined {
  const record = shape(value, path, keysOf(NIGHTLY_SCANNER_KEYS), defects);
  if (record === undefined) return undefined;
  const kind = read(record, 'kind', path, `'secret-scan' or 'static-analysis'`, (v): v is 'secret-scan' | 'static-analysis' => v === 'secret-scan' || v === 'static-analysis', defects);
  if (kind === undefined) return undefined;
  if (kind === 'static-analysis') {
    const config = read(record, 'config', path, 'the rules, as non-empty text; static analysis has none of its own', isNonEmptyString, defects);
    return config === undefined ? undefined : { kind, config };
  }
  const config = read(record, 'config', path, `the rules as non-empty text, or null for the image's own`, (v): v is string | null => v === null || isNonEmptyString(v), defects);
  return config === undefined ? undefined : { kind, config };
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && CHAR_CLASSES.identifier.test(value);
}

function validateSubscription(value: unknown, path: string, defects: PolicyDefect[]): TriggerSubscription | undefined {
  const record = shape(value, path, keysOf(SUBSCRIPTION_KEYS), defects);
  if (record === undefined) return undefined;
  const id = read(record, 'id', path, 'a lowercase identifier of at most 64 characters', isIdentifier, defects);
  const kind = read<TriggerKind>(record, 'kind', path, 'a trigger kind', isTriggerKind, defects);
  const source = read(record, 'source', path, `'github' or 'slack'`, (v): v is 'github' | 'slack' => v === 'github' || v === 'slack', defects);
  const transport = read(record, 'transport', path, `'signed-webhook'`, (v): v is 'signed-webhook' => v === 'signed-webhook', defects);
  const secret = read(record, 'secret', path, `the name of a host variable starting ${WEBHOOK_SECRET_PREFIX}`, (v): v is string => typeof v === 'string' && SECRET_NAME.test(v), defects);
  const trustCeiling = read<AuthorTrust>(record, 'trustCeiling', path, 'an author trust level', isAuthorTrust, defects);
  const labels = readArray<string>(record, 'labels', path, 'a label of at most 50 characters with no space or comma', (v): v is string => typeof v === 'string' && LABEL_CLASS.test(v), defects);
  // Absent, a subscription lists no environment, which grants none (A-R30-04, D-R30-01).
  const environments = Object.hasOwn(record, 'environments')
    ? readArray<string>(record, 'environments', path, 'an environment of at most 100 characters with no space', (v): v is string => typeof v === 'string' && ENVIRONMENT_CLASS.test(v), defects)
    : [];
  // Absent, a subscription lists no producer, which lets none through (R111).
  const producers = Object.hasOwn(record, 'producers')
    ? readArray<string>(record, 'producers', path, "'app:<slug>' or 'user:<login>', of at most 100 characters after the colon", (v): v is string => typeof v === 'string' && PRODUCER_CLASS.test(v), defects)
    : [];
  // Absent, a subscription grants no chat; on a `chat` subscription that is refused below (A-R33-04).
  const chat = Object.hasOwn(record, 'chat') && record.chat !== null ? validateChatGrant(record.chat, child(path, 'chat'), defects) : null;
  if (
    id === undefined || kind === undefined || source === undefined || transport === undefined
    || secret === undefined || trustCeiling === undefined || labels === undefined || environments === undefined || producers === undefined
    || chat === undefined
  ) return undefined;
  if (kind === 'human' || kind === 'scheduled') {
    defects.push({ path: child(path, 'kind'), problem: `'${kind}' is not delivered by a webhook; a subscription is for a kind a source sends` });
    return undefined;
  }
  // The source chooses the signature scheme, so it and the kind are one pair: Slack sends chat, GitHub the rest (R33).
  if ((kind === 'chat') !== (source === 'slack')) {
    defects.push({ path: child(path, 'source'), problem: kind === 'chat' ? `a 'chat' subscription's source is 'slack'` : `a '${source}' subscription is for '${source === 'slack' ? 'chat' : kind}'; '${kind}' is sent by 'github'` });
    return undefined;
  }
  if (chat !== null && kind !== 'chat') {
    defects.push({ path: child(path, 'chat'), problem: `only a 'chat' subscription carries a chat grant` });
    return undefined;
  }
  // No workspace and no channel is implied: a chat subscription with no grant would let none through, or all (I4).
  if (kind === 'chat' && chat === null) {
    defects.push({ path: child(path, 'chat'), problem: `a 'chat' subscription carries its grant: a workspace, at least one channel, its authors, and post; none is implied` });
    return undefined;
  }
  if (labels.length > 0 && kind !== 'issue') {
    defects.push({ path: child(path, 'labels'), problem: `only an 'issue' subscription carries labels` });
    return undefined;
  }
  if (environments.length > 0 && kind !== 'deploy-status') {
    defects.push({ path: child(path, 'environments'), problem: `only a 'deploy-status' subscription lists environments` });
    return undefined;
  }
  // No environment is implied: a deploy subscription that lists none would let none through, or all (I4, I5).
  if (kind === 'deploy-status' && environments.length === 0) {
    defects.push({ path: child(path, 'environments'), problem: `a 'deploy-status' subscription lists at least one environment; none is implied` });
    return undefined;
  }
  if (new Set(environments).size !== environments.length) {
    defects.push({ path: child(path, 'environments'), problem: 'the same environment appears more than once' });
    return undefined;
  }
  if (producers.length > 0 && kind !== 'deploy-status') {
    defects.push({ path: child(path, 'producers'), problem: `only a 'deploy-status' subscription lists producers` });
    return undefined;
  }
  // No producer is implied: a deploy subscription that lists none would let anyone who can write deployments report a result (I4, R111).
  if (kind === 'deploy-status' && producers.length === 0) {
    defects.push({ path: child(path, 'producers'), problem: `a 'deploy-status' subscription lists at least one producer; none is implied` });
    return undefined;
  }
  // Every workflow posts as this app, and a change can add a workflow: the change being judged could write the status (I3).
  if (producers.some((p) => producerKey(p) === producerKey(WORKFLOW_PRODUCER))) {
    defects.push({ path: child(path, 'producers'), problem: `'${WORKFLOW_PRODUCER}' is the app every workflow posts as, and a change can add a workflow, so it cannot be listed` });
    return undefined;
  }
  // GitHub holds a login unique without regard to case, so two spellings of one are one producer.
  if (new Set(producers.map(producerKey)).size !== producers.length) {
    defects.push({ path: child(path, 'producers'), problem: 'the same producer appears more than once' });
    return undefined;
  }
  return { id, kind, source, transport, secret, trustCeiling, labels, environments, producers, chat };
}

function isChatId(value: unknown): value is string {
  return typeof value === 'string' && CHAT_ID_CLASS.test(value);
}

/**
 * A chat subscription's grant (R33, A-R33-04): one workspace, at least one channel and none twice, each listed
 * user once with a trust, and `post` null or a host variable with the chat token's prefix. Every id is held to
 * the schema's class, so a grant can name nothing a delivery's field could not hold.
 */
function validateChatGrant(value: unknown, path: string, defects: PolicyDefect[]): ChatGrant | undefined {
  const record = shape(value, path, keysOf(CHAT_GRANT_KEYS), defects);
  if (record === undefined) return undefined;
  const id = 'an id of upper-case letters and digits, at most 32';
  const workspace = read(record, 'workspace', path, id, isChatId, defects);
  const channels = readArray<string>(record, 'channels', path, id, isChatId, defects);
  const authors = readArray<ChatAuthor>(record, 'authors', path, `{ user, trust }: a user's id and an author trust level`, (v): v is ChatAuthor => {
    if (!isRecord(v)) return false;
    return Object.keys(v).every((k) => Object.hasOwn(CHAT_AUTHOR_KEYS, k)) && isChatId(v.user) && isAuthorTrust(v.trust);
  }, defects);
  const post = read(record, 'post', path, `null, or the name of a host variable starting ${CHAT_TOKEN_PREFIX}`, (v): v is string | null => v === null || (typeof v === 'string' && CHAT_TOKEN_NAME.test(v)), defects);
  if (workspace === undefined || channels === undefined || authors === undefined || post === undefined) return undefined;
  if (channels.length === 0) {
    defects.push({ path: child(path, 'channels'), problem: 'a chat grant lists at least one channel; none is implied' });
    return undefined;
  }
  if (new Set(channels).size !== channels.length) {
    defects.push({ path: child(path, 'channels'), problem: 'the same channel appears more than once' });
    return undefined;
  }
  if (new Set(authors.map((a) => a.user)).size !== authors.length) {
    defects.push({ path: child(path, 'authors'), problem: 'the same user appears more than once' });
    return undefined;
  }
  return { workspace, channels, authors, post };
}

function validateSchedule(value: unknown, path: string, defects: PolicyDefect[]): TriggerSchedule | undefined {
  const record = shape(value, path, keysOf(SCHEDULE_KEYS), defects);
  if (record === undefined) return undefined;
  const id = read(record, 'id', path, 'a lowercase identifier of at most 64 characters', isIdentifier, defects);
  const template = read<TemplateId>(record, 'template', path, `a registered template (${TEMPLATE_IDS.join(', ')})`, isTemplateId, defects);
  const at = read(record, 'at', path, `a UTC time 'HH:MM'`, (v): v is string => typeof v === 'string' && DAILY_TIME.test(v), defects);
  if (id === undefined || template === undefined || at === undefined) return undefined;
  return { id, template, at };
}

/**
 * What the trigger policy means together (D-A-TF-03, the relational check
 * D-P3-13 left to admission until a registry existed). A non-human kind in
 * `enabled` needs its whole route; a subscription or schedule needs its kind
 * enabled; ids are unique. `human` keeps D-P3-05's route: an entry station,
 * a cap, and a floor, and no template.
 */
function routeDefects(triggers: TriggerPolicy, path: string, defects: PolicyDefect[]): void {
  const nonHuman = triggers.enabled.filter((kind) => kind !== 'human');
  for (const kind of nonHuman) {
    const missing: string[] = [];
    if (!Object.hasOwn(triggers.entryStation, kind)) missing.push('an entryStation');
    if (!Object.hasOwn(triggers.taskTemplate, kind)) missing.push('a registered taskTemplate');
    if (!Object.hasOwn(triggers.maxAutonomy, kind)) missing.push('a maxAutonomy');
    if (!Object.hasOwn(triggers.minAuthorTrust, kind)) missing.push('a minAuthorTrust');
    if (!hasFieldSchema(kind)) missing.push('a field schema in code, which this kind does not have');
    if (missing.length > 0) {
      defects.push({ path: child(path, 'enabled'), problem: `'${kind}' is enabled without ${missing.join(', ')}; a non-human kind is enabled only with its whole route` });
    }
    // The one registered template records a candidate at intake, and a run admitted from it starts there; any
    // other station would validate and route nothing (codex-5). A template that enters elsewhere widens this.
    const station = Object.hasOwn(triggers.entryStation, kind) ? triggers.entryStation[kind] : undefined;
    if (station !== undefined && station !== 'intake') {
      defects.push({ path: child(child(path, 'entryStation'), kind), problem: `'${kind}' enters at '${station}', but every registered template enters at intake` });
    }
  }
  if (nonHuman.length > 0) {
    for (const key of ['maxDeliveryAgeMs', 'candidateExpiryMs'] as const) {
      if (triggers[key] === undefined) defects.push({ path: child(path, key), problem: 'required while a non-human kind is enabled' });
    }
  }
  const unique = (ids: readonly string[], at: string): void => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) defects.push({ path: at, problem: `the id '${id}' appears more than once` });
      seen.add(id);
    }
  };
  const subscriptions = triggers.subscriptions ?? [];
  const schedules = triggers.schedules ?? [];
  unique(subscriptions.map((s) => s.id), child(path, 'subscriptions'));
  unique(schedules.map((s) => s.id), child(path, 'schedules'));
  subscriptions.forEach((s, i) => {
    if (!triggers.enabled.includes(s.kind)) {
      defects.push({ path: `${child(path, 'subscriptions')}[${String(i)}].kind`, problem: `'${s.kind}' is not enabled, so this subscription grants nothing` });
    }
  });
  if (schedules.length > 0 && !triggers.enabled.includes('scheduled')) {
    defects.push({ path: child(path, 'schedules'), problem: `'scheduled' is not enabled, so no schedule fires` });
  }
  // A job template runs a job in place of recording an event, so only a schedule's firing can name one (A-R13a-01).
  for (const [kind, template] of Object.entries(triggers.taskTemplate)) {
    if (kind !== 'scheduled' && isJobTemplate(template)) {
      defects.push({ path: child(child(path, 'taskTemplate'), kind), problem: `'${template}' is a job template, valid only on 'scheduled'` });
    }
    // A signal is attributed by the commit its event names, so only the two kinds that name one can carry it (D-A-OB-02).
    if (isSignalTemplate(template) && !SIGNAL_KINDS.some((k) => k === kind)) {
      defects.push({ path: child(child(path, 'taskTemplate'), kind), problem: `'${template}' is valid only on ${SIGNAL_KINDS.map((k) => `'${k}'`).join(' and ')}` });
    }
    // A deploy's result is a signal and nothing else: it records no candidate, starts no run and seats no model (R30).
    if (SIGNAL_ONLY_KINDS.some((k) => k === kind) && !isSignalTemplate(template)) {
      defects.push({ path: child(child(path, 'taskTemplate'), kind), problem: `'${kind}' takes 'observe-signal' and no other template` });
    }
    // A mention records a candidate for a person to read, and nothing else: no message chooses a template (R33, I7).
    if (kind === 'chat' && template !== 'intake-candidate') {
      defects.push({ path: child(child(path, 'taskTemplate'), kind), problem: `'chat' takes 'intake-candidate' and no other template` });
    }
    // A bug fix is drafted from a report a person read, and only a tracker's issue is one (A-R16-01).
    if (isRunTemplate(template) && !BUG_FIX_KINDS.some((k) => k === kind)) {
      defects.push({ path: child(child(path, 'taskTemplate'), kind), problem: `'${template}' is valid only on ${BUG_FIX_KINDS.map((k) => `'${k}'`).join(' and ')}` });
    }
  }
  // An observe template with no window would never close one, or close it at once; neither is implied (I5, D-R8a-05).
  const observing = Object.values(triggers.taskTemplate).some(isObserveTemplate) || schedules.some((s) => isObserveTemplate(s.template));
  if (observing && triggers.observe === undefined) {
    defects.push({ path: child(path, 'observe'), problem: 'required while a template is observe-signal or observe-history; no window is implied' });
  }
  // Two walks of one branch would each record the same reversal and race to close the same window.
  // A walk closes windows; with no route for failed checks, a closed window would read as free of failures that were
  // never collected. So observing needs ci-failure enabled, sent to observe-signal, through a subscription (codex-8, I5).
  if (schedules.some((s) => s.template === 'observe-history')) {
    const routed = triggers.enabled.includes('ci-failure') && triggers.taskTemplate['ci-failure'] === 'observe-signal' && subscriptions.some((s) => s.kind === 'ci-failure');
    if (!routed) {
      defects.push({ path: child(path, 'schedules'), problem: "'observe-history' needs 'ci-failure' enabled, routed to 'observe-signal', through a subscription; without it no failed check is collected" });
    }
  }
  // The loop reads no window and no sample it was not given (I5, R11); each firing reads the one before it, so one schedule keeps the record (D-R11-01).
  if (schedules.some((s) => s.template === 'learn-proposals') && triggers.learning === undefined) {
    defects.push({ path: child(path, 'learning'), problem: "required while a schedule names 'learn-proposals'; no window and no least sample are implied" });
  }
  if (schedules.filter((s) => s.template === 'learn-proposals').length > 1) {
    defects.push({ path: child(path, 'schedules'), problem: `'learn-proposals' is named by more than one schedule; each firing reads the one before it` });
  }
  if (schedules.filter((s) => s.template === 'observe-history').length > 1) {
    defects.push({ path: child(path, 'schedules'), problem: `'observe-history' is named by more than one schedule; one walk keeps the record` });
  }
  schedules.forEach((s, i) => {
    if (isSignalTemplate(s.template)) {
      defects.push({ path: `${child(path, 'schedules')}[${String(i)}].template`, problem: `'${s.template}' records a delivery that names a commit; a schedule's firing names none` });
    }
    if (isRunTemplate(s.template)) {
      defects.push({ path: `${child(path, 'schedules')}[${String(i)}].template`, problem: `'${s.template}' records an issue someone reported; a schedule's firing is none` });
    }
    if (s.template === 'nightly-security' && triggers.nightly === undefined) {
      defects.push({ path: `${child(path, 'schedules')}[${String(i)}].template`, problem: `'nightly-security' needs a nightly block naming its scanners and advisory host` });
    }
  });
}

function validateRoles(
  value: unknown, path: string, defects: PolicyDefect[],
): Record<RoleId, CapabilityScope> | undefined {
  if (!isRecord(value)) {
    defects.push({ path, problem: `expected an object keyed by role id, found ${describe(value)}` });
    return undefined;
  }
  const entries: Array<[string, CapabilityScope]> = [];
  let ok = true;
  for (const roleId of Object.keys(value)) {
    if (!isNonEmptyString(roleId) || RESERVED_ROLE_IDS.includes(roleId)) {
      ok = false;
      defects.push({ path: child(path, roleId), problem: 'not a usable role id' });
      continue;
    }
    const scope = validateScope(value[roleId], child(path, roleId), defects);
    if (scope === undefined) {
      ok = false;
      continue;
    }
    entries.push([roleId, scope]);
  }
  return ok ? Object.fromEntries(entries) : undefined;
}

/**
 * The only path from an unvalidated value to a `PolicyDocument`. Returns every
 * defect it finds; an `ok: true` result means nothing was wrong, not that
 * something was repaired.
 */
export function validatePolicyDocument(input: unknown): DocumentValidation {
  const defects: PolicyDefect[] = [];
  const record = shape(input, '', keysOf(DOCUMENT_KEYS), defects);
  if (record === undefined) return { ok: false, defects };

  const globalCap = read<AutonomyLevel>(record, 'globalCap', '', 'an autonomy level 0-3', isAutonomyLevel, defects);
  const stationCaps = readPartialMap<StationId, AutonomyLevel>(
    record, 'stationCaps', '', 'a station id', isStationId, 'an autonomy level 0-3', isAutonomyLevel, defects,
  );
  const approvals = readPartialMap<ApprovalKey, ApprovalOutcome>(
    record, 'approvals', '', `a 'station:level' key`, isApprovalKey,
    `one of 'auto', 'human-required', 'blocked'`, isApprovalOutcome, defects,
  );
  const protectedPaths = readArray<string>(record, 'protectedPaths', '', 'a non-empty path or glob', isNonEmptyString, defects);
  // Absent from a document written before R10: no path is sensitive (A-R10-01).
  const sensitivePaths = Object.hasOwn(record, 'sensitivePaths') ? validateSensitivePaths(record.sensitivePaths, defects) : {};
  // Absent from a document written before R34: no install may reach anything (A-R34-01, I4). Each entry is one host, as an egress entry is.
  const installRegistries = Object.hasOwn(record, 'installRegistries')
    ? readArray<string>(record, 'installRegistries', '', 'one host: no wildcard, path, or whitespace', (v): v is string => isNonEmptyString(v) && isHostLiteral(v), defects)
    : [];
  // Absent from a document written before R25: no rule needs a property check (D-R25-05).
  const propertyPerAuthorizationRule = Object.hasOwn(record, 'propertyPerAuthorizationRule')
    ? read<boolean>(record, 'propertyPerAuthorizationRule', '', 'true or false', (x): x is boolean => typeof x === 'boolean', defects)
    : false;
  const roles = Object.hasOwn(record, 'roles')
    ? validateRoles(record.roles, 'roles', defects)
    : undefined;
  if (!Object.hasOwn(record, 'roles')) {
    defects.push({ path: 'roles', problem: 'required key is missing; expected an object keyed by role id' });
  }
  const triggers = Object.hasOwn(record, 'triggers')
    ? validateTriggers(record.triggers, 'triggers', defects)
    : undefined;
  if (!Object.hasOwn(record, 'triggers')) {
    defects.push({ path: 'triggers', problem: 'required key is missing; expected a trigger policy' });
  }
  const concurrencyRecord = Object.hasOwn(record, 'concurrency')
    ? shape(record.concurrency, 'concurrency', keysOf(CONCURRENCY_KEYS), defects)
    : undefined;
  if (!Object.hasOwn(record, 'concurrency')) {
    defects.push({ path: 'concurrency', problem: 'required key is missing; expected { maxParallelTasks, maxConflictRetries }' });
  }
  const maxParallelTasks = concurrencyRecord === undefined
    ? undefined
    : read(concurrencyRecord, 'maxParallelTasks', 'concurrency', 'a positive integer', isPositiveInteger, defects);
  const maxConflictRetries = concurrencyRecord === undefined
    ? undefined
    : read(concurrencyRecord, 'maxConflictRetries', 'concurrency', 'a non-negative integer', isNonNegativeInteger, defects);

  if (
    globalCap === undefined || stationCaps === undefined || approvals === undefined
    || protectedPaths === undefined || sensitivePaths === undefined || installRegistries === undefined || propertyPerAuthorizationRule === undefined || roles === undefined || triggers === undefined
    || maxParallelTasks === undefined || maxConflictRetries === undefined
    || defects.length > 0
  ) {
    // A defect with no undefined field is still a refusal: `shape` reports an
    // unknown key without failing the fields around it.
    return { ok: false, defects };
  }
  // A grant names a class the policy declares; one it does not would mount nothing and read as a grant (I4).
  for (const [roleId, scope] of Object.entries(roles)) {
    scope.sensitiveGrants.forEach((grant, i) => {
      if (!Object.hasOwn(sensitivePaths, grant)) {
        defects.push({ path: `roles.${roleId}.sensitiveGrants[${String(i)}]`, problem: `'${grant}' is not a class sensitivePaths declares` });
      }
    });
  }
  // Absent or null in a document written before R5a, and in a resolved policy that grants none: no graph is drafted (A-R5a-02, I4).
  const planning = Object.hasOwn(record, 'planning') && record.planning !== null ? validatePlanning(record.planning, roles, defects) : null;
  // Absent or null in a document written before R60: no run drafts its tests under it, and admission says so (A-R60-01, I5).
  const draftedChecks = Object.hasOwn(record, 'draftedChecks') && record.draftedChecks !== null ? validateDraftedChecks(record.draftedChecks, defects) : null;
  // Absent or null in a document written before R31: `review` seats one reviewer (A-R31-02).
  const reviewPanel = Object.hasOwn(record, 'reviewPanel') && record.reviewPanel !== null ? validateReviewPanel(record.reviewPanel, defects) : null;
  // Absent in a document written before R73: no class, and every change is reviewed as before (A-R73-02, I4).
  // Checked against the panel only once it validated, so a defect in the panel is not reported again as one in a class.
  const riskClasses = !Object.hasOwn(record, 'riskClasses') ? null : reviewPanel === undefined ? undefined : validateRiskClasses(record.riskClasses, reviewPanel, defects);
  // Absent or null in a document written before R32: no run may be previewed under it, and opening a view says so (A-R32-02, I4).
  const preview = Object.hasOwn(record, 'preview') && record.preview !== null ? validatePreview(record.preview, defects) : null;
  if (defects.length > 0 || planning === undefined || draftedChecks === undefined || reviewPanel === undefined || riskClasses === undefined || preview === undefined) return { ok: false, defects };
  return {
    ok: true,
    document: {
      globalCap, stationCaps, approvals, roles, protectedPaths, sensitivePaths, triggers,
      concurrency: { maxParallelTasks, maxConflictRetries },
      installRegistries,
      propertyPerAuthorizationRule,
      ...(planning === null ? {} : { planning }),
      ...(draftedChecks === null ? {} : { draftedChecks }),
      ...(reviewPanel === null ? {} : { reviewPanel }),
      ...(riskClasses === null ? {} : { riskClasses }),
      ...(preview === null ? {} : { preview }),
    },
  };
}

/**
 * The review panel (A-R31-02): two seats at least, since a panel of one
 * reviewer is not a panel, and no more than `REVIEW_PANEL_MAX_SEATS`, each a
 * family in a driver's alphabet. A family may repeat: two seats of one
 * family on different drivers or models are two reviewers, and admission
 * refuses two that resolve to one.
 */
function validateReviewPanel(value: unknown, defects: PolicyDefect[]): ReviewPanelGrant | undefined {
  const record = shape(value, 'reviewPanel', keysOf(REVIEW_PANEL_KEYS), defects);
  if (record === undefined) return undefined;
  const families = readArray<ModelFamily>(record, 'families', 'reviewPanel', "a model family of lower-case letters, digits, '.', '_' and '-'", isModelFamily, defects);
  if (families === undefined) return undefined;
  if (families.length < 2) {
    defects.push({ path: 'reviewPanel.families', problem: `names ${String(families.length)} seat${families.length === 1 ? '' : 's'}; a panel of one reviewer is not a panel, and a policy that wants one reviewer names no panel` });
    return undefined;
  }
  if (families.length > REVIEW_PANEL_MAX_SEATS) {
    defects.push({ path: 'reviewPanel.families', problem: `names ${String(families.length)} seats, over the ${String(REVIEW_PANEL_MAX_SEATS)} a panel may hold; the host builds three drivers, so a further seat could only repeat one` });
    return undefined;
  }
  // Absent in a document written before R73: every seat reviews every change (A-R73-02).
  if (!Object.hasOwn(record, 'seats')) return { families };
  const most = families.length;
  const seats = read(record, 'seats', 'reviewPanel', `a whole number of seats from 1 to the ${String(most)} the panel names`, (v): v is number => isPositiveInteger(v) && v <= most, defects);
  return seats === undefined ? undefined : { families, seats };
}

/**
 * The risk classes (A-R73-02). Each is named as a sensitive class is, holds
 * tree-relative globs as a sensitive class does, and fixes one or more of a
 * floor tier, a seat count and a person's approval. Nothing here can lower a
 * review: a tier is only ever a floor, a seat count below the panel's
 * default or above its families is refused, and the one approval a class
 * may name is `human-required` (I5). A class that fixes none would change
 * nothing, and is refused rather than read as a class.
 */
function validateRiskClasses(value: unknown, panel: ReviewPanelGrant | null, defects: PolicyDefect[]): Record<string, RiskClass> | undefined {
  if (!isRecord(value)) {
    defects.push({ path: 'riskClasses', problem: `expected an object keyed by class name, found ${describe(value)}` });
    return undefined;
  }
  const before = defects.length;
  const out: Record<string, RiskClass> = {};
  for (const name of Object.keys(value)) {
    const at = child('riskClasses', name);
    if (!isSensitiveClass(name)) {
      defects.push({ path: at, problem: 'not a class name: lower-case letters, digits, and hyphens, starting with a letter' });
      continue;
    }
    const record = shape(value[name], at, keysOf(RISK_CLASS_KEYS), defects);
    if (record === undefined) continue;
    const paths = readArray<string>(record, 'paths', at, 'a non-empty glob string', isNonEmptyString, defects);
    if (paths?.length === 0) defects.push({ path: child(at, 'paths'), problem: 'a class with no glob classifies nothing' });
    const unrooted = (paths ?? []).filter((glob) => !isTreeRelativeGlob(glob));
    if (unrooted.length > 0) {
      defects.push({
        path: child(at, 'paths'),
        problem: `a glob must be tree-relative, with '/' separators and no leading '/', './', drive, or '..' segment: ${unrooted.map((g) => JSON.stringify(g)).join(', ')}`,
      });
    }
    const fixed: Omit<RiskClass, 'paths'> = {};
    if (Object.hasOwn(record, 'reviewTier')) {
      const tier = read(record, 'reviewTier', at, "one of 'fast', 'standard', 'deep'", isModelTier, defects);
      if (tier !== undefined) fixed.reviewTier = tier;
    }
    if (Object.hasOwn(record, 'reviewSeats')) {
      const seats = read(record, 'reviewSeats', at, 'a whole number of the panel\'s seats', isPositiveInteger, defects);
      const where = child(at, 'reviewSeats');
      if (seats !== undefined && panel === null) {
        defects.push({ path: where, problem: 'counts seats of a review panel, and this policy names none: set reviewPanel.families' });
      } else if (seats !== undefined && panel !== null && seats > panel.families.length) {
        defects.push({ path: where, problem: `is ${String(seats)}, over the ${String(panel.families.length)} seats reviewPanel.families names` });
      } else if (seats !== undefined && panel !== null && seats < (panel.seats ?? panel.families.length)) {
        defects.push({ path: where, problem: `is ${String(seats)}, below the ${String(panel.seats ?? panel.families.length)} seats reviewPanel.seats gives every change; a class can add review and never remove any` });
      } else if (seats !== undefined) {
        fixed.reviewSeats = seats;
      }
    }
    if (Object.hasOwn(record, 'approval')) {
      const approval = read(record, 'approval', at, "'human-required', the one approval a class may name; a class can add a person and never remove one", (v): v is 'human-required' => v === 'human-required', defects);
      if (approval !== undefined) fixed.approval = approval;
    }
    if (!Object.hasOwn(record, 'reviewTier') && !Object.hasOwn(record, 'reviewSeats') && !Object.hasOwn(record, 'approval')) {
      defects.push({ path: at, problem: 'fixes none of reviewTier, reviewSeats and approval, so it would change nothing' });
    }
    if (paths !== undefined) out[name] = { paths, ...fixed };
  }
  return defects.length > before ? undefined : out;
}

/**
 * The preview grant (A-R32-02): a command of at least one argument, none
 * empty, and three positive integers, each within its stated most. The wait
 * is shorter than the sandbox's life, which covers it: a grant that could
 * spend its whole life waiting could open nothing.
 */
function validatePreview(value: unknown, defects: PolicyDefect[]): PreviewGrant | undefined {
  const before = defects.length;
  const record = shape(value, 'preview', keysOf(PREVIEW_KEYS), defects);
  if (record === undefined) return undefined;
  const argument = (v: unknown): v is string => typeof v === 'string' && v !== '' && !v.includes('\0');
  const serve = readArray<string>(record, 'serve', 'preview', 'a non-empty argument', argument, defects);
  if (serve?.length === 0) defects.push({ path: 'preview.serve', problem: 'names no command; a view is served by the command written here and by nothing else' });
  const within = (most: number) => (v: unknown): v is number => isPositiveInteger(v) && v <= most;
  const port = read(record, 'port', 'preview', 'a port from 1 to 65535', within(65_535), defects);
  const readyWithinMs = read(record, 'readyWithinMs', 'preview', `a positive integer of at most ${String(PREVIEW_READY_CAP_MS)}`, within(PREVIEW_READY_CAP_MS), defects);
  const maxOpenMs = read(record, 'maxOpenMs', 'preview', `a positive integer of at most ${String(PREVIEW_OPEN_CAP_MS)}`, within(PREVIEW_OPEN_CAP_MS), defects);
  if (readyWithinMs !== undefined && maxOpenMs !== undefined && readyWithinMs >= maxOpenMs) {
    defects.push({ path: 'preview.readyWithinMs', problem: 'is not less than preview.maxOpenMs, which covers it; the wait for the server could spend the whole life of the view' });
  }
  const [program, ...rest] = serve ?? [];
  if (program === undefined || port === undefined || readyWithinMs === undefined || maxOpenMs === undefined || defects.length > before) return undefined;
  return { serve: [program, ...rest], port, readyWithinMs, maxOpenMs };
}

/** What a drafted check is built with (A-R60-01): a timeout and a case count, each a positive integer. */
function validateDraftedChecks(value: unknown, defects: PolicyDefect[]): DraftedChecksGrant | undefined {
  const record = shape(value, 'draftedChecks', keysOf(DRAFTED_CHECKS_KEYS), defects);
  if (record === undefined) return undefined;
  const timeoutMs = read(record, 'timeoutMs', 'draftedChecks', 'a positive integer', isPositiveInteger, defects);
  const propertyRuns = read(record, 'propertyRuns', 'draftedChecks', 'a positive integer', isPositiveInteger, defects);
  if (timeoutMs === undefined || propertyRuns === undefined) return undefined;
  return { timeoutMs, propertyRuns };
}

/**
 * The planning grant (A-R5a-02): at least one build task, and at least one
 * role, each defined, each granted `build`, none a reviewing role, none
 * listed twice. A role a planner may seat a builder under that has no scope
 * at `build` would be a task no policy lets run, and a reviewing role would
 * seat an author as the identity that reviews it (R9).
 */
function validatePlanning(value: unknown, roles: Readonly<Record<RoleId, CapabilityScope>>, defects: PolicyDefect[]): PlanningGrant | undefined {
  const before = defects.length;
  const record = shape(value, 'planning', keysOf(PLANNING_KEYS), defects);
  if (record === undefined) return undefined;
  const maxBuildTasks = read(record, 'maxBuildTasks', 'planning', 'a positive integer', isPositiveInteger, defects);
  const named = readArray<string>(record, 'roles', 'planning', 'a role id', isNonEmptyString, defects);
  if (named?.length === 0) defects.push({ path: 'planning.roles', problem: 'a planner with no role to seat a builder under can draft no graph' });
  (named ?? []).forEach((role, i) => {
    const at = `planning.roles[${String(i)}]`;
    if (named?.indexOf(role) !== i) defects.push({ path: at, problem: `'${role}' is listed twice` });
    else if (REVIEWING_ROLES.includes(role as RoleId)) defects.push({ path: at, problem: `'${role}' is a role a review seat runs under; a build task may not author under it` });
    else if (!Object.hasOwn(roles, role)) defects.push({ path: at, problem: `'${role}' is not a role this policy defines` });
    else if (roles[role as RoleId]?.stations.includes('build') !== true) defects.push({ path: at, problem: `'${role}' is granted no scope at build` });
  });
  if (maxBuildTasks === undefined || named === undefined || defects.length > before) return undefined;
  return { maxBuildTasks, roles: named as RoleId[] };
}

/** Whether `glob` can match a path as the runtime names one: relative to the tree's root, `/`-separated, never leaving it. */
function isTreeRelativeGlob(glob: string): boolean {
  if (glob.startsWith('/') || glob.startsWith('./') || glob.includes('\\') || /^[A-Za-z]:/u.test(glob)) return false;
  return !glob.split('/').some((segment) => segment === '..' || segment === '.' || segment === '');
}

/** Each class an identifier holding at least one non-empty glob (A-R10-01). */
function validateSensitivePaths(value: unknown, defects: PolicyDefect[]): Record<SensitiveClass, string[]> | undefined {
  if (!isRecord(value)) {
    defects.push({ path: 'sensitivePaths', problem: `expected an object keyed by class name, found ${describe(value)}` });
    return undefined;
  }
  const out: Record<SensitiveClass, string[]> = {};
  let ok = true;
  for (const name of Object.keys(value)) {
    if (!isSensitiveClass(name)) {
      ok = false;
      defects.push({ path: child('sensitivePaths', name), problem: 'not a class name: lower-case letters, digits, and hyphens, starting with a letter' });
      continue;
    }
    const globs = readArray<string>(value, name, 'sensitivePaths', 'a non-empty glob string', isNonEmptyString, defects);
    if (globs === undefined) {
      ok = false;
      continue;
    }
    if (globs.length === 0) {
      ok = false;
      defects.push({ path: child('sensitivePaths', name), problem: 'a class with no glob classifies nothing' });
      continue;
    }
    // Matched against tree-relative paths with `/`, so a glob that cannot name one would classify nothing (codex-4).
    const unrooted = globs.filter((glob) => !isTreeRelativeGlob(glob));
    if (unrooted.length > 0) {
      ok = false;
      defects.push({
        path: child('sensitivePaths', name),
        problem: `a glob must be tree-relative, with '/' separators and no leading '/', './', drive, or '..' segment: ${unrooted.map((g) => JSON.stringify(g)).join(', ')}`,
      });
      continue;
    }
    out[name] = globs;
  }
  return ok ? out : undefined;
}

/** Formats defects for a refusal message: one per line, path first. */
export function formatDefects(defects: readonly PolicyDefect[]): string {
  return defects.map((d) => `  ${d.path}: ${d.problem}`).join('\n');
}
