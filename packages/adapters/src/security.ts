/**
 * The scanners a security check runs (R17). Each is declared once, here: the
 * image it is pinned to, the arguments the runtime runs it with, the inline
 * suppression markers its grammar has, the in-tree files it reads whatever
 * it is told, and how its report becomes findings. A manifest pins the image
 * and the rules; nothing in a manifest or a repository chooses the
 * arguments (D-R17-01).
 *
 * A finding's fingerprint is derived here from the report's fields, never
 * read from the scanner's own: gitleaks fingerprints by line, so a moved line
 * would read as a new finding (D-R17-02).
 *
 * A scan that could find nothing is not a clean scan (R80, I5). A secret
 * scanner declares a secret the runtime seeds into the copy it scans, and a
 * report without it is refused; a static-analysis scanner's report says what
 * it scanned, and one that read none of the tree's source is refused.
 *
 * Nor is a scan that read part of the tree (R83). The secret is seeded once
 * at the root and once for every source extension under a directory, so a
 * path allowlist that hides source hides a seed; and a static-analysis
 * report that leaves one source file out of what it scanned is refused.
 *
 * And a scan is held to what the tree holds (R85). The secret is put at the
 * path of every file, in a tree of its own, so a path the rules hide is
 * named; a static-analysis scanner's rules are run as language rules and
 * text rules apart, so a rule that reads every file as text does not stand
 * in for one that parses it; and source is named by the file, whatever
 * manifest the tree has.
 */
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { Finding, SecurityCheckKind } from '@olympus-ai/integrity';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { GENERIC_SECRET_RULE, SECRET_SCAN_DEFAULT_RULES } from './secret-rules.js';

export interface SecurityScanner {
  readonly kind: SecurityCheckKind;
  /** `name@sha256:<digest>`: the only image a check of this scanner's kind may pin. */
  readonly image: string;
  /**
   * Inline markers that suppress a finding in this scanner's grammar,
   * matched case-insensitively as substrings of a line the diff added. Each
   * is a failure of its own whatever the scanner does with it (D-R17-04).
   */
  readonly markers: readonly string[];
  /**
   * Files, by base name, the scanner reads from the tree it scans whatever
   * its arguments say. The runtime removes every one from the copy it scans
   * (D-R17-03).
   */
  readonly inTreeConfig: readonly string[];
  /**
   * The rules a check that pins `config: null` runs with, as the text of a
   * configuration file that defers to the image's own; `null` when the
   * scanner has no rules of its own, and a check of it must pin some.
   */
  readonly defaultConfig: string | null;
  /**
   * Why rules a check or a policy pins hold nothing this scanner would run,
   * as a phrase that completes "its rules …", or null where they hold at
   * least one rule. A scan over no rule finds nothing whatever the tree
   * holds, so it is refused before it runs rather than read as clean (I5,
   * R47). It reads the rules as the scanner's own format and counts them; it
   * does not judge what a rule matches.
   */
  rulesProblem(config: string): string | null;
  /**
   * The rules a scan pinned to `config` is given: `config` with rules of the
   * runtime's own added, or undefined where they cannot be, which is a scan
   * that does not run (I5); null for a scanner the runtime adds no rule to.
   * Every run of the scanner is given them, the proof's included (R118).
   */
  readonly ownRules: ((config: string) => string | undefined) | null;
  /**
   * Files the runtime writes at the root of the copy it scans, after it sets
   * the tree's own of those names aside. Each name is one of `inTreeConfig`:
   * where the scanner falls back to a list of its own when the file is
   * absent, the runtime's file is what keeps it from skipping anything
   * (R80).
   */
  readonly ownInTree: ReadonlyArray<{ readonly name: string; readonly text: string }>;
  /**
   * The files the runtime seeds in the copy, as `/`-separated paths from its
   * root, each holding a secret the scanner's default rules report, or null
   * for a scanner that finds no secrets. `fingerprint` is the finding its
   * default rule makes of that secret. A report with no such finding at any
   * one of `files` came from rules that cannot find it there, and is
   * refused: another finding there, such as one a rule of the
   * configuration's own makes of the text beside the secret, proves nothing
   * (codex-3). One file is at the root and the rest are under one directory,
   * one for each source extension, so rules that skip a subdirectory or a
   * kind of source skip a seed (R83). They are laid in a tree of the
   * runtime's own beside the same secret after the bytes of every file the
   * scanned copy holds, at its path, so the copy holds no seed and no
   * finding of the runtime's is in its report (R85, R94). `read` is how many
   * bytes of a file the scanner reads, and judges the type of, at a time: a
   * file it stops reading for its bytes is cut in the copy into windows of
   * one read each (R94). A wrong value is refused by the proof, never
   * trusted.
   */
  readonly proof: { readonly files: readonly string[]; readonly text: string; readonly fingerprint: string; readonly read: number } | null;
  /**
   * The files `stdout` reports as scanned, as the tree names them, or
   * undefined when the report does not say; null for a scanner whose report
   * never does. Read from the scanner's own account, never from its exit
   * code (R80).
   */
  readonly scanned: ((stdout: string) => string[] | undefined) | null;
  /**
   * How a scan is held to a rule of each file's own language, or null for a
   * scanner whose one report is its account (R85, D-R85-02). `split` gives
   * the rules as two rule sets, the rules that parse a language and the
   * rules that read any file as text, each null where the rules hold none
   * of that kind, or undefined where they cannot be read. `parsedAs` gives
   * the name under which a language rule parses a source file at `path`,
   * whose first line is `firstLine`, in the same directory, undefined where
   * its own name is one, or null where no name can be given and the scan is
   * refused (R93): the runtime gives the file that name in its copy for the
   * language rules' scan, and reports what they find at the file's own
   * path. A source file a language rule did not list as scanned is refused,
   * whatever a text rule read.
   */
  readonly coverage: {
    readonly split: (config: string) => { readonly language: string | null; readonly text: string | null } | undefined;
    readonly parsedAs: (path: string, firstLine: string) => string | null | undefined;
  } | null;
  /** The base name the rules are written under in the sandbox: each scanner reads its configuration's format from the extension. */
  readonly configFile: string;
  /** The argument vector, run from the root of the tree it scans, with its rules at `config` in the sandbox. */
  invocation(config: string): readonly [string, ...string[]];
  /** The exit codes of a scan that ran to its end, findings or none. Any other exit is not a report. */
  readonly completed: readonly number[];
  /**
   * The findings `stdout` reports, or undefined when it is not a whole
   * report: never an empty list for a report it could not read (I5). Where
   * `matches` is declared each finding's `column` is null here, and the
   * runtime gives it once it has found the place (R119).
   */
  parse(stdout: string): Finding[] | undefined;
  /**
   * What each finding matched and where the report puts it, for the runtime
   * to find the place in the bytes the scanner read (R119), or undefined
   * when it is not a whole report; null for a scanner whose report already
   * counts a finding's column from the start of its line in the file. The
   * scanner reads a file `proof.read` bytes at a time and knows no more of
   * a line than the read it is in, so its own column says where a finding is
   * only together with which read it was in, which its report does not say.
   */
  readonly matches: ((stdout: string) => ReportedMatch[] | undefined) | null;
  /**
   * Each secret `stdout` reports, with its value, or undefined when it is
   * not a whole report (R41). The runtime holds the value in memory to
   * replace it in every record it writes, and never stores it. Optional: a
   * scanner that does not report what it matched cannot have a path it
   * names redacted, and the runtime refuses to record one on its word (I5).
   */
  secrets?(stdout: string): ScannedSecret[] | undefined;
}

