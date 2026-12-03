/**
 * #494 (tools project): the on-site entry `main.ts` with `--live-url` and `--live-key` pushes to live. A real child process on the recorded
 * ODP excerpt (its TCP messages from a local TCP server standing in for Canoe123, its XML snapshot in a file) and a local HTTP stub of the live
 * ingest that records every request and accepts it. The process must deliver at least one `PUT` of each kind the excerpt carries and end with
 * `pendingResources` 0 (DERIVATIONS §5 `live`, §11.9; CONTRACTS §8.3).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ODP } from './datasets.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const kids: ChildProcess[] = [];
const servers: (Server | HttpServer)[] = [];
const dirs: string[] = [];
afterAll(() => {
  for (const k of kids) k.kill('SIGKILL');
  for (const s of servers) s.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('#494 main.ts with --live-url delivers to a live stub', () => {
  it('delivers a PUT of each kind of the excerpt and ends with pendingResources 0', async () => {
    const reqs: { method: string; path: string; key: string | undefined }[] = [];
    const live = createHttpServer((req, res) => {
      req.resume();
      req.on('end', () => {
        const key = req.headers['x-api-key'];
        reqs.push({ method: req.method ?? '', path: req.url ?? '', key: typeof key === 'string' ? key : undefined });
        res.writeHead(204).end();
      });
    });
    servers.push(live);
    await new Promise<void>((r) => { live.listen(0, '127.0.0.1', r); });
    const livePort = (live.address() as { port: number }).port;

    const units = ODP.units();
    const tcpText = units.filter((u) => u.kind === 'tcp').map((u) => `${u.rec.data}|`).join('');
    const tcp = createServer((sock) => {
      sock.on('error', () => {}); // Windows reports the kill of the child as ECONNRESET on this side (issue #324)
      sock.write(tcpText);
    });
    servers.push(tcp);
    await new Promise<void>((r) => { tcp.listen(0, '127.0.0.1', r); });
    const tcpPort = (tcp.address() as { port: number }).port;

    const dir = mkdtempSync(join(tmpdir(), 'onsite-live-'));
    dirs.push(dir);
    const xml = join(dir, 'c123.xml');
    writeFileSync(xml, ODP.xmlRec().data);
    const proc = spawn(process.execPath, ['--import', 'tsx', join(root, 'src/onsite/main.ts'), '--port', '0', '--data-dir', join(dir, 'data'),
      '--event-id', 'ev-live', '--tcp-host', '127.0.0.1', '--tcp-port', String(tcpPort), '--xml', xml, '--xml-poll-seconds', '1',
      '--event-date', ODP.day, '--no-discovery', '--live-url', `http://127.0.0.1:${livePort}`, '--live-key', 'k-real'],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
    kids.push(proc);
    const port = await new Promise<number>((res, rej) => {
      let buf = '';
      const t = setTimeout(() => { rej(new Error('no `listening <port>` line')); }, 60_000);
      proc.stdout!.on('data', (d: Buffer) => { buf += d.toString(); const m = /listening (\d+)/.exec(buf); if (m) { clearTimeout(t); res(Number(m[1])); } });
      proc.on('exit', (c) => { clearTimeout(t); rej(new Error(`exited ${String(c)}`)); });
    });

    const KINDS = ['classes', 'courses', 'phases', 'entries', 'attempts', 'oncourse'];
    const kindOf = (path: string): string => path.replace(/^\/ingest\/v2\//, '').split('/')[0] ?? '';
    let status: { state?: string; pendingResources?: number } = {};
    const deadline = Date.now() + 60_000;
    for (;;) {
      status = ((await (await fetch(`http://127.0.0.1:${port}/api/sources`)).json()) as { live: typeof status }).live;
      const seen = new Set(reqs.filter((r) => r.method === 'PUT').map((r) => kindOf(r.path)));
      if (KINDS.every((k) => seen.has(k)) && status.state === 'connected' && status.pendingResources === 0) break;
      if (Date.now() > deadline) break;
      await sleep(200);
    }
    const seen = new Set(reqs.filter((r) => r.method === 'PUT').map((r) => kindOf(r.path)));
    expect([...seen]).toEqual(expect.arrayContaining(KINDS));
    expect(reqs.every((r) => r.key === 'k-real')).toBe(true);
    expect(status).toMatchObject({ state: 'connected', pendingResources: 0 });
  }, 120_000);
});
