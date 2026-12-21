#!/usr/bin/env node
/** The entry point of the command line. */
import { languageOf, t } from '../text/index.ts';
import { run } from './run.ts';

// Whoever was reading has enough (`… plan … | head`): nobody is left to write to.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
});

/** As programs on Linux and macOS are told it; elsewhere, and where it is not, as the system has it. */
const { LC_ALL, LC_MESSAGES, LANG } = process.env;
const told = [LC_ALL, LC_MESSAGES, LANG].find(Boolean);
const language = /^(C|POSIX)\b/.test(told ?? 'C')
  ? Intl.DateTimeFormat().resolvedOptions().locale
  : told;

try {
  process.exitCode = await run(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    cwd: process.cwd(),
    live: process.stderr.isTTY,
    language: languageOf([language]),
  });
} catch (error) {
  // Not the input's fault: say so, with what is needed to report it.
  process.stderr.write(
    `vcp: ${t.cli.internal}\n${error instanceof Error ? error.stack : String(error)}\n`,
  );
  process.exitCode = 70;
}
