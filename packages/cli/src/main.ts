#!/usr/bin/env node
/**
 * The `olympus-ai` executable: the terminal half of the CLI. Everything it does
 * is `runCli` over the process's argv, environment, and streams; the runtime
 * it talks to is wherever `--url` points (I9). `init` and `host` start the
 * install's own host program as a process of its own (R133, `host.ts`).
 */
import { homedir } from 'node:os';
import { runCli } from './cli.js';
import { startHost } from './host.js';

process.exitCode = await runCli(process.argv.slice(2), {
  env: process.env,
  fetch: globalThis.fetch,
  out: (line) => { process.stdout.write(`${line}\n`); },
  err: (line) => { process.stderr.write(`${line}\n`); },
  home: homedir(),
  host: startHost,
});
