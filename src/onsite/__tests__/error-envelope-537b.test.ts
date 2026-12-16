/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #537 review notes, CONTRACTS §1.4: `internal-error` is always 500, and a body the server cannot read as the route's JSON is 400
 * validation-failed with details [{field:'body', issue}] (an unsupported charset or content encoding, the body-parser types `charset.unsupported`, `encoding.unsupported`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import net from 'node:net';
import { boot, disposeAll, type Env } from './onsite-harness.js';
import { ODP } from './datasets.js';
import { createRest } from '../rest.js';

afterEach(disposeAll);

/** A raw request, so that headers the fetch client would not let through can be sent. */
const send = (env: Env, head: string[], body: Buffer | string, end = true): Promise<{ status: number; body: any }> => new Promise((resolve) => {
  const s = net.connect(env.h.port, '127.0.0.1', () => {
    s.write(`${head.join('\r\n')}\r\n\r\n`);
    s.write(body);
    if (end) s.end();
  });
  let out = '';
  s.on('data', (d) => { out += d.toString(); });
  s.on('close', () => {
    const [h, ...rest] = out.split('\r\n\r\n');
    resolve({ status: Number(/HTTP\/1\.1 (\d+)/.exec(h ?? '')?.[1]), body: JSON.parse(rest.join('\r\n\r\n') || 'null') });
  });
  setTimeout(() => { s.destroy(); }, 3000);
});
const post = (env: Env, extra: string[], body: string): Promise<{ status: number; body: any }> =>
  send(env, ['POST /api/config/xml HTTP/1.1', 'Host: x', 'Connection: close', `Content-Length: ${Buffer.byteLength(body)}`, ...extra], body);

describe('#537 review: a body the server cannot read is 400 validation-failed', () => {
  it.each([
    ['an unsupported charset', ['Content-Type: application/json; charset=nonsense']],
    ['an unsupported content encoding', ['Content-Type: application/json', 'Content-Encoding: nonsense']],
  ])('%s', async (_what, extra) => {
    const env = await boot({ startAt: ODP.startAt });
    const r = await post(env, extra, '{}');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('validation-failed');
    expect(r.body.error.details).toEqual([{ field: 'body', issue: expect.any(String) }]);
  });
});

describe('#537 review: a request the stopping process no longer takes is 500, not 503', () => {
  it('answers internal-error with status 500 and a message naming no internals', async () => {
    const cx: any = { opts: {}, tail: Promise.resolve(), dead: true, log: () => undefined };
    const r = await createRest(cx).resolveFlag('flag-1', {});
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ error: { code: 'internal-error' } });
    expect(JSON.stringify(r.body)).not.toMatch(/process|queue|cx|dead/);
  });
});
