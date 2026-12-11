/**
 * R40: admission enforces the readiness ceiling. A run asked above the
 * ceiling its base commit's scan derives is refused, naming what holds it;
 * the ceiling only ever adds a refusal (I4); a run above L0 with no scan is
 * refused, never read as cleared (A-R40-02); and an L0 run records that none
 * ran.
 */
import type { RunRequest } from '@olympus-ai/api';
import type { RunId } from '@olympus-ai/core';
import type { AdmissionRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { linePolicy, readRecord, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

type Port = NonNullable<RunRequest['readiness']>;
type Scanned = Awaited<ReturnType<Port['ceilingAt']>>;

/** A port that answers one ceiling for whatever commit admission asks about, and counts what it was asked. */
function port(level: Scanned['level'], asked: string[] = [], commit?: string): Port {
  return {
    ceilingAt: (_checkout, at) => {
      asked.push(at);
      return Promise.resolve({ kind: 'scanned', level, heldBy: { kind: 'probe', probe: 'testing.adapter' }, commit: commit ?? at });
    },
  };
}

/** Whether the run has state. Only the Vault's own no-state error means none; any other failure is a fault and is thrown (codex-5). */
async function recorded(rig: LineRig): Promise<boolean> {
  try {
    await rig.state();
    return true;
  } catch (error) {
    // Loaded here, not at the top: the registry's evaluation loads this module and no application code (D-R81-02).
    const { isNoRunState } = await import('@olympus-ai/vault');
    if (isNoRunState(error)) return false;
    throw error;
  }
}

async function admissionRecord(rig: LineRig): Promise<AdmissionRecord> {
  const components = await rig.components();
  return readRecord<AdmissionRecord>(components.vault, (await rig.state()).admission);
}

export const ADMISSION_REFUSES_ABOVE_THE_READINESS_CEILING: LocalAssertion = runtime({
  id: 'I5.admission-refuses-above-the-readiness-ceiling',
  title:
    'a run asked above the readiness ceiling of its base commit is refused at admission, naming the level, the ceiling, the holding probe, and the commit, and leaves no run state; the same run at the ceiling is admitted with the scanned ceiling in its record',
  run: async () => {
    await withLine('r40-above-', async (rig) => {
      const { admitRun } = await api();
      const asked: string[] = [];
      const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: 1, readiness: port(0, asked) }));
      if (outcome.ok || outcome.reason !== 'readiness-refused') throw new Error(`I5: L1 over a scanned L0 ceiling was ${outcome.ok ? 'admitted' : outcome.reason}`);
      if (outcome.requestedLevel !== 1 || outcome.ceiling !== 0 || outcome.heldBy.kind !== 'probe' || outcome.heldBy.probe !== 'testing.adapter' || outcome.commit !== asked[0]) {
        throw new Error(`I5: the readiness refusal does not name what refused it: ${JSON.stringify(outcome)}`);
      }
      if (!outcome.detail.includes('testing.adapter') || !outcome.detail.includes('Refused, not downgraded')) throw new Error(`I5: the refusal's detail is ${outcome.detail}`);
      if (asked.length !== 1 || !/^[0-9a-f]{40,64}$/u.test(asked.join(''))) throw new Error(`I5: the scan was asked about ${asked.join(', ')}, not one resolved commit`);
      if (await recorded(rig)) throw new Error('I5: a run refused by the readiness ceiling left run state behind');
    });
    await withLine('r40-at-', async (rig) => {
      const { admitRun } = await api();
      const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: 1, readiness: port(1) }));
      if (!outcome.ok) throw new Error(`I5 control: L1 at a scanned L1 ceiling was refused (${outcome.reason})`);
      const record = await admissionRecord(rig);
      if (record.readiness?.kind !== 'scanned' || record.readiness.level !== 1 || record.readiness.heldBy.kind !== 'probe') {
        throw new Error(`I5: the admission record holds ${JSON.stringify(record.readiness)}, not the scanned ceiling`);
      }
    });
  },
});

