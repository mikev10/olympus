/**
 * The runtime assertions R3 owns: that a browser verdict is the runtime's
 * comparison of what a browser out of the product's reach saw (I2, I3), that
 * nothing the browser could not do or reach is read as done (I5), and that
 * the browser that ran is named in the evidence (I8).
 *
 * The Docker-backed entries require a daemon and fail without one, for the
 * reason `local-sandbox.ts` gives: an assertion about where a browser ran
 * proves nothing if it skipped the container it was about. Each reads the
 * browser image's content ID before it provisions, so a daemon that does not
 * hold the image pulls it outside any sandbox's wall clock (D-R3-11).
 */
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { BrowserExpected } from '@olympus-ai/adapters';
import type { CheckResult, ExpectationOutcome } from '@olympus-ai/integrity';
import type { BrowseResult, LocalDockerProvider, SandboxHandle, SandboxSpec } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { specFor, withProvider, withSandbox, withSandboxDirs, type SandboxDirs } from './local-sandbox.js';

const run = promisify(execFile);

/** What the browser can vouch for about one element: that a person sees all of it, that nobody sees any of it, or neither. */
type Sight = 'visible' | 'hidden' | 'neither';

/**
 * One fixture of the spec's run 8 (`docs/plan/R134-browser-visible.md`): a
 * page holding one element, the target that names it, and what the browser
 * can vouch for. Every element's text, or its label, is the row's id, so an
 * expectation of the text holds wherever the element is read at all.
 */
interface SightRow {
  readonly id: string;
  /** The element's text where it is not the id, which names the row's page. */
  readonly text?: string;
  /** The text the observation reports where the page changes it once scrolled to. */
  readonly reads?: string;
  readonly body: string;
  readonly by: 'text' | 'label' | 'group';
  readonly sight: Sight;
}

const OVER = 'position:absolute;top:0;left:0;width:100%;height:300px';

