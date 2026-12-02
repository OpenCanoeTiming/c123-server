/**
 * The command line of the production entry (#464): `npm start`, the `c123-server` bin and the installed launcher. The legacy flags keep
 * working and are mapped to the supervisor's flags, which pass through to the on-site entry (`--no-tray` stays with the supervisor):
 *
 *   --host <ip>        -> --tcp-host <ip>   (the on-site process then does not listen for discovery)
 *   --port <n>         -> --tcp-port <n>
 *   --server-port <n>  -> --port <n>
 *   --xml <path>       -> --xml <path>      (wins over the saved XML setting for this run, #457)
 *   --no-discovery, --no-tray, --data-dir <dir>  unchanged
 *   -- <flags>         handed to the on-site entry untouched
 *   --debug, -d, --no-autodetect   accepted and ignored (an old shortcut still starts)
 *
 * The port environment variables and the default data dir are the supervisor's (data-dir.ts, #461).
 */
export type CliCommand =
  | { kind: 'run'; argv: string[]; ignored: string[] }
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'error'; message: string };

const VALUED: Record<string, string> = {
  '--host': '--tcp-host',
  '--port': '--tcp-port',
  '--server-port': '--port',
  '--xml': '--xml',
  '--data-dir': '--data-dir',
};
const SWITCHES = new Set(['--no-discovery', '--no-tray']);
const IGNORED = new Set(['--debug', '-d', '--no-autodetect']);

export const USAGE = `Usage: c123-server [options] [-- <on-site flags>]

Options:
  --host <ip>         C123 host IP (turns discovery off)
  --port <port>       C123 TCP port (default: 27333)
  --server-port <p>   HTTP + WebSocket port (default: 27123)
  --xml <path>        XML results file for this run (wins over the saved setting)
  --data-dir <dir>    Data directory (default: %APPDATA%\\c123-server\\onsite, ~/.c123-server/onsite)
  --no-discovery      Do not listen for the C123 UDP broadcast
  --no-tray           No tray icon and no notifications
  -h, --help          Show this help
  -v, --version       Show the version
  -- <flags>          Hand the following flags to the on-site process untouched

Environment variables:
  C123_SERVER_PORT    HTTP port (overridden by --server-port)
  PORT                Fallback for the HTTP port
`;

export function parseCli(argv: string[]): CliCommand {
  const out: string[] = [];
  const ignored: string[] = [];
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k] as string;
    if (a === '--') {
      out.push(...argv.slice(k + 1));
      break;
    }
    if (a === '-h' || a === '--help') return { kind: 'help' };
    if (a === '-v' || a === '--version') return { kind: 'version' };
    if (IGNORED.has(a)) {
      ignored.push(a);
      continue;
    }
    if (SWITCHES.has(a)) {
      out.push(a);
      continue;
    }
    const to = VALUED[a];
    if (to === undefined) return { kind: 'error', message: `unknown option ${a}` };
    const value = argv[++k];
    if (value === undefined) return { kind: 'error', message: `${a} needs a value` };
    out.push(to, value);
  }
  return { kind: 'run', argv: out, ignored };
}
