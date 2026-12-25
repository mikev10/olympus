/**
 * Schema validation: the narrowing from an already-parsed value to a
 * PolicyDocument. Every case here is a refusal that must not be a repair
 * (I5), or an unknown key that must not be ignored (I4).
 */
import { describe, expect, test } from 'vitest';
import {
  DEFAULT_POLICY_DOCUMENT, formatDefects, validatePolicyDocument,
  type PolicyDefect, type PolicyDocument, type RoleId,
} from '../src/index.js';

/** A structurally complete document, as a plain value the validator has not seen. */
function authored(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(DEFAULT_POLICY_DOCUMENT)) as Record<string, unknown>;
}

function scope(): Record<string, unknown> {
  return {
    stations: ['build'],
    writableGlobs: ['src/**'],
    tools: ['read', 'write'],
    network: { egress: 'none' },
    tier: 'standard',
    tierByStation: {},
    escalation: 'none',
    autonomyCeiling: 2,
    triggerKinds: ['human'],
    budget: { maxTokens: 1000, maxCostUsd: 1.5, maxWallClockMs: 60_000 },
  };
}

const BUILDER = 'builder' as RoleId;
const CLOSED = 'closed' as RoleId;
const OPEN = 'open' as RoleId;

function refuse(input: unknown): readonly PolicyDefect[] {
  const outcome = validatePolicyDocument(input);
  if (outcome.ok) throw new Error(`expected a refusal, got a document:\n${JSON.stringify(input)}`);
  return outcome.defects;
}

function accept(input: unknown): PolicyDocument {
  const outcome = validatePolicyDocument(input);
  if (!outcome.ok) throw new Error(`expected a document, got defects:\n${formatDefects(outcome.defects)}`);
  return outcome.document;
}

/** Every defect, as `path: problem`, so a test can match on either half. */
function lines(defects: readonly PolicyDefect[]): string[] {
  return defects.map((d) => `${d.path}: ${d.problem}`);
}

describe('the shipped default', () => {
  test('passes the validator, so the default and the schema cannot drift', () => {
    const document = accept(authored());
    expect(document.globalCap).toBe(2);
    expect(document.triggers.enabled).toStrictEqual(['human']);
  });

  test('grants nothing: no role, no approval, no station cap', () => {
    expect(Object.keys(DEFAULT_POLICY_DOCUMENT.roles)).toHaveLength(0);
    expect(Object.keys(DEFAULT_POLICY_DOCUMENT.approvals)).toHaveLength(0);
    expect(Object.keys(DEFAULT_POLICY_DOCUMENT.stationCaps)).toHaveLength(0);
  });

  test('names the paths that escalate the integrate gate', () => {
    expect(DEFAULT_POLICY_DOCUMENT.protectedPaths).toContain('.github/**');
    expect(DEFAULT_POLICY_DOCUMENT.protectedPaths).toContain('packages/conformance/**');
    expect(DEFAULT_POLICY_DOCUMENT.protectedPaths.length).toBeGreaterThan(0);
  });
});

describe('an unknown key is refused, never ignored (I4)', () => {
  test('at the document root, naming the key and the keys allowed there', () => {
    const defects = refuse({ ...authored(), globalCapp: 3 });
    expect(lines(defects)).toContainEqual(expect.stringContaining('globalCapp: unknown key'));
    expect(lines(defects).join('\n')).toContain('globalCap');
  });

  test('inside a role scope, at its full path', () => {
    const document = authored();
    document.roles = { builder: { ...scope(), netwrok: { egress: 'none' } } };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('roles.builder.netwrok: unknown key'));
  });

  test('inside the nested network and budget objects', () => {
    const document = authored();
    document.roles = {
      builder: { ...scope(), network: { egress: 'none', allow: ['example.com'] } },
    };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('roles.builder.network.allow: unknown key'));
  });

  test('inside the trigger policy', () => {
    const document = authored();
    document.triggers = { ...DEFAULT_POLICY_DOCUMENT.triggers, allowAnonymous: true };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('triggers.allowAnonymous: unknown key'));
  });

  test('even when every required key is present and valid', () => {
    // The point of the invariant: the document is otherwise perfect, and the
    // stray key is still a refusal rather than a value to drop.
    const defects = refuse({ ...authored(), note: 'harmless' });
    expect(defects).toHaveLength(1);
    expect(lines(defects)[0]).toContain('note: unknown key');
  });
});

