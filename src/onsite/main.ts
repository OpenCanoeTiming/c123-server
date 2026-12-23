/**
 * Entry of the on-site process (`npm run onsite`): real clock, real filesystem, real TCP source and UDP discovery behind `startOnsite`.
 *
 *   --port <n> --data-dir <dir> [--event-id <id>] [--event-name <s>] --tcp-host <h> [--tcp-port <n>] --xml <path> [--xml-poll-seconds <s>]
 *   [--zone <iana>] [--event-date <YYYY-MM-DD>] [--external-id-scheme <s>] [--step-log <file>] [--no-discovery]
 *   [--live-url <url> --live-key <key>]   (saved at start as the current event's enabled live entry, so the bridge pushes there)
 *   [--clock-rate <n>] [--clock-origin <iso>] [--clock-wait-stdin]   (the process's clock: rate seconds per wall second from origin; default 1 and the
 *   system time; with --clock-wait-stdin it stands at origin until one line is read on stdin)
 *
 * Without `--event-id` the process reopens the event persisted in `<data-dir>/event.json`, or mints and persists one.
 * `--xml` wins over the XML source saved in `<data-dir>/settings.json` for that run and is not saved; without it the saved setting is used, and
 * with none the legacy default: Canoe123's automatic copy on Windows, no file elsewhere.
 * It writes `onsite.log` in the data dir and prints `log <path>`, then `listening <port>` once HTTP accepts connections. SIGTERM and SIGINT stop it gracefully (the step log gets its `end` line) and
 * exit 0, and so does a `{ type: 'stop' }` IPC message from the supervisor. Without `--tcp-host` the TCP host comes from Canoe123's UDP broadcast, unless `--no-discovery`.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { createRealChecksFs, createRealClock, createRealXmlFs, createScaledClock } from '../adapters/real-io.js';
import { createLogFile } from './log-file.js';
import { UdpDiscovery } from '../sources/UdpDiscovery.js';
import { DEFAULT_PORT, startOnsite, type OnsiteDiscovery, type OnsiteOptions } from './index.js';

const FLAGS = new Set([
  '--port',
  '--data-dir',
  '--event-id',
  '--event-name',
  '--tcp-host',
  '--tcp-port',
  '--xml',
  '--xml-poll-seconds',
  '--zone',
  '--event-date',
  '--external-id-scheme',
  '--step-log',
  '--clock-rate',
  '--clock-origin',
  '--live-url',
  '--live-key',
]);
const USAGE =
  'usage: npm run onsite -- --data-dir <dir> [--port <n>] [--event-id <id>] [--event-name <s>] [--tcp-host <h> [--tcp-port <n>]] [--xml <path> [--xml-poll-seconds <s>]] [--zone <iana>] [--event-date <YYYY-MM-DD>] [--external-id-scheme <s>] [--step-log <file>] [--no-discovery] [--live-url <url> --live-key <key>] [--clock-rate <n>] [--clock-origin <iso>] [--clock-wait-stdin]\n';

function fail(message: string): never {
  process.stderr.write(`${message}\n${USAGE}`);
  process.exit(2);
}

const args = new Map<string, string>();
let discover = true;
let waitStdin = false;
for (let k = 2; k < process.argv.length; k++) {
  const flag = process.argv[k] ?? '';
  if (flag === '--no-discovery') {
    discover = false;
    continue;
  }
  if (flag === '--clock-wait-stdin') {
    waitStdin = true;
    continue;
  }
  const value = process.argv[++k];
  if (!FLAGS.has(flag) || value === undefined) fail(`bad argument ${flag}`);
  args.set(flag, value as string);
}
const num = (flag: string): number | undefined => {
  const v = args.get(flag);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) fail(`${flag} is not a number: ${v}`);
  return n;
};
const text = (flag: string): string | undefined => args.get(flag);

const dataDir = text('--data-dir');
if (dataDir === undefined) fail('--data-dir is required');
const tcpHost = text('--tcp-host');
const xmlPath = text('--xml');
const stepLog = text('--step-log');
if (stepLog !== undefined) writeFileSync(stepLog, '');
const liveUrl = text('--live-url');
const liveKey = text('--live-key');
if ((liveUrl === undefined) !== (liveKey === undefined)) fail('--live-url and --live-key go together');
const clockRate = num('--clock-rate') ?? 1;
if (clockRate <= 0) fail('--clock-rate must be above 0');
const clockOriginText = text('--clock-origin');
const clockOrigin = clockOriginText === undefined ? undefined : Date.parse(clockOriginText);
if (clockOrigin !== undefined && !Number.isFinite(clockOrigin))
  fail(`--clock-origin is not an instant: ${clockOriginText ?? ''}`);
const scaled =
  clockRate === 1 && clockOrigin === undefined && !waitStdin
    ? undefined
    : createScaledClock(clockRate, clockOrigin ?? Date.now(), waitStdin);
if (scaled !== undefined && waitStdin) {
  let buf = '';
  const onData = (d: Buffer): void => {
    buf += d.toString();
    if (!buf.includes('\n')) return;
    process.stdin.off('data', onData);
    process.stdin.pause();
    scaled.start();
  };
  process.stdin.on('data', onData);
}

const clock = scaled ?? createRealClock();
const logFile = createLogFile({ dir: dataDir as string, clock });
process.stdout.write(`log ${logFile.path}\n`);
// A crash leaves its text in onsite.log, not only on stderr, before the process exits 1 (the supervisor restarts it).
const crash =
  (what: string) =>
  (e: unknown): void => {
    logFile.write(`${what}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    console.error(e);
    process.exit(1);
  };
process.on('uncaughtException', crash('uncaught exception'));
process.on('unhandledRejection', crash('unhandled rejection'));
const opts: OnsiteOptions = {
  port: num('--port') ?? DEFAULT_PORT,
  clock,
  // The limit on a request to live is a network limit: real time at any replay rate
  ...(scaled !== undefined ? { realClock: createRealClock() } : {}),
  logFile,
  fs: { ...createRealChecksFs(), ...createRealXmlFs() },
  dataDir: dataDir as string,
  persistEvent: true,
  windows: process.platform === 'win32',
  ...(text('--event-id') !== undefined ? { eventId: text('--event-id') as string } : {}),
  ...(text('--event-name') !== undefined ? { eventName: text('--event-name') as string } : {}),
  ...(xmlPath !== undefined
    ? {
        xml: {
          path: xmlPath,
          ...(num('--xml-poll-seconds') !== undefined ? { pollSeconds: num('--xml-poll-seconds') as number } : {}),
        },
      }
    : {}),
  tcp: {
    ...(tcpHost !== undefined ? { host: tcpHost } : {}),
    ...(num('--tcp-port') !== undefined ? { port: num('--tcp-port') as number } : {}),
  },
  discovery:
    discover && tcpHost === undefined
      ? (new UdpDiscovery({ log: (l) => logFile.write(l) }) as unknown as OnsiteDiscovery)
      : null,
  ...(text('--zone') !== undefined ? { zone: text('--zone') as string } : {}),
  ...(text('--event-date') !== undefined ? { eventDate: text('--event-date') as string } : {}),
  ...(text('--external-id-scheme') !== undefined ? { externalIdScheme: text('--external-id-scheme') as string } : {}),
  ...(liveUrl !== undefined && liveKey !== undefined ? { live: { url: liveUrl, apiKey: liveKey } } : {}),
  ...(stepLog !== undefined
    ? {
        stepLog: (line: string): void => {
          appendFileSync(stepLog, `${line}\n`);
        },
      }
    : {}),
};

const handle = await startOnsite(opts).catch((e: unknown) => {
  logFile.write(`start failed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
  throw e;
});
process.stdout.write(`listening ${handle.port}\n`);
let stopping = false;
const stop = (): void => {
  if (stopping) return;
  stopping = true;
  void handle.stop().then(
    () => {
      process.exit(0);
    },
    (e: unknown) => {
      console.error(e);
      process.exit(1);
    },
  );
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
// The supervisor's stop request, over IPC because Windows has no SIGTERM.
process.on('message', (m: unknown) => {
  if (typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'stop') stop();
});
// A supervisor killed hard leaves no orphan holding the port.
process.on('disconnect', stop);