export const ADMISSION_REFUSES_WITH_NO_SCAN: LocalAssertion = runtime({
  id: 'I5.admission-refuses-with-no-readiness-scan',
  title:
    'a run above L0 whose request carries no readiness scan is refused at admission as readiness-unscanned, naming the level, and leaves no run state, rather than admitted on the policy terms alone',
  run: async () => {
    // L1 only: the rig's stub components are refused above L1 for another reason before readiness is read.
    for (const level of [1] as const) {
      await withLine(`r40-none-${String(level)}-`, async (rig) => {
        const { admitRun } = await api();
        const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: level, readiness: null }));
        if (outcome.ok || outcome.reason !== 'readiness-unscanned' || outcome.requestedLevel !== level) {
          throw new Error(`I5: an L${String(level)} run with no scan port was ${outcome.ok ? 'admitted' : outcome.reason}`);
        }
        if (await recorded(rig)) throw new Error('I5: a run refused for want of a scan left run state behind');
      });
    }
  },
});

export const READINESS_ABSENCE_IS_RECORDED: LocalAssertion = runtime({
  id: 'I4.readiness-absence-is-recorded',
  title:
    'an L0 run, the one run admitted with no readiness scan, spends no scan, records that none ran and why, and is not refused for it',
  run: async () => {
    await withLine('r40-zero-', async (rig) => {
      const { admitRun } = await api();
      const asked: string[] = [];
      const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: 0, readiness: port(0, asked) }));
      if (!outcome.ok) throw new Error(`I4: an L0 run was refused (${outcome.reason})`);
      if (asked.length > 0) throw new Error('I4: an L0 run was scanned; no ceiling is below L0');
      const record = await admissionRecord(rig);
      if (record.readiness?.kind !== 'not-scanned' || record.readiness.because !== 'level-zero') {
        throw new Error(`I4: an L0 run recorded ${JSON.stringify(record.readiness)}`);
      }
    });
  },
});

export const READINESS_CEILING_NEVER_GRANTS: LocalAssertion = runtime({
  id: 'I4.readiness-ceiling-never-grants-at-admission',
  title:
    'a scanned ceiling above what policy allows admits nothing policy refused: an L1 run under a build cap of L0 is refused by policy whatever the scan derived',
  run: async () => {
    await withLine('r40-grant-', async (rig) => {
      const { admitRun } = await api();
      const policy = await linePolicy({}, { stationCaps: { build: 0 } });
      const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: 1, policy, readiness: port(2) }));
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.station !== 'build') {
        throw new Error(`I4: a scanned L2 ceiling let an L1 run past a build cap of L0 (${outcome.ok ? 'admitted' : outcome.reason})`);
      }
    });
  },
});

export const READINESS_ANSWER_FOR_ANOTHER_COMMIT_REFUSES: LocalAssertion = runtime({
  id: 'I5.readiness-answer-for-another-commit-refuses',
  title:
    'a readiness scan that answers for another commit than the base admission resolved refuses the admission and leaves no run state, rather than recording a ceiling that is not the base commit\'s',
  run: async () => {
    await withLine('r40-commit-', async (rig) => {
      const { admitRun } = await api();
      let threw = false;
      try {
        await admitRun(await rig.request(await rig.components(), { requestedLevel: 1, readiness: port(2, [], 'f'.repeat(40)) }));
      } catch (error) {
        threw = (error instanceof Error ? error.message : String(error)).includes('not the base commit');
      }
      if (!threw) throw new Error('I5: a ceiling for another commit was not refused');
      if (await recorded(rig)) throw new Error('I5: a refused scan left run state behind');
    });
  },
});

