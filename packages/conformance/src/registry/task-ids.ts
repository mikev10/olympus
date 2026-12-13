/**
 * R106 (#410): a task's id and role are held to a rule at admission. A task's
 * id names a directory a task's attempts run in and opens every prompt
 * suffix a seat is given, and it comes from a file in a workspace whose
 * author may not be the operator, or from a planner's draft. So an id outside
 * its alphabet, over its length, made only of dots, naming a device native
 * Windows keeps, or differing from another only in case, and a role outside
 * the rule a role file is named by, are refused before anything is
 * provisioned, any model called, or anything recorded, and before any
 * message quotes them. A drafted graph that breaks a rule goes back to the
 * planner and is never locked. Each assertion fails when its rule is deleted
 * (I8).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId, TaskId } from '@olympus-ai/core';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { refusedBeforeAnySpend, started } from './admission-reads.js';
import { draftingPolicy, RIG_PLANNING } from './drafting.js';
import { ARTIFACTS, HELLO_REVIEW, HELLO_TASK, stubDriver, withLine } from './line.js';
import { graphTasks, sentBackCodes, task, toPlanGate } from './planning.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');

/** An escape sequence, a line break and a direction override, as #410 reproduced them. */
const HOSTILE = 't1\u001b[2J\nevil\u202e';

/** Whether `said` carries any part of the hostile text, as itself or JSON-escaped. */
function quotesHostile(said: string): boolean {
  return ['\u001b', '\n', '\u202e', '\\u001b', '\\n', '\\u202e', 'evil'].some((part) => said.includes(part));
}

function build(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'], ...extra };
}

function review(id: string, on: string[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, station: 'review', role: 'reviewer', dependsOn: on, dependencySet: ['**'], ...extra };
}

interface Case {
  readonly what: string;
  readonly tasks: readonly unknown[];
  readonly at: string;
  readonly code: string;
}

/**
 * Starts a run per case over the hello fixture with the case's graph as an
 * uncommitted file of its own, and throws unless each is refused as a
 * request with its code at its path, nothing spent and nothing left, and
 * with no problem quoting the hostile text.
 */
async function eachRefused(prefix: string, cases: readonly Case[]): Promise<void> {
  await withLine(prefix, async (rig) => {
    for (const [i, c] of cases.entries()) {
      const name = `graph-${String(i)}.json`;
      const run = await started(rig, () => writeFile(join(rig.dirs.artifacts, name), JSON.stringify({ tasks: c.tasks })), { ...ARTIFACTS, taskGraph: name });
      await refusedBeforeAnySpend(rig, c.what, run, c.at, c.code, 'R106');
      if (!run.outcome.ok && run.outcome.reason === 'invalid-request' && quotesHostile(JSON.stringify(run.outcome.problems))) {
        throw new Error(`R106: the refusal of ${c.what} quotes the text it refused: ${JSON.stringify(run.outcome.problems)}`);
      }
    }
  });
}

