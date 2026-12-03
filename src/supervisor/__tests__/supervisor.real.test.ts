/**
 * #461, #462 (tools project, real child processes, Linux and windows-latest): the supervisor brings a killed on-site child back on the same event,
 * a stop request ends both processes with the child's exit code 0 and the step log's `end` line, a second supervisor on the same port exits 1,
 * two supervisors started at once leave one (#488), and an on-site process made to throw leaves the error text in `onsite.log`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runSupervisor, type Supervisor } from '../supervisor.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ENTRY = join(root, 'src/onsite/main.ts');
const SUPERVISOR = join(root, 'src/supervisor/supervisor.ts');
const RUNTIME = ['--import', 'tsx'];

const kids: ChildProcess[] = [];
const sups: Supervisor[] = [];
const pids: number[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const s of sups.splice(0)) {
    const stopped = s.stop();
    if (s.childPid !== undefined) pids.push(s.childPid);
    for (const p of pids) kill(p);
    await stopped;
  }
  for (const p of pids.splice(0)) kill(p);
  for (const k of kids.splice(0)) k.kill('SIGKILL');
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function kill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const tmp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};
const freePort = (): Promise<number> =>
  new Promise((res) => {
    const s = createServer();
    s.listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => Promise<T | undefined>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f().catch(() => undefined);
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const eventId = (port: number): Promise<string> =>
  until('/api/events/current', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/events/current`);
    if (!r.ok) return undefined;
    return ((await r.json()) as { event: { eventId: string } }).event.eventId;
  });
const exitOf = (p: ChildProcess): Promise<number | null> =>
  new Promise((res) => {
    if (p.exitCode !== null) res(p.exitCode);
    else p.on('exit', (c) => res(c));
  });

describe('supervisor with real child processes (#461)', () => {
  it('restarts a killed child on the same event, refuses a second instance, and a stop ends the child with 0 and the step log end', async () => {
    const dir = tmp('sup-real-');
    const steps = join(dir, 'steps.jsonl');
    const port = await freePort();
    const exits: number[] = [];
    const sup = runSupervisor(['--port', String(port), '--data-dir', dir, '--no-discovery', '--no-tray', '--step-log', steps], {
      entry: ENTRY,
      execArgv: RUNTIME,
      exit: (c) => {
        exits.push(c);
      },
    });
    sups.push(sup);
    await sup.start();
    const before = await eventId(port);
    const first = sup.childPid!;
    pids.push(first);

    kill(first);
    const second = await until('a restarted child', async () => (sup.childPid !== undefined && sup.childPid !== first ? sup.childPid : undefined));
    pids.push(second);
    await until('/api/discover again', async () => ((await fetch(`http://127.0.0.1:${port}/api/discover`)).ok ? true : undefined));
    expect(await eventId(port)).toBe(before);

    // a second supervisor on the same port, as its own process, exits 1
    const other = spawn(process.execPath, [...RUNTIME, SUPERVISOR, '--port', String(port), '--data-dir', tmp('sup-other-'), '--no-discovery', '--no-tray'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    kids.push(other);
    expect(await exitOf(other)).toBe(1);

    await sup.stop();
    expect(exits).toEqual([0]);
    expect(alive(second)).toBe(false);
    expect(readFileSync(join(dir, 'supervisor.log'), 'utf8')).toMatch(/exit code 0/);
    const last = readFileSync(steps, 'utf8').trim().split('\n').at(-1)!;
    expect(JSON.parse(last)).toHaveProperty('end');
  }, 180_000);

  it.skipIf(process.platform === 'win32')('SIGTERM to the supervisor process stops the child with 0 and the supervisor exits 0', async () => {
    const dir = tmp('sup-sigterm-');
    const steps = join(dir, 'steps.jsonl');
    const port = await freePort();
    const proc = spawn(process.execPath, [...RUNTIME, SUPERVISOR, '--port', String(port), '--data-dir', dir, '--no-discovery', '--no-tray', '--step-log', steps], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    kids.push(proc);
    let out = '';
    proc.stdout!.on('data', (d: Buffer) => {
      out += d.toString();
    });
    const child = await until('the child pid', async () => {
      const m = /start child pid (\d+)/.exec(out);
      return m ? Number(m[1]) : undefined;
    });
    pids.push(child);
    await eventId(port);
    proc.kill('SIGTERM');
    expect(await exitOf(proc)).toBe(0);
    expect(alive(child)).toBe(false);
    expect(readFileSync(join(dir, 'supervisor.log'), 'utf8')).toMatch(/exit code 0/);
    expect(JSON.parse(readFileSync(steps, 'utf8').trim().split('\n').at(-1)!)).toHaveProperty('end');
  }, 180_000);

  it('a supervisor killed hard leaves no orphan: the child stops on the IPC disconnect and the port is free again', async () => {
    const dir = tmp('sup-orphan-');
    const port = await freePort();
    const proc = spawn(process.execPath, [...RUNTIME, SUPERVISOR, '--port', String(port), '--data-dir', dir, '--no-discovery', '--no-tray'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    kids.push(proc);
    let out = '';
    proc.stdout!.on('data', (d: Buffer) => {
      out += d.toString();
    });
    const child = await until('the child pid', async () => {
      const m = /start child pid (\d+)/.exec(out);
      return m ? Number(m[1]) : undefined;
    });
    pids.push(child);
    await eventId(port);
    proc.kill('SIGKILL');
    await exitOf(proc);
    await until('the port to be free', () => new Promise<true | undefined>((res) => {
      const s = createServer();
      s.once('error', () => res(undefined));
      s.listen(port, () => s.close(() => res(true)));
    }), 20_000);
  }, 180_000);

  it('#488: two supervisors started at the same moment on one port and data dir: one serves, the other exits 1 as already running', async () => {
    const dir = tmp('sup-double-');
    const port = await freePort();
    const start = (): { proc: ChildProcess; out: () => string } => {
      const proc = spawn(process.execPath, [...RUNTIME, SUPERVISOR, '--port', String(port), '--data-dir', dir, '--no-discovery', '--no-tray'], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      kids.push(proc);
      let out = '';
      proc.stdout!.on('data', (d: Buffer) => {
        out += d.toString();
        for (const m of out.matchAll(/start child pid (\d+)/g)) if (!pids.includes(Number(m[1]))) pids.push(Number(m[1]));
      });
      proc.stderr!.resume();
      return { proc, out: () => out };
    };
    const both = [start(), start()];
    await until('/api/discover', async () => ((await fetch(`http://127.0.0.1:${port}/api/discover`)).ok ? true : undefined));
    const loser = await until(
      'one supervisor to exit',
      async () => both.find((b) => b.proc.exitCode !== null),
      15_000,
    );
    expect(loser.proc.exitCode).toBe(1);
    expect(loser.out()).toMatch(/already running/);
    const winner = both.find((b) => b !== loser)!;
    expect(winner.proc.exitCode).toBeNull();
    expect((await fetch(`http://127.0.0.1:${port}/api/discover`)).ok).toBe(true);
  }, 180_000);

  for (const [how, code] of [
    ['an uncaught exception', "throw new Error('boom-461 thrown')"],
    ['an unhandled rejection', "Promise.reject(new Error('boom-461 rejected'))"],
  ] as const) {
    it(`the on-site process writes ${how} to onsite.log and exits 1`, async () => {
      const dir = tmp('onsite-crash-');
      const hook = join(tmp('onsite-hook-'), 'throw-after-listening.mjs');
      writeFileSync(
        hook,
        `const w = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  const r = w(chunk, ...rest);
  if (String(chunk).startsWith('listening ')) setImmediate(() => { ${code}; });
  return r;
};
`,
      );
      const proc = spawn(
        process.execPath,
        [...RUNTIME, '--import', pathToFileURL(hook).href, ENTRY, '--port', '0', '--data-dir', dir, '--event-id', 'ev-crash', '--no-discovery'],
        { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      kids.push(proc);
      proc.stdout!.resume();
      proc.stderr!.resume();
      expect(await exitOf(proc)).toBe(1);
      expect(readFileSync(join(dir, 'onsite.log'), 'utf8')).toMatch(/boom-461/);
    }, 120_000);
  }
});
