/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #459 (part of #452, parent #430): the operator renames the current event from the admin page. Evidence: CONTRACTS §2.2 (the operator
 * may change the name of the current event later, in the admin UI: the entered name is the title, an empty name hands the title back to
 * the snapshot's own; the change reaches clients as `event.changed` with the same `eventId`), RULINGS R-25 (a client holding that
 * `eventId` replaces the Event whole, no re-hydration) and R-30 (`PATCH /api/admin/events/current`, operator-only, outside the contract).
 * The Event title from the snapshot is #368 (event-name-368.test.ts); its synthetic MainTitle-only `Events` table is reused here (R-27).
 * The page's request building and response views are plain exported functions of main.js, tested without a DOM (admin-ui-331.test.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { api, boot, derived, disposeAll, feedXml, get, openWs, put, DATA_DIR, type Env } from './onsite-harness.js';
import { ODP, feed } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

afterEach(disposeAll);

const PATH = '/api/admin/events/current';
const patch = (env: Env, body: unknown) => api(env, 'PATCH', PATH, body);
const current = async (env: Env): Promise<any> => (await get(env, '/api/events/current')).body;

const ROOT_OPEN = '<Canoe123Data xmlns="http://siwidata.com/Canoe123/Data.xsd">';
const snapshotWithTitle = (at: string, title: string): { observedAt: string; data: string } =>
  derived(ODP.xmlRec(), {
    observedAt: at,
    edit: (d) =>
      d.replace(
        ROOT_OPEN,
        `${ROOT_OPEN}<Events><EventId>CZE1.1</EventId><MainTitle>${title}</MainTitle><SubTitle /><Location /><Facility /><StartDate /><EndDate /></Events>`,
      ),
  });
const T0 = ODP.startAt;
const T1 = '2026-04-18T13:10:00.000Z';
const T2 = '2026-04-18T13:20:00.000Z';
const T3 = '2026-04-18T13:30:00.000Z';

