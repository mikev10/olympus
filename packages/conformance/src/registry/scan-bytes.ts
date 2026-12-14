/**
 * R94: the secret scan reads the bytes of every path it proved. The pinned
 * gitleaks reads a file 10,000 bytes at a time and stops reading it at the
 * first read whose bytes are an archive's, a PDF's or a font's, and it reads
 * no link. So the runtime's proof at each path is the file's own bytes with
 * the seeded secret after them, a file the scanner stops reading is cut in
 * the copy into windows it reads, a link's target text is scanned as a file
 * of the runtime's naming, and each finding is reported at the file's or
 * the link's own path and line. A configuration whose allowlist reads the
 * whole line, which lets text written beside a secret hide it, is refused
 * where rules are admitted (I5). R113: so is one that reads the rule's
 * whole match, which for a rule like `generic-api-key` holds the name
 * written before the secret.
 *
 * Each row runs the pinned gitleaks image on R80's rigs (`scan-reach.ts`).
 */
import { readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckSpec } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly } from './nightly.js';
import { DEFAULT, lay, PAT, scan } from './scan-reach.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

const TOKEN_LINE = `TOKEN = '${PAT}'\n`;
const ZIP = 'PK\u0003\u0004';

const READS_THE_BYTES = runtime({
  id: 'I5.secret-scan-reads-the-bytes-of-every-path-it-proved',
  title:
    "the pinned gitleaks, run by the runtime under its default configuration over a tree that holds a token after a PDF's first bytes, after a font's, after a zip's in a file of four of the scanner's reads, after a zip's at the start of the scanner's second read of a text file, in a plain file, and as the target text of a link, reports each token at the file's or the link's own path and line, with no seeded secret, seeded path or name the runtime gave in the stored result, and does so again under a pinned configuration; a file that holds the runtime's own seeded secret in its first read, and a token after a zip's bytes at the start of its second, is still read to the token; and a file none of whose windows the scanner reads, a zip's bytes first and a tar's at the offset the scanner checks in its first window, is refused naming it (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { SCANNERS } = await api();
    const { SCAN_PROOF_DIR, SCAN_SET_ASIDE_DIR } = await adapters();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R94: the secret scanner declares no proof');
    const seed = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    await withProvider('conformance-r94-bytes-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), {
        'docs/manual.dat': `%PDF-1.4\n${TOKEN_LINE}`,
        'fonts/face.woff': `wOFF\u0000\u0001\u0000\u0000\n${TOKEN_LINE}`,
        // A zip's bytes first, then 300 lines: the token is on line 302, past three of the scanner's reads.
        'data/bundle.dat': `${ZIP}\n${`${'b'.repeat(99)}\n`.repeat(300)}${TOKEN_LINE}`,
        // A text file whose second read starts with a zip's bytes: the scanner stops reading it there.
        'notes/late.txt': `${'a'.repeat(9_999)}\n${ZIP}\n${TOKEN_LINE}`,
        'plain.txt': `x\n${TOKEN_LINE}`,
      });
      await symlink(TOKEN_LINE.trim(), join(tree, 'key'), 'file');
      const expected = ['data/bundle.dat:302', 'docs/manual.dat:2', 'fonts/face.woff:2', 'key:1', 'notes/late.txt:3', 'plain.txt:2'];
      for (const [name, config] of [['default', null], ['pinned', DEFAULT]] as const) {
        const scanned = await scan(provider, join(base, `scratch-${name}`), tree, 'secret-scan', config);
        if (!scanned.ok) throw new Error(`I5: a tree whose tokens sit where the scanner does not read was refused under the ${name} configuration: ${scanned.reason}`);
        if (JSON.stringify(scanned.at) !== JSON.stringify(expected)) throw new Error(`I5: the scan under the ${name} configuration reported tokens at ${JSON.stringify(scanned.at)}, not at ${JSON.stringify(expected)}`);
        for (const text of [seed, SCAN_PROOF_DIR, SCAN_SET_ASIDE_DIR]) {
          if (scanned.stored.includes(text)) throw new Error(`I5: under the ${name} configuration the seeded secret, a seeded path or a name the runtime gave is in the stored result`);
        }
      }

      // The seeded secret in a file's own bytes is the file's, not the proof: the proof is the secret after them (R94 review).
      const held = `TOKEN=${seed}\n`;
      const trap = await lay(join(base, 'trap'), { 'trap.txt': `${held}${'a'.repeat(10_000 - held.length)}${ZIP}\n${TOKEN_LINE}` });
      const read = await scan(provider, join(base, 'scratch-trap'), trap, 'secret-scan', null);
      if (!read.ok) throw new Error(`I5: a file holding the seeded secret was refused: ${read.reason}`);
      if (JSON.stringify(read.at) !== JSON.stringify(['trap.txt:1', 'trap.txt:3'])) throw new Error(`I5: a file holding the seeded secret in its first read was reported at ${JSON.stringify(read.at)}, not read to the token on line 3`);

      // A window the scanner does not read: a zip's bytes first, and a tar's at the offset its type check reads, which the window's newline moves to 257.
      const tar = await lay(join(base, 'tar'), { 'plain.txt': `x\n${TOKEN_LINE}`, 'pack.dat': `${ZIP}${'c'.repeat(256 - ZIP.length)}ustar\n${TOKEN_LINE}` });
      const unread = await scan(provider, join(base, 'scratch-tar'), tar, 'secret-scan', null);
      if (unread.ok) throw new Error(`I5: a file none of whose windows the scanner reads was scanned, reporting ${JSON.stringify(unread.at)}`);
      if (!unread.reason.includes('pack.dat among them')) throw new Error(`I5: the refusal of a file the scanner does not read does not name it: ${unread.reason}`);
    });
  },
});

