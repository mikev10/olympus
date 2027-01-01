/**
 * A drafted mockup (R75, #191): the layout a spec draft illustrates, written
 * by the spec drafter as data in a closed shape, and drawn by the runtime.
 *
 * Nothing a model wrote is ever parsed here as markup or opened by a person
 * as markup. The part is JSON held to a closed set of keys, kinds, changes
 * and bounds; the picture is an SVG document this module writes, from a
 * closed set of elements and attributes, in which every string of the part
 * appears in full and escaped. The picture is an illustration: no check
 * reads the part, and no build is judged by it.
 */
import { createHash } from 'node:crypto';
import type { RequestProblem } from './validate.js';

/** The most bytes a mockup part may hold, checked before it is parsed. */
export const MOCKUP_MAX_BYTES = 65_536;
export const MOCKUP_MAX_SCREENS = 4;
export const MOCKUP_SCREEN_WIDTH = { min: 64, max: 2_048 } as const;
export const MOCKUP_SCREEN_HEIGHT = { min: 64, max: 4_096 } as const;
export const MOCKUP_MAX_ELEMENTS = 120;
/** In characters, as code points. */
export const MOCKUP_MAX_NAME = 80;
export const MOCKUP_MAX_TEXT = 200;

/** What an element is. Closed: a kind this lacks is an amendment, never a value the parser lets through. */
export const MOCKUP_KINDS = ['region', 'text', 'button', 'input', 'choice', 'image'] as const;
export type MockupKind = (typeof MOCKUP_KINDS)[number];

/** What the run would do to an element. Closed. */
export const MOCKUP_CHANGES = ['existing', 'new', 'changed', 'removed'] as const;
export type MockupChange = (typeof MOCKUP_CHANGES)[number];

export interface MockupElement {
  readonly kind: MockupKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly change: MockupChange;
}

export interface MockupScreen {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly MockupElement[];
}

export interface MockupPart {
  readonly screens: readonly MockupScreen[];
}

export type MockupParse = { ok: true; part: MockupPart } | { ok: false; problems: RequestProblem[] };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function chars(text: string): number {
  return Array.from(text).length;
}

/** A key the drafter wrote, as a message names it: quoted, and cut where it is long. */
function keyName(key: string): string {
  const quoted = JSON.stringify(key);
  return chars(quoted) > 82 ? `${Array.from(quoted).slice(0, 80).join('')}…` : quoted;
}

/** The same key in a problem's path: as it is where it is a plain short name, and as `keyName` gives it otherwise (R75 review, gemini-7). */
function keyPath(key: string): string {
  return /^[A-Za-z0-9_-]{1,80}$/u.test(key) ? key : keyName(key);
}

/**
 * The part, held to its closed shape from a value already read as JSON.
 * Every refusal is a problem by path and code with the validator's message,
 * which names a field and never repeats a value the drafter wrote.
 */
