/**
 * A spec carried from an earlier run (R74, A-R74-02): the spec a person
 * approved in a run of this Vault, admitted byte for byte as a new run's
 * spec. Everything here is read from records the runtime wrote, never from
 * the request (I2): who approved the spec is the earlier run's draft lock,
 * and the bytes are its draft record, each held to the hash that names it.
 *
 * Nothing of the earlier run but the approved spec is read: not its intent,
 * a person's notes on a rejected draft, its critic's findings, its tests or
 * its plan, and no approval crosses from one run to the other (I4, I7).
 */
import { createHash } from 'node:crypto';
import type { DraftRef, RunId, RunState, VaultRef } from '@olympus-ai/core';
import { draftDigest, type AdmittedArtifact, type DraftFile, type DraftLockRecord, type DraftRecord, type Vault } from '@olympus-ai/vault';
import { specDraftPaths, withStackFacts } from './drafting.js';
import { parseSecurityPart, type SecurityPart } from './security.js';
import { parseQuestions, parseRunRequirements, type RunRequirements } from './spec-parts.js';
import { stackFacts, type StackFacts } from './stack-facts.js';
import type { RequestProblem, RequestProblemCode } from './validate.js';

/** The request's name for an earlier run whose approved spec is carried. */
export interface CarriedFrom {
  readonly from: RunId;
}

/** One carried file: where it is admitted in the new run, the hash of its bytes, and those bytes. */
export interface CarriedFile {
  readonly admitted: AdmittedArtifact;
  readonly bytes: Uint8Array;
}

/** What admission read of the earlier run, every check passed: the bytes to admit, at the new run's own draft paths, and the parts parsed. */
export interface CarriedRead {
  readonly from: RunId;
  readonly lockSha256: string;
  readonly draft: DraftRef;
  readonly spec: CarriedFile;
  readonly security: CarriedFile;
  readonly runRequirements: CarriedFile;
  readonly questions: CarriedFile;
  readonly securityPart: SecurityPart;
  readonly requirements: RunRequirements;
  /**
   * What the runtime derived from the earlier run's base and wrote over the
   * part, as its draft record holds it (R138); null for a record stored
   * before the runtime recorded it, which cannot say.
   */
  readonly derived: StackFacts | null;
}

export type CarriedOutcome = { readonly ok: true; readonly carried: CarriedRead } | { readonly ok: false; readonly problems: RequestProblem[] };

