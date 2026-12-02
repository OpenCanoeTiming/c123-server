/**
 * #460 (#430, choice 3 of #452), RULINGS R-30 and R-5: the XML mismatch check, its operator-only route and the page banner. Evidence: the issue text
 * (today's behaviour is tag legacy-2026: `XmlMismatchDetector`, 10 s grace, re-check every 5 s) and the routes of #457. The races are the recorded
 * excerpts' own ids (C1M_BR2_18, K1M_BR2_19); a TCP `Schedule` message naming them is synthetic (R-27), the recorded snapshots are real.
 * The no-false-banner case on a full recording is the PR's `dev:env` run: no committed excerpt carries a whole TCP schedule with its whole snapshot.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, disposeAll, feedTcp, feedXml, fakeOnsiteFs, DATA_DIR, get, post, XML_PATH, type Env, type J } from './onsite-harness.js';
import { JNE, ODP } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

afterEach(disposeAll);

const SECOND = '/data/second.xml';
const ODP_RACE = 'C1M_BR2_18';
const JNE_RACE = 'K1M_BR2_19';
const ROUTE = '/api/admin/xml-mismatch';
const jneXml = (): { observedAt: string; data: string } => JNE.units().find((u) => u.kind === 'xml')!.rec;

/** A TCP `Schedule` message naming these races, as the recorded ones are shaped. */
const schedule = (ids: string[], at: number): { observedAt: string; data: string } => ({
  observedAt: new Date(at).toISOString(),
  data:
    '<Canoe123 System="Main"><Schedule>' +
    ids.map((id, i) => `<Race Order="${i + 1}" RaceId="${id}" Race="r" MainTitle="r" SubTitle="" ShortTitle="r" RaceStatus="5"><StartTime /></Race>`).join('') +
    '</Schedule></Canoe123>',
});
const tcpSchedule = (env: Env, ids: string[]): Promise<void> => feedTcp(env, schedule(ids, env.clock.now()));
const mismatch = async (env: Env): Promise<J> => (await get(env, ROUTE)).body;

async function bootWith(lines: string[], extra: Record<string, unknown> = {}): Promise<Env> {
  return boot({
    startAt: ODP.startAt,
    eventDate: ODP.day,
    logFile: { path: `${DATA_DIR}/onsite.log`, write: (t: string) => { lines.push(t); }, tail: () => [] },
    ...extra,
  });
}
const mismatchLines = (lines: string[]): string[] => lines.filter((l) => /xml mismatch/i.test(l));