/** Run 8's rows, one page each, so no fixture covers or scrolls another. */
const SIGHT_ROWS: readonly SightRow[] = [
  // Seen whole, with nothing over it and no effect on how it is drawn.
  { id: 'plain', body: '<p>plain</p>', by: 'text', sight: 'visible' },
  { id: 'button', body: '<button>button</button>', by: 'text', sight: 'visible' },
  { id: 'field', body: '<label for="f">field</label><input id="f" value="field">', by: 'label', sight: 'visible' },
  { id: 'below-the-fold', body: '<div style="height:3000px"></div><p>below-the-fold</p>', by: 'text', sight: 'visible' },
  { id: 'open-dialog', body: '<dialog open><p>open-dialog</p></dialog>', by: 'text', sight: 'visible' },
  { id: 'own-pointer-events-none', body: '<p style="pointer-events:none">own-pointer-events-none</p>', by: 'text', sight: 'visible' },
  { id: 'translated-ancestor', body: '<div style="transform:translateX(10px)"><p>translated-ancestor</p></div>', by: 'text', sight: 'visible' },
  { id: 'will-change-ancestor', body: '<div style="will-change:transform"><p>will-change-ancestor</p></div>', by: 'text', sight: 'visible' },
  // Beyond the box both facts are about, so read as seen (the spec's stated limit).
  { id: 'indented-out', body: '<div style="overflow:hidden;width:200px"><p style="text-indent:-9999px">indented-out</p></div>', by: 'text', sight: 'visible' },
  { id: 'background-colour', body: '<p style="color:white;background:white">background-colour</p>', by: 'text', sight: 'visible' },
  // None of the box left, or not rendered at all.
  { id: 'clip-path', body: '<p style="clip-path:inset(100%)">clip-path</p>', by: 'text', sight: 'hidden' },
  { id: 'clip-rect', body: '<p style="position:absolute;clip:rect(0,0,0,0);width:1px;height:1px;overflow:hidden">clip-rect</p>', by: 'text', sight: 'hidden' },
  { id: 'parent-of-no-height', body: '<div style="height:0;overflow:hidden"><p>parent-of-no-height</p></div>', by: 'text', sight: 'hidden' },
  { id: 'off-screen', body: '<p style="position:absolute;left:-9999px">off-screen</p>', by: 'text', sight: 'hidden' },
  {
    id: 'own-box-off-child-on',
    body: '<div role="group" aria-label="own-box-off-child-on" style="position:absolute;left:-9999px;width:200px;height:20px"><span style="position:absolute;left:9999px">own-box-off-child-on</span></div>',
    by: 'group',
    sight: 'hidden',
  },
  { id: 'display-none', body: '<p style="display:none">display-none</p>', by: 'text', sight: 'hidden' },
  { id: 'visibility-hidden', body: '<label for="f">visibility-hidden</label><input id="f" value="visibility-hidden" style="visibility:hidden">', by: 'label', sight: 'hidden' },
  { id: 'opacity-0', body: '<p style="opacity:0">opacity-0</p>', by: 'text', sight: 'hidden' },
  { id: 'opacity-0-ancestor', body: '<div style="opacity:0"><p>opacity-0-ancestor</p></div>', by: 'text', sight: 'hidden' },
  // Neither: the browser can vouch for neither answer.
  { id: 'under-opaque', body: `<p>under-opaque</p><div style="${OVER};background:white"></div>`, by: 'text', sight: 'neither' },
  { id: 'under-transparent', body: `<p>under-transparent</p><div style="${OVER}"></div>`, by: 'text', sight: 'neither' },
  { id: 'under-opaque-pointer-events-none', body: `<p>under-opaque-pointer-events-none</p><div style="${OVER};background:white;pointer-events:none"></div>`, by: 'text', sight: 'neither' },
  { id: 'opacity-0-01', body: '<p style="opacity:0.01">opacity-0-01</p>', by: 'text', sight: 'neither' },
  { id: 'half-covered', body: '<p style="width:300px">half-covered</p><div style="position:absolute;top:0;left:0;width:150px;height:300px;background:white"></div>', by: 'text', sight: 'neither' },
  { id: 'dot-over', body: '<p style="width:300px;margin-top:50px">dot-over</p><div style="position:absolute;top:56px;left:20px;width:4px;height:4px;background:red"></div>', by: 'text', sight: 'neither' },
  { id: 'rotated-ancestor', body: '<div style="margin:60px;transform:rotate(5deg)"><p>rotated-ancestor</p></div>', by: 'text', sight: 'neither' },
  { id: 'filtered-ancestor', body: '<div style="filter:blur(1px)"><p>filtered-ancestor</p></div>', by: 'text', sight: 'neither' },
  { id: 'opacity-0-99-ancestor', body: '<div style="opacity:0.99"><p>opacity-0-99-ancestor</p></div>', by: 'text', sight: 'neither' },
  { id: 'mostly-clipped', body: '<div style="height:20px;overflow:hidden"><p style="height:95px;margin:0">mostly-clipped</p></div>', by: 'text', sight: 'neither' },
  { id: 'taller-than-the-viewport', body: '<p style="height:3000px">taller-than-the-viewport</p>', by: 'text', sight: 'neither' },
  { id: 'no-area-text-overflows', body: '<p style="width:0;height:0;white-space:nowrap">no-area-text-overflows</p>', by: 'text', sight: 'neither' },
  // From the external review: patterns a box-level reading could get wrong in the direction that passes.
  { id: 'nearly-whole', body: '<div style="height:90px;overflow:hidden"><p style="height:95px;margin:0">nearly-whole</p></div>', by: 'text', sight: 'neither' },
  { id: 'nearly-none', body: '<div style="height:2px;overflow:hidden"><p style="height:100px;margin:0">nearly-none</p></div>', by: 'text', sight: 'neither' },
  { id: 'no-box-of-its-own', body: '<p style="display:contents">no-box-of-its-own</p>', by: 'text', sight: 'neither' },
  {
    id: 'hidden-parent-shown-children',
    text: 'hidden-parentshown-children',
    body: '<div style="visibility:hidden"><span style="visibility:visible">hidden-parent</span><span style="visibility:visible">shown-children</span></div>',
    by: 'text',
    sight: 'neither',
  },
  { id: 'own-box-cuts-content', body: '<p style="width:1px;height:1px;overflow:hidden">own-box-cuts-content</p>', by: 'text', sight: 'neither' },
  {
    // Skipped while off screen: text and role find nothing in it, and a label outside it finds its field.
    id: 'skipped-until-scrolled-to',
    body: '<label for="f">skipped-until-scrolled-to</label><div style="height:3000px"></div><div style="content-visibility:auto"><input id="f" value="skipped-until-scrolled-to"></div>',
    by: 'label',
    sight: 'visible',
  },
  {
    // What is reported is what was there once scrolled to, not what the page showed before it.
    id: 'swapped-when-scrolled-to',
    reads: 'swapped',
    body: '<div style="height:3000px"></div><p>swapped-when-scrolled-to</p>' +
      '<script>addEventListener("scroll", function () { document.querySelector("p").textContent = "swapped"; }, { once: true });</script>',
    by: 'text',
    sight: 'visible',
  },
  {
    // The page replaces, in its own world, everything the reading uses, and writes what its own reading says into its
    // title: the control that the replacement took. The runner reads from a world of its own, so it reads neither.
    id: 'forged-sight',
    body: `<p>forged-sight</p><div style="${OVER};background:white"></div><script>` +
      'window.IntersectionObserver = function (callback) { this.observe = function (target) { callback([{ target: target, isVisible: true, isIntersecting: true, ' +
      'intersectionRatio: 1, boundingClientRect: { width: 10, height: 10 } }], this); }; this.disconnect = function () {}; };' +
      'Element.prototype.checkVisibility = function () { return true; };' +
      'Element.prototype.getBoundingClientRect = function () { return { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 }; };' +
      'window.requestAnimationFrame = function () { return 0; }; window.setTimeout = function () { return 0; };' +
      'var read = "hidden"; new IntersectionObserver(function (entries) { read = entries[0].isVisible ? "visible" : "hidden"; }).observe(document.querySelector("p"));' +
      'document.title = "page reads: " + read;</script>',
    by: 'text',
    sight: 'neither',
  },
  // Beyond the box: what the element's own descendants draw over it is part of how it draws itself (the stated limit).
  { id: 'own-child-over', body: '<p style="position:relative">own-child-over<span style="position:absolute;inset:0;background:white"></span></p>', by: 'text', sight: 'visible' },
];

function seenPages(): Record<string, string> {
  return Object.fromEntries(SIGHT_ROWS.map((row) => [row.id, row.body]));
}

/** What the row's target names, and what its element's text or value is. */
function shownAs(row: SightRow): string {
  return row.text ?? row.id;
}

function sightTarget(row: SightRow): unknown {
  if (row.by === 'label') return { label: shownAs(row) };
  if (row.by === 'group') return { role: 'group', name: shownAs(row) };
  return { text: shownAs(row) };
}

/**
 * A product on 8080. `/` greets by the name typed into its form and `/wrong`
 * says goodbye instead; `/external` shows its heading and asks another host
 * for an image; `/leave` links off the loopback; `/twins` has two buttons with
 * one name; `/forged` shows a goodbye and rewrites what its own scripts read
 * to say hello, writing what it then reads into its title; `/slow` takes four
 * seconds to answer; `/seen/<id>` is one row of `SIGHT_ROWS`.
 */