export function parseMockup(value: unknown, at: string): MockupParse {
  const problems: RequestProblem[] = [];
  const report = (path: string, message: string): void => {
    problems.push({ path, code: 'not-a-spec-part', message });
  };
  const extra = (record: Readonly<Record<string, unknown>>, allowed: readonly string[], path: string, what: string): void => {
    for (const key of Object.keys(record)) if (!allowed.includes(key)) report(`${path}.${keyPath(key)}`, `${keyName(key)} is not a field of ${what}`);
  };
  if (!isRecord(value)) {
    report(at, 'the mockup part is an object with screens');
    return { ok: false, problems };
  }
  extra(value, ['screens'], at, 'the mockup part');
  const screens = value.screens;
  if (!Array.isArray(screens) || screens.length < 1 || screens.length > MOCKUP_MAX_SCREENS) {
    report(`${at}.screens`, `screens is a list of 1 to ${String(MOCKUP_MAX_SCREENS)} screens`);
    return { ok: false, problems };
  }
  const parsed: MockupScreen[] = [];
  let shown = false;
  const entries: readonly unknown[] = screens;
  for (let s = 0; s < entries.length; s += 1) {
    const path = `${at}.screens[${String(s)}]`;
    const screen = entries[s];
    if (!isRecord(screen)) {
      report(path, 'a screen is an object with name, width, height, and elements');
      continue;
    }
    extra(screen, ['name', 'width', 'height', 'elements'], path, 'a screen');
    const name = screen.name;
    if (typeof name !== 'string' || name.trim() === '' || chars(name) > MOCKUP_MAX_NAME) report(`${path}.name`, `name is the screen's name, 1 to ${String(MOCKUP_MAX_NAME)} characters`);
    const width = screen.width;
    const height = screen.height;
    const wideOk = Number.isInteger(width) && (width as number) >= MOCKUP_SCREEN_WIDTH.min && (width as number) <= MOCKUP_SCREEN_WIDTH.max;
    const highOk = Number.isInteger(height) && (height as number) >= MOCKUP_SCREEN_HEIGHT.min && (height as number) <= MOCKUP_SCREEN_HEIGHT.max;
    if (!wideOk) report(`${path}.width`, `width is a whole number from ${String(MOCKUP_SCREEN_WIDTH.min)} to ${String(MOCKUP_SCREEN_WIDTH.max)}`);
    if (!highOk) report(`${path}.height`, `height is a whole number from ${String(MOCKUP_SCREEN_HEIGHT.min)} to ${String(MOCKUP_SCREEN_HEIGHT.max)}`);
    const elements = screen.elements;
    if (!Array.isArray(elements) || elements.length < 1 || elements.length > MOCKUP_MAX_ELEMENTS) {
      report(`${path}.elements`, `elements is a list of 1 to ${String(MOCKUP_MAX_ELEMENTS)} elements`);
      continue;
    }
    const kept: MockupElement[] = [];
    const listed: readonly unknown[] = elements;
    for (let e = 0; e < listed.length; e += 1) {
      const where = `${path}.elements[${String(e)}]`;
      const element = listed[e];
      if (!isRecord(element)) {
        report(where, 'an element is an object with kind, x, y, width, height, text, and change');
        continue;
      }
      const before = problems.length;
      extra(element, ['kind', 'x', 'y', 'width', 'height', 'text', 'change'], where, 'an element');
      if (!MOCKUP_KINDS.includes(element.kind as MockupKind)) report(`${where}.kind`, `kind is one of ${MOCKUP_KINDS.join(', ')}`);
      if (!MOCKUP_CHANGES.includes(element.change as MockupChange)) report(`${where}.change`, `change is one of ${MOCKUP_CHANGES.join(', ')}`);
      const text = element.text;
      if (typeof text !== 'string' || text.trim() === '' || chars(text) > MOCKUP_MAX_TEXT) report(`${where}.text`, `text is what the element shows or is known by, 1 to ${String(MOCKUP_MAX_TEXT)} characters`);
      const box = { x: element.x, y: element.y, width: element.width, height: element.height };
      for (const [key, v] of Object.entries(box)) {
        const least = key === 'x' || key === 'y' ? 0 : 1;
        if (!Number.isInteger(v) || (v as number) < least) report(`${where}.${key}`, `${key} is a whole number of at least ${String(least)}`);
      }
      if (problems.length > before) continue;
      const placed = { x: box.x as number, y: box.y as number, width: box.width as number, height: box.height as number };
      if (wideOk && placed.x + placed.width > (width as number)) report(where, 'the element leaves its screen: x + width is past the screen\'s width');
      if (highOk && placed.y + placed.height > (height as number)) report(where, 'the element leaves its screen: y + height is past the screen\'s height');
      if (problems.length > before) continue;
      const change = element.change as MockupChange;
      if (change !== 'existing') shown = true;
      kept.push({ kind: element.kind as MockupKind, ...placed, text: text as string, change });
    }
    parsed.push({ name: name as string, width: width as number, height: height as number, elements: kept });
  }
  if (problems.length === 0 && !shown) report(`${at}.screens`, 'at least one element is new, changed, or removed: a mockup that shows no change shows nothing about this run');
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, part: { screens: parsed } };
}

