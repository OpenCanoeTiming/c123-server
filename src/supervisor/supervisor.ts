/**
 * Supervisor of the on-site process (#461): runs the on-site entry as a child with the same runtime, restarts it when it exits unasked,
 * stops it cleanly, and refuses a second instance.
 *
 *   node dist/supervisor/supervisor.js [on-site flags]   (flags pass through; `--data-dir` and `--port` get defaults, see data-dir.ts)
 *
 * - The child is up when it prints `listening <port>`.
 * - An unasked exit is restarted after 1 s, 2 s, 5 s, 10 s, then every 30 s, never giving up; a child that stayed up 60 s resets the delay.
 * - A stop request (SIGINT or SIGTERM, or `stop()`) sends the child `{ type: 'stop' }` over IPC (Windows has no SIGTERM), waits 10 s for
 *   it to exit, then kills it. The supervisor exits 0 when the child exited 0, else 1.
 * - Before the first child, `http://localhost:<port>/api/discover` is asked; an answer means a server is running: exit 1. So is it after a
 *   child that exited before `listening` (#488): two supervisors started at once both pass the first ask, and the one whose child lost the
 *   port exits 1 with the same message instead of restarting a child that cannot bind.
 * - The tray and notifications (tray.ts, #462) are driven from the child's up and down; `--no-tray` starts neither. Quit before the first
 *   `listening` is not held back: the stop request is lost until the child registers its listener, so it ends on the 10 s kill.
 * - `supervisor.log` in the data dir, rotated like `onsite.log`: start, child exits, restarts and their delays, the child's last stderr lines.
 */
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRealClock } from '../adapters/real-io.js';
import type { Clock } from '../ingest/index.js';
import { createLogFile } from '../onsite/log-file.js';
import { childArgs } from './data-dir.js';
import { openTray } from './tray.js';

export const RESTART_DELAYS_MS = [1000, 2000, 5000, 10_000, 30_000];
export const STABLE_MS = 60_000;
export const STOP_GRACE_MS = 10_000;
export const LOG_NAME = 'supervisor.log';
const STDERR_TAIL = 20;

export interface SupervisedChild {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  on(event: 'error', listener: (e: Error) => void): unknown;
  send(message: unknown): boolean;
  kill(signal?: NodeJS.Signals): boolean;
}

export interface SupervisorOptions {
  port: number;
  spawn: () => SupervisedChild;
  clock: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout'>;
  /** True when something answers `/api/discover` on the port. */
  probe: (port: number) => Promise<boolean>;
  log: (line: string) => void;
  exit: (code: number) => void;
  /** #462: the child printed `listening`; `restarted` when an earlier child exited unasked. A throwing hook is logged and ignored. */
  onUp?: (restarted: boolean) => void;
  /** #462: the child exited unasked and will be restarted. */
  onDown?: () => void;
}

export interface Supervisor {
  readonly childPid: number | undefined;
  start(): Promise<void>;
  /** Resolves once the child is gone and `exit` was called. */
  stop(): Promise<void>;
}

