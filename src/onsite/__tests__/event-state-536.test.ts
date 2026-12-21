/**
 * #536: everything the on-site process holds for one event is one object built by one function. Starting a new event builds a new one and
 * swaps it in; nothing of the previous event is carried over, and a start that fails half way leaves the previous event running and named
 * in `event.json`. The unit listeners belong to one process. Data: the recorded jarni-so-odp stream of bib 56 (datasets.ts).
 * The type side (the builder returns the whole type) is event-state-536.test-d.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, disposeAll, get, openWs, type J } from './onsite-harness.js';
import { feed, ODP } from './datasets.js';
import { closedRun, GOOD, write } from './write-fixtures-300.js';
import type { UnitListener } from '../context.js';

afterEach(disposeAll);

const EVENT_FILE = '/data/onsite/event.json';
const attempts = async (env: { h: { port: number } }): Promise<J[]> => {
  const r = await get(env, `/api/phases/${ODP.phaseId}/attempts`);
  return r.status === 200 ? (r.body.attempts as J[]) : [];
};

describe('#536 a new event starts from a state built whole', () => {
  it('nothing of event A reaches event B: B\'s hydration and its first unit hold nothing of A, a Class A also had gets its creating message again, and B\'s Attempt created by that unit pushes its stored check and flag', async () => {
    // event A: the class, the live Attempt, a check status and an adopted write
    const env = await closedRun();
    const a = (await attempts(env)).find((x) => x['attemptId'] === ODP.attemptId)!;
    const run = (a['run'] as J)['value'] as number;
    await env.h.checks.putCheck({ attemptId: ODP.attemptId, run, gate: ODP.gate, valueAtCheck: ODP.penaltyInXml });
    const w = await write(env, GOOD);
    expect(w.status, 'precondition: the write of A is accepted').toBe(202);
    const writeId = w.body['writeId'] as string;
    expect((await get(env, `/api/writes/${writeId}`)).status, 'precondition: A serves its write').toBe(200);

    await env.h.startNewEvent({ eventId: 'ev-b', name: 'B' });

    // B's hydration before any unit
    const cur = (await get(env, '/api/events/current')).body;
    expect(cur.event.eventId).toBe('ev-b');
    expect(cur.classes).toEqual([]);
    expect(cur.courses).toEqual([]);
    expect(await attempts(env)).toEqual([]);
    expect((await get(env, `/api/writes/${writeId}`)).status, 'A\'s write is not B\'s').toBe(404);

    // B holds a check and a flag on the Attempt its first unit creates
    await env.h.checks.putCheck({ attemptId: ODP.attemptId, run, gate: ODP.gate, valueAtCheck: ODP.penaltyInXml });
    const flag = await env.h.checks.createFlag({ attemptId: ODP.attemptId, run, gate: 5, comment: 'touched?' });
    const ws = await openWs(env);
    await ws.barrier();
    ws.take();

    await feed(env, ODP.unitsXmlFirst()[0]!); // the recorded snapshot: B's first unit
    await ws.barrier();
    const unit = ws.take().filter((m) => m['type'] !== 'sources.updated');
    expect(JSON.stringify(unit), 'no message of B names A').not.toContain('"ev-1"');
    expect(unit.filter((m) => m['type'] === 'write.updated'), 'no write of A').toEqual([]);
    const cls = unit.find((m) => m['type'] === 'class.updated' && m['classId'] === ODP.classId);
    expect((cls?.['fields'] as J | undefined)?.['eventId'], 'the creating Class message of B carries B\'s eventId').toBe('ev-b');
    expect(unit.some((m) => m['type'] === 'attempt.updated' && m['attemptId'] === ODP.attemptId), 'B\'s Attempt is created').toBe(true);
    expect(
      unit.some((m) => m['type'] === 'flag.updated' && (m['flag'] as J)['flagId'] === flag.flagId),
      'the creating unit pushes the stored flag of the Attempt it created',
    ).toBe(true);
    expect(
      unit.some((m) => m['type'] === 'check.updated' && m['attemptId'] === ODP.attemptId && m['gate'] === ODP.gate && m['run'] === run),
      'the check status A pushed is not treated as already pushed in B',
    ).toBe(true);

    // B's hydration after its first unit: the snapshot's penalty, not A's pending write
    const after = (await get(env, '/api/events/current')).body;
    expect((after.classes as J[]).map((c) => c['eventId'])).toEqual((after.classes as J[]).map(() => 'ev-b'));
    const b56 = (await attempts(env)).find((x) => x['attemptId'] === ODP.attemptId)!;
    const gates = (b56['gates'] as J)['value'] as J[];
    expect(gates.find((g) => g['number'] === ODP.gate)?.['penalty']).toBe(ODP.penaltyInXml);
  });

  it('a new event whose writes store fails to open is refused whole: the request rejects, the current event and event.json still name A, and the next unit of A is processed', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, persistEvent: true });
    expect(JSON.parse(env.fs.files.get(EVENT_FILE)!).eventId, 'precondition: event.json names A').toBe('ev-1');
    const readFile = env.fs.fs.readFile.bind(env.fs.fs);
    env.fs.fs.readFile = async (path: string): Promise<string> => {
      if (path.includes('writes-ev-b')) throw Object.assign(new Error(`EIO ${path}`), { code: 'EIO' });
      return readFile(path);
    };

    await expect(env.h.startNewEvent({ eventId: 'ev-b', name: 'B' })).rejects.toBeDefined();

    expect((await get(env, '/api/events/current')).body.event.eventId).toBe('ev-1');
    expect(JSON.parse(env.fs.files.get(EVENT_FILE)!).eventId).toBe('ev-1');
    for (const u of ODP.units()) await feed(env, u);
    expect((await attempts(env)).map((x) => x['attemptId'])).toContain(ODP.attemptId);
    const cur = (await get(env, '/api/events/current')).body;
    expect(cur.event.eventId).toBe('ev-1');
    expect((cur.classes as J[]).map((c) => c['eventId'])).toContain('ev-1');
  });
});

describe('#536 the unit listeners belong to one process', () => {
  it('two on-site instances in one test process do not see each other\'s units', async () => {
    const seenA: J[][] = [];
    const seenB: J[][] = [];
    const la: UnitListener = (ms) => { seenA.push([...ms]); };
    const lb: UnitListener = (ms) => { seenB.push([...ms]); };
    const a = await boot({ startAt: ODP.startAt, eventDate: ODP.day, unitListeners: [la] });
    const b = await boot({ startAt: ODP.startAt, eventDate: ODP.day, unitListeners: [lb] });
    seenA.length = 0;
    seenB.length = 0;
    for (const u of ODP.units()) await feed(a, u);
    expect(seenA.flat().some((m) => m['type'] === 'attempt.updated' && m['attemptId'] === ODP.attemptId), 'A\'s listener hears A').toBe(true);
    expect(seenB, 'B\'s listener hears nothing of A').toEqual([]);
    await feed(b, ODP.unitsXmlFirst()[0]!);
    expect(seenB.flat().some((m) => m['type'] === 'attempt.updated' && m['attemptId'] === ODP.attemptId), 'B\'s listener hears B').toBe(true);
  });
});
