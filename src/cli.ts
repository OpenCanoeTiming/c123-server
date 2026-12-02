#!/usr/bin/env node
/**
 * The production entry (#464): `npm start`, the `c123-server` bin and the installed launcher start the supervisor (#461) with the on-site
 * process, and the tray (#462) unless `--no-tray`. The command line is mapped in supervisor/args.ts.
 */
import { readFileSync } from 'node:fs';
import { parseCli, USAGE } from './supervisor/args.js';
import { runSupervisor } from './supervisor/supervisor.js';

const cmd = parseCli(process.argv.slice(2));
if (cmd.kind === 'help') {
  process.stdout.write(USAGE);
  process.exit(0);
}
if (cmd.kind === 'version') {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  process.stdout.write(`c123-server v${pkg.version}\n`);
  process.exit(0);
}
if (cmd.kind === 'error') {
  process.stderr.write(`c123-server: ${cmd.message}\n${USAGE}`);
  process.exit(2);
}
for (const flag of cmd.ignored) process.stdout.write(`c123-server: ${flag} is no longer used and is ignored\n`);

const sup = runSupervisor(cmd.argv);
const stop = (): void => {
  void sup.stop();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
void sup.start();
