/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #212 row 12, #446 (tier 4, tools project; TEST-ARCHITECTURE §3.4): the on-site process against `player.js`, fed the recorded nkz-19so stream: a penalty write on an
 * Attempt that has left the on-course set gives 202 and `write.updated{pending}` on `/ws`, the correction command reaches the player's TCP side byte-exact, and the
 * player's write echo (c123-protocol-docs#19) resolves it: `write.updated{confirmed}` and the Attempt's gate holding the written value. With the echo switched off
 * (`POST /echo {"mode":"off"}`) a second write stays `pending` and no later message resolves it (CONTRACTS §2.9: no state is reached by the passage of time alone).
 *
 * The player reports how many commands it received (`/status.writes`), not their bytes. The bytes are therefore observed by a transparent recording proxy placed on the
 * TCP path between the process and the player (it forwards every byte both ways and keeps what the process sent).
 *
 * The excerpt is nkz-19so C1M_BR1_19 bib 7 (a recorded run 10:46:59, finish 10:48:37, closure 20 s later) cut with tools/extract-excerpt.js; the process runs on the
 * player's clock exactly as in onsite-process.test.ts (--clock-rate, --clock-origin, --clock-wait-stdin, player --start-paused).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PD = process.env.C123_PROTOCOL_DOCS ?? path.join(ROOT, '..', 'c123-protocol-docs');
const REC = path.join(PD, 'recordings/.cache/2026-09-19-2026-nkz-19so');
const PLAYER = path.join(PD, 'tools/player.js');
const EXTRACT = path.join(PD, 'tools/extract-excerpt.js');
const HAVE = [REC, PLAYER, EXTRACT].every((p) => existsSync(p));
const FROM = '2026-09-19T10:46:30.000Z';
const TO = '2026-09-19T10:49:40.000Z';
const PHASE = 'C1M_BR1_19';
const BIB = '7';

const dirs: string[] = [];
const children: ChildProcess[] = [];
const servers: Server[] = [];
const sockets: Socket[] = [];
afterAll(() => {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  for (const s of sockets) s.destroy();
  for (const s of servers) s.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => { const d = mkdtempSync(path.join(tmpdir(), 'onsite-write-')); dirs.push(d); return d; };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const freePort = (): Promise<number> => new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => { res(p); }); }); s.on('error', rej); });

function globalMs(iso: string): number {
  const m = JSON.parse(readFileSync(path.join(REC, 'manifest.json'), 'utf8')) as { chunks: { startTime: string; endTime: string; startOffset: number }[] };
  const t = Date.parse(iso);
  const c = m.chunks.find((k) => Date.parse(k.startTime) <= t && t <= Date.parse(k.endTime));
  if (c === undefined) throw new Error(`no chunk holds ${iso}`);
  return c.startOffset + (t - Date.parse(c.startTime));
}
function firstInstant(dir: string): string {
  const m = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { chunks: { file: string }[] };
  for (const c of m.chunks) {
    const lines = readFileSync(path.join(dir, c.file), 'utf8').split('\n');
    const base = Date.parse((JSON.parse(lines[0]!) as { _meta: { startTime: string } })._meta.startTime);
    for (const l of lines.slice(1)) {
      if (!l.includes('"src":"tcp"') && !l.includes('"type":"XmlSnapshot"')) continue;
      return new Date(base + (JSON.parse(l) as { ts: number }).ts).toISOString();
    }
  }
  throw new Error('the excerpt holds no tcp or xml record');
}

/** A transparent TCP proxy: forwards both ways and keeps what the client (the process) sent towards the server (the player). */
async function recordingProxy(target: number): Promise<{ port: number; toPlayer: () => string }> {
  const chunks: Buffer[] = [];
  const server = createServer((client) => {
    sockets.push(client);
    const up = connect(target, '127.0.0.1');
    sockets.push(up);
    client.on('data', (d) => { chunks.push(Buffer.from(d)); up.write(d); });
    up.on('data', (d) => client.write(d));
    client.on('close', () => up.destroy());
    up.on('close', () => client.destroy());
    client.on('error', () => undefined);
    up.on('error', () => undefined);
  });
  servers.push(server);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  return { port: (server.address() as { port: number }).port, toPlayer: () => Buffer.concat(chunks).toString('utf8') };
}

