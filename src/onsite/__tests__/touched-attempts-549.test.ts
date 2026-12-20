/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #549 (part of #537): an ingest unit derives check statuses only for the Attempts it changed, and reads the pending writes without a copy.
 * What goes out on the wire is unchanged; these tests watch the stores' calls (a spy on the instance the process opened) and the push.
 *
 * Data: the recorded ODP stream (datasets.ts). A second Attempt of the same race is derived the way attempt-deleted-p3a.test.ts derives it:
 * bib 56's `<Results>` block copied under bib 9 with a fresh `Id`, added to the recorded snapshot.
 * The returning Attempt (§10 item 38 (m)) is attempt-deleted-p3a.test.ts row 9, unchanged.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boot, disposeAll, feedXml, get, openWs, post, XML_PATH, type Env, type J } from './onsite-harness.js';
import { ODP, feed } from './datasets.js';
import { closedRun, rowOver, write } from './write-fixtures-300.js';

const opened = vi.hoisted(() => ({ checks: [] as any[], writes: [] as any[] }));
vi.mock('../../store/checks.js', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../store/checks.js')>();
  return {
    ...m,
    openChecksStore: async (o: Parameters<typeof m.openChecksStore>[0]) => {
      const s = await m.openChecksStore(o);
      opened.checks.push(s);
      return s;
    },
  };
});
vi.mock('../writes-store.js', async (importOriginal) => {
  const m = await importOriginal<typeof import('../writes-store.js')>();
  return {
    ...m,
    openWritesStore: async (o: Parameters<typeof m.openWritesStore>[0]) => {
      const s = await m.openWritesStore(o);
      opened.writes.push(s);
      return s;
    },
  };
});

afterEach(async () => {
  vi.restoreAllMocks();
  opened.checks.length = 0;
  opened.writes.length = 0;
  await disposeAll();
});

const BLOCK56 = /<Results>[\s\S]*?<\/Results>\n/.exec(ODP.xmlRec().data)![0];
const BLOCK9 = BLOCK56.replace('<Id>200678.C1M</Id>', '<Id>200679.C1M</Id>').replace('<Bib>  56</Bib>', '<Bib>   9</Bib>');
const B = `${ODP.phaseId}:9`;
const A = ODP.attemptId;
/** The recorded snapshot with bib 9's row beside bib 56's; `gate13of9` restates bib 9's gate 13 (Pen and Total follow). */
const bothXml = (ms: number, gate13of9: 0 | 2 = 2): { observedAt: string; data: string } => {
  const nine =
    gate13of9 === 2
      ? BLOCK9
      : BLOCK9.replace(/<Gates>((?:...){12})(...)/, (_m, a) => `<Gates>${a as string}  0`)
          .replace('<Pen>2</Pen>', '<Pen>0</Pen>')
          .replace('<Total>122980</Total>', '<Total>120980</Total>');
  return { observedAt: new Date(ms).toISOString(), data: ODP.xmlRec().data.replace(BLOCK56, BLOCK56 + nine) };
};
const runOf = async (env: Env, id: string): Promise<number> =>
  (await get(env, `/api/phases/${ODP.phaseId}/attempts`)).body.attempts.find((x: J) => x.attemptId === id).run.value as number;

describe('#549: only the Attempts a unit touched', () => {
  it('a unit that changes only A\'s gates derives the checks of {A} alone', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    const units = ODP.unitsXmlFirst();
    await feedXml(env, bothXml(Date.parse(ODP.xmlRec().observedAt)));
    for (const u of units.slice(1)) await feed(env, u);
    await feed(env, ODP.emptyAt(env.clock.now() + 1000));
    await env.h.checks.putCheck({ attemptId: A, run: await runOf(env, A), gate: ODP.gate, valueAtCheck: 2 });
    await env.h.checks.putCheck({ attemptId: B, run: await runOf(env, B), gate: ODP.gate, valueAtCheck: 2 });

    const store = opened.checks.at(-1);
    const spy = vi.spyOn(store, 'checksWithStatus');
    const ws = await openWs(env);
    await ws.barrier();
    ws.take();
    spy.mockClear();

    await feed(env, rowOver(env, { 13: 0 }));
    await ws.barrier();
    const wire = ws.take();
    expect(
      wire.filter((m) => m['type'] === 'attempt.updated').map((m) => m['attemptId']),
      'precondition: the unit changes A only',
    ).toEqual([A]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toEqual(new Set([A]));
  });

  it('a scope.replaced of B\'s Phase that changes B\'s gate under a verified check pushes check.updated for B, stale', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    const t0 = Date.parse(ODP.xmlRec().observedAt);
    await feedXml(env, bothXml(t0));
    const run = await runOf(env, B);
    const check = await env.h.checks.putCheck({ attemptId: B, run, gate: ODP.gate, valueAtCheck: 2 });
    expect((check as J)['status'], 'precondition: verified against the presented 2').toBe('verified');

    const ws = await openWs(env);
    await ws.barrier();
    ws.take();
    // the file changes without a poll delivering it: only the re-baseline's own read sees it
    env.fs.put(XML_PATH, bothXml(t0 + 60_000, 0).data, t0 + 60_000);
    const r = await post(env, '/api/rebaseline', { scope: { kind: 'phase', phaseId: ODP.phaseId } });
    expect(r.status).toBe(200);
    await ws.barrier();
    const wire = ws.take();

    expect(wire.some((m) => m['type'] === 'scope.replaced'), 'precondition: the unit is a scope.replaced').toBe(true);
    expect(wire.some((m) => m['type'] === 'attempt.updated' && m['attemptId'] === B), 'precondition: no attempt.updated names B').toBe(false);
    const pushed = wire.filter((m) => m['type'] === 'check.updated' && m['attemptId'] === B);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]!['check']).toMatchObject({ attemptId: B, gate: ODP.gate, status: 'stale' });
  });
});

describe('#549: the pending writes are read without a copy', () => {
  it('a unit with three pending writes never calls pending()', async () => {
    const env = await closedRun();
    for (const [gate, key] of [[3, 'ka'], [5, 'kb'], [7, 'kc']] as const)
      expect((await write(env, { gate, value: 50 }, key)).status, 'precondition: write admitted').toBe(202);
    const wstore = opened.writes.at(-1);
    expect(wstore.pending(), 'precondition: three pending').toHaveLength(3);
    const spy = vi.spyOn(wstore, 'pending');

    await feed(env, rowOver(env, { 13: 0 }));
    expect(spy).not.toHaveBeenCalled();
  });
});
