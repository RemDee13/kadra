#!/usr/bin/env node
import { EXIT_STOPPED, runCli } from './main.ts';

const controller = new AbortController();
process.on('SIGINT', () => {
  // A second Ctrl+C does not wait for the cleanup.
  if (controller.signal.aborted) process.exit(EXIT_STOPPED);
  controller.abort(new Error('Stopped with Ctrl+C'));
});

process.exitCode = await runCli(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
  signal: controller.signal,
});
