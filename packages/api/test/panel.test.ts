/**
 * R31: a run whose policy names no review panel takes no new path, and the
 * seat helpers say which driver and family each review-station task has. The
 * panel on the line is driven end to end by the conformance registry's R31
 * assertions.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Driver, ModelFamily, RunId, TaskId } from '@olympus-ai/core';
import { panelledReviews, parseGraph, reviewDriverOf, reviewSeatsOf, seatFamilyOf } from '../src/index.js';
import { graphBinding } from '../src/drafting.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
const GRAPH = { tasks: [
  { id: 'b', station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'] },
  { id: 'r', station: 'review', role: 'reviewer', dependsOn: ['b'], dependencySet: ['**'] },
] };
const bind = (reviewSeats: number) => ({ runId: 'r31' as RunId, baseCommit: 'c', workspace: '/w', reviewSeats });
const panel = (n: number) => ({ reviewPanel: { families: ['claude', 'openai', 'google'].slice(0, n) as ModelFamily[], seats: n } });

describe('R31: the review panel', () => {
  it('a graph under no panel derives the task ids it did before R31', () => {
    const parsed = parseGraph(GRAPH, bind(1));
    expect(parsed.ok && parsed.graph.tasks.map((t) => t.id)).toStrictEqual(['b', 'r', 'r.security']);
  });

  it('a panel of N derives N - 1 later seats beside each review task, with its dependencies and role', () => {
    const parsed = parseGraph(GRAPH, bind(3));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
    expect(parsed.graph.tasks.map((t) => t.id)).toStrictEqual(['b', 'r', 'r.security', 'r.panel-2', 'r.panel-3']);
    const seat = parsed.graph.tasks.find((t) => t.id === 'r.panel-3');
    expect([seat?.station, seat?.role, seat?.dependsOn]).toStrictEqual(['review', 'reviewer', ['b']]);
    expect(() => parseGraph(GRAPH, bind(0))).toThrow(/not a count of review seats/u);
  });

  it('a graph may not name a panel seat, in any case', () => {
    for (const id of ['x.panel-2', 'X.PANEL-7']) {
      const parsed = parseGraph({ tasks: [...GRAPH.tasks, { id, station: 'review', role: 'reviewer', dependsOn: ['b'], dependencySet: ['**'] }] }, bind(1));
      expect(parsed.ok || parsed.problems.some((p) => p.code === 'reserved')).toBe(true);
      expect(parsed.ok).toBe(false);
    }
  });

  it('the seat count is the policy\'s, and a policy resolved before R31 seats one reviewer', () => {
    expect(reviewSeatsOf({})).toBe(1);
    expect(reviewSeatsOf({ reviewPanel: null })).toBe(1);
    expect(reviewSeatsOf(panel(2))).toBe(2);
  });

  it('each seat runs on its own driver, and the security seat on the reviewer', () => {
    const one = { id: 'one' } as unknown as Driver;
    const two = { id: 'two' } as unknown as Driver;
    const components = { reviewer: one, panel: [two] };
    const task = (id: string) => ({ id: id as TaskId, station: 'review' as const });
    expect(reviewDriverOf(components, task('r'))).toBe(one);
    expect(reviewDriverOf(components, task('r.security'))).toBe(one);
    expect(reviewDriverOf(components, task('r.panel-2'))).toBe(two);
    expect(reviewDriverOf(components, task('r.panel-3'))).toBeUndefined();
  });

  it('a seat is held to the family its policy names; no panel names none', () => {
    const task = (id: string) => ({ id: id as TaskId, station: 'review' as const });
    expect(seatFamilyOf({ reviewPanel: null }, task('r'))).toBeNull();
    expect(seatFamilyOf(panel(2), task('r.security'))).toBeNull();
    expect(seatFamilyOf(panel(2), task('r'))).toStrictEqual({ seat: 1, family: 'claude' });
    expect(seatFamilyOf(panel(2), task('r.panel-2'))).toStrictEqual({ seat: 2, family: 'openai' });
    expect(panelledReviews(panel(2), [task('r'), task('r.security'), task('r.panel-2')])).toStrictEqual(['r']);
    expect(panelledReviews({ reviewPanel: null }, [task('r')])).toStrictEqual([]);
  });

  it('a drafted graph is bound with the seats the run was admitted with', () => {
    const run = { id: 'r31' as RunId, baseCommit: 'c', repo: '/w' } as unknown as Parameters<typeof graphBinding>[0]['run'];
    expect(graphBinding({ run, policy: { ...panel(3) } as unknown as Parameters<typeof graphBinding>[0]['policy'] }).reviewSeats).toBe(3);
    expect(graphBinding({ run, policy: { reviewPanel: null } as unknown as Parameters<typeof graphBinding>[0]['policy'] }).reviewSeats).toBe(1);
  });

  it('the example policy and the one init writes name no panel', async () => {
    for (const path of ['examples/policy.yaml', 'packages/api/setup/policy.yaml']) {
      expect(await readFile(join(ROOT, path), 'utf8')).not.toMatch(/reviewPanel/u);
    }
  });
});
