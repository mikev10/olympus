import { R73_ASSERTIONS } from './review-depth.js';
import { R31_ASSERTIONS } from './panel.js';
import type { AutonomyLevel, RunId, StationId } from '@olympus-ai/core';
import { compileError, compileOk, external, runtime } from '../kit/assert.js';
import { ADAPTER_REFUSAL_REFUSES_L3_END_TO_END, UNANALYSED_TESTS_ESCALATE_THE_APPROVAL, UNSAFE_DECLARATION_SURVIVES_COMPOSITION } from './composition.js';
import { FAILED_INTEGRATION_NEVER_REPORTS_DONE, INTEGRATE_MERGES_THE_VERIFIED_TREE } from './integration.js';
import { R4_I5 } from './parallel.js';
import { INVARIANTS, type InvariantEntry } from '../kit/types.js';
import { R17_I5, R41_SCANNER_I5 } from './security.js';
import { OVER_REQUEST_REFUSED_AT_ADMISSION, STATION_MISSING_CAPABILITY_REFUSED, TASK_ATTEMPTS_ARE_BOUNDED } from './line-assertions.js';
import { doingTheWork, RIG_TOOLS, withLine } from './line.js';
import { UNSUPPORTED_STACK_IS_LOUD } from './adapters.js';
import { HTTP_PROBE_ABSENT_IS_NAMED } from './http.js';
import { R3_ASSERTIONS } from './browser.js';
import {
  BLOCKED_ADDRESS,
  BLOCKED_NAME,
  ORIGIN_BODY,
  ORIGIN_PORT,
  allowlistControls,
  dockerHas,
  originName,
  refusalFrom,
  specFor,
  throughProxy,
  withOrigin,
  withProvider,
  withSandbox,
} from './local-sandbox.js';
import { MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE, MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_CHAT, MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_RESPONSES, MODEL_RELAY_SOURCE_IS_IN_NO_ARGUMENT } from './local-relay.js';
import { MODEL_RELAY_REFUSES_AN_UNDECLARED_LOCAL_ENDPOINT } from './local-endpoint.js';
import { BASE_DECLARATION_HAS_NO_DEFAULT, NOTHING_FAILING_ON_THE_BASE_IS_REFUSED, SUITE_CHECK_RUNS_WHAT_IT_NAMES, UNSTARTED_BASE_CHECK_REFUSES } from './base-run.js';
import { OUTCOMES_REFUSE_WITHOUT_A_SAMPLE } from './outcomes.js';
import { TELEMETRY_GUESSES_NOTHING } from './telemetry.js';
import { contendOnCommit, withVaultDirs } from './local-vault.js';
import { assertPolicyLoadIsHardened } from './policy-file.js';
import { BUILD_CAP, GRANTED_ROLE, ROLE_CEILING, grantingDocument } from './policy.js';
import { ADAPTER_REFUSAL_ENFORCED_AT_ADMISSION, CHECK_COMMAND_HAS_A_GRAMMAR, MISSING_CHECK_OR_SHRUNKEN_SUITE_REFUSES, WORKSPACE_IS_WRITABLE_BY_THE_TASK } from './verification.js';
import { INDETERMINATE_PROBE_LOWERS, UNSUPPORTED_STACK_REFUSES, REFUSAL_NAMES_THE_BOUNDING_TERM } from './readiness.js';
import { R20_I5 } from './roles.js';
import { R13A_I5, R84_NIGHTLY_I5 } from './nightly.js';
import { R87_I5 } from './audit-egress.js';
import { R120_I5 } from './audit-errors.js';
import { R107_I5 } from './audit-requests.js';
import { R34_I5 } from './install.js';
import { R62_I5 } from './install-reuse.js';
import { R43_I5 } from './readiness-install.js';
import { R84_I5 } from './pnpm-install.js';
import { R126_I5, R46A_I5 } from './release.js';
import { R36A_I5 } from './first-run.js';
import { R40_I5 } from './admission-readiness.js';
import { R37_I5 } from './gate-retry.js';
import { R41_I5 } from './enforcement-record.js';
import { R58_I5 } from './refusals.js';
import { R67_I5, R89_I5 } from './committed-trees.js';
import { R36B_I5 } from './init.js';
import { R64_I5 } from './first-run-ready.js';
import { R97_I5 } from './admission-reads.js';
import { R103_I5 } from './admission-bounds.js';
import { R104_I5 } from './base-reads.js';
import { R106_I5 } from './task-ids.js';
import { R109_I5 } from './late-admission.js';
import { R55_I5, R65_I5 } from './startup-key.js';
import { R29_I5, R69_I5 } from './stacks.js';
import { R51_I5 } from './go.js';
import { R51_GO_DOCKER_I5 } from './go-docker.js';
import { R25_ASSERTIONS } from './property.js';
import { R28_ASSERTIONS } from './findings.js';
import { R8A_I5 } from './observe.js';
import { R11_I5 } from './learning.js';
import { R8B_I5 } from './observe-plan.js';
import { R30_I5, R111_I5 } from './deploy-signals.js';
import { R8A_REVIEW_I5 } from './observe-review.js';
import { R13B_I5 } from './nightly-review.js';
import { R22_I5, R96_I5 } from './triggers.js';
import { R10_I5 } from './ratchet.js';
import { R60_ASSERTIONS } from './derived-drafts.js';
import { R44A_ASSERTIONS } from './judged-checks.js';
import { R19_ASSERTIONS, R44B_DRAFTING } from './drafting.js';
import { R5A_ASSERTIONS } from './planning.js';
import { R16_ASSERTIONS } from './bug-fix.js';
import { R24_I5 } from './repo-instructions.js';
import { R53_I5 } from './harness-image.js';
import { R83_I5 } from './scan-coverage.js';
import { R85_I5 } from './scan-held.js';
import { R93_I5 } from './scan-named.js';
import { R113_I5, R94_I5 } from './scan-bytes.js';
import { R118_I5 } from './scan-generic.js';
import { R112_I5 } from './scan-overlap.js';
import { R119_I5 } from './scan-position.js';
import { R80_I5 } from './scan-reach.js';
import { R47_I5 } from './scanning.js';
import {
  PREVIEW_RECORDED_BEFORE_IT_IS_READ,
  PREVIEW_TOKEN_NEVER_REACHES_THE_SANDBOX,
  PREVIEW_CLOSES_WITH_ITS_SANDBOX,
  PREVIEW_ONLY_AT_A_GATE_OVER_THE_ACCEPTED_TREE,
  PREVIEW_SERVER_THAT_NEVER_LISTENS,
  PREVIEW_UNAVAILABLE_ON_A_PROVIDER_WITHOUT_IT,
} from './preview.js';