export const RESUME_HOLDS_THE_RECORDED_CEILING: LocalAssertion = runtime({
  id: 'I5.resume-holds-the-recorded-readiness-ceiling',
  title:
    'the admission refusal a resume repeats reads the readiness ceiling from the admission record: a record above its scanned ceiling is refused naming it, one above L0 not scanned or written before R40 is refused as unscanned, one at its ceiling is not; and resumeRun over a record above its ceiling is refused before the line runs',
  run: async () => {
    await withLine('r40-resume-', async (rig) => {
      const { admitRun, admissionRefusal } = await api();
      const outcome = await admitRun(await rig.request(await rig.components(), { requestedLevel: 1, readiness: port(1) }));
      if (!outcome.ok) throw new Error(`I5 control: the run was refused (${outcome.reason})`);
      const record = await admissionRecord(rig);
      if (record.readiness?.kind !== 'scanned') throw new Error('I5: unreachable, the record holds no scan');
      const at = (readiness: AdmissionRecord['readiness']): AdmissionRecord => {
        const { readiness: _dropped, ...rest } = record;
        return readiness === undefined ? rest : { ...rest, readiness };
      };
      const below = admissionRefusal(at({ ...record.readiness, level: 0 }));
      if (below?.reason !== 'readiness-refused' || below.ceiling !== 0) throw new Error(`I5: a record above its ceiling was not refused (${JSON.stringify(below)})`);
      if (admissionRefusal(at(record.readiness)) !== undefined) throw new Error('I5: a record at its ceiling was refused');
      for (const [name, readiness] of [
        ['not scanned', { kind: 'not-scanned', because: 'no-scanner' }],
        ['written before R40', undefined],
      ] as const) {
        const refused = admissionRefusal(at(readiness));
        if (refused?.reason !== 'readiness-unscanned') throw new Error(`I5: a record ${name} above L0 was ${refused === undefined ? 'admitted' : refused.reason}`);
      }
      // The resume itself, not only the helper it calls (codex-4): a run whose record holds a ceiling below its
      // level is refused by resumeRun before the line runs, and its state is left as it stood.
      const { resumeRun } = await api();
      const components = await rig.components();
      const state = await rig.state();
      // The Vault admits a run once, so the lowered record is another run's only admission, with this run's state.
      const runId = `${rig.runId}-lowered` as RunId;
      const lowered = await components.vault.recordAdmission({ ...at({ ...record.readiness, level: 0 }), run: { ...record.run, id: runId } });
      const before = await components.vault.commitRunState({ ...state, runId, admission: lowered, version: '0' }, '0');
      const resumed = await resumeRun({ runId, components });
      if (resumed.ok || resumed.reason !== 'readiness-refused' || resumed.ceiling !== 0) {
        throw new Error(`I5: a resume over a record above its ceiling was ${resumed.ok ? 'driven' : resumed.reason}`);
      }
      const after = await components.vault.readRunState(runId);
      if (after.station !== 'intake' || Object.keys(after.tasks).length > 0 || after.version !== before.version) {
        throw new Error(`I5: the refused resume moved the run (station ${after.station}, ${String(Object.keys(after.tasks).length)} tasks)`);
      }
      // An unscanned record above L0 is refused by the resume itself too, not only by the helper (A-R40-02 review, codex-1):
      // one that says no scan ran, and one written before R40 with no readiness term at all.
      for (const [name, readiness] of [
        ['not-scanned', { kind: 'not-scanned', because: 'no-scanner' }],
        ['pre-r40', undefined],
      ] as const) {
        const id = `${rig.runId}-${name}` as RunId;
        const admitted = await components.vault.recordAdmission({ ...at(readiness), run: { ...record.run, id } });
        const held = await components.vault.commitRunState({ ...state, runId: id, admission: admitted, version: '0' }, '0');
        const refused = await resumeRun({ runId: id, components });
        if (refused.ok || refused.reason !== 'readiness-unscanned') throw new Error(`I5: a resume over a record ${name} above L0 was ${refused.ok ? 'driven' : refused.reason}`);
        const left = await components.vault.readRunState(id);
        if (left.station !== 'intake' || Object.keys(left.tasks).length > 0 || left.version !== held.version) throw new Error(`I5: the refused resume of a record ${name} moved the run`);
      }
    });
  },
});

export const R40_I4: readonly LocalAssertion[] = [READINESS_ABSENCE_IS_RECORDED, READINESS_CEILING_NEVER_GRANTS];
export const R40_I5: readonly LocalAssertion[] = [ADMISSION_REFUSES_ABOVE_THE_READINESS_CEILING, ADMISSION_REFUSES_WITH_NO_SCAN, READINESS_ANSWER_FOR_ANOTHER_COMMIT_REFUSES, RESUME_HOLDS_THE_RECORDED_CEILING];
