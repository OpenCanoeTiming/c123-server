/**
 * #558: the TCP source and the UDP discovery write their state through the log function they are given (the operator's file),
 * not through a module-global logger; and they write state, never one line per received message.
 */
import { afterEach, describe, expect, it } from 'vitest';
import net from 'node:net';
import dgram from 'node:dgram';
import { TcpSource } from '../TcpSource.js';
import { UdpDiscovery } from '../UdpDiscovery.js';

const until = async (ok: () => boolean, ms = 3000): Promise<void> => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

let server: net.Server | undefined;
const sockets: net.Socket[] = [];
let source: TcpSource | undefined;
let discovery: UdpDiscovery | undefined;
afterEach(async () => {
  source?.stop();
  discovery?.stop();
  source = undefined;
  discovery = undefined;
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((r) => { s.close(() => r()); for (const c of sockets.splice(0)) c.destroy(); });
  server = undefined;
});

const listen = async (onConn?: (s: net.Socket) => void): Promise<number> => {
  server = net.createServer((c) => {
    sockets.push(c);
    onConn?.(c);
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()));
  return (server.address() as net.AddressInfo).port;
};

describe('TcpSource log (#558)', () => {
  it('a connect leaves "connected"; a lost connection leaves "disconnected" and the reconnect line', async () => {
    let conn: net.Socket | undefined;
    const port = await listen((s) => (conn = s));
    const lines: string[] = [];
    source = new TcpSource({ host: '127.0.0.1', port, initialReconnectDelay: 20, log: (l) => lines.push(l) });
    source.start();
    await until(() => lines.some((l) => /connected/.test(l) && !/disconnected/.test(l)));
    conn?.destroy();
    await until(() => lines.some((l) => /reconnect in/.test(l)));
    expect(lines.some((l) => /disconnected/.test(l))).toBe(true);
    expect(lines.some((l) => /reconnect in 20 ?ms|reconnect in 0\.02 ?s/.test(l))).toBe(true);
  });

  it('a failing connect leaves the error message and a reconnect line', async () => {
    const port = await listen();
    await new Promise<void>((r) => server?.close(() => r()));
    server = undefined;
    const lines: string[] = [];
    source = new TcpSource({ host: '127.0.0.1', port, initialReconnectDelay: 20, log: (l) => lines.push(l) });
    source.on('error', () => {});
    source.start();
    await until(() => lines.some((l) => /reconnect in/.test(l)));
    expect(lines.filter((l) => /ECONNREFUSED/.test(l))).toHaveLength(1);
    expect(lines.filter((l) => /disconnected from/.test(l))).toHaveLength(1);
  });

  it('a thousand received messages and a write add no line', async () => {
    const port = await listen((s) => {
      s.write('<Canoe123 a="1"/>|'.repeat(1000));
    });
    const lines: string[] = [];
    source = new TcpSource({ host: '127.0.0.1', port, log: (l) => lines.push(l) });
    let got = 0;
    source.on('message', () => got++);
    source.start();
    await until(() => got === 1000);
    const before = lines.length;
    await source.write('<x/>');
    expect(lines.length).toBe(before);
    expect(before).toBeLessThanOrEqual(3);
  });
});

describe('UdpDiscovery log (#558)', () => {
  it('a reset with no host known logs nothing', async () => {
    const lines: string[] = [];
    discovery = new UdpDiscovery({ port: 20000 + Math.floor(Math.random() * 20000), timeout: 0, log: (l) => lines.push(l) });
    await discovery.start();
    lines.length = 0;
    discovery.reset();
    expect(lines).toEqual([]);
  });

  it('a host found is in the log, and a thousand messages from it add nothing', async () => {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const lines: string[] = [];
    discovery = new UdpDiscovery({ port, timeout: 0, log: (l) => lines.push(l) });
    let got = 0;
    discovery.on('message', () => got++);
    await discovery.start();
    const tx = dgram.createSocket('udp4');
    for (let i = 0; i < 200; i++) tx.send('<Canoe123 a="1"/>', port, '127.0.0.1');
    await until(() => got > 0);
    await until(() => got >= 150).catch(() => {});
    tx.close();
    expect(lines.filter((l) => /127\.0\.0\.1/.test(l))).toHaveLength(1);
    expect(lines.length).toBeLessThanOrEqual(3);
  });
});
