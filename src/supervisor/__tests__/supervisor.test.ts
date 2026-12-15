/**
 * #461 (tier 3, fake spawn and clock): the supervisor of the on-site process. It refuses a second instance when `/api/discover` answers,
 * restarts a child that exits unasked after 1 s, 2 s, 5 s, 10 s and then 30 s, resets the delay after a child that stayed up for 60 s,
 * never restarts after a requested stop, asks the child to stop over IPC and kills it after 10 s. Defaults for the data dir and port.
 */
import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createSupervisor, type SupervisedChild, type SupervisorOptions } from '../supervisor.js';
import { childArgs, defaultDataDir, defaultPort } from '../data-dir.js';

class FakeChild extends EventEmitter implements SupervisedChild {
  static next = 100;
  readonly pid = FakeChild.next++;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly sent: unknown[] = [];
  readonly kills: (string | undefined)[] = [];
  send(m: unknown): boolean {
    this.sent.push(m);
    return true;
  }
  kill(signal?: NodeJS.Signals): boolean {
    this.kills.push(signal);
    return true;
  }
  die(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.emit('exit', code, signal);
  }
}

function fakeClock() {
  let now = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number): unknown => {
      timers.set(++id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (t: unknown): void => {
      timers.delete(t as number);
    },
    advance(ms: number): void {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

function rig(probe = false) {
  const clock = fakeClock();
  const kids: FakeChild[] = [];
  const lines: string[] = [];
  const exits: number[] = [];
  const box: { probe: (port: number) => Promise<boolean> } = { probe: async () => probe };
  const opts: SupervisorOptions = {
    port: 27123,
    spawn: () => {
      const k = new FakeChild();
      kids.push(k);
      return k;
    },
    clock,
    probe: (port: number) => box.probe(port),
    log: (l) => {
      lines.push(l);
    },
    exit: (c) => {
      exits.push(c);
    },
  };
  return Object.assign(box, { sup: createSupervisor(opts), clock, kids, lines, exits });
}

const up = async (k: FakeChild): Promise<void> => {
  k.stdout.write('log /x/onsite.log\nlistening 27123\n');
  await flush();
};

describe('supervisor (#461, fake spawn and clock)', () => {
  it('exits 1 without starting a child when /api/discover answers on the port', async () => {
    const r = rig(true);
    await r.sup.start();
    expect(r.kids).toHaveLength(0);
    expect(r.exits).toEqual([1]);
    expect(r.lines.join('\n')).toMatch(/already running/);
  });

  it('#488: a child that exits before it is up while /api/discover answers means another instance won the port: exit 1, no restart', async () => {
    const r = rig();
    let answers = false;
    r.probe = async () => answers;
    await r.sup.start();
    expect(r.kids).toHaveLength(1);
    answers = true;
    r.kids[0]!.die(1);
    await flush();
    r.clock.advance(120_000);
    expect(r.kids).toHaveLength(1);
    expect(r.exits).toEqual([1]);
    expect(r.lines.join('\n')).toMatch(/already running/);
  });

  it('#488: a child that exits before it is up while nothing answers is restarted as before', async () => {
    const r = rig(false);
    await r.sup.start();
    r.kids[0]!.die(1);
    await flush();
    r.clock.advance(1000);
    expect(r.kids).toHaveLength(2);
    expect(r.exits).toEqual([]);
  });

  it('#537: a `listening` line that arrives split across two chunks is still seen', async () => {
    const r = rig(false);
    let ups = 0;
    await r.sup.start();
    r.kids[0]!.stdout.write('log /x/onsite.log\nlisten');
    await flush();
    r.kids[0]!.stdout.write('ing 27123\n');
    await flush();
    ups = r.lines.filter((l) => l.includes('child up on port 27123')).length;
    expect(ups).toBe(1);
  });

  it('starts the child when /api/discover does not answer', async () => {
    const r = rig(false);
    await r.sup.start();
    expect(r.kids).toHaveLength(1);
    expect(r.exits).toEqual([]);
    expect(r.sup.childPid).toBe(r.kids[0]!.pid);
  });

  it('restarts an unasked exit after 1 s, 2 s, 5 s, 10 s, then 30 s, and never gives up', async () => {
    const r = rig();
    await r.sup.start();
    for (const [n, delay] of [1000, 2000, 5000, 10_000, 30_000, 30_000, 30_000].entries()) {
      r.kids[n]!.die(1);
      r.clock.advance(delay - 1);
      expect(r.kids).toHaveLength(n + 1);
      r.clock.advance(1);
      expect(r.kids).toHaveLength(n + 2);
    }
    expect(r.exits).toEqual([]);
  });

  it('a child that stayed up for 60 s resets the delay; one up for less does not', async () => {
    const r = rig();
    await r.sup.start();
    r.kids[0]!.die(1);
    r.clock.advance(1000);
    r.kids[1]!.die(1);
    r.clock.advance(2000);
    // the third child is up 59.999 s: the next delay stays 5 s
    await up(r.kids[2]!);
    r.clock.advance(59_999);
    r.kids[2]!.die(1);
    r.clock.advance(4999);
    expect(r.kids).toHaveLength(3);
    r.clock.advance(1);
    expect(r.kids).toHaveLength(4);
    // the fourth child is up 60 s: the next delay is 1 s again
    await up(r.kids[3]!);
    r.clock.advance(60_000);
    r.kids[3]!.die(null, 'SIGKILL');
    r.clock.advance(999);
    expect(r.kids).toHaveLength(4);
    r.clock.advance(1);
    expect(r.kids).toHaveLength(5);
  });

  it('a stop request asks the child over IPC, does not restart it, and exits with 0 after the child exits 0', async () => {
    const r = rig();
    await r.sup.start();
    await up(r.kids[0]!);
    const stopped = r.sup.stop();
    expect(r.kids[0]!.sent).toEqual([{ type: 'stop' }]);
    expect(r.kids[0]!.kills).toEqual([]);
    r.kids[0]!.die(0);
    await stopped;
    r.clock.advance(120_000);
    expect(r.kids).toHaveLength(1);
    expect(r.exits).toEqual([0]);
  });

  it('kills a child that has not exited 10 s after the stop request', async () => {
    const r = rig();
    await r.sup.start();
    const stopped = r.sup.stop();
    r.clock.advance(9999);
    expect(r.kids[0]!.kills).toEqual([]);
    r.clock.advance(1);
    expect(r.kids[0]!.kills).toEqual(['SIGKILL']);
    r.kids[0]!.die(null, 'SIGKILL');
    await stopped;
    r.clock.advance(120_000);
    expect(r.kids).toHaveLength(1);
    expect(r.exits).toEqual([1]);
  });

  it('a stop request during the restart wait starts no child and exits 0', async () => {
    const r = rig();
    await r.sup.start();
    r.kids[0]!.die(1);
    await r.sup.stop();
    r.clock.advance(120_000);
    expect(r.kids).toHaveLength(1);
    expect(r.exits).toEqual([0]);
  });

  it('logs the start, the exit code or signal, each restart with its delay, and the last lines of the child stderr', async () => {
    const r = rig();
    await r.sup.start();
    r.kids[0]!.stderr.write('first line\nError: boom\n    at main.ts:1\n');
    await flush();
    r.kids[0]!.die(1);
    r.clock.advance(1000);
    r.kids[1]!.die(null, 'SIGKILL');
    const log = r.lines.join('\n');
    expect(log).toMatch(new RegExp(`start child pid ${r.kids[0]!.pid}`));
    expect(log).toMatch(/exit code 1/);
    expect(log).toMatch(/Error: boom/);
    expect(log).toMatch(/at main\.ts:1/);
    expect(log).toMatch(/restart in 1 s/);
    expect(log).toMatch(/exit signal SIGKILL/);
    expect(log).toMatch(/restart in 2 s/);
  });
});

describe('supervisor defaults (#461)', () => {
  it('the data dir is %APPDATA%\\c123-server\\onsite on Windows, beside the legacy settings', () => {
    expect(defaultDataDir({ platform: 'win32', env: { APPDATA: 'C:\\Users\\op\\AppData\\Roaming' }, home: 'C:\\Users\\op' })).toBe(
      'C:\\Users\\op\\AppData\\Roaming\\c123-server\\onsite',
    );
  });

  it('the data dir is ~/.c123-server/onsite elsewhere', () => {
    expect(defaultDataDir({ platform: 'linux', env: {}, home: '/home/op' })).toBe('/home/op/.c123-server/onsite');
    expect(defaultDataDir({ platform: 'darwin', env: {}, home: '/Users/op' })).toBe('/Users/op/.c123-server/onsite');
  });

  it('the port is 27123, or C123_SERVER_PORT, or PORT', () => {
    expect(defaultPort({})).toBe(27123);
    expect(defaultPort({ PORT: '8080' })).toBe(8080);
    expect(defaultPort({ C123_SERVER_PORT: '9090', PORT: '8080' })).toBe(9090);
    expect(defaultPort({ C123_SERVER_PORT: 'x' })).toBe(27123);
  });

  it('adds the data dir and port when the flags do not say otherwise, and passes the flags through', () => {
    const where = { platform: 'linux', env: { PORT: '8080' }, home: '/home/op' };
    expect(childArgs(['--no-discovery'], where)).toEqual({
      args: ['--no-discovery', '--data-dir', '/home/op/.c123-server/onsite', '--port', '8080'],
      dataDir: '/home/op/.c123-server/onsite',
      port: 8080,
    });
    expect(childArgs(['--port', '4000', '--data-dir', '/d', '--tcp-host', 'h'], where)).toEqual({
      args: ['--port', '4000', '--data-dir', '/d', '--tcp-host', 'h'],
      dataDir: '/d',
      port: 4000,
    });
  });
});
