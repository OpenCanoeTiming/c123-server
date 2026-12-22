/**
 * #557 (point 1 of the maintainer's ruling in c123-live-mini#304): the on-site process started on a finished race's XML alone, with no TCP source,
 * builds the whole event from the file and pushes it through the bridge to a live service. A real child process (`main.ts --xml <file>
 * --no-discovery --live-url ... --live-key ...`, no `--tcp-host`) against a local HTTP stand-in of the live ingest that records every request with its body.
 *
 * The file is the last XML snapshot of the recording `2026-09-19-2026-nkz-19so` (two days of K1M, K1W, C1M, C1W and FOR, each class with a first and a second
 * run; the day-19 runs finished, the day-20 runs not started), taken through the recordings tool (`tools/recordings-cli.js path`) and never committed. The
 * file skips where the recordings are absent. Expected values are read from the XML text, never from an implementation.
 *
 * The recording has no class of a single run: the second run's Attempts of the two-run class K1M are compared row by row, and the first run's Attempts of
 * the same class. Delivery is done when the admin read of the bridge's state (`GET /api/sources`, `live`) says `connected` with `pendingResources` 0.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PD = process.env['C123_PROTOCOL_DOCS'] ?? join(root, '..', 'c123-protocol-docs');
const CLI = join(PD, 'tools/recordings-cli.js');
const EVENT = '2026-09-19-2026-nkz-19so';

/** The recording's directory through the recordings tool; undefined where the tool or the recording is absent. */
function recordingDir(): string | undefined {
  if (!existsSync(CLI)) return undefined;
  try {
    const dir = execFileSync(process.execPath, [CLI, 'path', EVENT], { cwd: PD, encoding: 'utf8' }).trim();
    return existsSync(join(dir, 'manifest.json')) ? dir : undefined;
  } catch {
    return undefined;
  }
}
/** The data of the last `XmlSnapshot` line of the recording, searching its chunks from the last. */
function lastXml(dir: string): string {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort().reverse()) {
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i]!.includes('"type":"XmlSnapshot"')) continue;
      const rec = JSON.parse(lines[i]!) as { src?: string; data: string };
      if (rec.src === 'xml') return rec.data;
    }
  }
  throw new Error('the recording holds no XML snapshot');
}

const REC = recordingDir();

