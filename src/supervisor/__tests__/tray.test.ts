/**
 * #462 (tier 3, fake tray, notifier, fetch and clock): the tray and notifications driven by the supervisor. Status from `/api/sources`
 * every 4 s (`reconnecting` is not green), red while the child is down and cleared by the next `listening`, one notification per change,
 * a client going offline, XML mismatch and its end, "Server restarted" after a crash, a throwing tray or notifier changes nothing,
 * `--no-tray` polls nothing, a failing mismatch route (404 before #460) is "no change". Contract text: issue #462, choices 8 and 9 of #452.
 */
import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createSupervisor, exitClosingTray, type SupervisedChild } from '../supervisor.js';
import { createTrayDriver, openTray, POLL_MS, type FetchLike } from '../tray.js';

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
    async advance(ms: number): Promise<void> {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await flush();
      }
      now = end;
    },
  };
}
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

interface Answers {
  tcp?: string;
  clients?: { ip: string; label: string | null; online: boolean }[];
  mismatch?: unknown;
  fail?: Set<string>;
}
function rig(opts: { trayThrows?: boolean; notifyThrows?: boolean } = {}) {
  const clock = fakeClock();
  const a: Answers = { tcp: 'reconnecting', clients: [], mismatch: { detected: false }, fail: new Set() };
  const urls: string[] = [];
  const statuses: [string, string][] = [];
  const notes: { title: string; message: string }[] = [];
  const logs: string[] = [];
  const fetch: FetchLike = async (url) => {
    urls.push(url);
    const path = new URL(url).pathname;
    if (a.fail?.has(path)) return { ok: false, json: async () => ({ error: 'nope' }) };
    const body =
      path === '/api/sources'
        ? { tcp: { state: a.tcp }, xml: { state: 'not-configured' } }
        : path === '/api/clients'
          ? { clients: a.clients }
          : a.mismatch;
    return { ok: true, json: async () => body };
  };
  const driver = createTrayDriver({
    port: 27123,
    tray: {
      setStatus: (s, m) => {
        statuses.push([s, m]);
        if (opts.trayThrows) throw new Error('tray broke');
      },
    },
    notifier: {
      notify: (n) => {
        notes.push({ title: n.title, message: n.message });
        if (opts.notifyThrows) throw new Error('toast broke');
      },
    },
    fetch,
    clock,
    log: (l) => logs.push(l),
  });
  return { a, clock, driver, urls, statuses, notes, logs, last: () => statuses.at(-1) };
}

