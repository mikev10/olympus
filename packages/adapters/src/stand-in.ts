/**
 * Stand-in scanners: the `SecurityScanner` contract over a sandbox that runs
 * no image. Each is a `node` script run in the tree it scans, so the line's
 * security checks run on the stub sandbox, which spawns commands on the
 * host. They find only what a fixture seeds, and the graph builder declares
 * any scanner it does not attest unsafe, so no run on one goes above L1
 * (R17). They report in the format of the scanner they stand in for, and
 * are parsed by its parser, so the runtime reads them as it reads the real
 * reports.
 */
import {
  derivedText, gitleaksMatches, gitleaksRulesProblem, gitleaksSecrets, secretFingerprint, parseGitleaksReport, parseSemgrepReport, SCAN_PROOF_FILES, SECRET_SCANNER, semgrepRulesProblem, semgrepScanned,
  type SecurityScanner,
} from './security.js';
import { NPM_INSTALLER } from './install.js';
import type { DependencyInstaller } from './types.js';

/** A secret no real rule set matches and a seeded fixture can spell: `SEEDED-SECRET-` and twenty capitals or digits. */
export const SEEDED_SECRET = /SEEDED-SECRET-[A-Z0-9]{20}/;

/** Code the stand-in static-analysis scanner reports: a call to `eval`. */
export const SEEDED_SINK = /\beval\(/;

/** Not an image: a name no registry serves, at a digest of zeros, so a stand-in can never be mistaken for a pin. */
export const STAND_IN_SECRET_SCAN_IMAGE = `stand-in/secret-scan@sha256:${'0'.repeat(64)}`;
export const STAND_IN_STATIC_ANALYSIS_IMAGE = `stand-in/static-analysis@sha256:${'0'.repeat(64)}`;

/** How many bytes of a file the stand-in for gitleaks reads at a time, as gitleaks does. */
const READ = 10_000;

/**
 * Walks the working directory, skipping `node_modules` and VCS directories,
 * and prints each match of `pattern` on any line as `report` renders it. It
 * honours a `.gitleaksignore` in the tree it scans, as gitleaks does, so a
 * runtime that failed to remove one would be caught by the stand-in too.
 * Standing in for gitleaks it matches `READ` bytes of a file at a time, each
 * on its own, and gives the column gitleaks would: from 1 at the read's start
 * on the read's first line, and one more than the place on any later line
 * (R119). Standing in for Semgrep it reads a file whole.
 */
function script(pattern: RegExp, report: 'gitleaks' | 'semgrep'): string {
  return [
    "const fs = require('node:fs'); const path = require('node:path');",
    `const pattern = new RegExp(${JSON.stringify(pattern.source)}, 'g');`,
    "const skip = new Set(['node_modules', '.git', '.hg', '.sl', '.svn']);",
    "const ignored = new Set(fs.existsSync('.gitleaksignore') ? fs.readFileSync('.gitleaksignore', 'utf8').split(/\\r?\\n/).filter(Boolean) : []);",
    'const found = []; const read = [];',
    'const walk = (dir) => {',
    '  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {',
    '    const file = path.join(dir, entry.name);',
    '    if (entry.isDirectory()) { if (!skip.has(entry.name)) walk(file); continue; }',
    '    if (!entry.isFile()) continue;',
    "    const rel = path.relative('.', file).split(path.sep).join('/'); read.push(rel);",
    "    const bytes = fs.readFileSync(file); let before = 0;",
    `    for (let at = 0; at < bytes.length; at += ${report === 'gitleaks' ? String(READ) : 'bytes.length'}) {`,
    `      const text = bytes.subarray(at, at + ${report === 'gitleaks' ? String(READ) : 'bytes.length'}).toString('latin1');`,
    '      for (const m of text.matchAll(pattern)) {',
    "        const newline = m.index === 0 ? -1 : text.lastIndexOf('\\n', m.index - 1);",
    "        const line = text.slice(newline + 1).split(/\\r?\\n/)[0];",
    "        found.push({ rel, line: before + text.slice(0, m.index).split('\\n').length, first: newline === -1, place: m.index - newline, text: line, match: m[0] });",
    '      }',
    "      before += text.split('\\n').length - 1;",
    '    }',
    '  }',
    '};',
    "walk('.');",
    report === 'gitleaks'
      ? "process.stdout.write(JSON.stringify(found.filter((f) => !ignored.has(`${f.rel}:seeded-secret:${f.line}`)).map((f) => ({ RuleID: 'seeded-secret', File: f.rel, StartLine: f.line, StartColumn: f.first ? f.place : f.place + 1, Match: f.match, Secret: f.match }))));"
      : "process.stdout.write(JSON.stringify({ results: found.map((f) => ({ check_id: 'seeded-sink', path: f.rel, start: { line: f.line, col: f.place }, extra: { lines: f.text } })), errors: [], paths: { scanned: read } }));",
  ].join('\n');
}

const STAND_IN_PROOF = ['SEEDED', 'SECRET', derivedText('stand-in proof', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 20)].join('-');

/** Stands in for gitleaks: the same markers, in-tree files, and report format, over `SEEDED_SECRET`. */
export const STAND_IN_SECRET_SCANNER: SecurityScanner = {
  kind: 'secret-scan',
  image: STAND_IN_SECRET_SCAN_IMAGE,
  markers: SECRET_SCANNER.markers,
  inTreeConfig: SECRET_SCANNER.inTreeConfig,
  defaultConfig: SECRET_SCANNER.defaultConfig,
  rulesProblem: gitleaksRulesProblem,
  // The stand-in reads no rules, and is given the same ones the real scanner is, so the line writes what it writes for the real one.
  ownRules: SECRET_SCANNER.ownRules,
  ownInTree: [],
  // The shape this stand-in finds, seeded as the real scanner's is, so a run on it is held to the same proof (D-R80-05).
  proof: Object.freeze({ files: SCAN_PROOF_FILES, text: `${STAND_IN_PROOF}\n`, fingerprint: secretFingerprint('seeded-secret', STAND_IN_PROOF), read: READ }),
  scanned: null,
  coverage: null,
  configFile: SECRET_SCANNER.configFile,
  invocation: () => ['node', '-e', script(SEEDED_SECRET, 'gitleaks')],
  completed: [0],
  parse: parseGitleaksReport,
  matches: gitleaksMatches,
  secrets: gitleaksSecrets,
};

/** Stands in for Semgrep: its markers and report format, over `SEEDED_SINK`. Its rules are pinned, and it reads none of them. */
export const STAND_IN_STATIC_ANALYSIS_SCANNER: SecurityScanner = {
  kind: 'static-analysis',
  image: STAND_IN_STATIC_ANALYSIS_IMAGE,
  markers: ['nosem'],
  inTreeConfig: ['.semgrepignore'],
  defaultConfig: null,
  rulesProblem: semgrepRulesProblem,
  ownRules: null,
  ownInTree: [],
  proof: null,
  // It lists every file it read, as Semgrep's report does, so a run on it is held to the same account (D-R80-05).
  scanned: semgrepScanned,
  coverage: null,
  configFile: 'rules.yaml',
  invocation: () => ['node', '-e', script(SEEDED_SINK, 'semgrep')],
  completed: [0],
  parse: parseSemgrepReport,
  matches: null,
};

/**
 * A stand-in for npm's install over a sandbox that runs no image (R34): a
 * `node` script that reads `package-lock.json` in the install's working
 * directory and copies each package it pins, by install path, from
 * `registry`, a directory on the host laid out as an installed tree. A
 * package the registry does not hold fails the install. It is selected by
 * the lockfile npm's is, so the runtime plans, refuses, and records it as
 * it does npm's; the graph builder declares it unsafe, so no run on it goes
 * above L1. It fetches nothing and verifies no hash. A `link` entry is
 * written as npm writes one, a relative link to the directory it names, and
 * that directory's own entry installs nothing (R45).
 */
export function standInNpmInstaller(registry: string): DependencyInstaller {
  const script = [
    "const fs = require('node:fs'); const path = require('node:path');",
    `const registry = ${JSON.stringify(registry)};`,
    "const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));",
    "for (const key of Object.keys(lock.packages).filter((k) => k !== '')) {",
    '  const entry = lock.packages[key];',
    "  if (entry.link === true) { fs.mkdirSync(path.dirname(key), { recursive: true }); fs.symlinkSync(path.relative(path.dirname(key), entry.resolved), key, 'dir'); continue; }",
    "  if (!key.startsWith('node_modules/') && !key.includes('/node_modules/')) continue;",
    '  const from = path.join(registry, ...key.split("/"));',
    "  if (!fs.existsSync(from)) { console.error(`stand-in registry holds no ${key}`); process.exit(1); }",
    '  fs.cpSync(from, key, { recursive: true, verbatimSymlinks: true });',
    '}',
  ].join('\n');
  return Object.freeze({ ...NPM_INSTALLER, image: STAND_IN_INSTALL_IMAGE, steps: Object.freeze([Object.freeze(['node', '-e', script] as const)] as const) });
}

/** Not an image, as the stand-in scanners' are not. */
export const STAND_IN_INSTALL_IMAGE = `stand-in/install@sha256:${'0'.repeat(64)}`;

/**
 * A `package-lock.json` (lockfile version 3) pinning `packages`, each by
 * install path, from the npm registry and under a well-formed hash: a
 * lockfile the runtime's hash rule accepts, for a fixture that installs with
 * the stand-in.
 */
export function hashedLockfile(name: string, packages: readonly string[]): string {
  const entries: Record<string, unknown> = { '': { name } };
  for (const key of packages) {
    const pkg = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    entries[key] = { version: '1.0.0', resolved: `https://registry.npmjs.org/${pkg}/-/${pkg.split('/').at(-1) ?? pkg}-1.0.0.tgz`, integrity: `sha512-${'A'.repeat(86)}==` };
  }
  return `${JSON.stringify({ name, lockfileVersion: 3, requires: true, packages: entries }, null, 2)}\n`;
}
