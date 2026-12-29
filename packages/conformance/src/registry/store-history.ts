/**
 * R49: the store authenticates its own history. The nightly integrity job
 * reads a log outside the store before it compares anything, takes its
 * baseline from the entry that log names, and appends each night's record;
 * and an evidence bundle names the attempt that wrote it, so a resume adopts
 * a stored bundle only for that attempt. Each assertion drives the real job
 * and the filesystem Vault, through the rig R13a's entries use.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VaultRef } from '@olympus-ai/core';
import type { EvidenceBundle, NightlyRecord, UsageRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_TASK, readRecord, refusalOf, vaultOf, withLine, writeManifest, type LineRig } from './line.js';
import { refusalFrom, specFor, withSandbox, withSandboxDirs } from './local-sandbox.js';
import { INTEGRITY, NPM_REPORT, recordOn, refusedRun, RUN, withNightly, type Rig } from './nightly.js';

const api = async () => import('@olympus-ai/api');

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

const REWRITTEN_IN_PLACE_IS_REFUSED = runtime({
  id: 'I5.nightly-anchored-record-rewritten-in-place-is-refused',
  title:
    "an anchored record whose file keeps its name and holds other bytes, a snapshot of a rewritten store, is not the record the anchor names: the next night is `anchor-mismatch`, the record is a `missing` finding, and nothing is compared against the forged snapshot",
  run: async () => {
    await withNightly('r49-in-place-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      const first = await entryOn(rig, '2026-11-02');
      // The store rewritten, and the anchored record's file given a snapshot of the rewritten store under its old name.
      await rm(join(rig.store, 'runs', RUN), { recursive: true, force: true });
      const forged = { ...first.record, integrity: { ...first.record.integrity, hashes: Object.fromEntries(Object.entries(first.record.integrity?.hashes ?? {}).filter(([path]) => !path.startsWith(`runs/${RUN}/`))) } };
      await writeFile(join(rig.store, 'nightly', `${first.sha256}.json`), JSON.stringify(forged));
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      const next = await recordOn(rig.vault, INTEGRITY.id, '2026-11-03');
      if (!refusalCauses(next).includes('anchor-mismatch')) throw new Error(`I5: an anchored record rewritten in place was taken as the baseline: ${JSON.stringify({ outcome: next.outcome, comparedWith: next.integrity?.comparedWith })}`);
      if (!next.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing' && f.record === `nightly/${first.sha256}.json`)) throw new Error(`I5: the record the anchor names is not a missing finding: ${JSON.stringify(next.findings)}`);
      if (next.integrity?.comparedWith !== 'none') throw new Error(`I5: the night compared with ${JSON.stringify(next.integrity?.comparedWith)}`);
    }, { anchor: 'file' });
    // The control: the same night over the record left alone finds the removed run against it.
    await withNightly('r49-in-place-control-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      await rm(join(rig.store, 'runs', RUN), { recursive: true, force: true });
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      const next = await recordOn(rig.vault, INTEGRITY.id, '2026-11-03');
      if (refusalCauses(next).includes('anchor-mismatch') || !next.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing')) throw new Error(`I5 control: the removed run was not found against the anchored record: ${JSON.stringify({ outcome: next.outcome, findings: next.findings })}`);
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

/** The anchor file's bytes, or null where it does not exist. */
async function anchorBytes(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch((error: unknown) => {
    if ((error as { code?: unknown }).code === 'ENOENT') return null;
    throw error;
  });
}

/** One night over an anchor that cannot be read, after a night the store alone vouches for; the anchor's bytes before and after. */
async function unreadableNight(rig: Rig, spoil: () => Promise<void>): Promise<{ record: NightlyRecord; before: string | null; after: string | null }> {
  await refusedRun(rig.vault);
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
  await spoil();
  const before = await anchorBytes(rig.anchor);
  await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
  return { record: await recordOn(rig.vault, INTEGRITY.id, '2026-11-03'), before, after: await anchorBytes(rig.anchor) };
}