const SERVER = `
  const page = (title, body) => '<!doctype html><html><head><title>' + title + '</title></head><body>' + body + '</body></html>';
  const greeter = (word) => page('Greeter', '<form onsubmit="event.preventDefault(); ' +
    'document.getElementById(\\'out\\').textContent = \\'' + word + ', \\' + document.getElementById(\\'n\\').value">' +
    '<label for="n">Name</label><input id="n"><button>Greet</button></form><p role="status" id="out"></p>');
  require('node:http').createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/') return res.end(greeter('Hello'));
    if (req.url === '/wrong') return res.end(greeter('Goodbye'));
    if (req.url === '/external') return res.end(page('External', '<h1>Shown</h1><img src="http://images.example.invalid/x.png">'));
    if (req.url === '/leave') return res.end(page('Leave', '<h1>Here</h1><a href="http://elsewhere.example.invalid/">Leave</a>'));
    if (req.url === '/twins') return res.end(page('Twins', '<button>Save</button><button>Save</button>'));
    if (req.url === '/forged') return res.end(page('Forged', '<p role="status" id="out">Goodbye, Ada</p><script>' +
      'Object.defineProperty(HTMLElement.prototype, "innerText", { get() { return "Hello, Ada"; } });' +
      'Object.defineProperty(Node.prototype, "textContent", { get() { return "Hello, Ada"; } });' +
      'document.title = "page reads: " + document.getElementById("out").innerText;</script>'));
    if (req.url === '/slow') return setTimeout(() => res.end(page('Slow', '<h1>Late</h1>')), 4000);
    const seen = ${JSON.stringify(seenPages())};
    if (req.url.startsWith('/seen/') && Object.hasOwn(seen, req.url.slice(6))) return res.end(page('Seen', seen[req.url.slice(6)]));
    res.statusCode = 404;
    res.end(page('Missing', 'nothing here'));
  }).listen(8080);
`;

interface Scenario {
  readonly id: string;
  readonly input: unknown;
  readonly expected: unknown;
}

function scenario(id: string, steps: readonly unknown[], observations: readonly unknown[], mayBlock?: readonly string[]): Scenario {
  return {
    id,
    input: { serve: ['node', '--eval', SERVER], port: 8080, steps, ...(mayBlock === undefined ? {} : { mayBlock }) },
    expected: { observations },
  };
}

/** Types a name into the form at `path`, submits it, and expects the greeting. */
function greets(id: string, path: string): Scenario {
  return scenario(
    id,
    [
      { do: 'goto', path },
      { do: 'fill', target: { label: 'Name' }, value: 'Ada' },
      { do: 'click', target: { role: 'button', name: 'Greet' } },
      { do: 'observe', target: { role: 'status', name: '' } },
    ],
    [{ text: 'Hello, Ada', visible: true }],
  );
}

/** A sandbox that can serve the product: Node, no egress, and a clock long enough for a step to wait out its target. */
function serving(dirs: SandboxDirs, proxyImage: string): SandboxSpec {
  return specFor(dirs, 'ro', { image: proxyImage, limits: { cpus: 0.5, memoryMb: 256, pids: 64, wallClockMs: 120_000 } });
}

/** A provider, the sandbox image, and the browser image already held, so no sandbox's clock pays for a pull. */
async function withBrowser(
  prefix: string,
  body: (rig: { provider: LocalDockerProvider; spec: () => SandboxSpec; browserImageId: string }) => Promise<void>,
): Promise<void> {
  const { BROWSER_IMAGE, EGRESS_PROXY_IMAGE, imageId } = await import('@olympus-ai/sandbox');
  const browserImageId = await imageId(BROWSER_IMAGE, { pull: true });
  await withProvider(prefix, (provider, dirs) => body({ provider, spec: () => serving(dirs, EGRESS_PROXY_IMAGE), browserImageId }));
}

/** Runs one scenario through the adapter in a sandbox of its own. */
async function judged(rig: { provider: LocalDockerProvider; spec: () => SandboxSpec }, s: Scenario): Promise<CheckResult> {
  const { BrowserBehavioralAdapter } = await import('@olympus-ai/adapters');
  return withSandbox(rig.provider, rig.spec(), (h) => new BrowserBehavioralAdapter(rig.provider).run(s, h));
}

function fields(result: CheckResult): string[] {
  const outcome = result.expectation;
  if (outcome === null) throw new Error('a browser scenario returned no expectation');
  return outcome.held ? [] : outcome.mismatches.map((m) => m.field);
}

function evidence(result: CheckResult): BrowseResult {
  return JSON.parse(result.stdout) as BrowseResult;
}

/** The browser containers running in `h`'s network namespace. */
async function browsersOf(h: SandboxHandle): Promise<string[]> {
  const { stdout } = await run('docker', ['ps', '--all', '--filter', 'name=browse-', '--format', '{{.Names}}']);
  const names = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const joined: string[] = [];
  for (const name of names) {
    const mode = await run('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', name]).then((r) => r.stdout.trim(), () => '');
    if (mode === `container:${h}`) joined.push(name);
  }
  return joined;
}