interface Req { method: string; path: string; key: string | undefined; body: any } // eslint-disable-line @typescript-eslint/no-explicit-any
const tag = (block: string, name: string): string => new RegExp(`<${name}>([^<]*)</${name}>`).exec(block)?.[1] ?? '';
const blocks = (xml: string, name: string): string[] => [...xml.matchAll(new RegExp(`<${name}>[\\s\\S]*?</${name}>`, 'g'))].map((m) => m[0]);
const STATUS: Record<string, string> = { '0': 'scheduled', '4': 'unofficial', '5': 'official' };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe.skipIf(REC === undefined)('#557 main.ts on a finished XML alone (no TCP source) publishes the event to a live stand-in', () => {
  const reqs: Req[] = [];
  let xml = '';
  let dir = '';
  let live: Server | undefined;
  let proc: ChildProcess | undefined;
  let stderr = '';
  let sources: { tcp: { state: string; upstreamInstance: unknown }; live: { state: string; pendingResources: number; lastError: unknown } };

  /** The last body PUT to a path (a later push of the same resource replaces the earlier). */
  const last = (path: string): any => reqs.filter((r) => r.method === 'PUT' && r.path === `/ingest/v2/${path}`).at(-1)?.body; // eslint-disable-line @typescript-eslint/no-explicit-any
  const rows = (race: string): string[] => blocks(xml, 'Results').filter((r) => tag(r, 'RaceId') === race);

  beforeAll(async () => {
    xml = lastXml(REC!);
    dir = mkdtempSync(join(tmpdir(), 'onsite-xml-only-'));
    const file = join(dir, 'c123.xml');
    writeFileSync(file, xml);
    live = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const key = req.headers['x-api-key'];
        reqs.push({ method: req.method ?? '', path: req.url ?? '', key: typeof key === 'string' ? key : undefined, body: text === '' ? null : JSON.parse(text) });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => { live!.listen(0, '127.0.0.1', r); });
    const livePort = (live.address() as { port: number }).port;

    proc = spawn(process.execPath, ['--import', 'tsx', join(root, 'src/onsite/main.ts'), '--port', '0', '--data-dir', join(dir, 'data'), '--event-id', 'ev-xml-only',
      '--xml', file, '--xml-poll-seconds', '1', '--event-date', '2026-09-19', '--no-discovery', '--live-url', `http://127.0.0.1:${livePort}`, '--live-key', 'k-xml-only'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    proc.stderr!.on('data', (d: Buffer) => { stderr += d.toString(); });
    const port = await new Promise<number>((res, rej) => {
      let buf = '';
      const t = setTimeout(() => { rej(new Error('no `listening <port>` line')); }, 60_000);
      proc!.stdout!.on('data', (d: Buffer) => { buf += d.toString(); const m = /listening (\d+)/.exec(buf); if (m) { clearTimeout(t); res(Number(m[1])); } });
      proc!.on('exit', (c) => { clearTimeout(t); rej(new Error(`exited ${String(c)}`)); });
    });

    // Delivery is done when the bridge states nothing is left to send, after the whole snapshot was pushed.
    const attempts = blocks(xml, 'Results').filter((r) => tag(r, 'RaceId') !== '&lt;unassigned&gt;').length;
    const deadline = Date.now() + 90_000;
    for (;;) {
      sources = (await (await fetch(`http://127.0.0.1:${port}/api/sources`)).json()) as typeof sources;
      const pushed = reqs.filter((r) => r.method === 'PUT' && r.path.startsWith('/ingest/v2/attempts/')).length;
      if (sources.live.state === 'connected' && sources.live.pendingResources === 0 && pushed >= attempts) break;
      if (Date.now() > deadline) break;
      await sleep(200);
    }
  }, 180_000);

  afterAll(() => {
    proc?.kill('SIGKILL');
    live?.closeAllConnections();
    live?.close();
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
  });

  it('delivers everything and ends with nothing left to send (the admin read of the bridge: connected, pendingResources 0)', () => {
    expect(sources.live).toMatchObject({ state: 'connected', pendingResources: 0, lastError: null });
    expect(reqs.every((r) => r.key === 'k-xml-only')).toBe(true);
    expect(reqs.every((r) => r.method === 'PUT')).toBe(true);
  });

  it('the process does not wait for TCP: no TCP source connects, none is named in its log, nothing is reported as connected', () => {
    expect(sources.tcp.state).not.toBe('connected');
    expect(sources.tcp.upstreamInstance).toBeNull();
    const log = readFileSync(join(dir, 'data', 'onsite.log'), 'utf8');
    expect(log).not.toMatch(/tcp/i);
    expect(stderr).not.toMatch(/tcp/i);
  });

  // No --tcp-host, no given source and no discovery: no TCP source exists, so the status must not read as a source trying to connect (CONTRACTS §2.8, maintainer answer A1).
  it('reports the TCP source as not configured', () => {
    expect(sources.tcp.state).toBe('not-configured');
  });

  it('pushes every class and Phase of the file, each Phase with the final status of its Schedule row', () => {
    // a class no Phase is scheduled for (here NA) has nothing to publish
    const classes = [...new Set(blocks(xml, 'Schedule').map((c) => tag(c, 'ClassId')).filter((c) => c !== ''))].sort();
    const pushedClasses = reqs.filter((r) => r.path.startsWith('/ingest/v2/classes/')).map((r) => decodeURIComponent(r.path.split('/').pop()!)).sort();
    expect(classes.length).toBeGreaterThan(0);
    expect(pushedClasses).toEqual(classes);

    const schedule = blocks(xml, 'Schedule').filter((s) => tag(s, 'RaceId') !== '&lt;unassigned&gt;');
    expect(schedule).toHaveLength(20);
    for (const s of schedule) {
      const race = tag(s, 'RaceId');
      expect(last(`phases/${race}`), race).toMatchObject({ classId: tag(s, 'ClassId'), status: STATUS[tag(s, 'RaceStatus')] });
    }
    expect(last('phases/K1M_BR1_19').status).toBe('official');
    expect(last('phases/FOR_BR2_19').status).toBe('unofficial');
    expect(last('phases/K1M_BR1_20').status).toBe('scheduled');
    expect(last('phases/K1M_BR1_19').pair).toMatchObject({ role: 'first', siblingPhaseId: 'K1M_BR2_19' });
    expect(last('phases/K1M_BR2_19').pair).toMatchObject({ role: 'second', siblingPhaseId: 'K1M_BR1_19' });
  });

  it('pushes an Entry for every participant of the file', () => {
    const ids = [...new Set(blocks(xml, 'Participants').map((p) => tag(p, 'Id')))].sort();
    const pushed = reqs.filter((r) => r.path.startsWith('/ingest/v2/entries/')).map((r) => decodeURIComponent(r.path.split('/').pop()!)).sort();
    expect(ids.length).toBeGreaterThan(0);
    expect(pushed).toEqual(ids);
  });

  it.each(['K1M_BR1_19', 'K1M_BR2_19'])('%s: every Attempt has the file row\'s result, penalties, gate marks and rank (the standings of the run)', (race) => {
    const file = rows(race);
    expect(file.length).toBeGreaterThan(50);
    let timed = 0;
    const totals = file.filter((r) => tag(r, 'Time') !== '').map((r) => Number(tag(r, 'Total')) / 1000);
    for (const row of file) {
      const bib = tag(row, 'Bib').trim();
      const a = last(`attempts/${race}/${bib}`);
      expect(a, `${race} bib ${bib}`).toBeDefined();
      expect(a.entry.value.entryId).toBe(tag(row, 'Id'));
      if (tag(row, 'Time') === '') { // a start that never happened: no result
        expect(a.outcome.value, `${race} bib ${bib}`).toMatchObject({ kind: 'no-result' });
        continue;
      }
      timed++;
      expect(a.outcome.value).toMatchObject({
        runSeconds: Number(tag(row, 'Time')) / 1000,
        penaltySeconds: Number(tag(row, 'Pen')),
        totalSeconds: Number(tag(row, 'Total')) / 1000,
      });
      const cells = tag(row, 'Gates').match(/.{3}/g) ?? [];
      const marks = a.gates.value as { number: number; penalty: number }[];
      expect(marks.length).toBeGreaterThan(0);
      expect(marks.map((g) => g.penalty), `${race} bib ${bib} gates`).toEqual(cells.slice(0, marks.length).map((c) => Number(c)));
      expect(marks.reduce((s, g) => s + g.penalty, 0)).toBe(Number(tag(row, 'Pen')));
      expect(a.status.value).toBe('finished');
      if (race.includes('_BR1_')) {
        // the file's `Rnk` is the run's own rank; on the second run the pushed placement is the combined rank, the file's `TotalRnk` (`Rnk` is the second run's own rank)
        expect(a.placement.value.rank, `${race} bib ${bib} rank`).toBe(Number(tag(row, 'Rnk')));
      } else {
        expect(a.countingRun.value, `${race} bib ${bib} counting run`).toBe(Number(tag(row, 'BetterRunNr')));
        expect(a.placement.value.rank, `${race} bib ${bib} combined rank`).toBe(Number(tag(row, 'TotalRnk')));
      }
    }
    expect(totals.length).toBe(timed);
    expect(timed).toBeGreaterThan(50);
  });

  it('every Results row of the file is pushed as an Attempt, none is on course', () => {
    const all = blocks(xml, 'Results').filter((r) => tag(r, 'RaceId') !== '&lt;unassigned&gt;');
    const pushed = new Set(reqs.filter((r) => r.path.startsWith('/ingest/v2/attempts/')).map((r) => r.path));
    expect(pushed.size).toBe(all.length);
    for (const row of all) expect(pushed.has(`/ingest/v2/attempts/${tag(row, 'RaceId')}/${tag(row, 'Bib').trim()}`), `${tag(row, 'RaceId')} ${tag(row, 'Bib')}`).toBe(true);
    const statuses = reqs.filter((r) => r.path.startsWith('/ingest/v2/attempts/')).map((r) => r.body.status.state === 'known' ? r.body.status.value : r.body.status.state);
    expect(statuses).not.toContain('on-course');
    expect(last('oncourse')).toMatchObject({ attemptIds: [] });
  });
});