const UNREADABLE_ANCHOR_IS_REFUSED = runtime({
  id: 'I5.nightly-unreadable-anchor-is-refused',
  title:
    "an anchor whose file is gone, one whose last line was cut short of its newline, one with a line that is not an entry, and one whose chain of previous records is broken each refuse the night as `anchor-unreadable`: nothing is compared and nothing is appended, and the missing file is not created",
  run: async () => {
    const cases: Array<{ name: string; spoil: (rig: Rig) => Promise<void> }> = [
      { name: 'gone', spoil: (rig) => rm(rig.anchor) },
      // An append cut short: the last line holds a whole entry and lacks the newline that ends it.
      { name: 'torn', spoil: async (rig) => writeFile(rig.anchor, String(await anchorBytes(rig.anchor)).replace(/\n$/u, '')) },
      { name: 'not-an-entry', spoil: async (rig) => writeFile(rig.anchor, `${String(await anchorBytes(rig.anchor))}{"schedule":"integrity","note":"not an entry"}\n`) },
      {
        name: 'broken-chain',
        spoil: async (rig) => {
          const forged = { schedule: INTEGRITY.id, date: '2026-11-02', record: 'f'.repeat(64), previous: 'e'.repeat(64), at: '2026-11-02T02:00:01.000Z', collectedBy: 'runtime' };
          await writeFile(rig.anchor, `${String(await anchorBytes(rig.anchor))}${JSON.stringify(forged)}\n`);
        },
      },
    ];
    for (const { name, spoil } of cases) {
      await withNightly(`r49-unreadable-${name}-`, AUDIT, async (rig) => {
        const { record, before, after } = await unreadableNight(rig, () => spoil(rig));
        if (!refusalCauses(record).includes('anchor-unreadable')) throw new Error(`I5 (${name}): the night was not refused as anchor-unreadable: ${JSON.stringify(record.outcome)}`);
        if (record.integrity?.comparedWith !== 'none') throw new Error(`I5 (${name}): a night over an unreadable anchor compared with ${JSON.stringify(record.integrity?.comparedWith)}`);
        if (record.integrity.anchor !== 'unreadable') throw new Error(`I5 (${name}): the record says its baseline rested on ${JSON.stringify(record.integrity.anchor)}`);
        if (after !== before) throw new Error(`I5 (${name}): the unreadable anchor was written to: ${JSON.stringify({ before, after })}`);
      }, { anchor: 'file' });
    }
    // The control: the same two nights over an anchor left alone compare the second with the first.
    await withNightly('r49-unreadable-control-', AUDIT, async (rig) => {
      const { record } = await unreadableNight(rig, () => Promise.resolve());
      if (record.outcome.kind !== 'completed' || record.integrity?.comparedWith === 'none') throw new Error(`I5 control: an anchor left alone did not give a baseline: ${JSON.stringify(record.outcome)}`);
    }, { anchor: 'file' });
  },
});

const STORE_AHEAD_IS_REPORTED = runtime({
  id: 'I5.nightly-store-ahead-of-its-anchor-is-reported',
  title:
    "after a night whose append failed, the next night names that date as `anchor-behind`, takes its baseline from the record the anchor names, and appends its own, naming that record as its previous",
  run: async () => {
    const { FileHistoryAnchor } = await import('@olympus-ai/vault');
    await withNightly('r49-ahead-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      const lines = (String(await anchorBytes(rig.anchor))).split('\n').filter((l) => l !== '');
      if (lines.length !== 1) throw new Error(`I5 control: the failed append left ${String(lines.length)} lines`);
      const first = await entryOn(rig, '2026-11-02');
      const missed = await entryOn(rig, '2026-11-03');
      if (missed.record.outcome.kind !== 'completed') throw new Error(`I5: a failed append changed the record that stands: ${JSON.stringify(missed.record.outcome)}`);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-04');
      const next = await recordOn(rig.vault, INTEGRITY.id, '2026-11-04');
      const behind = next.outcome.kind === 'refused' ? next.outcome.refusals.filter((r) => r.cause === 'anchor-behind') : [];
      if (behind.length !== 1 || behind[0]?.detail.includes('2026-11-03') !== true) throw new Error(`I5: the date the anchor never took is not named anchor-behind: ${JSON.stringify(next.outcome)}`);
      const compared = next.integrity?.comparedWith;
      if (compared === undefined || compared === 'none' || compared.record !== first.sha256) throw new Error(`I5: the baseline is ${JSON.stringify(compared)}, not the record the anchor names`);
      const after = (String(await anchorBytes(rig.anchor))).split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as { date: string; previous: string | null });
      if (after.length !== 2 || after[1]?.date !== '2026-11-04' || after[1].previous !== first.sha256) throw new Error(`I5: the next night did not append its own entry after the anchored one: ${JSON.stringify(after)}`);
    }, {
      // The file kind, whose append for the second night fails as a full disk or a lost volume would fail it.
      anchor: (path) => {
        const file = new FileHistoryAnchor(path);
        return { latest: (schedule) => file.latest(schedule), append: (entry) => (entry.date === '2026-11-03' ? Promise.reject(new Error('R49: the volume is gone')) : file.append(entry)) };
      },
    });
  },
});

/** The dates a night's record names `anchor-behind`, in the order it names them. */
function behindDates(record: NightlyRecord): string[] {
  if (record.outcome.kind !== 'refused') return [];
  return record.outcome.refusals.filter((r) => r.cause === 'anchor-behind').map((r) => /\d{4}-\d{2}-\d{2}/u.exec(r.detail)?.[0] ?? r.detail);
}

/** The dates the anchor's file holds an entry for. */
async function anchoredDates(rig: Rig): Promise<string[]> {
  return String(await anchorBytes(rig.anchor)).split('\n').filter((l) => l !== '').map((l) => (JSON.parse(l) as { date: string }).date);
}

