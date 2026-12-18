/**
 * The one place a component graph is built (D-A-I1-05).
 *
 * Provenance is read here, as the graph is built, and never again from the
 * components: `startRun` and `resumeRun` take only a graph this function
 * returned, and read the declarations it recorded. A graph changed after it
 * was built is a different object, carries no record, and is refused above
 * L1 as unbuilt.
 *
 * Provenance is positive (D-I1a-06). A component is safe only when it is an
 * instance of the real component for its slot — `LocalVault`,
 * `LocalDockerProvider`, and in a driver seat `ClaudeCodeDriver` or
 * `OpenAICompatibleDriver` (A-R6-04) — and declares nothing. One that
 * declares itself unsafe is named by its declaration; any other is named
 * unattested. So a wrapper that does not forward a stub's declaration fails
 * closed: it is not the real component either, and it is refused above L1
 * whether or not it was built before the graph was. A `Proxy` around a real
 * component is still that component, and passes.
 */
import { INSTALLERS, type DependencyInstaller } from '@olympus-ai/adapters';
import { ClaudeCodeDriver } from '@olympus-ai/driver-claude-code';
import { OpenAICompatibleDriver } from '@olympus-ai/driver-openai-compatible';
import { LocalDockerProvider } from '@olympus-ai/sandbox';
import type { SandboxSpec } from '@olympus-ai/sandbox';
import { IMAGE_CONTENT_ID, LocalVault } from '@olympus-ai/vault';
import type { ComponentGraph } from './run.js';

import { GitHubIntegrator, type Integrator } from './integrate.js';
import type { CheckReader } from './observation-plan.js';
import { declarationOf, type UnsafeDeclaration } from './safety.js';
import { SCANNERS, type SecurityScanners } from './security.js';

/**
 * What every sandbox the line provisions runs on and within (D-I1a-01). The
 * wall clock is not here: a build sandbox's is its scope's budget, a check
 * sandbox's is the check's timeout.
 */
export interface SandboxProfile {
  /** The image a driver task runs in: one that holds the driver's CLI. */
  readonly buildImage: string;
  /**
   * The image a driver whose CLI the build image does not hold runs in,
   * keyed by its `provenanceId()` (R9, D-R9-06): the Codex driver's. A driver
   * with no entry runs in `buildImage`.
   */
  readonly driverImages?: Readonly<Record<string, string>>;
  /** The image a verification check runs in: one that runs the stack's tools. */
  readonly checkImage: string;
  readonly limits: Readonly<Omit<SandboxSpec['limits'], 'wallClockMs'>>;
}

/** The image a task run through `driver` is provisioned from. */
export function imageFor(profile: SandboxProfile, driver: { provenanceId(): string }): string {
  const images = profile.driverImages ?? {};
  const id = driver.provenanceId();
  return Object.hasOwn(images, id) ? (images[id] ?? profile.buildImage) : profile.buildImage;
}

export interface GraphParts extends ComponentGraph {
  /** Required with `LocalDockerProvider`, which refuses a sandbox with no image or limits. */
  readonly profile?: SandboxProfile | null;
  /** The dependency installs the runtime runs (R34); `INSTALLERS` when omitted. Any other is a stand-in, and no run on it goes above L1. */
  readonly installers?: readonly DependencyInstaller[];
  /** The scanners security checks run; `SCANNERS` when omitted. Any other is a stand-in, and no run on it goes above L1. */
  readonly scanners?: SecurityScanners;
  /**
   * What lists the check runs on a commit, host-side with a read-only token
   * of its own (R8b). The line asks it for the base commit's at
   * `test-design`, to hold a drafted observation plan to the checks reported
   * there (R44b, #103). Null where the host names none: a run that drafts its
   * plan is then refused at admission (I5).
   */
  readonly checks?: CheckReader | null;
}

declare const BUILT: unique symbol;

/** A graph `buildGraph` made. The brand makes an unbuilt graph a compile error; the record makes one a runtime refusal. */
export type BuiltGraph = ComponentGraph & {
  readonly profile: SandboxProfile | null;
  readonly integrator: Integrator | null;
  readonly checks: CheckReader | null;
  readonly scanners: SecurityScanners;
  readonly installers: readonly DependencyInstaller[];
  readonly [BUILT]: true;
};

const provenance = new WeakMap<object, readonly UnsafeDeclaration[]>();

type Slot = 'vault' | 'sandbox' | 'driver' | 'reviewer';

/**
 * The drivers a seat attests: the Claude Code CLI, and any OpenAI-compatible
 * endpoint (A-R6-04). The second is real whatever endpoint it is configured
 * for, because what it can enforce does not depend on the endpoint: its tools
 * run in the sandbox, its calls go through a metered relay, and its family is
 * a declaration the run records rather than one the builder could check.
 */