export function createSupervisor(o: SupervisorOptions): Supervisor {
  const { clock, log } = o;
  let child: SupervisedChild | undefined;
  let upAt: number | undefined;
  let attempt = 0;
  let restartTimer: unknown;
  let killTimer: unknown;
  let stopping: Promise<void> | undefined;
  let stopped = (): void => {};
  let crashed = false;
  const hook = (what: string, f: (() => void) | undefined): void => {
    try {
      f?.();
    } catch (e) {
      log(`${what} hook failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const launch = (): void => {
    const c = o.spawn();
    child = c;
    upAt = undefined;
    let tail: string[] = [];
    let partial = '';
    let outPartial = '';
    log(`start child pid ${String(c.pid)}`);
    c.stdout?.on('data', (d: Buffer) => {
      const lines = (outPartial + d.toString()).split(/\r?\n/);
      outPartial = lines.pop() ?? '';
      for (const line of lines) {
        const m = /listening (\d+)/.exec(line);
        if (m !== null && upAt === undefined) {
          upAt = clock.now();
          log(`child up on port ${m[1] ?? ''}`);
          const restarted = crashed;
          hook('up', () => o.onUp?.(restarted));
        }
      }
    });
    c.stderr?.on('data', (d: Buffer) => {
      const lines = (partial + d.toString()).split(/\r?\n/);
      partial = lines.pop() ?? '';
      tail = [...tail, ...lines.filter((l) => l !== '')].slice(-STDERR_TAIL);
    });
    c.on('error', (e) => {
      log(`child error: ${e.message}`);
    });
    c.on('exit', (code, signal) => {
      if (child !== c) return;
      child = undefined;
      log(code !== null ? `child exit code ${code}` : `child exit signal ${String(signal)}`);
      for (const l of partial === '' ? tail : [...tail, partial].slice(-STDERR_TAIL)) log(`child stderr: ${l}`);
      if (stopping !== undefined) {
        clock.clearTimeout(killTimer);
        o.exit(code === 0 ? 0 : 1);
        stopped();
        return;
      }
      // #488: a child that never came up while the port answers lost the port to another instance started at the same moment
      if (upAt === undefined)
        void o.probe(o.port).then((answers) => {
          if (!answers || stopping !== undefined || child !== undefined) return;
          clock.clearTimeout(restartTimer);
          restartTimer = undefined;
          log(`a server already answers /api/discover on port ${o.port}: already running, exiting`);
          stopping = Promise.resolve();
          o.exit(1);
        });
      crashed = true;
      hook('down', o.onDown);
      if (upAt !== undefined && clock.now() - upAt >= STABLE_MS) attempt = 0;
      const delay = RESTART_DELAYS_MS[Math.min(attempt, RESTART_DELAYS_MS.length - 1)] as number;
      attempt++;
      log(`restart in ${delay / 1000} s`);
      restartTimer = clock.setTimeout(() => {
        restartTimer = undefined;
        launch();
      }, delay);
    });
  };

  return {
    get childPid() {
      return child?.pid;
    },
    async start() {
      log(`start port ${o.port}`);
      if (await o.probe(o.port)) {
        log(`a server already answers /api/discover on port ${o.port}: already running, exiting`);
        o.exit(1);
        return;
      }
      if (stopping === undefined) launch();
    },
    stop() {
      if (stopping !== undefined) return stopping;
      if (restartTimer !== undefined) clock.clearTimeout(restartTimer);
      const c = child;
      if (c === undefined) {
        log('stop');
        stopping = Promise.resolve();
        o.exit(0);
        return stopping;
      }
      log('stop requested');
      stopping = new Promise<void>((resolve) => {
        stopped = resolve;
      });
      try {
        c.send({ type: 'stop' });
      } catch (e) {
        log(`stop message failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      killTimer = clock.setTimeout(() => {
        log(`child still running ${STOP_GRACE_MS / 1000} s after the stop request: kill`);
        c.kill('SIGKILL');
      }, STOP_GRACE_MS);
      return stopping;
    },
  };
}

/**
 * The exit of the supervisor: closes the tray first, synchronously, so Quit removes the icon as the legacy shutdown did
 * (a `then` after `process.exit` never runs). A tray not opened yet, or a failing close, never prevents the exit.
 */
export function exitClosingTray(
  tray: Promise<{ close(): void } | undefined>,
  exit: (code: number) => void,
): (code: number) => void {
  let opened: { close(): void } | undefined;
  void tray.then((t) => {
    opened = t;
  });
  return (code) => {
    try {
      opened?.close();
    } catch {
      // the tray is best effort; the exit is not
    }
    exit(code);
  };
}

const self = fileURLToPath(import.meta.url);
/** The on-site entry beside this file: `src/onsite/main.ts` under tsx, `dist/onsite/main.js` when built. */
const DEFAULT_ENTRY = fileURLToPath(new URL(`../onsite/main${extname(self)}`, import.meta.url));

/** The real wiring: system clock, real child process, `supervisor.log` in the data dir. Does not start. */
export function runSupervisor(
  argv: string[],
  o: { entry?: string; execArgv?: string[]; exit?: (code: number) => void } = {},
): Supervisor {
  const noTray = argv.includes('--no-tray');
  const { args, dataDir, port } = childArgs(
    argv.filter((a) => a !== '--no-tray'),
    { platform: process.platform, env: process.env, home: homedir() },
  );
  const clock = createRealClock();
  const file = createLogFile({ dir: dataDir, clock, name: LOG_NAME });
  const entry = o.entry ?? DEFAULT_ENTRY;
  const execArgv = o.execArgv ?? process.execArgv;
  const line = (l: string): void => {
    file.write(l);
    process.stdout.write(`supervisor: ${l}\n`);
  };
  // #462: the tray and notifications live here, so they survive a restart of the child; `--no-tray` starts neither.
  const tray = openTray({ port, noTray, clock, log: line, onQuit: () => void sup.stop() });
  const sup = createSupervisor({
    port,
    clock,
    spawn: () => {
      const c = spawn(process.execPath, [...execArgv, entry, ...args], {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      });
      c.stdout?.on('data', (d: Buffer) => process.stdout.write(d));
      c.stderr?.on('data', (d: Buffer) => process.stderr.write(d));
      return c;
    },
    probe: async (p) => {
      try {
        await fetch(`http://localhost:${p}/api/discover`, { signal: AbortSignal.timeout(2000) });
        return true;
      } catch {
        return false;
      }
    },
    log: line,
    exit: exitClosingTray(tray, o.exit ?? ((c) => process.exit(c))),
    onUp: (restarted) => void tray.then((t) => t?.up(restarted)),
    onDown: () => void tray.then((t) => t?.down()),
  });
  return sup;
}

const isMain = (): boolean => {
  try {
    return process.argv[1] !== undefined && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
};

if (isMain()) {
  const sup = runSupervisor(process.argv.slice(2));
  const stop = (): void => {
    void sup.stop();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  void sup.start();
}
