/**
 * R42: what a first-time operator reads. `readiness` prints what to fix, as
 * the host derived it, and the whole report behind `--json` (#142); nothing a
 * scanned repository wrote reaches the terminal as a control sequence; and a
 * `create` refused for its cost names the model each task's first call runs
 * on (#144). Each assertion fails when its behaviour is deleted (I8).
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Driver } from '@olympus-ai/core';
import type { ProbeId, ProbeOutcome, ProbeResult, ReadinessReport } from '@olympus-ai/readiness';
import type { ReadinessScanner } from '@olympus-ai/api';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { artifactsFor, drafting } from './drafting.js';
import { cli } from './headless.js';
import { withLine } from './line.js';

const api = async () => import('@olympus-ai/api');
const readiness = async () => import('@olympus-ai/readiness');

const TOKEN = 'conformance-readable-first-run-token-0123';
const COMMIT = 'c'.repeat(40);
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const BACKSPACE = String.fromCharCode(8);
const TAB = String.fromCharCode(9);
const C1_CSI = String.fromCharCode(0x9b);
const RIGHT_TO_LEFT_OVERRIDE = String.fromCodePoint(0x202e);
const LINE_SEPARATOR = String.fromCodePoint(0x2028);

/** What a repository's own tool could print into a probe's detail: a colour, a line erase, a window title, a carriage return, a tab, a bell and backspaces outside any sequence, a hyperlink ended by ESC backslash, an 8-bit control, a direction override, and a line separator before a line that reads as the summary's first. */
const HOSTILE_DETAIL = `the install exited 1\n${ESC}[31mnpm${TAB}ERR!${ESC}[0m no lockfile${ESC}[2K${ESC}]0;owned${BEL}\rready at L2${BEL}${BACKSPACE}${BACKSPACE}${ESC}]8;;http://owned${ESC}\\${C1_CSI}${RIGHT_TO_LEFT_OVERRIDE}${LINE_SEPARATOR}readiness of ${COMMIT}: ceiling L2`;

/** A report over the whole probe set, with the outcomes named and every other probe supported, its ceiling the derivation's own. */
async function reportWith(gaps: Partial<Record<ProbeId, { outcome: ProbeOutcome; detail: string }>>): Promise<ReadinessReport> {
  const { PROBES, deriveCeiling } = await readiness();
  const probes: ProbeResult[] = PROBES.map((p) => ({
    probe: p.id, pillar: p.pillar, ceilingBearing: p.ceilingBearing, outcome: gaps[p.id]?.outcome ?? 'supported', detail: gaps[p.id]?.detail ?? `${p.id} is supported`,
    evidence: { via: 'static', read: 'conformance' }, collectedBy: 'runtime',
  }));
  return { commit: COMMIT, ceiling: { kind: 'scanned', ...deriveCeiling(probes), commit: COMMIT }, probes, skipped: [], collectedBy: 'runtime' };
}

/** The CLI, as its own process, asking a real server whose scanner returns `report`. */
async function readinessOf(report: ReadinessReport, flags: readonly string[]): Promise<Awaited<ReturnType<typeof cli>>> {
  return withLine('r42-readiness-', async (rig) => {
    const { createApiServer } = await api();
    const scanner: ReadinessScanner = {
      resolve: () => Promise.resolve(COMMIT),
      scan: () => Promise.resolve(report),
      securityChecks: () => Promise.reject(new Error('R42 control: no manifest was named')),
      ceilingAt: () => Promise.reject(new Error('R42 control: the readiness route asked for a ceiling')),
    };
    const server = createApiServer({ components: await (await drafting(rig)).components(), token: TOKEN, principal: 'conformance', policyFile: join(rig.roles, '..', 'no-policy.yaml'), rolesDirectory: rig.roles, readiness: scanner });
    const url = await server.listen(0, '127.0.0.1');
    try {
      return await cli(['readiness', ...flags, '--url', url, '--token', TOKEN]);
    } finally {
      await server.close();
    }
  });
}