describe('tray driver (#462)', () => {
  it('shows green only for tcp.state connected; reconnecting is yellow', async () => {
    const r = rig();
    r.driver.up(false);
    await flush();
    expect(r.last()).toEqual(['warning', 'Disconnected from C123']);
    r.a.tcp = 'connected';
    await r.clock.advance(POLL_MS);
    expect(r.last()).toEqual(['ok', 'Connected to C123']);
    r.a.tcp = 'reconnecting';
    await r.clock.advance(POLL_MS);
    expect(r.last()).toEqual(['warning', 'Disconnected from C123']);
  });

  it('a process without a TCP source (not-configured) is a quiet green, never "Disconnected", and sends no notification', async () => {
    // A missing source must not nag the operator (CONTRACTS §2.8): an XML-only process is running as configured.
    const r = rig();
    r.a.tcp = 'not-configured';
    r.driver.up(false);
    await flush();
    await r.clock.advance(POLL_MS);
    expect(r.last()).toEqual(['ok', 'No C123 TCP source configured']);
    expect(r.notes).toEqual([]);
  });

  it('asks the three routes every 4 s and stops asking once stopped', async () => {
    const r = rig();
    r.driver.up(false);
    await flush();
    expect(r.urls.map((u) => new URL(u).pathname).sort()).toEqual(['/api/admin/xml-mismatch', '/api/clients', '/api/sources']);
    await r.clock.advance(POLL_MS - 1);
    expect(r.urls).toHaveLength(3);
    await r.clock.advance(1);
    expect(r.urls).toHaveLength(6);
    r.driver.stop();
    await r.clock.advance(5 * POLL_MS);
    expect(r.urls).toHaveLength(6);
  });

  it('turns red while the child is down, polls nothing then, and the next listening clears it', async () => {
    const r = rig();
    r.a.tcp = 'connected';
    r.driver.up(false);
    await flush();
    r.driver.down();
    expect(r.last()).toEqual(['error', 'Server restarting']);
    const n = r.urls.length;
    await r.clock.advance(3 * POLL_MS);
    expect(r.urls).toHaveLength(n);
    expect(r.last()?.[0]).toBe('error');
    r.driver.up(true);
    await flush();
    expect(r.last()).toEqual(['ok', 'Connected to C123']);
  });

  it('notifies once per change, not on every poll', async () => {
    const r = rig();
    r.driver.up(false);
    await flush();
    expect(r.notes).toEqual([]);
    r.a.tcp = 'connected';
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    expect(r.notes.map((n) => n.message)).toEqual(['Connected to C123']);
    r.a.tcp = 'reconnecting';
    await r.clock.advance(3 * POLL_MS);
    expect(r.notes.map((n) => n.message)).toEqual(['Connected to C123', 'Disconnected from C123']);
  });

  it('notifies when a client goes from online to offline, once, and not for a client first seen offline', async () => {
    const r = rig();
    r.a.clients = [
      { ip: '10.0.0.5', label: 'Cíl', online: true },
      { ip: '10.0.0.6', label: null, online: false },
    ];
    r.driver.up(false);
    await flush();
    expect(r.notes).toEqual([]);
    r.a.clients = [
      { ip: '10.0.0.5', label: 'Cíl', online: false },
      { ip: '10.0.0.6', label: null, online: false },
    ];
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    expect(r.notes).toEqual([{ title: 'C123 Server', message: 'Client disconnected: Cíl' }]);
  });

  it('notifies an XML mismatch with the route text and its end, once each', async () => {
    const r = rig();
    r.driver.up(false);
    await flush();
    r.a.mismatch = { detected: true, detectedAt: '2026-12-02T10:00:00Z', unmatchedRaceIds: ['R1'], message: 'Race R1 is not in the XML' };
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    r.a.mismatch = { detected: false };
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    expect(r.notes).toEqual([
      { title: 'C123 Server — XML', message: 'Race R1 is not in the XML' },
      { title: 'C123 Server — XML', message: 'XML mismatch resolved' },
    ]);
  });

  it('treats a failing mismatch route (404 before #460) as no change and keeps polling the others', async () => {
    const r = rig();
    r.a.fail = new Set(['/api/admin/xml-mismatch']);
    r.driver.up(false);
    await flush();
    r.a.tcp = 'connected';
    await r.clock.advance(POLL_MS);
    expect(r.last()).toEqual(['ok', 'Connected to C123']);
    expect(r.notes.map((n) => n.message)).toEqual(['Connected to C123']);
  });

  it('a failing sources answer changes nothing', async () => {
    const r = rig();
    r.a.tcp = 'connected';
    r.driver.up(false);
    await flush();
    r.a.fail = new Set(['/api/sources']);
    await r.clock.advance(POLL_MS);
    expect(r.last()).toEqual(['ok', 'Connected to C123']);
  });

  it('says "Server restarted" when the child came back after a crash, and a new child connecting is announced again', async () => {
    const r = rig();
    r.a.tcp = 'connected';
    r.driver.up(false);
    await flush();
    r.driver.down();
    r.driver.up(true);
    await flush();
    expect(r.notes.map((n) => n.message)).toEqual(['Connected to C123', 'Server restarted', 'Connected to C123']);
  });

  it('a throwing tray or notifier does not stop the polling', async () => {
    const r = rig({ trayThrows: true, notifyThrows: true });
    r.driver.up(true);
    await flush();
    r.a.tcp = 'connected';
    r.a.mismatch = { detected: true, message: 'm' };
    await r.clock.advance(POLL_MS);
    await r.clock.advance(POLL_MS);
    expect(r.urls.length).toBeGreaterThanOrEqual(9);
    expect(r.notes.map((n) => n.message)).toContain('m');
    expect(r.logs.join('\n')).toMatch(/tray failed: tray broke/);
    r.driver.down();
  });
});

