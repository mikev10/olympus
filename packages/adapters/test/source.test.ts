/**
 * What a scan is held to (R80, R83, R85): which files are source, how a
 * static-analysis scanner's rules are split by what they read, and which
 * secret-scan rules leave the default set whole.
 */
import { expect, test } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  GO_SOURCE, namesSourceInterpreter, NODE_SOURCE, PYTHON_SOURCE, SCAN_PROOF_DIR, SCAN_PROOF_FILE, SCAN_PROOF_FILES, SCAN_SET_ASIDE_DIR,
  SECRET_SCAN_DEFAULT_RULES, semgrepParsedAs, semgrepParts, SOURCE_EXTENSIONS, sourceInterpreter, STATIC_ANALYSIS_SCANNER,
} from '../src/index.js';
import { gitleaksRulesProblem } from '../src/security.js';

// Written out, never built from the constants under test: an extension deleted from one fails here (R83 review, codex-3).
test('the source extensions of each stack are the ones written here, and a file of any of them is source', () => {
  expect(NODE_SOURCE).toEqual(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
  expect(PYTHON_SOURCE).toEqual(['.py']);
  expect(GO_SOURCE).toEqual(['.go']);
  expect(SOURCE_EXTENSIONS).toEqual(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go']);
});

test('the proof is seeded at the root and once for every source extension under one directory', () => {
  expect(SCAN_PROOF_FILE).toBe('runtime-scan-proof.txt');
  expect(SCAN_PROOF_DIR).toBe('runtime-scan-proof');
  expect(SCAN_SET_ASIDE_DIR).toBe('runtime-scan-set-aside');
  expect(SCAN_PROOF_FILES).toEqual([
    'runtime-scan-proof.txt',
    ...['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go'].map((extension) => `runtime-scan-proof/proof${extension}`),
  ]);
});

test('a first line names source when it is #! and an interpreter of a stack the runtime knows, directly or through env', () => {
  for (const line of [
    '#!/usr/bin/env node', '#!/usr/bin/node', '#!/usr/bin/env nodejs', '#! /usr/bin/env python3', '#!/usr/bin/python', '#!/usr/local/bin/python3.12',
    '#!/usr/bin/env -S node --experimental-vm-modules', '#!/usr/bin/env NODE_ENV=production node', '#!/usr/bin/env -S deno run', '#!/usr/bin/env bun',
    '#!/usr/bin/env ts-node', '#!/usr/bin/env tsx', '#!/usr/bin/env pypy3', '#!/usr/bin/env python2.7',
    // An option of env that takes a word of its own, and a quoted -S string (R85 review, codex-2, gemini-4).
    '#!/usr/bin/env -S -u FOO node', '#!/usr/bin/env -u FOO python3', '#!/usr/bin/env -C /srv node', '#!/usr/bin/env --chdir /srv -S node', '#!/usr/bin/env -S "node" --no-warnings', '#!/usr/bin/env -Snode',
  ]) expect(namesSourceInterpreter(line), line).toBe(true);
  for (const line of [
    '', 'const x = 1;', '#!/bin/sh', '#!/usr/bin/env bash', '# !/usr/bin/env node', '#!/usr/bin/env', '#!/usr/bin/env ruby', '#!/usr/bin/nodeish', '#!/usr/bin/env pythonista',
    'node', '#!/usr/bin/env -S', '#!',
  ]) expect(namesSourceInterpreter(line), line).toBe(false);
});

const rule = (id: string, languages: string, extra = ''): string => `  - id: ${id}\n    languages: ${languages}\n    severity: ERROR\n    message: m\n    pattern-regex: x\n${extra}`;
const ids = (text: string | null | undefined): string[] | null => (text === null || text === undefined ? null : (parseYaml(text) as { rules: Array<{ id: string }> }).rules.map((r) => r.id));

test("Semgrep's rules are split into the rules that parse a language and the rules that read any file as text", () => {
  const split = semgrepParts(`rules:\n${rule('ts', '[typescript]')}${rule('rx', '[regex]', "    paths:\n      include: ['*.mts']\n")}${rule('gen', '[generic]')}${rule('none', '[none]')}${rule('py', '[python, javascript]')}`);
  expect(ids(split?.language)).toEqual(['ts', 'py']);
  expect(ids(split?.text)).toEqual(['rx', 'gen', 'none']);
  // A rule keeps every field it had: the scoped text rule still names its paths.
  expect((parseYaml(split?.text ?? '') as { rules: Array<{ paths?: unknown }> }).rules[0]?.paths).toEqual({ include: ['*.mts'] });
});

test('a rule set of one kind has no part of the other, and a rule that is not plainly a text rule stays with the language rules', () => {
  expect(semgrepParts(`rules:\n${rule('ts', '[typescript]')}`)).toMatchObject({ text: null });
  expect(semgrepParts(`rules:\n${rule('rx', '[regex]')}`)).toMatchObject({ language: null });
  // A text language in another case is still a text rule, and a mix is Semgrep's to refuse.
  expect(ids(semgrepParts(`rules:\n${rule('upper', '[REGEX]')}`)?.text)).toEqual(['upper']);
  expect(ids(semgrepParts(`rules:\n${rule('mix', '[regex, typescript]')}`)?.language)).toEqual(['mix']);
  expect(ids(semgrepParts(`rules:\n${rule('bare', '[]')}`)?.language)).toEqual(['bare']);
  expect(ids(semgrepParts('rules:\n  - id: no-languages\n    message: m\n')?.language)).toEqual(['no-languages']);
});

test('rules that are not a mapping with a rules list cannot be split', () => {
  expect(semgrepParts('- a\n- b\n')).toBeUndefined();
  expect(semgrepParts('rules: 3\n')).toBeUndefined();
  expect(semgrepParts('rules: [\n')).toBeUndefined();
  expect(semgrepParts('a: &x 1\nrules: [*x]\n')).toBeUndefined();
});

test('the static-analysis scanner declares the split, and the names its language rules parse a file under', () => {
  expect(STATIC_ANALYSIS_SCANNER.coverage?.split).toBe(semgrepParts);
  expect(STATIC_ANALYSIS_SCANNER.coverage?.parsedAs).toBe(semgrepParsedAs);
});

// R93: measured against the pinned Semgrep (D-R93-01). Written out, never built from the constants under test.
test('a source file Semgrep parses under its own name keeps it, and any other is given the extension appended', () => {
  for (const path of ['src/a.ts', 'src/a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'tool.py', 'src/a.d.ts', 'cmd/main.go']) expect(semgrepParsedAs(path, ''), path).toBeUndefined();
  for (const [path, name] of [
    ['src/mod.mts', 'src/mod.mts.ts'], ['legacy.cts', 'legacy.cts.ts'], ['src/UP.TS', 'src/UP.TS.ts'], ['b.Js', 'b.Js.js'], ['m.MJS', 'm.MJS.mjs'],
    ['x.CJS', 'x.CJS.cjs'], ['v.TSX', 'v.TSX.tsx'], ['w.JSX', 'w.JSX.jsx'], ['T.PY', 'T.PY.py'], ['M.MTS', 'M.MTS.ts'], ['c.CTS', 'c.CTS.ts'],
    // R51: the pinned Semgrep scanned main.go and left Up.GO out.
    ['Up.GO', 'Up.GO.go'],
  ] as const) expect(semgrepParsedAs(path, ''), path).toBe(name);
});

// R51: no interpreter runs Go, so a .go file whose first line names one runs as something else, and is no name Semgrep can be given.
test('a .go file whose first line names an interpreter is given no name', () => {
  expect(semgrepParsedAs('main.go', '#!/usr/bin/env node')).toBeNull();
  expect(semgrepParsedAs('main.go', '#!/usr/bin/env python3')).toBeNull();
  expect(semgrepParsedAs('main.go', '// +build linux')).toBeUndefined();
});

test('a script named by its first line is given the extension of its interpreter, whatever extension it has', () => {
  for (const [line, extension] of [
    ['#!/usr/bin/env node', '.js'], ['#!/usr/bin/nodejs', '.js'], ['#!/usr/bin/env -S -u FOO node', '.js'], ['#!/usr/bin/env python3', '.py'], ['#!/usr/local/bin/python3.12', '.py'],
    ['#!/usr/bin/env pypy3', '.py'], ['#!/usr/bin/env -S deno run', '.ts'], ['#!/usr/bin/env bun', '.ts'], ['#!/usr/bin/env tsx', '.ts'], ['#!/usr/bin/env ts-node', '.ts'],
  ] as const) {
    expect(semgrepParsedAs('bin/cli', line), line).toBe(`bin/cli${extension}`);
    expect(semgrepParsedAs('data/payload.dat', line), line).toBe(`data/payload.dat${extension}`);
  }
  // A file that names no interpreter is not source by its first line, and is not renamed.
  expect(semgrepParsedAs('bin/run', '#!/bin/sh')).toBeUndefined();
});

// R93 review, codex-1 and gemini-1: a word under env may be an option's operand, so a line that names interpreters of two languages names none.
test('a first line that names interpreters of two languages, or a name and a first line of different languages, has no name to give', () => {
  for (const line of ['#!/usr/bin/env -S -u node python3', '#!/usr/bin/env -S -u python3 node', '#!/usr/bin/env -u pypy3 deno']) {
    expect(semgrepParsedAs('bin/tool', line), line).toBeNull();
  }
  // R93 review, codex-2 and gemini-3: run directly, the file runs as its first line says, whatever its extension.
  expect(semgrepParsedAs('bin/tool.js', '#!/usr/bin/env python3')).toBeNull();
  expect(semgrepParsedAs('bin/tool.py', '#!/usr/bin/env node')).toBeNull();
  expect(semgrepParsedAs('bin/tool.MTS', '#!/usr/bin/python3')).toBeNull();
  // Two runners of one language: a TypeScript runner names it .ts, which parses JavaScript too.
  expect(semgrepParsedAs('bin/tool', '#!/usr/bin/env -S -u node tsx')).toBe('bin/tool.ts');
  expect(semgrepParsedAs('bin/tool.ts', '#!/usr/bin/env node')).toBeUndefined();
  expect(semgrepParsedAs('bin/tool.mts', '#!/usr/bin/env -S deno run')).toBe('bin/tool.mts.ts');
  expect(semgrepParsedAs('tool.py', '#!/usr/bin/env python3')).toBeUndefined();
});

// R93 review, gemini-2: env's long form of -S, and -S at the end of a cluster of short options.
test('a first line names source through --split-string= and -S joined to other short options', () => {
  for (const [line, interpreter] of [
    ['#!/usr/bin/env --split-string=python3', 'python3'], ['#!/usr/bin/env -iSnode', 'node'], ['#!/usr/bin/env -vSpython3', 'python3'],
    ['#!/usr/bin/env -iS node', 'node'], ['#!/usr/bin/env "--split-string=deno run"', 'deno'],
  ] as const) {
    expect(sourceInterpreter(line), line).toBe(interpreter);
    expect(namesSourceInterpreter(line), line).toBe(true);
  }
});

test('the interpreter a first line names is the first word that names one, under env as namesSourceInterpreter reads it', () => {
  expect(sourceInterpreter('#!/usr/bin/env -S -u FOO node')).toBe('node');
  expect(sourceInterpreter('#!/usr/bin/env NODE_ENV=production python3')).toBe('python3');
  expect(sourceInterpreter('#!/usr/bin/env -S "deno" run')).toBe('deno');
  expect(sourceInterpreter('#!/usr/local/bin/python3.12')).toBe('python3.12');
  for (const line of ['#!/bin/sh', '', '#!/usr/bin/env ruby', '#!/usr/bin/env NODE=node']) expect(sourceInterpreter(line), line).toBeUndefined();
});

const DEFAULT = '[extend]\nuseDefault = true\n';

test('a secret-scan rule under the id of a default rule is refused, since it replaces that rule', () => {
  expect(SECRET_SCAN_DEFAULT_RULES).toHaveLength(195);
  expect(new Set(SECRET_SCAN_DEFAULT_RULES).size).toBe(195);
  for (const id of ['github-pat', 'aws-access-token', 'generic-api-key', 'private-key']) {
    expect(SECRET_SCAN_DEFAULT_RULES).toContain(id);
    const problem = gitleaksRulesProblem(`${DEFAULT}\n[[rules]]\nid = "${id}"\nregex = '''never'''\n`);
    expect(problem).toContain(`the default rule ${id}`);
    expect(problem).toContain('replaces it');
  }
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[rules]]\nid = "my-own-token"\nregex = '''MYCO-[0-9]{12}'''\n`)).toBeNull();
  // One of its own beside one that replaces a default rule is still refused.
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[rules]]\nid = "mine"\nregex = '''a'''\n\n[[rules]]\nid = "slack-bot-token"\nregex = '''b'''\n`)).toContain('slack-bot-token');
});

test('a secret-scan configuration that turns default rules off is refused, and an empty list of them is not', () => {
  expect(gitleaksRulesProblem('[extend]\nuseDefault = true\ndisabledRules = ["github-pat"]\n')).toContain('extend.disabledRules');
  expect(gitleaksRulesProblem('[extend]\nuseDefault = true\ndisabledRules = "github-pat"\n')).toContain('extend.disabledRules');
  expect(gitleaksRulesProblem('[extend]\nuseDefault = true\ndisabledRules = []\n')).toBeNull();
  expect(gitleaksRulesProblem(DEFAULT)).toBeNull();
});

// gitleaks reads a key in any case: `[[RULES]]` replaced github-pat in the pinned image (R85 review, gemini-1).
test('a secret-scan configuration is read as gitleaks reads it, a key in any case', () => {
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[RULES]]\nid = "github-pat"\nregex = '''never'''\n`)).toContain('the default rule github-pat');
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[rules]]\nID = "github-pat"\nregex = '''never'''\n`)).toContain('the default rule github-pat');
  expect(gitleaksRulesProblem('[extend]\nuseDefault = true\ndisabledrules = ["github-pat"]\n')).toContain('extend.disabledRules');
  expect(gitleaksRulesProblem('[EXTEND]\nuseDefault = true\nDISABLEDRULES = ["github-pat"]\n')).toContain('extend.disabledRules');
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[rules]]\nid = "mine"\nregex = '''a'''\n\n[[Rules]]\nid = "github-pat"\nregex = '''b'''\n`)).toContain('differ only in case');
  expect(gitleaksRulesProblem(`${DEFAULT}\n[[RULES]]\nid = "my-own-token"\nregex = '''MYCO-[0-9]{12}'''\n`)).toBeNull();
});

// R94, D-R94-04: with a line target an allowlist reads the whole line, so text written beside a secret can hide it.
test('a secret-scan allowlist that reads the whole line is refused, at the top or on a rule, in any case; one that reads the secret is not', () => {
  const LINE = 'regexTarget = "line"\nregexes = [\'\'\'ok-skip\'\'\']\n';
  const own = `[[rules]]\nid = "my-own-token"\nregex = '''MYCO-[0-9]{12}'''\n`;
  for (const config of [
    `${DEFAULT}\n[allowlist]\n${LINE}`,
    `${DEFAULT}\n[ALLOWLIST]\n${LINE}`,
    `${DEFAULT}\n[allowlist]\nREGEXTARGET = "LINE"\nregexes = ['''x''']\n`,
    `${DEFAULT}\n${own}[rules.allowlist]\n${LINE}`,
    `${DEFAULT}\n${own}[[rules.allowlists]]\nregexes = ['''y''']\n[[rules.allowlists]]\n${LINE}`,
  ]) {
    expect(gitleaksRulesProblem(config), config).toContain('regexTarget = "line"');
  }
  // R94 review, gemini-6: an allowlist whose keys differ only in case is refused for that, not as one that says `line`.
  expect(gitleaksRulesProblem(`${DEFAULT}\n${own}[[rules.allowlists]]\nregexTarget = "secret"\nregextarget = "match"\nregexes = ['''y''']\n`)).toContain('differ only in case');
  expect(gitleaksRulesProblem(`${DEFAULT}\n${own}[[rules.allowlists]]\n${LINE}regextarget = "match"\n`)).toContain('differ only in case');
  expect(gitleaksRulesProblem(`${DEFAULT}\n[allowlist]\nregexes = ['''x''']\n`)).toBeNull();
  // R113: a match target is refused too (D-R113-02).
  expect(gitleaksRulesProblem(`${DEFAULT}\n[allowlist]\nregexTarget = "match"\nregexes = ['''x''']\n`)).toContain('regexTarget = "match"');
  expect(gitleaksRulesProblem(`${DEFAULT}\n${own}[[rules.allowlists]]\nregexTarget = "match"\nregexes = ['''y''']\n`)).toContain('regexTarget = "match"');
});

// R113, D-R113-02: with a match target an allowlist reads the rule's whole match, which for some rules holds the name written before the secret.
test('a secret-scan allowlist that reads the rule\'s whole match is refused, at the top or on a rule, in any case; one that reads the secret alone is not', () => {
  const MATCH = 'regexTarget = "match"\nregexes = [\'\'\'skip\'\'\']\n';
  const own = `[[rules]]\nid = "my-own-token"\nregex = '''([a-z_]+) = "(MYCO-[0-9]{12})"'''\nsecretGroup = 2\n`;
  for (const config of [
    `${DEFAULT}\n[allowlist]\n${MATCH}`,
    `${DEFAULT}\n[ALLOWLIST]\n${MATCH}`,
    `${DEFAULT}\n[allowlist]\nREGEXTARGET = "MATCH"\nregexes = ['''x''']\n`,
    `${DEFAULT}\n${own}[rules.allowlist]\n${MATCH}`,
    `${DEFAULT}\n${own}[[rules.allowlists]]\nregexes = ['''y''']\n[[rules.allowlists]]\n${MATCH}`,
    `${DEFAULT}\n${own}[[rules.allowlists]]\nregexTarget = "match"\npaths = ['''^vendor/''']\n`,
    // R113 review, gemini-3: every table gitleaks may read an allowlist from, as one table or many, at the top and on a rule.
    `${DEFAULT}\n[[allowlists]]\nregexes = ['''y''']\n[[allowlists]]\n${MATCH}`,
    `${DEFAULT}\n[allowlists]\n${MATCH}`,
    `${DEFAULT}\n${own}[rules.allowlists]\n${MATCH}`,
  ]) {
    expect(gitleaksRulesProblem(config), config).toContain('regexTarget = "match"');
  }
  // R113 review, gemini-2: a target the runtime has not shown reads the secret alone is refused, whatever its type.
  for (const target of ['"bogus"', '"match "', 'true', '1', '["match"]']) {
    for (const config of [`${DEFAULT}\n[allowlist]\nregexTarget = ${target}\nregexes = ['''x''']\n`, `${DEFAULT}\n${own}[[rules.allowlists]]\nregexTarget = ${target}\nregexes = ['''y''']\n`]) {
      expect(gitleaksRulesProblem(config), config).toContain('neither absent nor `secret`');
    }
  }
  // A line target is still refused for itself where both are held.
  expect(gitleaksRulesProblem(`${DEFAULT}\n${own}[[rules.allowlists]]\n${MATCH}[[rules.allowlists]]\nregexTarget = "line"\nregexes = ['''z''']\n`)).toContain('regexTarget = "line"');
  for (const target of ['', 'regexTarget = "secret"\n', 'regexTarget = ""\n']) {
    expect(gitleaksRulesProblem(`${DEFAULT}\n${own}[[rules.allowlists]]\n${target}regexes = ['''skip''']\n`)).toBeNull();
    expect(gitleaksRulesProblem(`${DEFAULT}\n[allowlist]\n${target}regexes = ['''skip''']\n`)).toBeNull();
  }
});
