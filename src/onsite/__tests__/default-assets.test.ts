/**
 * RULINGS R-30, R-26: default assets (logo, partner logo, footer banner) of the on-site process. Operator-only routes outside the
 * contract, in the legacy server's shapes (tag legacy-2026, src/unified/UnifiedServer.ts: `/api/config/assets*`, `broadcastDefaultAssetsChange`;
 * src/ws/ScoreboardSession.ts: a client's own value wins over a default). Defaults reach a client only inside ConfigPush on `/ws/client`.
 * One deliberate change from legacy: a client that connects without a record of its own still gets the defaults.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { boot, del, disposeAll, get, put, type Env, type J } from './onsite-harness.js';
import { ODP } from './datasets.js';

afterEach(disposeAll);

interface Cli {
  messages: J[];
  until(pred: (m: J) => boolean): Promise<J>;
  barrier(): Promise<void>;
}
async function openClient(env: Env, clientId: string): Promise<Cli> {
  const ws = new WebSocket(`ws://127.0.0.1:${env.h.port}/ws/client?clientId=${encodeURIComponent(clientId)}`);
  const messages: J[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (d) => {
    messages.push(JSON.parse(d.toString()));
    for (const w of [...waiters]) w();
  });
  await new Promise<void>((res, rej) => {
    ws.once('open', () => { res(); });
    ws.once('error', rej);
  });
  const until = (pred: (m: J) => boolean): Promise<J> =>
    new Promise<J>((res, rej) => {
      const timer = setTimeout(() => { rej(new Error(`no matching message; got ${JSON.stringify(messages)}`)); }, 5000);
      const check = (): boolean => {
        const m = messages.find(pred);
        if (m === undefined) return false;
        clearTimeout(timer);
        res(m);
        return true;
      };
      if (!check()) {
        const w = (): void => { if (check()) waiters.splice(waiters.indexOf(w), 1); };
        waiters.push(w);
      }
    });
  const barrier = (): Promise<void> => new Promise<void>((res) => { ws.once('pong', () => { res(); }); ws.ping(); });
  env.clients.push({ messages, until, barrier, take: () => [], close: () => { ws.terminate(); } });
  return { messages, until, barrier };
}
const isPush = (m: J): boolean => m['type'] === 'ConfigPush';
const assetsOf = (m: J): unknown => (m['data'] as J)['assets'];
/** The latest ConfigPush after `n` earlier ones. */
const nextPush = async (cli: Cli, n: number): Promise<J> => {
  await cli.until(() => cli.messages.filter(isPush).length > n);
  return cli.messages.filter(isPush)[n]!;
};
const pushes = (cli: Cli): number => cli.messages.filter(isPush).length;

const LOGO = 'https://venue.example/logo.png';
const FOOTER = 'data:image/png;base64,AAAA';
const OWN_LOGO = 'http://board.example/own.png';

describe('default assets', () => {
  it('a default reaches a connected client without an override; a per-client override is not replaced by it', async () => {
    const env = await boot({ startAt: ODP.startAt });
    expect((await get(env, '/api/config/assets')).body).toEqual({
      assets: { logoUrl: null, partnerLogoUrl: null, footerImageUrl: null },
    });
    await put(env, '/api/clients/own/config', { assets: { logoUrl: OWN_LOGO } });
    const own = await openClient(env, 'own');
    await own.until(isPush);
    const plain = await openClient(env, 'plain');
    await plain.barrier();
    const nOwn = pushes(own);
    const nPlain = pushes(plain);
    const r = await put(env, '/api/config/assets', { logoUrl: LOGO, footerImageUrl: FOOTER });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, assets: { logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: FOOTER } });
    expect(assetsOf(await nextPush(plain, nPlain))).toEqual({ logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: FOOTER });
    expect(assetsOf(await nextPush(own, nOwn))).toEqual({ logoUrl: OWN_LOGO, partnerLogoUrl: null, footerImageUrl: FOOTER });
  });

  it('a key returned to not set is sent as null to a client with no value left; a client with its own value keeps it', async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/clients/own/config', { assets: { logoUrl: OWN_LOGO } });
    await put(env, '/api/config/assets', { logoUrl: LOGO, footerImageUrl: FOOTER });
    const own = await openClient(env, 'own');
    const plain = await openClient(env, 'plain');
    await own.until(isPush);
    await plain.until(isPush);
    let nOwn = pushes(own);
    let nPlain = pushes(plain);
    const d = await del(env, '/api/config/assets/footerImageUrl');
    expect(d.body).toEqual({ success: true, assets: { logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: null } });
    expect(assetsOf(await nextPush(plain, nPlain))).toEqual({ logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: null });
    expect(assetsOf(await nextPush(own, nOwn))).toEqual({ logoUrl: OWN_LOGO, partnerLogoUrl: null, footerImageUrl: null });
    nOwn = pushes(own);
    nPlain = pushes(plain);
    const p = await put(env, '/api/config/assets', { logoUrl: null });
    expect(p.body).toEqual({ success: true, assets: { logoUrl: null, partnerLogoUrl: null, footerImageUrl: null } });
    expect(assetsOf(await nextPush(plain, nPlain))).toEqual({ logoUrl: null, partnerLogoUrl: null, footerImageUrl: null });
    expect(assetsOf(await nextPush(own, nOwn))).toEqual({ logoUrl: OWN_LOGO, partnerLogoUrl: null, footerImageUrl: null });
    expect((await del(env, '/api/config/assets/bannerUrl')).status).toBe(400);
  });

  it('a client that connects without a record of its own gets the defaults', async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/config/assets', { partnerLogoUrl: LOGO });
    const fresh = await openClient(env, 'never-configured');
    expect(assetsOf(await fresh.until(isPush))).toEqual({ logoUrl: null, partnerLogoUrl: LOGO, footerImageUrl: null });
  });

  it('the defaults survive a restart of the process on the same data dir', async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/config/assets', { logoUrl: LOGO, footerImageUrl: FOOTER });
    env.h.kill();
    const again = await boot({ startAt: ODP.startAt, fs: env.fs.afterKill() });
    expect((await get(again, '/api/config/assets')).body).toEqual({
      assets: { logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: FOOTER },
    });
    const cli = await openClient(again, 'after-restart');
    expect(assetsOf(await cli.until(isPush))).toEqual({ logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: FOOTER });
  });

  it('a value that is not an http(s) URL, a data:image/ URI or null is refused with 400 { error }', async () => {
    const env = await boot({ startAt: ODP.startAt });
    for (const bad of ['ftp://venue.example/logo.png', 'logo.png', 'data:text/html,x', '', 42, 'None', 'NONE', ' none']) {
      const r = await put(env, '/api/config/assets', { logoUrl: bad });
      expect(r.status).toBe(400);
      expect(typeof (r.body as J)['error']).toBe('string');
    }
    expect((await get(env, '/api/config/assets')).body).toEqual({
      assets: { logoUrl: null, partnerLogoUrl: null, footerImageUrl: null },
    });
  });

  it('a 2 MB data URI is accepted by PUT /api/config/assets and by PUT /api/clients/{key}/config', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const big = `data:image/png;base64,${'A'.repeat(2 * 1024 * 1024)}`;
    const d = await put(env, '/api/config/assets', { footerImageUrl: big });
    expect(d.status).toBe(200);
    expect(((d.body as J)['assets'] as J)['footerImageUrl']).toBe(big);
    const c = await put(env, '/api/clients/big/config', { assets: { logoUrl: big } });
    expect(c.status).toBe(200);
  });

  it('a client that connects with no record and no defaults still gets all three keys, as null: the default graphic', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const fresh = await openClient(env, 'never-configured');
    expect(assetsOf(await fresh.until(isPush))).toEqual({ logoUrl: null, partnerLogoUrl: null, footerImageUrl: null });
  });
});

