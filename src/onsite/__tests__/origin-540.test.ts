/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #540: a page from another origin calls only the routes of boards and tablets (CONTRACTS §7 intro, the table of four groups; §1.4
 * `forbidden`). The case of the issue: a page from another origin sends `PUT /api/admin/live` with an address of its choosing, so that the
 * stored key would be sent there. Requests go through `node:http`, so the test sets `Origin` and `Host` exactly as a browser would.
 * The streams `/ws` and `/ws/client` are not checked (the contract's third row) and are not tested here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { boot, disposeAll, get, type Env } from './onsite-harness.js';
import { ODP } from './datasets.js';

afterEach(disposeAll);

interface Raw { status: number; headers: http.IncomingHttpHeaders; body: any }
interface Opts { origin?: string; headers?: Record<string, string>; body?: unknown }

function send(env: Env, method: string, path: string, o: Opts = {}): Promise<Raw> {
  const payload = o.body === undefined ? undefined : JSON.stringify(o.body);
  const headers: Record<string, string> = {
    ...(payload !== undefined ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) } : {}),
    ...(o.origin !== undefined ? { origin: o.origin } : {}),
    ...o.headers,
  };
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: env.h.port, method, path, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => { text += d; });
      res.on('end', () => {
        let body: any = text;
        try { body = JSON.parse(text); } catch { /* html or empty */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
      });
    });
    r.on('error', reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}
const preflight = (env: Env, path: string, origin: string, method: string, reqHeaders?: string): Promise<Raw> =>
  send(env, 'OPTIONS', path, {
    origin,
    headers: { 'access-control-request-method': method, ...(reqHeaders !== undefined ? { 'access-control-request-headers': reqHeaders } : {}) },
  });

const corsHeaders = (r: Raw): string[] => Object.keys(r.headers).filter((h) => h.startsWith('access-control-'));
/** The server's own origin: host and port equal to the request's `Host` (node:http sends `Host: 127.0.0.1:<port>`). */
const own = (env: Env): string => `http://127.0.0.1:${env.h.port}`;
/** Origins of another page: another host, another port on the same host, a file (`null`). */
const foreignOrigins = (env: Env): string[] => ['http://board.example:8080', `http://127.0.0.1:${env.h.port + 1}`, 'null'];
const FOREIGN = 'http://board.example:8080';

const startEnv = (): Promise<Env> => boot({ startAt: ODP.startAt, eventDate: ODP.day });

function expectForbidden(r: Raw, what: string): void {
  expect(r.status, what).toBe(403);
  expect(r.body?.error?.code, what).toBe('forbidden');
  expect(typeof r.body?.error?.message, what).toBe('string');
  expect(r.body?.error?.details, what).toBeUndefined();
  expect(corsHeaders(r), what).toEqual([]);
}

const READS = [
  '/api/discover',
  '/api/events/current',
  '/api/classes/K1M/phases',
  '/api/classes/K1M/entries',
  '/api/classes/K1M/standings',
  '/api/phases/K1M_ST_BR1_6/attempts',
  '/api/phases/K1M_ST_BR1_6/checks',
  '/api/oncourse',
  '/api/writes/w-unknown',
  '/health',
];

const WRITES: { method: string; path: string; body: unknown; headers?: Record<string, string> }[] = [
  { method: 'POST', path: '/api/attempts/K1M_ST_BR1_6/999/penalty', body: { gate: 1, value: 2 }, headers: { 'idempotency-key': 'k-540-1' } },
  { method: 'PUT', path: '/api/attempts/K1M_ST_BR1_6/999/checks/1', body: { valueAtCheck: 2 } },
  { method: 'DELETE', path: '/api/attempts/K1M_ST_BR1_6/999/checks/1', body: undefined },
  { method: 'POST', path: '/api/attempts/K1M_ST_BR1_6/999/flags', body: { gate: 1, comment: 'x' }, headers: { 'idempotency-key': 'k-540-2' } },
  { method: 'POST', path: '/api/flags/flag-unknown/resolution', body: {} },
];