/** The CLI, as its own process, asking a stand-in host that sends this summary and then this report. */
async function fromHost(summary: unknown, report: ReadinessReport): Promise<Awaited<ReturnType<typeof cli>>> {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`event: started\ndata: ${JSON.stringify({ commit: report.commit })}\n\nevent: summary\ndata: ${JSON.stringify(summary)}\n\nevent: report\ndata: ${JSON.stringify(report)}\n\n`);
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    return await cli(['readiness', '--url', `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, '--token', TOKEN]);
  } finally {
    await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  }
}

export const READINESS_PRINTS_WHAT_THE_HOST_DERIVED: LocalAssertion = runtime({
  id: 'I9.readiness-prints-what-the-host-derived',
  title:
    'the CLI, a separate process given only a URL and a token, prints a readiness scan as the ceiling, the probe that holds it, and what to fix to reach each level above it, each gap at the level the derivation holds it below; ' +
    'a repository at L2 is told nothing holds it; --json prints the report itself, every value as the scan returned it; a ceiling of L1 and a probe with no result are worded as the derivation holds them; ' +
    'and a summary that is not of the report beside it is not worded, the report printed in full in its place (R42, #142)',
  run: async () => {
    const { deriveCeiling } = await readiness();
    const report = await reportWith({ 'build.install': { outcome: 'absent', detail: 'no lockfile' }, 'testing.coverage': { outcome: 'indeterminate', detail: 'not run: build.install' }, 'style.lint': { outcome: 'absent', detail: 'no linter' } });
    const derived = deriveCeiling(report.probes);
    if (derived.level !== 0 || derived.heldBy.kind !== 'probe' || derived.heldBy.probe !== 'build.install') throw new Error(`R42 control: the fixture derives ${JSON.stringify(derived)}, not L0 held by build.install`);

    const shown = await readinessOf(report, []);
    if (shown.code !== 0) throw new Error(`I9: readiness exited ${String(shown.code)}\n${shown.stderr}`);
    const lines = shown.stdout.split(/\r?\n/u);
    const at = (text: string): number => lines.indexOf(text);
    if (lines[0] !== `readiness of ${COMMIT}: ceiling L0, held by build.install`) throw new Error(`I9: the first line is not the ceiling and the probe that holds it\n${shown.stdout}`);
    if (!lines.some((l) => l.includes('above L0 is refused at admission'))) throw new Error(`I9: the summary does not say what admission does with the ceiling\n${shown.stdout}`);
    const l1 = at('to reach L1, fix:');
    const l2 = at('to reach L2, fix those and:');
    const advisory = at('not supported, and not read by the ceiling:');
    const install = at('  build.install (absent): no lockfile');
    const coverage = at('  testing.coverage (indeterminate): not run: build.install');
    const lint = at('  style.lint (absent): no linter');
    if (!(l1 !== -1 && l1 < install && install < l2 && l2 < coverage && coverage < advisory && advisory < lint)) {
      throw new Error(`I9: the gaps are not each under the level they hold the repository below\n${shown.stdout}`);
    }
    if (lines.some((l) => l.includes('is supported'))) throw new Error(`I9: the summary lists a probe that is supported\n${shown.stdout}`);

    const whole = await readinessOf(report, ['--json']);
    if (whole.code !== 0) throw new Error(`I9: readiness --json exited ${String(whole.code)}\n${whole.stderr}`);
    if (JSON.stringify(JSON.parse(whole.stdout)) !== JSON.stringify(report)) throw new Error(`I9: readiness --json did not print the report the scan returned\n${whole.stdout}`);

    // L1, held by a probe the derivation reads below L2: its heading is the next level's, and nothing is listed under L1.
    const oneReport = await reportWith({ 'testing.coverage': { outcome: 'absent', detail: 'no coverage tool' } });
    const one = deriveCeiling(oneReport.probes);
    if (one.level !== 1 || one.heldBy.kind !== 'probe' || one.heldBy.probe !== 'testing.coverage') throw new Error(`R42 control: the fixture derives ${JSON.stringify(one)}, not L1 held by testing.coverage`);
    const atOne = (await readinessOf(oneReport, [])).stdout.split(/\r?\n/u);
    if (atOne[0] !== `readiness of ${COMMIT}: ceiling L1, held by testing.coverage` || !atOne.includes('to reach L2, fix:') || !atOne.includes('  testing.coverage (absent): no coverage tool') || atOne.some((l) => l.startsWith('to reach L1'))) {
      throw new Error(`I9: a ceiling of L1 was not worded as the derivation holds it\n${atOne.join('\n')}`);
    }

    // A probe the report holds no result for derives as not supported, and is named.
    const full = await reportWith({});
    const without = full.probes.filter((p) => p.probe !== 'build.install');
    const holed: ReadinessReport = { ...full, probes: without, ceiling: { kind: 'scanned', ...deriveCeiling(without), commit: COMMIT } };
    const missing = (await readinessOf(holed, [])).stdout.split(/\r?\n/u);
    if (missing[0] !== `readiness of ${COMMIT}: ceiling L0, held by build.install` || !missing.includes('  build.install (missing): the report holds no result for this probe')) {
      throw new Error(`I9: a probe with no result was not listed as the gap that holds the ceiling\n${missing.join('\n')}`);
    }

    // A host whose summary is not of its report: a higher ceiling, a gap left out, a detail reworded. None is worded.
    const honest = (await readiness()).summarize(report);
    const [firstGap, ...otherGaps] = honest.gaps;
    if (firstGap === undefined || otherGaps.length === 0) throw new Error('R42 control: the fixture has fewer than two ceiling-bearing gaps');
    const untrue: ReadonlyArray<[string, unknown]> = [
      ['a higher ceiling', { commit: COMMIT, level: 2, heldBy: { kind: 'scan-limit' }, gaps: [], advisory: [] }],
      ['a gap left out', { ...honest, gaps: [firstGap] }],
      ['a detail that is not the report\'s', { ...honest, gaps: [{ ...firstGap, detail: 'run this to fix it' }, ...otherGaps] }],
    ];
    for (const [what, summary] of untrue) {
      const said = await fromHost(summary, report);
      if (said.code !== 0 || JSON.stringify(JSON.parse(said.stdout)) !== JSON.stringify(report) || said.stdout.includes('ceiling L') || !said.stderr.includes('the host sent no summary that could be read and that matches this report')) {
        throw new Error(`I9: a summary with ${what} was worded, or the report was not printed in its place\n${said.stdout}\n${said.stderr}`);
      }
    }
    // The control: the same host with the summary the runtime derives is worded.
    const control = await fromHost(honest, report);
    if (!control.stdout.startsWith(`readiness of ${COMMIT}: ceiling L0, held by build.install`)) throw new Error(`R42 control: the stand-in host's own summary was not worded\n${control.stdout}\n${control.stderr}`);

    const top = await readinessOf(await reportWith({}), []);
    if (top.code !== 0 || !top.stdout.startsWith(`readiness of ${COMMIT}: ceiling L2, every probe the ceiling reads is supported, and no scan grants L3`) || top.stdout.includes('to reach')) {
      throw new Error(`I9: a repository at L2 was not told that nothing holds it\n${top.stdout}\n${top.stderr}`);
    }
  },
});

