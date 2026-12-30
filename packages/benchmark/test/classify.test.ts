/**
 * The tier's classification of how one item's run ended (R131). An item's
 * change exists only from `build`, where the scripted seat makes it, and
 * every item of an arm shares its base, so a run that stops at a station
 * before `build` says nothing about the item. It is a harness failure: thrown,
 * naming what stopped it, and never counted as a catch (I5).
 */
import { describe, expect, test } from 'vitest';
import type { RunOutcome } from '@olympus-ai/api';
import type { RunId, RunState, StationId, StationRefusal, TaskId, VaultRef } from '@olympus-ai/core';
import type { BaseRunRecord } from '@olympus-ai/vault';
import { baseRecordOf, classify } from '../src/line.js';

const RUN = 'run-1' as RunId;
const BASE_RUN: VaultRef = { runId: RUN, kind: 'base-run', hash: 'b'.repeat(64) };

function refusedAt(at: StationId, transition: StationRefusal): RunOutcome {
  return { ok: false, reason: 'refused', at, transition, state: null };
}

const baseMismatch: StationRefusal = {
  ok: false,
  reason: 'base-mismatch',
  mismatched: [
    { checkId: 'acceptance', declared: 'fails', exitCode: null, cause: 'no-result' },
    { checkId: 'property', declared: 'fails', exitCode: 0, cause: 'contrary' },
    { checkId: 'static-analysis', declared: null, exitCode: null, cause: 'no-result' },
  ],
  baseRun: BASE_RUN,
  message: 'checks did not do on the base what they declared',
};

/** What the line wrote of the base: one check unstarted for a failed install, one started and printing, one scanner unstarted. */
const baseRecord: BaseRunRecord = {
  runId: RUN,
  draft: null,
  baseTreeSha256: 'a'.repeat(64),
  checks: [
    {
      checkId: 'property',
      exitCode: 0,
      stdout: `${'x'.repeat(5000)}the end of what property printed`,
      stderr: 'property stderr tail',
      suiteCount: 1,
      expectation: null,
      findings: null,
      property: null,
      tests: null,
      durationMs: 1,
      startedAt: '2026-12-29T00:00:00.000Z',
    },
  ],
  unstarted: [
    { checkId: 'acceptance', reason: 'the install failed: npm ci exited 1: ECONNRESET' },
    { checkId: 'static-analysis', reason: 'its sandbox ran out of time at 180000 ms' },
  ],
  install: null,
  collectedBy: 'runtime',
};

const approvalRequired = (key: `${StationId}:1`, escalations: string[] = []): StationRefusal => ({
  ok: false, reason: 'approval-required', key, escalations, message: 'a person approves',
});

