/**
 * #458 (#430, choice 12 of #452): the XML source block in the Sources card of the admin page. Evidence: the issue text (today's behaviour is the
 * "XML source" block of the legacy page, tag legacy-2026) and the routes of #457 (`GET` and `POST /api/config/xml`, `src/onsite/xml-source.ts`).
 * As admin-ui-331.test.ts: exported request and view functions without a DOM, then the page against a running on-site process.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { boot, disposeAll, fakeOnsiteFs, feedXml, DATA_DIR, XML_PATH, get, post } from './onsite-harness.js';
import { ODP } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

afterEach(disposeAll);

const found = (path: string) => ({ path, exists: true });
const windows = (over: Record<string, unknown> = {}) => ({
  path: 'C:/c123/offline.xml', source: 'autodetect', mode: 'auto-offline', isWindows: true,
  availablePaths: { main: found('C:/c123/main.xml'), offline: found('C:/c123/offline.xml') }, ...over,
});
const linux = (over: Record<string, unknown> = {}) => ({
  path: null, source: null, mode: 'manual', isWindows: false,
  availablePaths: { main: { path: null, exists: false }, offline: { path: null, exists: false } }, ...over,
});

describe('requests', () => {
  it('an auto mode is POST /api/config/xml with the mode and no path', () => {
    for (const mode of ['auto-offline', 'auto-main']) {
      expect(ui.xmlModeRequest(mode)).toEqual({ method: 'POST', path: '/api/config/xml', body: { mode } });
    }
  });

  it('manual carries the trimmed path', () => {
    expect(ui.xmlManualRequest('  D:/event/c123.xml ')).toEqual({ method: 'POST', path: '/api/config/xml', body: { mode: 'manual', path: 'D:/event/c123.xml' } });
  });

  it('an empty path is refused before any request', () => {
    expect(ui.xmlPathError('   ')).toBe('Please enter a path');
    expect(ui.xmlPathError('D:/x.xml')).toBeNull();
  });
});

describe('view', () => {
  it('current path and where it came from; (not set) when there is none', () => {
    expect(ui.xmlView(windows()).current).toBe('Current path: C:/c123/offline.xml (autodetect)');
    expect(ui.xmlView(linux({ path: '/data/c123.xml', source: 'manual' })).current).toBe('Current path: /data/c123.xml (manual)');
    expect(ui.xmlView(linux()).current).toBe('Current path: (not set)');
  });

  it('Windows: the three choices in order, the saved mode selected', () => {
    const v = ui.xmlView(windows());
    expect(v.choices.map((c: { label: string }) => c.label)).toEqual(['Auto - offline copy (recommended)', 'Auto - main event file', 'Manual path']);
    expect(v.choices.map((c: { mode: string }) => c.mode)).toEqual(['auto-offline', 'auto-main', 'manual']);
    expect(v.choices.find((c: { checked: boolean }) => c.checked).mode).toBe('auto-offline');
    expect(v.manualVisible).toBe(false);
  });

  it('Windows, manual mode: the path field is shown', () => {
    expect(ui.xmlView(windows({ mode: 'manual', source: 'manual' })).manualVisible).toBe(true);
  });

  it('off Windows: no auto mode is offered, only the manual field', () => {
    const v = ui.xmlView(linux());
    expect(v.choices).toEqual([]);
    expect(v.manualVisible).toBe(true);
    const html = ui.renderXmlBlock(v);
    expect(html).not.toMatch(/auto-offline|auto-main|Auto -/);
    expect(html).toContain('Set Path');
  });

  it('each auto choice shows its path: green when the file exists, red "(not found)" when it does not, "(not configured)" without a path', () => {
    const v = ui.xmlView(windows({ availablePaths: { main: { path: 'C:/c123/main.xml', exists: false }, offline: found('C:/c123/offline.xml') } }));
    const offline = v.choices[0];
    const main = v.choices[1];
    expect(offline).toMatchObject({ path: 'C:/c123/offline.xml', tone: 'success', note: '' });
    expect(main).toMatchObject({ path: 'C:/c123/main.xml', tone: 'error', note: '(not found)' });
    const none = ui.xmlView(windows({ availablePaths: { main: { path: null, exists: false }, offline: { path: null, exists: false } } }));
    expect(none.choices[0].note).toBe('(not configured)');
    const html = ui.renderXmlBlock(v);
    expect(html).toMatch(/text-success[^>]*>[^<]*offline\.xml/);
    expect(html).toMatch(/text-error[^>]*>[^<]*main\.xml[^<]*\(not found\)/);
  });

  it('paths from the server are escaped', () => {
    const html = ui.renderXmlBlock(ui.xmlView(linux({ path: '<img src=x>', source: 'manual' })));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('the server answer is rendered as it is: --xml reports manual, an auto mode that finds nothing keeps the previous file', () => {
    expect(ui.xmlView(windows({ mode: 'manual', source: 'manual', path: 'C:/cli.xml' })).current).toContain('(manual)');
    const kept = ui.xmlView(windows({ mode: 'auto-main', availablePaths: { main: { path: 'C:/c123/main.xml', exists: false }, offline: found('C:/c123/offline.xml') } }));
    expect(kept.current).toBe('Current path: C:/c123/offline.xml (autodetect)');
    expect(kept.choices.find((c: { checked: boolean }) => c.checked).mode).toBe('auto-main');
  });

  it('the manual field is filled with the current path only in manual mode', () => {
    expect(ui.renderXmlBlock(ui.xmlView(linux({ path: '/data/c123.xml', source: 'manual' })))).toContain('value="/data/c123.xml"');
    expect(ui.renderXmlBlock(ui.xmlView(windows({ mode: 'manual', source: 'manual', path: 'C:/m.xml' })))).toContain('value="C:/m.xml"');
    expect(ui.renderXmlBlock(ui.xmlView(windows()))).not.toContain('value="C:/c123/offline.xml"');
  });

  it('choosing "Manual path" before saving reveals the field without a request', () => {
    expect(ui.xmlView(windows(), { manualChosen: true })).toMatchObject({ manualVisible: true });
    expect(ui.xmlView(windows(), { manualChosen: true }).choices.find((c: { checked: boolean }) => c.checked).mode).toBe('manual');
  });
});

describe('the answer to a change', () => {
  it('200 is ok; an error answer { error } shows the server message; a body that is not JSON shows the status', () => {
    expect(ui.xmlResultView(200, { success: true, ...windows() })).toEqual({ ok: true, error: null });
    expect(ui.xmlResultView(400, { error: 'Auto modes are only available on Windows' })).toEqual({ ok: false, error: 'Auto modes are only available on Windows' });
    expect(ui.xmlResultView(502, null).error).toContain('502');
  });
});

describe('the page against a running on-site process', () => {
  it('the Sources card holds the block, and the page uses the design system for it (no inline style)', async () => {
    const env = await boot({ startAt: ODP.startAt, xml: undefined });
    const html = await (await fetch(`http://127.0.0.1:${env.h.port}/`)).text();
    const card = html.slice(html.indexOf('id="sourcesTitle"'), html.indexOf('id="diagnosticsTitle"'));
    expect(card).toContain('id="xmlBlock"');
    expect(card.indexOf('id="xmlBlock"')).toBeGreaterThan(card.indexOf('</table>'));
    expect(card).not.toContain('style=');
    expect(readFileSync(new URL('../../admin-ui/main.js', import.meta.url), 'utf8')).toContain('/api/config/xml');
  });

  it('the manual request the page builds is accepted, /api/config/xml and /api/sources report the new file', async () => {
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day, xml: undefined, fs: fakeOnsiteFs({ [`${DATA_DIR}/settings.json`]: JSON.stringify({ version: 1, xml: { mode: 'manual', path: XML_PATH } }) }) });
    await env.clock.advance(5_000);
    expect((await get(env, '/api/sources')).body.xml.state, 'precondition: the saved file is missing').toBe('reconnecting');
    const req = ui.xmlManualRequest(' /data/second.xml ');
    const r = await post(env, '/api/config/xml', req.body);
    expect(r.status).toBe(200);
    const g = (await get(env, '/api/config/xml')).body;
    expect(ui.xmlView(g).current).toBe('Current path: /data/second.xml (manual)');
    await feedXml(env, ODP.units().find((u) => u.kind === 'xml')!.rec, '/data/second.xml');
    expect((await get(env, '/api/sources')).body.xml.state, 'the new, existing file is the one being read').toBe('connected');
  });

  it('off Windows the process refuses the auto request the view does not offer', async () => {
    const env = await boot({ startAt: ODP.startAt, xml: undefined });
    const g = (await get(env, '/api/config/xml')).body;
    expect(ui.xmlView(g).choices).toEqual([]);
    const req = ui.xmlModeRequest('auto-offline');
    const r = await post(env, '/api/config/xml', req.body);
    expect(r.status).toBe(400);
    expect(ui.xmlResultView(r.status, r.body)).toMatchObject({ ok: false, error: expect.stringContaining('Windows') });
  });
});
