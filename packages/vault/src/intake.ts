/**
 * What every Vault implementation checks of a trigger decision before it
 * writes one (A-R22-04). The local store repeats these inline, because its
 * module carries no value import (`local/vault.ts`, header).
 */
import { createHash } from 'node:crypto';
import type { CandidateId } from '@olympus-ai/core';
import type { CandidateRecord, ChatPostRecord, TriggerDecision } from './types.js';

/** The job output schemas a scheduled candidate may name, repeated from core's `JOB_FIELD_SCHEMAS` (A-R13a-07, A-R13b-01). */
const NIGHTLY_JOB_SCHEMAS: ReadonlySet<string> = new Set(['nightly-finding', 'nightly-tree-finding', 'nightly-record-finding']);

/** A decision's id, and its candidate's: the SHA-256 of its source and replay key, so a replay names the same one. */
export function intakeId(source: string, key: string): CandidateId {
  return createHash('sha256').update(`${source}\0${key}`, 'utf8').digest('hex') as CandidateId;
}

/** Why a decision and candidate may not be written together, or undefined when they may. */
export function intakeProblem(d: TriggerDecision, candidate: CandidateRecord | null): string | undefined {
  if ((d.collectedBy as string) !== 'runtime') return 'a trigger decision is collected by the runtime';
  if (d.source === '' || d.key === '') return 'a trigger decision names its source and key';
  const id = intakeId(d.source, d.key);
  if (d.outcome.kind === 'candidate') {
    if (candidate === null) return 'a candidate outcome is written with its candidate';
    if (d.outcome.candidate !== id || candidate.id !== id) return 'a candidate is named by its source and key';
    if ((candidate.collectedBy as string) !== 'runtime') return 'a candidate is collected by the runtime';
    // A kind's candidate is checked against its kind's schema; only a schedule's job writes one under a job's output schema (A-R13a-07).
    if ((candidate.schema as string) !== candidate.kind && !(candidate.kind === 'scheduled' && NIGHTLY_JOB_SCHEMAS.has(candidate.schema))) return "a candidate's schema is its kind's, or a job's on a scheduled candidate";
    if (candidate.body !== null) {
      const bytes = Buffer.from(candidate.body.base64, 'base64');
      if (createHash('sha256').update(bytes).digest('hex') !== candidate.body.sha256) return "a candidate's body hash is the hash of its body";
    }
    return undefined;
  }
  return candidate === null ? undefined : 'only a candidate outcome carries a candidate';
}

const CHAT_POST_KINDS: ReadonlySet<string> = new Set(['recorded', 'admitted', 'ended']);
const CHAT_POST_ENDING_SET: ReadonlySet<string> = new Set(['merged', 'passed', 'parked', 'refused', 'cancelled', 'halted']);

/** A chat post's key: one per candidate, kind and ending, so each post is made at most once (R33, A-R33-06). */
export function chatPostKey(r: ChatPostRecord): string {
  return createHash('sha256').update(`${r.candidate}\0${r.kind}\0${r.ending ?? ''}`, 'utf8').digest('hex');
}

/** Why a chat post record may not be written, or undefined when it may (R33, A-R33-06). */
export function chatPostProblem(r: ChatPostRecord): string | undefined {
  if ((r.collectedBy as string) !== 'runtime') return 'a chat post is collected by the runtime';
  if (!/^[0-9a-f]{64}$/u.test(r.candidate)) return 'a chat post names its candidate by id';
  if (!CHAT_POST_KINDS.has(r.kind)) return 'a chat post is recorded, admitted or ended';
  if (r.kind === 'recorded' && (r.run !== null || r.ending !== null)) return 'a recorded post names no run and no ending';
  if (r.kind === 'admitted' && (r.run === null || r.ending !== null)) return 'an admitted post names its run and no ending';
  if (r.kind === 'ended' && (r.run === null || r.ending === null || !CHAT_POST_ENDING_SET.has(r.ending))) return 'an ended post names its run and an ending a run can end with';
  if (Number.isNaN(Date.parse(r.recordedAt))) return 'a chat post names when it was recorded';
  return undefined;
}
