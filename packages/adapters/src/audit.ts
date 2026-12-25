/**
 * The dependency audits the nightly sweep runs (R13a, D-R13a-06). Each is
 * declared once, here: the stack, the root files it reads, the image it is
 * pinned to, the arguments, and how its report becomes findings. A policy
 * names the one host its sandbox may reach and nothing else about it
 * (D-A-NR-04, D-A-NR-08).
 *
 * A report is read only when it is whole. An output that is not one, which
 * is what an unreachable advisory host produces, is never an empty list
 * (I5).
 */
import { createHash } from 'node:crypto';
import { requirementLines, requirementName } from './python/config.js';
import { PIP_INSTALLER, UV_INSTALLER } from './python/install.js';
import type { AuditFinding, AuditStack, DependencyAuditor, DependencyInstaller } from './types.js';

/** `node:22-bookworm-slim`, by digest: Node 22.23.2 and npm 10.9.8, the image the drivers are built from. */
export const DEPENDENCY_AUDIT_IMAGE = 'node@sha256:83f487e0a63425e5b4d146fb5e5be574bcbe1b7b843d3ebafdd95eaf7767a7e5';

/** The host `npm audit` and `pnpm audit` read advisories from. */
export const NPM_ADVISORY_HOST = 'registry.npmjs.org';

/** osv-scanner 2.2.2, pinned by digest: the Python audit (R47, A-R47-01). */
export const PYTHON_AUDIT_IMAGE = 'ghcr.io/google/osv-scanner@sha256:fd62daecbaaed24442031574540e8af6dbaf0ab0a3e28c626bec0dd235a28346';

/** The host osv-scanner asks, and the only one: it resolves nothing (`--no-resolve`). */
export const OSV_ADVISORY_HOST = 'api.osv.dev';

/**
 * pnpm 12.3.4 as pnpm publishes it, pinned by digest: the image the pnpm audit runs. It holds pnpm and no Node,
 * so the audit's sandbox fetches no tool, and its one request to the advisory host is the audit's (R87, D-R87-02).
 * It moves with `PNPM_AUDIT_VERSION`: the binary it holds is the one the install's hashed package fetches, and an
 * assertion fails when either moves alone.
 */
export const PNPM_AUDIT_IMAGE = 'ghcr.io/pnpm/pnpm@sha256:b81d53184f670fe19d1a33f9d5041907d314b31d596838e8133cbd83d45be043';

/** The pnpm an audit and an install run, by exact version: corepack would otherwise fetch the newest. */
export const PNPM_AUDIT_VERSION = '12.3.4';

/**
 * That pnpm as corepack is asked for it by the install, with the hash of the package
 * corepack fetches: one that hashes otherwise is not run (A-R84-01). The
 * package is pnpm's wrapper, which downloads the native binary on first use
 * and checks its registry signature.
 */
export const PNPM_PACKAGE = `pnpm@${PNPM_AUDIT_VERSION}+sha512.961aa41fb077da3a04a441d9f8e15ebc0c96da8ef710b2eb67bf9ee7cb0610eabd48f1fd85f51cffe73846785fa0f87c56a3a872a1d893f8446741b5cce45457`;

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

function fingerprint(stack: AuditStack, rule: string, name: string): string {
  return createHash('sha256').update(`${stack}\0${rule}\0${name}`).digest('hex');
}

const GHSA = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/u;

/**
 * An advisory's id as a rule: the GHSA id it carries, extracted and never the
 * field around it, else its numeric id under a fixed prefix. A field holding
 * text beside the id yields the id alone (codex-3, gemini-4).
 */
function ruleOf(url: unknown, ghsa: unknown, id: unknown): string | undefined {
  for (const field of [ghsa, url]) {
    const match = typeof field === 'string' ? GHSA.exec(field)?.[0] : undefined;
    if (match !== undefined) return match;
  }
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? `advisory-${String(id)}` : undefined;
}

/** A failed request, as npm and pnpm print one: the request, or a network error code. */
const REQUEST_FAILED = /request to |ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|getaddrinfo|socket hang up|\b40[37]\b/u;

/**
 * A failed advisory request as pnpm 12 prints one, on standard error, with
 * nothing on standard output (A-R84-01): the audit's own error code, and
 * under it a request that was not sent. Either alone is another failure: the
 * code also heads a response the host did send, and the words also describe
 * a request for something else (external review of R84, codex-4, gemini-3).
 * pnpm wraps the text in a drawn box, so it is read with the box removed.
 */
const PNPM_AUDIT_REQUEST = /\bERR_PNPM_AUDIT_BAD_RESPONSE\b/u;
const PNPM_NOT_SENT = /error sending request|dns error|tcp connect error|tunnel error/u;
function pnpmRequestFailed(stderr: string): boolean {
  const flat = stderr.replace(/[\u2500-\u257F\u25B6\u00D7]/gu, ' ').replace(/\s+/gu, ' ');
  return PNPM_AUDIT_REQUEST.test(flat) && PNPM_NOT_SENT.test(flat);
}