/** The part from its bytes: over the bound, not UTF-8, not JSON, or not the shape, it is refused; nothing past the bound is parsed. */
export function readMockup(bytes: Uint8Array, at = 'mockup'): MockupParse {
  const refuse = (code: RequestProblem['code'], message: string): MockupParse => ({ ok: false, problems: [{ path: at, code, message }] });
  if (bytes.length > MOCKUP_MAX_BYTES) return refuse('too-large', `the mockup part is at most ${String(MOCKUP_MAX_BYTES)} bytes`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return refuse('not-json', 'the mockup part is JSON, as UTF-8 text');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refuse('not-json', 'the mockup part is JSON');
  }
  return parseMockup(value, at);
}

/**
 * A character that is not a visible one, as `draft` reads it: a control, a
 * format character, a line or paragraph separator, a private-use or
 * unassigned code point, or a lone surrogate.
 */
const UNPRINTABLE = /[\p{C}\p{Zl}\p{Zp}]/u;

/**
 * `text` as `draft` prints it: a backslash doubled and every character that
 * is not a visible one written as a `\u{..}` escape, so no string of the part
 * is on the page and unseen. The same rule as the command's (R55).
 */
export function visibleText(text: string): string {
  let out = '';
  for (const char of text) {
    if (char === '\\') out += '\\\\';
    else if (UNPRINTABLE.test(char)) out += `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;
    else out += char;
  }
  return out;
}

/** Text as an SVG document holds it: made visible, then the five characters XML defines escaped. */
function xmlText(text: string): string {
  return visibleText(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

/** The elements the picture is made of, and the attributes each may carry. Nothing else is ever written. */
export const MOCKUP_PICTURE_ELEMENTS: Readonly<Record<string, readonly string[]>> = {
  svg: ['xmlns', 'width', 'height', 'viewBox'],
  g: [],
  rect: ['x', 'y', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width'],
  text: ['x', 'y', 'font-family', 'font-size', 'fill', 'xml:space', 'textLength', 'lengthAdjust'],
};

/** The one namespace the document names: what makes it SVG. It is a name, and nothing fetches it. */
export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const MARGIN = 16;
const FONT = 12;
const LINE = 18;
/** The advance of one character of the generic monospace face at `FONT`, rounded up, so a legend line is never wider than the document. */
const ADVANCE = 7.5;
/** What a viewer's monospace face is known to draw at `ADVANCE`. Any other character comes from a face nobody here chose. */
const KNOWN_WIDTH = /^[\u0020-\u007e]*$/u;
/** Characters most faces draw at a full em or wider. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uffef]/u;

/** The room a line of text is given, from its characters as drawn. */
function roomFor(shown: string): number {
  let room = 0;
  for (const char of shown) room += WIDE.test(char) ? FONT * 1.5 : ADVANCE;
  return room;
}

/** How each change is drawn: by line weight and pattern, which a greyscale print keeps. The legend says the word. */
const MARKS: Readonly<Record<MockupChange, { readonly width: number; readonly dash: string | null }>> = {
  existing: { width: 1, dash: null },
  new: { width: 3, dash: null },
  changed: { width: 2, dash: '6 3' },
  removed: { width: 1, dash: '2 2' },
};

function attrs(values: ReadonlyArray<readonly [string, string | number]>): string {
  return values.map(([k, v]) => ` ${k}="${typeof v === 'number' ? String(v) : xmlText(v)}"`).join('');
}

/**
 * One line of text. Where it holds a character whose width only the viewer
 * knows, the line is fitted to the room it was given, so its end is never
 * past the edge of the document, whatever face draws it (R75 review, gemini-4).
 */
function textLine(x: number, y: number, text: string): string {
  const shown = visibleText(text);
  const fitted: Array<readonly [string, string | number]> = KNOWN_WIDTH.test(shown) ? [] : [['textLength', roomFor(shown)], ['lengthAdjust', 'spacingAndGlyphs']];
  return `<text${attrs([['x', x], ['y', y], ['font-family', 'monospace'], ['font-size', FONT], ['fill', 'black'], ['xml:space', 'preserve'], ...fitted])}>${xmlText(text)}</text>`;
}

/** What a run's caption says the picture is, beside the run, the attempt and the part's hash. */
export interface MockupAbout {
  readonly runId: string;
  readonly attempt: number;
}

/**
 * The picture of a mockup part: one SVG document, from the part's bytes, or
 * null where the bytes are not a part. The runtime's alone: only the elements
 * and attributes of `MOCKUP_PICTURE_ELEMENTS`, no doctype, processing
 * instruction, comment, style, script, event or reference outside itself, and
 * fonts named by generic family. Every string of the part is in it in full,
 * once made visible. Each element is drawn at its place with a number, and a
 * legend under each screen gives each number's kind, change and whole text.
 * A caption names the run, the attempt and the hash of the bytes. Reads no
 * clock, locale or file: the same bytes give the same picture.
 */
export function mockupPicture(bytes: Uint8Array, about: MockupAbout): string | null {
  const read = readMockup(bytes);
  if (!read.ok) return null;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const body: string[] = [];
  let y = MARGIN;
  let widest = 0;
  const line = (text: string, indent = 0): void => {
    y += LINE;
    body.push(textLine(MARGIN + indent, y, text));
    widest = Math.max(widest, indent + roomFor(visibleText(text)));
  };
  line(`Drafted mockup of run ${about.runId}, spec attempt ${String(about.attempt)}: mockup.json sha256 ${sha256}`);
  line('A wireframe the spec drafter described as data and the runtime drew. It is not a screenshot, and nothing checks the build against it.');
  line('Marks: existing, a thin line; new, a thick line; changed, a dashed line; removed, a dotted line crossed through.');
  read.part.screens.forEach((screen, s) => {
    y += LINE / 2;
    line(`Screen ${String(s + 1)}: ${screen.name} (${String(screen.width)} by ${String(screen.height)})`);
    y += LINE / 2;
    const top = y;
    const group: string[] = [`<rect${attrs([['x', MARGIN], ['y', top], ['width', screen.width], ['height', screen.height], ['fill', 'white'], ['stroke', 'black'], ['stroke-width', 1]])}/>`];
    widest = Math.max(widest, screen.width);
    screen.elements.forEach((element, e) => {
      const x0 = MARGIN + element.x;
      const y0 = top + element.y;
      const mark = MARKS[element.change];
      const shape: Array<readonly [string, string | number]> = [['x', x0], ['y', y0], ['width', element.width], ['height', element.height], ['fill', 'none'], ['stroke', 'black'], ['stroke-width', mark.width]];
      if (mark.dash !== null) shape.push(['stroke-dasharray', mark.dash]);
      group.push(`<rect${attrs(shape)}/>`);
      if (element.change === 'removed') {
        group.push(`<line${attrs([['x1', x0], ['y1', y0], ['x2', x0 + element.width], ['y2', y0 + element.height], ['stroke', 'black'], ['stroke-width', 1]])}/>`);
        group.push(`<line${attrs([['x1', x0 + element.width], ['y1', y0], ['x2', x0], ['y2', y0 + element.height], ['stroke', 'black'], ['stroke-width', 1]])}/>`);
      }
      group.push(textLine(x0 + 2, y0 + FONT, String(e + 1)));
    });
    body.push(`<g>${group.join('')}</g>`);
    y = top + screen.height;
    screen.elements.forEach((element, e) => {
      line(`${String(e + 1)}. ${element.kind}, ${element.change}: ${element.text}`, 8);
    });
  });
  const width = Math.ceil(MARGIN * 2 + widest);
  const height = Math.ceil(y + MARGIN);
  return `<svg${attrs([['xmlns', SVG_NAMESPACE], ['width', width], ['height', height], ['viewBox', `0 0 ${String(width)} ${String(height)}`]])}>${body.join('')}</svg>\n`;
}