describe('a value outside its domain is refused, naming the field', () => {
  test('an autonomy level above 3', () => {
    expect(lines(refuse({ ...authored(), globalCap: 4 })))
      .toContainEqual('globalCap: expected an autonomy level 0-3, found the number 4');
  });

  test('an autonomy level written as text', () => {
    expect(lines(refuse({ ...authored(), globalCap: '2' })))
      .toContainEqual(expect.stringContaining('globalCap: expected an autonomy level 0-3, found the string'));
  });

  test('a station that is not one of the ten', () => {
    const document = authored();
    document.stationCaps = { deploy: 1 };
    expect(lines(refuse(document))).toContainEqual('stationCaps.deploy: not a station id');
  });

  test('an approval key that is not station:level', () => {
    const document = authored();
    document.approvals = { build: 'auto' };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining(`approvals.build: not a 'station:level' key`));
  });

  test('an approval key whose level is out of range', () => {
    const document = authored();
    document.approvals = { 'build:4': 'auto' };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('approvals.build:4: not a'));
  });

  test('an approval outcome that is not one of the three', () => {
    const document = authored();
    document.approvals = { 'build:2': 'allow' };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining(`approvals.build:2: expected one of 'auto'`));
  });

  test('a negative budget', () => {
    const document = authored();
    document.roles = { builder: { ...scope(), budget: { maxTokens: -1, maxCostUsd: 0, maxWallClockMs: 0 } } };
    expect(lines(refuse(document)))
      .toContainEqual('roles.builder.budget.maxTokens: expected a non-negative integer, found the number -1');
  });

  test('a non-integer window, and a zero window length', () => {
    const document = authored();
    document.triggers = {
      ...DEFAULT_POLICY_DOCUMENT.triggers,
      budgetPerWindow: { runs: 1.5, windowMs: 0 },
    };
    const reported = lines(refuse(document)).join('\n');
    expect(reported).toContain('triggers.budgetPerWindow.runs: expected a non-negative integer');
    expect(reported).toContain('triggers.budgetPerWindow.windowMs: expected a positive integer');
  });

  test('a concurrency of zero parallel tasks', () => {
    const document = authored();
    document.concurrency = { maxParallelTasks: 0, maxConflictRetries: 3 };
    expect(lines(refuse(document)))
      .toContainEqual('concurrency.maxParallelTasks: expected a positive integer, found the number 0');
  });
});

describe('egress admits no wildcard (I4)', () => {
  test(`'none' and an explicit host list are both accepted`, () => {
    const document = authored();
    document.roles = {
      closed: scope(),
      open: { ...scope(), network: { egress: ['registry.npmjs.org'] } },
    };
    const accepted = accept(document);
    expect(accepted.roles[CLOSED]?.network.egress).toBe('none');
    expect(accepted.roles[OPEN]?.network.egress).toStrictEqual(['registry.npmjs.org']);
  });

  test(`a bare 'all' is refused and the message says there is no wildcard`, () => {
    const document = authored();
    document.roles = { builder: { ...scope(), network: { egress: 'all' } } };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('there is no wildcard'));
  });

  test('an empty host entry is refused rather than trimmed away', () => {
    const document = authored();
    document.roles = { builder: { ...scope(), network: { egress: ['   '] } } };
    expect(lines(refuse(document)))
      .toContainEqual('roles.builder.network.egress: every egress entry must be a non-empty host string');
  });
});

describe('the document itself must be an object', () => {
  test.each([
    ['null', null],
    ['an array', []],
    ['a string', 'globalCap: 2'],
    ['undefined', undefined],
  ] as const)('%s is refused rather than read as empty', (_label, input) => {
    const defects = refuse(input);
    expect(defects).toHaveLength(1);
    expect(lines(defects)[0]).toContain('(document): expected an object');
  });
});

describe('a missing required key is reported once, at its path', () => {
  test('a top-level key', () => {
    const document = authored();
    delete document.concurrency;
    const defects = refuse(document);
    expect(defects).toHaveLength(1);
    expect(lines(defects)[0]).toContain('concurrency: required key is missing');
  });

  test('a key inside a role scope', () => {
    const document = authored();
    const partial = scope();
    delete partial.tools;
    document.roles = { builder: partial };
    const defects = refuse(document);
    expect(defects).toHaveLength(1);
    expect(lines(defects)[0]).toContain('roles.builder.tools: required key is missing');
  });

  test('every defect is reported, not just the first', () => {
    const defects = refuse({ globalCap: 9, stray: true });
    // globalCap out of range, five missing keys, one unknown key.
    expect(defects.length).toBeGreaterThan(3);
    expect(formatDefects(defects).split('\n').length).toBe(defects.length);
  });
});

