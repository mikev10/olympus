/**
 * R42: what a first-time operator reads. `readiness` prints what to fix, as
 * the host derived it, and the whole report behind `--json` (#142); nothing a
 * scanned repository wrote reaches the terminal as a control sequence; and a
 * `create` refused for its cost names the model each task's first call runs
 * on (#144). Each assertion fails when its behaviour is deleted (I8).
 */
import { join } from 'node:path';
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

/** What a repository's own tool could print into a probe's detail: a colour, a line erase, a window title, a carriage return, a tab, and a bell and backspaces outside any sequence. */
const HOSTILE_DETAIL = `the install exited 1\n${ESC}[31mnpm${TAB}ERR!${ESC}[0m no lockfile${ESC}[2K${ESC}]0;owned${BEL}\rready at L2${BEL}${BACKSPACE}${BACKSPACE}`;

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

export const READINESS_PRINTS_WHAT_THE_HOST_DERIVED: LocalAssertion = runtime({
  id: 'I9.readiness-prints-what-the-host-derived',
  title:
    'the CLI, a separate process given only a URL and a token, prints a readiness scan as the ceiling, the probe that holds it, and what to fix to reach each level above it, each gap at the level the derivation holds it below; ' +
    'a repository at L2 is told nothing holds it; and --json prints the report itself, byte for byte what the scan returned (R42, #142)',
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

    const top = await readinessOf(await reportWith({}), []);
    if (top.code !== 0 || !top.stdout.startsWith(`readiness of ${COMMIT}: ceiling L2, every probe the ceiling reads is supported, and no scan grants L3`) || top.stdout.includes('to reach')) {
      throw new Error(`I9: a repository at L2 was not told that nothing holds it\n${top.stdout}\n${top.stderr}`);
    }
  },
});

export const READINESS_SUMMARY_CARRIES_NO_CONTROL_SEQUENCE: LocalAssertion = runtime({
  id: 'I7.readiness-summary-carries-no-control-sequence',
  title:
    "a probe's detail holds the output of the scanned repository's own tools, and the summary the CLI prints holds none of its escape sequences, carriage returns, or other control characters, while its words are kept; --json holds the detail as recorded (R42, #142)",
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
    for (const kept of ['  build.install (absent): the install exited 1', '    npm ERR! no lockfile', '    ready at L2']) {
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
    "a run refused for its unapproved cost names, for every task of the worst case, the model its first call runs on, as the driver seated for that task resolves its role's tier, with the figure and every task's share unchanged; and the CLI prints that model on the task's line (R42, #144)",
  run: async () => {
    await withLine('r42-cost-', async (rig) => {
      const { admitRun } = await api();
      const { runCli } = await import('olympus-ai');
      const r = await drafting(rig, { drafterFamily: 'family-of-the-drafter', criticFamily: 'family-of-the-critic' });
      const request = await r.request({ artifacts: artifactsFor(true, false), approvedCostUsd: 0.000001 });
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
      if (!tasks.some((t) => t.station === 'build') || !tasks.some((t) => t.station === 'review')) throw new Error('R42 control: the worst case counts no build or no review task');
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