const UNREADABLE_STORE_IS_NOT_APPENDED = runtime({
  id: 'I5.nightly-unreadable-store-is-not-appended',
  title:
    "a night refused `store-unreadable`, whose snapshot may be partial, is not appended to the anchor: the next night names its date `anchor-behind`, compares against the last record the anchor holds, and finds what was removed from the store in between",
  run: async () => {
    await withNightly('r49-unread-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      const first = await entryOn(rig, '2026-11-02');
      // A link the walk refuses, first in its order, so the night's snapshot holds nothing.
      const elsewhere = await mkdtemp(join(tmpdir(), 'r49-elsewhere-'));
      const link = join(rig.store, '!x');
      try {
        await symlink(elsewhere, link, 'junction');
        await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      } finally {
        await rm(link, { force: true });
        await rm(elsewhere, { recursive: true, force: true });
      }
      const unread = await recordOn(rig.vault, INTEGRITY.id, '2026-11-03');
      if (!refusalCauses(unread).includes('store-unreadable')) throw new Error(`I5 control: the store was read: ${JSON.stringify(unread.outcome)}`);
      if (JSON.stringify(await anchoredDates(rig)) !== '["2026-11-02"]') throw new Error(`I5: a night whose store could not be read was appended: ${JSON.stringify(await anchoredDates(rig))}`);
      // What the partial snapshot would have hidden: a run removed after it.
      await rm(join(rig.store, 'runs', RUN), { recursive: true, force: true });
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-04');
      const next = await recordOn(rig.vault, INTEGRITY.id, '2026-11-04');
      if (JSON.stringify(behindDates(next)) !== '["2026-11-03"]') throw new Error(`I5: the night that was not appended is not the one named anchor-behind: ${JSON.stringify(next.outcome)}`);
      const compared = next.integrity?.comparedWith;
      if (compared === undefined || compared === 'none' || compared.record !== first.sha256) throw new Error(`I5: the baseline is ${JSON.stringify(compared)}, not the last whole snapshot`);
      if (!next.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing' && f.record.startsWith(`runs/${RUN}/`))) throw new Error(`I5: the removed run is not reported: ${JSON.stringify(next.findings)}`);
      if (JSON.stringify(await anchoredDates(rig)) !== '["2026-11-02","2026-11-04"]') throw new Error(`I5: a night whose store was read was not appended: ${JSON.stringify(await anchoredDates(rig))}`);
    }, { anchor: 'file' });
  },
});

const FIRST_APPEND_FAILED_IS_REPORTED = runtime({
  id: 'I5.nightly-empty-anchor-vouches-for-no-anchored-record',
  title:
    "where the anchor holds no entry, a record written under an anchor is named `anchor-behind` and is no baseline, and a record written before any anchor is still the baseline: after a first night whose append failed, the next night compares against the record from before the anchor, or against nothing where there is none, and appends its own",
  run: async () => {
    const { FileHistoryAnchor } = await import('@olympus-ai/vault');
    // The first anchored night's append fails; every other one stands.
    const failsFirst = {
      anchor: (path: string) => {
        const file = new FileHistoryAnchor(path);
        return { latest: (schedule: string) => file.latest(schedule), append: (entry: Parameters<typeof file.append>[0]) => (entry.date === '2026-11-03' ? Promise.reject(new Error('R49: the volume is gone')) : file.append(entry)) };
      },
    };
    for (const before of [false, true]) {
      await withNightly('r49-first-', AUDIT, async (rig) => {
        await refusedRun(rig.vault);
        if (before) await rig.unanchored.fire(rig.policy, INTEGRITY, '2026-11-02');
        await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
        const first = await recordOn(rig.vault, INTEGRITY.id, '2026-11-03');
        const old = before ? (await entryOn(rig, '2026-11-02')).sha256 : null;
        const against = (record: NightlyRecord): string | null | undefined => (record.integrity?.comparedWith === 'none' ? null : record.integrity?.comparedWith.record);
        // The first anchored night of a host that already has records: nothing is refused, and its baseline is as it was.
        if (first.outcome.kind !== 'completed' || first.integrity?.anchor !== 'no-entry' || against(first) !== old) throw new Error(`I5: the first anchored night: ${JSON.stringify({ outcome: first.outcome, anchor: first.integrity?.anchor, against: against(first), old })}`);
        await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-04');
        const next = await recordOn(rig.vault, INTEGRITY.id, '2026-11-04');
        if (next.integrity?.anchor !== 'no-entry') throw new Error(`I5 control: the failed append left ${JSON.stringify(next.integrity?.anchor)}`);
        if (JSON.stringify(behindDates(next)) !== '["2026-11-03"]') throw new Error(`I5: the record the empty anchor never took is not named anchor-behind: ${JSON.stringify(next.outcome)}`);
        if (against(next) !== old) throw new Error(`I5: the baseline is ${JSON.stringify(against(next))}, not ${JSON.stringify(old)}`);
        if (JSON.stringify(await anchoredDates(rig)) !== '["2026-11-04"]') throw new Error(`I5: the next night did not append its own entry: ${JSON.stringify(await anchoredDates(rig))}`);
      }, failsFirst);
    }
  },
});

