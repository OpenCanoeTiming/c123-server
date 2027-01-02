/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * RULINGS R-30: the XML source of the on-site process as a saved setting the operator changes while it runs. `settings.json` in the
 * data dir (`{ version: 1, xml: { mode, path } }`), `GET` and `POST /api/config/xml` in the legacy server's field names (tag legacy-2026,
 * src/unified/UnifiedServer.ts `handleGetXmlConfig`, `handleSetXmlConfig`), the auto modes that follow Canoe123's own configuration on Windows
 * (re-detected every 30 s), and `--xml` (here `OnsiteOptions.xml`) winning for one run without being saved.
 * CONTRACTS §2.2: a changed source never starts a new event: the event, its checks and its pending writes stay as they are across a switch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, DATA_DIR, disposeAll, fakeOnsiteFs, feedXml, get, post, setInstance, XML_PATH, type Env, type J } from './onsite-harness.js';
import { feed, JNE, ODP } from './datasets.js';
import { write, writeState } from './write-fixtures.js';
import type { OnsiteOptions } from '../index.js';

afterEach(disposeAll);

const SETTINGS = `${DATA_DIR}/settings.json`;
const SECOND = '/data/second.xml';
const settingsFile = (mode: string, path: string | null): Record<string, string> => ({
  [SETTINGS]: JSON.stringify({ version: 1, xml: { mode, path } }),
});
const saved = (env: Env): J | undefined => {
  const t = env.fs.files.get(SETTINGS);
  return t === undefined ? undefined : (JSON.parse(t) as J);
};
const jneXml = (): { observedAt: string; data: string } => JNE.units().find((u) => u.kind === 'xml')!.rec;
const attemptsOf = async (env: Env, phaseId: string): Promise<J[]> => (await get(env, `/api/phases/${phaseId}/attempts`)).body.attempts ?? [];
const FIELDS = ['availablePaths', 'isWindows', 'mode', 'path', 'source'];

/** A process that reads its XML path from a saved manual setting (no `--xml`), the ODP snapshot read from it. */
async function fromSettings(extra: Partial<OnsiteOptions> & { lines?: string[] } = {}): Promise<Env> {
  const { lines, ...rest } = extra;
  const env = await boot({
    startAt: ODP.startAt,
    eventDate: ODP.day,
    xml: undefined,
    fs: fakeOnsiteFs(settingsFile('manual', XML_PATH)),
    ...(lines !== undefined ? { logFile: { path: `${DATA_DIR}/onsite.log`, write: (t: string) => { lines.push(t); }, tail: () => [] } } : {}),
    ...rest,
  });
  for (const u of ODP.unitsXmlFirst()) await feed(env, u);
  return env;
}

/** Canoe123's configuration as the detector reports it; a test changes it between detections. */
function fakeDetect(main: string | null, offline: string | null) {
  const state = { main: { path: main, exists: main !== null }, offline: { path: offline, exists: offline !== null } };
  return { state, detect: () => ({ main: { ...state.main }, offline: { ...state.offline } }) };
}