/**
 * Whether a report's own count of vulnerabilities agrees with its having no
 * advisory. pnpm 12 counts every vulnerability it was told of and lists only
 * those its settings did not tell it to ignore, so a report with a count and
 * no advisory is one something was left out of, never a clean one (run in
 * the pinned image; external review of R84, codex-3, gemini-2).
 */
function countsNothing(metadata: Record<string, unknown>): boolean {
  const counts = metadata.vulnerabilities;
  return isRecord(counts) && Object.values(counts).every((count) => count === 0);
}

/** Whether an output that is not a whole report says the advisory request failed. */
function unreachable(stdout: string, parsed: unknown): boolean {
  if (isRecord(parsed) && Object.hasOwn(parsed, 'error')) return REQUEST_FAILED.test(JSON.stringify(parsed));
  return REQUEST_FAILED.test(stdout);
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** The first line, 1-based, matching `pattern`; null where none does. */
function lineOf(text: string, pattern: RegExp): number | null {
  const lines = text.split(/\r?\n/u);
  const index = lines.findIndex((line) => pattern.test(line));
  return index === -1 ? null : index + 1;
}

/**
 * `npm audit --json --package-lock-only`: report version 2. Each vulnerable
 * package lists the advisories against it under `via`; a `via` that is a
 * string names another vulnerable package, which carries the advisory itself.
 * npm's check for a newer npm is a request to the same host, so it is turned
 * off: a connection to the advisory host is then the audit's own (R87).
 */
export const NPM_AUDITOR: DependencyAuditor = Object.freeze({
  stack: 'npm',
  lockfile: 'package-lock.json',
  files: Object.freeze(['package.json', 'package-lock.json']),
  image: DEPENDENCY_AUDIT_IMAGE,
  advisoryHost: NPM_ADVISORY_HOST,
  invocation: Object.freeze(['npm', 'audit', '--json', '--package-lock-only', '--fetch-retries=0', '--no-update-notifier'] as const),
  parse(stdout: string, exitCode: number, lockfileText: string) {
    const parsed = parseJson(stdout);
    if (!isRecord(parsed) || Object.hasOwn(parsed, 'error') || parsed.auditReportVersion !== 2 || !isRecord(parsed.vulnerabilities) || !isRecord(parsed.metadata)) {
      return { ok: false, unreachable: unreachable(stdout, parsed) } as const;
    }
    const vulnerable = parsed.vulnerabilities;
    const findings = new Map<string, AuditFinding>();
    for (const entry of Object.values(vulnerable)) {
      if (!isRecord(entry) || !Array.isArray(entry.via)) return { ok: false, unreachable: false } as const;
      for (const via of entry.via as unknown[]) {
        // A string names another vulnerable package, which carries the advisory; one the report does not hold leaves it partial (codex-1).
        if (typeof via === 'string') {
          if (!Object.hasOwn(vulnerable, via)) return { ok: false, unreachable: false } as const;
          continue;
        }
        if (!isRecord(via) || typeof via.name !== 'string') return { ok: false, unreachable: false } as const;
        const rule = ruleOf(via.url, undefined, via.source);
        if (rule === undefined) return { ok: false, unreachable: false } as const;
        const name = via.name;
        const print = fingerprint('npm', rule, name);
        if (findings.has(print)) continue;
        const line = lineOf(lockfileText, new RegExp(`"(?:[^"]*/)?node_modules/${escape(name)}"\\s*:\\s*\\{`, 'u'));
        findings.set(print, { rule, packageName: name, line, fingerprint: print });
      }
    }
    return judged(exitCode, [...findings.values()]);
  },
});

/**
 * npm and pnpm exit 0 with nothing found and 1 with findings. Any other exit,
 * or one that disagrees with the report, is not a whole report (codex-1).
 */
function judged(exitCode: number, findings: AuditFinding[]): { readonly ok: true; readonly findings: AuditFinding[] } | { readonly ok: false; readonly unreachable: false } {
  if (exitCode !== (findings.length === 0 ? 0 : 1)) return { ok: false, unreachable: false };
  return { ok: true, findings: findings.sort((a, b) => a.fingerprint.localeCompare(b.fingerprint)) };
}

/**
 * `pnpm audit --json`: `advisories` by id, each naming its module and the
 * versions found. The manifest is copied as written, and pnpm 12 refuses one
 * that pins another pnpm, so the audit is told not to hold the tree to its
 * own pin (`--pm-on-fail=ignore`, D-R84-02). A request that fails prints its
 * cause to standard error and nothing to standard output. It runs the pnpm
 * its image holds: fetched by corepack inside the sandbox, the download was
 * a connection to the advisory host before anything was asked (R87, #355).
 */
export const PNPM_AUDITOR: DependencyAuditor = Object.freeze({
  stack: 'pnpm',
  lockfile: 'pnpm-lock.yaml',
  files: Object.freeze(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']),
  image: PNPM_AUDIT_IMAGE,
  advisoryHost: NPM_ADVISORY_HOST,
  invocation: Object.freeze(['pnpm', 'audit', '--json', '--pm-on-fail=ignore'] as const),
  parse(stdout: string, exitCode: number, lockfileText: string, stderr: string) {
    const parsed = parseJson(stdout);
    if (!isRecord(parsed) || Object.hasOwn(parsed, 'error') || !isRecord(parsed.advisories) || !isRecord(parsed.metadata)) {
      return { ok: false, unreachable: unreachable(stdout, parsed) || pnpmRequestFailed(stderr) } as const;
    }
    const findings = new Map<string, AuditFinding>();
    for (const advisory of Object.values(parsed.advisories)) {
      if (!isRecord(advisory) || typeof advisory.module_name !== 'string' || !Array.isArray(advisory.findings)) return { ok: false, unreachable: false } as const;
      const rule = ruleOf(advisory.url, advisory.github_advisory_id, advisory.id);
      if (rule === undefined) return { ok: false, unreachable: false } as const;
      const name = advisory.module_name;
      const print = fingerprint('pnpm', rule, name);
      if (findings.has(print)) continue;
      const first: unknown = advisory.findings[0];
      const version = isRecord(first) && typeof first.version === 'string' ? first.version : null;
      const line = version === null ? null : lineOf(lockfileText, new RegExp(`^\\s+['"]?/?${escape(name)}@${escape(version)}(?:\\(.*\\))?['"]?:\\s*$`, 'u'));
      findings.set(print, { rule, packageName: name, line, fingerprint: print });
    }
    if (findings.size === 0 && !countsNothing(parsed.metadata)) return { ok: false, unreachable: false } as const;
    return judged(exitCode, [...findings.values()]);
  },
});

/** A failed request, as osv-scanner's Go client prints one. */
const OSV_REQUEST_FAILED = /request failed|max retries exceeded|dial tcp|proxyconnect|no such host|connection refused|i\/o timeout|\b40[37]\b/u;

const GHSA_ID = /^GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}$/u;

/** An advisory id of another database, as OSV writes one: `PYSEC-2018-28`. */
const OSV_ID = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/u;

/** A package's name as PEP 503 compares two. */
function normalised(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/gu, '-');
}