/** The declaration order the graph builder promises: vault, sandbox, driver, then the integrator a stub graph lacks (D-I1b-05). */
const SKELETON_COMPONENTS: readonly string[] = ['StubVault', 'StubSandboxProvider', 'StubDriver', 'no integrator', 'unattested scanners'];

/** Processes contending on one run's state. More than a pair, so a primitive that happens to serialise two writers is still exposed. */
const CONTENDERS = 8;

/** I5: Fail closed. */
export const I5: InvariantEntry = {
  title: INVARIANTS.I5,
  assertions: [
    // R31: the review panel.
    ...R31_ASSERTIONS.I5,
    ...R73_ASSERTIONS.I5,
    // R53: the image every driver call ran in, by content (A-R53-01).
    ...R53_I5,
    // R24: the target repository's instructions as granted context.
    ...R24_I5,
    // R20: the role compiler.
    // R19: drafting at spec and test-design.
    // R36a: the pinned CLI calls every tier's model (#152). Paid, under the run-driver label.
    external({
      id: 'I5.every-tier-model-callable-by-the-pinned-cli',
      title:
        "every tier's model is one the pinned CLI can call: one minimal call per tier through the driver's own image reaches the model the tier resolves to, "
        + 'so a tier map and a CLI pin that drift apart fail here rather than parking every seat of that tier (#152)',
      level: 'runtime',
      package: '@olympus-ai/driver-claude-code',
      file: 'test/invariants.test.ts',
    }),
    ...R19_ASSERTIONS.I5,
    ...R44B_DRAFTING.I5,
    ...R60_ASSERTIONS.I5,
    // R44a: what a drafted check may be judged by.
    ...R44A_ASSERTIONS.I5,
    // R5a: drafting at plan.
    ...R5A_ASSERTIONS.I5,
    ...R36A_I5,
    // R37: a run parked on its gate says which check failed.
    ...R37_I5,
    // R41: a resume finishes a stored record, an unclosed sandbox shows, and a credential in a file name reaches no record.
    ...R41_I5,
    ...R41_SCANNER_I5,
    // R58: a call the relay refused for a spent budget parks its task without a retry.
    ...R58_I5,
    // R67: a base that holds a directory named as a dependency tree is refused at admission.
    ...R67_I5,
    // R89: a base that installs and holds a file where a dependency tree belongs is refused at admission, naming it.
    ...R89_I5,
    ...R36B_I5,
    // R64: the security checks are run once before any run, and init offers a second family without seating it.
    ...R64_I5,
    // R97: admission reads a run's artifacts only from inside the workspace.
    ...R97_I5,
    // R103: admission bounds how many artifacts a request names and how many bytes it reads.
    ...R103_I5,
    // R104: an error while admission reads the base is a refusal that leaves nothing behind.
    ...R104_I5,
    // R106: a task's id and role are held to an alphabet at admission.
    ...R106_I5,
    ...R109_I5,
    ...R55_I5,
    // R65: the Codex key and the endpoint's key are checked at start-up, or the endpoint's is said to be unchecked.
    ...R65_I5,
    ...R16_ASSERTIONS.I5,
    ...R20_I5,
    // R22: the trigger framework.
    ...R22_I5,
    ...R96_I5,
    // R10: the trust ratchet.
    ...R10_I5,
    // R13a: the nightly checks that call no model.
    ...R13A_I5,
    // R29: every supported stack carries every control the TypeScript set does.
    ...R29_I5,
    ...R51_I5,
    ...R51_GO_DOCKER_I5,
    ...R69_I5,
    ...R25_ASSERTIONS.I5,
    // R28: an unreadable or unlocated finding is never a clean one, and an unknown outcome is open.
    ...R28_ASSERTIONS.I5,
    // R34: a lockfile an install cannot verify, or an install that fails a hash, starts no check.
    ...R34_I5,
    // R62: a stored install that is not exactly the one asked for is made again, never used.
    ...R62_I5,
    // R43: a host a readiness install was refused is named from the proxy's log.
    ...R43_I5,
    // R84: pnpm 12's install is frozen and asks a failing registry once; its audit's failed request is read from standard error.
    ...R84_I5,
    ...R84_NIGHTLY_I5,
    // R87: an audit's sandbox asks its advisory host for the advisories and for nothing else.
    ...R87_I5,
    // R107: and by path, before its answer and after it, against a stand-in under the host's own name.
    ...R107_I5,
    ...R120_I5,
    ...R40_I5,
    ...R8A_I5,
    ...R11_I5,
    ...R8B_I5,
    ...R30_I5,
    ...R111_I5,
    ...R8A_REVIEW_I5,
    // R13b: the nightly reviewers.
    ...R13B_I5,
    // R17: security at the gate.
    ...R17_I5,
    // R4: parallel task execution.
    ...R4_I5,
    // R47: a Python audit and a scanner with no rule are refused, never read as clean.
    ...R47_I5,
    // R80: a scan that could find nothing is refused wherever a scan runs.
    ...R80_I5,
    // R83: a scan that read part of the tree is refused wherever a scan runs.
    ...R83_I5,
    // R85: a scan's coverage is held to what the tree holds, rule by rule and path by path.
    ...R85_I5,
    // R93: static analysis reads each source file under a name its language rule parses.
    ...R93_I5,
    // R94: the secret scan reads the bytes of every path it proved.
    ...R94_I5,
    ...R112_I5,
    ...R119_I5,
    ...R113_I5,
    // R118: the shipped rules report a generic secret whatever name a change gives its key.
    ...R118_I5,
    // R2: a rate over nothing, a run refused at admission, and an estimate with no history each refuse to guess.
    OUTCOMES_REFUSE_WITHOUT_A_SAMPLE,
    // R12: an unfinished run, an unrecorded time, and a lost reading are refused or marked, never guessed.
    TELEMETRY_GUESSES_NOTHING,
    INDETERMINATE_PROBE_LOWERS,
    UNSUPPORTED_STACK_REFUSES,
    REFUSAL_NAMES_THE_BOUNDING_TERM,
    INTEGRATE_MERGES_THE_VERIFIED_TREE,
    FAILED_INTEGRATION_NEVER_REPORTS_DONE,
    runtime({
      id: 'I5.policy-document-load-is-hardened',
      title: 'policy.yaml is read by a parser pinned to an exact version, and an alias, a document past the byte cap, and nesting past the depth limit are each refused by default and admitted only when that one setting is relaxed',
      run: assertPolicyLoadIsHardened,
    }),
    compileError({
      id: 'I5.transition-has-no-warn-and-continue',
      title:
        'StationTransition advances or refuses with a closed reason and the typed payload that reason names beside a message; there is no warned or degraded advance and no prose-only refusal',
      fixture: 'i5/transition-has-no-warn-and-continue.ts',
    }),
    compileError({
      id: 'I5.policy-refusal-is-explicit',
      title: 'PolicyResolution and CapabilityResolution refuse with a reason and detail or succeed with the value; no downgrade marker',
      fixture: 'i5/policy-refusal-is-explicit.ts',
    }),
    compileError({
      id: 'I5.station-requires-declared-capabilities',
      title: 'StationContract.requires accepts only keys of DriverCapabilities',
      fixture: 'i5/station-requires-declared-capabilities.ts',
    }),
    compileError({
      id: 'I5.adapter-set-declares-absent-controls',
      title: 'AdapterSet slots are T | null, never optional, and unavailableControls() is required',
      fixture: 'i5/adapter-set-declares-absent-controls.ts',
    }),
    compileError({
      id: 'I5.check-result-declares-suite-count',
      title: 'CheckResult.suiteCount is required: null is a declared unknown, omission is not representable',
      fixture: 'i5/check-result-declares-suite-count.ts',
    }),
    compileOk({
      id: 'I5.stubs-declare-unsafe',
      title:
        'StubVault, StubSandboxProvider, and StubDriver are each assignable to DeclaresUnsafe: the type shape, which a declare-only field would also satisfy; runtime existence is proved by I5.unsafe-component-refused-above-l1',
      fixture: 'i5/stubs-declare-unsafe.ts',
    }),
    runtime({
      id: 'I5.unsafe-component-refused-above-l1',
      title:
        'startRun with every stub wired is refused at L2 and L3, naming StubVault, StubSandboxProvider, StubDriver, its missing integrator, and its stand-in scanners in that order, before anything is recorded; at L1 the same graph is not refused as unsafe and carries the hello fixture through review to the integrate approval',
      run: async () => {
        await withLine('s1-hello-', async (rig) => {
          const [api, core, sandbox, vault] = await Promise.all([
            import('@olympus-ai/api'),
            import('@olympus-ai/core'),
            import('@olympus-ai/sandbox'),
            import('@olympus-ai/vault'),
          ]);
          // The stub as it is, declaring the tools the rig grants and nothing else of its own, so it is still named StubDriver (D-R36a-07).
          const stub = Object.assign(Object.create(new core.StubDriver()) as InstanceType<typeof core.StubDriver>, { declaredTools: () => RIG_TOOLS });
          const stubSandbox = new sandbox.StubSandboxProvider();
          const builder = doingTheWork(stub, stubSandbox);
          const components = api.buildGraph({
            vault: new vault.StubVault(rig.dirs.artifacts),
            sandbox: stubSandbox,
            driver: builder,
            reviewer: builder,
            workspaces: rig.workspaces,
            scanners: api.STAND_IN_SCANNERS,
          });

          for (const level of [2, 3] as const) {
            const outcome = await api.startRun(await rig.request(components, { requestedLevel: level }));
            if (outcome.ok || outcome.reason !== 'unsafe-above-l1') {
              const got = outcome.ok ? 'ok' : outcome.reason;
              throw new Error(`I5: a run at L${String(level)} with every stub wired was not refused as unsafe-above-l1 (got ${got})`);
            }
            const names = outcome.unsafe.map((u) => u.component);
            if (names.join(',') !== SKELETON_COMPONENTS.join(',')) {
              throw new Error(`I5: the L${String(level)} refusal named [${names.join(', ')}]; expected [${SKELETON_COMPONENTS.join(', ')}]`);
            }
            for (const u of outcome.unsafe) {
              if (u.cannotEnforce.length === 0) throw new Error(`I5: ${u.component} declares itself unsafe but names nothing it cannot enforce`);
            }
            let recorded = true;
            try {
              await components.vault.readRunState(rig.runId);
            } catch {
              recorded = false;
            }
            if (recorded) throw new Error(`I5: the L${String(level)} refusal left run state behind`);
          }

          const l1 = await api.startRun(await rig.request(components));
          if (l1.ok || l1.reason !== 'refused' || l1.at !== 'integrate' || l1.transition.reason !== 'approval-required') {
            const got = l1.ok ? 'a completed run' : l1.reason === 'refused' ? `${l1.at}: ${l1.transition.reason}` : l1.reason;
            throw new Error(`I5: the hello fixture at L1 ended as ${got}, not at the integrate approval; a runtime that refuses everything does not satisfy this assertion`);
          }
        });
      },
    }),
    runtime({
      id: 'I5.stale-commit-is-refused-under-contention',
      title:
        'concurrent commitRunState calls from separate processes against one ifVersion leave exactly one winner holding the whole record; every loser is refused with a reason rather than silently applied, and a stale commit afterwards stores nothing',
      run: async () => {
        await withVaultDirs('p1-i5-contend-', async (dirs, base) => {
          const runId = 'i5-contend';
          const outcomes = await contendOnCommit(dirs, base, runId, '0', CONTENDERS);

          const winners = outcomes.filter((o) => o.ok);
          if (winners.length !== 1) {
            const detail = outcomes.map((o) => `${o.tag}: ${o.ok ? `stored ${String(o.version)}` : `refused (${o.message})`}`);
            throw new Error(
              `I5: ${String(CONTENDERS)} processes committed run state from version 0 and ${String(winners.length)} succeeded; ` +
                'exactly one may. A lost update is a silent degrade of the only record task status lives in.' +
                `\n  ${detail.join('\n  ')}`,
            );
          }
          const [winner] = winners;
          if (winner === undefined) throw new Error('I5: the winner list has one entry and no entry in it');
          if (winner.version !== '1') {
            throw new Error(`I5: the winning commit stored version ${String(winner.version)}, expected 1`);
          }
          for (const loser of outcomes.filter((o) => !o.ok)) {
            if (loser.message === '') {
              throw new Error(`I5: the refused commit from ${loser.tag} carries no reason; a refusal that says nothing is a silent failure`);
            }
          }

          // The record that landed must be one writer's whole state, not a
          // blend: each child tags its own `tasks`, so the stored state names
          // exactly one of them.
          const { LocalVault } = await import('@olympus-ai/vault');
          const vault = new LocalVault(dirs);
          const stored = await vault.readRunState(runId as RunId);
          if (stored.version !== '1') throw new Error(`I5: the stored state is at version ${stored.version}, expected 1`);
          const tags = Object.keys(stored.tasks);
          if (tags.length !== 1 || tags[0] !== winner.tag) {
            throw new Error(`I5: the stored state carries tasks [${tags.join(', ')}]; expected only the winner's ${winner.tag}`);
          }

          // The same refusal, uncontended: a commit from a version that has
          // already been superseded stores nothing at all.
          let stale = true;
          try {
            await vault.commitRunState({ ...stored, version: '0' }, '0');
          } catch {
            stale = false;
          }
          if (stale) throw new Error('I5: a commit from the superseded version 0 was accepted');
          const after = await vault.readRunState(runId as RunId);
          if (after.version !== '1' || Object.keys(after.tasks).join(',') !== winner.tag) {
            throw new Error(`I5: the refused stale commit changed the store to version ${after.version} with tasks [${Object.keys(after.tasks).join(', ')}]`);
          }
        });
      },
    }),
    runtime({
      id: 'I5.over-request-refused',
      title:
        'the real engine refuses a level above the global cap, the station cap, or the role ceiling with reason exceeds-cap, carries no level on the refusal, and grants a request at or below the tightest bound at exactly the level asked for',
      run: async () => {
        const { StrictPolicyEngine } = await import('@olympus-ai/core');
        const engine = new StrictPolicyEngine();
        const policy = engine.resolvePolicy(grantingDocument());

        // Three bounds, three different values, so each refusal names the one
        // that actually bit. `build` is capped below the role ceiling, which is
        // itself below the global cap.
        const overRequests: Array<{ readonly level: AutonomyLevel; readonly station: StationId; readonly bound: string }> = [
          { level: 2, station: 'build', bound: `the ${String(BUILD_CAP)} cap on build` },
          { level: 3, station: 'verify', bound: `the role ceiling of ${String(ROLE_CEILING)}` },
        ];
        for (const { level, station, bound } of overRequests) {
          const outcome = engine.resolveAutonomy(level, station, GRANTED_ROLE, policy);
          if (outcome.ok) {
            throw new Error(
              `I5: L${String(level)} at '${station}' was granted at L${String(outcome.level)} against ${bound}. ` +
                'An over-request must be refused; a downgrade returns a level the caller never asked for and did not ' +
                'agree to, while reporting success.',
            );
          }
          if (outcome.reason !== 'exceeds-cap') {
            throw new Error(`I5: L${String(level)} at '${station}' was refused as '${outcome.reason}'; expected 'exceeds-cap'`);
          }
          if (Object.hasOwn(outcome, 'level')) {
            throw new Error(`I5: the refusal for L${String(level)} at '${station}' carries a level; there must be nothing on it to mistake for a grant`);
          }
          if (outcome.detail === '') {
            throw new Error(`I5: the refusal for L${String(level)} at '${station}' carries no detail`);
          }
        }

        // The global cap, which the fixture document sets to the maximum and
        // so can never bite on its own. Lowered here, it must refuse a request
        // the station cap and role ceiling would both have allowed.
        const grounded = engine.resolvePolicy({ ...grantingDocument(), globalCap: 0, stationCaps: {} });
        const global = engine.resolveAutonomy(1, 'verify', GRANTED_ROLE, grounded);
        if (global.ok) {
          throw new Error(`I5: L1 at 'verify' was granted at L${String(global.level)} under a global cap of L0`);
        }
        if (global.reason !== 'exceeds-cap') {
          throw new Error(`I5: a request above the global cap was refused as '${global.reason}'; expected 'exceeds-cap'`);
        }
        if (!global.detail.includes('global L0')) {
          throw new Error(`I5: the refusal does not name the bound that bit: ${global.detail}`);
        }
        if (!engine.resolveAutonomy(0, 'verify', GRANTED_ROLE, grounded).ok) {
          throw new Error('I5: L0 under a global cap of L0 was refused; the cap is a ceiling, not an exclusion');
        }

        // The control: a request within every bound is granted, and granted at
        // the level requested rather than raised or lowered to a cap. An engine
        // that refused everything would satisfy the loop above.
        for (const level of [0, 1] as const) {
          const outcome = engine.resolveAutonomy(level, 'build', GRANTED_ROLE, policy);
          if (!outcome.ok) {
            throw new Error(`I5: L${String(level)} at 'build' is within every bound and was refused (${outcome.reason}: ${outcome.detail})`);
          }
          if (outcome.level !== level) {
            throw new Error(`I5: L${String(level)} at 'build' resolved to L${String(outcome.level)}; a request inside the caps is granted as asked, never adjusted`);
          }
        }
      },
    }),
    runtime({
      id: 'I5.malformed-document-refused-at-resolve',
      title:
        'resolvePolicy refuses a value that does not validate as a PolicyDocument, even though the parameter type says it is one, so a caller that asserts past the compiler cannot resolve a grant out of a malformed document; a genuine document still resolves',
      run: async () => {
        const { StrictPolicyEngine } = await import('@olympus-ai/core');
        const engine = new StrictPolicyEngine();
        const document = grantingDocument();
        const scope = document.roles[GRANTED_ROLE];
        if (scope === undefined) throw new Error('I5: the fixture document defines no granted role');

        // Each of these is what a caller produces by writing `value as
        // PolicyDocument`. Without the guard, the first resolves a global cap
        // of 99 and grants every level; the rest widen a scope the document
        // never authorised.
        const rogues: Array<{ readonly what: string; readonly value: unknown }> = [
          { what: 'a global cap of 99', value: { ...document, globalCap: 99 } },
          { what: 'a role ceiling of 99', value: { ...document, roles: { [GRANTED_ROLE]: { ...scope, autonomyCeiling: 99 } } } },
          { what: 'a station id that is not one of the ten', value: { ...document, roles: { [GRANTED_ROLE]: { ...scope, stations: ['deploy'] } } } },
          { what: 'an unknown top-level key', value: { ...document, backdoor: true } },
        ];
        for (const { what, value } of rogues) {
          let refused = false;
          try {
            engine.resolvePolicy(value as never);
          } catch {
            refused = true;
          }
          if (!refused) {
            throw new Error(
              `I5: resolvePolicy accepted ${what}. The parameter type is a compiler claim, and a control that holds ` +
                'only while every caller remembers to validate first is not closed.',
            );
          }
        }

        // The control: a genuine document resolves. A guard that threw on
        // everything would satisfy the loop above and break the engine.
        const policy = engine.resolvePolicy(document);
        if (policy.globalCap !== document.globalCap) {
          throw new Error(`I5: a valid document resolved to globalCap ${String(policy.globalCap)}, expected ${String(document.globalCap)}`);
        }
      },
    }),
    runtime({
      id: 'I5.malformed-autonomy-level-refused',
      title:
        'resolveAutonomy refuses a requested level that is not one of the four, rather than comparing it against the cap: NaN, a negative, and a fraction all survive a numeric comparison and would otherwise be answered with success carrying a level that is not a level',
      run: async () => {
        const { AUTONOMY_LEVELS, StrictPolicyEngine } = await import('@olympus-ai/core');
        const engine = new StrictPolicyEngine();
        const policy = engine.resolvePolicy(grantingDocument());

        for (const [label, level] of [
          ['NaN', Number.NaN], ['-1', -1], ['2.5', 2.5], ['4', 4],
        ] as const) {
          let refused = false;
          try {
            const outcome = engine.resolveAutonomy(level as never, 'verify', GRANTED_ROLE, policy);
            if (outcome.ok) {
              throw new Error(
                `I5: resolveAutonomy answered ${label} with success at level ${String(outcome.level)}. ` +
                  'An unsupported input is a refusal, and success is the one answer a caller must never get for a ' +
                  'level nobody can honour.',
              );
            }
          } catch (error) {
            if (error instanceof Error && error.message.startsWith('I5:')) throw error;
            refused = true;
          }
          if (!refused) throw new Error(`I5: resolveAutonomy returned a refusal rather than refusing ${label} outright`);
        }

        // The control: every real level is still answered normally.
        for (const level of AUTONOMY_LEVELS) {
          const outcome = engine.resolveAutonomy(level, 'verify', GRANTED_ROLE, policy);
          const allowed = level <= ROLE_CEILING;
          if (outcome.ok !== allowed) {
            throw new Error(`I5: level ${String(level)} at 'verify' was ${outcome.ok ? 'granted' : 'refused'}, expected the opposite`);
          }
        }
      },
    }),
    runtime({
      id: 'I5.sandbox-egress-allowlist-enforced',
      title:
        'a sandbox provisioned with egress mode allowlist reaches the one host it names and no other, by name and by address; ' +
        'the direct route does not exist, so unsetting every proxy variable reaches nothing; an empty allow list is refused rather ' +
        'than read as deny-all or allow-all; and deny-all is unchanged, with --network none, no proxy, and no network created',
      run: async () => {
        await withProvider('i5-egress-allowlist-', async (provider, dirs) => {
          // An allowlist that names nothing is refused. It is not deny-all wearing the wrong
          // name, and it is not permission to reach everything; either reading would be the
          // silent degrade this invariant exists to refuse (D-P2-07, reversed by P10).
          const empty = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { egress: { mode: 'allowlist', allow: [] } })));
          if (empty.layer !== 'egress') {
            throw new Error(`I5: an empty allowlist was refused at the ${empty.layer} layer, not the egress layer`);
          }

          // deny-all is untouched by the allowlist existing: no proxy is started beside a
          // sandbox entitled to no egress, and no network is created for it.
          await withSandbox(provider, specFor(dirs), async (handle) => {
            const controls = provider.appliedControls(handle);
            if (controls.egress.mode !== 'deny-all') {
              throw new Error(`I5: a deny-all spec was applied as ${controls.egress.mode}`);
            }
            // `network: 'none'` is the type's guarantee once the mode is deny-all, so what is
            // read here is what Docker was actually told and what the container actually got.
            if (!controls.runArgs.join(' ').includes('--network none')) {
              throw new Error(`I5: a deny-all sandbox was not started with --network none: ${controls.runArgs.join(' ')}`);
            }
            const interfaces = await provider.exec(handle, ['ls', '/sys/class/net']);
            if (interfaces.stdout.trim().split(/\s+/).join(',') !== 'lo') {
              throw new Error(`I5: a deny-all sandbox has interfaces [${interfaces.stdout.trim()}]; expected loopback alone`);
            }
          });

          const name = originName();
          const handle = await provider.provision(specFor(dirs, 'rw', { egress: { mode: 'allowlist', allow: [name] } }));
          const { egress } = allowlistControls(provider, handle);
          try {
            await withOrigin(egress.proxy.outboundNetwork, name, async (origin) => {
              // The grant. The body proves the origin answered, not the proxy on its behalf.
              const reached = await provider.exec(handle, [
                'sh', '-c', `wget -T 8 -O - http://${origin.name}:${String(ORIGIN_PORT)}/ 2>&1`,
              ]);
              if (!reached.stdout.includes(ORIGIN_BODY)) {
                throw new Error(`I5: the allowlisted host was not reached: ${reached.stdout}${reached.stderr}`);
              }

              // Refused by name, and by address. The second is the one that matters: a refusal
              // that only ever fires on a name is a DNS failure wearing an allowlist's clothes.
              for (const host of [BLOCKED_NAME, BLOCKED_ADDRESS]) {
                const answer = await throughProxy(provider, handle, `GET http://${host}/ HTTP/1.0`);
                if (!answer.includes('403') || !answer.includes(host)) {
                  throw new Error(`I5: ${host} is not on the allowlist and was not refused by name in the answer: ${answer}`);
                }
              }

              // The strongest form: the origin's own address, which the proxy demonstrably
              // reaches, refused for the one reason under test — the address is not on the list.
              const sameHost = await throughProxy(provider, handle, `GET http://${origin.address}:${String(ORIGIN_PORT)}/ HTTP/1.0`);
              if (!sameHost.includes('403') || sameHost.includes(ORIGIN_BODY)) {
                throw new Error(`I5: a reachable host was allowed by address although only its name was granted: ${sameHost}`);
              }

              // There is nothing to bypass. The internal network carries no default route, so a
              // process that unsets every proxy variable is left with no second path to take.
              const routes = await provider.exec(handle, ['sh', '-c', 'ip route']);
              if (routes.stdout.includes('default')) {
                throw new Error(`I5: the sandbox has a default route, so the proxy is a convention rather than the only way out: ${routes.stdout}`);
              }
              const bypass = await provider.exec(handle, [
                'sh', '-c',
                'unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY no_proxy NO_PROXY; ' +
                  `wget -T 4 -O - http://${origin.address}:${String(ORIGIN_PORT)}/ 2>&1`,
              ]);
              if (bypass.exitCode === 0 || bypass.stdout.includes(ORIGIN_BODY)) {
                throw new Error(`I5: the allowlisted host was reached with every proxy variable unset: ${bypass.stdout}`);
              }
            });
          } finally {
            await provider.destroy(handle);
          }

          // The proxy is the sandbox's, and goes with it. One left running is a route off the
          // host with no workload behind it and nobody watching it.
          for (const [kind, leaked] of [
            ['container', egress.proxy.name],
            ['network', egress.proxy.internalNetwork],
            ['network', egress.proxy.outboundNetwork],
          ] as const) {
            if (await dockerHas(kind, leaked)) throw new Error(`I5: the ${kind} ${leaked} outlived the sandbox it served`);
          }
        });
      },
    }),
    STATION_MISSING_CAPABILITY_REFUSED,
    TASK_ATTEMPTS_ARE_BOUNDED,
    OVER_REQUEST_REFUSED_AT_ADMISSION,
    UNSUPPORTED_STACK_IS_LOUD,
    // P11: a provider with no probe is named, never trusted to observe the product from inside it.
    HTTP_PROBE_ABSENT_IS_NAMED,
    // R3: a browser that could not reach a host or do a step fails its scenario, and a provider with none is named.
    ...R3_ASSERTIONS.I5,
    ADAPTER_REFUSAL_ENFORCED_AT_ADMISSION,
    CHECK_COMMAND_HAS_A_GRAMMAR,
    MISSING_CHECK_OR_SHRUNKEN_SUITE_REFUSES,
    WORKSPACE_IS_WRITABLE_BY_THE_TASK,
    // P13: what the relay cannot count, it charges or refuses; it never forwards it free.
    MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE,
    // R6: the same, under the openai-chat dialect (A-R6-01).
    MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_CHAT,
    MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_RESPONSES,
    // R66: the relay's source is in no argument, and what is left on the command line is measured (#207).
    MODEL_RELAY_SOURCE_IS_IN_NO_ARGUMENT,
    // R21: http and no credential are each a declaration, never an inference (A-R21-01, A-R21-02).
    MODEL_RELAY_REFUSES_AN_UNDECLARED_LOCAL_ENDPOINT,
    // I1a: what the walking skeleton's own declaration stood in for, each now refusing on its own.
    UNSAFE_DECLARATION_SURVIVES_COMPOSITION,
    ADAPTER_REFUSAL_REFUSES_L3_END_TO_END,
    UNANALYSED_TESTS_ESCALATE_THE_APPROVAL,
    external({
      id: 'I5.unanalysed-tests-are-not-reported-clean',
      title:
        'an L2 run on the composed host over a repository with no vitest or jest stops at the integrate approval for the unanalysed suite, which escalates an exit that would otherwise advance; paid, one build and one review call',
      level: 'runtime',
      package: '@olympus-ai/api',
      file: 'test/paid/line.paid.test.ts',
    }),
    // R36a, extended by R36b: init's output, nothing written by hand, through the real driver to a merged pull request. Paid.
    external({
      id: 'I5.init-setup-merges-on-the-real-driver',
      title:
        "init's output on a TypeScript repository with vitest, with no file written by hand, drafting the spec and the tests from the README's intent, runs on the composed host with the Claude Code driver in every seat through each gate a person holds at L1 — the drafted spec, the drafted tests, and the merge — to a pull request merged into the base branch; paid (R36a, R36b)",
      level: 'runtime',
      package: '@olympus-ai/api',
      file: 'test/paid/init.paid.test.ts',
    }),
    // R15: no default declaration, nothing to reproduce is refused, and a check that did not start is not a failure.
    BASE_DECLARATION_HAS_NO_DEFAULT,
    NOTHING_FAILING_ON_THE_BASE_IS_REFUSED,
    UNSTARTED_BASE_CHECK_REFUSES,
    SUITE_CHECK_RUNS_WHAT_IT_NAMES,
    // R32: a person's read-only view of a run's change, at a gate.
    PREVIEW_RECORDED_BEFORE_IT_IS_READ,
    PREVIEW_TOKEN_NEVER_REACHES_THE_SANDBOX,
    PREVIEW_CLOSES_WITH_ITS_SANDBOX,
    PREVIEW_ONLY_AT_A_GATE_OVER_THE_ACCEPTED_TREE,
    PREVIEW_SERVER_THAT_NEVER_LISTENS,
    PREVIEW_UNAVAILABLE_ON_A_PROVIDER_WITHOUT_IT,
    // R46a: the one published manifest names no workspace package, and the check that holds it there refuses.
    ...R46A_I5,
    ...R126_I5,
  ],
  pending: [],
};
