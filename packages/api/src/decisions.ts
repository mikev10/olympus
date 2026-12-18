/**
 * The enforcement record's one write path in the runtime (P14). Every control
 * that decides — admission, the station machine, the line, an approval, the
 * egress proxy, the model relay — has its decision written here by the
 * runtime that holds the Vault, naming the decider (D-P14-09). A write that
 * fails throws: a decision with no record does not take effect (I5, D-P14-07).
 */
import { randomUUID } from 'node:crypto';
import type { RunId, StationId, StationRefusal, TaskId, VaultRef } from '@olympus-ai/core';
import type { EgressLog, SandboxSpec } from '@olympus-ai/sandbox';
import type { AdmissionRefusal, DecisionCause, Vault } from '@olympus-ai/vault';
import type { RequestProblem } from './validate.js';

export interface DecisionSite {
  readonly vault: Vault;
  readonly runId: RunId;
  readonly taskId: TaskId | null;
  readonly station: StationId | null;
}

export async function recordDecision(site: DecisionSite, decision: DecisionCause): Promise<VaultRef> {
  return site.vault.recordDecision({
    runId: site.runId,
    taskId: site.taskId,
    station: site.station,
    decidedAt: new Date().toISOString(),
    occurrence: randomUUID(),
    decision,
    collectedBy: 'runtime',
  });
}

/**
 * Whether a decision is about a person's view of a run and not about the run
 * (R32). Every derivation leaves these out where it reads decisions, so a
 * view opened, read, or refused changes no rate, report, or trace (I2).
 */
export function isPreviewDecision(decision: DecisionCause): boolean {
  switch (decision.cause) {
    case 'preview-opened':
    case 'preview-closed':
    case 'preview-refused':
      return true;
    default:
      return false;
  }
}

/** Each problem's path and code; the message is not kept, because it can quote what the caller sent (D-P14-06). */
export function problemCodes(problems: readonly RequestProblem[]): AdmissionRefusal & { reason: 'invalid-request' } {
  return { reason: 'invalid-request', problems: problems.map((p) => ({ path: p.path, code: p.code })) };
}

/** Who made a station refusal: the line for what it found itself — a park, a failed gate, a base that did not do what was declared, a tamper, a violation — and the station machine for the rest. */
export function stationDecider(refusal: StationRefusal): 'station-machine' | 'line' {
  switch (refusal.reason) {
    case 'parked':
    case 'base-mismatch':
    case 'gate-failed':
    case 'spec-part-missing':
    case 'denial-check-missing':
    case 'lock-tamper':
    case 'violation':
    case 'same-family-drafter':
    case 'panel-seat-family':
      return 'line';
    case 'unsafe-above-l1':
    case 'capability-missing':
    case 'same-family-reviewer':
    case 'panel-missing':
    case 'approval-blocked':
    case 'approval-required':
    case 'cancelled':
    case 'halted':
      return 'station-machine';
  }
}

/**
 * Records that a sandbox with a proxy was started, and returns the id its
 * closing will name; null for a sandbox with none, which decides nothing
 * (A-R41-01). A sandbox has a proxy exactly when its spec asks for an
 * allowlist, which is the runtime's own spec, so nothing here rests on what a
 * provider reports. Called once the sandbox is provisioned and before
 * anything runs in it: until the closing is written, the record says that
 * verdicts are owed, and a process that stops in between leaves that said.
 */
export async function openEgress(site: DecisionSite, spec: Pick<SandboxSpec, 'egress'>): Promise<string | null> {
  if (spec.egress.mode !== 'allowlist') return null;
  const sandbox = randomUUID();
  await recordDecision(site, { cause: 'egress-opened', decidedBy: 'line', sandbox });
  return sandbox;
}

/**
 * One decision per connection the proxy logged, whatever its verdict
 * (D-P14-04). A sandbox with no proxy decided none. Where the sandbox was
 * opened in the record, its closing follows the last connection, carrying
 * the proxy's own count: written last, so a stop part-way through the
 * connections leaves the opening unclosed, never a count the record does not
 * hold (A-R41-01). A sandbox the runtime opened whose provider returns no
 * log is not closed: no proxy's count was read, and a closing of zero would
 * say one was (I5; R41 review, gemini-5).
 */
export async function recordEgress(site: DecisionSite, egress: EgressLog, opened: string | null = null): Promise<void> {
  if (egress.kind === 'none') return;
  for (const connection of egress.connections) {
    await recordDecision(site, { cause: 'egress-connection', decidedBy: 'egress-proxy', connection });
  }
  if (opened !== null) await recordDecision(site, { cause: 'egress-closed', decidedBy: 'egress-proxy', sandbox: opened, connections: egress.connections.length });
}