describe('a role id must be usable', () => {
  test('__proto__ is refused by name', () => {
    const document = authored();
    // A plain object literal with a __proto__ key sets the prototype rather
    // than a property, so build the map explicitly.
    const roles: Record<string, unknown> = {};
    Object.defineProperty(roles, '__proto__', { value: scope(), enumerable: true, configurable: true });
    document.roles = roles;
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('not a usable role id'));
  });

  test('an empty role id is refused', () => {
    const document = authored();
    document.roles = { '  ': scope() };
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('not a usable role id'));
  });
});

describe('the validated document is built, not passed through', () => {
  test('a valid document round-trips to the same values', () => {
    const document = authored();
    document.roles = { builder: scope() };
    const validated = accept(document);
    expect(validated.roles[BUILDER]?.tools).toStrictEqual(['read', 'write']);
    expect(validated.roles[BUILDER]?.stations).toStrictEqual(['build']);
  });

  test('mutating the input afterwards does not change the validated document', () => {
    const document = authored();
    const tools = ['read'];
    document.roles = { builder: { ...scope(), tools } };
    const validated = accept(document);
    tools.push('shell');
    expect(validated.roles[BUILDER]?.tools).toStrictEqual(['read']);
  });
});

describe('an egress entry names one host (D-P3-08, review finding 1)', () => {
  test.each(['*', '*.example.com', 'exam?le.com', '0.0.0.0/0', '::/0', 'https://example.com', 'example.com/v2', 'exa mple.com'])(
    'refuses %s, which denotes a set or is not a host at all',
    (host) => {
      const document = authored();
      document.roles = { builder: { ...scope(), network: { egress: [host] } } };
      expect(lines(refuse(document)).join('\n')).toContain('names one host');
    },
  );

  test('the refusal names every offending entry, not just the first', () => {
    const document = authored();
    document.roles = { builder: { ...scope(), network: { egress: ['ok.example.com', '*', '10.0.0.0/8'] } } };
    const reported = lines(refuse(document)).join('\n');
    expect(reported).toContain('"*"');
    expect(reported).toContain('"10.0.0.0/8"');
    expect(reported).not.toContain('"ok.example.com"');
  });

  test('a literal host, a subdomain, and a bare IP are still accepted', () => {
    const document = authored();
    document.roles = {
      builder: { ...scope(), network: { egress: ['registry.npmjs.org', 'api.github.com', '192.0.2.10', 'localhost:8080'] } },
    };
    expect(accept(document).roles[BUILDER]?.network.egress).toStrictEqual([
      'registry.npmjs.org', 'api.github.com', '192.0.2.10', 'localhost:8080',
    ]);
  });
});