const AT = 'artifacts.spec.from';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function refused(code: RequestProblemCode, message: string): CarriedOutcome {
  return { ok: false, problems: [{ path: AT, code, message }] };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function json(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

/** A record the runtime stored under the hash of its bytes, read and held to that hash; undefined where it cannot be read or does not match. */
async function hashed(vault: Vault, ref: VaultRef): Promise<{ value: unknown; hash: string } | undefined> {
  let bytes: Uint8Array;
  try {
    bytes = await vault.read(ref);
  } catch {
    return undefined;
  }
  const hash = sha256(bytes);
  return hash === ref.hash ? { value: json(bytes), hash } : undefined;
}

/**
 * Checks one to seven of the spec's "What admission checks", in its order,
 * each read from the Vault alone and before a base is taken: the earlier
 * run exists and is not this one; its spec was drafted, not supplied or
 * itself carried; it is not a bug fix; it holds a lock at `spec`; the lock
 * says a person approved it; the draft the lock names is among its attempts
 * and the store holds exactly the bytes the lock names; and the draft is a
 * spec's four files, each part of which parses.
 */
export async function readCarriedSpec(vault: Vault, runId: RunId, from: RunId): Promise<CarriedOutcome> {
  const named = `run ${from}`;
  // 1. Exists in this Vault, and is not this run.
  if (from === runId) return refused('same-run', `${named} is this run; a run carries the spec of an earlier one`);
  let state: RunState;
  try {
    state = await vault.readRunState(from);
  } catch {
    return refused('unknown-run', `${named} is not a run this Vault holds`);
  }
  if (state.runId !== from) return refused('unknown-run', `${named} is not a run this Vault holds`);
  // 2. Its spec was drafted. The admission record is named by its run and its hash is checked by `read`.
  let admission: unknown;
  try {
    admission = json(await vault.read(state.admission));
  } catch {
    return refused('unreadable', `${named}'s admission record cannot be read from the store`);
  }
  const artifacts = isRecord(admission) ? admission.artifacts : undefined;
  const spec = isRecord(artifacts) ? artifacts.spec : undefined;
  const run = isRecord(admission) ? admission.run : undefined;
  if (!isRecord(run) || run.id !== from || !isRecord(spec)) return refused('unreadable', `${named}'s admission record holds no run and spec this check can read`);
  if (spec.source === 'carried') {
    const earlier = typeof spec.from === 'string' ? spec.from : 'an earlier run';
    return refused('carried', `${named} carried its spec from run ${earlier}; name run ${earlier}, the run that drafted it`);
  }
  if (spec.source !== 'drafted') return refused('not-drafted', `${named} was admitted with its spec supplied, not drafted: name those files with --spec`);
  // 3. Not a bug fix: its spec is held to its intent's parts.
  if (isRecord(admission) && admission.template === 'bug-fix') return refused('bug-fix', `${named} is a bug-fix run, whose spec is held to its intent's parts and is not carried`);
  // 4. A lock at `spec`.
  const drafts = state.drafts.spec;
  const lockRef = drafts?.locked ?? null;
  if (drafts === undefined || lockRef === null) {
    return refused('not-locked', `${named} holds no approved spec: its draft is still at the gate, was rejected, or was never approved`);
  }
  const lockRead = await hashed(vault, lockRef);
  const lock = lockRead?.value as Partial<DraftLockRecord> | undefined;
  if (lockRead === undefined || !isRecord(lock) || lock.runId !== from || lock.station !== 'spec' || !isRecord(lock.draft) || typeof lock.draft.sha256 !== 'string' || !Number.isSafeInteger(lock.draft.attempt) || lock.draft.attempt < 1 || !Array.isArray(lock.files) || !isRecord(lock.approval)) {
    return refused('not-the-lock', `${named}'s spec lock record does not hash to the hash its run state names, or is not a lock at spec`);
  }
  // 5. A person approved it: the lock record says so, and nothing in the request can (I2).
  if (lock.approval.by !== 'principal') return refused('not-a-person', `${named}'s spec was approved by the policy, not by a person; only a spec a person approved is carried`);
  // 6. The draft the lock names is among the attempts, and the store holds exactly the bytes the lock names (I5).
  const draftRef: DraftRef = { sha256: lock.draft.sha256, attempt: lock.draft.attempt };
  const notTheLock = (what: string): CarriedOutcome => refused('not-the-lock', `${named}: the store does not hold what its spec lock names: ${what}`);
  const attempt = drafts.attempts.find((a) => a.attempt === draftRef.attempt && a.sha256 === draftRef.sha256);
  if (attempt?.draft == null) return notTheLock(`no attempt drafted ${draftRef.sha256} as attempt ${String(draftRef.attempt)}`);
  const recordRead = await hashed(vault, attempt.draft);
  const record = recordRead?.value as Partial<DraftRecord> | undefined;
  if (recordRead === undefined || !isRecord(record) || !Array.isArray(record.files)) return notTheLock('the draft record does not hash to the hash its attempt names');
  if (record.runId !== from || record.station !== 'spec' || record.attempt !== draftRef.attempt || record.sha256 !== draftRef.sha256) return notTheLock("the draft record is not that attempt's");
  const files = record.files as readonly unknown[];
  const isFile = (f: unknown): f is DraftFile => isRecord(f) && typeof f.path === 'string' && typeof f.sha256 === 'string' && typeof f.base64 === 'string';
  if (!files.every(isFile)) return notTheLock('the draft record does not hold a list of files');
  const bytesOf = new Map<string, Uint8Array>();
  for (const file of files) {
    const bytes = Buffer.from(file.base64, 'base64');
    if (sha256(bytes) !== file.sha256) return notTheLock(`the bytes of ${JSON.stringify(file.path)} do not hash to its entry`);
    bytesOf.set(file.path, bytes);
  }
  if (draftDigest(files) !== draftRef.sha256) return notTheLock("the draft's files do not hash to the draft's hash");
  // The lock's files, by path: a path named twice names one file, so it cannot stand in for another.
  const lockedOf = new Map<string, unknown>();
  for (const l of lock.files as readonly unknown[]) if (isRecord(l) && typeof l.path === 'string') lockedOf.set(l.path, l.sha256);
  const sameFiles = lockedOf.size === (lock.files as readonly unknown[]).length && lockedOf.size === files.length && bytesOf.size === files.length
    && files.every((f) => lockedOf.get(f.path) === f.sha256);
  if (!sameFiles) return notTheLock('the draft record lists other files than the lock');
  // What the earlier base gave, as the runtime recorded it (R138). A record that holds the field and cannot be read is refused, never read as silent (I5).
  const derived = record.stackFacts === undefined ? null : stackFactsOf(record.stackFacts);
  if (derived === undefined) return notTheLock("the draft record's stack facts are not a framework, a test command and a test directory, each derived or null");
  // 7. A spec's four files and no other, each part as a supplied part parses. A file a person approved with the spec is not left behind without a word.
  const theirs = specDraftPaths(from);
  const ours = specDraftPaths(runId);
  const expected = [theirs.spec, theirs.security, theirs.runRequirements, theirs.questions];
  const other = files.map((f) => f.path).filter((p) => !expected.includes(p)).sort();
  if (other.length > 0) return refused('not-a-spec-draft', `${named}'s approved draft holds ${other.map((p) => JSON.stringify(p)).join(', ')}, which a carried spec has no place for; only a spec, its security part, its run requirements and its questions are carried`);
  const missing = expected.filter((p) => !bytesOf.has(p));
  if (missing.length > 0) return refused('not-a-spec-draft', `${named}'s approved draft holds no ${missing.map((p) => JSON.stringify(p)).join(', ')}`);
  const at = (theirsPath: string, oursPath: string): CarriedFile => {
    const bytes = bytesOf.get(theirsPath) ?? new Uint8Array();
    return { admitted: { path: oursPath, sha256: sha256(bytes) }, bytes };
  };
  const carried = {
    spec: at(theirs.spec, ours.spec),
    security: at(theirs.security, ours.security),
    runRequirements: at(theirs.runRequirements, ours.runRequirements),
    questions: at(theirs.questions, ours.questions),
  };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(carried.spec.bytes);
  } catch {
    return refused('not-a-spec-draft', `${named}'s approved spec is not UTF-8 text`);
  }
  if (text.trim() === '') return refused('not-a-spec-draft', `${named}'s approved spec is empty`);
  const security = parseSecurityPart(json(carried.security.bytes));
  const requirements = parseRunRequirements(json(carried.runRequirements.bytes), 'runRequirements');
  const questions = parseQuestions(json(carried.questions.bytes), 'questions');
  const unparsed = [...(security.ok ? [] : security.problems), ...(requirements.ok ? [] : requirements.problems), ...(questions.ok ? [] : questions.problems)];
  if (!security.ok || !requirements.ok || !questions.ok) {
    return { ok: false, problems: unparsed.map((p) => ({ path: AT, code: 'not-a-spec-draft' as const, message: `${named}'s approved draft: ${p.path}: ${p.message}` })) };
  }
  return {
    ok: true,
    carried: { from, lockSha256: lockRead.hash, draft: draftRef, ...carried, securityPart: security.part, requirements: requirements.part, derived },
  };
}

const FACTS = ['testCommand', 'framework', 'testDirectory'] as const;

/** A stored record's stack facts, each a value of its kind or null and nothing else; undefined where they are not. */
function stackFactsOf(value: unknown): StackFacts | undefined {
  if (!isRecord(value) || Object.keys(value).length !== FACTS.length || !FACTS.every((fact) => Object.hasOwn(value, fact))) return undefined;
  const text = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v !== '');
  const { framework, testCommand, testDirectory } = value;
  if (!text(framework) || !text(testDirectory)) return undefined;
  if (testCommand === null) return { framework, testCommand: null, testDirectory };
  if (!Array.isArray(testCommand) || !testCommand.every((part): part is string => typeof part === 'string')) return undefined;
  const [first, ...rest] = testCommand;
  // The first word names the program the command runs (gemini-4).
  return first === undefined || first === '' ? undefined : { framework, testCommand: [first, ...rest], testDirectory };
}