describe('the XML source, manual mode and the settings file', () => {
  it('a POST with a second file re-points the reader: the Attempts of that file are served, /api/sources reports it, one log line, the setting saved', async () => {
    const lines: string[] = [];
    const env = await fromSettings({ lines });
    expect((await attemptsOf(env, ODP.phaseId)).length, 'precondition: the first file is read').toBeGreaterThan(0);
    const before = lines.length;
    const r = await post(env, '/api/config/xml', { mode: 'manual', path: SECOND });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['success', ...FIELDS].sort());
    expect(r.body).toMatchObject({ success: true, path: SECOND, source: 'manual', mode: 'manual', isWindows: false });
    expect(lines.slice(before).filter((l) => l.includes(SECOND)), 'one log line names the new file').toHaveLength(1);
    expect(saved(env)).toEqual({ version: 1, xml: { mode: 'manual', path: SECOND } });

    await feedXml(env, jneXml(), SECOND);
    expect((await attemptsOf(env, JNE.phaseId)).length, 'the second file\'s Attempts are served').toBeGreaterThan(0);
    const src = (await get(env, '/api/sources')).body;
    expect(src.xml.state).toBe('connected');
    expect(src.xml.lastRewriteDetectedAt).toBe(new Date(Date.parse(jneXml().observedAt)).toISOString());
    const g = (await get(env, '/api/config/xml')).body;
    expect(Object.keys(g).sort()).toEqual(FIELDS);
    expect(g).toMatchObject({ path: SECOND, source: 'manual', mode: 'manual' });
  });

  it('a second file read for the first time leaves the first file\'s races served; they go when that file is saved again (removal needs a known change, CONTRACTS §9.10 and DERIVATIONS §4.12)', async () => {
    const env = await fromSettings();
    await feed(env, ODP.emptyAt(env.clock.now() + 1000)); // the run is closed: off upstream's on-course list
    expect((await attemptsOf(env, ODP.phaseId)).length, 'precondition: the first file\'s race is served').toBeGreaterThan(0);
    expect((await post(env, '/api/config/xml', { mode: 'manual', path: SECOND })).status).toBe(200);

    await feedXml(env, jneXml(), SECOND);
    expect((await attemptsOf(env, JNE.phaseId)).length, 'the second file is read').toBeGreaterThan(0);
    expect((await attemptsOf(env, ODP.phaseId)).length, 'the first file\'s race is still served after the first read').toBeGreaterThan(0);

    const later = { observedAt: new Date(Date.parse(jneXml().observedAt) + 60_000).toISOString(), data: jneXml().data };
    await feedXml(env, later, SECOND);
    expect((await attemptsOf(env, JNE.phaseId)).length, 'the second file\'s race stays').toBeGreaterThan(0);
    expect((await attemptsOf(env, ODP.phaseId)).length, 'the first file\'s race is gone after the second save').toBe(0);
  });

  it('CONTRACTS §2.2: the event id, a stored check and a pending write are unchanged across the switch; a re-baseline reads the new path', async () => {
    const env = await fromSettings();
    await feed(env, ODP.emptyAt(env.clock.now() + 1000)); // the run is closed: off upstream's on-course list
    await setInstance(env, 'Main');
    const a = (await attemptsOf(env, ODP.phaseId)).find((x) => x.attemptId === ODP.attemptId)!;
    const check = await env.h.checks.putCheck({ attemptId: ODP.attemptId, run: a.run.value as number, gate: ODP.gate, valueAtCheck: ODP.penaltyInXml, checkedBy: 'judge-1' });
    const w = await write(env, { gate: 5, value: 50 }, 'k-switch');
    expect(w.status, `precondition: the write is admitted ${JSON.stringify(w.body)}`).toBe(202);
    const eventBefore = (await get(env, '/api/events/current')).body.event;
    const checksBefore = (await get(env, `/api/phases/${ODP.phaseId}/checks`)).body.checks;
    const writeBefore = await writeState(env, w.body.writeId);
    expect(writeBefore.status, 'precondition: pending').toBe('pending');

    // the operator moves to the other copy of the same event file
    expect((await post(env, '/api/config/xml', { path: SECOND })).status).toBe(200);
    await feedXml(env, { observedAt: new Date(env.clock.now() + 1000).toISOString(), data: ODP.xmlRec().data }, SECOND);
    expect((await get(env, '/api/sources')).body.xml.state, 'the new file is read').toBe('connected');

    expect((await get(env, '/api/events/current')).body.event).toEqual(eventBefore);
    expect((await get(env, `/api/phases/${ODP.phaseId}/checks`)).body.checks).toEqual(checksBefore);
    expect(checksBefore.map((c: J) => c.checkedAt)).toContain(check['checkedAt']);
    expect(await writeState(env, w.body.writeId)).toEqual(writeBefore);

    env.fs.remove(XML_PATH);
    const rb = await post(env, '/api/rebaseline', { scope: { kind: 'event' } });
    expect(rb.status, 'the re-baseline reads the current path, not the boot path').toBe(200);
  });

  it('the setting is used after a restart on the same data dir', async () => {
    const env = await fromSettings();
    expect((await post(env, '/api/config/xml', { mode: 'manual', path: SECOND })).status).toBe(200);
    await env.h.stop();
    const again = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined, fs: env.fs });
    expect((await get(again, '/api/config/xml')).body).toMatchObject({ path: SECOND, source: 'manual', mode: 'manual' });
    await feedXml(again, jneXml(), SECOND);
    expect((await attemptsOf(again, JNE.phaseId)).length).toBeGreaterThan(0);
  });

  it('--xml wins over the setting for that run and is not saved', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, fs: fakeOnsiteFs(settingsFile('manual', SECOND)) });
    expect((await get(env, '/api/config/xml')).body).toMatchObject({ path: XML_PATH, source: 'manual' });
    await feedXml(env, ODP.xmlRec());
    expect((await attemptsOf(env, ODP.phaseId)).length, 'the --xml file is read').toBeGreaterThan(0);
    expect(saved(env), 'the setting is untouched').toEqual({ version: 1, xml: { mode: 'manual', path: SECOND } });

    const bare = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    await feedXml(bare, ODP.xmlRec());
    expect(saved(bare), 'no settings file is written for --xml').toBeUndefined();
  });

  it('a path that does not exist is accepted and saved; the reader reports it as reconnecting', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined });
    const r = await post(env, '/api/config/xml', { mode: 'manual', path: '/nowhere/c123.xml' });
    expect(r.status).toBe(200);
    expect(saved(env)).toEqual({ version: 1, xml: { mode: 'manual', path: '/nowhere/c123.xml' } });
    await env.clock.advance(5_000);
    expect((await get(env, '/api/sources')).body.xml.state).toBe('reconnecting');
  });

  it('off Windows: manual with no path without a file; an auto mode, an unknown mode, manual without a path and an empty body are 400 { error }', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined });
    expect((await get(env, '/api/config/xml')).body).toEqual({
      path: null,
      source: null,
      mode: 'manual',
      availablePaths: { main: { path: null, exists: false }, offline: { path: null, exists: false } },
      isWindows: false,
    });
    for (const body of [{ mode: 'auto-offline' }, { mode: 'auto-main' }, { mode: 'auto' }, { mode: 'manual' }, {}]) {
      const r = await post(env, '/api/config/xml', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(typeof r.body.error, JSON.stringify(body)).toBe('string');
    }
    expect(saved(env), 'nothing refused is saved').toBeUndefined();
    expect((await get(env, '/api/sources')).body.xml.state).toBe('not-configured');
  });
});

