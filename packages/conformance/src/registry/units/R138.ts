/**
 * R138: a carried spec is refused where its new base derives no fact the
 * earlier base derived (#551). R74's check nine writes the new base's facts
 * over the carried run-requirements part and compares bytes, so a fact the
 * new base does not derive is never written and never compared. The runtime
 * now records on a spec draft what it derived from the base, and the check
 * reads that record.
 *
 * Each assertion drives the real drafting, approval and admission in
 * `@olympus-ai/api` over the filesystem Vault, as R74's entries do
 * (`carried-spec.ts`). The new base is the rig's working copy, changed
 * between admissions: without its `package.json`, lockfile and stand-in
 * vitest it declares no framework the runtime supports, and without its
 * `tests` directory it keeps vitest and has no suite.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import type { DraftRecord, DraftStackFacts } from '@olympus-ai/vault';
import { runtime } from '../../kit/assert.js';
import { defineUnitEntries } from '../../kit/units.js';
import { admitCarried, admitted, approvedRun, leftNothing, recordedLike, refusedAs } from '../carried-spec.js';
import { asVitestRepository } from '../derived-drafts.js';
import { readRecord, withLine, type LineRig } from '../line.js';
import type { Seats } from '../drafting.js';

const FIELDS = ['framework', 'testCommand', 'testDirectory'] as const;

/** A spec drafter that writes no stack fact, so every fact in the part is the runtime's. */
const FACTLESS: Seats = {
  spec: (_, id) => ({
    [`.drafts/${id}/spec.md`]: '# Hello\n\nThe repository root holds hello.txt.\n',
    [`.drafts/${id}/security.json`]: JSON.stringify({ none: 'the change writes one file in the repository and crosses no boundary' }),
    [`.drafts/${id}/run-requirements.json`]: JSON.stringify({ publicInterface: 'the file hello.txt at the repository root' }),
    [`.drafts/${id}/questions.json`]: JSON.stringify({ assumptions: [], openQuestions: [] }),
  }),
};

/** The working copy's suites removed: the base keeps vitest and has no suite, so it derives no test directory. */
async function withoutSuites(rig: LineRig): Promise<void> {
  await rm(join(rig.dirs.artifacts, 'tests'), { recursive: true, force: true });
}

/** The working copy's manifest, lockfile and stand-in vitest removed: the base declares no framework the runtime supports. */
async function withoutFramework(rig: LineRig): Promise<void> {
  for (const path of ['package.json', 'package-lock.json', 'node_modules']) await rm(join(rig.dirs.artifacts, path), { recursive: true, force: true });
}

type Outcome = Awaited<ReturnType<typeof admitCarried>>;

/** A request refusal's problems; none for an admission or another refusal. */
function problemsOf(outcome: Outcome): ReadonlyArray<{ readonly code: string; readonly message: string }> {
  return !outcome.ok && outcome.reason === 'invalid-request' ? outcome.problems : [];
}

/** The fields each `code` problem of a refusal names, read from `outcome` after `refusedAs` found one. */
function fieldsRefused(outcome: Outcome, code: string): string[] {
  return FIELDS.filter((field) => problemsOf(outcome).some((p) => p.code === code && p.message.includes(` ${field} `)));
}

/** A's spec draft record must hold what the runtime derived from its base, or the entry proves nothing. */
function recordedFacts(record: DraftRecord, what: string): DraftStackFacts {
  if (record.stackFacts === undefined) throw new Error(`R138: ${what}: the spec draft record holds no stack facts`);
  return record.stackFacts;
}

const REFUSED_WHERE_THE_NEW_BASE_DERIVES_LESS = runtime({
  id: 'I5.carried-spec-refused-where-the-new-base-derives-less',
  title:
    "a spec draft's record holds the stack facts the runtime derived from its base; a spec approved over a base with vitest and a suite, carried to a base that keeps vitest and has no suite, is refused as stack-moved naming testDirectory, and "
    + 'carried to a base with no supported framework, under a manifest of behavioral checks, is refused naming framework and testCommand, each leaving nothing; a spec drafted over a base that derived nothing, '
    + 'carried over a base that derives nothing, is admitted (R138, #551)',
  run: async () => {
    await withLine('r138-less-', async (rig) => {
      await asVitestRepository(rig);
      const A = rig.runId;
      const { r, record } = await approvedRun(rig, FACTLESS);
      const facts = recordedFacts(record, "run A's");
      if (facts.framework === null || facts.testCommand === null || facts.testDirectory !== 'tests') {
        throw new Error(`R138 control: run A's record does not hold the three facts its base derived: ${JSON.stringify(facts)}`);
      }
      const vault = (await r.components()).vault;
      // Control: the same base, admitted.
      admitted(await admitCarried(r, `${A}-same`, A), 'a carried spec over the same stack');
      // The base keeps vitest and has lost every suite: the part still holds the earlier directory, and nothing holds it to this base.
      await withoutSuites(rig);
      const noSuite = await admitCarried(r, `${A}-nosuite`, A);
      refusedAs(noSuite, 'a carried spec over a base with no suite', 'stack-moved', A);
      const suiteFields = fieldsRefused(noSuite, 'stack-moved');
      if (suiteFields.join() !== 'testDirectory') throw new Error(`R138: the refusal over a base with no suite names ${JSON.stringify(suiteFields)}, not testDirectory alone`);
      if (!problemsOf(noSuite).some((p) => p.message.includes('"tests"'))) throw new Error('R138: the refusal over a base with no suite does not name the directory the earlier base derived');
      await leftNothing(rig, vault, `${A}-nosuite` as RunId, 'a carried spec over a base with no suite');
      // The base declares no framework at all.
      await withoutFramework(rig);
      const none = await admitCarried(r, `${A}-none`, A);
      refusedAs(none, 'a carried spec over a base with no framework', 'stack-moved', A);
      const noneFields = fieldsRefused(none, 'stack-moved');
      if (!noneFields.includes('framework') || !noneFields.includes('testCommand')) throw new Error(`R138: the refusal over a base with no framework names ${JSON.stringify(noneFields)}, not framework and testCommand`);
      await leftNothing(rig, vault, `${A}-none` as RunId, 'a carried spec over a base with no framework');
    });

    // Drafted over a base that derived nothing: the drafter owed every fact, and a base that derives nothing has moved nowhere.
    await withLine('r138-neither-', async (rig) => {
      const A = rig.runId;
      const { r, record } = await approvedRun(rig);
      const facts = recordedFacts(record, "run A's, drafted over a base that derived nothing");
      if (facts.framework !== null || facts.testCommand !== null || facts.testDirectory !== null) {
        throw new Error(`R138 control: run A's base derived nothing, and its record says ${JSON.stringify(facts)}`);
      }
      admitted(await admitCarried(r, `${A}-neither`, A), 'a carried spec drafted and carried over bases that derive nothing');
    });
  },
});