describe('the check', () => {
  it('a difference shorter than the grace period is not reported', async () => {
    const lines: string[] = [];
    const env = await bootWith(lines);
    await feedXml(env, ODP.xmlRec());
    await tcpSchedule(env, [JNE_RACE]);
    await env.clock.advance(9_000);
    expect(await mismatch(env)).toEqual({ detected: false });
    await tcpSchedule(env, [ODP_RACE]);
    await env.clock.advance(30_000);
    expect(await mismatch(env)).toEqual({ detected: false });
    expect(mismatchLines(lines)).toEqual([]);
  });

  it('a difference that lasts 10 s is reported with the unmatched races, one log line; nothing before', async () => {
    const lines: string[] = [];
    const env = await bootWith(lines);
    await feedXml(env, ODP.xmlRec());
    await tcpSchedule(env, [JNE_RACE, ODP_RACE]);
    await env.clock.advance(9_900);
    expect(await mismatch(env)).toEqual({ detected: false });
    await env.clock.advance(200);
    const at = new Date(env.clock.now()).toISOString();
    const m = await mismatch(env);
    expect(Object.keys(m).sort()).toEqual(['detectedAt', 'detected', 'message', 'unmatchedRaceIds'].sort());
    expect(m).toMatchObject({ detected: true, unmatchedRaceIds: [JNE_RACE], message: 'XML file does not match C123 live data (1 unmatched races)' });
    expect(Date.parse(m['detectedAt'] as string)).toBeLessThanOrEqual(Date.parse(at));
    await env.clock.advance(60_000);
    expect(mismatchLines(lines), 'the start is one line, not one per re-check').toHaveLength(1);
  });

  it('the report ends when the snapshot is replaced by the matching file through POST /api/config/xml; the end is one log line', async () => {
    const lines: string[] = [];
    const env = await bootWith(lines);
    await feedXml(env, jneXml());
    await tcpSchedule(env, [ODP_RACE]);
    await env.clock.advance(10_500);
    expect((await mismatch(env))['detected'], 'precondition: reported').toBe(true);
    expect((await post(env, '/api/config/xml', { mode: 'manual', path: SECOND })).status).toBe(200);
    await feedXml(env, ODP.xmlRec(), SECOND);
    await env.clock.advance(6_000);
    expect(await mismatch(env)).toEqual({ detected: false });
    expect(mismatchLines(lines)).toHaveLength(2);
  });

  it('a TCP schedule that agrees with the snapshot is never reported', async () => {
    const env = await bootWith([]);
    await feedXml(env, ODP.xmlRec());
    await tcpSchedule(env, [ODP_RACE]);
    await env.clock.advance(120_000);
    expect(await mismatch(env)).toEqual({ detected: false });
  });

  it('nothing is reported with no XML path', async () => {
    const env = await bootWith([], { xml: undefined });
    await tcpSchedule(env, [ODP_RACE]);
    await env.clock.advance(60_000);
    expect(await mismatch(env)).toEqual({ detected: false });
  });

  it('nothing is reported before the TCP schedule arrived', async () => {
    const env = await bootWith([]);
    await feedXml(env, ODP.xmlRec());
    await env.clock.advance(60_000);
    expect(await mismatch(env)).toEqual({ detected: false });
  });

  it('the mismatch changes no hydration answer', async () => {
    const env = await bootWith([]);
    await feedXml(env, ODP.xmlRec());
    await tcpSchedule(env, [JNE_RACE]);
    const paths = ['/api/events/current', '/api/sources', `/api/phases/${ODP.phaseId}/attempts`, '/api/config/xml', '/api/admin/events/current'];
    await env.clock.advance(9_000);
    const before = await Promise.all(paths.map((p) => get(env, p)));
    await env.clock.advance(2_000);
    expect((await mismatch(env))['detected'], 'precondition: reported').toBe(true);
    const after = await Promise.all(paths.map((p) => get(env, p)));
    expect(after.map((r) => [r.status, r.body])).toEqual(before.map((r) => [r.status, r.body]));
  });

  it('"Re-detect XML" (the mode posted again) re-points an auto mode at the file Canoe123 has open, and the report ends', async () => {
    const state = { main: { path: XML_PATH, exists: true }, offline: { path: null as string | null, exists: false } };
    const env = await bootWith([], { xml: undefined, windows: true, xmlDetect: () => ({ main: { ...state.main }, offline: { ...state.offline } }),
      fs: fakeOnsiteFs({ [`${DATA_DIR}/settings.json`]: JSON.stringify({ version: 1, xml: { mode: 'auto-main', path: XML_PATH } }) }) });
    await feedXml(env, ODP.xmlRec());
    await tcpSchedule(env, [JNE_RACE]);
    await env.clock.advance(10_500);
    expect((await mismatch(env))['detected'], 'precondition: reported').toBe(true);
    state.main = { path: SECOND, exists: true }; // the operator opened the other event in Canoe123
    const req = ui.xmlModeRequest('auto-main');
    expect((await post(env, req.path, req.body)).status).toBe(200);
    await feedXml(env, jneXml(), SECOND);
    await env.clock.advance(6_000);
    expect(await mismatch(env)).toEqual({ detected: false });
  });
});

describe('the banner', () => {
  const found = { detected: true, detectedAt: '2026-04-18T13:00:10.000Z', unmatchedRaceIds: ['A', 'B'], message: 'XML file does not match C123 live data (2 unmatched races)' };

  it('no mismatch: the banner is empty', () => {
    const v = ui.mismatchView({ detected: false }, { mode: 'auto-main' });
    expect(v.visible).toBe(false);
    expect(ui.renderMismatch(v)).toBe('');
  });

  it('an auto mode: the message and the "Re-detect XML" button that posts that mode again', () => {
    const v = ui.mismatchView(found, { mode: 'auto-offline' });
    expect(v).toMatchObject({ visible: true, message: found.message, redetect: ui.xmlModeRequest('auto-offline') });
    const html = ui.renderMismatch(v);
    expect(html).toContain(found.message);
    expect(html).toContain('Re-detect XML');
  });

  it('manual mode: no button, the banner points to the XML source block', () => {
    const v = ui.mismatchView(found, { mode: 'manual' });
    expect(v.redetect).toBeNull();
    const html = ui.renderMismatch(v);
    expect(html).not.toContain('Re-detect XML');
    expect(html).toContain(found.message);
    expect(html).toMatch(/XML source/);
  });

  it('the message is escaped', () => {
    expect(ui.renderMismatch(ui.mismatchView({ ...found, message: '<img src=x>' }, { mode: 'manual' }))).not.toContain('<img');
  });

  it('the page has the banner above the cards and polls the route', async () => {
    const env = await bootWith([]);
    const html = await (await fetch(`http://127.0.0.1:${env.h.port}/`)).text();
    expect(html).toContain('id="mismatchBanner"');
    expect(html.indexOf('id="mismatchBanner"')).toBeLessThan(html.indexOf('id="eventTitle"'));
    const js = await (await fetch(`http://127.0.0.1:${env.h.port}/admin-ui/main.js`)).text();
    expect(js).toContain(ROUTE);
  });
});
