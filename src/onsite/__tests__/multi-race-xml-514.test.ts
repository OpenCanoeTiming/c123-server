/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #514: what the new line does with one Canoe123 file that holds several races of a day. The input is a real file of that kind (fixtures/multi-race-lodm.ts, cut from
 * the 2024 LODM final file in c123-protocol-docs/samples; no catalogued recording holds one): the attribute sub-classes K1M-ZS and K1M-ZM of the base class K1M, each with
 * a first and a second run on one day, the runs scheduled in turn (RULINGS R-17: a sub-class is a separate class; R-32: one XML is one event; DERIVATIONS §2.1, §10 item 5).
 * The whole on-site process is driven (the XML through the reader, the REST read, the bridge against a stub of the live ingest that records every request with its body).
 * Expected values are read from the XML text, never from an implementation.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { boot, disposeAll, feedXml, get, put, type Env, type J } from './onsite-harness.js';
import { MULTI_RACE_XML } from './fixtures/multi-race-lodm.js';

const SUB = ['K1M-ZM', 'K1M-ZS'] as const; // sorted, as the tests compare them
const BIBS: Record<string, string[]> = { 'K1M-ZS': ['1', '2', '3'], 'K1M-ZM': ['31', '32', '33'] };
const phaseOf = (cls: string, run: 'BR1' | 'BR2'): string => `${cls}_${run}_25`;

/** One element's text of the Results row of a race and bib, as recorded. */
function recorded(raceId: string, bib: string, tag: string): string {
  const row = [...MULTI_RACE_XML.matchAll(/<Results>[\s\S]*?<\/Results>/g)].map((m) => m[0]).find((r) => r.includes(`<RaceId>${raceId}</RaceId>`) && r.includes(`<Bib>${bib.padStart(4)}</Bib>`));
  if (row === undefined) throw new Error(`no row ${raceId} ${bib}`);
  return new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(row)![1]!;
}
const seconds = (ms: string): number => Number(ms) / 1000;

interface Req { method: string; path: string; key: string | undefined; body: any }
const servers: Server[] = [];
afterEach(async () => {
  await disposeAll();
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

async function liveStub(): Promise<{ base: string; reqs: Req[] }> {
  const reqs: Req[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const key = req.headers['x-api-key'];
      reqs.push({ method: req.method ?? '', path: req.url ?? '', key: typeof key === 'string' ? key : undefined, body: text === '' ? null : JSON.parse(text) });
      res.writeHead(204).end();
    });
  });
  servers.push(server);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, reqs };
}