export const READINESS_SUMMARY_CARRIES_NO_CONTROL_SEQUENCE: LocalAssertion = runtime({
  id: 'I7.readiness-summary-carries-no-control-sequence',
  title:
    "a probe's detail holds the output of the scanned repository's own tools, and neither stream of what the CLI prints holds any of its escape sequences, carriage returns, other control characters, or format characters, while its words are kept; " +
    "a line the detail starts is indented under its probe, so none passes as the summary's own; --json holds the detail as recorded (R42, #142)",
  run: async () => {
    const report = await reportWith({ 'build.install': { outcome: 'absent', detail: HOSTILE_DETAIL } });
    const shown = await readinessOf(report, []);
    if (shown.code !== 0) throw new Error(`I7: readiness exited ${String(shown.code)}\n${shown.stderr}`);
    // Every control character but the line break, and the carriage return a Windows process ends its lines with.
    const control = /[^\P{Cc}\n\r]/u.exec(shown.stdout);
    if (control !== null) throw new Error(`I7: the summary holds the control character U+${(control[0].codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`);
    if (/\r(?!\n)/u.test(shown.stdout)) throw new Error('I7: the summary holds a carriage return that overwrites its line');
    if (shown.stdout.includes('owned') || shown.stdout.includes('[31m') || shown.stdout.includes('[2K')) throw new Error(`I7: part of an escape sequence was printed\n${JSON.stringify(shown.stdout)}`);
    const lines = shown.stdout.split(/\r?\n/u);
    const format = /[\p{Cf}\u2028\u2029]/u.exec(shown.stdout);
    if (format !== null) throw new Error(`I7: the summary holds the format character or separator U+${(format[0].codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`);
    if (/[^\P{Cc}\n\r]|[\p{Cf}\u2028\u2029]/u.test(shown.stderr)) throw new Error(`I7: stderr holds a control or format character\n${JSON.stringify(shown.stderr)}`);
    if (lines.filter((l) => l.startsWith('readiness of')).length !== 1) throw new Error(`I7: a line of the detail starts as the summary's first line does\n${JSON.stringify(shown.stdout)}`);
    for (const kept of ['  build.install (absent): the install exited 1', '    npm ERR! no lockfile', '    ready at L2', `    readiness of ${COMMIT}: ceiling L2`]) {
      if (!lines.includes(kept)) throw new Error(`I7: the summary lost the words of the detail: no line '${kept}'\n${JSON.stringify(shown.stdout)}`);
    }
    // The first line is the runtime's own, whatever the detail says on a line of its own.
    if (lines[0] !== `readiness of ${COMMIT}: ceiling L0, held by build.install`) throw new Error(`I7: the detail changed the line that states the ceiling\n${JSON.stringify(shown.stdout)}`);

    const whole = await readinessOf(report, ['--json']);
    const recorded = (JSON.parse(whole.stdout) as ReadinessReport).probes.find((p) => p.probe === 'build.install')?.detail;
    if (recorded !== HOSTILE_DETAIL) throw new Error('I7: --json does not hold the detail as the scan recorded it');
  },
});

