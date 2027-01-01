/**
 * R75 (#191): the mockup part's validator, the picture the runtime draws, and
 * what a request may ask. The line's handling of the part is the conformance
 * registry's `I3`, `I4`, `I5` and `I7` mockup entries.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { MOCKUP_MAX_BYTES, mockupPicture, parseMockup, readMockup, requestProblems, visibleText } from '../src/index.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'mockup');
const RECIPE = readFileSync(join(FIXTURES, 'recipe.json'));
const ABOUT = { runId: 'run-r75', attempt: 1 };

const element = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: 'button', x: 0, y: 0, width: 10, height: 10, text: 'Go', change: 'new', ...overrides });
const screen = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'Home', width: 100, height: 100, elements: [element()], ...overrides });
const part = (screens: unknown[] = [screen()], extra: Record<string, unknown> = {}): unknown => ({ screens, ...extra });

/** The problems a value gives, as path and code. */
function refusals(value: unknown): Array<{ path: string; code: string }> {
  const parsed = parseMockup(value, 'mockup');
  return parsed.ok ? [] : parsed.problems.map(({ path, code }) => ({ path, code }));
}

describe('parseMockup', () => {
  test('the spec\'s own example parses, every element kept in order', () => {
    const parsed = readMockup(RECIPE);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.part.screens[0]?.elements.map((e) => e.text)).toEqual(['Header', 'x2', 'Servings', 'Serves <4> & "more"', 'Old photo']);
  });

  test.each<[string, unknown, string]>([
    ['not an object', [], 'mockup'],
    ['an undeclared top-level key', part([screen()], { theme: 'dark' }), 'mockup.theme'],
    ['no screens', part([]), 'mockup.screens'],
    ['five screens', part([screen(), screen(), screen(), screen(), screen()]), 'mockup.screens'],
    ['a screen that is not an object', part(['home']), 'mockup.screens[0]'],
    ['an undeclared screen key', part([screen({ colour: 'red' })]), 'mockup.screens[0].colour'],
    ['a blank name', part([screen({ name: ' ' })]), 'mockup.screens[0].name'],
    ['a name of 81 characters', part([screen({ name: 'n'.repeat(81) })]), 'mockup.screens[0].name'],
    ['a width under 64', part([screen({ width: 63 })]), 'mockup.screens[0].width'],
    ['a width over 2048', part([screen({ width: 2049 })]), 'mockup.screens[0].width'],
    ['a width that is not whole', part([screen({ width: 100.5 })]), 'mockup.screens[0].width'],
    ['a height under 64', part([screen({ height: 63 })]), 'mockup.screens[0].height'],
    ['a height over 4096', part([screen({ height: 4097 })]), 'mockup.screens[0].height'],
    ['no elements', part([screen({ elements: [] })]), 'mockup.screens[0].elements'],
    ['121 elements', part([screen({ elements: Array.from({ length: 121 }, () => element()) })]), 'mockup.screens[0].elements'],
    ['an element that is not an object', part([screen({ elements: [1] })]), 'mockup.screens[0].elements[0]'],
    ['an undeclared element key', part([screen({ elements: [element({ style: 'x' })] })]), 'mockup.screens[0].elements[0].style'],
    ['a kind outside the set', part([screen({ elements: [element({ kind: 'link' })] })]), 'mockup.screens[0].elements[0].kind'],
    ['a change outside the set', part([screen({ elements: [element({ change: 'moved' })] })]), 'mockup.screens[0].elements[0].change'],
    ['an empty text', part([screen({ elements: [element({ text: '' })] })]), 'mockup.screens[0].elements[0].text'],
    ['a text of 201 characters', part([screen({ elements: [element({ text: 't'.repeat(201) })] })]), 'mockup.screens[0].elements[0].text'],
    ['a negative x', part([screen({ elements: [element({ x: -1 })] })]), 'mockup.screens[0].elements[0].x'],
    ['a y that is not whole', part([screen({ elements: [element({ y: 1.5 })] })]), 'mockup.screens[0].elements[0].y'],
    ['a width of zero', part([screen({ elements: [element({ width: 0 })] })]), 'mockup.screens[0].elements[0].width'],
    ['a number given as text', part([screen({ elements: [element({ height: '10' })] })]), 'mockup.screens[0].elements[0].height'],
    ['an element past its screen\'s width', part([screen({ elements: [element({ x: 95 })] })]), 'mockup.screens[0].elements[0]'],
    ['an element past its screen\'s height', part([screen({ elements: [element({ y: 95 })] })]), 'mockup.screens[0].elements[0]'],
    ['a part that shows no change', part([screen({ elements: [element({ change: 'existing' })] })]), 'mockup.screens'],
  ])('%s is refused at its path', (_what, value, path) => {
    const found = refusals(value);
    expect(found).toContainEqual({ path, code: 'not-a-spec-part' });
  });

  test('a long undeclared key is named cut, never repeated whole', () => {
    const key = 'k'.repeat(5_000);
    const parsed = parseMockup(part([screen()], { [key]: 1 }), 'mockup');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.problems[0]?.message.length).toBeLessThan(200);
  });

  test('a problem\'s path holds no undeclared key whole that is long or not a plain name (gemini-7)', () => {
    const [long] = refusals(part([screen()], { ['k'.repeat(5_000)]: 1 }));
    expect(long?.path.length).toBeLessThan(200);
    const [forged] = refusals(part([screen()], { 'a\nb': 1 }));
    expect(forged?.path).toBe('mockup."a\\nb"');
  });

  test('a part over its bound is refused before it is parsed, and bytes that are not UTF-8 JSON are refused', () => {
    const over = new Uint8Array(MOCKUP_MAX_BYTES + 1).fill(0x20);
    expect(readMockup(over)).toEqual({ ok: false, problems: [expect.objectContaining({ code: 'too-large' })] });
    expect(readMockup(Uint8Array.from([0xff]))).toEqual({ ok: false, problems: [expect.objectContaining({ code: 'not-json' })] });
    expect(readMockup(new TextEncoder().encode('{'))).toEqual({ ok: false, problems: [expect.objectContaining({ code: 'not-json' })] });
  });
});