/** Every other route: the operator's routes and the routes that read or change the server's own settings (the last row of the table). */
const CLOSED: { method: string; path: string; body?: unknown }[] = [
  { method: 'GET', path: '/api/sources' },
  { method: 'GET', path: '/api/diagnostics' },
  { method: 'POST', path: '/api/rebaseline', body: { scope: { kind: 'phase', phaseId: 'K1M_NONE' } } },
  { method: 'GET', path: '/api/logs' },
  { method: 'GET', path: '/api/admin/live' },
  { method: 'GET', path: '/api/admin/events/current' },
  { method: 'PATCH', path: '/api/admin/events/current', body: { name: 'Renamed by a page' } },
  { method: 'GET', path: '/api/admin/xml-mismatch' },
  { method: 'GET', path: '/api/clients' },
  { method: 'PUT', path: '/api/clients/10.0.0.9/label', body: { label: 'from a page' } },
  { method: 'PUT', path: '/api/clients/10.0.0.9/config', body: {} },
  { method: 'POST', path: '/api/clients/10.0.0.9/refresh', body: {} },
  { method: 'DELETE', path: '/api/clients/10.0.0.9' },
  { method: 'POST', path: '/api/broadcast/refresh', body: {} },
  { method: 'GET', path: '/api/config/assets' },
  { method: 'PUT', path: '/api/config/assets', body: {} },
  { method: 'DELETE', path: '/api/config/assets/logoUrl' },
  { method: 'GET', path: '/api/config/xml' },
  { method: 'POST', path: '/api/config/xml', body: {} },
  { method: 'GET', path: '/' },
  // last: with the server's own origin it starts a new event
  { method: 'POST', path: '/api/admin/events', body: { name: 'Started by a page' } },
];

describe('#540 the reads of boards and tablets', () => {
  it('a request from another origin is answered as without one, with Access-Control-Allow-Origin: *', async () => {
    const env = await startEnv();
    for (const path of READS) {
      const plain = await send(env, 'GET', path);
      for (const origin of foreignOrigins(env)) {
        const r = await send(env, 'GET', path, { origin });
        expect(r.status, `${path} from ${origin}`).toBe(plain.status);
        expect(r.body, `${path} from ${origin}`).toEqual(plain.body);
        expect(r.headers['access-control-allow-origin'], `${path} from ${origin}`).toBe('*');
      }
      const mine = await send(env, 'GET', path, { origin: own(env) });
      expect(mine.status, `${path} from the own origin`).toBe(plain.status);
    }
  });

  it('a preflight from another origin allows GET and no request header', async () => {
    const env = await startEnv();
    for (const path of READS) {
      const r = await preflight(env, path, FOREIGN, 'GET');
      expect(r.status, path).toBeLessThan(300);
      expect(r.headers['access-control-allow-origin'], path).toBe('*');
      expect(r.headers['access-control-allow-methods'], path).toBe('GET');
      expect(r.headers['access-control-allow-headers'], path).toBeUndefined();
    }
  });
});

describe("#540 the tablet's writes", () => {
  it('a preflight from another origin allows exactly POST, PUT, DELETE and Content-Type, Idempotency-Key', async () => {
    const env = await startEnv();
    for (const w of WRITES) {
      const r = await preflight(env, w.path, FOREIGN, w.method, 'content-type,idempotency-key');
      const what = `${w.method} ${w.path}`;
      expect(r.status, what).toBeLessThan(300);
      expect(r.headers['access-control-allow-origin'], what).toBe('*');
      expect(r.headers['access-control-allow-methods'], what).toBe('POST, PUT, DELETE');
      expect(r.headers['access-control-allow-headers'], what).toBe('Content-Type, Idempotency-Key');
    }
  });

  it('the request from another origin reaches the route: the same answer as without Origin, with Access-Control-Allow-Origin: *', async () => {
    const env = await startEnv();
    for (const w of WRITES) {
      const what = `${w.method} ${w.path}`;
      const plain = await send(env, w.method, w.path, { body: w.body, headers: w.headers ?? {} });
      expect(plain.status, what).not.toBe(403);
      const r = await send(env, w.method, w.path, { origin: FOREIGN, body: w.body, headers: w.headers ?? {} });
      expect(r.status, what).toBe(plain.status);
      expect(r.body, what).toEqual(plain.body);
      expect(r.headers['access-control-allow-origin'], what).toBe('*');
    }
  });
});