export const REFUSED_CREATE_NAMES_EACH_STARTING_MODEL: LocalAssertion = runtime({
  id: 'I9.refused-create-names-each-starting-model',
  title:
    "a run refused for its unapproved cost names, for every task of the worst case, the model its first call runs on, as the driver seated for that task resolves its role's tier: the builder's task the model its driver gives the builder's tier and the reviewer's the model its driver gives the reviewer's, " +
    "with the figure and every task's share unchanged; and the CLI prints that model on the task's line (R42, #144)",
  run: async () => {
    await withLine('r42-cost-', async (rig) => {
      const { admitRun } = await api();
      const { runCli } = await import('olympus-ai');
      const r = await drafting(rig, { drafterFamily: 'family-of-the-drafter', criticFamily: 'family-of-the-critic' });
      const asked = await r.request({ artifacts: artifactsFor(true, false), approvedCostUsd: 0.000001 });
      // Each line driver names a different model for each tier, so a task's model says which tier it was resolved at.
      const tiered = (driver: Driver, seat: string): Driver => ({ ...driver, resolveModel: (tier) => ({ ...driver.resolveModel(tier), family: `family-of-the-${seat}` as ReturnType<Driver['resolveModel']>['family'], model: `${seat}-at-${tier}` }) });
      const request = { ...asked, components: { ...asked.components, driver: tiered(asked.components.driver, 'builder'), reviewer: tiered(asked.components.reviewer, 'reviewer') } };
      const outcome = await admitRun(request);
      if (outcome.ok || outcome.reason !== 'cost-unapproved') throw new Error(`R42 control: a run approving the wrong figure was not refused for its cost: ${JSON.stringify(outcome)}`);
      const { tasks } = outcome.worstCase;
      const model = (role: string): string | null | undefined => tasks.find((t) => t.role === role)?.startingModel;
      const drafter = model('spec-drafter');
      const critic = model('spec-critic');
      if (typeof drafter !== 'string' || drafter.split('/')[1] !== 'family-of-the-drafter') throw new Error(`I9: the spec drafter's task names the model ${String(drafter)}, not one of the driver seated to draft`);
      if (typeof critic !== 'string' || critic.split('/')[1] !== 'family-of-the-critic') throw new Error(`I9: the spec critic's task names the model ${String(critic)}, not one of the driver seated to judge`);
      for (const task of tasks) {
        if (typeof task.startingModel !== 'string' || task.startingModel.split('/').length !== 3) throw new Error(`I9: the task ${task.task} at ${task.station} names no model: ${String(task.startingModel)}`);
      }
      const build = tasks.filter((t) => t.station === 'build');
      const review = tasks.filter((t) => t.station === 'review');
      if (build.length === 0 || review.length === 0) throw new Error('R42 control: the worst case counts no build or no review task');
      // The rig's policy grants the builder `standard` and the reviewer `deep`: a starting model resolved at any other tier, or by the other seat's driver, is not these.
      for (const task of build) if (task.startingModel !== 'stub/family-of-the-builder/builder-at-standard') throw new Error(`I9: the build task ${task.task} names ${String(task.startingModel)}, not the model the builder's driver gives the builder's tier`);
      for (const task of review) if (task.startingModel !== 'stub/family-of-the-reviewer/reviewer-at-deep') throw new Error(`I9: the review task ${task.task} names ${String(task.startingModel)}, not the model the reviewer's driver gives the reviewer's tier`);
      // Naming a model changes no amount: the figure is the bound's own.
      const bound = (await r.request({ artifacts: artifactsFor(true, false) })).approvedCostUsd;
      const shares = tasks.reduce((sum, t) => sum + Math.round(t.usd * 1_000_000), 0) / 1_000_000;
      if (outcome.worstCase.usd !== bound || shares !== bound || tasks.reduce((sum, t) => sum + t.calls, 0) !== outcome.worstCase.calls) {
        throw new Error(`I9: the refusal's figure is not the bound's ${String(bound)}: ${JSON.stringify(outcome.worstCase)}`);
      }

      // The CLI prints what it is handed.
      const err: string[] = [];
      const refusal = { reason: outcome.reason, requestedLevel: outcome.requestedLevel, worstCase: outcome.worstCase, likely: outcome.likely, approvedCostUsd: outcome.approvedCostUsd };
      const answer = (() => Promise.resolve(new Response(JSON.stringify({ error: 'refused', message: 'the cost is not approved', refusal }), { status: 422, headers: { 'content-type': 'application/json' } }))) as typeof fetch;
      const code = await runCli(
        ['create', '--workspace', rig.dirs.artifacts, '--base-commit', 'a'.repeat(40), '--level', '1', '--draft-spec', '--intent', 'x', '--tests', 't.md', '--manifest', 'm.json', '--graph', 'g.json', '--url', 'http://127.0.0.1:9', '--token', TOKEN],
        { env: {}, fetch: answer, out: () => undefined, err: (line: string) => { err.push(...line.split('\n')); } },
      );
      if (code !== 1) throw new Error(`I9: a create refused for its cost exited ${String(code)}\n${err.join('\n')}`);
      for (const task of tasks) {
        const line = `  ${task.task} (${task.station}/${task.role}, starts on ${String(task.startingModel)}): ${String(task.calls)} call(s) × $${String(task.maxCostUsdPerCall)} = $${String(task.usd)}`;
        if (!err.includes(line)) throw new Error(`I9: the CLI did not print the task with its model: ${line}\n${err.join('\n')}`);
      }
      if (!err.some((l) => l.startsWith('no typical cost yet:') || l.startsWith('past runs put its likely cost at'))) throw new Error(`I9: the CLI said nothing about a typical cost\n${err.join('\n')}`);
    });
  },
});

export const R42_I9: readonly LocalAssertion[] = [READINESS_PRINTS_WHAT_THE_HOST_DERIVED, REFUSED_CREATE_NAMES_EACH_STARTING_MODEL];
export const R42_I7: readonly LocalAssertion[] = [READINESS_SUMMARY_CARRIES_NO_CONTROL_SEQUENCE];