const RECORD_WITHOUT_FACTS = runtime({
  id: 'I5.carried-spec-without-derived-facts-refused-where-the-new-base-derives-less',
  title:
    'a spec draft record stored without the stack facts its base gave, as one stored before R138, is carried over a base that derives all three facts and admitted, and over one that derives fewer is refused as stack-unrecorded, '
    + 'which says the record does not hold what its base derived, and leaves nothing; the same base refuses a record that holds them as stack-moved; the filesystem Vault refuses a draft record whose stack facts are not '
    + "three derived-or-null values, or that holds them at a station other than spec (R138, I5)",
  run: async () => {
    await withLine('r138-unrecorded-', async (rig) => {
      await asVitestRepository(rig);
      const A = rig.runId;
      const { r, record } = await approvedRun(rig, FACTLESS);
      recordedFacts(record, "run A's");
      const vault = (await r.components()).vault;
      const old = `${A}-old` as RunId;
      await recordedLike(vault, A, old, { stackFactsAbsent: true });
      const state = await vault.readRunState(old);
      const stored = state.drafts.spec?.attempts[0]?.draft;
      if (stored == null) throw new Error('R138 control: the record stored without facts has no draft');
      if (Object.hasOwn(await readRecord<DraftRecord>(vault, stored), 'stackFacts')) throw new Error('R138 control: the record meant to be stored without facts holds them');
      // A base that derives all three: R74's comparison reads every field, so the carry is admitted.
      admitted(await admitCarried(r, `${A}-all`, old), 'a record without facts over a base that derives all three');
      // A base that derives fewer: the record cannot say whether it moved.
      await withoutSuites(rig);
      const fewer = await admitCarried(r, `${A}-fewer`, old);
      const message = refusedAs(fewer, 'a record without facts over a base that derives fewer', 'stack-unrecorded', old);
      if (!message.includes('does not hold what its base derived')) throw new Error(`R138: the refusal of a record without facts does not say why: ${message}`);
      if (problemsOf(fewer).some((p) => p.code === 'stack-moved')) throw new Error('R138: a record without facts was refused as though its base were known to have moved');
      await leftNothing(rig, vault, `${A}-fewer` as RunId, 'a record without facts over a base that derives fewer');
      // The same base and A's own record, which holds the facts: refused for the move, not for the record.
      refusedAs(await admitCarried(r, `${A}-held`, A), 'a record with facts over a base that derives fewer', 'stack-moved', A);

      // Written at all only where the facts can be read (I5).
      const facts = recordedFacts(record, "run A's");
      const refusedRecords: ReadonlyArray<readonly [string, unknown]> = [
        ['stack facts that are not an object', { ...record, stackFacts: 'vitest' }],
        ['stack facts missing a field', { ...record, stackFacts: { framework: facts.framework, testCommand: facts.testCommand } }],
        ['stack facts with a field of none', { ...record, stackFacts: { ...facts, extra: 1 } }],
        ['an empty test command', { ...record, stackFacts: { ...facts, testCommand: [] } }],
        ['a framework that is not text', { ...record, stackFacts: { ...facts, framework: 4 } }],
        ['stack facts at test-design', { ...record, station: 'test-design' }],
      ];
      for (const [what, bad] of refusedRecords) {
        if (await vault.recordDraft(bad as DraftRecord).then(() => true, () => false)) throw new Error(`R138: the Vault stored a draft record holding ${what}`);
      }
    });
  },
});

export const ENTRIES = defineUnitEntries({ I5: [REFUSED_WHERE_THE_NEW_BASE_DERIVES_LESS, RECORD_WITHOUT_FACTS] });