const BASELINE_IS_THE_ANCHORED_RECORD = runtime({
  id: 'I5.nightly-baseline-is-the-anchored-record',
  title:
    "with two integrity records of the schedule in the store and the anchor naming the older, the night compares against the older, and the newer is no baseline",
  run: async () => {
    await withNightly('r49-older-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      // A record the store holds and its firing names, written by a job the anchor never heard from.
      await rig.unanchored.fire(rig.policy, INTEGRITY, '2026-11-03');
      const older = await entryOn(rig, '2026-11-02');
      const newer = await entryOn(rig, '2026-11-03');
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-04');
      const record = await recordOn(rig.vault, INTEGRITY.id, '2026-11-04');
      const compared = record.integrity?.comparedWith;
      if (compared === undefined || compared === 'none' || compared.record !== older.sha256) {
        throw new Error(`I5: the night compared with ${JSON.stringify(compared)}, where the anchor names ${older.sha256} and the store's latest is ${newer.sha256}`);
      }
    }, { anchor: 'file' });
  },
});

const RECORD_SAYS_WHAT_ITS_BASELINE_RESTED_ON = runtime({
  id: 'I5.nightly-record-says-what-its-baseline-rested-on',
  title:
    "the integrity coverage reads `not-named` on a host that names no anchor, `no-entry` on the first anchored night, and the entry's date and record on the next; a record stored before the field reads as `not-named`",
  run: async () => {
    await withNightly('r49-rested-bare-', AUDIT, async (rig) => {
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      const record = await recordOn(rig.vault, INTEGRITY.id, '2026-11-02');
      if (record.integrity?.anchor !== 'not-named') throw new Error(`I5: a host with no anchor recorded ${JSON.stringify(record.integrity?.anchor)}`);
      // As written, not as read: the Vault reads a record without the field as `not-named`, so the bytes are checked too.
      const { sha256 } = await entryOn(rig, '2026-11-02');
      const written = JSON.parse(await readFile(join(rig.store, 'nightly', `${sha256}.json`), 'utf8')) as { integrity?: { anchor?: unknown } };
      if (written.integrity?.anchor !== 'not-named') throw new Error(`I5: a host with no anchor wrote ${JSON.stringify(written.integrity?.anchor)}`);
      // A record as R13a wrote it, before the field: read as resting on the store alone.
      const { anchor: _anchor, ...older } = record.integrity;
      await rig.vault.recordNightly({ ...record, date: '2026-10-30', integrity: older } as unknown as NightlyRecord);
      const read = await recordOn(rig.vault, INTEGRITY.id, '2026-10-30');
      if (read.integrity?.anchor !== 'not-named') throw new Error(`I5: a record stored before the field reads as ${JSON.stringify(read.integrity?.anchor)}`);
    });
    await withNightly('r49-rested-', AUDIT, async (rig) => {
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      const first = await recordOn(rig.vault, INTEGRITY.id, '2026-11-02');
      if (first.integrity?.anchor !== 'no-entry') throw new Error(`I5: the first anchored night recorded ${JSON.stringify(first.integrity?.anchor)}`);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      const second = await recordOn(rig.vault, INTEGRITY.id, '2026-11-03');
      const held = await entryOn(rig, '2026-11-02');
      const reading = second.integrity?.anchor;
      if (typeof reading !== 'object' || reading.date !== '2026-11-02' || reading.record !== held.sha256) throw new Error(`I5: the second anchored night recorded ${JSON.stringify(reading)}`);
    }, { anchor: 'file' });
  },
});