/** The `uv.lock` line naming a package at a version: its `name` line, where the `version` line under it agrees. */
function uvLine(text: string, name: string, version: string): number | null {
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    const named = /^name\s*=\s*"([^"]+)"\s*$/u.exec(line)?.[1];
    if (named === undefined || normalised(named) !== name) continue;
    for (let next = index + 1; next < lines.length && !(lines[next] ?? '').startsWith('[['); next += 1) {
      const at = /^version\s*=\s*"([^"]+)"\s*$/u.exec(lines[next] ?? '')?.[1];
      if (at === undefined) continue;
      if (at === version) return index + 1;
      break;
    }
  }
  return null;
}

/** The `requirements.txt` line pinning a package at a version. */
function pipLine(text: string, name: string, version: string): number | null {
  for (const { line, text: requirement } of requirementLines(text)) {
    const spec = requirement.split(/\s--/u)[0] ?? '';
    if (requirementName(spec) !== name) continue;
    if (/==\s*([^\s;]+)/u.exec(spec)?.[1] === version) return line;
  }
  return null;
}

/**
 * The argument vector of an osv-scanner audit. The scanner is told the one
 * lockfile, to resolve nothing, to list every package it read, and to read
 * its configuration from an empty file, so an `osv-scanner.toml` is never
 * looked for (D-R47-01). It writes a failed request to stderr and `parse` is
 * given stdout, so the shell prints stderr for an exit that is neither
 * "nothing found" nor "findings".
 */
function osvInvocation(lockfile: string): readonly [string, ...string[]] {
  const scan = `/osv-scanner scan source --lockfile /workspace/${lockfile} --format json --no-resolve --all-packages --config /dev/null`;
  return Object.freeze(['sh', '-c', `${scan} 2>/tmp/osv-scanner.err; code=$?; [ "$code" -gt 1 ] && cat /tmp/osv-scanner.err; exit "$code"`] as const);
}

/**
 * osv-scanner's JSON report, held to the lockfile it was given. The report
 * lists every package the scanner read (`--all-packages`); one that omits a
 * package the lockfile pins did not audit that package, so it is not a whole
 * report and none of it is read (I5). An advisory is one of the scanner's
 * groups, which joins the ids one advisory goes by, and is named by the
 * group's GHSA id where it has one.
 */
