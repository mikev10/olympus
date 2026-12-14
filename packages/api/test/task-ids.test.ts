/**
 * R106 (#410): a task's id and role are held to a rule at admission, before
 * any message quotes them. The rules are `parseGraph`'s, so a named graph, a
 * drafted one and one read again on resume are held alike. The line itself is
 * driven end to end by the conformance registry's R106 assertions.
 */
import { describe, expect, it } from 'vitest';
import { DERIVED_REVIEW_TASK_ID, SEAT_TASK_IDS, securitySeatId, type RoleId, type RunId, type TaskId } from '@olympus-ai/core';
import { INIT_GRAPH, TASK_ID_MAX_LENGTH, isTaskId, parseDraftedGraph, parseGraph } from '../src/index.js';

const BIND = { runId: 'r' as RunId, baseCommit: 'c', workspace: '/w', reviewSeats: 1 };
const BOUND = { maxBuildTasks: 3, roles: ['builder' as RoleId] };

function build(id: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'], ...extra };
}

function review(id: unknown, on: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, station: 'review', role: 'reviewer', dependsOn: on, dependencySet: ['**'], ...extra };
}

function refused(tasks: unknown[]): Array<{ path: string; code: string; message: string }> {
  const parsed = parseGraph({ tasks }, BIND);
  if (parsed.ok) throw new Error(`expected ${JSON.stringify(tasks)} to be refused`);
  return parsed.problems;
}

/** A graph of one build task `id` and its review, refused, and the problems that name the build task. */
function refusedId(id: unknown): Array<{ path: string; code: string; message: string }> {
  return refused([build(id), review('r', [id])]).filter((p) => p.path.startsWith('graph.tasks[0]'));
}

const HOSTILE = 't1\u001b[2J\nevil\u202e';

describe('a task id (R106)', () => {
  it('is letters, digits, ".", "_" and "-", beginning with a letter or a digit, at most 64 characters', () => {
    expect(TASK_ID_MAX_LENGTH).toBe(64);
    for (const id of ['a', 'A', '7', 'build-1', 'Part_2.x', 'a..b', 'x'.repeat(64)]) expect(isTaskId(id), id).toBe(true);
    for (const id of ['', '.', '..', '...', '.a', '-a', '_a', 'a b', 'a/b', 'a\\b', 'a:b', 'a#1', 'é', HOSTILE, 'x'.repeat(65)]) expect(isTaskId(id), JSON.stringify(id)).toBe(false);
  });

  it('is refused at admission outside its alphabet, and the refusal does not quote it', () => {
    const problems = refusedId(HOSTILE);
    expect(problems.map((p) => [p.path, p.code])).toEqual([['graph.tasks[0].id', 'not-an-id']]);
    const said = JSON.stringify(refused([build(HOSTILE), review('r', [HOSTILE])]));
    for (const c of ['\u001b', '\n', '\u202e', 'evil']) expect(said.includes(JSON.stringify(c).slice(1, -1)) || said.includes(c), JSON.stringify(c)).toBe(false);
    expect(problems[0]?.message).toContain('U+001B');
  });

  it('is refused when a line break, a carriage return, an escape or a direction override is its only character outside the alphabet, at its start, middle or end', () => {
    // Each line of such an id is otherwise valid, so a rule matched line by line would admit it (review, codex-2).
    for (const bad of ['\n', '\r', '\r\n', '\u001b', '‮', ' ']) {
      for (const id of [`safe${bad}next`, `safe${bad}`, `${bad}safe`]) {
        expect(isTaskId(id), JSON.stringify(id)).toBe(false);
        expect(refusedId(id).map((p) => p.code), JSON.stringify(id)).toEqual(['not-an-id']);
        expect(refused([build('b'), review('r', ['b', id])]).map((p) => [p.path, p.code]), JSON.stringify(id)).toEqual([['graph.tasks[1].dependsOn[1]', 'not-an-id']]);
      }
    }
  });

  it('is refused over the length, naming the length', () => {
    const problems = refusedId('x'.repeat(65));
    expect(problems.map((p) => p.code)).toEqual(['not-an-id']);
    expect(problems[0]?.message).toContain('65');
  });

  it('is refused made only of dots, or beginning with one', () => {
    for (const id of ['.', '..', '...', '.hidden', '-flag']) expect(refusedId(id).map((p) => p.code), id).toEqual(['not-an-id']);
  });

  it('is refused naming a device native Windows keeps, in any case and before any dot', () => {
    for (const id of ['nul', 'CON', 'Aux.part', 'com1', 'LPT9.x', 'prn']) {
      const problems = refusedId(id);
      expect(problems.map((p) => p.code), id).toEqual(['not-an-id']);
      // Like every refusal of an id, it does not quote the id it refuses (review, codex-3 and gemini-3).
      expect(problems[0]?.message.includes(id), id).toBe(false);
    }
    for (const id of ['null', 'console', 'com10', 'my-nul', 'a.nul']) expect(isTaskId(id), id).toBe(true);
  });

  it('is a duplicate of one that differs from it only in case', () => {
    const problems = refused([build('part'), build('Part'), review('r', ['part', 'Part'])]);
    expect(problems.map((p) => [p.path, p.code])).toEqual([['graph.tasks[1].id', 'duplicate']]);
  });

  it('is refused ending ".security" or naming a drafting seat, in any case', () => {
    expect(refused([build('b'), review('r', ['b']), review('r.SECURITY', ['b'])]).map((p) => [p.path, p.code])).toEqual([['graph.tasks[2].id', 'reserved']]);
    expect(refused([build('Spec.Drafter'), review('r', ['Spec.Drafter'])]).map((p) => [p.path, p.code])).toEqual([['graph.tasks[0].id', 'reserved']]);
  });

  it('is refused in a dependency outside the alphabet, and the dependency is not quoted', () => {
    const problems = refused([build('b'), review('r', ['b', HOSTILE])]);
    expect(problems.map((p) => [p.path, p.code])).toEqual([['graph.tasks[1].dependsOn[1]', 'not-an-id']]);
    expect(problems[0]?.message.includes('evil')).toBe(false);
  });

  it('admits every id the runtime makes, and the security seat beside the longest id a graph may name', () => {
    for (const id of [...SEAT_TASK_IDS, DERIVED_REVIEW_TASK_ID, 'build-1', 'build-99', ...INIT_GRAPH.tasks.map((t) => t.id)]) expect(isTaskId(id), id).toBe(true);
    const longest = 'r'.repeat(TASK_ID_MAX_LENGTH);
    const parsed = parseGraph({ tasks: [build('b'), review(longest, ['b'])] }, BIND);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
    // Spelled out, not read from the helper, and every id distinct without case (review, codex-1).
    const made = parsed.graph.tasks.map((t) => t.id as string);
    expect(made).toEqual(['b', longest, `${longest}.security`]);
    expect(new Set(made.map((id) => id.toLowerCase())).size).toBe(made.length);
    expect(securitySeatId(longest as TaskId)).toBe(`${longest}.security`);
  });
});