/**
 * Check nine: the facts the runtime derives from the new base, written over
 * the carried run-requirements part as drafting writes them, leave its bytes
 * as they are (decision 2). Otherwise the part describes a repository that
 * has moved since the spec was approved, and each field that differs is
 * named; the run is refused and a fresh draft is the way on.
 */
export async function movedStackProblems(base: string, carried: CarriedRead): Promise<RequestProblem[]> {
  return stackMovedProblems(await stackFacts(base), carried);
}

/**
 * Check nine over facts already derived from the new base: the part's bytes
 * (R74), and the facts the earlier base derived, which the part's bytes
 * cannot show where the new base derives none (R138). The two name disjoint
 * fields: the first a fact the new base derives, the second one it does not.
 */
export function stackMovedProblems(facts: StackFacts, carried: CarriedRead): RequestProblem[] {
  return [...partMoved(facts, carried), ...derivedMoved(facts, carried)];
}

/**
 * R138: a fact the earlier base derived and the new base does not is a fact
 * the runtime would have written and now cannot, so the part still holds the
 * earlier base's value and nothing holds it to this one. Where neither base
 * derives it, nothing the runtime can read has moved, and the drafter's value is
 * admitted as it was approved: nothing here holds a fact the runtime cannot
 * derive to the new base (codex-1, gemini-1). A record stored before the runtime recorded what
 * its base derived is admitted only where the new base derives all three, so
 * that the part's bytes alone decide; otherwise it cannot be told (I5).
 */