describe('#459 PATCH /api/admin/events/current (CONTRACTS §2.2, R-25, R-30)', () => {
  it('a non-blank name becomes the title: 200 { event } with the same eventId, served by /api/events/current and /api/discover', async () => {
    const env = await boot({ startAt: T0, eventId: 'ev-1', eventName: 'First' });
    const r = await patch(env, { name: 'Jarni slalom 2027' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ event: { eventId: 'ev-1', name: 'Jarni slalom 2027', details: { state: 'not-yet' } } });
    expect((await current(env)).event).toEqual(r.body.event);
    expect((await get(env, '/api/discover')).body.eventName).toBe('Jarni slalom 2027');
  });

  it('a /ws client gets one event.changed with the same eventId, stamped next in seq: no re-hydration needed', async () => {
    const env = await boot({ startAt: T0, eventId: 'ev-1', eventName: 'First' });
    const ws = await openWs(env);
    await ws.until((m) => m.type === 'event.changed');
    await ws.barrier();
    ws.take();
    const before = (await current(env)).asOfSeq as number;
    await patch(env, { name: 'Renamed' });
    await ws.barrier();
    const got = ws.take();
    expect(got).toEqual([{ seq: before + 1, type: 'event.changed', event: { eventId: 'ev-1', name: 'Renamed', details: { state: 'not-yet' } } }]);
    expect((await current(env)).asOfSeq).toBe(before + 1);
  });

  it('404 event-not-found with no current event', async () => {
    const env = await boot({ startAt: T0, eventId: undefined, eventName: undefined });
    const r = await patch(env, { name: 'X' });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('event-not-found');
  });

  it('400 validation-failed for a name that is not a string or null, and nothing changes', async () => {
    const env = await boot({ startAt: T0, eventId: 'ev-1', eventName: 'First' });
    for (const body of [{}, { name: 5 }, { name: { a: 1 } }, { name: ['x'] }, [], 'x']) {
      const r = await patch(env, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.error.code).toBe('validation-failed');
    }
    expect((await current(env)).event.name).toBe('First');
  });

  it('the name is saved in event.json and survives a restart on the same data dir; a cleared name is removed from it', async () => {
    const env = await boot({ startAt: T0, persistEvent: true, eventId: undefined, eventName: undefined });
    const id = (await current(env)).event.eventId as string;
    await patch(env, { name: 'Kept' });
    expect(JSON.parse(env.fs.files.get(`${DATA_DIR}/event.json`) as string)).toEqual({ version: 1, eventId: id, name: 'Kept' });
    await env.h.stop();
    const second = await boot({ startAt: T0, fs: env.fs, persistEvent: true, eventId: undefined, eventName: undefined });
    expect((await current(second)).event).toMatchObject({ eventId: id, name: 'Kept' });

    await patch(second, { name: null });
    expect(JSON.parse(second.fs.files.get(`${DATA_DIR}/event.json`) as string)).toEqual({ version: 1, eventId: id });
    await second.h.stop();
    const third = await boot({ startAt: T0, fs: env.fs, persistEvent: true, eventId: undefined, eventName: undefined });
    expect((await current(third)).event).toMatchObject({ eventId: id, name: id });
  });

  it('a clear (null, empty or whitespace-only) presents the snapshot title at once, and the name follows the title again', async () => {
    const env = await boot({ startAt: T0, eventDate: ODP.day, eventId: 'ev-1', eventName: undefined });
    await feedXml(env, snapshotWithTitle(T1, 'Y'));
    expect((await current(env)).event.name).toBe('Y');

    await patch(env, { name: 'X' });
    await feedXml(env, snapshotWithTitle(T2, 'Y2'));
    expect((await current(env)).event.name, 'an entered name is not displaced by the snapshot title').toBe('X');

    const ws = await openWs(env);
    await ws.until((m) => m.type === 'event.changed');
    await ws.barrier();
    ws.take();
    const r = await patch(env, { name: null });
    expect(r.status).toBe(200);
    expect(r.body.event).toMatchObject({ eventId: 'ev-1', name: 'Y2' });
    await ws.barrier();
    expect(ws.take().filter((m: any) => m.type === 'event.changed').map((m: any) => m.event)).toEqual([r.body.event]);

    await feedXml(env, snapshotWithTitle(T3, 'Y3'));
    expect((await current(env)).event.name, 'after the clear the title follows the snapshot').toBe('Y3');

    for (const name of ['', '   ']) {
      await patch(env, { name: 'Z' });
      const c = await patch(env, { name });
      expect(c.body.event.name, JSON.stringify(name)).toBe('Y3');
    }
  });

  it('GET /api/admin/events/current says where the name comes from: manual, xml, or null before any snapshot title', async () => {
    const env = await boot({ startAt: T0, eventDate: ODP.day, eventId: 'ev-1', eventName: undefined });
    expect((await get(env, PATH)).body).toEqual({ event: { eventId: 'ev-1', name: 'ev-1', details: { state: 'not-yet' } }, nameFrom: null });
    await feedXml(env, snapshotWithTitle(T1, 'Y'));
    expect((await get(env, PATH)).body).toMatchObject({ event: { name: 'Y' }, nameFrom: 'xml' });
    await patch(env, { name: 'X' });
    expect((await get(env, PATH)).body).toMatchObject({ event: { name: 'X' }, nameFrom: 'manual' });
    const none = await boot({ startAt: T0, eventId: undefined, eventName: undefined });
    expect((await get(none, PATH)).status).toBe(404);
  });

  it('a stored check stays after the rename', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    for (const u of ODP.unitsXmlFirst()) await feed(env, u);
    await feed(env, ODP.emptyAt(env.clock.now() + 1000));
    const made = await put(env, `/api/attempts/${ODP.phaseId}/56/checks/${ODP.gate}`, {});
    expect(made.status).toBe(200);
    await patch(env, { name: 'Renamed' });
    expect((await get(env, `/api/phases/${ODP.phaseId}/checks`)).body.checks).toEqual([made.body]);
  });
});

describe('#459 the page: rename in the Event card (choices 1 and 2 of #452)', () => {
  it('an empty or whitespace-only field is refused locally with "Please enter an event name"', () => {
    expect(ui.eventNameError('')).toBe('Please enter an event name');
    expect(ui.eventNameError('   ')).toBe('Please enter an event name');
    expect(ui.eventNameError('Jarni slalom')).toBeNull();
  });

  it('Save sends the trimmed name; "Use the name from XML" sends null', () => {
    expect(ui.eventNameRequest('  Jarni slalom 2027 ')).toEqual({ method: 'PATCH', path: PATH, body: { name: 'Jarni slalom 2027' } });
    expect(ui.eventNameClearRequest()).toEqual({ method: 'PATCH', path: PATH, body: { name: null } });
  });

  it('200 is "Event name saved"; an error shows the server message', () => {
    expect(ui.eventNameView(200, { event: { eventId: 'ev-1', name: 'X' } })).toMatchObject({ ok: true, title: 'Event name saved' });
    const bad = ui.eventNameView(404, { error: { code: 'event-not-found', message: 'no event is configured' } });
    expect(bad.ok).toBe(false);
    expect(bad.title).toBe('no event is configured');
  });

  it('beside the name the page says where it comes from', () => {
    expect(ui.eventNameSource('manual')).toBe('(manual)');
    expect(ui.eventNameSource('xml')).toBe('(xml)');
    expect(ui.eventNameSource(null)).toBe('');
  });
});
