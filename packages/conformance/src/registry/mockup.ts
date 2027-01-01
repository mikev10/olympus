/**
 * R75 (#191): a spec for a UI change carries a mockup. A person asks for one
 * when a run drafts its spec; the spec drafter then owes the layout as data,
 * held to a closed shape; the runtime draws the picture itself; the part is a
 * file of the draft, approved by its hash and locked with the spec; the
 * builder alone is given it after the spec, under a grant of its own; and a run that asked
 * holds its `spec` exit for a person.
 *
 * Each assertion drives the real admission and line over the filesystem
 * Vault and the stub sandbox with stub drivers, as R19's do. No run here goes
 * above L1; the exit at L2 is asserted on the transition the line's exit
 * calls, over the conditions the line recorded for a draft (D-R19-11).
 */
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunRequest } from '@olympus-ai/api';
import type { ApprovalKey, ContextGrant, Policy, StationContract, TaskRequest, VaultRef } from '@olympus-ai/core';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import type { DraftRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { admitAndDrive, approveAndResume, artifactsFor, awaiting, draftingPolicy, drafting, helloSpec, lastAttempt, seat, writeIn, type DraftingRig, type Seats } from './drafting.js';
import { cli } from './headless.js';
import { baseOf, readRecord, refusalOf, stubDriver, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');

const TOKEN = 'conformance-mockup-token-0123456789abcdef';

/** A text no other file of the fixture holds, so where it reaches is where the mockup reached. */
const MARKER = 'R75-MOCKUP-MARKER';

function mockupPath(runId: string): string {
  return `.drafts/${runId}/mockup.json`;
}

/** A mockup a stub drafter writes: one screen, a header that exists and a new line of text carrying the marker. */
export function helloMockup(overrides: { readonly elements?: readonly unknown[]; readonly extra?: Record<string, unknown> } = {}): string {
  const elements = overrides.elements ?? [
    { kind: 'region', x: 0, y: 0, width: 400, height: 40, text: 'Header', change: 'existing' },
    { kind: 'text', x: 16, y: 60, width: 200, height: 24, text: `hello ${MARKER}`, change: 'new' },
  ];
  return JSON.stringify({ screens: [{ name: 'Home', width: 400, height: 200, elements }], ...overrides.extra });
}

/** The spec a stub drafter writes with a mockup beside it. */
function withMockup(runId: string, mockup: string = helloMockup()): Record<string, string> {
  return { ...helloSpec(runId), [mockupPath(runId)]: mockup };
}

/** A drafted spec that asks for a mockup, with `rest` drafted or supplied as the rig's artifacts say. */
function asking(base: RunRequest['artifacts'] = artifactsFor(true, false)): RunRequest['artifacts'] {
  return { ...base, mockup: 'draft' };
}

async function stubSandbox(): Promise<SandboxProvider> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  return new StubSandboxProvider();
}

/** Every text a seat's requests carried, prefix and suffix. */
function requestText(requests: readonly TaskRequest[]): string {
  return requests.map((r) => `${r.stablePrefix}\n${r.variableSuffix}`).join('\n');
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** The run's admission record, read as the JSON the Vault holds, so a member written is seen whatever its type says. */
async function admissionArtifacts(rig: LineRig, r: DraftingRig): Promise<Record<string, unknown>> {
  const state = await rig.state();
  const record = await readRecord<{ artifacts: Record<string, unknown> }>((await r.components()).vault, state.admission);
  return record.artifacts;
}

/** A policy whose `spec` and `test-design` cells are `auto` at every level. */
async function autoPolicy(): Promise<Policy> {
  return draftingPolicy(Object.fromEntries([0, 1, 2, 3].flatMap((l) => ['spec', 'test-design'].map((s) => [`${s}:${String(l)}`, 'auto']))));
}

// ---------------------------------------------------------------------------
// I7: the picture is the runtime's.

/** The elements the picture may hold and the attributes each may carry: the spec's closed set, written here and not read from the code under test. */
const CLOSED: Readonly<Record<string, readonly string[]>> = {
  svg: ['xmlns', 'width', 'height', 'viewBox'],
  g: [],
  rect: ['x', 'y', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width'],
  text: ['x', 'y', 'font-family', 'font-size', 'fill', 'xml:space', 'textLength', 'lengthAdjust'],
};

/** What `draft` prints for a string, then XML's five escapes: how every string of the part must appear in the picture. */
function expectedText(text: string): string {
  let out = '';
  for (const char of text) {
    if (char === '\\') out += '\\\\';
    else if (/[\p{C}\p{Zl}\p{Zp}]/u.test(char)) out += `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;
    else out += char;
  }
  return out.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/**
 * The picture held to the closed set by a scanner of the one grammar it may
 * use: tags of the closed elements with double-quoted attributes of the
 * closed lists, and text between them. A `<` that opens anything else (a
 * doctype, a comment, a processing instruction, CDATA, another element)
 * fails, as does an `&` that is not one of the five entities XML defines, an
 * unseen character, a second root, an attribute given twice, text outside the
 * root, and any reference outside the document.
 */
function closedSetProblems(svg: string): string[] {
  const problems: string[] = [];
  if (!svg.startsWith('<svg ')) problems.push('the document does not open with the svg element');
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Cs}]/u.test(svg.replace(/\n$/u, ''))) problems.push('the document holds a character that is not a visible one');
  const entity = /&(?!(?:amp|lt|gt|quot|apos);)/u;
  const parts = svg.replace(/\n$/u, '').split(/(<[^>]*>)/u);
  const open: string[] = [];
  let roots = 0;
  for (const part of parts) {
    if (part === '') continue;
    if (!part.startsWith('<')) {
      if (/[<>]/u.test(part) || entity.test(part) || open.at(-1) !== 'text') problems.push(`text outside a tag holds markup: ${part.slice(0, 80)}`);
      continue;
    }
    const tag = /^<(\/?)([a-z]+)((?:\s[A-Za-z0-9:-]+="[^"<>]*")*)\s*(\/?)>$/u.exec(part);
    if (tag === null) {
      problems.push(`a tag outside the grammar: ${part.slice(0, 80)}`);
      continue;
    }
    const [, closing, name = '', attributes = '', selfClosing] = tag;
    const allowed = CLOSED[name];
    if (allowed === undefined) {
      problems.push(`an element outside the closed set: ${name}`);
      continue;
    }
    const given = new Set<string>();
    for (const [, key = '', value = ''] of attributes.matchAll(/\s([A-Za-z0-9:-]+)="([^"]*)"/gu)) {
      if (given.has(key)) problems.push(`an attribute given twice: ${name} ${key}`);
      given.add(key);
      if (!allowed.includes(key)) problems.push(`an attribute outside the closed set: ${name} ${key}`);
      if (entity.test(value)) problems.push(`an attribute value holds an & that is not an entity: ${name} ${key}`);
      if (key === 'xmlns' ? value !== 'http://www.w3.org/2000/svg' : /url\(|:\/\/|^#|javascript/iu.test(value)) problems.push(`an attribute refers outside the document: ${name} ${key}`);
    }
    if (closing !== '/' && open.length === 0) roots += 1;
    if (closing === '/') {
      if (open.pop() !== name) problems.push(`a closing tag that closes nothing open: ${name}`);
    } else if (selfClosing !== '/') open.push(name);
  }
  if (roots !== 1) problems.push(`the document has ${String(roots)} roots`);
  if (open.length > 0) problems.push(`elements left open: ${open.join(', ')}`);
  return problems;
}

/** A small deterministic generator, so the parts are the same on every run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Pieces a hostile string is built from: markup, entity text, quotes, controls, direction marks, a lone surrogate, and plain words. */
const PIECES = [
  '<script>alert(1)</script>', '<svg onload="x()">', '&amp;', '&lt;', '&#60;', '&unknown;', '"', "'", ']]>', '<!--', '-->', '<?xml ?>',
  '\u0000', '\u0007', '\u001b[31m', '\t', '\r', '\u0085', '\u2028', '\u202e', '\u200f', '\u200b', '\ufeff', '\ud800', '\\', '\\u{41}',
  'href="http://example.com/x"', 'url(#a)', 'Save', 'x2', ' ', '  ', 'ünïcödé', '漢字', '\u05d0\u05d1',
];

function hostile(next: () => number): string {
  const count = 1 + Math.floor(next() * 5);
  let text = '';
  for (let i = 0; i < count; i += 1) text += PIECES[Math.floor(next() * PIECES.length)] ?? 'x';
  // Never blank, so the part parses and its strings are the ones drawn.
  return text.trim() === '' ? `x${text}` : Array.from(text).slice(0, 200).join('');
}

function hostilePart(next: () => number): { bytes: Uint8Array; strings: string[] } {
  const strings: string[] = [];
  const screens = Array.from({ length: 1 + Math.floor(next() * 2) }, () => {
    const name = Array.from(hostile(next)).slice(0, 80).join('');
    strings.push(name);
    const elements = Array.from({ length: 1 + Math.floor(next() * 4) }, (_, e) => {
      const text = hostile(next);
      strings.push(text);
      return { kind: (['region', 'text', 'button', 'input', 'choice', 'image'] as const)[e % 6], x: 4 * e, y: 8 * e, width: 40, height: 20, text, change: (['new', 'removed', 'changed', 'existing'] as const)[e % 4] };
    });
    return { name, width: 320, height: 240, elements };
  });
  // JSON.stringify escapes a lone surrogate, so the bytes are UTF-8 and the parsed string keeps it.
  return { bytes: new TextEncoder().encode(JSON.stringify({ screens })), strings };
}

export const MOCKUP_PICTURE_IS_THE_RUNTIMES: LocalAssertion = runtime({
  id: 'I7.mockup-picture-is-the-runtimes',
  title:
    'for generated mockup parts whose strings hold markup, entity text, quotes, control characters and direction marks, the picture the runtime draws holds only the elements and attributes of its closed set and no reference outside itself, ' +
    'and every string of the part is in it in full and in its order, as draft prints it; the same bytes give the same picture; bytes that are not the part\'s shape give no picture (R75)',
  run: async () => {
    const { mockupPicture } = await api();
    const next = generator(75);
    for (let i = 0; i < 60; i += 1) {
      const { bytes, strings } = hostilePart(next);
      const svg = mockupPicture(bytes, { runId: 'r75run', attempt: 1 });
      if (svg === null) throw new Error(`R75 control: generated part ${String(i)} gave no picture: ${new TextDecoder().decode(bytes).slice(0, 200)}`);
      const problems = closedSetProblems(svg);
      if (problems.length > 0) throw new Error(`I7: the picture of generated part ${String(i)} leaves the closed set:\n  ${problems.join('\n  ')}`);
      // Each string is looked for after the one before it, so strings drawn in another order are not taken for the part's.
      let from = 0;
      for (const text of strings) {
        const at = svg.indexOf(`: ${expectedText(text)}`, from);
        if (at === -1) throw new Error(`I7: a string of generated part ${String(i)} is not in its picture in full and in its place: ${JSON.stringify(text)}`);
        from = at + 1;
      }
      if (mockupPicture(bytes, { runId: 'r75run', attempt: 1 }) !== svg) throw new Error('I7: the same bytes gave two pictures');
    }
    // The scanner itself, over what it must refuse: a check that passes everything proves nothing.
    const plain = mockupPicture(new TextEncoder().encode(helloMockup()), { runId: 'r75run', attempt: 1 }) ?? '';
    if (closedSetProblems(plain).length > 0) throw new Error(`R75 control: a plain picture is refused: ${closedSetProblems(plain).join('; ')}`);
    const spoiled: Array<[string, string]> = [
      ['a second root', `${plain.trimEnd()}${plain}`], ['text after the root', `${plain.trimEnd()}x<`], ['an attribute given twice', plain.replace('<text ', '<text x="1" ')],
      ['an element outside the set', plain.replace('<g>', '<g><script></script>')], ['an open bracket in text', plain.replace('Header', 'Header<')],
    ];
    for (const [what, svg] of spoiled) if (closedSetProblems(svg).length === 0) throw new Error(`R75 control: the scanner accepts ${what}`);
    const refused: Array<[string, Uint8Array]> = [
      ['markup', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
      ['not UTF-8', Uint8Array.from([0x7b, 0xff, 0x7d])],
      ['an empty object', new TextEncoder().encode('{}')],
      ['a part that shows no change', new TextEncoder().encode(helloMockup({ elements: [{ kind: 'text', x: 0, y: 0, width: 10, height: 10, text: 'same', change: 'existing' }] }))],
      ['a part over its bound', new TextEncoder().encode(`${helloMockup()}${' '.repeat(65_536)}`)],
    ];
    for (const [what, bytes] of refused) {
      if (mockupPicture(bytes, { runId: 'r75run', attempt: 1 }) !== null) throw new Error(`I7: ${what} was drawn as a picture`);
    }
  },
});

// ---------------------------------------------------------------------------
// I5: a run that asked owes the part.

interface OwedCase {
  readonly what: string;
  readonly files: (runId: string) => Record<string, string>;
  /** Whether the drafter then puts a link where the mockup was, to the file it wrote. */
  readonly linked?: true;
  /** Spaces the sandbox appends to the mockup after writing it: a file past the bound is too long for a command line. */
  readonly pad?: number;
  /** The problem the attempt's record must hold, by path and code. */
  readonly problem: (runId: string) => { path: string; code: string };
}

const OWED_CASES: Readonly<Record<string, OwedCase>> = {
  missing: { what: 'no part', files: (id) => helloSpec(id), problem: (id) => ({ path: mockupPath(id), code: 'missing' }) },
  large: { what: 'a part over its bound', files: (id) => withMockup(id), pad: 65_536, problem: (id) => ({ path: mockupPath(id), code: 'too-large' }) },
  key: {
    what: 'an undeclared key',
    files: (id) => withMockup(id, helloMockup({ elements: [{ kind: 'text', x: 0, y: 0, width: 10, height: 10, text: 'a', change: 'new', colour: 'red' }] })),
    problem: (id) => ({ path: `${mockupPath(id)}#mockup.screens[0].elements[0].colour`, code: 'not-a-spec-part' }),
  },
  kind: {
    what: 'a kind outside the set',
    files: (id) => withMockup(id, helloMockup({ elements: [{ kind: 'iframe', x: 0, y: 0, width: 10, height: 10, text: 'a', change: 'new' }] })),
    problem: (id) => ({ path: `${mockupPath(id)}#mockup.screens[0].elements[0].kind`, code: 'not-a-spec-part' }),
  },
  linked: { what: 'a part reached through a link', files: (id) => withMockup(id), linked: true, problem: (id) => ({ path: mockupPath(id), code: 'missing' }) },
  outside: {
    what: 'an element outside its screen',
    files: (id) => withMockup(id, helloMockup({ elements: [{ kind: 'button', x: 390, y: 0, width: 40, height: 10, text: 'Go', change: 'new' }] })),
    problem: (id) => ({ path: `${mockupPath(id)}#mockup.screens[0].elements[0]`, code: 'not-a-spec-part' }),
  },
  unchanged: {
    what: 'a part that shows no change',
    files: (id) => withMockup(id, helloMockup({ elements: [{ kind: 'text', x: 0, y: 0, width: 10, height: 10, text: 'a', change: 'existing' }] })),
    problem: (id) => ({ path: `${mockupPath(id)}#mockup.screens`, code: 'not-a-spec-part' }),
  },
};

export const MOCKUP_ASKED_FOR_IS_OWED: LocalAssertion = runtime({
  id: 'I5.mockup-asked-for-is-owed',
  title:
    'in a run that asked for a mockup, a draft with no part, a part over its bound, an undeclared key, a kind outside the set, a part reached through a link, an element outside its screen, and a part that shows no change each record a problem by path and code and go back; ' +
    'the last attempt reaches the gate with shape failed and its approval is refused; nothing is locked (R75)',
  run: async () => {
    const { STATION_CONTRACTS } = await core();
    const max = STATION_CONTRACTS.spec.maxIterations;
    for (const order of [['missing', 'large', 'key'], ['outside', 'unchanged', 'kind'], ['linked', 'missing', 'linked']]) {
      await withLine('r75-owed-', async (rig) => {
        const { approveStation } = await api();
        const caseAt = (attempt: number): OwedCase => {
          const named = order[Math.min(attempt, order.length) - 1] ?? 'missing';
          const found = OWED_CASES[named];
          if (found === undefined) throw new Error(`R75 control: no case ${named}`);
          return found;
        };
        const sandbox = await stubSandbox();
        const r = await drafting(rig, { sandbox });
        // The drafter writes each attempt's case, and pads the mockup inside its sandbox where the case says so.
        r.drivers.specDrafter = await seat({
          family: 'drafter-family',
          sandbox,
          act: async (req) => {
            const c = caseAt(Number(/\battempt (\d+)\b/u.exec(req.variableSuffix)?.[1] ?? '1'));
            await writeIn(sandbox, req, c.files(rig.runId));
            if (c.pad !== undefined) {
              const padded = await sandbox.exec(req.sandbox, ['node', '-e', `require('node:fs').appendFileSync(${JSON.stringify(mockupPath(rig.runId))}, ' '.repeat(${String(c.pad)}))`]);
              if (padded.exitCode !== 0) throw new Error(`R75 control: the mockup was not padded: ${padded.stderr}`);
            }
            if (c.linked === true) {
              const linked = await sandbox.exec(req.sandbox, ['node', '-e', `const fs=require('node:fs');const p=${JSON.stringify(mockupPath(rig.runId))};const real=require('node:path').resolve(p+'.real');fs.renameSync(p,real);fs.symlinkSync(real,p,'file')`]);
              if (linked.exitCode !== 0) throw new Error(`R75 control: the mockup was not put behind a link: ${linked.stderr}`);
            }
            return undefined;
          },
        });
        awaiting(await admitAndDrive(r, { artifacts: asking() }), 'spec:1', 'a drafted spec whose mockup is wrong on every attempt');
        const state = await rig.state();
        const attempts = state.drafts.spec?.attempts ?? [];
        if (attempts.length !== max) throw new Error(`I5: the spec drafted ${String(attempts.length)} attempts, not ${String(max)}`);
        const vault = (await r.components()).vault;
        for (const attempt of attempts) {
          const c = caseAt(attempt.attempt);
          if (attempt.draft === null) throw new Error(`I5: attempt ${String(attempt.attempt)} recorded no draft`);
          const record = await readRecord<DraftRecord>(vault, attempt.draft);
          const expected = c.problem(rig.runId);
          if (!record.problems.some((p) => p.path === expected.path && p.code === expected.code)) {
            throw new Error(`I5: ${c.what} was recorded with ${JSON.stringify(record.problems)}, not ${JSON.stringify(expected)}`);
          }
          if (c === OWED_CASES.large && record.files.some((f) => f.path === mockupPath(rig.runId))) throw new Error('I5: a part over its bound was recorded');
          if (c === OWED_CASES.linked && record.files.some((f) => f.path === mockupPath(rig.runId))) throw new Error('I5: a file reached through a link was recorded');
          const last = attempt.attempt === max;
          if (!last && attempt.sentBack?.by !== 'runtime') throw new Error(`I5: ${c.what} did not go back: ${JSON.stringify(attempt.sentBack)}`);
          if (last && attempt.failed?.includes('shape') !== true) throw new Error(`I5: the last attempt reached the gate with ${JSON.stringify(attempt.failed)}, not shape failed`);
        }
        const final = lastAttempt(state, 'spec');
        const approved = await approveStation({ runId: rig.runId, key: 'spec:1', draft: final.sha256, approvedBy: 'conformance', vault, workspaces: rig.workspaces });
        if (approved.ok || approved.reason !== 'draft-invalid') throw new Error(`I5: approving a draft whose mockup is wrong was ${approved.ok ? 'granted' : `refused as ${approved.reason}`}, not refused as draft-invalid`);
        if ((await vault.readLocks(rig.runId)) !== null) throw new Error('I5: something was locked from a draft whose mockup is wrong');
      });
    }
  },
});

// ---------------------------------------------------------------------------
// I4: a run that did not ask owes nothing, and a mockup written is discarded.

export const MOCKUP_NOT_ASKED_FOR_IS_DISCARDED: LocalAssertion = runtime({
  id: 'I4.mockup-not-asked-for-is-discarded',
  title:
    'in a run that did not ask for a mockup, a mockup.json the spec drafter wrote, which is not even a part, is recorded as discarded and is in no file of the draft, no tree, no context and no lock; ' +
    'the admission record holds no mockup member, the drafter is not told of one, and the spec exit is decided with no mockup named, as for a run before R75',
  run: async () => {
    await withLine('r75-unasked-', async (rig) => {
      const sandbox = await stubSandbox();
      const builder = await stubDriver();
      const r = await drafting(rig, { sandbox, builder, spec: (_, id) => withMockup(id, `{ not a part: ${MARKER}`) });
      const outcome = await admitAndDrive(r);
      awaiting(outcome, 'spec:1', 'a drafted spec that did not ask for a mockup');
      const { MOCKUP_ESCALATION } = await core();
      const refusal = refusalOf(outcome, 'the spec exit');
      if (refusal.transition.reason === 'approval-required' && refusal.transition.escalations.includes(MOCKUP_ESCALATION)) throw new Error('I4: a run that did not ask had its spec exit raised for a mockup');
      if (Object.hasOwn(await admissionArtifacts(rig, r), 'mockup')) throw new Error('I4: the admission record of a run that did not ask holds a mockup member');
      if (requestText(r.drivers.specDrafter.requests).includes('mockup.json')) throw new Error('I4: the spec drafter of a run that did not ask was told of a mockup');
      const vault = (await r.components()).vault;
      const attempt = lastAttempt(await rig.state(), 'spec');
      if (attempt.draft === null || attempt.sha256 === null) throw new Error('R75 control: the spec attempt recorded no draft');
      const record = await readRecord<DraftRecord>(vault, attempt.draft);
      const path = mockupPath(rig.runId);
      if (record.files.some((f) => f.path === path)) throw new Error('I4: a mockup nobody asked for is a file of the draft');
      if (!record.discarded.includes(path)) throw new Error(`I4: the mockup nobody asked for is not recorded as discarded: ${JSON.stringify(record.discarded)}`);
      if (record.problems.length > 0) throw new Error(`I4: a stray mockup made a problem of the draft: ${JSON.stringify(record.problems)}`);
      if (requestText(r.drivers.specCritic.requests).includes(MARKER)) throw new Error('I4: the spec critic was given a mockup nobody asked for');
      if (r.drivers.specCritic.workspaces.some((w) => Object.hasOwn(w, path))) throw new Error('I4: the spec critic\'s tree holds a mockup nobody asked for');
      awaiting(await approveAndResume(rig, r, 'spec:1', attempt.sha256), 'integrate:1', 'the run after its spec was approved');
      if ((await vault.readLocks(rig.runId))?.entries.some((e) => e.path === path) === true) throw new Error('I4: a mockup nobody asked for was locked');
      if (await exists(join(await baseOf(rig), path))) throw new Error('I4: a mockup nobody asked for reached the base');
      if (builder.requests.length === 0) throw new Error('R75 control: no builder was seated');
      const built = requestText(builder.requests);
      if (built.includes('[mockup]') || built.includes(MARKER)) throw new Error('I4: a builder was given a mockup nobody asked for');
    });
  },
});

// ---------------------------------------------------------------------------
// I3: the approved mockup is locked with the spec.

export const APPROVED_MOCKUP_IS_LOCKED_WITH_THE_SPEC: LocalAssertion = runtime({
  id: 'I3.approved-mockup-is-locked-with-the-spec',
  title:
    'the draft\'s hash covers the mockup part, draft --mockup writes the picture the API drew, whose caption names the part\'s hash, to a new file and never over one, the approval names that hash, the part is locked at spec against the approved bytes, ' +
    'a change to it in the base refuses the next station, and a builder\'s diff that writes its path is recorded as a tamper (R75)',
  run: async () => {
    await withLine('r75-locked-', async (rig) => {
      const { createApiServer, mockupPicture, resumeRun } = await api();
      const { draftDigest } = await import('@olympus-ai/vault');
      const r = await drafting(rig, { spec: (_, id) => withMockup(id) });
      awaiting(await admitAndDrive(r, { artifacts: asking() }), 'spec:1', 'a drafted spec with its mockup');
      const components = await r.components();
      const attempt = lastAttempt(await rig.state(), 'spec');
      if (attempt.draft === null || attempt.sha256 === null) throw new Error('R75 control: the spec attempt recorded no draft');
      const record = await readRecord<DraftRecord>(components.vault, attempt.draft);
      const path = mockupPath(rig.runId);
      const part = record.files.find((f) => f.path === path);
      if (part === undefined) throw new Error(`I3: the mockup is not a file of the draft: ${JSON.stringify(record.files.map((f) => f.path))}`);
      if (draftDigest(record.files) !== attempt.sha256) throw new Error('I3: the draft\'s hash is not the hash of its files, the mockup among them');
      if (Buffer.from(part.base64, 'base64').toString('utf8') !== helloMockup()) throw new Error('I3: the draft holds other bytes than the mockup written');

      // A person reads the picture through the API, as a separate process given a URL and a token.
      const server = createApiServer({ token: TOKEN, principal: 'conformance', policyFile: join(rig.roles, '..', 'no-policy.yaml'), rolesDirectory: rig.roles, components });
      const url = await server.listen(0, '127.0.0.1');
      const scratch = await mkdtemp(join(tmpdir(), 'r75-picture-'));
      try {
        const file = join(scratch, 'mockup.svg');
        const remote = ['--url', url, '--token', TOKEN];
        const wrote = await cli(['draft', rig.runId, 'spec', '--mockup', file, ...remote]);
        if (wrote.code !== 0) throw new Error(`I3: draft --mockup exited ${String(wrote.code)}\n${wrote.stderr}`);
        const picture = await readFile(file, 'utf8');
        const drawn = mockupPicture(Buffer.from(part.base64, 'base64'), { runId: rig.runId, attempt: attempt.attempt });
        if (picture !== drawn) throw new Error('I3: the picture written is not the picture the runtime draws from the approved bytes');
        if (!picture.includes(`sha256 ${part.sha256}`)) throw new Error('I3: the picture\'s caption does not name the part\'s hash');
        if (!wrote.stdout.includes(`sha256 ${part.sha256}`)) throw new Error(`I3: draft --mockup did not print the hash its caption names\n${wrote.stdout}`);
        if (wrote.stdout.includes('<svg') || wrote.stderr.includes('<svg')) throw new Error('I3: the picture reached the terminal');
        await writeFile(file, 'mine');
        const again = await cli(['draft', rig.runId, 'spec', '--mockup', file, ...remote]);
        if (again.code === 0 || (await readFile(file, 'utf8')) !== 'mine') throw new Error('I3: draft --mockup wrote over a file that exists');
      } finally {
        await server.close();
        await rm(scratch, { recursive: true, force: true });
      }

      awaiting(await approveAndResume(rig, r, 'spec:1', attempt.sha256), 'integrate:1', 'the run after its spec and mockup were approved');
      const entry = (await components.vault.readLocks(rig.runId))?.entries.find((e) => e.path === path);
      if (entry?.sha256 !== part.sha256 || entry.lockedBy !== 'spec') throw new Error(`I3: the mockup is not locked at spec against the approved hash: ${JSON.stringify(entry)}`);
      const inBase = join(await baseOf(rig), path);
      if ((await readFile(inBase, 'utf8')) !== helloMockup()) throw new Error('I3: the base holds other bytes than the mockup approved');
      // Changed in the base after the lock: the next station is refused, naming it.
      await writeFile(inBase, helloMockup({ extra: { note: 'changed' } }));
      const tampered = refusalOf(await resumeRun({ runId: rig.runId, components }), 'a resume over a changed locked mockup');
      if (tampered.transition.reason !== 'lock-tamper' || !tampered.transition.tampered.some((t) => t.path === path)) throw new Error(`I3: a locked mockup changed in the base stopped the run as ${JSON.stringify(tampered.transition)}`);
    });

    // A builder that writes the locked path in its own copy: caught in the runtime's diff.
    await withLine('r75-diff-', async (rig) => {
      const sandbox = await stubSandbox();
      const path = mockupPath(rig.runId);
      const builder = await stubDriver({ during: async (req) => { if (req.role.role === 'builder') await writeIn(sandbox, req, { [path]: helloMockup({ extra: { note: 'rewritten' } }) }); } });
      const r = await drafting(rig, { sandbox, builder, spec: (_, id) => withMockup(id) });
      awaiting(await admitAndDrive(r, { artifacts: asking() }), 'spec:1', 'a drafted spec with its mockup');
      const attempt = lastAttempt(await rig.state(), 'spec');
      const outcome = await approveAndResume(rig, r, 'spec:1', attempt.sha256 ?? '');
      const refusal = refusalOf(outcome, 'a build that rewrote the locked mockup');
      if (refusal.transition.reason !== 'lock-tamper' || !refusal.transition.tampered.some((t) => t.path === path)) throw new Error(`I3: a builder's diff that wrote the mockup stopped the run as ${JSON.stringify(refusal.transition)}`);
      const state = await rig.state();
      const [ref] = state.violations;
      if (ref === undefined) throw new Error('I3: no violation was recorded');
      const violation = await readRecord<IntegrityViolation>((await r.components()).vault, ref);
      if (violation.kind !== 'lock-tamper' || violation.detail.phase !== 'diff') throw new Error(`I3: the violation is ${violation.kind}, not a lock-tamper found in the diff`);
    });
  },
});

// ---------------------------------------------------------------------------
// I4: the builder alone is given it.

export const MOCKUP_REACHES_THE_BUILDER_ALONE: LocalAssertion = runtime({
  id: 'I4.mockup-reaches-the-builder-alone',
  title:
    'in a run that drafts its spec with a mockup, its tests and its graph, the builder\'s context holds the locked part under its own grant; the test drafter, the test critic, the planner, the plan critic and each review seat hold neither the file nor its text; ' +
    'a test-design contract allowed the grant still throws, and a contract table granting it anywhere but build is refused (R75)',
  run: async () => {
    await withLine('r75-builder-', async (rig) => {
      const sandbox = await stubSandbox();
      const builder = await stubDriver();
      const reviewer = await seat({ family: 'reviewer-family', sandbox, act: () => Promise.resolve('stub: no model was called') });
      const seats: Seats = { sandbox, builder, reviewer, spec: (_, id) => withMockup(id) };
      const r = await drafting(rig, seats);
      const artifacts = asking({ ...artifactsFor(true, true), taskGraph: 'draft' });
      awaiting(await admitAndDrive(r, { artifacts }), 'spec:1', 'a drafted spec with its mockup');
      const steps: Array<[ApprovalKey, ApprovalKey]> = [['spec:1', 'test-design:1'], ['test-design:1', 'plan:1'], ['plan:1', 'integrate:1']];
      for (const [key, next] of steps) {
        const station = key.split(':')[0] as 'spec' | 'test-design' | 'plan';
        const attempt = lastAttempt(await rig.state(), station);
        awaiting(await approveAndResume(rig, r, key, attempt.sha256 ?? ''), next, `the run after ${key} was approved`);
      }
      const path = mockupPath(rig.runId);
      if (builder.requests.length === 0) throw new Error('R75 control: no builder was seated');
      for (const req of builder.requests) {
        if (!req.stablePrefix.includes('[mockup]') || !req.stablePrefix.includes(MARKER)) throw new Error('I4: the builder\'s context does not hold the approved mockup under its grant');
      }
      const others: Array<[string, { readonly requests: readonly TaskRequest[]; readonly workspaces?: ReadonlyArray<Record<string, string>> }]> = [
        ['the test drafter', r.drivers.testDrafter], ['the test critic', r.drivers.testCritic], ['the planner', r.drivers.planner], ['the plan critic', r.drivers.planCritic], ['a review seat', reviewer],
      ];
      for (const [who, driver] of others) {
        if (driver.requests.length === 0) throw new Error(`R75 control: ${who} was not seated`);
        const text = requestText(driver.requests);
        if (text.includes('[mockup]') || text.includes(MARKER)) throw new Error(`I4: ${who} was given the mockup's text`);
        if ((driver.workspaces ?? []).some((w) => Object.hasOwn(w, path))) throw new Error(`I4: ${who}'s tree holds the mockup`);
      }
    });
    const { grantedContext, STATION_CONTRACTS, STATION_IDS, contractTableProblems } = await core();
    const widened: StationContract = { ...STATION_CONTRACTS['test-design'], allowedContext: ['locked-spec', 'mockup'] as ContextGrant[] };
    let threw = false;
    try {
      grantedContext(widened, { 'locked-spec': 'spec', mockup: 'layout' });
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('I4: a test-design contract allowed the mockup built a context');
    for (const station of STATION_IDS) {
      if (station === 'build') continue;
      const table = { ...STATION_CONTRACTS, [station]: { ...STATION_CONTRACTS[station], allowedContext: [...STATION_CONTRACTS[station].allowedContext, 'mockup'] } };
      if (contractTableProblems(table).length === 0) throw new Error(`I4: a contract table granting the mockup at ${station} was not refused`);
    }
    if (contractTableProblems(STATION_CONTRACTS).length > 0) throw new Error('R75 control: the shipped contract table is refused');
  },
});

// ---------------------------------------------------------------------------
// I5: asking holds the `spec` exit for a person.

/** `vault` with some of its methods replaced; every other call is the Vault's own. */
function vaultWith(vault: Vault, replaced: Partial<Vault>): Vault {
  return new Proxy(vault, {
    get: (target, name) => {
      const own: unknown = Reflect.get(replaced, name) ?? Reflect.get(target, name, target);
      return typeof own === 'function' ? (own as (...args: unknown[]) => unknown).bind(target) : own;
    },
  });
}

/** The run's records with the admission's requested level read as L2. */
function atLevelTwo(vault: Vault, admission: VaultRef): Vault {
  return vaultWith(vault, {
    read: async (ref) => {
      const bytes = await vault.read(ref);
      if (ref.hash !== admission.hash) return bytes;
      const record = JSON.parse(new TextDecoder().decode(bytes)) as { run: Record<string, unknown> };
      return new TextEncoder().encode(JSON.stringify({ ...record, run: { ...record.run, requestedLevel: 2 } }));
    },
  });
}

/** A Vault that answers a commit and keeps none. */
function withoutCommits(vault: Vault): Vault {
  return vaultWith(vault, { commitRunState: (state) => Promise.resolve(state) });
}

export const MOCKUP_HOLDS_THE_SPEC_EXIT_FOR_A_PERSON: LocalAssertion = runtime({
  id: 'I5.mockup-holds-the-spec-exit-for-a-person',
  title:
    'on the transition the line\'s exit calls, over the conditions the line recorded for a clean draft: at L2 under an auto cell a run that asked for a mockup is approval-required with the mockup named, a person\'s grant clears it, and one that did not ask advances; ' +
    'the line names the mockup among the spec exit\'s escalations of a run that asked and of no other; over its records read at L2 the run\'s standing awaits that approval, and a person can reject and approve it (R75)',
  run: async () => {
    const { transition, MOCKUP_ESCALATION } = await core();
    const { approveStation, rejectDraft, runStanding } = await api();
    const recorded: Array<{ asked: boolean; floor: { draft: { sha256: string; attempt: number }; failed: string[] } }> = [];
    for (const asked of [true, false]) {
      await withLine(`r75-exit-${asked ? 'asked' : 'not'}-`, async (rig) => {
        const r = await drafting(rig, { spec: (_, id) => (asked ? withMockup(id) : helloSpec(id)) });
        const outcome = await admitAndDrive(r, { ...(asked ? { artifacts: asking() } : {}), policy: await autoPolicy() });
        awaiting(outcome, 'spec:1', 'a clean drafted spec');
        const refusal = refusalOf(outcome, 'the spec exit');
        const named = refusal.transition.reason === 'approval-required' && refusal.transition.escalations.includes(MOCKUP_ESCALATION);
        if (named !== asked) throw new Error(`I5: the line ${named ? 'named' : 'did not name'} the mockup at the spec exit of a run that ${asked ? 'asked' : 'did not ask'}`);
        const attempt = lastAttempt(await rig.state(), 'spec');
        if (attempt.sha256 === null || attempt.failed === null) throw new Error('R75 control: the spec draft reached no gate');
        if (attempt.failed.length > 0) throw new Error(`R75 control: the clean draft failed ${JSON.stringify(attempt.failed)}`);
        // No stub run is admitted above L1 (D-R19-11), so the run's own records are read as an L2 run's: the admission's level, and nothing else.
        const components = await r.components();
        const vault = atLevelTwo(components.vault, (await rig.state()).admission);
        const at = { runId: rig.runId, key: 'spec:2' as const, draft: attempt.sha256, vault, workspaces: rig.workspaces };
        const { standing } = await runStanding(vault, rig.workspaces, rig.runId);
        if (!asked) {
          if (standing.standing !== 'open') throw new Error(`I5: at L2 a clean draft that asked for no mockup stands as ${JSON.stringify(standing)}`);
          const early = await approveStation({ ...at, approvedBy: 'conformance' });
          if (early.ok || early.reason !== 'not-awaiting') throw new Error(`I5: at L2 an exit nobody holds took an approval: ${JSON.stringify(early)}`);
        } else {
          if (standing.standing !== 'awaiting-approval' || standing.key !== 'spec:2' || !standing.escalations.includes(MOCKUP_ESCALATION)) throw new Error(`I5: at L2 a run that asked for a mockup stands as ${JSON.stringify(standing)}`);
          // The rejection's commit is dropped, so the same draft is then approved.
          const rejected = await rejectDraft({ ...at, rejectedBy: 'conformance', vault: withoutCommits(vault) });
          if (!rejected.ok) throw new Error(`I5: at L2 a person could not reject the draft of a run that asked: ${rejected.reason}: ${rejected.message}`);
          const approved = await approveStation({ ...at, approvedBy: 'conformance' });
          if (!approved.ok) throw new Error(`I5: at L2 a person could not approve the draft of a run that asked: ${approved.reason}: ${approved.message}`);
        }
        recorded.push({ asked, floor: { draft: { sha256: attempt.sha256, attempt: attempt.attempt }, failed: [...attempt.failed] } });
      });
    }
    const policy = await autoPolicy();
    for (const { asked, floor } of recorded) {
      const input = { from: 'spec' as const, to: 'test-design' as const, level: 2 as const, policy, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [], draft: floor as never, mockupOwed: asked };
      const next = transition(input);
      if (asked) {
        if (next.ok || next.reason !== 'approval-required' || !next.escalations.includes(MOCKUP_ESCALATION)) throw new Error(`I5: at L2 under an auto cell, a run that asked for a mockup passed its spec exit as ${JSON.stringify(next)}`);
        const granted = transition({ ...input, grants: [{ key: 'spec:2', approvedBy: 'conformance', approvedAt: '2026-12-30T00:00:00Z', usedAt: null, draft: floor.draft }] });
        if (!granted.ok) throw new Error(`I5: a person's grant did not clear the spec exit of a run that asked: ${JSON.stringify(granted)}`);
      } else if (!next.ok) {
        throw new Error(`I5: at L2 under an auto cell, a clean draft that asked for no mockup did not advance: ${JSON.stringify(next)}`);
      }
    }
  },
});

export const R75_I3: readonly LocalAssertion[] = [APPROVED_MOCKUP_IS_LOCKED_WITH_THE_SPEC];
export const R75_I4: readonly LocalAssertion[] = [MOCKUP_NOT_ASKED_FOR_IS_DISCARDED, MOCKUP_REACHES_THE_BUILDER_ALONE];
export const R75_I5: readonly LocalAssertion[] = [MOCKUP_ASKED_FOR_IS_OWED, MOCKUP_HOLDS_THE_SPEC_EXIT_FOR_A_PERSON];
export const R75_I7: readonly LocalAssertion[] = [MOCKUP_PICTURE_IS_THE_RUNTIMES];