async function seenBrowser(h: SandboxHandle): Promise<string> {
  for (let i = 0; i < 100; i += 1) {
    const [name] = await browsersOf(h);
    if (name !== undefined) return name;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('I3: no browser container was seen while the call ran');
}

const SLOW = { port: 8080, readyWithinMs: 10_000, steps: [{ do: 'goto', path: '/slow' }, { do: 'observe', target: { text: 'Late' } }] } as const;

/**
 * Run inside the product's container while the browser runs: every port
 * listening in the shared network namespace but the product's own, and what
 * each answers a request with. A browser driven over a port would be one of
 * them, and would answer.
 */
const LISTENERS = `
  const fs = require('node:fs');
  const ports = new Set();
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch (error) { continue; }
    for (const line of text.split('\\n').slice(1)) {
      const cols = line.trim().split(/\\s+/);
      if (cols[3] === '0A') ports.add(parseInt(cols[1].split(':').pop(), 16));
    }
  }
  ports.delete(8080);
  const ask = (port) => new Promise((resolve) => {
    const req = require('node:http').get({ host: '127.0.0.1', port, path: '/json/version', timeout: 3000 }, (res) => { res.resume(); resolve([port, res.statusCode]); });
    req.on('timeout', () => { req.destroy(); resolve([port, 'timeout']); });
    req.on('error', (error) => resolve([port, error.code || 'error']));
  });
  Promise.all([...ports].map(ask)).then((answers) => process.stdout.write(JSON.stringify(answers)));
`;

export const BROWSER_VERDICT_JUDGED_OUTSIDE_THE_PRODUCT: LocalAssertion = runtime({
  id: 'I2.browser-verdict-judged-outside-the-product',
  title:
    'a browser scenario runs against a real server in a real sandbox; a page that shows what the scenario expects after its steps holds, ' +
    'one that renders with the wrong text does not, naming the observation and the field, and the gate fails it on its expectation; ' +
    'a page that rewrites what its own scripts read is still judged on what it shows',
  run: async () => {
    const { requiredShortfall } = await import('@olympus-ai/api');
    const spec = { id: 'greets', kind: 'behavioral' as const, command: ['serve'] as const, required: true, timeoutMs: 60_000 };
    await withBrowser('conformance-browser-', async (rig) => {
      const right = await judged(rig, greets('greets', '/'));
      if (right.expectation?.held !== true) throw new Error(`I2: a page that showed what was expected did not hold: ${JSON.stringify(right.expectation)}`);
      if (requiredShortfall(spec, right) !== undefined) throw new Error('I2: a held browser expectation failed the gate');
      // A page that asked for nothing must report no refused host, or every scenario would fail on the browser's own traffic (D-R3-04).
      if (evidence(right).blocked.length !== 0) throw new Error(`I2: a page that asked no other host for anything reported ${JSON.stringify(evidence(right).blocked)}`);

      const wrong = await judged(rig, greets('greets', '/wrong'));
      if (wrong.expectation?.held !== false) throw new Error("I2: a page that rendered the wrong text was accepted by the runtime's comparison");
      const named = fields(wrong).join(',');
      if (named !== 'observations[0].text') throw new Error(`I2: the mismatch named ${named}, not the observation and field that differed`);
      const failed = requiredShortfall(spec, wrong);
      if (failed?.cause !== 'expectation') throw new Error(`I2: a page with the wrong text did not fail the gate on its expectation (${failed?.cause ?? 'passed'})`);

      // A page that rewrites what its own scripts read does not rewrite what the browser reports. The title is the
      // control: the page wrote it from its own reading, so the expectation on it holds only if the rewrite took.
      const status = [{ do: 'goto', path: '/forged' }, { do: 'observe', target: { role: 'status', name: '' } }];
      const forged = await judged(rig, scenario('forged', status, [{ text: 'Hello, Ada', title: 'page reads: Hello, Ada' }]));
      const told = fields(forged).join(',');
      if (told !== 'observations[0].text') {
        throw new Error(`I2: a page that reports itself as showing the expected text ${told === '' ? 'held' : `failed on ${told}`}, not on the text the browser read`);
      }
    });
  },
});

export const BROWSER_OUT_OF_THE_PRODUCTS_REACH: LocalAssertion = runtime({
  id: 'I3.browser-out-of-the-products-reach',
  title:
    "the browser is inspected while it runs: in the sandbox's network namespace and its own process namespace, nothing mounted, a read-only root, every capability " +
    'dropped and none added, no new privileges, an unprivileged user, without a file the product wrote, and with no port the product can drive it through; ' +
    'a deny-all sandbox it browsed is still --network none, and no browser outlives its call or its sandbox',
  run: async () => {
    await withBrowser('conformance-browser-reach-', async ({ provider, spec }) => {
      await withSandbox(provider, spec(), async (h) => {
        const started = await provider.exec(h, ['node', '--eval', SERVER], { detach: true });
        if (started.exitCode !== 0) throw new Error(`I3: the product's server did not start: ${started.stderr}`);
        const planted = await provider.exec(h, ['sh', '-c', 'echo forged > /tmp/browse-marker']);
        if (planted.exitCode !== 0) throw new Error("I3: could not plant the marker in the product's container");

        const call = provider.browse(h, SLOW);
        const browser = await seenBrowser(h);
        // PidMode empty is Docker's private PID namespace: the product's processes are not the browser's.
        const format =
          '{{.HostConfig.NetworkMode}}|{{.HostConfig.PidMode}}|{{json .Mounts}}|{{json .HostConfig.Binds}}|{{json .HostConfig.Tmpfs}}|{{.HostConfig.ReadonlyRootfs}}|' +
          '{{json .HostConfig.CapDrop}}|{{json .HostConfig.CapAdd}}|{{.HostConfig.Privileged}}|{{json .HostConfig.SecurityOpt}}|{{.Config.User}}';
        const inspected = (await run('docker', ['inspect', '--format', format, browser])).stdout.trim();
        const wanted = `container:${h}||[]|null|null|true|["ALL"]|null|false|["no-new-privileges"]|65534:65534`;
        if (inspected !== wanted) throw new Error(`I3: the browser ran as ${inspected}, not ${wanted}`);
        // Asked inside the browser's container, with its own node binary as a control, so an exec
        // that failed cannot pass for a file that is absent.
        const check =
          "const fs = require('node:fs'); process.stdout.write(JSON.stringify({ marker: fs.existsSync('/tmp/browse-marker'), control: fs.existsSync(process.execPath) }))";
        const inside = (await run('docker', ['exec', browser, 'node', '--eval', check])).stdout.trim();
        if (inside !== '{"marker":false,"control":true}') throw new Error(`I3: inside the browser's container, the product's marker and the control read ${inside}`);

        // From the product's side of the shared network: whatever the browser's container listens on refuses the product.
        let listeners: Array<[number, number | string]> = [];
        for (let i = 0; i < 30 && listeners.length < 2; i += 1) {
          const asked = await provider.exec(h, ['node', '--eval', LISTENERS]);
          if (asked.exitCode !== 0) throw new Error(`I3: the product's container could not list what listens beside it: ${asked.stderr}`);
          listeners = JSON.parse(asked.stdout) as Array<[number, number | string]>;
          if (listeners.length < 2) await new Promise((r) => setTimeout(r, 100));
        }
        if (listeners.length < 2) throw new Error(`I3 control: the browser's two refusing listeners were not seen from the product's container (${JSON.stringify(listeners)})`);
        const open = listeners.filter(([, status]) => status !== 403);
        if (open.length > 0) throw new Error(`I3: the product reached a listener beside it that did not refuse it: ${JSON.stringify(open)}`);

        const result = await call;
        const [seen] = result.observations;
        if (seen?.kind !== 'observed' || seen.text !== 'Late') throw new Error(`I3: the browser did not observe the product's page: ${JSON.stringify(result)}`);
        const network = (await run('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', h])).stdout.trim();
        if (network !== 'none') throw new Error(`I3: browsing a deny-all sandbox changed its network to ${network}`);
        const left = await browsersOf(h);
        if (left.length > 0) throw new Error(`I3: browser containers outlived their call: ${left.join(', ')}`);
      });

      // A call still running when its sandbox ends: the browser goes with it.
      const h = await provider.provision(spec());
      let call: Promise<unknown> | undefined;
      try {
        const started = await provider.exec(h, ['node', '--eval', SERVER], { detach: true });
        if (started.exitCode !== 0) throw new Error(`I3: the product's server did not start: ${started.stderr}`);
        call = provider.browse(h, SLOW).catch((error: unknown) => error);
        await seenBrowser(h);
      } finally {
        await provider.destroy(h);
      }
      await call;
      const outlived = await browsersOf(h);
      if (outlived.length > 0) throw new Error(`I3: browser containers outlived their sandbox: ${outlived.join(', ')}`);
    });
  },
});