const HOST_REFUSES_AN_ANCHOR_INSIDE_WHAT_IT_GUARDS = runtime({
  id: 'I5.host-refuses-an-anchor-inside-what-it-guards',
  title:
    "start-up refuses an anchor path inside the store, the trees or the repository, one that holds the store, one named through a link inside the store, a directory, and a named file that does not exist, each named in the one list with the other problems; an anchor outside all three is not named, and a sound start keeps it by the file its name resolves to",
  run: async () => {
    const { checkStartup } = await import('@olympus-ai/api');
    const base = await mkdtemp(join(tmpdir(), 'r49-host-'));
    try {
      const at = (...parts: string[]): string => join(base, ...parts);
      for (const dir of ['state/store', 'trees', 'repo', 'outside', 'kept']) await mkdir(at(dir), { recursive: true });
      for (const file of ['state/store/anchor.jsonl', 'trees/anchor.jsonl', 'repo/anchor.jsonl', 'outside/anchor.jsonl', 'kept/anchor.jsonl']) await writeFile(at(file), '');
      // A link inside the store to a directory outside it, and one outside everything to the same kind of place. A
      // junction on Windows, which needs no privilege; a directory link elsewhere.
      await symlink(at('kept'), at('state', 'store', 'out'), 'junction');
      await symlink(at('kept'), at('outside', 'via'), 'junction');
      // Every other variable is set and sound, save the API token, which is too short: its problem is listed beside the anchor's.
      const env = (anchor: string, token = 'short'): Record<string, string> => ({
        FACTORY_API_TOKEN: token, FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: at('policy.yaml'), FACTORY_ROLES_DIR: at('roles'),
        FACTORY_VAULT_STORE: at('state', 'store'), FACTORY_REPOSITORY: at('repo'), FACTORY_TREES: at('trees'), ANTHROPIC_API_KEY: 'k',
        FACTORY_GIT_REPOSITORY: 'o/r', FACTORY_GIT_BASE_BRANCH: 'main', FACTORY_GIT_TOKEN: 't', FACTORY_CONTAINER_UID: '1000', FACTORY_CONTAINER_GID: '1000',
        FACTORY_HISTORY_ANCHOR: anchor,
      });
      const problemsFor = async (anchor: string): Promise<readonly string[]> => {
        const started = await checkStartup(env(anchor), () => Promise.resolve(), { uids: true }, () => Promise.resolve(null));
        if (started.ok) throw new Error('I5 control: start-up accepted a token too short');
        if (!started.problems.some((p) => p.startsWith('FACTORY_API_TOKEN'))) throw new Error(`I5 control: the token's problem is not in the list: ${JSON.stringify(started.problems)}`);
        return started.problems.filter((p) => p.startsWith('FACTORY_HISTORY_ANCHOR'));
      };
      const cases = [
        { path: at('state', 'store', 'anchor.jsonl'), says: 'inside FACTORY_VAULT_STORE' },
        { path: at('trees', 'anchor.jsonl'), says: 'inside FACTORY_TREES' },
        { path: at('repo', 'anchor.jsonl'), says: 'inside FACTORY_REPOSITORY' },
        { path: at('state'), says: 'holds FACTORY_VAULT_STORE' },
        { path: at('outside', 'never-made.jsonl'), says: 'does not exist' },
        { path: at('state', 'store', 'out', 'anchor.jsonl'), says: 'inside FACTORY_VAULT_STORE' },
        { path: at('outside'), says: 'is not a file' },
      ];
      for (const { path, says } of cases) {
        const named = await problemsFor(path);
        if (!named.some((p) => p.includes(says))) throw new Error(`I5: an anchor at ${path} was not refused as one that ${says}: ${JSON.stringify(named)}`);
      }
      if (await anchorBytes(at('outside', 'never-made.jsonl')) !== null) throw new Error('I5: start-up created the anchor it found missing');
      const outside = await problemsFor(at('outside', 'anchor.jsonl'));
      if (outside.length > 0) throw new Error(`I5 control: an anchor outside all three was refused: ${JSON.stringify(outside)}`);
      // A sound start names the anchor by the file its name resolved to, so a link replaced later cannot move it.
      const started = await checkStartup(env(at('outside', 'via', 'anchor.jsonl'), 'a'.repeat(40)), undefined, { uids: true }, () => Promise.resolve(null));
      if (!started.ok) throw new Error(`I5 control: a sound host was refused: ${JSON.stringify(started.problems)}`);
      if (started.settings.historyAnchor !== await realpath(at('kept', 'anchor.jsonl'))) throw new Error(`I5: start-up kept the anchor by its name, ${String(started.settings.historyAnchor)}, not the file it resolves to`);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  },
});

const HISTORY_ANCHOR_IS_NOT_MOUNTABLE = runtime({
  id: 'I1.history-anchor-is-not-mountable',
  title:
    "on the real provider, given the paths the host composes it with, a sandbox asked to mount the history anchor's file, or a directory that holds it, is refused at the mount layer as a mount of the store is; a sibling directory is not",
  run: async () => {
    const { hostVaultPaths } = await import('@olympus-ai/api');
    const { LocalDockerProvider } = await import('@olympus-ai/sandbox');
    await withSandboxDirs('r49-mount-', async (dirs, base) => {
      const held = join(base, 'anchor-dir');
      await mkdir(held, { recursive: true });
      const anchor = join(held, 'history-anchor.jsonl');
      await writeFile(anchor, '');
      const provider = await LocalDockerProvider.create({ vaultPaths: hostVaultPaths({ store: dirs.vault, repository: join(base, 'repository'), historyAnchor: anchor }) });
      const asked = [
        { what: 'the directory that holds it', spec: specFor({ ...dirs, workspace: held }, 'ro') },
        { what: 'the file, beside the workspace', spec: specFor(dirs, 'rw', { mounts: { workspace: { source: dirs.workspace, target: '/workspace', mode: 'rw' }, others: [{ source: anchor, target: '/anchor', mode: 'ro' }] } }) },
        { what: 'the store, as the control the anchor is held to', spec: specFor({ ...dirs, workspace: dirs.vault }, 'ro') },
      ];
      for (const { what, spec } of asked) {
        const refusal = await refusalFrom(() => provider.provision(spec));
        if (refusal.layer !== 'mount') throw new Error(`I1: a sandbox mounting ${what} was refused at ${refusal.layer}, not the mount layer: ${refusal.message}`);
      }
      // The control: the same provider mounts a directory that holds no Vault path.
      await withSandbox(provider, specFor(dirs, 'ro'), () => Promise.resolve());
    });
  },
});

/** The SHA-256 of bytes, hex, by the standard library alone. */
const sha = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');

/**
 * The configuration guide's hand check, made with the standard library and
 * nothing of the runtime: the anchor's last line names a record; that file's
 * hash is its name; each path it lists hashes to the value listed, a
 * refused-delivery count of an open hour aside; and the record its entry names
 * as previous is among those paths, unless the record reports the store did
 * not hold it. Returns the first failure, or null.
 */
async function handCheck(store: string, anchor: string): Promise<string | null> {
  const lines = (await readFile(anchor, 'utf8')).split('\n').filter((l) => l !== '');
  const last = JSON.parse(lines.at(-1) ?? '{}') as { record?: string; previous?: string | null };
  if (typeof last.record !== 'string') return 'the anchor names no record';
  const recordFile = join(store, 'nightly', `${last.record}.json`);
  const bytes = await readFile(recordFile).catch(() => null);
  if (bytes === null) return `nightly/${last.record}.json is not in the store`;
  if (sha(bytes) !== last.record) return `nightly/${last.record}.json does not hash to its name`;
  const record = JSON.parse(bytes.toString('utf8')) as { startedAt: string; findings: Array<{ kind: string; problem?: string; record?: string }>; integrity: { hashes: Record<string, string> } };
  const openHour = record.startedAt.slice(0, 13);
  for (const [path, listed] of Object.entries(record.integrity.hashes)) {
    const hour = /^intake\/counts\/([^/]+)\//u.exec(path)?.[1];
    if (hour !== undefined && hour >= openHour) continue;
    const held = await readFile(join(store, ...path.split('/'))).catch(() => null);
    if (held === null) return `${path} is gone`;
    if (sha(held) !== listed) return `${path} does not hash to the value the record lists`;
  }
  if (typeof last.previous === 'string') {
    const path = `nightly/${last.previous}.json`;
    const reported = record.findings.some((f) => f.kind === 'record-drift' && f.problem === 'missing' && f.record === path);
    if (record.integrity.hashes[path] !== last.previous && !reported) return `${path}, the previous entry's record, is not among the paths the record lists`;
  }
  return null;
}

const STORE_IS_CHECKED_BY_HAND = runtime({
  id: 'I8.store-is-checked-against-its-anchor-by-hand',
  title:
    "over a store the real job wrote on two anchored nights, the configuration guide's hand check, made with the standard library alone, passes; with one byte of one listed object changed it fails at that path",
  run: async () => {
    await withNightly('r49-hand-', AUDIT, async (rig) => {
      await refusedRun(rig.vault);
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-02');
      await rig.intake.fire(rig.policy, INTEGRITY, '2026-11-03');
      const lines = (await readFile(rig.anchor, 'utf8')).split('\n').filter((l) => l !== '');
      if (lines.length !== 2) throw new Error(`I8 control: two nights left ${String(lines.length)} lines in the anchor`);
      const passed = await handCheck(rig.store, rig.anchor);
      if (passed !== null) throw new Error(`I8: the hand check failed over an untouched store: ${passed}`);
      const dir = join(rig.store, 'runs', RUN, 'objects', 'decision');
      const [name] = await readdir(dir);
      if (name === undefined) throw new Error('I8 control: the seeded decision was not stored');
      const file = join(dir, name);
      const text = await readFile(file, 'utf8');
      await writeFile(file, text.replace('invalid-request', 'invalid-requesT'));
      const failed = await handCheck(rig.store, rig.anchor);
      if (failed?.startsWith(`runs/${RUN}/objects/decision/${name}`) !== true) throw new Error(`I8: with one byte changed the hand check said ${JSON.stringify(failed)}, not the changed path`);
    }, { anchor: 'file' });
  },
});

// ---------------------------------------------------------------------------
// A bundle names its attempt
// ---------------------------------------------------------------------------

/** A check that never passes, so every verify of the fixture writes a failing bundle. */
const NEVER = { id: 'never', kind: 'compile', command: ['node', '-e', 'process.exit(1)'], required: true, timeoutMs: 10_000 } as const;

/** `inner` with the named operations replaced; every other call reaches `inner` as itself. */
function over(inner: Vault, replaced: Partial<Vault>): Vault {
  return new Proxy(inner, {
    get(target, key) {
      if (typeof key === 'string' && Object.hasOwn(replaced, key)) return (replaced as Record<string, unknown>)[key];
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** Awaits a drive expected to stop on `stopped`, as a process that died there would. */
async function stopsOn(drive: Promise<unknown>, stopped: Error, context: string): Promise<void> {
  const outcome = await drive.then((value) => ({ value }), (error: unknown) => ({ error }));
  if (!('error' in outcome)) throw new Error(`${context}: the drive did not stop where the control stops it: ${JSON.stringify(outcome.value).slice(0, 400)}`);
  if (outcome.error !== stopped) throw outcome.error;
}

/** The attempts of the task's build calls, from their usage records, in the order run state holds them. */
async function buildAttempts(vault: Vault, refs: readonly VaultRef[]): Promise<number[]> {
  const attempts: number[] = [];
  for (const ref of refs) {
    const record = await readRecord<UsageRecord>(vault, ref);
    if (record.taskId === HELLO_TASK && record.station === 'build' && record.reading.kind !== 'pending') attempts.push(record.attempt);
  }
  return attempts;
}

async function bundleAttempts(vault: Vault, rig: LineRig): Promise<Array<number | string>> {
  const out: Array<number | string> = [];
  for (const ref of await vault.readEvidence(rig.runId)) out.push((await readRecord<EvidenceBundle>(vault, ref)).attempt);
  return out;
}

const BUNDLE_NAMES_ITS_ATTEMPT = runtime({
  id: 'I2.bundle-names-its-attempt',
  title:
    "a bundle verify writes holds the attempt of the usage record of the build call it verifies: on a first attempt, on each later iteration, and after a start replayed by a resume",
  run: async () => {
    // Iterations: the check never passes, so each iteration's build is verified and fails.
    await withLine('r49-attempt-iterations-', async (rig) => {
      await writeManifest(rig.dirs, [NEVER]);
      const { startRun } = await api();
      await startRun(await rig.request(await rig.components()));
      const vault = await vaultOf(rig);
      const builds = await buildAttempts(vault, (await rig.state()).usage);
      const bundles = await bundleAttempts(vault, rig);
      if (builds.length < 2 || JSON.stringify(bundles) !== JSON.stringify(builds)) throw new Error(`I2: the bundles name attempts ${JSON.stringify(bundles)}, and the build calls they verify were ${JSON.stringify(builds)}`);
    });
    // A replayed start: the drive stops after the first build call and before its result is recorded; the resume calls again.
    await withLine('r49-attempt-replayed-', async (rig) => {
      const base = await rig.components();
      const stopped = new Error('R49: stopped before the first build result was recorded');
      let results = 0;
      const vault = over(base.vault, {
        recordTaskResult: (runId, r) => {
          results += 1;
          return results === 1 ? Promise.reject(stopped) : base.vault.recordTaskResult(runId, r);
        },
      });
      const { startRun, resumeRun } = await api();
      await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, 'R49 replayed start');
      refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components() }), 'R49 replayed start resume');
      const clean = await vaultOf(rig);
      const state = await rig.state();
      const bundles = await bundleAttempts(clean, rig);
      const starts = state.attempts[HELLO_TASK]?.starts;
      if (starts === undefined || starts < 2) throw new Error(`I2 control: the resume did not replay the start (starts ${String(starts)})`);
      if (JSON.stringify(bundles) !== JSON.stringify([starts])) throw new Error(`I2: after a replayed start the bundle names attempt ${JSON.stringify(bundles)}, where the build call it verifies was attempt ${String(starts)}`);
      const builds = await buildAttempts(clean, state.usage);
      if (!builds.includes(starts)) throw new Error(`I2: no build call's usage record holds attempt ${String(starts)}: ${JSON.stringify(builds)}`);
    });
  },
});

/**
 * The third run under the spec's "Run for this spec": beside a task's first
 * bundle, a second written after it, alike in every field a resume matches on
 * and with its results set to passed, naming `attempt`; the drive stopped
 * before the second build's result was recorded; and the run resumed.
 */
async function anotherAttempt(prefix: string, attempt: (startsAtStop: number) => number): Promise<{ adopted: boolean; task: string | undefined }> {
  return withLine(prefix, async (rig) => {
    await writeManifest(rig.dirs, [NEVER]);
    const base = await rig.components();
    const stopped = new Error('R49: stopped before the second build result was recorded');
    let results = 0;
    let first: EvidenceBundle | null = null;
    let standIn: VaultRef | null = null;
    const vault = over(base.vault, {
      writeEvidence: async (b) => {
        first ??= b;
        return base.vault.writeEvidence(b);
      },
      recordTaskResult: async (runId, r) => {
        results += 1;
        if (results !== 2) return base.vault.recordTaskResult(runId, r);
        // Written after the first bundle, so R41's rule on order does not reach it, and passing.
        if (first === null) throw new Error('R49 control: no bundle was written before the second build');
        const starts = (await base.vault.readRunState(runId)).attempts[HELLO_TASK]?.starts ?? 0;
        const passing: EvidenceBundle = { ...first, checks: first.checks.map((c) => ({ ...c, exitCode: 0 })), unstarted: [], attempt: attempt(starts) };
        standIn = await base.vault.writeEvidence(passing);
        throw stopped;
      },
    });
    const { startRun, resumeRun } = await api();
    await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, `${prefix} stop`);
    refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components() }), `${prefix} resume`);
    const state = await rig.state();
    const held = standIn as VaultRef | null;
    if (held === null) throw new Error('R49 control: the stand-in bundle was not written');
    return { adopted: state.evidenceRefs.some((r) => r.hash === held.hash), task: state.tasks[HELLO_TASK] };
  });
}