describe('the auto modes (Windows)', () => {
  it('without a file the mode is auto-offline: the detected copy is read; a changed detection is applied within one 30 s period and saved', async () => {
    const P1 = '/c123/copy/day1.xml';
    const P2 = '/c123/copy/day2.xml';
    const d = fakeDetect('/c123/day1.xml', P1);
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined, windows: true, xmlDetect: d.detect });
    expect((await get(env, '/api/config/xml')).body).toEqual({
      path: P1,
      source: 'autodetect',
      mode: 'auto-offline',
      availablePaths: d.detect(),
      isWindows: true,
    });
    await feedXml(env, ODP.xmlRec(), P1);
    expect((await attemptsOf(env, ODP.phaseId)).length).toBeGreaterThan(0);
    const eventBefore = (await get(env, '/api/events/current')).body.event;

    d.state.main = { path: '/c123/day2.xml', exists: true };
    d.state.offline = { path: P2, exists: true };
    await env.clock.advance(30_000);
    expect((await get(env, '/api/config/xml')).body).toMatchObject({ path: P2, source: 'autodetect', mode: 'auto-offline' });
    expect(saved(env)).toEqual({ version: 1, xml: { mode: 'auto-offline', path: P2 } });
    await feedXml(env, jneXml(), P2);
    expect((await attemptsOf(env, JNE.phaseId)).length).toBeGreaterThan(0);
    expect((await get(env, '/api/events/current')).body.event.eventId).toBe(eventBefore.eventId);
  });

  it('POST auto-main follows the event file Canoe123 has open; POST manual stops the detection', async () => {
    const d = fakeDetect('/c123/day1.xml', '/c123/copy/day1.xml');
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined, windows: true, xmlDetect: d.detect, fs: fakeOnsiteFs(settingsFile('manual', SECOND)) });
    expect((await get(env, '/api/config/xml')).body).toMatchObject({ path: SECOND, source: 'manual', mode: 'manual' });
    const r = await post(env, '/api/config/xml', { mode: 'auto-main' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, path: '/c123/day1.xml', source: 'autodetect', mode: 'auto-main', isWindows: true });
    expect(saved(env)).toEqual({ version: 1, xml: { mode: 'auto-main', path: '/c123/day1.xml' } });

    expect((await post(env, '/api/config/xml', { mode: 'manual', path: SECOND })).status).toBe(200);
    d.state.main = { path: '/c123/day2.xml', exists: true };
    await env.clock.advance(60_000);
    expect((await get(env, '/api/config/xml')).body).toMatchObject({ path: SECOND, mode: 'manual' });
  });
});