describe('mockupPicture', () => {
  test('the picture of the committed part is the committed picture, byte for byte, and two calls give the same bytes', () => {
    const svg = mockupPicture(RECIPE, ABOUT);
    expect(svg).toBe(readFileSync(join(FIXTURES, 'recipe.svg'), 'utf8'));
    expect(mockupPicture(RECIPE, ABOUT)).toBe(svg);
  });

  test('the caption names the run, the attempt and the hash of the bytes, and says what the picture is not', () => {
    const svg = mockupPicture(RECIPE, { runId: 'run-x', attempt: 3 }) ?? '';
    expect(svg).toContain('run run-x, spec attempt 3: mockup.json sha256 ddc51608e09196b16d700b88c9e3ea9b98d88a60ef367a499af1aeebd5b08b1d');
    expect(svg).toContain('It is not a screenshot, and nothing checks the build against it.');
  });

  test('each change has its own mark without colour, and the legend says the word', () => {
    const svg = mockupPicture(RECIPE, ABOUT) ?? '';
    expect(svg).toContain('stroke-width="3"/>');
    expect(svg).toContain('stroke-dasharray="6 3"');
    expect(svg).toContain('stroke-dasharray="2 2"');
    expect(svg.match(/<line /gu)?.length).toBe(2);
    for (const word of ['region, existing: Header', 'input, new: Servings', 'text, changed: Serves &lt;4&gt; &amp; &quot;more&quot;', 'image, removed: Old photo']) expect(svg).toContain(word);
    expect(svg).not.toMatch(/fill="(?!none|white|black)/u);
  });

  test('a line of characters whose width only the viewer knows is fitted inside the document (gemini-4)', () => {
    for (const char of ['漢', '\u{1f600}', '\ufdfd', 'é']) {
      const svg = mockupPicture(new TextEncoder().encode(JSON.stringify(part([screen({ elements: [element({ text: char.repeat(200) })] })]))), ABOUT) ?? '';
      const width = Number(/^<svg [^>]*width="(\d+)"/u.exec(svg)?.[1]);
      const line = svg.split('<text').find((t) => t.includes(char.repeat(200))) ?? '';
      const x = Number(/ x="(\d+)"/u.exec(line)?.[1]);
      const length = Number(/textLength="([\d.]+)" lengthAdjust="spacingAndGlyphs"/u.exec(line)?.[1]);
      expect(length).toBeGreaterThanOrEqual(200 * 7.5);
      expect(x + length).toBeLessThanOrEqual(width);
    }
    expect(mockupPicture(RECIPE, ABOUT)).not.toContain('textLength');
  });

  test('bytes that are not a part give no picture', () => {
    expect(mockupPicture(new TextEncoder().encode('<svg/>'), ABOUT)).toBeNull();
    expect(mockupPicture(new TextEncoder().encode(JSON.stringify(part([screen({ elements: [element({ change: 'existing' })] })]))), ABOUT)).toBeNull();
  });
});

describe('visibleText', () => {
  test('a backslash is doubled and every unseen character is an escape, so distinct strings stay distinct', () => {
    expect(visibleText('a\\b')).toBe('a\\\\b');
    expect(visibleText('a\u202eb\u0000c\td')).toBe('a\\u{202e}b\\u{0}c\\u{9}d');
    expect(visibleText('\\u{0}')).not.toBe(visibleText('\u0000'));
  });
});

describe('asking for a mockup', () => {
  const fields = (artifacts: Record<string, unknown>) => ({
    runId: 'run-1', baseCommit: 'abc', requestedLevel: 1, workspace: process.cwd(), approvedCostUsd: null,
    artifacts: { spec: 'draft', acceptanceTests: ['t.md'], verificationManifest: 'v.json', taskGraph: 'g.json', ...artifacts },
  });

  test("is 'draft' with a drafted spec; with a supplied spec, or any other value, it is not applicable", () => {
    expect(requestProblems(fields({ mockup: 'draft' }))).toEqual([]);
    expect(requestProblems(fields({ spec: ['spec.md'], mockup: 'draft' }))).toContainEqual(expect.objectContaining({ path: 'artifacts.mockup', code: 'not-applicable' }));
    expect(requestProblems(fields({ mockup: true }))).toContainEqual(expect.objectContaining({ path: 'artifacts.mockup', code: 'not-applicable' }));
  });
});