const BUNDLE_OF_ANOTHER_ATTEMPT_IS_NOT_ADOPTED = runtime({
  id: 'I2.bundle-of-another-attempt-is-not-adopted',
  title:
    "an unreferenced bundle written by an earlier attempt, after that attempt's committed bundle and alike in every field a resume matches on, with results that would pass, is not adopted by a later attempt over the same diff: its own checks run and the task parks; the same bundle naming the resumed attempt is adopted",
  run: async () => {
    const earlier = await anotherAttempt('r49-other-attempt-', () => 1);
    if (earlier.adopted || earlier.task !== 'parked') throw new Error(`I2: a later attempt adopted the bundle attempt 1 wrote (adopted ${String(earlier.adopted)}, the task ${String(earlier.task)})`);
    // The control: the attempt is the one thing that keeps it out. Named as the resumed build's, it is adopted, and the task reads its passed results.
    const same = await anotherAttempt('r49-same-attempt-', (starts) => starts + 1);
    if (!same.adopted || same.task !== 'passed') throw new Error(`R49 control: the stand-in naming the resumed attempt was not adopted (adopted ${String(same.adopted)}, the task ${String(same.task)})`);
  },
});

/** A verify that stops once its bundle is stored and before it is placed, the stored bytes `bundle` made of the real one. */
async function strandedBundle(prefix: string, bundle: (real: EvidenceBundle) => Record<string, unknown>): Promise<{ adopted: boolean; task: string | undefined }> {
  return withLine(prefix, async (rig) => {
    const base = await rig.components();
    const stopped = new Error('R49: stopped between the stored bundle and its place');
    let stranded: string | null = null;
    const vault = over(base.vault, {
      writeEvidence: async (b) => {
        if (stranded !== null) return base.vault.writeEvidence(b);
        // As the Vault leaves a bundle stored by a writer that stopped before placing it (A-R41-01).
        const bytes = Buffer.from(JSON.stringify(bundle(b)));
        stranded = sha(bytes);
        await mkdir(join(rig.dirs.store, 'runs', rig.runId, 'order', 'evidence', 'pending'), { recursive: true });
        await writeFile(join(rig.dirs.store, 'runs', rig.runId, 'order', 'evidence', 'pending', stranded), '');
        await mkdir(join(rig.dirs.store, 'runs', rig.runId, 'objects', 'evidence'), { recursive: true });
        await writeFile(join(rig.dirs.store, 'runs', rig.runId, 'objects', 'evidence', `${stranded}.json`), bytes);
        throw stopped;
      },
    });
    const { startRun, resumeRun } = await api();
    await stopsOn(startRun(await rig.request({ ...base, vault })), stopped, `${prefix} stop`);
    refusalOf(await resumeRun({ runId: rig.runId, components: await rig.components() }), `${prefix} resume`);
    const state = await rig.state();
    const held = stranded as string | null;
    if (held === null) throw new Error('R49 control: no bundle was stranded');
    return { adopted: state.evidenceRefs.some((r) => r.hash === held), task: state.tasks[HELLO_TASK] };
  });
}