/**
 * One match a secret scanner reports, before the runtime has found its place
 * (R119). It holds the secret's value: the runtime looks for it in the bytes
 * that were scanned, and never stores it.
 */
export interface ReportedMatch {
  /** The finding `parse` makes of it. */
  readonly finding: Finding;
  /** The file it is in, as the scanned tree names it: `finding.location.path` before any secret in the name was replaced. */
  readonly file: string;
  /** The text the rule matched, without the newlines it began or ended with. A byte that is not UTF-8 is U+FFFD in it, one for each byte. */
  readonly text: string;
  /** The secret in `text`. */
  readonly secret: string;
  /** Bytes from the start of the scanner's read to the match, for a line that began in an earlier read or at the read's first byte. */
  readonly fromRead: number;
  /** Bytes from the start of the match's line to the match, for a line that began after the read's first byte; -1 for a match that begins on the newline before the line. */
  readonly fromLine: number;
}

/** One secret a scanner matched: its value, and the fingerprint a record holds in its place. */
export interface ScannedSecret {
  readonly rule: string;
  readonly secret: string;
  readonly fingerprint: string;
}

/** gitleaks 8.21.2, pinned by digest. R1's secret probe runs the same image (D-R17-01). */
export const SECRET_SCAN_IMAGE = 'zricethezav/gitleaks@sha256:0e99e8821643ea5b235718642b93bb32486af9c8162c8b8731f7cbdc951a7f46';

/** Semgrep 1.95.0, pinned by digest. It runs the rules a check pins and fetches none: `verify` has no egress. */
export const STATIC_ANALYSIS_IMAGE = 'semgrep/semgrep@sha256:30e6afa99ebd8e7b4115d4904898108eb4bf77025819e9263f09cf14e6f6e549';

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `table` with every key in lower case, or undefined where two of its keys differ only in case. */
function folded(table: Record<string, unknown>): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(table)) {
    const lower = key.toLowerCase();
    if (Object.hasOwn(out, lower)) return undefined;
    out[lower] = value;
  }
  return out;
}

