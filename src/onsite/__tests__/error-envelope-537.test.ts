/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #537 (first two bullets), CONTRACTS §1.4: an error no route answers itself carries `{ error: { code, message, details? } }` on every path:
 * a body that cannot be read as JSON is 400 validation-failed (details `[{field:'body', issue}]`), a body larger than the server reads on the
 * route is 413 payload-too-large, anything else 500 internal-error. The operator routes keep their own `{ error: <text> }` refusals (R-26, R-30);
 * the admin page reads both shapes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, disposeAll, type Env } from './onsite-harness.js';
import { ODP } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

afterEach(disposeAll);

const envelope = (r: { status: number; body: any }, status: number, code: string, what: string): void => {
  expect(r.status, what).toBe(status);
  expect(r.body?.error?.code, what).toBe(code);
  expect(typeof r.body?.error?.message, what).toBe('string');
  expect(Object.keys(r.body), what).toEqual(['error']);
};
const raw = async (env: Env, method: string, path: string, body: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${env.h.port}${path}`, { method, headers: { 'content-type': 'application/json' }, body });
  return { status: res.status, body: await res.json() };
};

describe('#537: an error no route answers itself', () => {
  it('a body that is not JSON is 400 validation-failed with the field body, on a contract route and on operator routes', async () => {
    const env = await boot({ startAt: ODP.startAt });
    for (const [method, path] of [['POST', '/api/rebaseline'], ['PUT', '/api/clients/a/label'], ['POST', '/api/config/xml']] as const) {
      const r = await raw(env, method, path, '{not json');
      envelope(r, 400, 'validation-failed', path);
      expect(r.body.error.details, path).toEqual([{ field: 'body', issue: 'not valid JSON' }]);
    }
  });

  it('a body larger than the route reads is 413 payload-too-large without details: 1 MB on an ordinary route, 50 MB on the two image routes', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const big = JSON.stringify({ x: 'a'.repeat(1024 * 1024 + 10) });
    const r = await raw(env, 'POST', '/api/config/xml', big);
    envelope(r, 413, 'payload-too-large', 'ordinary route');
    expect(r.body.error.details).toBeUndefined();
    envelope(await raw(env, 'POST', '/api/rebaseline', big), 413, 'payload-too-large', 'contract route');
    expect((await raw(env, 'PUT', '/api/config/assets', big)).status, 'a body of 1 MB is within what the image route reads').not.toBe(413);
    const huge = JSON.stringify({ logoUrl: 'data:image/png;base64,' + 'A'.repeat(50 * 1024 * 1024 + 10) });
    envelope(await raw(env, 'PUT', '/api/config/assets', huge), 413, 'payload-too-large', 'image route');
  }, 60_000);
});

describe('#537: the admin page reads both shapes', () => {
  it('shows the text of an operator refusal and the message of the envelope', () => {
    const e413 = { error: { code: 'payload-too-large', message: 'the request body is larger than this route accepts' } };
    expect(ui.assetResult('save', 'logoUrl', 413, e413, { width: 1, height: 1 })).toEqual({ ok: false, message: e413.error.message });
    expect(ui.assetResult('save', 'logoUrl', 400, { error: 'logoUrl must be a URL' }, { width: 1, height: 1 })).toEqual({ ok: false, message: 'logoUrl must be a URL' });
    expect(ui.xmlResultView(500, { error: { code: 'internal-error', message: 'unexpected error' } })).toEqual({ ok: false, error: 'unexpected error' });
    expect(ui.xmlResultView(400, { error: 'path is required for manual mode' })).toEqual({ ok: false, error: 'path is required for manual mode' });
    expect((ui as any).clientErrorText(413, e413)).toBe(e413.error.message);
    expect((ui as any).clientErrorText(404, { error: 'No online sessions found for this IP' })).toBe('No online sessions found for this IP');
    expect((ui as any).clientErrorText(502, null)).toContain('502');
  });
});