function isRealDriver(c: object): boolean {
  return c instanceof ClaudeCodeDriver || c instanceof OpenAICompatibleDriver;
}

/** The real component each slot attests, by its exported name. */
const REAL: Readonly<Record<Slot, { readonly name: string; readonly is: (c: object) => boolean }>> = {
  vault: { name: 'LocalVault', is: (c) => c instanceof LocalVault },
  sandbox: { name: 'LocalDockerProvider', is: (c) => c instanceof LocalDockerProvider },
  driver: { name: 'ClaudeCodeDriver or OpenAICompatibleDriver', is: isRealDriver },
  reviewer: { name: 'ClaudeCodeDriver or OpenAICompatibleDriver', is: isRealDriver },
};

/** The declaration a slot's component carries, or the one the builder gives a component it cannot attest; undefined when it is real. */
function attest(slot: Slot, component: object): UnsafeDeclaration | undefined {
  const declared = declarationOf(slot, component);
  if (declared !== undefined) return declared;
  const real = REAL[slot];
  if (!real.is(component)) {
    return {
      component: `unattested ${slot}`,
      cannotEnforce: [
        `the ${slot} is not a ${real.name}, the ${slot} the graph builder can attest; a component it cannot attest may be a wrapper that dropped a stub's declaration, so no run on it goes above L1 (D-I1a-06)`,
      ],
    };
  }
  return undefined;
}

/** A driver whose calls go through no relay is unmetered, so it carries no run above L1 (A-I1a-02). */
function relayless(slot: 'driver' | 'reviewer', driver: ComponentGraph['driver']): UnsafeDeclaration | undefined {
  // Whether a relay exists does not depend on the grant, so none is given (A-R56-01).
  if (driver.relayRequest([]) !== null) return undefined;
  return {
    component: `${slot} ${driver.id}`,
    cannotEnforce: [`the ${slot} names no model relay, so what its calls cost is unmetered and no budget bounds them (A-I1a-02)`],
  };
}

/**
 * A graph that cannot merge carries no run above L1: at L2 the runtime merges
 * after the integrate approval, and nothing else may (D-I1b-05). Only a
 * `GitHubIntegrator` is attested, as only the real components are.
 */
function unmerged(integrator: object | null): UnsafeDeclaration | undefined {
  if (integrator === null) {
    return { component: 'no integrator', cannotEnforce: ['the graph has no integrator, so a passed run cannot be merged by the runtime; a human merges it, so no run on it goes above L1 (D-I1b-05)'] };
  }
  if (integrator instanceof GitHubIntegrator) return undefined;
  return {
    component: 'unattested integrator',
    cannotEnforce: ['the integrator is not a GitHubIntegrator, the integrator the graph builder can attest, so what it merges and with which credential is unknown (D-I1b-05)'],
  };
}

/**
 * Scanners other than the ones this package declares are stand-ins: a check
 * of them shows what the stand-in does, not what the pinned image would
 * (R17). A test rig uses one on a sandbox that runs no images.
 */
function unattestedScanners(scanners: SecurityScanners): UnsafeDeclaration | undefined {
  const stand = [scanners.secretScan === SCANNERS.secretScan ? [] : ['secret-scan'], scanners.staticAnalysis === SCANNERS.staticAnalysis ? [] : ['static-analysis']].flat();
  if (stand.length === 0) return undefined;
  return {
    component: 'unattested scanners',
    cannotEnforce: stand.map((kind) => `the ${kind} scanner is not the one the runtime declares for its kind, so its findings are not the pinned image's (R17)`),
  };
}

/**
 * Installers other than the declared ones (R34): what a run's checks run
 * over is then what the stand-in wrote, not what the pinned image installs
 * from the lockfile. A test rig uses one on a sandbox that runs no images.
 */
function unattestedInstallers(installers: readonly DependencyInstaller[]): UnsafeDeclaration | undefined {
  const stand = installers.filter((i) => !INSTALLERS.includes(i)).map((i) => i.lockfile);
  if (stand.length === 0 && installers.length === INSTALLERS.length) return undefined;
  return {
    component: 'unattested installers',
    cannotEnforce: [`the dependency installers are not the ones the runtime declares${stand.length === 0 ? '' : ` (${stand.join(', ')})`}, so what the checks ran over is not the pinned install of the lockfile (R34)`],
  };
}

/**
 * Builds the graph, reading every component's provenance as it does. Order of
 * the declarations: vault, sandbox, driver, reviewer. A reviewer that is the
 * driver itself is read once.
 */