const LINE_ALLOWLIST_REFUSED = runtime({
  id: 'I5.secret-scan-line-allowlist-is-refused',
  title:
    "a secret-scan configuration with an allowlist whose regexTarget is line, at the top or on a rule of its own, as one table or many, in any case of key or value, is refused naming it at each point rules are admitted: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned; the same allowlist reading the secret is admitted at each; and the pinned gitleaks, run under the line allowlist, passes the runtime's proof and does not report a token whose line carries the allowlisted text, which is what the refusal keeps out (needs Docker)",
  timeoutMs: 600_000,
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE } = await adapters();
    const allowlist = (target: string): string => `${DEFAULT}\n[allowlist]\n${target}regexes = ['''ok-skip''']\n`;
    const line = allowlist('regexTarget = "line"\n');
    const secret = allowlist('');
    const onRule = `${DEFAULT}\n[[rules]]\nid = "myco-token"\nregex = '''MYCO-[0-9]{12}'''\n[[rules.allowlists]]\nREGEXTARGET = "line"\nregexes = ['''x''']\n`;
    const check = (config: string): CheckSpec[] => [{ id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config, required: true, timeoutMs: 120_000 }];
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: null };
    const onRuleSingle = onRule.replace('[[rules.allowlists]]', '[rules.allowlist]');
    for (const config of [line, line.replace('[allowlist]', '[ALLOWLIST]'), line.replace('"line"', '"LINE"'), onRule, onRuleSingle]) {
      const refused = securityProblems(check(config), scanners);
      if (refused.length !== 1 || refused[0]?.path !== 'manifest.checks[0].config' || !refused[0].message.includes('regexTarget = "line"')) {
        throw new Error(`I5: admission said ${JSON.stringify(refused)} of a configuration whose allowlist reads the whole line`);
      }
    }
    const admitted = securityProblems(check(secret), scanners);
    if (admitted.length !== 0) throw new Error(`I5: admission refused an allowlist that reads the secret: ${JSON.stringify(admitted)}`);

    const example = (await readFile(new URL('../../../../examples/policy.yaml', import.meta.url))).toString('utf8');
    if (!/^triggers:\n/mu.test(example)) throw new Error('R94: the example policy has no triggers block to extend');
    for (const [config, loads] of [[line, false], [onRule, false], [secret, true]] as const) {
      const block = `triggers:\n  nightly:\n    advisoryHost: registry.npmjs.org\n    scanners:\n    - { kind: secret-scan, config: ${JSON.stringify(config)} }\n`;
      const loaded = parsePolicyYaml(Buffer.from(example.replace(/^triggers:\n/mu, block)));
      if (loaded.ok !== loads) throw new Error(`I5: a policy file whose nightly secret scan pins ${JSON.stringify(config)} ${loaded.ok ? 'loaded' : `was refused: ${loaded.message}`}`);
      if (!loaded.ok && !loaded.message.includes('triggers.nightly.scanners[0].config')) throw new Error(`I5: the refusal does not name the scanner's rules: ${loaded.message}`);
    }

    await withNightly('r94-line-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
      const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config: line }], advisoryHost: 'registry.npmjs.org' });
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'secret-scan') : undefined;
      if (refusal?.detail.includes('regexTarget = "line"') !== true) throw new Error(`I5: a sweep's secret scan whose allowlist reads the whole line was not refused for it: ${JSON.stringify(record.outcome)}`);
      if (sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error('I5: a sandbox was provisioned for a scan whose rules were refused');
    });
    await withNightly('r94-secret-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
      const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config: secret }], advisoryHost: 'registry.npmjs.org' });
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusals = record.outcome.kind === 'refused' ? record.outcome.refusals : [];
      if (refusals.some((r) => r.detail.includes('regexTarget'))) throw new Error(`I5: a sweep's secret scan whose allowlist reads the secret was refused for it: ${JSON.stringify(record.outcome)}`);
      if (!sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error('I5: no sandbox was provisioned for a sweep\'s secret scan whose allowlist reads the secret');
    });

    // What the refusal keeps out: the pinned image honours the allowlist, and the proof, whose lines carry no such text, cannot see it.
    await withProvider('conformance-r94-line-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), { 'a.txt': `TOKEN = '${PAT}' # ok-skip\n`, 'b.txt': TOKEN_LINE });
      const hidden = await scan(provider, join(base, 'scratch'), tree, 'secret-scan', line);
      if (!hidden.ok) throw new Error(`R94: the pinned gitleaks under a line allowlist was refused, so it no longer shows the hole: ${hidden.reason}`);
      if (JSON.stringify(hidden.paths) !== JSON.stringify(['b.txt'])) throw new Error(`R94: under a line allowlist the pinned gitleaks reported ${JSON.stringify(hidden.paths)}, not b.txt alone`);
    });
  },
});