export const ADMISSION_REFUSES_A_TASK_ID_OUTSIDE_ITS_ALPHABET: LocalAssertion = runtime({
  id: 'I5.admission-refuses-a-task-id-outside-its-alphabet',
  title:
    "a run whose task graph names a task id holding an escape sequence, a line break or a direction override, one over 64 characters, one made only of dots, one holding a path separator or beginning with a dot or a hyphen, one naming a device native Windows keeps in either case and before a dot, one differing from another only in case, one ending '.security' or naming a drafting seat in another case, or a dependency outside the alphabet, is refused at admission as a request with the problem at that id, with no sandbox provisioned, no task handed to a driver, no run state and no base left, and no problem quotes the refused text; a graph whose ids are 64 characters long and in capitals is admitted (R106, #410)",
  run: async () => {
    const at0 = 'graph.tasks[0].id';
    await eachRefused('r106-ids-', [
      { what: 'an id holding control characters', tasks: [build(HOSTILE), review(HELLO_REVIEW, [HOSTILE])], at: at0, code: 'not-an-id' },
      // A line break its only character outside the alphabet: each line alone is a valid id (review, codex-2).
      { what: 'an id whose one character outside the alphabet is a line break', tasks: [build('hello\nnext'), review(HELLO_REVIEW, ['hello\nnext'])], at: at0, code: 'not-an-id' },
      { what: 'an id over 64 characters', tasks: [build('x'.repeat(65)), review(HELLO_REVIEW, ['x'.repeat(65)])], at: at0, code: 'not-an-id' },
      { what: 'an id made only of dots', tasks: [build('...'), review(HELLO_REVIEW, ['...'])], at: at0, code: 'not-an-id' },
      { what: 'an id naming a Windows device', tasks: [build('nul'), review(HELLO_REVIEW, ['nul'])], at: at0, code: 'not-an-id' },
      // Each realistic widening of the rule fails one of these (review, gemini-1).
      ...['hello/../x', 'hello\\x', '.hidden', '-flag', 'CON', 'nul.part'].map((id) => ({ what: `the id ${JSON.stringify(id)}`, tasks: [build(id), review(HELLO_REVIEW, [id])], at: at0, code: 'not-an-id' })),
      { what: 'two ids differing only in case', tasks: [build('hello'), build('Hello'), review(HELLO_REVIEW, ['hello', 'Hello'])], at: 'graph.tasks[1].id', code: 'duplicate' },
      { what: "an id ending '.SECURITY'", tasks: [build(HELLO_TASK), review(HELLO_REVIEW, [HELLO_TASK]), review(`${HELLO_REVIEW}.SECURITY`, [HELLO_TASK])], at: 'graph.tasks[2].id', code: 'reserved' },
      { what: "a drafting seat's id in another case", tasks: [build('Spec.Drafter'), review(HELLO_REVIEW, ['Spec.Drafter'])], at: at0, code: 'reserved' },
      { what: 'a dependency outside the alphabet', tasks: [build(HELLO_TASK), review(HELLO_REVIEW, [HELLO_TASK, HOSTILE])], at: 'graph.tasks[1].dependsOn[1]', code: 'not-an-id' },
    ]);
    await withLine('r106-ids-control-', async (rig) => {
      const { admitRun } = await api();
      const long = 'H'.repeat(64);
      await writeFile(join(rig.dirs.artifacts, 'wide.json'), JSON.stringify({ tasks: [build(long), review('Hello-Review', [long])] }));
      const req = await rig.request(await rig.components({ driver: await stubDriver() }));
      const outcome = await admitRun({ ...req, artifacts: { ...ARTIFACTS, taskGraph: 'wide.json' } });
      if (!outcome.ok) throw new Error(`R106 control: a graph of a 64-character id and capitals was refused: ${JSON.stringify(outcome).slice(0, 400)}`);
    });
  },
});

export const ADMISSION_REFUSES_A_TASK_ROLE_OUTSIDE_THE_ROLE_RULE: LocalAssertion = runtime({
  id: 'I5.admission-refuses-a-task-role-outside-the-role-rule',
  title:
    "a run whose task graph names a role a role file could not be named for, one in capitals or one holding control characters, at a build or a review task, is refused at admission as a request with the problem at that role, with no sandbox provisioned, no task handed to a driver, no run state and no base left, and no problem quotes the refused text (R106, #410)",
  run: async () => {
    await eachRefused('r106-roles-', [
      { what: 'a role in capitals', tasks: [build(HELLO_TASK, { role: 'Builder' }), review(HELLO_REVIEW, [HELLO_TASK])], at: 'graph.tasks[0].role', code: 'not-a-role-id' },
      { what: 'a role holding control characters', tasks: [build(HELLO_TASK, { role: HOSTILE }), review(HELLO_REVIEW, [HELLO_TASK])], at: 'graph.tasks[0].role', code: 'not-a-role-id' },
      { what: 'a review role holding a line break', tasks: [build(HELLO_TASK), review(HELLO_REVIEW, [HELLO_TASK], { role: 'reviewer\nevil' })], at: 'graph.tasks[1].role', code: 'not-a-role-id' },
    ]);
  },
});

