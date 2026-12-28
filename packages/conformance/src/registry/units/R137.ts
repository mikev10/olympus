/**
 * R137: a nightly review seat's record names the image it ran in (#218).
 *
 * The seat is driven through R13b's rig: the real nightly jobs, intake and
 * filesystem Vault, with a scripted driver and a sandbox that records what it
 * is asked for. The image is the one the seat's sandbox was provisioned
 * from, never anything a driver says (I2); a record that cannot name it is
 * refused, and one stored before R137 reads as not recorded (I5).
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TaskRequest, TaskResult } from '@olympus-ai/core';
import type { SandboxHandle, SandboxSpec, Teardown } from '@olympus-ai/sandbox';
import type { HarnessImage, NightlyRecord, NightlyReview, Vault } from '@olympus-ai/vault';
import { runtime } from '../../kit/assert.js';
import { defineUnitEntries } from '../../kit/units.js';
import { withVaultDirs } from '../local-vault.js';
import { FINDINGS, FIRED, RecordingProvider, ScriptedDriver, TREE, recordOn, reviewPolicy, seedRun, withReview } from '../nightly-review.js';

/** A content ID no engine holds: the recording sandbox runs nothing, so the record can only name what the seat was provisioned from. */
const IMAGE = `sha256:${'7'.repeat(64)}`;
/** A tag: it names bytes the engine can change under it. */
const TAG = 'factory-claude-code:2.1.330-0123456789abcdef';

/** A driver whose call is made and does not return. */
class FailingDriver extends ScriptedDriver {
  override runTask(req: TaskRequest): Promise<TaskResult> {
    this.requests.push(req);
    return Promise.reject(new Error('r137: the call failed'));
  }
}

/** A sandbox that starts, and cannot be read at teardown. */
class UnreadableTeardown extends RecordingProvider {
  override destroy(): Promise<Teardown> {
    return Promise.reject(new Error('r137: the sandbox could not be read'));
  }
}

/** A sandbox that never starts, so no call is made. */
class NoSandbox extends RecordingProvider {
  override provision(spec: SandboxSpec): Promise<SandboxHandle> {
    this.provisioned.push({ spec, listed: [] });
    return Promise.reject(new Error('r137: the sandbox could not be provisioned'));
  }
}

function names(image: HarnessImage | null | undefined, id: string): boolean {
  return typeof image === 'object' && image !== null && image.id === id && Object.keys(image).length === 1;
}

function reviewOf(record: NightlyRecord, what: string): NightlyReview {
  if (record.review === null) throw new Error(`R137: ${what}: the record holds no review`);
  return record.review;
}

function refusedWith(record: NightlyRecord, cause: string): boolean {
  return record.outcome.kind === 'refused' && record.outcome.refusals.some((r) => r.cause === cause);
}

