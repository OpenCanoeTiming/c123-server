/**
 * #497 (R-30, "Later: the live panel"): the Live panel of the admin page, on the routes of #494 (`GET` and `PUT /api/admin/live`, `sources.live`).
 * Evidence: the issue text (address, key shown only as set or not set, switch, state in words with pending, last accepted push, last error code;
 * no event creation) and the contract text the state comes from (DERIVATIONS §5 `live`). As admin-ui-xml-430.test.ts: exported request and view
 * functions without a DOM, then the page against a running on-site process with a stub live service.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { boot, disposeAll, get, post, put, type Env } from './onsite-harness.js';
import { feed, ODP } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

const servers: Server[] = [];
afterEach(async () => {
  await disposeAll();
  for (const s of servers.splice(0)) { s.closeAllConnections(); s.close(); }
});

interface Stub { base: string; reqs: { method: string; path: string; key: string | undefined }[]; status: number }
async function stubLive(status = 204): Promise<Stub> {
  const stub: Stub = { base: '', reqs: [], status };
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const key = req.headers['x-api-key'];
      stub.reqs.push({ method: req.method ?? '', path: req.url ?? '', key: typeof key === 'string' ? key : undefined });
      if (stub.status === 204) res.writeHead(204).end();
      else res.writeHead(stub.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: `http-${stub.status}`, message: 'stub' } }));
    });
  });
  servers.push(server);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  stub.base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return stub;
}
async function waitFor(cond: () => boolean | Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const until = Date.now() + ms;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const startEnv = (extra: object = {}): Promise<Env> => boot({ startAt: ODP.startAt, eventDate: ODP.day, ...extra });
const sourcesLive = async (env: Env) => (await get(env, '/api/sources')).body.live;
/** What the page draws from the two routes it polls. */
const panelOf = async (env: Env) => ui.liveView((await get(env, '/api/admin/live')).body, await sourcesLive(env));

const noLive = { state: 'not-configured', pendingResources: 0, lastAcceptedAt: null, lastError: null };
const setting = (over: object = {}) => ({ url: 'https://live.example/api', enabled: true, keySet: true, state: 'connected', ...over });
const live = (over: object = {}) => ({ state: 'connected', pendingResources: 0, lastAcceptedAt: '2026-12-06T10:00:00.000Z', lastError: null, ...over });

describe('requests', () => {
  it('saving is PUT /api/admin/live with the trimmed address; the key goes only when one was typed', () => {
    expect(ui.liveSaveRequest({ url: ' https://live.example/api ', apiKey: ' k-1 ', enabled: true }))
      .toEqual({ method: 'PUT', path: '/api/admin/live', body: { url: 'https://live.example/api', apiKey: 'k-1', enabled: true } });
    expect(ui.liveSaveRequest({ url: 'https://live.example/api', apiKey: '  ', enabled: false }).body)
      .toEqual({ url: 'https://live.example/api', enabled: false });
  });

  it('the switch sends the saved address and the new position, never a key', () => {
    expect(ui.liveSwitchRequest(setting(), false)).toEqual({ method: 'PUT', path: '/api/admin/live', body: { url: 'https://live.example/api', enabled: false } });
  });

  it('an empty address is refused before any request; the first save needs a key', () => {
    expect(ui.liveFormError({ url: '  ', apiKey: 'k' }, setting({ url: null, keySet: false }))).toBe('Please enter the address of the live service');
    expect(ui.liveFormError({ url: 'https://live.example/api', apiKey: '' }, setting({ url: null, keySet: false, enabled: false }))).toBe('Please enter the key');
    expect(ui.liveFormError({ url: 'https://live.example/api', apiKey: '' }, setting())).toBeNull();
  });
});

describe('view', () => {
  it('the state is the one of sources.live, in words; rejected reads as a refused key, not as connecting', () => {
    const words = (state: string) => ui.liveView(setting(), live({ state })).stateText;
    expect(words('connected')).toBe('connected');
    expect(words('rejected')).toContain('the key was refused');
    expect(words('rejected')).not.toMatch(/connecting|retrying/);
    for (const s of ['connected', 'reconnecting', 'unreachable', 'retrying', 'rejected']) expect(ui.liveView(setting(), live({ state: s })).state).toBe(s);
    expect(new Set(['reconnecting', 'unreachable', 'retrying', 'rejected'].map(words)).size).toBe(4);
  });

  it('pending resources, the last accepted push and the last error code are shown; an empty value reads as "none"', () => {
    const v = ui.liveView(setting(), live({ state: 'retrying', pendingResources: 7, lastError: { code: 'http-503', at: '2026-12-06T10:01:00.000Z' } }));
    expect(v.pending).toBe('7');
    expect(v.lastAccepted).toBe('2026-12-06T10:00:00.000Z');
    expect(v.lastError).toBe('http-503 at 2026-12-06T10:01:00.000Z');
    const none = ui.liveView(setting(), live({ lastAcceptedAt: null }));
    expect(none.lastAccepted).toBe('none');
    expect(none.lastError).toBe('none');
  });

  it('no entry: the address is empty, the key "not set", the switch off, the state "not configured"', () => {
    const v = ui.liveView({ url: null, enabled: false, keySet: false, state: 'not-configured' }, noLive);
    expect(v).toMatchObject({ url: '', keyText: 'not set', enabled: false, stateText: 'not configured' });
  });

  it('an entry that is switched off reads as off, not as not configured', () => {
    const v = ui.liveView(setting({ enabled: false, state: 'not-configured' }), noLive);
    expect(v.enabled).toBe(false);
    expect(v.stateText).toBe('switched off');
  });

  it('the key is only "set" or "not set": the key field is empty and carries no value', () => {
    const html = ui.renderLiveBlock(ui.liveView(setting(), live()));
    expect(html).toContain('set');
    expect(ui.liveView(setting(), live()).keyText).toBe('set');
    expect(html).toMatch(/<input[^>]*id="liveKeyInput"[^>]*type="password"|<input[^>]*type="password"[^>]*id="liveKeyInput"/);
    expect(html).not.toMatch(/id="liveKeyInput"[^>]*value=/);
  });

  it('values from the server are escaped', () => {
    const html = ui.renderLiveBlock(ui.liveView(setting({ url: '"><img src=x>' }), live({ lastError: { code: '<b>', at: 'x' } })));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
  });
});