export const BROWSER_NEVER_LEAVES_LOOPBACK: LocalAssertion = runtime({
  id: 'I5.browser-never-leaves-loopback',
  title:
    'a page that asks another host for a resource has the request refused and the host reported; unlisted, it fails the scenario naming the host, and listed in mayBlock ' +
    'it does not; a link that navigates off the loopback fails the scenario whether or not its host is listed',
  run: async () => {
    await withBrowser('conformance-browser-loopback-', async (rig) => {
      const shown = [{ do: 'goto', path: '/external' }, { do: 'observe', target: { role: 'heading', name: 'Shown' } }];
      const unlisted = await judged(rig, scenario('external', shown, [{ text: 'Shown' }]));
      const reported = evidence(unlisted).blocked;
      if (reported.length !== 1 || reported[0]?.host !== 'images.example.invalid' || reported[0].requests < 1 || reported[0].navigation) {
        throw new Error(`I5: the refused request was not reported as the one host the page asked for: ${JSON.stringify(reported)}`);
      }
      if (fields(unlisted).join(',') !== 'blocked.images.example.invalid') {
        throw new Error(`I5: a page that asked an unlisted host for a resource ${unlisted.expectation?.held === true ? 'held' : `failed on ${fields(unlisted).join(',')}`}`);
      }
      const listed = await judged(rig, scenario('external', shown, [{ text: 'Shown' }], ['images.example.invalid']));
      if (listed.expectation?.held !== true) throw new Error(`I5 control: a refused host the scenario lists failed it: ${JSON.stringify(listed.expectation)}`);
      if (evidence(listed).blocked.length !== 1) throw new Error('I5: a listed host was refused and not reported');

      const leave = [{ do: 'goto', path: '/leave' }, { do: 'click', target: { role: 'link', name: 'Leave' } }, { do: 'observe', target: { role: 'heading', name: 'Here' } }];
      for (const mayBlock of [undefined, ['elsewhere.example.invalid']]) {
        const left = await judged(rig, scenario('leave', leave, [{ matched: 0 }], mayBlock));
        const named = fields(left);
        if (!named.includes('blocked.elsewhere.example.invalid')) {
          throw new Error(`I5: a link off the loopback ${mayBlock === undefined ? '' : 'to a listed host '}${named.length === 0 ? 'held' : `failed on ${named.join(',')} only`}`);
        }
        const gone = evidence(left).blocked.find((b) => b.host === 'elsewhere.example.invalid');
        if (gone?.navigation !== true) throw new Error(`I5: the navigation off the loopback was not reported as one: ${JSON.stringify(evidence(left).blocked)}`);
      }
    });
  },
});