/** Whether `value` is a non-empty list whose every entry is a table with an `id`: what both scanners call their rules. */
function ruleList(value: unknown): 'none' | 'malformed' | 'some' {
  if (value === undefined || value === null) return 'none';
  if (!Array.isArray(value)) return 'malformed';
  if (value.length === 0) return 'none';
  return value.every((rule) => isTable(rule) && typeof rule.id === 'string' && rule.id !== '') ? 'some' : 'malformed';
}

const TWO_CASES = 'hold two keys that differ only in case, which gitleaks reads as one';

/**
 * What is refused of the allowlists of a table whose keys are folded to
 * lower case, under `allowlist` or in `allowlists`: one whose keys differ
 * only in case, which gitleaks reads as one, or one whose `regexTarget` is
 * `line` (R94, D-R94-04) or `match` (R113, D-R113-02) in any case. Either
 * reads more than the secret: the line, or the rule's whole match, which for
 * a rule like `generic-api-key` holds the name written before the secret.
 * With no target, `secret` or `""`, the pinned gitleaks reads the secret
 * alone; any other target, of any type, is refused, since nothing shows
 * what it reads (R113 review, gemini-2). Null where none of these is held.
 */
function allowlistProblem(table: Record<string, unknown>): string | null {
  const many: unknown = table.allowlists;
  const lists: unknown[] = [table.allowlist, ...(Array.isArray(many) ? (many as unknown[]) : [many])];
  const keys = lists.filter(isTable).map(folded);
  if (keys.includes(undefined)) return TWO_CASES;
  const targets = keys.map((list) => (typeof list?.regextarget === 'string' ? list.regextarget.toLowerCase() : list?.regextarget));
  if (targets.includes('line')) {
    return 'hold an allowlist with `regexTarget = "line"`, which lets text written beside a secret hide it, as an inline marker the runtime does not honour would';
  }
  if (targets.includes('match')) {
    return 'hold an allowlist with `regexTarget = "match"`, which reads the rule\'s whole match, so text written beside a secret can hide it, as an inline marker the runtime does not honour would';
  }
  // Only an absent target, `secret` and `""` were shown on the pinned image to read the secret alone; any other is refused, whatever its type (R113 review, gemini-2).
  if (targets.some((target) => target !== undefined && target !== 'secret' && target !== '')) {
    return 'hold an allowlist whose `regexTarget` is neither absent nor `secret`, so nothing shows it reads the secret alone';
  }
  return null;
}

/**
 * A gitleaks configuration's rules: the image's default set, which it must
 * extend with `[extend] useDefault = true`, and any `[[rules]]` of its own
 * beside them. With neither, gitleaks 8.21.2 exits 0 with `[]` over any tree
 * (run for R47), which would read as a tree holding no secret. With its own
 * rules alone it may find nothing the default rules report, so the secret
 * the runtime seeds could not show that it finds anything (R80).
 */
export function gitleaksRulesProblem(config: string): string | null {
  let document: Record<string, unknown>;
  try {
    document = parseToml(config);
  } catch {
    return 'are not TOML';
  }
  // gitleaks reads a key in any case, so what is refused is read that way too: `[[RULES]]` replaces a default rule as `[[rules]]` does (R85 review, gemini-1).
  const top = folded(document);
  const extend = top !== undefined && isTable(top.extend) ? folded(top.extend) : {};
  const own = top !== undefined && Array.isArray(top.rules) ? top.rules.map((rule: unknown) => (isTable(rule) ? folded(rule) : rule)) : top?.rules;
  if (top === undefined || extend === undefined || (Array.isArray(own) && own.includes(undefined))) return TWO_CASES;
  const rules = ruleList(own);
  if (rules === 'malformed') return 'hold an entry under `rules` that is not a rule with an id';
  // The seeded secret is one default rule's, so it shows nothing of a default rule that is gone (R85, D-R85-06).
  const off = extend.disabledrules;
  if (off !== undefined && !(Array.isArray(off) && off.length === 0)) return 'turn rules of the default set off with `extend.disabledRules`, so nothing shows the default set finds what they report';
  const defaults = new Set(SECRET_SCAN_DEFAULT_RULES);
  const replaced = (Array.isArray(own) ? own : []).map((rule: unknown) => (isTable(rule) ? rule.id : undefined)).find((id) => typeof id === 'string' && defaults.has(id));
  if (typeof replaced === 'string') return `hold a rule under the id of the default rule ${replaced}, which replaces it, so nothing shows the default set finds what that rule reports`;
  // The runtime's rule is written beside the rules admitted, and a rule under its id would be merged into it, with its allowlists (R118).
  const ownId = GENERIC_SECRET_RULE.id;
  if ((Array.isArray(own) ? own : []).some((rule: unknown) => isTable(rule) && rule.id === ownId)) {
    return `hold a rule under the id of the runtime's rule ${ownId}, which replaces it, so nothing shows a generic secret is reported whatever its key is named`;
  }
  const allowed = [top, ...(Array.isArray(own) ? own.filter(isTable) : [])].map(allowlistProblem).find((problem) => problem !== null);
  if (allowed !== undefined) return allowed;
  if (gitleaksWithOwnRules(config) === undefined) return `cannot be written out again with the runtime's rule ${ownId} beside them, so no scan could run them`;
  if (isTable(document.extend) && document.extend.useDefault === true) return null;
  return rules === 'some' ? 'do not extend the default set, so nothing shows they can find a secret' : 'hold no rule and do not extend the default set';
}

