/**
 * R49: the store authenticates its own history. The nightly integrity job
 * reads a log outside the store before it compares anything, takes its
 * baseline from the entry that log names, and appends each night's record;
 * and an evidence bundle names the attempt that wrote it, so a resume adopts
 * a stored bundle only for that attempt. Each assertion drives the real job
 * and the filesystem Vault, through the rig R13a's entries use.
 */
import { cp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { NightlyRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { INTEGRITY, NPM_REPORT, recordOn, refusedRun, RUN, withNightly, type Rig } from './nightly.js';

const AUDIT = { stdout: NPM_REPORT, exitCode: 1 };

/** The firing that names the integrity record of `date`, removed as a party who holds the store would remove it. */
async function removeFiring(store: string, date: string): Promise<void> {
  const dir = join(store, 'intake', 'decisions');
  for (const name of await readdir(dir)) {
    const held = JSON.parse(await readFile(join(dir, name), 'utf8')) as { decision: { source: string; key: string } };
    if (held.decision.source === `schedule:${INTEGRITY.id}` && held.decision.key === date) await rm(join(dir, name));
  }
}

/** The integrity record of `date` and its hash. */
async function entryOn(rig: Rig, date: string): Promise<{ record: NightlyRecord; sha256: string }> {
  const entry = (await rig.vault.readNightly()).find((e) => e.record.schedule === INTEGRITY.id && e.record.date === date);
  if (entry === undefined) throw new Error(`R49: no integrity record for ${date}`);
  return entry;
}

function refusalCauses(record: NightlyRecord): string[] {
  return record.outcome.kind === 'refused' ? record.outcome.refusals.map((r) => r.cause) : [];
}

/**
 * A store rewritten end to end, its firings with it: the run's directory, the
 * first night's record and the firing that names it removed, and the first
 * night fired again over what was left with no anchor, as the party who holds
 * the store can. Returns the next night's record.
 */
async function rewrittenStore(rig: Rig): Promise<{ next: NightlyRecord; anchored: string }> {
  await refusedRun(rig.vault);
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
  const first = await entryOn(rig, '2026-11-02');
  await rm(join(rig.store, 'runs', RUN), { recursive: true, force: true });
  await rm(join(rig.store, 'nightly', `${first.sha256}.json`));
  await removeFiring(rig.store, '2026-11-02');
  await rig.unanchored.fire(rig.policy, INTEGRITY, '2026-11-02');
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
  return { next: await recordOn(rig.vault, INTEGRITY.id, '2026-11-03'), anchored: first.sha256 };
}

const REWRITTEN_STORE_IS_REFUSED = runtime({
  id: 'I5.nightly-rewritten-store-is-refused-against-its-anchor',
  title:
    "a store rewritten together with the firings that vouch for it is refused against an anchor it was not able to touch: the next night is `anchor-mismatch`, the anchored record is a `missing` finding, and nothing is compared; with no anchor the same rewrite completes with no finding",
  run: async () => {
    // The control first: today's behaviour, which the anchor exists to change (#96).
    await withNightly('r49-rewritten-bare-', AUDIT, async (rig) => {
      const { next } = await rewrittenStore(rig);
      if (next.outcome.kind !== 'completed' || next.findings.length !== 0) throw new Error(`R49 control: with no anchor the rewritten store was found: ${JSON.stringify({ outcome: next.outcome, findings: next.findings })}`);
    });
    await withNightly('r49-rewritten-', AUDIT, async (rig) => {
      const { next, anchored } = await rewrittenStore(rig);
      if (!refusalCauses(next).includes('anchor-mismatch')) throw new Error(`I5: a store rewritten with its firings was not refused against its anchor: ${JSON.stringify(next.outcome)}`);
      const missing = next.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing' && f.record === `nightly/${anchored}.json`);
      if (!missing) throw new Error(`I5: the record the anchor names is not a missing finding: ${JSON.stringify(next.findings)}`);
      if (next.integrity?.comparedWith !== 'none') throw new Error(`I5: a night refused against its anchor compared with ${JSON.stringify(next.integrity?.comparedWith)}`);
    }, { anchor: 'file' });
  },
});

/** Two anchored nights, the store taken back to a copy made between them, and a third night. Returns the third night's record. */
async function rolledBack(rig: Rig): Promise<{ next: NightlyRecord; anchored: string }> {
  await refusedRun(rig.vault);
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
  const copy = join(rig.base, 'store-copy');
  await cp(rig.store, copy, { recursive: true });
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
  const second = await entryOn(rig, '2026-11-03');
  await rm(rig.store, { recursive: true, force: true });
  await cp(copy, rig.store, { recursive: true });
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-04');
  return { next: await recordOn(rig.vault, INTEGRITY.id, '2026-11-04'), anchored: second.sha256 };
}

const ROLLED_BACK_STORE_IS_REFUSED = runtime({
  id: 'I5.nightly-rolled-back-store-is-refused',
  title:
    "a store replaced by a copy of itself taken before the last anchored night is refused as `anchor-mismatch`, with the anchored record a `missing` finding; with no anchor the same roll-back completes with no finding",
  run: async () => {
    await withNightly('r49-rollback-bare-', AUDIT, async (rig) => {
      const { next } = await rolledBack(rig);
      if (next.outcome.kind !== 'completed' || next.findings.length !== 0) throw new Error(`R49 control: with no anchor the rolled-back store was found: ${JSON.stringify({ outcome: next.outcome, findings: next.findings })}`);
    });
    await withNightly('r49-rollback-', AUDIT, async (rig) => {
      const { next, anchored } = await rolledBack(rig);
      if (!refusalCauses(next).includes('anchor-mismatch')) throw new Error(`I5: a rolled-back store was not refused against its anchor: ${JSON.stringify(next.outcome)}`);
      if (!next.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing' && f.record === `nightly/${anchored}.json`)) {
        throw new Error(`I5: the record the anchor names is not a missing finding: ${JSON.stringify(next.findings)}`);
      }
      if (next.integrity?.comparedWith !== 'none') throw new Error(`I5: a rolled-back night compared with ${JSON.stringify(next.integrity?.comparedWith)}`);
    }, { anchor: 'file' });
  },
});

export const R49_I5: readonly LocalAssertion[] = [REWRITTEN_STORE_IS_REFUSED, ROLLED_BACK_STORE_IS_REFUSED];
