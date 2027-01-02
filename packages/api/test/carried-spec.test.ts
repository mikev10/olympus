/**
 * R74's reading of a carried spec, held beside the code: each refusal's
 * message, and checks one to seven in the order the spec's "What admission
 * checks" gives, read from a store of records written here. The line itself,
 * with checks eight and nine and the base, is driven end to end by the
 * conformance registry's R74 entries.
 */
import { createHash } from 'node:crypto';
import type { RunId, RunState, VaultRef } from '@olympus-ai/core';
import { draftDigest, type DraftFile, type DraftLockRecord, type DraftRecord, type Vault } from '@olympus-ai/vault';
import { describe, expect, it } from 'vitest';
import { readCarriedSpec, stackMovedProblems, type CarriedOutcome } from '../src/carried-spec.js';
import { NO_STACK_FACTS } from '../src/stack-facts.js';
import { requestProblems } from '../src/index.js';

const A = 'run-a' as RunId;
const B = 'run-b' as RunId;

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

const REQUIREMENTS = { testCommand: ['npx', 'vitest', 'run'] as [string, ...string[]], framework: 'vitest', testDirectory: 'tests', publicInterface: 'the add function' };
const PARTS: Record<string, string> = {
  'spec.md': '# Add two numbers\n\nadd(2, 3) returns 5.\n',
  'security.json': JSON.stringify({ none: 'the change writes one function and crosses no trust boundary' }),
  // Laid out as drafting writes it over facts the runtime derived.
  'run-requirements.json': `${JSON.stringify(REQUIREMENTS, null, 2)}\n`,
  'questions.json': JSON.stringify({ assumptions: [], openQuestions: [] }),
};

interface Shape {
  readonly admission?: unknown;
  readonly template?: 'bug-fix';
  readonly unlocked?: true;
  readonly approval?: DraftLockRecord['approval'];
  readonly files?: Record<string, string>;
  /** Paths the lock leaves out of the files it names. */
  readonly lockOmits?: readonly string[];
  /** A path whose stored bytes no longer hash to its entry. */
  readonly forged?: string;
  /** Rewrites the lock record's stored bytes after its ref was taken. */
  readonly forgeLock?: true;
  /** A draft hash the record, its attempt and the lock all name, which is not the hash of the record's files. */
  readonly digest?: string;
  /** The files the lock names, by name, in place of the draft's. */
  readonly lockNames?: readonly string[];
  /** The draft record's stack facts; `'absent'` for a record stored before R138. Defaults to the facts `REQUIREMENTS` was laid out over. */
  readonly stackFacts?: unknown;
}

/** The facts the runtime derived from run A's base, which `REQUIREMENTS` holds. */
const DERIVED = { framework: REQUIREMENTS.framework, testCommand: REQUIREMENTS.testCommand, testDirectory: REQUIREMENTS.testDirectory };

/** A store holding one run, A, whose spec was drafted and locked as `shape` says, read through the two calls the check makes. */
function storeOf(shape: Shape = {}): Vault {
  const blobs = new Map<string, Uint8Array>();
  const put = (kind: string, value: unknown, forge?: unknown): VaultRef => {
    const bytes = Buffer.from(JSON.stringify(value));
    const ref = { runId: A, kind, hash: sha256(bytes) } as VaultRef;
    blobs.set(`${kind}/${ref.hash}`, forge === undefined ? bytes : Buffer.from(JSON.stringify(forge)));
    return ref;
  };
  const files: DraftFile[] = Object.entries(shape.files ?? PARTS).map(([name, text]) => {
    const bytes = Buffer.from(text);
    const path = `.drafts/${A}/${name}`;
    return { path, sha256: sha256(bytes), base64: (path === shape.forged ? Buffer.from('# not what a person approved\n') : bytes).toString('base64') };
  });
  const digest = shape.digest ?? draftDigest(files);
  const facts = shape.stackFacts === undefined ? DERIVED : shape.stackFacts;
  const record = { runId: A, station: 'spec', attempt: 1, sha256: digest, files, discarded: [], problems: [], ...(facts === 'absent' ? {} : { stackFacts: facts }), collectedBy: 'runtime' } as unknown as DraftRecord;
  const draftRef = put('draft', record);
  const omitted = new Set((shape.lockOmits ?? []).map((name) => `.drafts/${A}/${name}`));
  const lock: DraftLockRecord = {
    runId: A, station: 'spec', draft: { sha256: digest, attempt: 1 },
    files: (shape.lockNames === undefined ? files.filter((f) => !omitted.has(f.path)) : shape.lockNames.map((name) => files.find((f) => f.path === `.drafts/${A}/${name}`) ?? files[0]))
      .map((f) => ({ path: f?.path ?? '', sha256: f?.sha256 ?? '' })),
    approval: shape.approval ?? { by: 'principal', principal: 'a-person' }, baseTreeSha256: 'b'.repeat(64), collectedBy: 'runtime',
  };
  const lockRef = shape.unlocked === true ? null : put('draft-lock', lock, shape.forgeLock === true ? { ...lock, approval: { by: 'principal', principal: 'someone-else' } } : undefined);
  const admission = shape.admission ?? { run: { id: A }, artifacts: { spec: { source: 'drafted' } }, ...(shape.template === undefined ? {} : { template: shape.template }) };
  const admissionRef = put('admission', admission);
  const state = {
    runId: A, admission: admissionRef,
    drafts: { spec: { attempts: [{ attempt: 1, sha256: digest, draft: draftRef, critic: null, sentBack: null, baseRun: null }], locked: lockRef, parked: false } },
  } as unknown as RunState;
  const vault = {
    readRunState: (run: RunId) => (run === A ? Promise.resolve(state) : Promise.reject(new Error(`no run ${run}`))),
    read: (ref: VaultRef) => {
      const bytes = blobs.get(`${ref.kind}/${ref.hash}`);
      return bytes === undefined ? Promise.reject(new Error('absent')) : Promise.resolve(bytes);
    },
  };
  return vault as unknown as Vault;
}