describe.skipIf(!HAVE)('row 12: the real process against player.js (TEST-ARCHITECTURE §3.4)', () => {
  it('a penalty write on an Attempt that has left the on-course set: 202 and write.updated pending on /ws, the correction command byte-exact on the player\'s TCP side; the echo confirms it, and with the echo off a write stays pending', async () => {
    const dir = path.join(tmp(), 'excerpt');
    const cut = spawnSync(process.execPath, [EXTRACT, REC, '--output', dir, '--from', String(globalMs(FROM)), '--to', String(globalMs(TO)), '--label', 'onsite-write'], { encoding: 'utf8', timeout: 120_000 });
    expect(cut.status, cut.stderr).toBe(0);
    const work = tmp();
    const xmlOut = path.join(work, 'c123.xml');
    const [playerPort, controlPort] = [await freePort(), await freePort()];
    const proxy = await recordingProxy(playerPort);
    const player = spawn(process.execPath, [PLAYER, dir, '--speed', '10', '--port', String(playerPort), '--control-port', String(controlPort), '--no-udp', '--no-cis', '--start-paused', '--xml-out', xmlOut], { stdio: 'ignore' });
    children.push(player);
    const status = async (): Promise<any> => { try { return await (await fetch(`http://127.0.0.1:${controlPort}/status`)).json(); } catch { return undefined; } };
    const control = async (cmd: string): Promise<void> => { await fetch(`http://127.0.0.1:${controlPort}/${cmd}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); };
    for (let i = 0; i < 100 && (await status()) === undefined; i++) await sleep(100);
    const proc = spawn(process.execPath, ['--import', 'tsx', path.join(ROOT, 'src/onsite/main.ts'), '--port', '0', '--data-dir', path.join(work, 'data'), '--event-id', 'ev-t4w',
      '--tcp-host', '127.0.0.1', '--tcp-port', String(proxy.port), '--xml', xmlOut, '--xml-poll-seconds', '5', '--clock-rate', '10', '--clock-origin', firstInstant(dir), '--clock-wait-stdin',
      '--zone', 'Europe/Prague', '--event-date', '2026-09-19', '--external-id-scheme', 'replay', '--no-discovery'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] });
    children.push(proc);
    const port = await new Promise<number>((res, rej) => {
      let buf = '';
      const t = setTimeout(() => { rej(new Error('the process never announced `listening <port>`')); }, 60_000);
      proc.stdout!.on('data', (d: Buffer) => { buf += d.toString(); const m = /listening (\d+)/.exec(buf); if (m) { clearTimeout(t); res(Number(m[1])); } });
      proc.on('exit', (c) => { clearTimeout(t); rej(new Error(`the process exited ${String(c)} before listening`)); });
    });
    for (let i = 0; i < 200 && (await status())?.clients?.tcp !== 1; i++) await sleep(50);
    expect((await status())?.state, 'player --start-paused: paused while the client is connected').toBe('paused');
    proc.stdin!.write('play\n');
    await control('play');
    for (let i = 0; i < 1200; i++) { const s = await status(); if (s?.state === 'stopped' && s.stats?.messagesSent > 0) break; await sleep(250); }
    // settle: the last poll of the snapshot, the closure of the run
    const base = `http://127.0.0.1:${port}`;
    const getJson = async (p: string): Promise<any> => (await fetch(base + p)).json();
    let onCourse: string[] = [`${PHASE}:${BIB}`];
    for (let i = 0; i < 60 && onCourse.includes(`${PHASE}:${BIB}`); i++) { await sleep(500); onCourse = (await getJson('/api/oncourse')).attempts.map((a: any) => a.attemptId); }
    const attempt = (await getJson(`/api/phases/${PHASE}/attempts`)).attempts.find((a: any) => a.attemptId === `${PHASE}:${BIB}`);
    expect(attempt?.status?.value, 'precondition: bib 7 finished and has left the on-course set').toBe('finished');
    expect(onCourse).not.toContain(`${PHASE}:${BIB}`);
    expect(attempt.gates.state, 'precondition: the snapshot bound the course').toBe('known');
    const instance = (await getJson('/api/sources')).tcp.upstreamInstance as string;
    expect(['main', 'backup']).toContain(instance);

    const gatePenalty = (a: any, gate: number): number | null | undefined => a?.gates?.value?.find((g: any) => g.number === gate)?.penalty;
    expect(gatePenalty(attempt, 1), 'precondition: the recorded gate 1 is not the value written').not.toBe(2);
    expect(gatePenalty(attempt, 2), 'precondition: the recorded gate 2 is not the value written').not.toBe(50);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: any[] = [];
    ws.on('message', (d) => { messages.push(JSON.parse(d.toString())); });
    await new Promise<void>((r, j) => { ws.once('open', () => { r(); }); ws.once('error', j); });
    await sleep(300);
    const system = instance === 'main' ? 'Main' : 'Backup';
    const updates = (writeId: string): any[] => messages.filter((m) => m.type === 'write.updated' && m.write?.writeId === writeId).map((m) => m.write);
    const write = async (key: string, gate: number, value: number | null): Promise<any> => {
      const before = proxy.toPlayer();
      const res = await fetch(`${base}/api/attempts/${PHASE}/${BIB}/penalty`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ gate, value }) });
      const text = await res.text();
      expect(res.status, `POST penalty: ${text.slice(0, 200)}`).toBe(202);
      const body: any = JSON.parse(text);
      expect(body).toMatchObject({ status: 'pending', target: { phaseId: PHASE, bib: BIB, field: 'gate-penalty' }, requestedValue: { gate, value } });
      for (let i = 0; i < 60 && updates(body.writeId).length === 0; i++) await sleep(100);
      expect(updates(body.writeId)[0], 'the first write.updated of the write').toMatchObject({ writeId: body.writeId, status: 'pending' });
      for (let i = 0; i < 60 && proxy.toPlayer() === before; i++) await sleep(100);
      expect(proxy.toPlayer().slice(before.length), 'the compact PenaltyCorrection, | terminated, addressed to the instance upstream states').toMatch(
        new RegExp(`^<Canoe123 System="${system}"><PenaltyCorrection RaceId="${PHASE}" Bib="${BIB}" Gate="${gate}" Value="${value ?? ''}" ?/></Canoe123>\\|$`));
      return body;
    };

    // echo on (the player's default): the echo confirms the write
    expect((await status())?.writes, 'the player emulates the write echo, on by default').toMatchObject({ echo: 'on', commands: 0 });
    const first = await write('it-1', 1, 2);
    for (let i = 0; i < 100 && !updates(first.writeId).some((w) => w.status !== 'pending'); i++) await sleep(100);
    expect((await status())?.writes, 'the player applied the command').toMatchObject({ commands: 1, applied: 1, ignored: 0 });
    expect(updates(first.writeId).find((w) => w.status !== 'pending'), 'the echo resolves the write').toMatchObject({ writeId: first.writeId, status: 'confirmed' });
    expect((await getJson(`/api/writes/${first.writeId}`))).toMatchObject({ status: 'confirmed' });
    const confirmed = (await getJson(`/api/phases/${PHASE}/attempts`)).attempts.find((a: any) => a.attemptId === `${PHASE}:${BIB}`);
    expect(gatePenalty(confirmed, 1), 'the Attempt\'s gate holds the written value').toBe(2);

    // a clear through the echo: the command carries Value="" and the player answers with a blank cell
    const clear = await write('it-clear', 1, null);
    for (let i = 0; i < 100 && !updates(clear.writeId).some((w) => w.status !== 'pending'); i++) await sleep(100);
    expect((await status())?.writes, 'the player applied the clear').toMatchObject({ commands: 2, applied: 2, ignored: 0 });
    expect(updates(clear.writeId).find((w) => w.status !== 'pending'), 'the blank cell resolves the clear').toMatchObject({ writeId: clear.writeId, status: 'confirmed', confirmedValue: { gate: 1, value: null } });
    const cleared = (await getJson(`/api/phases/${PHASE}/attempts`)).attempts.find((a: any) => a.attemptId === `${PHASE}:${BIB}`);
    expect(gatePenalty(cleared, 1), 'the Attempt\'s gate reads null').toBeNull();

    // echo off: the command is received and ignored; the write stays pending
    await fetch(`http://127.0.0.1:${controlPort}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'off' }) });
    expect((await status())?.writes).toMatchObject({ echo: 'off' });
    const second = await write('it-2', 2, 50);
    for (let i = 0; i < 100 && (await status())?.writes?.commands !== 3; i++) await sleep(100);
    expect((await status())?.writes, 'the player received the command and ignored it').toMatchObject({ commands: 3, applied: 2, ignored: 1 });
    const secondClear = await write('it-3', 2, null);
    for (let i = 0; i < 100 && (await status())?.writes?.commands !== 4; i++) await sleep(100);
    expect((await status())?.writes, 'the clear was received and ignored').toMatchObject({ commands: 4, applied: 2, ignored: 2 });
    await sleep(12_000); // more than two snapshot polls (--xml-poll-seconds 5)
    ws.close();
    expect(updates(second.writeId).map((w) => w.status), 'no message resolves the write').toEqual(['pending']);
    expect((await getJson(`/api/writes/${second.writeId}`))).toMatchObject({ status: 'pending' });
    expect(updates(secondClear.writeId).map((w) => w.status), 'a clear with the echo off stays pending').toEqual(['pending']);
    expect((await getJson(`/api/writes/${secondClear.writeId}`))).toMatchObject({ status: 'pending', requestedValue: { gate: 2, value: null } });
    proc.kill('SIGTERM');
    player.kill('SIGKILL');
  }, 900_000);
});