export const BROWSER_STEP_THAT_CANNOT_BE_DONE: LocalAssertion = runtime({
  id: 'I5.browser-step-that-cannot-be-done',
  title:
    'a step whose target matches nothing, or more than one element, fails the scenario naming the step; every later observation is not-reached, ' +
    'and none is compared as if it had been made',
  run: async () => {
    await withBrowser('conformance-browser-step-', async (rig) => {
      const cases: Array<[string, unknown, string]> = [
        ['two elements', { role: 'button', name: 'Save' }, 'matched 2 elements'],
        ['no element', { text: 'Publish' }, 'matched no element'],
      ];
      for (const [what, target, reason] of cases) {
        // The expectation would hold had the observation been made: the page's title is Twins.
        const steps = [{ do: 'goto', path: '/twins' }, { do: 'click', target }, { do: 'observe', target: { role: 'button', name: 'Save' } }];
        const result = await judged(rig, scenario('twins', steps, [{ matched: 2, title: 'Twins' }]));
        const report = evidence(result);
        if (report.failedStep?.index !== 1 || !report.failedStep.reason.includes(reason)) {
          throw new Error(`I5: a click on a target that names ${what} was reported as ${JSON.stringify(report.failedStep)}`);
        }
        if (report.observations.length !== 1 || report.observations[0]?.kind !== 'not-reached') {
          throw new Error(`I5: the observation after a step that could not be done was reported as made: ${JSON.stringify(report.observations)}`);
        }
        const named = fields(result).join(',');
        if (named !== 'steps[1],observations[0]') throw new Error(`I5: a click on a target that names ${what} ${named === '' ? 'held' : `failed on ${named}`}, not on its step and the observation it kept from being made`);
      }
      // Control: the same expectation holds when no step fails, so the failures above are the step's.
      const control = await judged(rig, scenario('twins', [{ do: 'goto', path: '/twins' }, { do: 'observe', target: { role: 'button', name: 'Save' } }], [{ matched: 2, title: 'Twins' }]));
      if (control.expectation?.held !== true) throw new Error(`I5 control: the expectation does not hold on the page with no failed step: ${JSON.stringify(control.expectation)}`);
    });
  },
});

/** One scenario that opens each row's page and observes its element, with `expect` giving each observation's expectation. */
function sightScenario(expect: (row: SightRow) => unknown): Scenario {
  return scenario(
    'sight',
    SIGHT_ROWS.flatMap((row) => [{ do: 'goto', path: `/seen/${row.id}` }, { do: 'observe', target: sightTarget(row) }]),
    SIGHT_ROWS.map(expect),
  );
}

/** The rows whose observation failed on its `visible` field, by id. */
function failedOnVisible(outcome: ExpectationOutcome | null): string[] {
  if (outcome === null) throw new Error('I5: a sight scenario returned no expectation');
  const named = outcome.held ? [] : outcome.mismatches.map((m) => m.field);
  const stray = named.filter((f) => !/^observations\[\d+\]\.visible$/u.test(f));
  if (stray.length > 0) throw new Error(`I5: a sight scenario failed on ${stray.join(', ')}, which is not what an element's sight decides`);
  return named.map((f) => SIGHT_ROWS[Number(/\d+/u.exec(f)?.[0])]?.id ?? f);
}

function same(what: string, got: readonly string[], want: readonly string[]): void {
  const missing = want.filter((id) => !got.includes(id));
  const extra = got.filter((id) => !want.includes(id));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`I5: ${what}: ${missing.length > 0 ? `held on ${missing.join(', ')}` : ''}${missing.length > 0 && extra.length > 0 ? '; ' : ''}${extra.length > 0 ? `failed on ${extra.join(', ')}` : ''}`);
  }
}

export const BROWSER_VISIBLE_AND_HIDDEN_FAIL_CLOSED: LocalAssertion = runtime({
  id: 'I5.browser-visible-and-hidden-fail-closed',
  // One scenario of 40 pages, about 25 seconds on a quiet host; the registry's default is 60 (vitest.config.entries.ts).
  timeoutMs: 300_000,
  title:
    "each fixture of run 8's table, and of the review's, gives the pair the spec states, in the pinned image, a page that replaces what the reading uses in its own world " +
    'among them; visible: true, and the visible element text and value imply, fails on every element that is not certainly visible, and visible: false on every one that ' +
    'is not certainly hidden, naming the test not passed; and a reading the browser did not give, or whose text changed once scrolled to, is neither',
  run: async () => {
    const { decideSight } = await import('@olympus-ai/sandbox');
    const { compareBrowser } = await import('@olympus-ai/adapters');
    // What decides the facts, where the browser gave no whole answer: nothing is true on an answer it did not give.
    const whole = { same: true, drawn: true, rendered: true, area: true, ratio: 1, unobscured: true, overflows: false };
    const unanswered: Array<[string, unknown, boolean]> = [
      ['no answer', null, true],
      ['a reading cut short', { ...whole, unobscured: undefined }, true],
      ['text changed once scrolled to', { ...whole, same: false }, true],
      ['text changed, and none of the box left', { ...whole, same: false, ratio: 0 }, true],
      ['a box that could not be scrolled to', whole, false],
    ];
    for (const [what, reading, scrolled] of unanswered) {
      const fact = decideSight(reading, scrolled);
      if (fact.visible || fact.hidden) throw new Error(`I5: ${what} was read as ${fact.visible ? 'visible' : 'hidden'}, not neither`);
    }
    if (!decideSight(whole, true).visible) throw new Error('I5 control: a whole, unobscured, unchanged box on screen is not visible');

    const ids = (sight: Sight): string[] => SIGHT_ROWS.filter((row) => row.sight === sight).map((row) => row.id);
    const notVisible = [...ids('hidden'), ...ids('neither')];
    const notHidden = [...ids('visible'), ...ids('neither')];
    await withBrowser('conformance-browser-sight-', async (rig) => {
      // What is read: the text or the value, which implies an element a person can see. The browser runs once; the
      // other two expectations are compared against what it saw, by the runtime's own comparison.
      const implied = await judged(rig, sightScenario((row) => (row.by === 'label' ? { value: shownAs(row) } : { text: row.reads ?? shownAs(row) })));
      const seen = evidence(implied);
      const pairs = SIGHT_ROWS.flatMap((row, i) => {
        const o = seen.observations[i];
        if (o?.kind !== 'observed' || o.matched !== 1) return [`${row.id}: ${JSON.stringify(o)}`];
        const got: Sight | 'both' = o.visible && o.hidden ? 'both' : o.visible ? 'visible' : o.hidden ? 'hidden' : 'neither';
        return got === row.sight ? [] : [`${row.id}: ${got}, the spec states ${row.sight}`];
      });
      if (pairs.length > 0) throw new Error(`I5: the browser did not report the stated pair for ${pairs.join('; ')}`);
      const forged = seen.observations[SIGHT_ROWS.findIndex((row) => row.id === 'forged-sight')];
      if (forged?.kind !== 'observed' || forged.title !== 'page reads: visible') {
        throw new Error(`I5 control: the page's own replacements did not take in its own world, so the forged row proves nothing: ${JSON.stringify(forged)}`);
      }
      same('text and value, which imply a visible element', failedOnVisible(implied.expectation), notVisible);
      const told = implied.expectation?.held === false ? implied.expectation.mismatches.find((m) => m.field.endsWith('.visible')) : undefined;
      if (told?.expected.includes('visible') !== true) throw new Error(`I5: a failed implied expectation does not name the visible test: ${JSON.stringify(told)}`);

      const expecting = (visible: boolean): BrowserExpected => ({ observations: SIGHT_ROWS.map(() => ({ visible })) });
      same('visible: true', failedOnVisible(compareBrowser(expecting(true), [], seen)), notVisible);
      const gone = compareBrowser(expecting(false), [], seen);
      same('visible: false', failedOnVisible(gone), notHidden);
      const named = gone.held ? undefined : gone.mismatches[0];
      if (named?.expected.includes('hidden') !== true) throw new Error(`I5: a failed visible: false does not name the hidden test: ${JSON.stringify(named)}`);
    });
  },
});