describe('a tier per station and escalation (A-R14-01)', () => {
  function withScope(overrides: Record<string, unknown>): Record<string, unknown> {
    const document = authored();
    document.roles = { builder: { ...scope(), stations: ['plan', 'build'], ...overrides } };
    return document;
  }

  test('a scope with a per-station tier and an escalation grant is accepted as written', () => {
    const document = accept(withScope({ tierByStation: { plan: 'deep' }, escalation: { afterFailedGates: 1, ceiling: 'deep' } }));
    const builder = document.roles[BUILDER];
    expect(builder?.tierByStation).toStrictEqual({ plan: 'deep' });
    expect(builder?.escalation).toStrictEqual({ afterFailedGates: 1, ceiling: 'deep' });
  });

  test('a scope that does not say whether it escalates is refused, not read as not escalating', () => {
    const document = withScope({});
    delete (document.roles as Record<string, Record<string, unknown>>).builder?.escalation;
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('roles.builder.escalation: required key is missing'));
  });

  test('a scope with no per-station map is refused', () => {
    const document = withScope({});
    delete (document.roles as Record<string, Record<string, unknown>>).builder?.tierByStation;
    expect(lines(refuse(document))).toContainEqual(expect.stringContaining('roles.builder.tierByStation: required key is missing'));
  });

  test('a ceiling below the tier the role starts at is refused', () => {
    expect(lines(refuse(withScope({ escalation: { afterFailedGates: 1, ceiling: 'fast' } }))))
      .toContainEqual(expect.stringContaining('roles.builder.escalation.ceiling'));
  });

  test('a ceiling below a per-station tier is refused', () => {
    expect(lines(refuse(withScope({ tierByStation: { plan: 'deep' }, escalation: { afterFailedGates: 1, ceiling: 'standard' } }))))
      .toContainEqual(expect.stringContaining('roles.builder.escalation.ceiling'));
  });

  test('a tier outside the union is refused, as a per-station tier and as a ceiling', () => {
    expect(lines(refuse(withScope({ tierByStation: { build: 'huge' } })))).toContainEqual(expect.stringContaining('roles.builder.tierByStation.build'));
    expect(lines(refuse(withScope({ escalation: { afterFailedGates: 1, ceiling: 'huge' } })))).toContainEqual(expect.stringContaining('roles.builder.escalation.ceiling'));
  });

  test('a tier for a station the role may not act at is refused', () => {
    expect(lines(refuse(withScope({ tierByStation: { review: 'deep' } })))).toContainEqual(expect.stringContaining('roles.builder.tierByStation.review'));
  });

  test('a failure count that is not a positive integer, an unknown key, and any other string are refused', () => {
    expect(lines(refuse(withScope({ escalation: { afterFailedGates: 0, ceiling: 'deep' } })))).toContainEqual(expect.stringContaining('afterFailedGates'));
    expect(lines(refuse(withScope({ escalation: { afterFailedGates: 1.5, ceiling: 'deep' } })))).toContainEqual(expect.stringContaining('afterFailedGates'));
    expect(lines(refuse(withScope({ escalation: { afterFailedGates: 1, ceiling: 'deep', reset: true } })))).toContainEqual(expect.stringContaining('escalation.reset: unknown key'));
    expect(lines(refuse(withScope({ escalation: 'always' })))).toContainEqual(expect.stringContaining('roles.builder.escalation'));
  });
});

describe('the nightly block (R13a, A-R13a-06)', () => {
  function nightly(extra: Record<string, unknown>, schedule: Record<string, unknown> = { id: 'sweep', template: 'nightly-security', at: '03:00' }): Record<string, unknown> {
    const document = authored();
    const triggers = document.triggers as Record<string, unknown>;
    document.triggers = {
      ...triggers,
      enabled: ['human', 'scheduled'],
      entryStation: { human: 'intake', scheduled: 'intake' },
      taskTemplate: { scheduled: 'intake-candidate' },
      maxAutonomy: { human: 2, scheduled: 0 },
      minAuthorTrust: { human: 'owner', scheduled: 'owner' },
      schedules: [schedule],
      maxDeliveryAgeMs: 3_600_000,
      candidateExpiryMs: 86_400_000,
      ...extra,
    };
    return document;
  }
  const block = { scanners: [{ kind: 'secret-scan', config: null }, { kind: 'static-analysis', config: 'rules:\n  - id: seeded-sink\n    pattern: eval(...)\n    message: a seeded sink\n    languages: [javascript]\n    severity: ERROR\n' }], advisoryHost: 'registry.npmjs.org' };

  test('accepts a block naming scanners and a listed advisory host, and carries it', () => {
    expect(accept(nightly({ nightly: block })).triggers.nightly).toEqual(block);
  });

  test('refuses a nightly-security schedule with no block', () => {
    expect(lines(refuse(nightly({})))).toEqual(expect.arrayContaining([expect.stringContaining('needs a nightly block')]));
  });

  test('refuses an advisory host outside the closed list', () => {
    expect(lines(refuse(nightly({ nightly: { ...block, advisoryHost: 'example.com' } }))).join('\n')).toContain('advisoryHost');
    expect(lines(refuse(nightly({ nightly: { ...block, advisoryHost: 'osv.dev' } }))).join('\n')).toContain('advisoryHost');
  });

  test('accepts the host the Python audit asks (R47)', () => {
    expect(accept(nightly({ nightly: { ...block, advisoryHost: 'api.osv.dev' } })).triggers.nightly?.advisoryHost).toBe('api.osv.dev');
  });

  test('refuses static analysis with no rules, a repeated kind, and no scanner', () => {
    refuse(nightly({ nightly: { ...block, scanners: [{ kind: 'static-analysis', config: null }] } }));
    refuse(nightly({ nightly: { ...block, scanners: [{ kind: 'secret-scan', config: null }, { kind: 'secret-scan', config: null }] } }));
    refuse(nightly({ nightly: { ...block, scanners: [] } }));
  });

  test('refuses a job template on a kind other than scheduled', () => {
    const document = nightly({ nightly: block, taskTemplate: { scheduled: 'intake-candidate', issue: 'nightly-integrity' } });
    expect(lines(refuse(document)).join('\n')).toContain('job template');
  });
});

