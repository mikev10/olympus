/**
 * The paid suites' merge artifacts (#299, R81): a labelled pull request run
 * keeps the report for the push that merges it whenever it holds one, from a
 * fresh run or from the cache, and a re-run replaces what an earlier attempt
 * kept. Without that, a re-run after a cancelled attempt goes green on the
 * cached report and the merge pays for the suite again (D-A-CI-06).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

/** The lines of the step named `name`, up to the next step or job. */
function step(name: string): string[] {
  const lines = WORKFLOW.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  if (start < 0) throw new Error(`ci.yml has no step named "${name}"`);
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {6}- /.test(line) || /^ {0,4}\S/.test(line)) break;
    out.push(line.trim());
  }
  return out;
}

const MERGE_STEPS = [
  ['Keep the driver report for the merge', 'driver-report-'],
  ['Keep the Codex driver report for the merge', 'codex-report-'],
  ['Keep the line report for the merge', 'line-report-'],
] as const;

describe('the merge artifact of each paid suite', () => {
  for (const [name, artifact] of MERGE_STEPS) {
    test(`${name}: on every labelled pull request run, the cache hit included, replacing an earlier attempt's, and failing with no report to keep`, () => {
      const lines = step(name);
      const condition = lines.find((line) => line.startsWith('if:'));
      expect(condition).toBe("if: github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-driver')");
      expect(lines).toContain('uses: actions/upload-artifact@v4');
      expect(lines.some((line) => line.startsWith(`name: ${artifact}`))).toBe(true);
      expect(lines).toContain('overwrite: true');
      expect(lines).toContain('if-no-files-found: error');
    });
  }

  test('the step reader finds a step and stops at the next one', () => {
    expect(step('Keep the driver report for the merge').some((line) => line.startsWith('- name:'))).toBe(false);
    expect(() => step('no such step')).toThrow(/no step named/);
  });
});