/**
 * `config` with the runtime's copy of `generic-api-key` added to its rules
 * (R118), written out again, or undefined where the rule cannot be added: a
 * document that is not TOML, two keys that differ only in case, `rules` that
 * is not a list, a rule already under the runtime's id, or a document the
 * writer refuses, as it does one nested 1,000 tables deep. Undefined is a
 * scan that does not run (I5). The rule is added to the parsed document under
 * whatever case its `rules` key has, never appended as text: beside an inline
 * `rules` list a `[[rules]]` table is not TOML, and beside `[[RULES]]` it
 * would be a second key that gitleaks reads as the same one (D-R118-02). It
 * does not judge the rest of the rules; admission does (`gitleaksRulesProblem`).
 */
export function gitleaksWithOwnRules(config: string): string | undefined {
  let document: Record<string, unknown>;
  try {
    document = parseToml(config);
  } catch {
    return undefined;
  }
  const keys = Object.keys(document).filter((key) => key.toLowerCase() === 'rules');
  if (keys.length > 1) return undefined;
  const key = keys[0] ?? 'rules';
  const rules: unknown = document[key] ?? [];
  if (!Array.isArray(rules)) return undefined;
  if (rules.some((rule: unknown) => isTable(rule) && Object.entries(rule).some(([k, v]) => k.toLowerCase() === 'id' && v === GENERIC_SECRET_RULE.id))) return undefined;
  const { id, regex, entropy, keywords, stopwords } = GENERIC_SECRET_RULE;
  // The stopwords are the default rule's allowlist's, which read the secret alone; its regexes, which read the match, are not (R113).
  document[key] = [...(rules as unknown[]), { id, regex, entropy, keywords: [...keywords], allowlist: { stopwords: [...stopwords] } }];
  try {
    return stringifyToml(document);
  } catch {
    // Tables nested past the writer's limit are read and cannot be written.
    return undefined;
  }
}