export const DRAFTED_GRAPH_OUTSIDE_THE_RULES_GOES_BACK: LocalAssertion = runtime({
  id: 'I5.drafted-graph-outside-the-id-and-role-rules-goes-back',
  title:
    "a drafted graph naming a task id outside the alphabet, the review the runtime adds in another case, or a role a role file could not be named for, is sent back by the runtime naming the code, each of the planner's retries is told the code and not the refused text, no task of it is created and no builder is seated; the planner's role text states the alphabet and the rule's own length, and its three copies are byte for byte the same (R106, #410)",
  run: async () => {
    await withLine('r106-drafted-', async (rig) => {
      const builder = await stubDriver();
      const { r } = await toPlanGate(rig, {
        builder,
        // The first attempt also names the review the runtime adds, in another case; the second a role holding the hostile text (review, gemini-1).
        graph: (attempt, id) => ({
          [`.drafts/${id}/graph.json`]: JSON.stringify({ tasks: attempt === 1 ? [task(HOSTILE), task('Review')] : attempt === 2 ? [task('hello', { role: HOSTILE })] : [task('hello')] }),
        }),
      });
      const state = await rig.state();
      if (!sentBackCodes(state, 1).includes('not-an-id')) throw new Error(`R106: a drafted id outside the alphabet went back as ${JSON.stringify(sentBackCodes(state, 1))}`);
      if (!sentBackCodes(state, 1).includes('reserved')) throw new Error(`R106: a drafted 'Review' went back as ${JSON.stringify(sentBackCodes(state, 1))}`);
      if (!sentBackCodes(state, 2).includes('not-a-role-id')) throw new Error(`R106: a drafted role outside the rule went back as ${JSON.stringify(sentBackCodes(state, 2))}`);
      const roleRetry = r.drivers.planner.requests[2]?.variableSuffix ?? '';
      if (!roleRetry.includes('not-a-role-id')) throw new Error(`R106: the planner's second retry was not told why its draft went back: ${roleRetry}`);
      if (quotesHostile(roleRetry.replace(/\n/g, ' '))) throw new Error(`R106: the planner's second retry quotes the refused role: ${JSON.stringify(roleRetry)}`);
      if (graphTasks(state).length > 0) throw new Error(`R106: tasks exist before any graph was approved: ${JSON.stringify(graphTasks(state))}`);
      if (builder.requests.length > 0) throw new Error('R106: a builder was seated before any graph was approved');
      const retry = r.drivers.planner.requests[1]?.variableSuffix ?? '';
      if (!retry.includes('not-an-id')) throw new Error(`R106: the planner's retry was not told why its draft went back: ${retry}`);
      if (quotesHostile(retry.replace(/\n/g, ' '))) throw new Error(`R106: the planner's retry quotes the refused id: ${JSON.stringify(retry)}`);
      if (quotesHostile(JSON.stringify(state.drafts.plan?.attempts[0]?.sentBack ?? null))) throw new Error('R106: run state quotes the refused id');
    });
    const { DEFAULT_ROLES_DIRECTORY } = await import('@olympus-ai/compiler');
    const { TASK_ID_MAX_LENGTH } = await api();
    const shipped = await readFile(join(DEFAULT_ROLES_DIRECTORY, 'planner.md'), 'utf8');
    // The planner a run is given is any of three copies: the compiler's, the examples', and the one init writes.
    // Each is held to the compiler's byte for byte, so none can drift from the text checked here (review, gemini-2).
    for (const copy of [join('examples', 'roles', 'planner.md'), join('packages', 'api', 'setup', 'roles', 'planner.md')]) {
      if ((await readFile(join(workspaceRoot(), copy), 'utf8')) !== shipped) throw new Error(`R106: ${copy} differs from the compiler's planner role text`);
    }
    // The length is read from the rule's own constant, so the text cannot state a length the rule does not hold (review, codex-4).
    const planner = shipped.replace(/\s+/g, ' ');
    for (const words of ['letters, digits', `at most ${String(TASK_ID_MAX_LENGTH)} characters`]) {
      if (!planner.includes(words)) throw new Error(`R106: the planner's role text does not state the id's rule ('${words}')`);
    }
  },
});