function osvParse(stack: 'uv' | 'pip', installer: DependencyInstaller, locate: (text: string, name: string, version: string) => number | null): DependencyAuditor['parse'] {
  return (stdout, exitCode, lockfileText) => {
    if (exitCode !== 0 && exitCode !== 1) return { ok: false, unreachable: OSV_REQUEST_FAILED.test(stdout) } as const;
    const partial = { ok: false, unreachable: false } as const;
    const parsed = parseJson(stdout);
    if (!isRecord(parsed) || !Array.isArray(parsed.results)) return partial;
    const pinned = installer.packages(lockfileText);
    if (!pinned.ok) return partial;
    const read = new Set<string>();
    const findings = new Map<string, AuditFinding>();
    for (const result of parsed.results as unknown[]) {
      if (!isRecord(result) || !Array.isArray(result.packages)) return partial;
      for (const entry of result.packages as unknown[]) {
        if (!isRecord(entry) || !isRecord(entry.package)) return partial;
        const { name: raw, version, ecosystem } = entry.package;
        if (typeof raw !== 'string' || typeof version !== 'string' || ecosystem !== 'PyPI') return partial;
        const name = normalised(raw);
        read.add(`${name}@${version}`);
        const groups: unknown = entry.groups ?? [];
        const listed: unknown = entry.vulnerabilities ?? [];
        if (!Array.isArray(groups) || !Array.isArray(listed)) return partial;
        // Advisories the report lists and does not group would be findings read as none.
        if (listed.length > 0 && groups.length === 0) return partial;
        for (const group of groups as unknown[]) {
          if (!isRecord(group) || !Array.isArray(group.ids) || group.ids.length === 0) return partial;
          const ids = [...(group.ids as unknown[]), ...(Array.isArray(group.aliases) ? (group.aliases as unknown[]) : [])];
          if (!ids.every((id): id is string => typeof id === 'string')) return partial;
          const first = ids[0];
          const rule = ids.filter((id) => GHSA_ID.test(id)).sort()[0] ?? (first !== undefined && OSV_ID.test(first) ? first : undefined);
          if (rule === undefined) return partial;
          const print = fingerprint(stack, rule, name);
          if (findings.has(print)) continue;
          findings.set(print, { rule, packageName: name, line: locate(lockfileText, name, version), fingerprint: print });
        }
      }
    }
    for (const { key } of pinned.packages) {
      const at = key.lastIndexOf('@');
      if (!read.has(`${normalised(key.slice(0, at))}@${key.slice(at + 1)}`)) return partial;
    }
    return judged(exitCode, [...findings.values()]);
  };
}

/**
 * `uv.lock`, audited by osv-scanner against OSV (R47). The lockfile is the
 * one file its sandbox holds: nothing else of the tree is read, and nothing
 * in the tree configures the scanner.
 */
export const UV_AUDITOR: DependencyAuditor = Object.freeze({
  stack: 'uv',
  lockfile: 'uv.lock',
  files: Object.freeze(['uv.lock']),
  image: PYTHON_AUDIT_IMAGE,
  advisoryHost: OSV_ADVISORY_HOST,
  invocation: osvInvocation('uv.lock'),
  parse: osvParse('uv', UV_INSTALLER, uvLine),
});

/** A hashed `requirements.txt`, audited the same way. It is complete as written, since pip installs it with `--no-deps`. */
export const PIP_AUDITOR: DependencyAuditor = Object.freeze({
  stack: 'pip',
  lockfile: 'requirements.txt',
  files: Object.freeze(['requirements.txt']),
  image: PYTHON_AUDIT_IMAGE,
  advisoryHost: OSV_ADVISORY_HOST,
  invocation: osvInvocation('requirements.txt'),
  parse: osvParse('pip', PIP_INSTALLER, pipLine),
});

/** Every auditor, by the lockfile that selects it. */
export const AUDITORS: readonly DependencyAuditor[] = Object.freeze([NPM_AUDITOR, PNPM_AUDITOR, UV_AUDITOR, PIP_AUDITOR]);

/**
 * Lockfiles of stacks no auditor covers: a tree holding one is
 * `unsupported-stack`, never "no lockfile" (D-R13a-06). Go's is installed
 * (R51) and not audited: the pinned scanner's report of a `go.mod` is not
 * yet one the runtime reads.
 */
export const UNSUPPORTED_LOCKFILES: readonly string[] = Object.freeze(['yarn.lock', 'bun.lockb', 'bun.lock', 'npm-shrinkwrap.json', 'poetry.lock', 'Pipfile.lock', 'pdm.lock', 'go.sum']);