describe('a task role (R106)', () => {
  it('is held to the rule a role file is named by, and the refusal does not quote it', () => {
    for (const role of ['Builder', 'builder.x', 'build er', 'ro\u001b]0;x\u0007le', 'a'.repeat(65), '-builder']) {
      const problems = refused([build('b', { role }), review('r', ['b'])]);
      expect(problems.map((p) => [p.path, p.code]), JSON.stringify(role)).toEqual([['graph.tasks[0].role', 'not-a-role-id']]);
      expect(problems[0]?.message.includes(role)).toBe(false);
    }
    expect(refused([build('b'), review('r', ['b'], { role: 'Reviewer\n' })]).map((p) => [p.path, p.code])).toEqual([['graph.tasks[1].role', 'not-a-role-id']]);
  });

  it('admits a role a role file can be named for', () => {
    const parsed = parseGraph({ tasks: [build('b', { role: 'cheap-builder2' }), review('r', ['b'])] }, BIND);
    expect(parsed.ok).toBe(true);
  });
});

describe('a drafted graph (R106)', () => {
  function sentBack(tasks: unknown[]): string[] {
    const parsed = parseDraftedGraph({ tasks }, BIND, BOUND);
    if (parsed.ok) throw new Error('expected the draft to be sent back');
    expect(JSON.stringify(parsed.problems).includes('evil')).toBe(false);
    return parsed.problems.map((p) => `${p.path}: ${p.code}`);
  }

  it('goes back holding an id outside the alphabet, and says nothing of the review the runtime added', () => {
    expect(sentBack([build(HOSTILE, { objective: 'o' })])).toEqual(['graph.tasks[0].id: not-an-id']);
    expect(sentBack([build('a', { objective: 'o' }), build('b', { objective: 'o', dependsOn: [HOSTILE] })])).toEqual(['graph.tasks[1].dependsOn[0]: not-an-id']);
  });

  it('goes back holding a role outside the rule, not quoted as a role outside the grant', () => {
    expect(sentBack([build('a', { objective: 'o', role: 'evil\u202ebuilder' })])).toEqual(['graph.tasks[0].role: not-a-role-id']);
  });

  it('goes back using the derived review\'s id in any case', () => {
    expect(sentBack([build('Review', { objective: 'o' })])).toEqual(['graph.tasks[0].id: reserved']);
  });
});