describe('the learning block (R11, A-R11-02)', () => {
  const LEARN = { id: 'learn', template: 'learn-proposals', at: '04:00' };
  function learning(extra: Record<string, unknown>, schedules: unknown[] = [LEARN]): Record<string, unknown> {
    const document = authored();
    const triggers = document.triggers as Record<string, unknown>;
    document.triggers = {
      ...triggers,
      enabled: ['human', 'scheduled'],
      entryStation: { human: 'intake', scheduled: 'intake' },
      taskTemplate: { scheduled: 'intake-candidate' },
      maxAutonomy: { human: 2, scheduled: 0 },
      minAuthorTrust: { human: 'owner', scheduled: 'owner' },
      schedules,
      candidateExpiryMs: 86_400_000,
      ...extra,
    };
    return document;
  }
  const block = { windowMs: 30 * 86_400_000, leastSample: 20 };

  test('accepts a window and a least sample, and carries them', () => {
    expect(accept(learning({ learning: block })).triggers.learning).toEqual(block);
  });

  test('refuses a learn-proposals schedule with no block, and implies none', () => {
    expect(lines(refuse(learning({}))).join('\n')).toContain('triggers.learning');
  });

  test('refuses a least sample below the floor or above the cap, a window over ninety days, and a key outside the block', () => {
    expect(lines(refuse(learning({ learning: { ...block, leastSample: 4 } }))).join('\n')).toContain('triggers.learning.leastSample');
    expect(lines(refuse(learning({ learning: { ...block, leastSample: 10_001 } }))).join('\n')).toContain('triggers.learning.leastSample');
    expect(lines(refuse(learning({ learning: { ...block, leastSample: 5.5 } }))).join('\n')).toContain('triggers.learning.leastSample');
    expect(lines(refuse(learning({ learning: { ...block, windowMs: 91 * 86_400_000 } }))).join('\n')).toContain('triggers.learning.windowMs');
    expect(lines(refuse(learning({ learning: { ...block, windowMs: 0 } }))).join('\n')).toContain('triggers.learning.windowMs');
    expect(lines(refuse(learning({ learning: { windowMs: block.windowMs } }))).join('\n')).toContain('triggers.learning');
    refuse(learning({ learning: { ...block, autoApply: true } }));
  });

  test('refuses two schedules naming learn-proposals', () => {
    expect(lines(refuse(learning({ learning: block }, [LEARN, { ...LEARN, id: 'learn-again', at: '05:00' }]))).join('\n')).toContain('more than one schedule');
  });
});

describe('propertyPerAuthorizationRule (R25, D-R25-05)', () => {
  test('is false when a document leaves it out, and read as given when it is a boolean', () => {
    const absent = authored();
    delete absent.propertyPerAuthorizationRule;
    expect(accept(absent).propertyPerAuthorizationRule).toBe(false);
    expect(accept({ ...authored(), propertyPerAuthorizationRule: true }).propertyPerAuthorizationRule).toBe(true);
  });

  test('anything but a boolean is refused, naming the key', () => {
    expect(refuse({ ...authored(), propertyPerAuthorizationRule: 'yes' }).map((d) => d.path)).toContain('propertyPerAuthorizationRule');
  });
});

