/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #494: the bridge's configuration, its start-up wiring and `SourceStatus.live` (DERIVATIONS §5 `live`, §11.9 L2001-L2013; CONTRACTS §2.8
 * L859-L861; RULINGS R-30). The on-site harness with a stub live service: an in-process HTTP server that records every request (method, path,
 * `X-API-Key`) and answers as the test says. The process uses the real `fetch` against it. The evidence is the contract text the issue cites,
 * the operator actions it names ("start a new event", a return to an earlier one, a mistyped address, a wrong key) and the recorded ODP excerpt.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { boot, disposeAll, get, openWs, post, put, virtualClock, type Env, type J } from './onsite-harness.js';
import { feed, ODP } from './datasets.js';

interface Req { method: string; path: string; key: string | undefined }
type Answer = number | 'hold';
interface Stub {
  base: string;
  reqs: Req[];
  answer: (r: Req) => Answer;
  /** Answers every held request with 204. */
  release(): void;
}

const servers: Server[] = [];
afterEach(async () => {
  await disposeAll();
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

async function stubLive(answer: (r: Req) => Answer = () => 204): Promise<Stub> {
  const held: (() => void)[] = [];
  const stub: Stub = {
    base: '',
    reqs: [],
    answer,
    release() {
      for (const h of held.splice(0)) h();
    },
  };
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const key = req.headers['x-api-key'];
      const r: Req = { method: req.method ?? '', path: req.url ?? '', key: typeof key === 'string' ? key : undefined };
      stub.reqs.push(r);
      const a = stub.answer(r);
      const end = (status: number): void => {
        try {
          if (status === 204) res.writeHead(204).end();
          else res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: `http-${status}`, message: 'stub' } }));
        } catch { /* the client went away */ }
      };
      if (a === 'hold') held.push(() => { end(204); });
      else end(a);
    });
  });
  servers.push(server);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  stub.base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return stub;
}

/** Waits, in real time, for a condition on what the process did over its real sockets (a bound, not a pacing). */
async function waitFor(cond: () => boolean | Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const until = Date.now() + ms;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 300));

const liveOf = async (env: Env): Promise<J> => (await get(env, '/api/sources')).body.live;
const settled = async (env: Env): Promise<boolean> => {
  const l = await liveOf(env);
  return l.state === 'connected' && l.pendingResources === 0;
};
const startEnv = (extra: Parameters<typeof boot>[0] | object = {}): Promise<Env> =>
  boot({ startAt: ODP.startAt, eventDate: ODP.day, ...extra });
async function replay(env: Env): Promise<void> {
  for (const u of ODP.units()) await feed(env, u);
}

/** The resources the core serves now, as live paths: every Class, Entry and Attempt, and the on-course list (CONTRACTS §8.3). */
async function servedPaths(env: Env): Promise<string[]> {
  const enc = encodeURIComponent;
  const cur = (await get(env, '/api/events/current')).body;
  const out = ['/ingest/v2/oncourse'];
  for (const c of cur.classes as J[]) {
    out.push(`/ingest/v2/classes/${enc(c.classId)}`);
    for (const e of (await get(env, `/api/classes/${enc(c.classId)}/entries`)).body.entries as J[]) out.push(`/ingest/v2/entries/${enc(e.entryId)}`);
    for (const p of (await get(env, `/api/classes/${enc(c.classId)}/phases`)).body.phases as J[])
      for (const a of (await get(env, `/api/phases/${enc(p.phaseId)}/attempts`)).body.attempts as J[]) {
        const id = a.attemptId as string;
        out.push(`/ingest/v2/attempts/${enc(id.slice(0, id.lastIndexOf(':')))}/${enc(id.slice(id.lastIndexOf(':') + 1))}`);
      }
  }
  return out;
}
const putPaths = (reqs: Req[]): Set<string> => new Set(reqs.filter((r) => r.method === 'PUT').map((r) => r.path));

