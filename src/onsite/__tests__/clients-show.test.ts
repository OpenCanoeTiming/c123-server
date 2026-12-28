/** showClub and showNation, two optional booleans of a client's configuration (R-26: outside the contract). */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { boot, disposeAll, get, put, type J } from './onsite-harness.js';
import { ODP } from './datasets.js';

/** Every ConfigPush carries the three asset keys; none set means the board's default graphic. */
const UNSET = { logoUrl: null, partnerLogoUrl: null, footerImageUrl: null };

afterEach(disposeAll);

const firstPush = (port: number, clientId: string): Promise<J> =>
  new Promise((res, rej) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/client?clientId=${clientId}`);
    const timer = setTimeout(() => { ws.terminate(); rej(new Error('no ConfigPush')); }, 5000);
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as J;
      if (m['type'] === 'ConfigPush') { clearTimeout(timer); ws.terminate(); res(m); }
    });
    ws.on('error', rej);
  });

describe('showClub and showNation', () => {
  it('stored through the admin route, listed, pushed, and kept over a restart', async () => {
    const env = await boot({ startAt: ODP.startAt });
    expect((await put(env, '/api/clients/board-a/config', { showClub: true, showNation: false })).status).toBe(200);
    expect((await firstPush(env.h.port, 'board-a'))['data']).toEqual({ showClub: true, showNation: false, assets: UNSET });
    env.h.kill();
    const again = await boot({ startAt: ODP.startAt, fs: env.fs.afterKill() });
    const row = ((await get(again, '/api/clients')).body['clients'] as J[]).find((c) => c['configKey'] === 'board-a');
    expect(row?.['serverConfig']).toMatchObject({ showClub: true, showNation: false });
    expect((await firstPush(again.h.port, 'board-a'))['data']).toEqual({ showClub: true, showNation: false, assets: UNSET });
  });

  it('a value that is not a boolean is refused with 400 naming the field', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const r = await put(env, '/api/clients/board-b/config', { showNation: 'yes' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('showNation');
    const c = await put(env, '/api/clients/board-b/config', { showClub: 1 });
    expect(c.status).toBe(400);
    expect(JSON.stringify(c.body)).toContain('showClub');
  });

  it('a record without the fields pushes neither', async () => {
    const env = await boot({ startAt: ODP.startAt });
    expect((await put(env, '/api/clients/board-c/config', { customTitle: 'T' })).status).toBe(200);
    const data = (await firstPush(env.h.port, 'board-c'))['data'] as J;
    expect(data).toEqual({ customTitle: 'T', assets: UNSET });
    expect(data).not.toHaveProperty('showClub');
    expect(data).not.toHaveProperty('showNation');
  });
});
