#!/usr/bin/env node
import process from 'node:process';

import { runGh } from '../metrics/outcomes.js';
import { installProcessSafetyNet } from './errors.js';
import { run } from './run.js';
import { isInteractive } from './terminal.js';

installProcessSafetyNet(process.stderr);

void run(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  env: process.env,
  cwd: () => process.cwd(),
  isTTY: () => isInteractive(process),
  gh: runGh,
  entryUrl: import.meta.url,
}).then((code) => {
  process.exitCode = code;
});