describe('"none": nothing is shown in that place', () => {
  it('a server-wide "none" is stored, read back and pushed as the literal; null and DELETE return the key to not set', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const cli = await openClient(env, 'plain');
    await cli.until(isPush);
    let n = pushes(cli);
    const r = await put(env, '/api/config/assets', { logoUrl: 'none', footerImageUrl: FOOTER });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, assets: { logoUrl: 'none', partnerLogoUrl: null, footerImageUrl: FOOTER } });
    expect(assetsOf(await nextPush(cli, n))).toEqual({ logoUrl: 'none', partnerLogoUrl: null, footerImageUrl: FOOTER });
    expect((await get(env, '/api/config/assets')).body).toEqual({
      assets: { logoUrl: 'none', partnerLogoUrl: null, footerImageUrl: FOOTER },
    });
    n = pushes(cli);
    await put(env, '/api/config/assets', { logoUrl: null });
    expect(assetsOf(await nextPush(cli, n))).toEqual({ logoUrl: null, partnerLogoUrl: null, footerImageUrl: FOOTER });
    await put(env, '/api/config/assets', { partnerLogoUrl: 'none' });
    n = pushes(cli);
    await del(env, '/api/config/assets/partnerLogoUrl');
    expect(assetsOf(await nextPush(cli, n))).toEqual({ logoUrl: null, partnerLogoUrl: null, footerImageUrl: FOOTER });
  });

  it("a client's own \"none\" wins over a server-wide image; null on the client returns to the server-wide setting", async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/config/assets', { logoUrl: LOGO });
    const cli = await openClient(env, 'own');
    await cli.until(isPush);
    const n = pushes(cli);
    const r = await put(env, '/api/clients/own/config', { assets: { logoUrl: 'none' } });
    expect(r.status).toBe(200);
    expect(assetsOf(await nextPush(cli, n))).toEqual({ logoUrl: 'none', partnerLogoUrl: null, footerImageUrl: null });
    const back = await put(env, '/api/clients/own/config', { assets: { logoUrl: null } });
    expect(back.status).toBe(200);
    expect(assetsOf(await nextPush(cli, n + 1))).toEqual({ logoUrl: LOGO, partnerLogoUrl: null, footerImageUrl: null });
  });

  it('a client record keeps "none" in its serverConfig; a value that is not none, a URL or an image is refused', async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/clients/own/config', { assets: { footerImageUrl: 'none' } });
    const list = (await get(env, '/api/clients')).body as J;
    const rec = (list['clients'] as J[]).find((c) => c['ip'] === 'own')!;
    expect(((rec['serverConfig'] as J)['assets'] as J)['footerImageUrl']).toBe('none');
    expect((await put(env, '/api/clients/own/config', { assets: { footerImageUrl: 'nothing' } })).status).toBe(400);
  });

  it('"none" survives a restart in clients.json, as the literal, for the defaults and for a client', async () => {
    const env = await boot({ startAt: ODP.startAt });
    await put(env, '/api/config/assets', { partnerLogoUrl: 'none' });
    await put(env, '/api/clients/own/config', { assets: { logoUrl: 'none' } });
    env.h.kill();
    const again = await boot({ startAt: ODP.startAt, fs: env.fs.afterKill() });
    expect((await get(again, '/api/config/assets')).body).toEqual({
      assets: { logoUrl: null, partnerLogoUrl: 'none', footerImageUrl: null },
    });
    const cli = await openClient(again, 'own');
    expect(assetsOf(await cli.until(isPush))).toEqual({ logoUrl: 'none', partnerLogoUrl: 'none', footerImageUrl: null });
  });
});