describe('#540 every other route answers only the server own origin', () => {
  it('the case of the issue: a PUT /api/admin/live from another origin with a new url and no apiKey is refused, the stored setting unchanged', async () => {
    const env = await startEnv();
    const saved = await send(env, 'PUT', '/api/admin/live', {
      origin: own(env),
      body: { url: 'http://live.example', apiKey: 'k-stored', enabled: false },
    });
    expect(saved.status).toBe(200);
    expect(corsHeaders(saved)).toEqual([]);
    const before = (await get(env, '/api/admin/live')).body;
    expect(before).toMatchObject({ url: 'http://live.example', enabled: false, keySet: true });

    for (const origin of foreignOrigins(env)) {
      const r = await send(env, 'PUT', '/api/admin/live', { origin, body: { url: 'http://attacker.example', enabled: true } });
      expectForbidden(r, `from ${origin}`);
    }
    expect((await get(env, '/api/admin/live')).body).toEqual(before);
  });

  it('the same request with the server own origin or with no Origin works as before', async () => {
    const env = await startEnv();
    const a = await send(env, 'PUT', '/api/admin/live', { origin: own(env), body: { url: 'http://a.example', apiKey: 'k', enabled: false } });
    expect(a.status).toBe(200);
    expect(corsHeaders(a)).toEqual([]);
    const b = await send(env, 'PUT', '/api/admin/live', { body: { url: 'http://b.example', enabled: false } });
    expect(b.status).toBe(200);
    expect(corsHeaders(b)).toEqual([]);
    expect((await get(env, '/api/admin/live')).body).toMatchObject({ url: 'http://b.example', keySet: true });
  });

  it('a preflight from another origin is refused', async () => {
    const env = await startEnv();
    const r = await preflight(env, '/api/admin/live', FOREIGN, 'PUT', 'content-type');
    expectForbidden(r, 'OPTIONS /api/admin/live');
  });

  it('table: each route refuses another origin with 403 forbidden before it acts, its preflight too; own origin and no Origin are answered without CORS headers', async () => {
    const env = await startEnv();
    const eventBefore = (await get(env, '/api/admin/events/current')).body;
    for (const c of CLOSED) {
      const what = `${c.method} ${c.path}`;
      for (const origin of foreignOrigins(env))
        expectForbidden(await send(env, c.method, c.path, { origin, body: c.body }), `${what} from ${origin}`);
      expectForbidden(await preflight(env, c.path, FOREIGN, c.method, 'content-type'), `OPTIONS ${what}`);
    }
    expect((await get(env, '/api/admin/events/current')).body).toEqual(eventBefore);
    expect(((await get(env, '/api/clients')).body).clients).toEqual([]);

    for (const c of CLOSED) {
      const what = `${c.method} ${c.path}`;
      for (const origin of [own(env), undefined]) {
        const r = await send(env, c.method, c.path, { ...(origin !== undefined ? { origin } : {}), body: c.body });
        expect(r.status, `${what} from ${origin ?? 'no Origin'}`).not.toBe(403);
        expect(corsHeaders(r), `${what} from ${origin ?? 'no Origin'}`).toEqual([]);
      }
    }
  });

  it('a route the table does not name behaves as the closed group', async () => {
    const env = await startEnv();
    for (const [method, path] of [['GET', '/api/unknown'], ['POST', '/api/discover'], ['PUT', '/api/oncourse'], ['GET', '/api/attempts/K1M_ST_BR1_6/999/penalty']] as const) {
      const what = `${method} ${path}`;
      expectForbidden(await send(env, method, path, { origin: FOREIGN, body: method === 'GET' ? undefined : {} }), what);
      const plain = await send(env, method, path, { body: method === 'GET' ? undefined : {} });
      expect(plain.status, what).toBe(404);
      expect(corsHeaders(plain), what).toEqual([]);
    }
    expectForbidden(await preflight(env, '/api/unknown', FOREIGN, 'GET'), 'OPTIONS /api/unknown');
  });
});