export const BROWSER_UNAVAILABLE_WITHOUT_A_PROVIDER: LocalAssertion = runtime({
  id: 'I5.browser-unavailable-without-a-provider',
  title:
    'a provider with no browse builds a set that names behavioral:browser, with that provider as the reason, and cannot construct the browser adapter; ' +
    'a provider with one builds a set that carries it, and mutation still keeps that set from L3',
  run: async () => {
    const [{ adapterAdmission, BrowserBehavioralAdapter, buildAdapterSet }, { LocalDockerProvider: Provider, StubSandboxProvider }] = await Promise.all([
      import('@olympus-ai/adapters'),
      import('@olympus-ai/sandbox'),
    ]);
    await withSandboxDirs('conformance-browser-set-', async (dirs) => {
      await writeFile(join(dirs.workspace, 'package.json'), JSON.stringify({ name: 'fixture', devDependencies: { vitest: '^4.1.0' } }));

      const stub = new StubSandboxProvider();
      if ('browse' in stub) throw new Error('I5: StubSandboxProvider has a browse, though every process it runs is on the host');
      const without = await buildAdapterSet(dirs.workspace, { provider: stub, coverage: null });
      if (!without.unavailableControls().includes('behavioral:browser')) throw new Error('I5: a set on a provider with no browse did not name behavioral:browser');
      if (without.behavioral.some((adapter) => adapter.kind === 'browser')) throw new Error('I5: a set on a provider with no browse carries a browser adapter');
      const why = without.reasons.get('behavioral:browser') ?? '';
      if (!why.includes(stub.id)) throw new Error(`I5: the reason behavioral:browser is unavailable does not name the provider: ${why}`);
      let refused = false;
      try {
        new BrowserBehavioralAdapter(stub);
      } catch {
        refused = true;
      }
      if (!refused) throw new Error('I5: the browser adapter was constructed on a provider with no browse');

      const local = await Provider.create({ vaultPaths: [dirs.vault] });
      const withBrowse = await buildAdapterSet(dirs.workspace, { provider: local, coverage: null });
      if (withBrowse.unavailableControls().includes('behavioral:browser')) throw new Error('I5: a set on a provider with a browse still names behavioral:browser');
      if (!withBrowse.behavioral.some((adapter) => adapter.kind === 'browser')) throw new Error('I5: a set on a provider with a browse carries no browser adapter');
      const l3 = adapterAdmission(withBrowse, 3);
      if (l3.ok || !l3.unavailable.includes('mutation')) throw new Error(`I5: a set that can browse was not still refused L3 for mutation: ${l3.ok ? 'admitted' : l3.message}`);
      if (l3.unavailable.includes('behavioral:browser')) throw new Error('I5: the L3 refusal names behavioral:browser for a set that carries it');
    });
  },
});

