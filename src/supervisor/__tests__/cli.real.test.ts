/**
 * #464 (tools project, real processes, Linux and windows-latest): `node dist/cli.js`, the way `npm start`, the bin and the installed launcher
 * start the server, runs the supervisor with the on-site process. Against a silent stub TCP source, with `--no-tray`, a temporary data dir and a
 * free port: `/api/discover` answers as c123-server, the admin page and its script are served, an event was minted, the legacy-only
 * `/api/status` is 404, `settings.json`, `event.json` and `onsite.log` are in the given data dir, a killed child is brought back, and the stop
 * request ends both processes. An unknown flag exits 2 with the usage; `-v` prints the package version.
 * Needs `npm run build` first (the build job builds before testing; the windows job has a build step for this file).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CLI = join(root, 'dist/cli.js');
const VERSION = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;

const kids: ChildProcess[] = [];
const pids: number[] = [];
const dirs: string[] = [];
let stub: Server | undefined;
const sockets: Socket[] = [];

beforeAll(() => {
  if (!existsSync(CLI)) throw new Error('dist/cli.js is missing: run `npm run build` before this test');
});
afterAll(async () => {
  for (const p of pids.splice(0)) kill(p);
  for (const k of kids.splice(0)) k.kill('SIGKILL');
  for (const s of sockets.splice(0)) s.destroy();
  await new Promise<void>((r) => (stub ? stub.close(() => r()) : r()));
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function kill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const tmp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};
const freePort = (): Promise<number> =>
  new Promise((res) => {
    const s = createServer();
    s.listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => Promise<T | undefined>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f().catch(() => undefined);
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const exitOf = (p: ChildProcess, ms = 30_000): Promise<number | null> =>
  new Promise((res, rej) => {
    if (p.exitCode !== null) return res(p.exitCode);
    const t = setTimeout(() => rej(new Error('the process did not exit')), ms);
    p.on('exit', (c) => {
      clearTimeout(t);
      res(c);
    });
  });
const run = (args: string[]): { proc: ChildProcess; out: () => string; err: () => string } => {
  const proc = spawn(process.execPath, [CLI, ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(proc);
  let out = '';
  let err = '';
  proc.stdout!.on('data', (d: Buffer) => (out += d.toString()));
  proc.stderr!.on('data', (d: Buffer) => (err += d.toString()));
  return { proc, out: () => out, err: () => err };
};

describe('the production entry dist/cli.js starts the supervisor and the on-site process (#464)', () => {
  it('an unknown flag exits 2 with the usage', async () => {
    const r = run(['--bogus']);
    expect(await exitOf(r.proc)).toBe(2);
    expect(r.err()).toMatch(/--bogus/);
    expect(r.err()).toMatch(/--server-port/);
  }, 60_000);

  it('-v prints the package version', async () => {
    const r = run(['-v']);
    expect(await exitOf(r.proc)).toBe(0);
    expect(r.out()).toContain(VERSION);
  }, 60_000);

  it('serves the new line from the given data dir, survives a killed child, and the stop request ends both processes', async () => {
    stub = createServer((s) => {
      sockets.push(s);
      s.on('error', () => undefined);
    });
    const tcpPort = await new Promise<number>((res) => stub!.listen(0, '127.0.0.1', () => res((stub!.address() as { port: number }).port)));
    const dir = tmp('cli-real-');
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const r = run(['--no-tray', '--data-dir', dir, '--server-port', String(port), '--host', '127.0.0.1', '--port', String(tcpPort)]);
    const childPid = (): number | undefined => {
      const all = [...r.out().matchAll(/start child pid (\d+)/g)];
      return all.length === 0 ? undefined : Number(all.at(-1)![1]);
    };

    const discover = await until('/api/discover', async () => {
      const res = await fetch(`${base}/api/discover`);
      return res.ok ? ((await res.json()) as { service: string; port: number }) : undefined;
    });
    expect(discover).toMatchObject({ service: 'c123-server', port });
    // the legacy server answers this route; the on-site process does not
    expect((await fetch(`${base}/api/status`)).status).toBe(404);
    for (const f of ['event.json', 'onsite.log']) expect(existsSync(join(dir, f)), f).toBe(true);

    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/<html/i);
    const script = await fetch(`${base}/admin-ui/main.js`);
    expect(script.status).toBe(200);
    expect((await script.text()).length).toBeGreaterThan(0);

    const current = await until('/api/events/current', async () => {
      const res = await fetch(`${base}/api/events/current`);
      return res.ok ? ((await res.json()) as { event: { eventId: string } }) : undefined;
    });
    expect(current.event.eventId).toEqual(expect.any(String));

    // the operator picks the XML file: the setting is saved in the given data dir
    const xml = join(dir, 'results.xml');
    const saved = await fetch(`${base}/api/config/xml`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: xml }),
    });
    expect(saved.status).toBe(200);
    for (const f of ['settings.json', 'event.json', 'onsite.log']) expect(existsSync(join(dir, f)), f).toBe(true);
    // the TCP source given by --host/--port was dialled
    await until('the stub TCP source to be dialled', async () => (sockets.length > 0 ? true : undefined));

    const first = await until('the child pid', async () => childPid());
    pids.push(first);
    kill(first);
    const second = await until('a restarted child', async () => {
      const p = childPid();
      return p !== undefined && p !== first ? p : undefined;
    });
    pids.push(second);
    await until('/api/discover again', async () => ((await fetch(`${base}/api/discover`)).ok ? true : undefined));
    expect((await (await fetch(`${base}/api/events/current`)).json()) as unknown).toMatchObject({ event: { eventId: current.event.eventId } });
    expect(((await (await fetch(`${base}/api/config/xml`)).json()) as { path: string }).path).toBe(xml);
    expect((await fetch(`${base}/`)).status).toBe(200);

    if (process.platform === 'win32') {
      // no SIGTERM on Windows: the supervisor ends hard and the child stops on the IPC disconnect
      r.proc.kill();
      await exitOf(r.proc);
    } else {
      r.proc.kill('SIGTERM');
      expect(await exitOf(r.proc)).toBe(0);
    }
    await until('the child to end', async () => (alive(second) ? undefined : true), 20_000);
    expect(existsSync(join(dir, 'supervisor.log'))).toBe(true);
  }, 180_000);
});