function derivedMoved(facts: StackFacts, carried: CarriedRead): RequestProblem[] {
  const earlier = carried.derived;
  if (earlier === null) {
    const underived = FACTS.filter((fact) => facts[fact] === null);
    if (underived.length === 0) return [];
    return [{
      path: AT,
      code: 'stack-unrecorded',
      message: `run ${carried.from}'s draft record does not hold what its base derived, as a record stored before the runtime recorded it, and the new base derives no ${underived.join(', ')}: whether the repository has moved since the spec was approved cannot be told, so draft it again`,
    }];
  }
  return FACTS.filter((fact) => earlier[fact] !== null && facts[fact] === null).map((fact) => ({
    path: AT,
    code: 'stack-moved' as const,
    message: `run ${carried.from}'s base derived ${fact} ${JSON.stringify(earlier[fact])}, and the new base derives none: the repository has moved since the spec was approved, so draft it again`,
  }));
}

/** R74: the facts the new base derives, written over the carried part, leave its bytes as they are. */
function partMoved(facts: StackFacts, carried: CarriedRead): RequestProblem[] {
  const part = carried.runRequirements;
  const file: DraftFile = { path: part.admitted.path, sha256: part.admitted.sha256, base64: Buffer.from(part.bytes).toString('base64') };
  if (withStackFacts(file, facts).sha256 === part.admitted.sha256) return [];
  const held = json(part.bytes);
  const own = isRecord(held) ? held : {};
  const differing = FACTS.filter((fact) => facts[fact] !== null && JSON.stringify(facts[fact]) !== JSON.stringify(own[fact]));
  // Values that agree in bytes the runtime would lay out otherwise: every field it writes is named.
  const fields = differing.length > 0 ? differing : FACTS.filter((fact) => facts[fact] !== null);
  return fields.map((fact) => ({
    path: AT,
    code: 'stack-moved' as const,
    message: `run ${carried.from}'s approved run requirements hold ${fact} ${JSON.stringify(own[fact] ?? null)}, and the new base derives ${JSON.stringify(facts[fact])}: the repository has moved since the spec was approved, so draft it again`,
  }));
}
