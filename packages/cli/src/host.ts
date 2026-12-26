/**
 * `olympus-ai init` and `olympus-ai host` start the install's own
 * `factory-host` as a process of its own, with the arguments given, and
 * return its exit code (R133). They are a way to start it and hold none of
 * it: nothing of the API is imported here or anywhere in the CLI (I9).
 *
 * The program is found without a shell, the same way on every system: the
 * API package's manifest is resolved from this module, and the file its
 * `bin` names is run by this Node. In the workspace that manifest names
 * `src/host/main.ts`; in the published package the API is carried under
 * `dist/node_modules`, beside this module, and its packed manifest names
 * `dist/host/main.js`. No `.cmd` shim and no `PATH` lookup is involved, so a
 * `factory-host` elsewhere on the machine is never the one started.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The host's command name, as the API package's manifest names it. */
const HOST_COMMAND = 'factory-host';

/** The file the install's own host program is, or a reason it cannot be found. */
export function hostProgram(): { readonly ok: true; readonly file: string } | { readonly ok: false; readonly reason: string } {
  let manifestFile: string;
  try {
    manifestFile = fileURLToPath(import.meta.resolve('@olympus-ai/api/package.json'));
  } catch {
    return { ok: false, reason: `this install holds no ${HOST_COMMAND}: the runtime package beside this command could not be found` };
  }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { bin?: Record<string, unknown> };
  const bin = manifest.bin?.[HOST_COMMAND];
  if (typeof bin !== 'string' || bin === '') return { ok: false, reason: `the runtime package beside this command names no ${HOST_COMMAND} program` };
  return { ok: true, file: resolve(dirname(manifestFile), bin) };
}

/**
 * Runs the host program with `args`, its standard streams this process's own,
 * and resolves with its exit code. A stop this process is sent is passed on,
 * so the host is never left running behind the command that started it.
 */
export function startHost(args: readonly string[]): Promise<number> {
  const program = hostProgram();
  if (!program.ok) {
    process.stderr.write(`${program.reason}\n`);
    return Promise.resolve(2);
  }
  return new Promise((resolveCode) => {
    const child = spawn(process.execPath, [program.file, ...args], { stdio: 'inherit', shell: false });
    const pass = (signal: NodeJS.Signals): void => { child.kill(signal); };
    process.on('SIGTERM', pass);
    process.on('SIGINT', pass);
    const done = (code: number): void => {
      process.off('SIGTERM', pass);
      process.off('SIGINT', pass);
      resolveCode(code);
    };
    child.on('error', (error) => {
      process.stderr.write(`${HOST_COMMAND} could not be started: ${error.message}\n`);
      done(2);
    });
    // A host ended by a signal has no exit code of its own; it did not finish, so the command did not either.
    child.on('exit', (code) => { done(code ?? 1); });
  });
}