/**
 * Every image a driver call can run in names its content, `sha256:` and 64
 * hex digits, or the graph is not built (A-R53-01, D-R53-03). A tag or a
 * repository digest is a name the engine can answer with other bytes; an ID
 * is the image, and it is what the evidence records the call ran in. Refused
 * here, at composition, rather than on the first call, where it would be an
 * attempt that failed and was retried. The check image is not a driver call's
 * and is not held to it.
 */
function checkDriverImages(profile: SandboxProfile): void {
  const named: Array<[string, unknown]> = [['buildImage', profile.buildImage], ...Object.entries(profile.driverImages ?? {}).map(([id, image]): [string, unknown] => [`driverImages[${JSON.stringify(id)}]`, image])];
  for (const [slot, image] of named) {
    if (typeof image !== 'string' || !IMAGE_CONTENT_ID.test(image)) {
      throw new Error(`buildGraph: the profile's ${slot} is ${JSON.stringify(image)}, not a content ID (sha256: and 64 hex digits); a driver call runs only in an image named by its content (A-R53-01)`);
    }
  }
}

export function buildGraph(parts: GraphParts): BuiltGraph {
  const { profile, scanners, installers, ...components } = parts;
  if ((profile ?? null) === null && components.sandbox instanceof LocalDockerProvider) {
    throw new Error('buildGraph: a LocalDockerProvider needs a sandbox profile; it refuses a sandbox with no image or limits (D-I1a-01)');
  }
  if (profile !== undefined && profile !== null) checkDriverImages(profile);
  const declarations: UnsafeDeclaration[] = [];
  const slots = [['vault', components.vault], ['sandbox', components.sandbox], ['driver', components.driver], ['reviewer', components.reviewer]] as const;
  for (const [slot, component] of slots) {
    if (slot === 'reviewer' && component === components.driver) continue;
    const declared = attest(slot, component);
    if (declared !== undefined) {
      declarations.push(declared);
      continue;
    }
    if (slot === 'driver' || slot === 'reviewer') {
      const unmetered = relayless(slot, components[slot]);
      if (unmetered !== undefined) declarations.push(unmetered);
    }
  }
  // Each drafting seat's driver is attested as the build driver is, unless it is one already attested (R19).
  const drafting = components.drafting ?? null;
  const panel = components.panel ?? [];
  // And each later review panel seat's, named by its host seat (R31).
  const seated: Array<[string, ComponentGraph['driver']]> = [
    ...(drafting === null ? [] : Object.entries(drafting) as Array<[string, ComponentGraph['driver']]>),
    ...panel.map((driver, i): [string, ComponentGraph['driver']] => [`reviewer${String(i + 2)}`, driver]),
  ];
  {
    const seen = new Set<object>([components.driver, components.reviewer]);
    for (const [seat, driver] of seated) {
      if (seen.has(driver)) continue;
      seen.add(driver);
      const declared = attest('driver', driver);
      if (declared !== undefined) declarations.push({ ...declared, component: `${declared.component} (${seat})` });
      else {
        const unmetered = relayless('driver', driver);
        if (unmetered !== undefined) declarations.push({ ...unmetered, component: `${unmetered.component} (${seat})` });
      }
    }
  }
  const merger = unmerged(components.integrator ?? null);
  if (merger !== undefined) declarations.push(merger);
  const scanning = unattestedScanners(scanners ?? SCANNERS);
  if (scanning !== undefined) declarations.push(scanning);
  const installing = unattestedInstallers(installers ?? INSTALLERS);
  if (installing !== undefined) declarations.push(installing);
  const graph = Object.freeze({ ...components, drafting: drafting === null ? null : Object.freeze({ ...drafting }), panel: Object.freeze([...panel]), integrator: components.integrator ?? null, checks: components.checks ?? null, profile: profile ?? null, scanners: scanners ?? SCANNERS, installers: Object.freeze([...(installers ?? INSTALLERS)]) }) as BuiltGraph;
  provenance.set(graph, Object.freeze(declarations));
  return graph;
}

/** The declaration an unbuilt graph is refused under: nothing read its components when it was assembled. */
const UNBUILT: UnsafeDeclaration = {
  component: 'unbuilt graph',
  cannotEnforce: ['the component graph was not made by buildGraph, so no component in it was attested when it was assembled (D-A-I1-05)'],
};

/** Whether `buildGraph` made this graph. */
export function isBuilt(graph: ComponentGraph): graph is BuiltGraph {
  return provenance.has(graph);
}

/** Every declaration recorded when the graph was built; an unbuilt graph is one declaration of its own. */
export function provenanceOf(graph: ComponentGraph): readonly UnsafeDeclaration[] {
  return provenance.get(graph) ?? [UNBUILT];
}