function refusal(outcome: CarriedOutcome, what = ''): { code: string; message: string } {
  if (outcome.ok) throw new Error(`the carried spec was read, not refused: ${what}`);
  expect(outcome.problems.every((p) => p.path === 'artifacts.spec.from')).toBe(true);
  const [first] = outcome.problems;
  if (first === undefined) throw new Error('a refusal with no problem');
  return { code: first.code, message: first.message };
}

describe('a carried spec, read from the earlier run (R74)', () => {
  it('is read with the lock\'s bytes at the new run\'s draft paths, each with its hash, and names the run, the lock record and the draft', async () => {
    const outcome = await readCarriedSpec(storeOf(), B, A);
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.problems));
    const { carried } = outcome;
    expect(carried.from).toBe(A);
    expect(carried.draft.attempt).toBe(1);
    expect(carried.lockSha256).toMatch(/^[0-9a-f]{64}$/);
    for (const [part, name] of [['spec', 'spec.md'], ['security', 'security.json'], ['runRequirements', 'run-requirements.json'], ['questions', 'questions.json']] as const) {
      const file = carried[part];
      expect(file.admitted.path).toBe(`.drafts/${B}/${name}`);
      expect(Buffer.from(file.bytes).toString()).toBe(PARTS[name]);
      expect(file.admitted.sha256).toBe(sha256(PARTS[name] ?? ''));
    }
    expect(carried.requirements.testDirectory).toBe('tests');
    expect(carried.derived).toEqual(DERIVED);
    const legacy = await readCarriedSpec(storeOf({ stackFacts: 'absent' }), B, A);
    if (!legacy.ok) throw new Error(JSON.stringify(legacy.problems));
    expect(legacy.carried.derived).toBeNull();
  });

  it('refuses each reason with a message naming the earlier run and the reason', async () => {
    const cases: ReadonlyArray<readonly [string, Vault, RunId, string, RegExp]> = [
      ['this run', storeOf(), A, 'same-run', /run run-a is this run/],
      ['a run the store does not hold', storeOf(), 'run-elsewhere' as RunId, 'unknown-run', /run run-elsewhere is not a run this Vault holds/],
      ['an admission record with no spec', storeOf({ admission: { run: { id: A } } }), A, 'unreadable', /admission record holds no run and spec/],
      ['a run that carried its spec', storeOf({ admission: { run: { id: A }, artifacts: { spec: { source: 'carried', from: 'run-z' } } } }), A, 'carried', /carried its spec from run run-z; name run run-z/],
      ['a supplied spec', storeOf({ admission: { run: { id: A }, artifacts: { spec: { source: 'supplied', files: [] } } } }), A, 'not-drafted', /supplied, not drafted: name those files with --spec/],
      ['a bug-fix run', storeOf({ template: 'bug-fix' }), A, 'bug-fix', /is a bug-fix run/],
      ['no lock', storeOf({ unlocked: true }), A, 'not-locked', /holds no approved spec/],
      ['a lock the policy approved', storeOf({ approval: { by: 'policy' } }), A, 'not-a-person', /approved by the policy, not by a person/],
      ['a lock record rewritten in the store', storeOf({ forgeLock: true }), A, 'not-the-lock', /lock record does not hash to the hash its run state names/],
      ['a file whose bytes were changed', storeOf({ forged: `.drafts/${A}/spec.md` }), A, 'not-the-lock', /the bytes of ".drafts\/run-a\/spec.md" do not hash to its entry/],
      ['a draft listing a file the lock does not', storeOf({ lockOmits: ['questions.json'] }), A, 'not-the-lock', /the draft record lists other files than the lock/],
      ['a lock naming one file twice in place of another', storeOf({ lockNames: ['spec.md', 'security.json', 'run-requirements.json', 'run-requirements.json'] }), A, 'not-the-lock', /the draft record lists other files than the lock/],
      ['files that do not hash to the draft\'s hash', storeOf({ digest: 'd'.repeat(64) }), A, 'not-the-lock', /the draft's files do not hash to the draft's hash/],
      ['a fifth file', storeOf({ files: { ...PARTS, 'mockup.html': '<p>x</p>' } }), A, 'not-a-spec-draft', /holds ".drafts\/run-a\/mockup.html", which a carried spec has no place for/],
      ['a missing part', storeOf({ files: { 'spec.md': PARTS['spec.md'] ?? '' } }), A, 'not-a-spec-draft', /holds no ".drafts\/run-a\/security.json"/],
      ['an empty spec', storeOf({ files: { ...PARTS, 'spec.md': ' \n' } }), A, 'not-a-spec-draft', /approved spec is empty/],
      ['a part that does not parse', storeOf({ files: { ...PARTS, 'run-requirements.json': '{}' } }), A, 'not-a-spec-draft', /approved draft: runRequirements/],
      ...([
        ['stack facts that are not an object', 'vitest'],
        ['stack facts missing a field', { framework: 'vitest', testCommand: null }],
        ['stack facts with a field of none', { ...DERIVED, extra: 1 }],
        ['an empty test command', { ...DERIVED, testCommand: [] }],
        ['a test command naming no program', { ...DERIVED, testCommand: ['', 'run'] }],
        ['a test command that is not text', { ...DERIVED, testCommand: ['npx', 1] }],
        ['an empty framework', { ...DERIVED, framework: '' }],
      ] as const).map(([what, facts]) => [what, storeOf({ stackFacts: facts }), A, 'not-the-lock', /stack facts are not a framework, a test command and a test directory/] as const),
    ];
    for (const [what, vault, from, code, message] of cases) {
      const runId = what === 'this run' ? A : B;
      const got = refusal(await readCarriedSpec(vault, runId, from), what);
      expect(got.code, what).toBe(code);
      expect(got.message, what).toMatch(message);
    }
  });

  it('checks in the spec\'s order: a run that fails several is refused for the first', async () => {
    // Each store fails every check from the one named on; the refusal is that one.
    const order: ReadonlyArray<readonly [Vault, RunId, string]> = [
      [storeOf({ admission: { run: { id: A }, artifacts: { spec: { source: 'carried', from: 'run-z' } } }, template: 'bug-fix', unlocked: true }), A, 'same-run'],
      [storeOf({ admission: { run: { id: A }, artifacts: { spec: { source: 'carried', from: 'run-z' } } }, template: 'bug-fix', unlocked: true }), A, 'carried'],
      [storeOf({ admission: { run: { id: A }, artifacts: { spec: { source: 'supplied', files: [] } }, template: 'bug-fix' }, unlocked: true }), A, 'not-drafted'],
      [storeOf({ template: 'bug-fix', unlocked: true }), A, 'bug-fix'],
      [storeOf({ unlocked: true }), A, 'not-locked'],
      [storeOf({ approval: { by: 'policy' }, forged: `.drafts/${A}/spec.md`, files: { ...PARTS, 'mockup.html': 'x' } }), A, 'not-a-person'],
      [storeOf({ forged: `.drafts/${A}/spec.md`, files: { ...PARTS, 'mockup.html': 'x' } }), A, 'not-the-lock'],
      [storeOf({ files: { ...PARTS, 'mockup.html': 'x' } }), A, 'not-a-spec-draft'],
    ];
    for (const [index, [vault, from, code]] of order.entries()) {
      const runId = index === 0 ? A : B;
      expect(refusal(await readCarriedSpec(vault, runId, from)).code, `step ${String(index + 1)}`).toBe(code);
    }
  });
});

