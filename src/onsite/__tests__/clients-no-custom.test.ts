/** The free `custom` parameter map is gone from client records, the configuration push and the listing; a store written before still loads. */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { boot, disposeAll, fakeOnsiteFs, get, put, DATA_DIR, type J } from './onsite-harness.js';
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

describe('no custom parameter map', () => {
  it('a clients.json with a custom map in a record still loads; the push and the listing do not carry the map', async () => {
    const file = `${DATA_DIR}/clients.json`;
    const stored = { version: 1, clients: { 'board-a': { type: 'ledwall', customTitle: 'Finals', custom: { theme: 'dark' } } } };
    const env = await boot({ startAt: ODP.startAt, fs: fakeOnsiteFs({ [file]: JSON.stringify(stored) }) });
    const push = await firstPush(env.h.port, 'board-a');
    expect(push['data']).toEqual({ type: 'ledwall', customTitle: 'Finals', assets: UNSET });
    const row = ((await get(env, '/api/clients')).body['clients'] as J[]).find((c) => c['ip'] === 'board-a');
    expect(row?.['serverConfig']).not.toHaveProperty('custom');
  });

  it('a PUT body carrying custom is neither stored nor pushed', async () => {
    const file = `${DATA_DIR}/clients.json`;
    const fs = fakeOnsiteFs();
    const env = await boot({ startAt: ODP.startAt, fs });
    expect((await put(env, '/api/clients/board-b/config', { customTitle: 'X', custom: { theme: 'dark' } })).status).toBe(200);
    expect((await firstPush(env.h.port, 'board-b'))['data']).toEqual({ customTitle: 'X', assets: UNSET });
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.files.get(file) ?? '').not.toContain('theme');
  });
});
