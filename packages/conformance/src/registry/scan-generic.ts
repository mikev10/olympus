/**
 * R118: under the shipped rules, a generic secret is reported whatever name
 * a change gives its key. The pinned gitleaks' `generic-api-key` has an
 * allowlist that reads its whole match, the key's name included, so
 * `author_token = "…"` and `public_key = "…"` hid a value `service_token =
 * "…"` showed. The runtime writes a copy of the rule without that allowlist
 * into every secret scan's configuration, a value both rules report is one
 * finding under the default rule's id, a rule set that would take the copy
 * away is refused, and the copy is held to the rule in the pinned image.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckSpec } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import { GREEK_NAMES, splitWords } from '../kit/scan.js';
import type { LocalAssertion } from '../kit/types.js';
import { specFor, withProvider, withSandbox } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly } from './nightly.js';
import { DEFAULT, lay, PAT, scan } from './scan-reach.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

/** A value only `generic-api-key`'s regex matches, spelt in parts so no line of this file is one a scan reports. */
const VALUE = ['Qz7vXk2L', 'm9Rt4Wp8', 'Ns6Jd3'].join('');
/** The three names: one the default rule reports under, and two its allowlist hid it under (D-R113-03). */
const NAMES = ['service_token', 'author_token', 'public_key'] as const;
/** A rule set an operator may pin that extends the shipped one: a rule of its own, and an allowlist that reads the secret alone. */
const EXTENDED = `${DEFAULT}\n[[rules]]\nid = "myco-token"\nregex = '''MYCO-[0-9]{12}'''\n[rules.allowlist]\nregexes = ['''MYCO-000000000000''']\n`;

const REPORTED_UNDER_ANY_NAME = runtime({
  id: 'I5.secret-scan-reports-a-generic-secret-under-any-name',
  title:
    "the pinned gitleaks, run by the runtime under the shipped configuration and under an admitted rule set that extends it, reports one value under service_token, author_token and public_key once each, under generic-api-key where that rule reports it and under the runtime's own rule where its allowlist hid it, and a GitHub token under each of the three names once, under github-pat; the value is reported as well where a GitHub token stands before it on its line, and at both places where one line gives it two names, and the rule set's own rule still reports; a secret-scan configuration that holds a rule under the runtime's rule's id, under a key in either case, is refused naming the rule at each point rules are admitted: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE, GENERIC_SECRET_RULE } = await adapters();
    const own = GENERIC_SECRET_RULE.id;
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: null };
    const check = (config: string): CheckSpec[] => [{ id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config, required: true, timeoutMs: 120_000 }];

    // A rule under the runtime's id would be merged into its rule, with whatever allowlist it carries.
    const under = `${DEFAULT}\n[[rules]]\nid = "${own}"\nregex = '''MYCO-[0-9]{12}'''\n[rules.allowlist]\nregexTarget = "secret"\nregexes = ['''.*''']\n`;
    const reason = `the runtime's rule ${own}`;
    const example = (await readFile(new URL('../../../../examples/policy.yaml', import.meta.url))).toString('utf8');
    if (!/^triggers:\n/mu.test(example)) throw new Error('R118: the example policy has no triggers block to extend');
    const policyFile = (config: string) => {
      const block = `triggers:\n  nightly:\n    advisoryHost: registry.npmjs.org\n    scanners:\n    - { kind: secret-scan, config: ${JSON.stringify(config)} }\n`;
      return parsePolicyYaml(Buffer.from(example.replace(/^triggers:\n/mu, block)));
    };
    for (const config of [under, under.replace(`id = "${own}"`, `ID = "${own}"`)]) {
      const refused = securityProblems(check(config), scanners);
      if (refused.length !== 1 || refused[0]?.path !== 'manifest.checks[0].config' || !refused[0].message.includes(reason)) {
        throw new Error(`I5: admission said ${JSON.stringify(refused)} of a configuration that holds a rule under the runtime's rule's id`);
      }
      const loaded = policyFile(config);
      if (loaded.ok || !(loaded.message.includes('triggers.nightly.scanners[0].config') && loaded.message.includes(reason))) {
        throw new Error(`I5: a policy file whose nightly secret scan holds a rule under the runtime's rule's id ${loaded.ok ? 'loaded' : `was refused for another reason: ${loaded.message}`}`);
      }
      await withNightly('r118-sweep-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
        const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config }], advisoryHost: 'registry.npmjs.org' });
        await intake.fire(policy, SECURITY, '2026-11-02');
        const record = await recordOn(vault, 'security', '2026-11-02');
        const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'secret-scan') : undefined;
        if (refusal?.detail.includes(reason) !== true) throw new Error(`I5: a sweep's secret scan with a rule under the runtime's rule's id was not refused for it: ${JSON.stringify(record.outcome)}`);
        if (sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error("I5: a sandbox was provisioned for a scan whose rules hold a rule under the runtime's rule's id");
      });
    }
    if (securityProblems(check(EXTENDED), scanners).length !== 0) throw new Error('I5: admission refused a rule set that extends the shipped one with a rule of its own');
    const extendedLoads = policyFile(EXTENDED);
    if (!extendedLoads.ok) throw new Error(`I5: a policy file whose nightly secret scan extends the shipped rules was refused: ${extendedLoads.message}`);

    // Through the runtime's own scan, on the pinned image: each line once, under the rule that reports it.
    await withProvider('conformance-r118-generic-', async (provider, _dirs, base) => {
      const files = Object.fromEntries(NAMES.flatMap((name, index) => [
        [`value-${String(index)}.txt`, `${name} = "${VALUE}"\n`],
        [`token-${String(index)}.txt`, `${name} = "${PAT}"\n`],
        // Beside another rule's secret on its line: the scanner drops a generic match only where that secret holds it (R118 review, codex-1, gemini-1).
        [`beside-${String(index)}.txt`, `x = "${PAT}"; ${name} = "${VALUE}"\n`],
      ]));
      // One value under two names on one line is two places, and the operator's own rule still runs (gemini-6).
      files['pair.txt'] = `service_token = "${VALUE}"; public_key = "${VALUE}"\n`;
      files['myco.txt'] = 'MYCO-123456789012\n';
      const tree = await lay(join(base, 'tree'), files);
      const always = [
        'beside-0.txt:generic-api-key', 'beside-0.txt:github-pat', `beside-1.txt:${own}`, 'beside-1.txt:github-pat', `beside-2.txt:${own}`, 'beside-2.txt:github-pat',
        'pair.txt:generic-api-key', `pair.txt:${own}`,
        'token-0.txt:github-pat', 'token-1.txt:github-pat', 'token-2.txt:github-pat',
        'value-0.txt:generic-api-key', `value-1.txt:${own}`, `value-2.txt:${own}`,
      ];
      for (const [label, config] of [['the shipped configuration', null], ['a rule set that extends it', EXTENDED]] as const) {
        const scanned = await scan(provider, join(base, `scratch-${config === null ? 'shipped' : 'extended'}`), tree, 'secret-scan', config);
        if (!scanned.ok) throw new Error(`I5: the secret scan under ${label} was refused: ${scanned.reason}`);
        const expected = JSON.stringify((config === null ? always : [...always, 'myco.txt:myco-token']).sort());
        if (JSON.stringify(scanned.by) !== expected) {
          throw new Error(`I5: under ${label} the pinned gitleaks reported ${JSON.stringify(scanned.by)}, not each line once under the rule that reports it: ${expected}`);
        }
        if (scanned.stored.includes(VALUE) || scanned.stored.includes(PAT)) throw new Error(`I5: the scan's result under ${label} holds a reported secret`);
      }
    });
  },
});

