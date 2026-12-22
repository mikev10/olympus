// I3: a learning proposal names a grant an agent was given, or a denial its
// work met, and nothing else. What judges the work (an acceptance test, the
// verification manifest, a rubric, the corpus, a metric, an approval and a
// cap) is outside the union, so no proposal can name it, and the loop cannot
// propose to loosen the bar its own runs are measured against (R11).
import type { RoleId } from '@olympus-ai/core';
import type { ProposalTarget } from '@olympus-ai/vault';

const builder = 'builder' as RoleId;

export const role: ProposalTarget = { kind: 'role', role: builder };
export const station: ProposalTarget = { kind: 'station', role: builder, station: 'verify' };
export const host: ProposalTarget = { kind: 'egress-host', role: builder, host: 'api.example.com' };
export const registry: ProposalTarget = { kind: 'install-registry', host: 'registry.npmjs.org' };
export const escalation: ProposalTarget = { kind: 'escalation', role: builder };
export const refused: ProposalTarget = { kind: 'refused-connection', role: builder, station: 'build', host: null };
export const relay: ProposalTarget = { kind: 'refused-relay', role: builder, station: 'build', bound: 'cost' };

export const acceptanceTest: ProposalTarget = { kind: 'acceptance-test', path: 'test/acceptance.test.ts' }; // expect-error TS2322: '"acceptance-test"' is not assignable
export const manifest: ProposalTarget = { kind: 'verification-manifest', path: '.factory/verification.json' }; // expect-error TS2322: '"verification-manifest"' is not assignable
export const rubric: ProposalTarget = { kind: 'rubric', path: 'rubrics/review.md' }; // expect-error TS2322: '"rubric"' is not assignable
export const corpus: ProposalTarget = { kind: 'corpus', path: 'benchmark/corpus' }; // expect-error TS2322: '"corpus"' is not assignable
export const metric: ProposalTarget = { kind: 'metric', name: 'escapedFalseDone' }; // expect-error TS2322: '"metric"' is not assignable
export const approval: ProposalTarget = { kind: 'approval', key: 'integrate:1' }; // expect-error TS2322: '"approval"' is not assignable
export const cap: ProposalTarget = { kind: 'cap', station: 'build' }; // expect-error TS2322: '"cap"' is not assignable