export const EVERY_ID_THE_RUNTIME_MAKES_FITS_THE_ALPHABET: LocalAssertion = runtime({
  id: 'I5.every-task-id-the-runtime-makes-fits-the-alphabet',
  title:
    "every task id the runtime makes fits the task id rule: each drafting seat's, the review it adds to a drafted graph, and the build tasks of a bound's worst case; the security seat beside a review whose id is the longest a graph may name is made; and the graph in examples/ and the graph init writes are admitted by the same rule (R106, #410)",
  run: async () => {
    const { DERIVED_REVIEW_TASK_ID, SEAT_TASK_IDS, securitySeatId } = await core();
    const { boundGraph, INIT_GRAPH, isTaskId, parseGraph, TASK_ID_MAX_LENGTH } = await api();
    for (const id of [...SEAT_TASK_IDS, DERIVED_REVIEW_TASK_ID]) if (!isTaskId(id)) throw new Error(`R106: the runtime's own id '${id}' is outside the task id rule`);
    const bind = { runId: 'r106' as RunId, baseCommit: 'c', workspace: '/w', reviewSeats: 1 };
    const longest = 'r'.repeat(TASK_ID_MAX_LENGTH);
    const seated = parseGraph({ tasks: [build('b'), review(longest, ['b'])] }, bind);
    // The seat's id is spelled out, not read from the helper that makes it, and no two tasks share an id
    // without case, since each names an attempt directory (review, codex-1).
    if (!seated.ok) throw new Error(`R106: a graph whose review has the longest id was refused: ${JSON.stringify(seated.problems)}`);
    const made = seated.graph.tasks.map((t) => t.id as string);
    if (!made.includes(`${longest}.security`)) throw new Error(`R106: no security seat '${longest}.security' beside a review of the longest id: ${JSON.stringify(made)}`);
    if (new Set(made.map((id) => id.toLowerCase())).size !== made.length) throw new Error(`R106: two tasks the runtime made share an id without case: ${JSON.stringify(made)}`);
    if (securitySeatId(longest as TaskId) !== `${longest}.security`) throw new Error('R106: the security seat helper names a seat other than the review id with .security after it');
    // `boundGraph` throws when its own graph does not parse, so a rule that refused its ids fails here.
    const worst = boundGraph(RIG_PLANNING, await draftingPolicy({}, {}, { planning: RIG_PLANNING }), bind);
    if (worst.tasks.filter((t) => t.station === 'build').length !== RIG_PLANNING.maxBuildTasks) throw new Error(`R106: the bound's worst case is ${JSON.stringify(worst.tasks.map((t) => t.id))}`);
    const example = JSON.parse(await readFile(join(workspaceRoot(), 'examples', 'run', 'graph.json'), 'utf8')) as unknown;
    for (const [what, graph] of [['the example graph', example], ["the graph init writes", INIT_GRAPH]] as const) {
      const parsed = parseGraph(graph, bind);
      if (!parsed.ok) throw new Error(`R106: ${what} is refused: ${JSON.stringify(parsed.problems)}`);
    }
  },
});

export const R106_I5: readonly LocalAssertion[] = [
  ADMISSION_REFUSES_A_TASK_ID_OUTSIDE_ITS_ALPHABET,
  ADMISSION_REFUSES_A_TASK_ROLE_OUTSIDE_THE_ROLE_RULE,
  DRAFTED_GRAPH_OUTSIDE_THE_RULES_GOES_BACK,
  EVERY_ID_THE_RUNTIME_MAKES_FITS_THE_ALPHABET,
];