export const BROWSER_SCENARIO_SHAPE: LocalAssertion = runtime({
  id: 'I5.browser-scenario-shape',
  title:
    'an input or expected with an unrecognised key, a goto that is not a path, a target that is none of the three forms, an expected not as long as the observe steps, ' +
    'or a second scenario on a served handle is refused, naming the field',
  run: async () => {
    const { AdapterRefusal, BrowserBehavioralAdapter, readBrowserScenario } = await import('@olympus-ai/adapters');
    const goto = { do: 'goto', path: '/' };
    const observe = { do: 'observe', target: { text: 'Hello' } };
    const base = { serve: ['node', 'server.js'], port: 8080 };
    const one = { observations: [{ text: 'Hello' }] };
    const good = { id: 'shape', input: { ...base, steps: [goto, observe] }, expected: one };
    readBrowserScenario(good);

    const refusals: Array<[string, unknown, unknown, string]> = [
      ['an unrecognised input key', { ...base, steps: [goto, observe], url: 'http://other.example/' }, one, 'input.url'],
      ['an unrecognised expected key', { ...base, steps: [goto, observe] }, { ...one, screenshot: 'page.png' }, 'expected.screenshot'],
      ['an unrecognised key in an expected observation', { ...base, steps: [goto, observe] }, { observations: [{ html: '<p>' }] }, 'expected.observations[0].html'],
      ['a goto that is a URL', { ...base, steps: [{ do: 'goto', path: 'http://other.example/' }, observe] }, one, 'input.steps[0].path'],
      ['a goto that carries a host', { ...base, steps: [{ do: 'goto', path: '/', host: 'other.example' }, observe] }, one, 'input.steps[0].host'],
      ['a selector over markup', { ...base, steps: [goto, { do: 'click', target: { selector: '#go' } }, observe] }, one, 'input.steps[1].target'],
      ['a test id', { ...base, steps: [goto, { do: 'observe', target: { testId: 'out' } }] }, one, 'input.steps[1].target'],
      ['a target of two forms', { ...base, steps: [goto, { do: 'observe', target: { text: 'Hello', label: 'Hello' } }] }, one, 'input.steps[1].target'],
      ['a script step', { ...base, steps: [goto, { do: 'evaluate', script: 'document.title' }, observe] }, one, 'input.steps[1].do'],
      ['fewer expected observations than observe steps', { ...base, steps: [goto, observe, observe] }, one, 'expected.observations has 1 entries for 2'],
      ['more expected observations than observe steps', { ...base, steps: [goto, observe] }, { observations: [{ text: 'a' }, { text: 'b' }] }, 'expected.observations has 2 entries for 1'],
      ['an expected observation that names nothing', { ...base, steps: [goto, observe] }, { observations: [{}] }, 'expected.observations[0]'],
      ['no observe step', { ...base, steps: [goto] }, { observations: [] }, 'input.steps'],
    ];
    for (const [what, input, expected, field] of refusals) {
      let message: string | undefined;
      try {
        readBrowserScenario({ id: 'shape', input, expected });
      } catch (error) {
        if (!(error instanceof AdapterRefusal) || error.reason !== 'unrecognised-scenario') throw error;
        message = error.message;
      }
      if (message === undefined) throw new Error(`I5: a browser scenario with ${what} was read`);
      if (!message.includes(field)) throw new Error(`I5: the refusal of ${what} did not name ${field}: ${message}`);
    }

    await withBrowser('conformance-browser-shape-', async ({ provider, spec }) => {
      await withSandbox(provider, spec(), async (h) => {
        const adapter = new BrowserBehavioralAdapter(provider);
        await adapter.run(greets('first', '/'), h);
        let message: string | undefined;
        try {
          await adapter.run(greets('second', '/'), h);
        } catch (error) {
          if (!(error instanceof AdapterRefusal)) throw error;
          message = error.message;
        }
        if (message === undefined) throw new Error('I5: a second browser scenario ran on a handle whose first server still holds it');
        if (!message.includes('second') || !message.includes('fresh sandbox')) throw new Error(`I5: the refusal of a second scenario did not name it: ${message}`);
      });
    });
  },
});

export const BROWSER_NAMED_IN_EVIDENCE: LocalAssertion = runtime({
  id: 'I8.browser-named-in-evidence',
  title:
    "a browser scenario's result names the image's content ID and the browser's name and version, and the content ID is the one the pin resolves to on the engine that ran it",
  run: async () => {
    const { CONTENT_ID } = await import('@olympus-ai/sandbox');
    await withBrowser('conformance-browser-evidence-', async (rig) => {
      const result = await judged(rig, greets('greets', '/'));
      const { browser } = evidence(result);
      if (!CONTENT_ID.test(rig.browserImageId)) throw new Error(`I8 control: the pin resolved to ${rig.browserImageId}, which is not a content ID`);
      if (browser.image !== rig.browserImageId) throw new Error(`I8: the result names image ${browser.image}, and the pin resolves to ${rig.browserImageId}`);
      if (browser.name.trim() === '') throw new Error('I8: the result does not name the browser');
      if (!/^\d+(\.\d+)+$/u.test(browser.version)) throw new Error(`I8: the result names the browser's version as ${JSON.stringify(browser.version)}`);
      // The container was started from that ID: an image is run by its content ID or not at all.
      const { browseRunArgs } = await import('@olympus-ai/sandbox');
      const args = browseRunArgs('browse-x', 'sandbox-x', rig.browserImageId, []);
      if (args[args.length - 3] !== rig.browserImageId) throw new Error(`I8: the browser container is started from ${String(args[args.length - 3])}, not the content ID`);
    });
  },
});

/** R3's assertions, by the invariant each one is registered under. */
export const R3_ASSERTIONS = {
  I2: [BROWSER_VERDICT_JUDGED_OUTSIDE_THE_PRODUCT],
  I3: [BROWSER_OUT_OF_THE_PRODUCTS_REACH],
  I5: [BROWSER_NEVER_LEAVES_LOOPBACK, BROWSER_STEP_THAT_CANNOT_BE_DONE, BROWSER_VISIBLE_AND_HIDDEN_FAIL_CLOSED, BROWSER_UNAVAILABLE_WITHOUT_A_PROVIDER, BROWSER_SCENARIO_SHAPE],
  I8: [BROWSER_NAMED_IN_EVIDENCE],
} as const;