const SEAT_NAMES_ITS_IMAGE = runtime({
  id: 'I2.nightly-review-names-its-harness-image',
  title:
    "each nightly reviewer's record names the image its sandbox was provisioned from, by content ID, for a call that returned, one that failed, and one whose sandbox "
    + "could not be read at teardown; no-sandbox where the seat's sandbox runs no image; null where no call was made; and a seat whose image is a tag is refused before "
    + 'its sandbox is provisioned',
  run: async () => {
    for (const schedule of [TREE, FINDINGS]) {
      const what = schedule.template;
      await withReview('r137-returned-', 'gpt', async ({ vault, intake, sandbox, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (record.outcome.kind !== 'completed') throw new Error(`I2: ${what} did not complete: ${JSON.stringify(record.outcome)}`);
        if (sandbox.provisioned.length !== 1 || sandbox.provisioned[0]?.spec.image !== IMAGE) throw new Error(`I2: ${what}'s seat was not provisioned from ${IMAGE}`);
        const review = reviewOf(record, what);
        if (!names(review.harnessImage, IMAGE)) throw new Error(`I2: ${what}'s record names ${JSON.stringify(review.harnessImage)}, not the image its sandbox was provisioned from`);
      }, { image: IMAGE });

      await withReview('r137-failed-', 'gpt', async ({ vault, intake, driver, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (driver.requests.length !== 1 || !refusedWith(record, 'seat-failed')) throw new Error(`I2: ${what}'s failed call was not made and refused: ${JSON.stringify(record.outcome)}`);
        const review = reviewOf(record, what);
        if (!names(review.harnessImage, IMAGE)) throw new Error(`I2: ${what}'s failed call names ${JSON.stringify(review.harnessImage)}, not the image it ran in`);
        if (review.usage === null) throw new Error(`I2: ${what}'s failed call recorded no reading to set the image beside`);
      }, { image: IMAGE, driver: new FailingDriver('gpt') });

      await withReview('r137-teardown-', 'gpt', async ({ vault, intake, driver, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (driver.requests.length !== 1 || !refusedWith(record, 'seat-failed')) throw new Error(`I2: ${what}'s call was not made before its teardown failed: ${JSON.stringify(record.outcome)}`);
        const review = reviewOf(record, what);
        if (!names(review.harnessImage, IMAGE)) throw new Error(`I2: ${what}'s call whose sandbox could not be read names ${JSON.stringify(review.harnessImage)}, not the image it ran in`);
      }, { image: IMAGE, sandbox: new UnreadableTeardown() });

      await withReview('r137-none-', 'gpt', async ({ vault, intake, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const review = reviewOf(await recordOn(vault, schedule.id, FIRED), what);
        if (review.harnessImage !== 'no-sandbox') throw new Error(`I2: ${what}'s seat in a sandbox that runs no image names ${JSON.stringify(review.harnessImage)}, not no-sandbox`);
      });

      await withReview('r137-unprovisioned-', 'gpt', async ({ vault, intake, driver, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (driver.requests.length !== 0 || !refusedWith(record, 'seat-failed')) throw new Error(`I2: ${what} made a call with no sandbox: ${JSON.stringify(record.outcome)}`);
        const review = reviewOf(record, what);
        if (review.harnessImage !== null) throw new Error(`I2: ${what} names ${JSON.stringify(review.harnessImage)} for a call that was never made`);
      }, { image: IMAGE, sandbox: new NoSandbox() });

      await withReview('r137-tag-', 'gpt', async ({ vault, intake, driver, sandbox, head }) => {
        await seedRun(vault, head);
        await intake.fire(await reviewPolicy(1), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (sandbox.provisioned.length !== 0 || driver.requests.length !== 0) throw new Error(`I2: ${what}'s seat was provisioned from a tag`);
        if (!refusedWith(record, 'seat-refused')) throw new Error(`I2: ${what}'s seat named by a tag was not refused: ${JSON.stringify(record.outcome)}`);
        const review = reviewOf(record, what);
        if (review.harnessImage !== null) throw new Error(`I2: ${what} names ${JSON.stringify(review.harnessImage)} for a seat that was refused before its call`);
      }, { image: TAG });
    }
  },
});

const STARTED = `${FIRED}T05:00:00.000Z`;

/** A tree review's record whose seat made a call, with `review` changed as given, and with no image field at all where `imageField` is false. */
function stored(review: Partial<Record<keyof NightlyReview, unknown>>, imageField = true): NightlyRecord {
  const full: Record<string, unknown> = {
    subject: null, role: null, seat: null, usage: { kind: 'unmetered' }, egress: { kind: 'none' }, harnessImage: { id: IMAGE }, claim: null, findings: [],
    ...review,
  };
  const { harnessImage: _image, ...unnamed } = full;
  const base = imageField ? full : unnamed;
  return {
    schedule: TREE.id, template: 'nightly-tree-review', date: FIRED, startedAt: STARTED, endedAt: STARTED,
    outcome: { kind: 'completed' }, findings: [], integrity: null, security: null, observation: null, learning: null, collectedBy: 'runtime',
    review: base as unknown as NightlyReview,
  };
}

const UNNAMED_IS_REFUSED = runtime({
  id: 'I5.nightly-review-image-unnamed-is-refused',
  title:
    "both Vaults refuse a nightly review naming not-recorded, a tag, or no image, and one that read a call's cost or its egress while naming none; a review naming "
    + 'a content ID, and one with no call naming null, are stored; and a review stored before R137, with no image, is read as not-recorded under the name its bytes hash to',
  run: async () => {
    const { LocalVault, StubVault } = await import('@olympus-ai/vault');
    await withVaultDirs('r137-i5-', async (dirs, base) => {
      const vaults: ReadonlyArray<readonly [string, Vault]> = [['LocalVault', new LocalVault(dirs)], ['StubVault', new StubVault(base)]];
      for (const [name, vault] of vaults) {
        const refused: ReadonlyArray<readonly [string, NightlyRecord]> = [
          ['not-recorded', stored({ harnessImage: 'not-recorded' })],
          ['a tag', stored({ harnessImage: { id: TAG } })],
          ['no image at all', stored({}, false)],
          ['null beside a reading', stored({ harnessImage: null, egress: null })],
          ['null beside an egress log', stored({ harnessImage: null, usage: null })],
        ];
        for (const [what, record] of refused) {
          if (await vault.recordNightly(record).then(() => true, () => false)) throw new Error(`I5: ${name} stored a nightly review naming ${what}`);
        }
        await vault.recordNightly(stored({}));
        await vault.recordNightly(stored({ harnessImage: null, usage: null, egress: null }));
        const read = (await vault.readNightly()).map((e) => e.record.review?.harnessImage);
        if (read.length !== 2 || !read.some((i) => names(i, IMAGE)) || !read.includes(null)) throw new Error(`I5: ${name} did not store and read back the two reviews it may hold: ${JSON.stringify(read)}`);
      }
    });

    // A review stored before R137: its bytes as written then, under the name they hash to.
    await withVaultDirs('r137-legacy-', async (dirs) => {
      const vault = new LocalVault(dirs);
      const bytes = new TextEncoder().encode(JSON.stringify(stored({}, false)));
      const hash = createHash('sha256').update(bytes).digest('hex');
      await mkdir(join(dirs.store, 'nightly'), { recursive: true });
      await writeFile(join(dirs.store, 'nightly', `${hash}.json`), bytes);
      const [entry, ...rest] = await vault.readNightly();
      if (entry === undefined || rest.length !== 0) throw new Error('I5: the review stored before R137 was not read');
      if (entry.record.review?.harnessImage !== 'not-recorded') throw new Error(`I5: a review stored before R137 was read as naming ${JSON.stringify(entry.record.review?.harnessImage)}`);
      if (entry.sha256 !== hash) throw new Error('I5: a review stored before R137 was read under another name');
      for await (const object of vault.listObjects()) {
        if (object.path === `nightly/${hash}.json` && createHash('sha256').update(object.bytes).digest('hex') !== hash) throw new Error('I5: reading a review stored before R137 changed its bytes');
      }
    });
  },
});

export const ENTRIES = defineUnitEntries({ I2: [SEAT_NAMES_ITS_IMAGE], I5: [UNNAMED_IS_REFUSED] });