describe('a carried spec over a base whose stack has moved (R74, check nine)', () => {
  it('names each derived fact that differs from the carried run requirements, and none where the base derives the same', async () => {
    const outcome = await readCarriedSpec(storeOf(), B, A);
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.problems));
    const same = DERIVED;
    expect(stackMovedProblems(same, outcome.carried)).toEqual([]);
    const moved = stackMovedProblems({ ...same, testDirectory: 'spec' }, outcome.carried);
    expect(moved).toEqual([{
      path: 'artifacts.spec.from',
      code: 'stack-moved',
      message: 'run run-a\'s approved run requirements hold testDirectory "tests", and the new base derives "spec": the repository has moved since the spec was approved, so draft it again',
    }]);
    const both = stackMovedProblems({ framework: 'jest', testCommand: ['npx', 'jest'], testDirectory: 'tests' }, outcome.carried);
    expect(both.map((p) => p.message.split(' ')[6])).toEqual(['testCommand', 'framework']);
    // A part the drafter laid out itself, over a base that derived nothing, holding the values a new base derives: the runtime would write other bytes, so every field it writes is named.
    const own = await readCarriedSpec(storeOf({ files: { ...PARTS, 'run-requirements.json': JSON.stringify(REQUIREMENTS) }, stackFacts: NO_STACK_FACTS }), B, A);
    if (!own.ok) throw new Error(JSON.stringify(own.problems));
    expect(stackMovedProblems(same, own.carried).map((p) => p.message.split(' ')[6])).toEqual(['testCommand', 'framework', 'testDirectory']);
    expect(stackMovedProblems(NO_STACK_FACTS, own.carried)).toEqual([]);
  });
});