describe('the answer to a change', () => {
  it('200 is ok; a validation error shows its details; a body that is not JSON shows the status', () => {
    expect(ui.liveResultView(200, setting())).toEqual({ ok: true, error: null });
    const bad = ui.liveResultView(400, { error: { code: 'validation-failed', message: 'cannot save the live setting', details: [{ field: 'url', issue: 'must be an http or https address' }] } });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('url: must be an http or https address');
    expect(ui.liveResultView(502, null).error).toContain('502');
  });
});

describe('the page against a running on-site process', () => {
  it('the page has a Live card with the block, no inline style, and the script uses the live route', async () => {
    const env = await startEnv();
    const html = await (await fetch(`http://127.0.0.1:${env.h.port}/`)).text();
    const card = html.slice(html.indexOf('id="liveTitle"'), html.indexOf('id="diagnosticsTitle"'));
    expect(card).toContain('id="liveBlock"');
    expect(card).not.toContain('style=');
    expect(readFileSync(new URL('../../admin-ui/main.js', import.meta.url), 'utf8')).toContain('/api/admin/live');
  });

  it('the key is not in the page after a save and a reload', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    const KEY = 'secret-key-0123456789';
    const req = ui.liveSaveRequest({ url: stub.base, apiKey: KEY, enabled: true });
    const r = await put(env, req.path, req.body);
    expect(r.status).toBe(200);
    expect(ui.liveResultView(r.status, r.body)).toEqual({ ok: true, error: null });
    const page = await (await fetch(`http://127.0.0.1:${env.h.port}/`)).text();
    const drawn = ui.renderLiveBlock(await panelOf(env));
    for (const text of [page, drawn]) for (let i = 0; i + 10 <= KEY.length; i++) expect(text).not.toContain(KEY.slice(i, i + 10));
    expect((await panelOf(env))).toMatchObject({ url: stub.base, keyText: 'set', enabled: true });
  });

  it('a refused key reads as "the key was refused" in the panel, and the state equals sources.live.state', async () => {
    const stub = await stubLive(403);
    const env = await startEnv();
    for (const u of ODP.units()) await feed(env, u);
    const req = ui.liveSaveRequest({ url: stub.base, apiKey: 'bad', enabled: true });
    expect((await put(env, req.path, req.body)).status).toBe(200);
    await waitFor(async () => (await sourcesLive(env)).state === 'rejected', 'rejected');
    const v = await panelOf(env);
    expect(v.state).toBe((await sourcesLive(env)).state);
    expect(v.stateText).toContain('the key was refused');
    expect(Number(v.pending)).toBeGreaterThan(0);
    expect(v.lastError).toMatch(/^http-403 at /);
  });

  it('after "start a new event" the panel shows the new event\'s empty entry, not the previous address as active', async () => {
    const stub = await stubLive();
    const env = await startEnv({ eventId: 'ev-1' });
    const req = ui.liveSaveRequest({ url: stub.base, apiKey: 'k-1', enabled: true });
    expect((await put(env, req.path, req.body)).status).toBe(200);
    expect(await panelOf(env)).toMatchObject({ url: stub.base, enabled: true });
    expect((await post(env, '/api/admin/events', { name: 'Second', eventId: 'ev-2' })).status).toBe(201);
    const v = await panelOf(env);
    expect(v).toMatchObject({ url: '', keyText: 'not set', enabled: false, stateText: 'not configured' });
    expect(ui.renderLiveBlock(v)).not.toContain(stub.base);
  });

  it('the switch the page builds turns the bridge off: nothing is sent afterwards, the key and address are kept', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    for (const u of ODP.units()) await feed(env, u);
    const save = ui.liveSaveRequest({ url: stub.base, apiKey: 'k-on', enabled: true });
    expect((await put(env, save.path, save.body)).status).toBe(200);
    await waitFor(async () => { const l = await sourcesLive(env); return l.state === 'connected' && l.pendingResources === 0; }, 'delivered');
    const off = ui.liveSwitchRequest((await get(env, '/api/admin/live')).body, false);
    expect((await put(env, off.path, off.body)).status).toBe(200);
    const v = await panelOf(env);
    expect(v).toMatchObject({ enabled: false, stateText: 'switched off', keyText: 'set', url: stub.base });
    const sent = stub.reqs.length;
    await env.clock.advance(5_000);
    await new Promise((r) => setTimeout(r, 300));
    expect(stub.reqs.length).toBe(sent);
    expect((await sourcesLive(env)).state).toBe('not-configured');
  });
});