/** Every key and table `generic-api-key` holds in the pinned image, in its order. */
const FIELDS = ['id', 'description', 'regex', 'entropy', 'keywords', 'rules.allowlist', 'regexTarget', 'regexes', 'stopwords'];

/** The fields of the rule `id` in the default configuration `text` holds, read as gitleaks writes them there. */
function defaultRule(text: string, id: string): { regex: string; entropy: number; keywords: string[]; stopwords: string[]; targets: string[] } | undefined {
  const start = text.indexOf(`\nid = "${id}"\n`);
  if (start === -1) return undefined;
  const end = text.indexOf('\n[[rules]]\n', start);
  const block = text.slice(start, end === -1 ? undefined : end);
  // What the rule holds, so a field this does not compare is a failure here and not a difference nobody sees (R118 review, gemini-3).
  const held = [...block.matchAll(/^\s*(?:\[+\s*([^\]'"]+?)\s*\]+|["']?(\w+)["']?\s*=.*)$/gmu)].map((m) => m[1] ?? m[2] ?? '');
  if (JSON.stringify(held) !== JSON.stringify(FIELDS)) throw new Error(`R118: the pinned image's ${id} holds ${JSON.stringify(held)}, not ${JSON.stringify(FIELDS)}, so the copy is not compared with all of it`);
  const list = (name: string): string[] => {
    const open = `\n${name} = [\n`;
    const at = block.indexOf(open);
    const close = block.indexOf('\n]', at);
    if (at === -1 || close === -1) throw new Error(`R118: the pinned image's ${id} holds no list ${name} in the form this reads`);
    return block.slice(at + open.length, close).split('\n').map((line) => {
      const word = /^\s*"(.*?)",?\s*$/u.exec(line)?.[1];
      if (word === undefined) throw new Error(`R118: a line of ${name} in the pinned image's ${id} could not be read: ${JSON.stringify(line)}`);
      return word;
    });
  };
  const regex = /\nregex = '''(.*)'''\n/u.exec(block)?.[1];
  const entropy = /\nentropy = ([0-9.]+)\n/u.exec(block)?.[1];
  if (regex === undefined || entropy === undefined) return undefined;
  return { regex, entropy: Number(entropy), keywords: list('keywords'), stopwords: list('stopwords'), targets: [...block.matchAll(/\nregexTarget = "([^"]*)"/gu)].map((m) => m[1] ?? '') };
}

const RULE_IS_THE_IMAGES = runtime({
  id: 'I5.secret-scan-generic-rule-is-the-images',
  title:
    "the runtime's copy of generic-api-key holds the regex, entropy, keywords and stopwords of the rule in the pinned gitleaks image, read out of its embedded default configuration, leaving out the stopwords that are Greek names, which no code may hold, and no other; that rule's one allowlist target is match, and no other rule of the default set has an allowlist with a target (needs Docker)",
  timeoutMs: 300_000,
  run: async () => {
    const { SECRET_SCAN_IMAGE, SECRET_SCAN_DEFAULT_RULES, GENERIC_SECRET_RULE } = await adapters();
    await withProvider('conformance-r118-rule-', async (provider, dirs) => {
      // The embedded default configuration, from its title on, as `strings` prints it out of the binary. It is under 3,000
      // lines at 8.21.2; what follows it in the cut is the binary's other text, which holds no line a rule starts with.
      const cut = "strings -n 1 /usr/bin/gitleaks | awk '/^title = \"gitleaks config\"$/ { on = 1 } on && n++ < 6000'";
      const listed = await withSandbox(provider, specFor(dirs, 'ro', { image: SECRET_SCAN_IMAGE }), (handle) => provider.exec(handle, ['sh', '-c', cut]));
      if (listed.exitCode !== 0) throw new Error(`R118: the pinned image did not print its default configuration (exit ${String(listed.exitCode)}): ${listed.stderr}`);
      const text = `\n${listed.stdout.replace(/\r/gu, '')}`;
      // Every default rule is in the cut, so none, and no allowlist of one, lies past its end (gemini-3).
      const ids = new Set([...text.matchAll(/\n\[\[rules\]\]\nid = "([^"]+)"\n/gu)].map((m) => m[1] ?? ''));
      const absent = SECRET_SCAN_DEFAULT_RULES.filter((id) => !ids.has(id));
      if (absent.length > 0) throw new Error(`R118: the default configuration was not read whole: ${absent.join(', ')} not found in it`);
      const rule = defaultRule(text, 'generic-api-key');
      if (rule === undefined) throw new Error('R118: the pinned image holds no generic-api-key rule with a regex and an entropy');
      const held = { regex: GENERIC_SECRET_RULE.regex, entropy: GENERIC_SECRET_RULE.entropy, keywords: [...GENERIC_SECRET_RULE.keywords], stopwords: [...GENERIC_SECRET_RULE.stopwords] };
      // The copy leaves out each of the image's stopwords that is a Greek name, which no code may hold (I10), and no other
      // (D-R118-04). The names are I10's own list, so neither file spells one.
      const greek = new Set(GREEK_NAMES);
      const image = { ...rule, stopwords: rule.stopwords.filter((word) => !splitWords(word).some((part) => greek.has(part))) };
      if (image.stopwords.length === rule.stopwords.length) throw new Error('R118: the pinned image\'s stopwords hold no Greek name, so the copy should leave none out');
      for (const field of ['regex', 'entropy', 'keywords', 'stopwords'] as const) {
        if (JSON.stringify(image[field]) !== JSON.stringify(held[field])) throw new Error(`I5: the runtime's copy of generic-api-key differs from the pinned image's in its ${field}`);
      }
      if (rule.stopwords.length === 0 || rule.keywords.length === 0) throw new Error('R118: the pinned image\'s generic-api-key was read with no keywords or no stopwords');
      // The copy exists because this one allowlist reads the match; another target in the set is a hole the unit did not close.
      // Read in any case, quoting and spacing, as gitleaks reads a key.
      const targets = [...text.matchAll(/^\s*["']?regexTarget["']?\s*=\s*(.*)$/gimu)].map((m) => m[1] ?? '');
      if (JSON.stringify(rule.targets) !== JSON.stringify(['match']) || targets.length !== 1) {
        throw new Error(`R118: the pinned image's default set has allowlist targets ${JSON.stringify(targets)}, not generic-api-key's match alone`);
      }
    });
  },
});

export const R118_I5: readonly LocalAssertion[] = [REPORTED_UNDER_ANY_NAME, RULE_IS_THE_IMAGES];