describe('#494 the bridge per event: settings, routes, SourceStatus.live', () => {
  it('with no entry `live` is not-configured and no request leaves', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    await replay(env);
    await settle();
    expect(await liveOf(env)).toEqual({ state: 'not-configured', pendingResources: 0, lastAcceptedAt: null, lastError: null });
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: null, enabled: false, keySet: false });
    expect(stub.reqs).toEqual([]);
  });

  it('saving an entry re-pushes the whole state with its key; GET /api/admin/live never returns the key or a part of it', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    await replay(env);
    const KEY = 'secret-key-0123456789';
    const r = await put(env, '/api/admin/live', { url: stub.base, apiKey: KEY, enabled: true });
    expect(r.status).toBe(200);
    await waitFor(() => settled(env), 'every resource accepted');
    const served = await servedPaths(env);
    expect([...putPaths(stub.reqs)]).toEqual(expect.arrayContaining(served));
    expect(stub.reqs.every((q) => q.key === KEY)).toBe(true);

    const g = await get(env, '/api/admin/live');
    expect(Object.keys(g.body).sort()).toEqual(['enabled', 'keySet', 'state', 'url']);
    expect(g.body).toMatchObject({ url: stub.base, enabled: true, keySet: true });
    const text = JSON.stringify(g.body) + JSON.stringify(r.body);
    for (let i = 0; i + 4 <= KEY.length; i++) expect(text).not.toContain(KEY.slice(i, i + 4));
  });

  it('a saved key is kept when only `enabled` changes', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'k-kept', enabled: true })).status).toBe(200);
    expect((await put(env, '/api/admin/live', { url: stub.base, enabled: false })).status).toBe(200);
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: stub.base, enabled: false, keySet: true });
    expect((await liveOf(env)).state).toBe('not-configured');
    await replay(env);
    await settle();
    const before = stub.reqs.length;
    expect((await put(env, '/api/admin/live', { url: stub.base, enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'delivery with the kept key');
    const after = stub.reqs.slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((q) => q.key === 'k-kept')).toBe(true);
  });

  it('a restart of the process keeps the entry and delivers with it', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'k-durable', enabled: true })).status).toBe(200);
    await env.h.stop();
    const env2 = await startEnv({ fs: env.fs, clock: virtualClock(env.clock.now() + 60_000) });
    expect((await get(env2, '/api/admin/live')).body).toMatchObject({ url: stub.base, enabled: true, keySet: true });
    await replay(env2);
    await waitFor(() => settled(env2), 'delivery after the restart');
    expect(stub.reqs.length).toBeGreaterThan(0);
    expect(stub.reqs.every((q) => q.key === 'k-durable')).toBe(true);
  });

  it('"start a new event" stops the bridge at once, drops what waited, and a return resumes with the earlier key and a whole re-push', async () => {
    const stub = await stubLive(() => 'hold');
    const env = await startEnv({ eventId: 'ev-1' });
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'key-ev1', enabled: true })).status).toBe(200);
    await replay(env);
    await waitFor(() => stub.reqs.length > 0, 'a request in flight');
    expect((await liveOf(env)).pendingResources).toBeGreaterThan(0);

    expect((await post(env, '/api/admin/events', { name: 'Second', eventId: 'ev-2' })).status).toBe(201);
    const switched = stub.reqs.length;
    expect(await liveOf(env)).toMatchObject({ state: 'not-configured', pendingResources: 0 });
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: null, enabled: false, keySet: false });
    stub.answer = () => 204;
    stub.release();
    await env.clock.advance(5_000); // the reader of the new event reads the snapshot
    await settle();
    expect(stub.reqs.slice(switched), 'nothing leaves for the new event without its own entry').toEqual([]);

    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'key-ev2', enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'the new event delivered');
    const second = stub.reqs.slice(switched);
    expect(second.length).toBeGreaterThan(0);
    expect(second.every((q) => q.key === 'key-ev2'), 'no request with the previous event\'s key').toBe(true);

    const back = stub.reqs.length;
    expect((await post(env, '/api/admin/events', { name: 'First', eventId: 'ev-1' })).status).toBe(201);
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: stub.base, enabled: true, keySet: true });
    await env.clock.advance(5_000);
    await waitFor(async () => (await settled(env)) && putPaths(stub.reqs.slice(back)).has('/ingest/v2/oncourse'), 'the earlier event re-pushed');
    const third = stub.reqs.slice(back);
    expect(third.every((q) => q.key === 'key-ev1')).toBe(true);
    expect([...putPaths(third)]).toEqual(expect.arrayContaining(await servedPaths(env)));
  });

  it('a disabled entry stays off after an event change and after a restart: no request leaves, `live` is not-configured (#527)', async () => {
    const stub = await stubLive();
    const env = await startEnv({ eventId: 'ev-1' });
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'k-off', enabled: false })).status).toBe(200);
    await replay(env);
    expect((await post(env, '/api/admin/events', { name: 'Second', eventId: 'ev-2' })).status).toBe(201);
    expect((await post(env, '/api/admin/events', { name: 'First', eventId: 'ev-1' })).status).toBe(201);
    expect((await get(env, '/api/admin/live')).body, 'precondition: the return reopened the disabled entry').toMatchObject({ url: stub.base, enabled: false, keySet: true });
    await env.clock.advance(5_000); // the reader of the reopened event reads the snapshot
    await settle();
    expect((await liveOf(env)).state).toBe('not-configured');
    expect(stub.reqs, 'nothing leaves after the event change').toEqual([]);

    await env.h.stop();
    const env2 = await startEnv({ fs: env.fs, clock: virtualClock(env.clock.now() + 60_000) });
    expect((await get(env2, '/api/admin/live')).body, 'precondition: the restart kept the disabled entry').toMatchObject({ url: stub.base, enabled: false, keySet: true });
    await replay(env2);
    await settle();
    expect((await liveOf(env2)).state).toBe('not-configured');
    expect(stub.reqs, 'nothing leaves after the restart').toEqual([]);
  });

  it('a saved change of `url` or `apiKey` re-pushes the whole state, not only what waited (orchestrator comment on #494, point 2)', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    await replay(env);
    expect((await put(env, '/api/admin/live', { url: `${stub.base}/a`, apiKey: 'k-1', enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'every resource accepted');
    const served = await servedPaths(env);

    const atUrl = stub.reqs.length;
    expect((await put(env, '/api/admin/live', { url: `${stub.base}/b`, enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'the whole state at the changed address');
    const urlPaths = [...putPaths(stub.reqs.slice(atUrl))].filter((p) => p.startsWith('/b/')).map((p) => p.slice('/b'.length));
    expect(urlPaths).toEqual(expect.arrayContaining(served));

    const atKey = stub.reqs.length;
    expect((await put(env, '/api/admin/live', { url: `${stub.base}/b`, apiKey: 'k-2', enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'the whole state with the new key');
    const keyed = stub.reqs.slice(atKey);
    expect(keyed.every((q) => q.key === 'k-2')).toBe(true);
    expect([...putPaths(keyed)].map((p) => p.slice('/b'.length))).toEqual(expect.arrayContaining(served));
  });

  it('a 403 turns `state` to rejected; saving a new key clears it and delivers what waited', async () => {
    const stub = await stubLive((r) => (r.key === 'good' ? 204 : 403));
    const env = await startEnv();
    await replay(env);
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'bad', enabled: true })).status).toBe(200);
    await waitFor(async () => (await liveOf(env)).state === 'rejected', 'rejected');
    const l = await liveOf(env);
    expect(l.pendingResources).toBeGreaterThan(0);
    expect(l.lastError).not.toBeNull();
    await settle();
    expect(stub.reqs).toHaveLength(1);

    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'good', enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'delivered after the new key');
    expect([...putPaths(stub.reqs.filter((q) => q.key === 'good'))]).toEqual(expect.arrayContaining(await servedPaths(env)));
  });

  it('a 404 (a mistyped address) turns `state` to rejected; saving the corrected address delivers every resource', async () => {
    const stub = await stubLive((r) => (r.path.startsWith('/good/') ? 204 : 404));
    const env = await startEnv();
    await replay(env);
    expect((await put(env, '/api/admin/live', { url: `${stub.base}/typo`, apiKey: 'k', enabled: true })).status).toBe(200);
    await waitFor(async () => (await liveOf(env)).state === 'rejected', 'rejected on 404');
    expect((await liveOf(env)).pendingResources).toBeGreaterThan(0);
    await settle();
    expect(stub.reqs).toHaveLength(1);

    expect((await put(env, '/api/admin/live', { url: `${stub.base}/good`, enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'delivered after the corrected address');
    const good = [...putPaths(stub.reqs)].filter((p) => p.startsWith('/good/')).map((p) => p.slice('/good'.length));
    expect(good).toEqual(expect.arrayContaining(await servedPaths(env)));
  });

  it('`sources.updated` follows state, error code and pending zero/non-zero, not every accepted push', async () => {
    const stub = await stubLive();
    const env = await startEnv();
    await replay(env);
    const ws = await openWs(env);
    await ws.barrier();
    ws.take();
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'k', enabled: true })).status).toBe(200);
    await waitFor(() => settled(env), 'every resource accepted');
    await ws.barrier();
    const sent = ws.take().filter((m) => m.type === 'sources.updated').map((m) => m.sources.live as J);
    expect(stub.reqs.length).toBeGreaterThan(5);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(sent[sent.length - 1]).toMatchObject({ state: 'connected', pendingResources: 0 });
    const summary = (l: J): string => `${l.state as string}|${String(l.lastError?.code)}|${l.pendingResources > 0}`;
    for (let i = 1; i < sent.length; i++) expect(summary(sent[i]!)).not.toBe(summary(sent[i - 1]!));
  });

  it('PUT /api/admin/live refuses a malformed body with 400 validation-failed', async () => {
    const env = await startEnv();
    for (const body of [{}, { url: 5, enabled: true, apiKey: 'k' }, { url: 'http://x', enabled: 'yes', apiKey: 'k' }, { url: 'http://x', enabled: true }])
      expect((await put(env, '/api/admin/live', body)).body.error?.code).toBe('validation-failed');
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: null, keySet: false });
  });
});