const BUNDLE_WITH_NO_ATTEMPT_IS_NOT_ADOPTED = runtime({
  id: 'I2.bundle-with-no-attempt-is-not-adopted',
  title:
    "an unreferenced bundle stored without the attempt field, as one from before R49 is, alike in every other field to the one the replayed verify would write, is not adopted: the verify runs its checks and writes its own; the same bundle with its attempt is adopted",
  run: async () => {
    const without = await strandedBundle('r49-no-attempt-', (real) => {
      const { attempt: _attempt, ...rest } = real;
      return rest;
    });
    if (without.adopted || without.task !== 'passed') throw new Error(`I2: a bundle stored without its attempt was adopted, or the task's own checks did not run (adopted ${String(without.adopted)}, the task ${String(without.task)})`);
    const withIt = await strandedBundle('r49-with-attempt-', (real) => ({ ...real }));
    if (!withIt.adopted) throw new Error(`R49 control: the same bundle with its attempt was not adopted (the task ${String(withIt.task)})`);
  },
});

export const R49_I1: readonly LocalAssertion[] = [HISTORY_ANCHOR_IS_NOT_MOUNTABLE];
export const R49_I2: readonly LocalAssertion[] = [BUNDLE_NAMES_ITS_ATTEMPT, BUNDLE_OF_ANOTHER_ATTEMPT_IS_NOT_ADOPTED, BUNDLE_WITH_NO_ATTEMPT_IS_NOT_ADOPTED];
export const R49_I8: readonly LocalAssertion[] = [STORE_IS_CHECKED_BY_HAND];
export const R49_I5: readonly LocalAssertion[] = [
  REWRITTEN_STORE_IS_REFUSED, REWRITTEN_IN_PLACE_IS_REFUSED, ROLLED_BACK_STORE_IS_REFUSED, UNREADABLE_ANCHOR_IS_REFUSED, STORE_AHEAD_IS_REPORTED, UNREADABLE_STORE_IS_NOT_APPENDED, FIRST_APPEND_FAILED_IS_REPORTED,
  BASELINE_IS_THE_ANCHORED_RECORD, RECORD_SAYS_WHAT_ITS_BASELINE_RESTED_ON, HOST_REFUSES_AN_ANCHOR_INSIDE_WHAT_IT_GUARDS,
];