async function waitFor(cond: () => Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const until = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function loaded(): Promise<Env> {
  const env = await boot({ startAt: '2024-06-25T10:00:00.000Z', eventDate: '2024-06-25' });
  await feedXml(env, { observedAt: '2024-06-25T10:00:10.000Z', data: MULTI_RACE_XML });
  return env;
}
const phasesOf = async (env: Env, cls: string): Promise<J[]> => (await get(env, `/api/classes/${cls}/phases`)).body.phases;
const standingsOf = async (env: Env, cls: string): Promise<J[]> => (await get(env, `/api/classes/${cls}/standings`)).body.standings;

describe('#514 one XML with the sub-classes K1M-ZS and K1M-ZM of one day (R-17)', () => {
  it('the file is what the test says: two sub-classes, four races, both runs of each, on one day, scheduled in turn', () => {
    expect([...MULTI_RACE_XML.matchAll(/<Schedule>[\s\S]*?<RaceId>([^<]*)<\/RaceId>[\s\S]*?<ClassId>([^<]*)<\/ClassId>/g)].map((m) => `${m[1]!}|${m[2]!}`)).toEqual(
      ['K1M-ZS_BR1_25', 'K1M-ZM_BR1_25', 'K1M-ZS_BR2_25', 'K1M-ZM_BR2_25'].map((r) => `${r}|${r.split('_')[0]!}`),
    );
    expect(new Set([...MULTI_RACE_XML.matchAll(/<StartTime>(\d{4}-\d\d-\d\d)T/g)].map((m) => m[1]))).toEqual(new Set(['2024-06-25']));
  });

  it('the two sub-classes are two Classes of the one event, and no base class K1M exists', async () => {
    const env = await loaded();
    const cur = (await get(env, '/api/events/current')).body;
    expect((cur.classes as J[]).map((c) => c.classId).sort()).toEqual([...SUB]);
    expect((await get(env, '/api/classes/K1M/phases')).status).toBe(404);
    expect(cur.event.eventId).toBe('ev-1');
    expect(cur.pendingPhaseIds).toEqual([]);
  });

  it('each sub-class has its own two Phases, and each Phase pairs inside its own sub-class (never the other one\'s run of the same token)', async () => {
    const env = await loaded();
    for (const cls of SUB) {
      const phases = await phasesOf(env, cls);
      expect(phases.map((p) => p.phaseId).sort()).toEqual([phaseOf(cls, 'BR1'), phaseOf(cls, 'BR2')]);
      expect(phases.every((p) => p.classId === cls && p.date === '2024-06-25')).toBe(true);
      const first = phases.find((p) => p.format === 'BR1')!;
      const second = phases.find((p) => p.format === 'BR2')!;
      expect(first.pair).toEqual({ role: 'first', siblingPhaseId: second.phaseId, combination: 'best' });
      expect(second.pair).toEqual({ role: 'second', siblingPhaseId: first.phaseId, combination: 'best' });
    }
  });

  it('each sub-class has its own standings: a Phase standing holds only its own bibs, the pair standing pairs the runs of its own sub-class with the best of the two', async () => {
    const env = await loaded();
    for (const cls of SUB) {
      const standings = await standingsOf(env, cls);
      expect(standings.every((s) => s.classId === cls)).toBe(true);
      expect(standings.map((s) => s.standingKey).sort()).toEqual([`pair:${phaseOf(cls, 'BR2')}/all`, `phase:${phaseOf(cls, 'BR1')}/all`, `phase:${phaseOf(cls, 'BR2')}/all`]);
      for (const s of standings) expect((s.entries as J[]).map((e) => e.bib).sort()).toEqual([...BIBS[cls]!].sort());

      const first = standings.find((s) => s.standingKey === `phase:${phaseOf(cls, 'BR1')}/all`)!;
      const pair = standings.find((s) => s.scope.kind === 'pair')!;
      expect(pair.scope).toEqual({ kind: 'pair', firstPhaseId: phaseOf(cls, 'BR1'), secondPhaseId: phaseOf(cls, 'BR2') });
      for (const bib of BIBS[cls]!) {
        const one = (first.entries as J[]).find((e) => e.bib === bib)!;
        expect(one.result.totalSeconds, `${cls} ${bib} run 1`).toBe(seconds(recorded(phaseOf(cls, 'BR1'), bib, 'Total')));
        const two = (pair.entries as J[]).find((e) => e.bib === bib)!;
        expect(two.result.totalSeconds, `${cls} ${bib} run 2`).toBe(seconds(recorded(phaseOf(cls, 'BR2'), bib, 'Total')));
        expect(two.pairTotalSeconds, `${cls} ${bib} best of the two`).toBe(Math.min(seconds(recorded(phaseOf(cls, 'BR1'), bib, 'Total')), seconds(recorded(phaseOf(cls, 'BR2'), bib, 'Total'))));
        expect(two.rank, `${cls} ${bib} rank`).toBe(Number(recorded(phaseOf(cls, 'BR2'), bib, 'TotalRnk')));
      }
    }
  });

  it('the bridge pushes the two sub-classes as two Classes of one event: each Phase, Entry and Attempt names its own sub-class, and nothing names K1M', async () => {
    const stub = await liveStub();
    const env = await loaded();
    expect((await put(env, '/api/admin/live', { url: stub.base, apiKey: 'k-514', enabled: true })).status).toBe(200);
    await waitFor(async () => {
      const l = (await get(env, '/api/sources')).body.live;
      return l.state === 'connected' && l.pendingResources === 0;
    }, 'every resource accepted');

    const puts = stub.reqs.filter((r) => r.method === 'PUT');
    const pathsOf = (kind: string): string[] => puts.filter((r) => r.path.startsWith(`/ingest/v2/${kind}/`)).map((r) => r.path.slice(`/ingest/v2/${kind}/`.length)).sort();
    expect(pathsOf('classes')).toEqual([...SUB]);
    expect(stub.reqs.filter((r) => r.method === 'DELETE')).toEqual([]);
    expect(new Set(stub.reqs.map((r) => r.key))).toEqual(new Set(['k-514'])); // one connection, one key: one live event (R-32)
    for (const cls of SUB) expect(puts.find((r) => r.path === `/ingest/v2/classes/${cls}`)!.body).toMatchObject({ code: cls, discipline: 'slalom' });

    expect(pathsOf('phases')).toEqual(SUB.flatMap((c) => [phaseOf(c, 'BR1'), phaseOf(c, 'BR2')]).sort());
    for (const cls of SUB) {
      for (const run of ['BR1', 'BR2'] as const) {
        const other = phaseOf(cls, run === 'BR1' ? 'BR2' : 'BR1');
        expect(puts.find((r) => r.path === `/ingest/v2/phases/${phaseOf(cls, run)}`)!.body, `${cls} ${run}`).toMatchObject({
          classId: cls,
          pair: { role: run === 'BR1' ? 'first' : 'second', siblingPhaseId: other },
        });
      }
    }
    const entries = puts.filter((r) => r.path.startsWith('/ingest/v2/entries/'));
    expect(entries).toHaveLength(6);
    for (const e of entries) expect(e.body.classId, e.path).toBe(e.path.slice(e.path.lastIndexOf('.') + 1) === 'ZS' ? 'K1M-ZS' : 'K1M-ZM');
    const attempts = puts.filter((r) => r.path.startsWith('/ingest/v2/attempts/'));
    expect(attempts.map((r) => r.path).sort()).toEqual(
      SUB.flatMap((c) => ['BR1', 'BR2'].flatMap((run) => BIBS[c]!.map((b) => `/ingest/v2/attempts/${phaseOf(c, run as 'BR1' | 'BR2')}/${b}`))).sort(),
    );
    // an Attempt's entry belongs to the sub-class of its own Phase
    for (const a of attempts) {
      const cls = a.path.split('/')[4]!.split('_')[0]!;
      expect(a.body.entry.value.entryId.endsWith(cls === 'K1M-ZS' ? '.ZS' : '.ZM'), a.path).toBe(true);
    }
  });
});