describe('the preview grant (A-R32-02)', () => {
  const grant = { serve: ['node', 'server.mjs'], port: 8080, readyWithinMs: 30_000, maxOpenMs: 600_000 };
  const previewed = (preview: unknown): Record<string, unknown> => ({ ...authored(), preview });

  test('is accepted as written, up to each bound, and absent or null it grants nothing', () => {
    expect(accept(previewed(grant)).preview).toEqual(grant);
    const most = { ...grant, port: 65_535, readyWithinMs: 300_000, maxOpenMs: 3_600_000 };
    expect(accept(previewed(most)).preview).toEqual(most);
    expect(accept(previewed(null)).preview).toBeUndefined();
    expect(accept(authored()).preview).toBeUndefined();
  });

  test.each([
    ['no command', { ...grant, serve: [] }, 'preview.serve'],
    ['a command given as one string', { ...grant, serve: 'node server.mjs' }, 'preview.serve'],
    ['an empty argument', { ...grant, serve: ['node', ''] }, 'preview.serve[1]'],
    ['an argument holding a null character', { ...grant, serve: ['node', 'a\0b'] }, 'preview.serve[1]'],
    ['port 0', { ...grant, port: 0 }, 'preview.port'],
    ['a port past 65535', { ...grant, port: 65_536 }, 'preview.port'],
    ['a list of ports', { ...grant, port: [8080, 9090] }, 'preview.port'],
    ['a wait past five minutes', { ...grant, readyWithinMs: 300_001 }, 'preview.readyWithinMs'],
    ['a wait as long as the view', { ...grant, readyWithinMs: 600_000, maxOpenMs: 600_000 }, 'preview.readyWithinMs'],
    ['a view past an hour', { ...grant, maxOpenMs: 3_600_001 }, 'preview.maxOpenMs'],
    ['a view with no longest time', { serve: grant.serve, port: 8080, readyWithinMs: 1 }, 'preview.maxOpenMs'],
    ['a key it does not have', { ...grant, host: '0.0.0.0' }, 'preview.host'],
    ['a value that is not an object', true, 'preview'],
  ])('refuses %s, naming the field', (_, preview, path) => {
    expect(refuse(previewed(preview)).map((d) => d.path)).toContain(path);
  });
});

describe('the planning grant (A-R5a-02)', () => {
  /** A document with one build role, one review role, and `planning` as given. */
  function planned(planning: unknown): Record<string, unknown> {
    const document = authored();
    document.roles = { builder: scope(), reviewer: { ...scope(), stations: ['review'] }, drafter: { ...scope(), stations: ['spec'] } };
    document.planning = planning;
    return document;
  }

  test('is accepted with a positive bound and roles granted build, and absent or null it grants nothing', () => {
    expect(accept(planned({ maxBuildTasks: 3, roles: ['builder'] })).planning).toEqual({ maxBuildTasks: 3, roles: ['builder'] });
    expect(accept(planned(null)).planning).toBeUndefined();
    expect(accept(authored()).planning).toBeUndefined();
  });

  test('refuses zero build tasks, and a bound that is not a whole number', () => {
    for (const maxBuildTasks of [0, -1, 1.5, '3']) {
      expect(lines(refuse(planned({ maxBuildTasks, roles: ['builder'] }))).join('\n')).toContain('planning.maxBuildTasks: expected a positive integer');
    }
  });

  test('refuses an empty role list', () => {
    expect(lines(refuse(planned({ maxBuildTasks: 1, roles: [] })))).toContainEqual('planning.roles: a planner with no role to seat a builder under can draft no graph');
  });

  test('refuses a role the policy does not define, one with no scope at build, a reviewing role, and a role listed twice', () => {
    const reported = lines(refuse(planned({ maxBuildTasks: 1, roles: ['nobody', 'drafter', 'reviewer', 'security-reviewer', 'builder', 'builder'] })));
    expect(reported).toEqual([
      "planning.roles[0]: 'nobody' is not a role this policy defines",
      "planning.roles[1]: 'drafter' is granted no scope at build",
      "planning.roles[2]: 'reviewer' is a role a review seat runs under; a build task may not author under it",
      "planning.roles[3]: 'security-reviewer' is a role a review seat runs under; a build task may not author under it",
      "planning.roles[5]: 'builder' is listed twice",
    ]);
  });

  test('refuses an unknown key, a missing one, and a value that is not an object', () => {
    expect(lines(refuse(planned({ maxBuildTasks: 1, roles: ['builder'], perTask: 2 }))).join('\n')).toContain('planning.perTask');
    expect(lines(refuse(planned({ roles: ['builder'] }))).join('\n')).toContain('planning.maxBuildTasks');
    expect(lines(refuse(planned(3))).join('\n')).toContain('planning');
  });
});