describe('a carried spec over a base that derives no fact the earlier base derived (R138, check nine)', () => {
  const fieldsOf = (problems: ReadonlyArray<{ code: string; message: string }>, code: string): string[] =>
    problems.filter((p) => p.code === code).map((p) => /derived (\w+) /.exec(p.message)?.[1] ?? p.message);

  it('names each fact the earlier base derived and the new one does not, with what the earlier base derived', async () => {
    const outcome = await readCarriedSpec(storeOf(), B, A);
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.problems));
    const none = stackMovedProblems(NO_STACK_FACTS, outcome.carried);
    expect(none.every((p) => p.code === 'stack-moved' && p.path === 'artifacts.spec.from')).toBe(true);
    expect(fieldsOf(none, 'stack-moved')).toEqual(['testCommand', 'framework', 'testDirectory']);
    const noSuite = stackMovedProblems({ ...DERIVED, testDirectory: null }, outcome.carried);
    expect(noSuite).toEqual([{
      path: 'artifacts.spec.from',
      code: 'stack-moved',
      message: 'run run-a\'s base derived testDirectory "tests", and the new base derives none: the repository has moved since the spec was approved, so draft it again',
    }]);
  });

  it('admits a fact neither base derives, and one only the new base derives that the part already holds', async () => {
    const some = await readCarriedSpec(storeOf({ stackFacts: { ...DERIVED, testDirectory: null } }), B, A);
    if (!some.ok) throw new Error(JSON.stringify(some.problems));
    expect(stackMovedProblems({ ...DERIVED, testDirectory: null }, some.carried)).toEqual([]);
    expect(stackMovedProblems(DERIVED, some.carried)).toEqual([]);
  });

  it('admits a record stored before R138 only over a base that derives all three facts, and refuses it otherwise with its own reason', async () => {
    const legacy = await readCarriedSpec(storeOf({ stackFacts: 'absent' }), B, A);
    if (!legacy.ok) throw new Error(JSON.stringify(legacy.problems));
    expect(stackMovedProblems(DERIVED, legacy.carried)).toEqual([]);
    // R74's comparison still reads every field the new base derives.
    expect(fieldsOf(stackMovedProblems({ ...DERIVED, testDirectory: 'spec' }, legacy.carried), 'stack-moved')).toHaveLength(1);
    for (const facts of [NO_STACK_FACTS, { ...DERIVED, testDirectory: null }]) {
      const got = stackMovedProblems(facts, legacy.carried);
      expect(got.map((p) => p.code)).toEqual(['stack-unrecorded']);
      expect(got[0]?.message).toMatch(/^run run-a's draft record does not hold what its base derived, .* the new base derives no .*testDirectory/);
    }
  });
});

describe('a request naming an earlier run (R74)', () => {
  it('names it as { from: <run id> } and nothing beside it, and names no spec parts with it', () => {
    const base = { workspace: '/w', baseCommit: 'a'.repeat(40), level: 1, artifacts: { tests: ['t.test.ts'], manifest: 'verify.json', graph: 'graph.json' } };
    const codes = (spec: unknown, extra: Record<string, unknown> = {}): string[] =>
      requestProblems({ ...base, artifacts: { ...base.artifacts, spec, ...extra } } as never).filter((p) => p.path.startsWith('artifacts.spec')).map((p) => `${p.path} ${p.code}`);
    expect(codes({ from: 'run-a' })).toEqual([]);
    for (const bad of [{ from: 'run a' }, { from: 7 }, { from: 'run-a', also: 1 }, {}]) expect(codes(bad), JSON.stringify(bad)).toEqual(['artifacts.spec not-a-run']);
    expect(codes({ from: 'run-a' }, { specParts: { security: 's.json' } })).toEqual(['artifacts.specParts.security not-applicable']);
  });
});