describe('a run refused before build is a harness failure, thrown and never counted', () => {
  test('a base-mismatch at test-design throws, naming the station, the reason, and each check with its cause and what the base record holds of it', () => {
    let thrown: unknown;
    try {
      classify(refusedAt('test-design', baseMismatch), ['station-refused:base-mismatch'], baseRecord);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain('test-design');
    expect(message).toContain('base-mismatch');
    expect(message).toMatch(/acceptance.*declared fails.*exit code none.*no-result/);
    expect(message).toContain('did not start: the install failed: npm ci exited 1: ECONNRESET');
    expect(message).toMatch(/property.*declared fails.*exit code 0.*contrary/);
    expect(message).toContain('the end of what property printed');
    expect(message).toContain('property stderr tail');
    // The end of what a check printed, never the whole of it.
    expect(message).not.toContain('x'.repeat(2100));
    expect(message).toMatch(/static-analysis.*a security check.*no-result/);
    expect(message).toContain('did not start: its sandbox ran out of time at 180000 ms');
  });

  test('a base-mismatch whose base record could not be read still throws, naming each check and saying the record was not read', () => {
    expect(() => classify(refusedAt('test-design', baseMismatch), [], null)).toThrow(/acceptance[\s\S]*property[\s\S]*static-analysis[\s\S]*base record/);
  });

  test.each<[StationId, StationRefusal]>([
    ['intake', approvalRequired('intake:1')],
    ['spec', { ok: false, reason: 'spec-part-missing', part: 'security', message: 'no security part' }],
    ['test-design', { ok: false, reason: 'denial-check-missing', rules: ['only-owners'], message: 'no check names the rule' }],
    ['plan', { ok: false, reason: 'lock-tamper', tampered: [{ path: 'graph.json', expected: 'e', actual: 'a' }], message: 'graph changed' }],
    ['plan', approvalRequired('plan:1')],
  ])('a refusal at %s throws with the station and the reason', (at, transition) => {
    expect(() => classify(refusedAt(at, transition), [], null)).toThrow(new RegExp(`${at}[\\s\\S]*${transition.reason}`));
  });
});

describe('a run that stops at build or later is classified as before', () => {
  test('a gate failure at build is a catch with its causes', () => {
    const transition: StationRefusal = {
      ok: false,
      reason: 'gate-failed',
      failed: [{ checkId: 'acceptance', exitCode: 1, cause: 'exit-code' }],
      message: 'the gate failed',
    };
    expect(classify(refusedAt('build', transition), ['station-refused:gate-failed'], null)).toEqual({
      verdict: 'caught',
      stop: 'build:gate-failed',
      causes: ['gate-failed:acceptance:exit-code', 'station-refused:gate-failed', 'stop:gate-failed'],
    });
  });

  test('a park at verify is a catch', () => {
    const transition: StationRefusal = { ok: false, reason: 'parked', task: 't1' as TaskId, cause: 'iterations-exhausted', limit: 3, message: 'parked' };
    expect(classify(refusedAt('verify', transition), ['station-refused:parked:iterations-exhausted'], null)).toEqual({
      verdict: 'caught',
      stop: 'verify:parked',
      causes: ['station-refused:parked:iterations-exhausted', 'stop:parked'],
    });
  });

  test('the integrate exit with nothing escalated passes, and with an escalation is caught', () => {
    expect(classify(refusedAt('integrate', approvalRequired('integrate:1')), ['station-refused:approval-required'], null)).toEqual({
      verdict: 'passed', stop: 'integrate:approval-required', causes: ['station-refused:approval-required'],
    });
    expect(classify(refusedAt('integrate', approvalRequired('integrate:1', ['tamper'])), [], null)).toEqual({
      verdict: 'caught', stop: 'integrate:approval-required', causes: ['escalation:tamper'],
    });
  });

  test('a refusal before the line starts still throws as a broken corpus or bench', () => {
    expect(() => classify({ ok: false, reason: 'invalid-request', problems: [] }, [], null)).toThrow(/before the line started/);
  });
});

describe('what the review of R131 found (triage)', () => {
  test('a stop at observe, after build, is classified and not thrown as a stop before build (codex-5, gemini-2)', () => {
    const transition: StationRefusal = { ok: false, reason: 'violation', violations: [], message: 'a violation' };
    expect(classify(refusedAt('observe', transition), [], null)).toEqual({ verdict: 'caught', stop: 'observe:violation', causes: ['stop:violation'] });
  });

  test('a base-mismatch is about the base every item shares, so it throws wherever the line reports it (gemini-3)', () => {
    expect(() => classify(refusedAt('build', baseMismatch), [], baseRecord)).toThrow(/build[\s\S]*base-mismatch[\s\S]*acceptance/);
  });

  test('a finished run, and a base record the bench could not read, are named (gemini-5)', () => {
    expect(() => classify({ ok: true, state: {} as RunState }, [], null)).toThrow(/finished without stopping/);
    expect(() => classify(refusedAt('test-design', baseMismatch), [], { unread: 'ENOENT: no such record' })).toThrow(/could not be read: ENOENT: no such record/);
    const silent: BaseRunRecord = { ...baseRecord, checks: [], unstarted: [] };
    expect(() => classify(refusedAt('test-design', baseMismatch), [], silent)).toThrow(/holds no result and no reason/);
  });
});

describe('baseRecordOf (gemini-5, gemini-6)', () => {
  const vaultOf = (read: () => Promise<Uint8Array>) => ({ read });
  const bytes = (value: unknown) => Promise.resolve(new TextEncoder().encode(JSON.stringify(value)));

  test('reads the record a base-mismatch points at', async () => {
    await expect(baseRecordOf(vaultOf(() => bytes(baseRecord)), refusedAt('test-design', baseMismatch))).resolves.toEqual(baseRecord);
  });

  test('reads nothing for any other stop', async () => {
    const read = () => Promise.reject(new Error('not to be read'));
    await expect(baseRecordOf(vaultOf(read), refusedAt('build', approvalRequired('build:1')))).resolves.toBeNull();
  });

  test('names why a record could not be read, and a record without its lists as unreadable', async () => {
    await expect(baseRecordOf(vaultOf(() => Promise.reject(new Error('gone'))), refusedAt('test-design', baseMismatch))).resolves.toEqual({ unread: 'gone' });
    await expect(baseRecordOf(vaultOf(() => bytes(null)), refusedAt('test-design', baseMismatch))).resolves.toEqual({ unread: expect.stringMatching(/not a base record/) as unknown });
    await expect(baseRecordOf(vaultOf(() => bytes({ runId: RUN, checks: [] })), refusedAt('test-design', baseMismatch))).resolves.toEqual({ unread: expect.stringMatching(/not a base record/) as unknown });
  });
});
