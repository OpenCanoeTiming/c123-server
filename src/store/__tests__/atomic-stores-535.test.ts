/**
 * #535: every durable store writes through the one atomic-write module (CONTRACTS §2.10), and the small helpers are defined once.
 * A store that writes around the module (its own temporary file and rename) never calls the spy on `writeAtomic`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../atomic.js', async (importOriginal) => {
  const m = await importOriginal<typeof import('../atomic.js')>();
  return { ...m, writeAtomic: vi.fn(m.writeAtomic) };
});

import { writeAtomic } from '../atomic.js';
import { openChecksStore } from '../checks.js';
import { openWritesStore } from '../../onsite/writes-store.js';
import { openSettings } from '../../onsite/settings.js';
import { openSeq } from '../../onsite/seq.js';
import { writeEventFile } from '../../onsite/event-state.js';
import { boot, disposeAll, put, DATA_DIR, fakeOnsiteFs } from '../../onsite/__tests__/onsite-harness.js';
import { ODP } from '../../onsite/__tests__/datasets.js';
import { fakeChecksFs, fakeClock, DIR } from './checks-harness.js';

afterEach(disposeAll);
const spy = vi.mocked(writeAtomic);
const targets = (): string[] => spy.mock.calls.map((c) => c[1]);

describe('#535: each store writes through writeAtomic', () => {
  it('the checks store', async () => {
    spy.mockClear();
    const f = fakeChecksFs();
    const s = await openChecksStore({ fs: f.fs, dir: DIR, eventId: 'E1', clock: fakeClock() });
    await s.putCheck({ attemptId: 'A', run: 1, gate: 1, valueAtCheck: 0 });
    expect(targets()).toEqual([`${DIR}/checks-E1.json`]);
    expect(spy.mock.calls[0]![0]).toBe(f.fs);
  });

  it('the writes store', async () => {
    spy.mockClear();
    const f = fakeChecksFs();
    const s = await openWritesStore({ fs: f.fs, dir: DIR, eventId: 'E1', clock: fakeClock() });
    await s.put([{ writeId: 'w1', status: 'pending' }]);
    expect(targets()).toEqual([`${DIR}/writes-E1.json`]);
  });

  it('the settings store', async () => {
    spy.mockClear();
    const f = fakeChecksFs();
    const s = await openSettings({ fs: f.fs, dir: DIR, windows: false, setAside: () => Promise.resolve() });
    await s.saveXml({ mode: 'manual', path: null });
    expect(targets()).toEqual([`${DIR}/settings.json`]);
  });

  it('the seq high-water mark', async () => {
    spy.mockClear();
    const f = fakeChecksFs();
    await openSeq(f.fs, DIR);
    expect(targets()).toEqual([`${DIR}/seq.json`]);
  });

  it('the event file', async () => {
    spy.mockClear();
    const f = fakeChecksFs();
    await writeEventFile({ fs: f.fs, dataDir: DIR, base: `${DIR}/` } as never, 'E1', 'Name');
    expect(targets()).toEqual([`${DIR}/event.json`]);
  });

  it('the clients file', async () => {
    const fs = fakeOnsiteFs();
    const env = await boot({ startAt: ODP.startAt, fs });
    spy.mockClear();
    const r = await put(env, '/api/config/assets', { logoUrl: 'https://example.org/logo.png' });
    expect(r.status).toBe(200);
    expect(targets()).toEqual([`${DATA_DIR}/clients.json`]);
  });
});

describe('#535: the small helpers are defined once in src/', () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return n === '__tests__' || n === 'admin-ui' ? [] : sources(p);
      return p.endsWith('.ts') && !p.endsWith('.d.ts') ? [p] : [];
    });
  const count = (re: RegExp): string[] =>
    sources(join(__dirname, '..', '..')).filter((p) => re.test(readFileSync(p, 'utf8')));

  it('isObj', () => {
    expect(count(/(?:const|function)\s+isObj\b/)).toHaveLength(1);
  });
  it('the JSON object type J', () => {
    expect(count(/^\s*(?:export\s+)?type\s+J\s*=/m)).toHaveLength(1);
  });
  it('the data directory with a trailing separator', () => {
    expect(count(/endsWith\('\/'\)\s*\|\|\s*\w+\.endsWith\('\\\\'\)/)).toHaveLength(1);
  });
  it('the temporary file name of the atomic write', () => {
    expect(count(/\}\.tmp`/)).toHaveLength(1);
  });
});