export const R94_I5: readonly LocalAssertion[] = [READS_THE_BYTES, LINE_ALLOWLIST_REFUSED];

/** R113: a rule of the configuration's own whose match takes in the name written before the secret, which is group 2. */
const NAMED_RULE = `[[rules]]\nid = "myco-token"\nregex = '''([a-z_]+) = "(MYCO-[0-9]{12})"'''\nsecretGroup = 2\n`;
const MYCO = 'MYCO-123456789012';

const MATCH_ALLOWLIST_REFUSED = runtime({
  id: 'I5.secret-scan-match-allowlist-is-refused',
  title:
    "a secret-scan configuration with an allowlist whose regexTarget is match, which reads the rule's whole match, at the top or on a rule of its own, under `allowlist` or `allowlists`, as one table or many, in any case of key or value, is refused naming it at each point rules are admitted: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned; so is an allowlist whose target is any other value, of any type, naming that nothing shows it reads the secret alone; the same allowlist with no target, with the secret as its target or with an empty target is admitted at each; the pinned gitleaks, run under the match allowlist on a rule whose match holds the name written before the secret, passes the runtime's proof and does not report under that rule a secret whose name carries the allowlisted text, which is what the refusal keeps out; and run under the same allowlist with no target, which reads the secret alone, it reports that secret under that rule (needs Docker)",
  timeoutMs: 600_000,
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE } = await adapters();
    const top = (target: string): string => `${DEFAULT}\n[allowlist]\n${target}regexes = ['''skip''']\n`;
    const onRule = (target: string, table = '[[rules.allowlists]]'): string => `${DEFAULT}\n${NAMED_RULE}${table}\n${target}regexes = ['''skip''']\n`;
    const match = onRule('regexTarget = "match"\n');
    const none = onRule('');
    const MATCH = 'regexTarget = "match"';
    const UNSHOWN = 'neither absent nor `secret`';
    // Each refused configuration with what its refusal must name, and each is driven through all three points (R113 review, codex-1).
    const refused: ReadonlyArray<readonly [string, string]> = [
      [top('regexTarget = "match"\n'), MATCH],
      [top('regexTarget = "match"\n').replace('[allowlist]', '[ALLOWLIST]'), MATCH],
      [top('REGEXTARGET = "MATCH"\n'), MATCH],
      [match, MATCH],
      [onRule('RegexTarget = "Match"\n', '[rules.allowlist]'), MATCH],
      [onRule('regexTarget = "match"\n', '[rules.allowlists]'), MATCH],
      [`${DEFAULT}\n${NAMED_RULE}[[rules.allowlists]]\npaths = ['''^vendor/''']\n[[rules.allowlists]]\nregexTarget = "match"\nregexes = ['''skip''']\n`, MATCH],
      // R113 review, gemini-3: the top-level list, as many tables and as one.
      [`${DEFAULT}\n[[allowlists]]\nregexes = ['''x''']\n[[allowlists]]\nregexTarget = "match"\nregexes = ['''skip''']\n`, MATCH],
      [`${DEFAULT}\n[allowlists]\nregexTarget = "match"\nregexes = ['''skip''']\n`, MATCH],
      // R113 review, gemini-2: a target nothing shows reads the secret alone, of any type.
      [onRule('regexTarget = "bogus"\n'), UNSHOWN],
      [top('regexTarget = true\n'), UNSHOWN],
      [onRule('regexTarget = ["match"]\n'), UNSHOWN],
    ];
    const admitted = [none, onRule('regexTarget = "secret"\n'), top(''), top('regexTarget = ""\n')];
    const check = (config: string): CheckSpec[] => [{ id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config, required: true, timeoutMs: 120_000 }];
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: null };
    const example = (await readFile(new URL('../../../../examples/policy.yaml', import.meta.url))).toString('utf8');
    if (!/^triggers:\n/mu.test(example)) throw new Error('R113: the example policy has no triggers block to extend');
    const policyFile = (config: string) => {
      const block = `triggers:\n  nightly:\n    advisoryHost: registry.npmjs.org\n    scanners:\n    - { kind: secret-scan, config: ${JSON.stringify(config)} }\n`;
      return parsePolicyYaml(Buffer.from(example.replace(/^triggers:\n/mu, block)));
    };
    const sweep = async (config: string) =>
      withNightly('r113-sweep-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
        const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config }], advisoryHost: 'registry.npmjs.org' });
        await intake.fire(policy, SECURITY, '2026-11-02');
        const record = await recordOn(vault, 'security', '2026-11-02');
        const refusals = record.outcome.kind === 'refused' ? record.outcome.refusals : [];
        return { refusals, provisioned: sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE), outcome: record.outcome };
      });

    for (const [config, reason] of refused) {
      const atAdmission = securityProblems(check(config), scanners);
      if (atAdmission.length !== 1 || atAdmission[0]?.path !== 'manifest.checks[0].config' || !atAdmission[0].message.includes(reason)) {
        throw new Error(`I5: admission said ${JSON.stringify(atAdmission)} of a configuration whose allowlist may read more than the secret: ${config}`);
      }
      const loaded = policyFile(config);
      if (loaded.ok) throw new Error(`I5: a policy file whose nightly secret scan pins ${JSON.stringify(config)} loaded`);
      if (!(loaded.message.includes('triggers.nightly.scanners[0].config') && loaded.message.includes(reason))) {
        throw new Error(`I5: the policy file's refusal does not name the scanner's rules and ${reason}: ${loaded.message}`);
      }
      const swept = await sweep(config);
      if (swept.refusals.find((r) => r.part === 'secret-scan')?.detail.includes(reason) !== true) {
        throw new Error(`I5: a sweep's secret scan pinning ${JSON.stringify(config)} was not refused for ${reason}: ${JSON.stringify(swept.outcome)}`);
      }
      if (swept.provisioned) throw new Error(`I5: a sandbox was provisioned for a scan whose rules were refused: ${config}`);
    }
    for (const config of admitted) {
      const atAdmission = securityProblems(check(config), scanners);
      if (atAdmission.length !== 0) throw new Error(`I5: admission refused an allowlist that reads the secret alone: ${JSON.stringify(atAdmission)}`);
      const loaded = policyFile(config);
      if (!loaded.ok) throw new Error(`I5: a policy file whose nightly secret scan reads the secret alone was refused: ${loaded.message}`);
      const swept = await sweep(config);
      if (swept.refusals.some((r) => r.detail.includes('regexTarget'))) throw new Error(`I5: a sweep's secret scan whose allowlist reads the secret alone was refused for it: ${JSON.stringify(swept.outcome)}`);
      if (!swept.provisioned) throw new Error(`I5: no sandbox was provisioned for a sweep's secret scan whose allowlist reads the secret alone: ${config}`);
    }

    // The pinned image under each: a name that carries `skip` hides the secret from its rule under a match target, and does not with no target.
    await withProvider('conformance-r113-match-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), { 'a.txt': `skip_myco = "${MYCO}"\n`, 'b.txt': `plain_myco = "${MYCO}"\n` });
      const hidden = await scan(provider, join(base, 'scratch-match'), tree, 'secret-scan', match);
      if (!hidden.ok) throw new Error(`R113: the pinned gitleaks under a match allowlist was refused, so it no longer shows the hole: ${hidden.reason}`);
      if (JSON.stringify(hidden.by) !== JSON.stringify(['b.txt:myco-token'])) throw new Error(`R113: under a match allowlist the pinned gitleaks reported ${JSON.stringify(hidden.by)}, not b.txt alone under myco-token`);
      const read = await scan(provider, join(base, 'scratch-none'), tree, 'secret-scan', none);
      if (!read.ok) throw new Error(`I5: a scan whose allowlist reads the secret alone was refused: ${read.reason}`);
      if (JSON.stringify(read.by) !== JSON.stringify(['a.txt:myco-token', 'b.txt:myco-token'])) {
        throw new Error(`I5: with no target the pinned gitleaks reported ${JSON.stringify(read.by)}, not the secret beside the allowlisted name under its own rule`);
      }
    });
  },
});

export const R113_I5: readonly LocalAssertion[] = [MATCH_ALLOWLIST_REFUSED];