describe('openTray (#462)', () => {
  it('--no-tray builds nothing and polls nothing', async () => {
    const clock = fakeClock();
    let built = 0;
    let asked = 0;
    const d = await openTray({
      port: 1,
      noTray: true,
      clock,
      log: () => {},
      onQuit: () => {},
      fetch: async () => {
        asked++;
        return { ok: true, json: async () => ({}) };
      },
      make: async () => {
        built++;
        throw new Error('must not be called');
      },
    });
    await clock.advance(60_000);
    expect(d).toBeUndefined();
    expect(built).toBe(0);
    expect(asked).toBe(0);
  });

  it('the builder is given the supervisor log (#558)', async () => {
    const lines: string[] = [];
    let given: ((l: string) => void) | undefined;
    await openTray({
      port: 1,
      noTray: false,
      clock: fakeClock(),
      log: (l) => lines.push(l),
      onQuit: () => {},
      fetch: async () => ({ ok: false, json: async () => ({}) }),
      make: async (_q, _p, log) => {
        given = log;
        return { tray: { setStatus: () => {}, start: async () => true, stop: () => {} }, notifier: { notify: () => {} } };
      },
    });
    given?.('tray says hello');
    expect(lines).toEqual(['tray says hello']);
  });

  it('a tray that cannot be built leaves the supervisor without one', async () => {
    const lines: string[] = [];
    const d = await openTray({
      port: 1,
      noTray: false,
      clock: fakeClock(),
      log: (l) => lines.push(l),
      onQuit: () => {},
      make: async () => {
        throw new Error('no desktop');
      },
    });
    expect(d).toBeUndefined();
    expect(lines.join('\n')).toMatch(/no desktop/);
  });

  it('a tray whose start rejects still serves the driver', async () => {
    const d = await openTray({
      port: 1,
      noTray: false,
      clock: fakeClock(),
      log: () => {},
      onQuit: () => {},
      fetch: async () => ({ ok: false, json: async () => ({}) }),
      make: async () => ({
        tray: {
          setStatus: () => {},
          start: async () => {
            throw new Error('no desktop');
          },
          stop: () => {
            throw new Error('stop broke');
          },
        },
        notifier: { notify: () => {} },
      }),
    });
    expect(d).toBeDefined();
    expect(() => d?.close()).not.toThrow();
  });
});

class FakeChild extends EventEmitter implements SupervisedChild {
  static next = 500;
  readonly pid = FakeChild.next++;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  send(): boolean {
    return true;
  }
  kill(): boolean {
    return true;
  }
}

describe('supervisor hooks for the tray (#462)', () => {
  const build = (hooks: { onUp?: (restarted: boolean) => void; onDown?: () => void }) => {
    const clock = fakeClock();
    const kids: FakeChild[] = [];
    const sup = createSupervisor({
      port: 27123,
      spawn: () => {
        const k = new FakeChild();
        kids.push(k);
        return k;
      },
      clock,
      probe: async () => false,
      log: () => {},
      exit: () => {},
      ...hooks,
    });
    return { sup, clock, kids };
  };
  const listen = async (k: FakeChild): Promise<void> => {
    k.stdout.write('listening 27123\n');
    await flush();
  };

  it('reports up, then down on an unasked exit, then up with restarted true', async () => {
    const ev: string[] = [];
    const r = build({ onUp: (x) => ev.push(`up ${x}`), onDown: () => ev.push('down') });
    await r.sup.start();
    await listen(r.kids[0]!);
    await listen(r.kids[0]!); // a second `listening` line from the same child is not a second up
    r.kids[0]!.emit('exit', 1, null);
    await r.clock.advance(1000);
    await listen(r.kids[1]!);
    expect(ev).toEqual(['up false', 'down', 'up true']);
  });

  it('a stop is not a crash: no down, and a throwing hook does not stop the supervisor', async () => {
    const ev: string[] = [];
    const r = build({
      onUp: () => {
        throw new Error('hook broke');
      },
      onDown: () => ev.push('down'),
    });
    await r.sup.start();
    await listen(r.kids[0]!);
    const stopped = r.sup.stop();
    r.kids[0]!.emit('exit', 0, null);
    await stopped;
    expect(ev).toEqual([]);
  });
});

describe('exitClosingTray (#462 review of PR #478: Quit removes the tray icon, as the legacy shutdown did)', () => {
  it('closes the opened tray before the process exits, synchronously', async () => {
    const ev: string[] = [];
    const exit = exitClosingTray(Promise.resolve({ close: () => ev.push('close') }), (c) => ev.push(`exit ${c}`));
    await flush();
    exit(0);
    expect(ev).toEqual(['close', 'exit 0']);
  });

  it('exits without a tray (--no-tray, or not opened yet), and a throwing close does not prevent the exit', async () => {
    const ev: string[] = [];
    exitClosingTray(Promise.resolve(undefined), (c) => ev.push(`exit ${c}`))(1);
    const throwing = exitClosingTray(
      Promise.resolve({
        close: () => {
          throw new Error('tray gone');
        },
      }),
      (c) => ev.push(`exit ${c}`),
    );
    await flush();
    throwing(0);
    expect(ev).toEqual(['exit 1', 'exit 0']);
  });
});