/** Semgrep's rules: a `rules` list of at least one rule. Over `rules: []` Semgrep 1.95.0 exits 7 naming no rule file (run for R47). */
export function semgrepRulesProblem(config: string): string | null {
  let document: unknown;
  try {
    document = parseYaml(config, { maxAliasCount: 0 });
  } catch {
    return 'are not YAML';
  }
  if (!isTable(document)) return 'are not a mapping with a `rules` list';
  const rules = ruleList(document.rules);
  if (rules === 'malformed') return 'hold an entry under `rules` that is not a rule with an id';
  return rules === 'some' ? null : 'hold no rule';
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** A report path as the tree names it: forward slashes, no leading `./`, no sandbox mount prefix. */
export function treeRelative(path: string): string {
  let p = path.replace(/\\/g, '/');
  if (p.startsWith('/workspace/')) p = p.slice('/workspace/'.length);
  while (p.startsWith('./')) p = p.slice(2);
  return p;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * A secret's fingerprint: its rule and its value, and not its path or line,
 * so the same credential is the same finding wherever it moves (D-R17-02).
 * Only the hash leaves this function; the value is never stored.
 */
export function secretFingerprint(rule: string, secret: string): string {
  return sha256(`secret-scan\0${rule}\0${secret}`);
}

/** A static-analysis finding's fingerprint: its rule, its file, and the code it matched with whitespace collapsed, and not its line. */
export function staticFingerprint(rule: string, path: string, lines: string): string {
  return sha256(`static-analysis\0${rule}\0${path}\0${lines.trim().replace(/\s+/g, ' ')}`);
}

/**
 * gitleaks' JSON report: an array of findings, each with `RuleID`, `File`,
 * `StartLine`, and the unredacted `Secret`. A file's name is the agent's to
 * choose, so every secret the report holds is replaced in every path by its
 * fingerprint, and a credential named in a path never leaves with it (codex-4).
 * No finding has its place yet: gitleaks' column is counted inside one of its
 * reads, and the runtime finds the place from it (`gitleaksMatches`, R119).
 */
export function parseGitleaksReport(stdout: string): Finding[] | undefined {
  return gitleaksMatches(stdout)?.map((m) => m.finding);
}

/**
 * What a gitleaks report says of each match (R119). Its `StartColumn` is
 * where the rule's whole match starts, not the secret in it, in bytes. As run
 * on the pinned image, it counts from 1 at the read's first byte on the
 * read's first line, and from 1 at the newline before the line on every later
 * one, so there it is one more than the place on the line
 * (`detect/location.go` at v8.21.2).
 */
export function gitleaksMatches(stdout: string): ReportedMatch[] | undefined {
  const found = gitleaksEntries(stdout);
  if (found === undefined) return undefined;
  const redact = (path: string): string => found.reduce((p, f) => p.split(f.secret).join(`[redacted:${f.fingerprint}]`), path);
  return found.map((f) => {
    const file = treeRelative(f.file);
    return {
      finding: { rule: f.rule, location: { path: redact(file), line: f.line, column: null }, fingerprint: f.fingerprint },
      file, text: f.text, secret: f.secret, fromRead: f.column - 1, fromLine: f.column - 2,
    };
  });
}

/** A number a report counts from 1. */
function isPlace(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/** Each entry of a gitleaks report, or undefined when any is not one. */
function gitleaksEntries(stdout: string): Array<{ rule: string; file: string; line: number; column: number; text: string; secret: string; fingerprint: string }> | undefined {
  const report = parseJson(stdout);
  if (!Array.isArray(report)) return undefined;
  const found: Array<{ rule: string; file: string; line: number; column: number; text: string; secret: string; fingerprint: string }> = [];
  for (const entry of report) {
    if (!isRecord(entry)) return undefined;
    const { RuleID: rule, File: file, StartLine: line, StartColumn: column, Match: text, Secret: secret } = entry;
    if (typeof rule !== 'string' || typeof file !== 'string' || !isPlace(line) || !isPlace(column) || typeof text !== 'string' || typeof secret !== 'string') return undefined;
    // A redacted report has nothing to fingerprint, and every secret in it would collide.
    if (secret === '' || secret === 'REDACTED') return undefined;
    found.push({ rule, file, line, column, text, secret, fingerprint: secretFingerprint(rule, secret) });
  }
  // The runtime's copy of `generic-api-key` reports what the default rule does and more; where both report one match it is
  // one finding, under the default rule's id, so a value reported today keeps its fingerprint (R118).
  const reported = new Set(found.filter((f) => f.rule === DEFAULT_GENERIC_RULE).map(matchKey));
  return found.filter((f) => f.rule !== GENERIC_SECRET_RULE.id || !reported.has(matchKey(f)));
}

/** The default set's rule whose allowlist reads its whole match, and of which the runtime runs a copy without it (R118). */
const DEFAULT_GENERIC_RULE = 'generic-api-key';

/** One match of one rule's regex: two rules with the same regex report it at the same place with the same secret. */
function matchKey(f: { readonly file: string; readonly line: number; readonly column: number; readonly secret: string }): string {
  return JSON.stringify([f.file, f.line, f.column, f.secret]);
}

/** The secrets a gitleaks report holds, each once, with the fingerprint `parseGitleaksReport` gives its finding (R41). */
export function gitleaksSecrets(stdout: string): ScannedSecret[] | undefined {
  const found = gitleaksEntries(stdout);
  if (found === undefined) return undefined;
  const once = new Map<string, ScannedSecret>();
  for (const f of found) once.set(f.fingerprint, { rule: f.rule, secret: f.secret, fingerprint: f.fingerprint });
  return [...once.values()];
}

/**
 * Semgrep's JSON report. A scan that reports an error skipped what the error
 * names, so it is not a whole report and none of it is read (I5). Semgrep
 * counts a column in bytes from 1 at the start of the line in the file, as a
 * finding's place is counted (run on the pinned image for R119).
 */
export function parseSemgrepReport(stdout: string): Finding[] | undefined {
  const report = parseJson(stdout);
  if (!isRecord(report) || !Array.isArray(report.results) || !Array.isArray(report.errors)) return undefined;
  if (report.errors.length > 0) return undefined;
  const findings: Finding[] = [];
  for (const entry of report.results) {
    if (!isRecord(entry) || !isRecord(entry.start) || !isRecord(entry.extra)) return undefined;
    const { check_id: rule, path } = entry;
    const { line, col: column } = entry.start;
    const { lines } = entry.extra;
    if (typeof rule !== 'string' || typeof path !== 'string' || !isPlace(line) || !isPlace(column) || typeof lines !== 'string') return undefined;
    // Semgrep withholds the matched code from a scan with no login; such a report cannot be fingerprinted.
    if (lines === 'requires login') return undefined;
    const relative = treeRelative(path);
    findings.push({ rule, location: { path: relative, line, column }, fingerprint: staticFingerprint(rule, relative, lines) });
  }
  return findings;
}

/**
 * What `paths.scanned` of Semgrep's JSON report lists: every file a rule was
 * run over, whether or not it matched (run for R80). Undefined where the
 * report holds no such list.
 */
export function semgrepScanned(stdout: string): string[] | undefined {
  const report = parseJson(stdout);
  if (!isRecord(report) || !isRecord(report.paths) || !Array.isArray(report.paths.scanned)) return undefined;
  const scanned: string[] = [];
  for (const path of report.paths.scanned) {
    if (typeof path !== 'string') return undefined;
    scanned.push(treeRelative(path));
  }
  return scanned;
}

/**
 * Semgrep's languages that read a file as text whatever it is. A rule naming
 * only these lists every file as scanned, so it is run apart from the rules
 * that parse a language (R85, D-R85-02). Matched in lower case.
 */
const TEXT_LANGUAGES: ReadonlySet<string> = new Set(['regex', 'generic', 'none']);

/**
 * Semgrep's rules as the rules that parse a language and the rules that read
 * text, each a rule set of its own or null where there is none. A rule that
 * names no language, or mixes the two kinds, stays with the language rules:
 * the pinned Semgrep refuses to load a mix, and a scan it refused is no
 * report (I5). Undefined where the rules are not a mapping with a `rules`
 * list.
 */
export function semgrepParts(config: string): { readonly language: string | null; readonly text: string | null } | undefined {
  let document: unknown;
  try {
    document = parseYaml(config, { maxAliasCount: 0 });
  } catch {
    return undefined;
  }
  if (!isTable(document) || !Array.isArray(document.rules)) return undefined;
  const language: unknown[] = [];
  const text: unknown[] = [];
  for (const rule of document.rules as unknown[]) {
    const named: unknown[] = isTable(rule) && Array.isArray(rule.languages) ? rule.languages : [];
    const asText = named.length > 0 && named.every((name) => typeof name === 'string' && TEXT_LANGUAGES.has(name.toLowerCase()));
    (asText ? text : language).push(rule);
  }
  const part = (rules: unknown[]): string | null => (rules.length === 0 ? null : stringifyYaml({ ...document, rules }));
  return { language: part(language), text: part(text) };
}

/** The extensions that are Node.js source, Python's and Go's: what a static-analysis scan must have read of a tree that holds a file of one (D-R80-01, D-R85-05, R51). */
export const NODE_SOURCE: readonly string[] = Object.freeze(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
export const PYTHON_SOURCE: readonly string[] = Object.freeze(['.py']);
export const GO_SOURCE: readonly string[] = Object.freeze(['.go']);

/** Every extension that is source, whatever manifest the tree has: a file is source by what it is (R85, D-R85-05). */
export const SOURCE_EXTENSIONS: readonly string[] = Object.freeze([...NODE_SOURCE, ...PYTHON_SOURCE, ...GO_SOURCE]);

/** The interpreters that run Node.js or Python source, as a script's first line names them; the last two with any version number. */
const SOURCE_INTERPRETER = /^(?:node|nodejs|deno|bun|ts-node|tsx|(?:python|pypy)\d*(?:\.\d+)*)$/;

/**
 * Whether `firstLine`, a file's first line, is `#!` naming an interpreter
 * that runs source the runtime knows, directly or through `env`. A script
 * with no extension is source by this line alone (R85, D-R85-05).
 */
export function namesSourceInterpreter(firstLine: string): boolean {
  return sourceInterpreters(firstLine).length > 0;
}

/**
 * The interpreter `firstLine` names, by its base name, as
 * `namesSourceInterpreter` reads it, or undefined where it names none. Under
 * `env` it is the first word that names one.
 */
export function sourceInterpreter(firstLine: string): string | undefined {
  return sourceInterpreters(firstLine)[0];
}

/**
 * Every interpreter `firstLine` names, by base name, in order: the first
 * word alone, or under `env` every word that names one. Which word `env`
 * runs is not worked out, so `env -S -u node python3`, which runs Python,
 * names both (R93 review, codex-1 and gemini-1). `-S` is read in its long
 * form, `--split-string=`, and at the end of a cluster of short options such
 * as `-iS` (R93 review, gemini-2).
 */
export function sourceInterpreters(firstLine: string): string[] {
  if (!firstLine.startsWith('#!')) return [];
  const words = firstLine.slice(2).trim().split(/\s+/);
  const [first = ''] = words;
  if (posix.basename(first) !== 'env') return SOURCE_INTERPRETER.test(posix.basename(first)) ? [posix.basename(first)] : [];
  // `env` takes options, some with a word of their own (`-u NAME`, `-C DIR`), assignments, and a `-S` string, quoted or
  // joined to it, before the command it runs. Which word is the command is not worked out: the line is source where any
  // word but an assignment names an interpreter, so `env -u node sh` is read as source too (R85 review, codex-2, gemini-4).
  return words.slice(1).flatMap((word) => {
    const bare = word.replace(/["']/g, '').replace(/^--split-string=/, '').replace(/^-[A-Za-z]*S/, '');
    return !bare.includes('=') && SOURCE_INTERPRETER.test(posix.basename(bare)) ? [posix.basename(bare)] : [];
  });
}

/** Which language an interpreter runs: Python, or JavaScript and TypeScript. */
const languageOf = (interpreter: string): 'python' | 'node' => (/^(?:python|pypy)/.test(interpreter) ? 'python' : 'node');
/** The runners that take TypeScript: a script one names is parsed as TypeScript, which reads JavaScript too. */
const TYPESCRIPT_RUNNERS: ReadonlySet<string> = new Set(['deno', 'bun', 'tsx', 'ts-node']);

/** The extensions the pinned Semgrep parses a file by, in lower case and no other (measured for R93, D-R93-03). */
const SEMGREP_PARSES: ReadonlySet<string> = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go']);

/**
 * The name under which the pinned Semgrep's language rules parse the source
 * file at `path`, undefined where its own name is one, or null where no
 * name can be given (R93, D-R93-03). The extension is appended and nothing
 * is replaced, so the name clashes with a file beside it only where the
 * tree already holds that very name: `mod.mts` is `mod.mts.ts`, `UP.TS` is
 * `UP.TS.ts`. Semgrep parses `.mts`, `.cts` and an extension in another case
 * under no language. A script named by its first line is named for its
 * interpreter, executable or not: Semgrep reads one naming `node` or
 * `python` only when it is executable, and one naming `deno`, `bun` or `tsx`
 * never, and whether the bit reaches the container turns on the host.
 *
 * Null where the first line names interpreters of two languages, or one of
 * a language other than the extension's: run directly, the file runs as its
 * first line says, and the language it would be parsed as is not known to
 * be the one it runs as (R93 review, codex-1, codex-2, gemini-1, gemini-3).
 */
export function semgrepParsedAs(path: string, firstLine: string): string | null | undefined {
  const interpreters = sourceInterpreters(firstLine);
  const languages = new Set(interpreters.map(languageOf));
  if (languages.size > 1) return null;
  const extension = posix.extname(path);
  const lower = extension.toLowerCase();
  if (SOURCE_EXTENSIONS.includes(lower)) {
    // No interpreter runs Go source, so a `.go` file whose first line names one runs as something else (R51).
    if (languages.size === 1 && (lower === '.go' || !languages.has(lower === '.py' ? 'python' : 'node'))) return null;
    if (extension === lower && SEMGREP_PARSES.has(lower)) return undefined;
    return `${path}${lower === '.mts' || lower === '.cts' ? '.ts' : lower}`;
  }
  if (interpreters.length === 0) return undefined;
  if (languages.has('python')) return `${path}.py`;
  return `${path}${interpreters.some((interpreter) => TYPESCRIPT_RUNNERS.has(interpreter)) ? '.ts' : '.js'}`;
}

/** The directory a file the default rules' own path allowlist hides is moved under in the copy, by number, so its bytes are scanned (R85, D-R85-04). A tree whose root holds the name is refused. */
export const SCAN_SET_ASIDE_DIR = 'runtime-scan-set-aside';

/** The file a secret scanner's proof is seeded in at the root. A tree that already holds the name is refused: there is no safe name to guess. */
export const SCAN_PROOF_FILE = 'runtime-scan-proof.txt';

/** The directory the proof is seeded under once for every source extension (R83). A tree whose root holds the name is refused, as for the file. */
export const SCAN_PROOF_DIR = 'runtime-scan-proof';

/**
 * Every path a secret scanner's proof is seeded at. A path allowlist that
 * spares the root hides the seeds under the directory, and one that names an
 * extension hides that extension's seed, whatever the tree's own stack is: a
 * change may write source of a kind the base holds none of (D-R83-01).
 */
export const SCAN_PROOF_FILES: readonly string[] = Object.freeze([SCAN_PROOF_FILE, ...SOURCE_EXTENSIONS.map((extension) => `${SCAN_PROOF_DIR}/proof${extension}`)]);

/** `length` characters of `alphabet`, derived from `label`: the same on every load, and written nowhere in source. */
export function derivedText(label: string, alphabet: string, length: number): string {
  const digest = createHash('sha512').update(label).digest();
  return Array.from({ length }, (_, i) => alphabet.charAt((digest[i % digest.length] ?? 0) % alphabet.length)).join('');
}

/**
 * A token of the shape gitleaks' default `github-pat` rule reports. It
 * grants nothing. It is derived rather than written, so no scan of this
 * source reports it, and derived rather than drawn at random, so a scan is
 * the same scan twice (D-R80-02).
 */
const PROOF_TOKEN = ['ghp', derivedText('secret-scan proof', 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 36)].join('_');
/** gitleaks 8.21.2 reads a file 10,000 bytes at a time and stops at the first read whose type is an application's (`detect/directory.go`, R94). */
const SECRET_PROOF = Object.freeze({ files: SCAN_PROOF_FILES, text: `TOKEN=${PROOF_TOKEN}\n`, fingerprint: secretFingerprint('github-pat', PROOF_TOKEN), read: 10_000 });

/**
 * gitleaks over the tree. `--config` always names the runtime's file, since
 * with none gitleaks reads `.gitleaks.toml` from the tree; it reads
 * `.gitleaksignore` from the tree whatever `--gitleaks-ignore-path` says, so
 * the runtime scans a copy without one (D-R17-03). `--ignore-gitleaks-allow`
 * reports a suppressed secret, and `--exit-code 0` makes a finding a report
 * rather than an error. No `--redact`: the fingerprint needs the value, and
 * the runtime never stores the stdout that carries it (D-R17-02).
 */
export const SECRET_SCANNER: SecurityScanner = {
  kind: 'secret-scan',
  image: SECRET_SCAN_IMAGE,
  markers: ['gitleaks:allow'],
  inTreeConfig: ['.gitleaksignore', '.gitleaks.toml'],
  defaultConfig: '[extend]\nuseDefault = true\n',
  rulesProblem: gitleaksRulesProblem,
  ownRules: gitleaksWithOwnRules,
  ownInTree: [],
  proof: SECRET_PROOF,
  scanned: null,
  coverage: null,
  configFile: 'gitleaks.toml',
  invocation: (config) => [
    'gitleaks', 'dir', '.', '--no-banner', '--log-level', 'error',
    '--config', config, '--gitleaks-ignore-path', posix.dirname(config), '--ignore-gitleaks-allow',
    '--report-format', 'json', '--report-path', '/dev/stdout', '--exit-code', '0',
  ],
  completed: [0],
  parse: parseGitleaksReport,
  matches: gitleaksMatches,
  secrets: gitleaksSecrets,
};

/**
 * Semgrep over the tree, with the pinned rules and nothing fetched.
 * `--disable-nosem` reports a suppressed finding, and `--no-git-ignore`
 * scans what `.gitignore` would hide; `.semgrepignore` is read from the tree
 * whatever it is told, so the runtime scans a copy without the tree's
 * (D-R17-03). With none at all Semgrep 1.95.0 applies a list of its own and
 * skips `test/`, `tests/`, `dist/`, `build/`, `vendor/` and `node_modules/`,
 * so the runtime writes an empty one, which skips nothing (run for R80).
 * `--max-target-bytes 0` lifts the size above which Semgrep skips a file
 * without an error: a source file over 1 MB was left out of the scan and of
 * its findings (gemini-1, run for R80).
 */
export const STATIC_ANALYSIS_SCANNER: SecurityScanner = {
  kind: 'static-analysis',
  image: STATIC_ANALYSIS_IMAGE,
  // `nosem` is a prefix of `nosemgrep`, so one substring covers both of Semgrep's spellings.
  markers: ['nosem'],
  inTreeConfig: ['.semgrepignore'],
  defaultConfig: null,
  rulesProblem: semgrepRulesProblem,
  ownRules: null,
  ownInTree: [{ name: '.semgrepignore', text: '' }],
  proof: null,
  scanned: semgrepScanned,
  coverage: { split: semgrepParts, parsedAs: semgrepParsedAs },
  configFile: 'rules.yaml',
  invocation: (config) => [
    'semgrep', 'scan', '--config', config, '--json', '--metrics=off', '--disable-version-check',
    '--disable-nosem', '--no-git-ignore', '--max-target-bytes', '0', '--quiet', '.',
  ],
  completed: [0],
  parse: parseSemgrepReport,
  matches: null,
};

/** Each declared marker on a line, matched case-insensitively. */
export function markersIn(line: string, markers: readonly string[]): string[] {
  const lower = line.toLowerCase();
  return markers.filter((marker) => lower.includes(marker.toLowerCase()));
}

/**
 * The fingerprints `after` has more of than `base` does, one entry per
 * occurrence over the base's count. Counted rather than set-compared, so a
 * finding the base had once and the change copies elsewhere is new
 * (D-A-SC-02).
 */
export function newFindings(base: readonly Finding[], after: readonly Finding[]): Finding[] {
  const remaining = new Map<string, number>();
  for (const f of base) remaining.set(f.fingerprint, (remaining.get(f.fingerprint) ?? 0) + 1);
  const added: Finding[] = [];
  for (const f of after) {
    const left = remaining.get(f.fingerprint) ?? 0;
    if (left > 0) remaining.set(f.fingerprint, left - 1);
    else added.push(f);
  }
  return added;
}
