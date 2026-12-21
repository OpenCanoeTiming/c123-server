/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #492: the bridge mapper (CONTRACTS §8.3 L1738-L1742, L1779-L1784, L1789-L1792, L1809-L1813, L1845). Real units through the on-site harness
 * (src/onsite/__tests__/onsite-harness.ts, datasets.ts); the listener seam of `emit` (src/onsite/context.ts) hands each unit's stamped messages
 * and the core to the mapper. Derived cases are recorded records received later or with one attribute edited, as the harness's `derived`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ClassificationPut,
  ClassPut,
  CoursePut,
  EntryPut,
  OnCoursePut,
  PhaseAttemptsPut,
  PhasePut,
  WsMessage,
} from '@opencanoetiming/c123-contract';
import { boot as bootEnv, derived, disposeAll, feedTcp, feedXml, get, openWs, post, XML_PATH, type Env, type J, type BootOptions } from '../../onsite/__tests__/onsite-harness.js';
import { feed, NKZ, ODP } from '../../onsite/__tests__/datasets.js';
import { closedRun, write } from '../../onsite/__tests__/write-fixtures-300.js';
import { REC } from '../../core/__tests__/fixtures/real-excerpts.js';
import { R19 } from '../../core/__tests__/fixtures/round19-excerpts.js';
import { CLS } from '../../core/__tests__/fixtures/classification-excerpts.js';
import type { UnitListener } from '../../onsite/context.js';
import { drops, mapUnit } from '../mapper.js';
import type { CoreView, PushDescriptor } from '../types.js';

/** The unit listeners of every process a test boots (#536: each process has its own; `OnsiteOptions.unitListeners`). */
const listeners: UnitListener[] = [];
const boot = (o: BootOptions): ReturnType<typeof bootEnv> => bootEnv({ ...o, unitListeners: [...listeners] });

afterEach(async () => {
  listeners.length = 0;
  await disposeAll();
});

interface Seen { messages: WsMessage[]; pushes: PushDescriptor[]; core: CoreView }
/** Every unit broadcast, mapped at the moment it is emitted (the core as it presents the unit). */
function capture(): Seen[] {
  const seen: Seen[] = [];
  listeners.push((ms, cx) => {
    const messages = ms as unknown as WsMessage[];
    seen.push({ messages, pushes: mapUnit(messages, cx.ev.core), core: cx.ev.core });
  });
  return seen;
}
const pushes = (seen: Seen[], from = 0): PushDescriptor[] => seen.slice(from).flatMap((s) => s.pushes);
const strip = (fields: J): J => { const { phaseId: _p, bib: _b, ...rest } = fields; return rest; };

describe('#492 attempt.updated: exactly the fields of the message, envelopes as they are (C L1779-L1784)', () => {
  it('nkz bib 7: the wipe resets outcome with an explicit not-yet, and every attempt.updated becomes one PUT of its fields', async () => {
    const seen = capture();
    const env = await boot({ startAt: NKZ.startAt, eventDate: NKZ.day });
    for (const u of NKZ.units()) await feed(env, u);
    for (const s of seen)
      for (const m of s.messages.filter((x) => x.type === 'attempt.updated')) {
        const a = m as Extract<WsMessage, { type: 'attempt.updated' }>;
        const bib = a.attemptId.slice(a.attemptId.lastIndexOf(':') + 1);
        const p = s.pushes.filter((d) => d.key === `attempt:${NKZ.phaseId}:${bib}`);
        expect(p, a.attemptId).toEqual([{ key: `attempt:${NKZ.phaseId}:${bib}`, method: 'PUT', path: `/ingest/v2/attempts/${NKZ.phaseId}/${bib}`, body: strip(a.fields as J) }]);
      }
    const wipe = seen.find((s) => s.messages.some((m) => m.type === 'attempt.updated' && m.attemptId === NKZ.attemptId && (m.fields as J)['outcome'] !== undefined && (m.fields.outcome as J)['state'] === 'not-yet'));
    expect(wipe, 'precondition: the recorded wipe resets bib 7').toBeDefined();
    const put = wipe!.pushes.find((d) => d.key === `attempt:${NKZ.phaseId}:7`)!;
    expect((put.body as J)['outcome'], 'the retraction reaches live as an explicit not-yet').toEqual({ state: 'not-yet' });
    expect((put.body as J)['placement']).toEqual({ state: 'not-yet' });
  });
});

describe('#492 whole resources as the core presents them (C L1789-L1792, L1809-L1813)', () => {
  async function odp(): Promise<{ env: Env; seen: Seen[] }> {
    const seen = capture();
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    for (const u of ODP.units()) await feed(env, u);
    return { env, seen };
  }

  it('odp: the Phase PUT is the bare PhasePut, without format; a nullable field not known is null', async () => {
    const { seen } = await odp();
    const last = pushes(seen).filter((d) => d.key === `phase:${ODP.phaseId}`).at(-1)!;
    const body: PhasePut = {
      classId: 'C1M', kind: 'race', stage: 'run', scoringKind: 'duration', pair: { role: 'second', siblingPhaseId: null, combination: 'best' },
      heats: false, date: ODP.day, courseId: '1', scheduledStart: '2026-04-18T15:22:40+02:00', programmeOrder: 14, title: null, status: 'official',
    };
    expect(last).toEqual({ key: `phase:${ODP.phaseId}`, method: 'PUT', path: `/ingest/v2/phases/${ODP.phaseId}`, body });
    for (const d of pushes(seen).filter((x) => x.key.startsWith('phase:'))) expect(Object.keys(d.body as J)).not.toContain('format');
  });

  it('odp bib 56: the Entry PUT carries the birthDate as entered, never birthYear, and the externalId key', async () => {
    const { seen } = await odp();
    const last = pushes(seen).filter((d) => d.key === 'entry:200678.C1M').at(-1)!;
    const body: EntryPut = {
      classId: 'C1M', displayName: 'ŘÍHA Vítek', isTeam: false, club: 'TJ Ohře Klášterec', nation: null, ageCategoryId: 'ZM', eventBib: null,
      members: [{ givenName: 'Vítek', familyName: 'ŘÍHA', birthDate: '2014-01-01', externalId: { scheme: 'on-site', value: '200678' } }],
    };
    expect(last).toEqual({ key: 'entry:200678.C1M', method: 'PUT', path: '/ingest/v2/entries/200678.C1M', body });
    for (const d of pushes(seen).filter((x) => x.key.startsWith('entry:')))
      for (const m of (d.body as EntryPut).members) {
        expect(m).not.toHaveProperty('birthYear');
        expect(m).toHaveProperty('externalId');
      }
  });

  it('odp: Class and Course PUTs; course 3, whose layout is not configured, is not pushed (C §2.12)', async () => {
    const { seen } = await odp();
    const cls = pushes(seen).filter((d) => d.key === 'class:C1M').at(-1)!;
    expect((cls.body as ClassPut).name).toBe('C1 muži');
    expect((cls.body as ClassPut).code).toBe('C1M');
    expect((cls.body as ClassPut).ageCategories[0]).toEqual({ ageCategoryId: 'ZM', name: 'Žáci mladší' });
    const courses = pushes(seen).filter((d) => d.key.startsWith('course:'));
    expect(courses.map((d) => d.key)).toEqual(['course:1', 'course:2']);
    const c1 = courses[0]!.body as CoursePut;
    expect(Object.keys(c1).sort()).toEqual(['gates', 'layout', 'sectorEndsAfterGate', 'slots', 'splitsAfterGate']); // #496: captions not yet received
    expect(c1.gates).toHaveLength(19);
    expect(c1.sectorEndsAfterGate).toEqual([4, 8, 11, 14, 17, 19]);
  });

  it('odp: the on-course set in its order; a phase-scope standing.updated, sources.updated and the other on-site messages push nothing', async () => {
    const { seen } = await odp();
    for (const s of seen)
      for (const m of s.messages.filter((x) => x.type === 'oncourse.updated')) {
        const o = m as Extract<WsMessage, { type: 'oncourse.updated' }>;
        const body: OnCoursePut = { attemptIds: o.attemptIds, featuredByUpstream: o.featuredByUpstream };
        expect(s.pushes.filter((d) => d.key === 'oncourse')).toEqual([{ key: 'oncourse', method: 'PUT', path: '/ingest/v2/oncourse', body }]);
      }
    const quiet = seen.flatMap((s) => s.messages.filter((m) => !['class.updated', 'course.updated', 'phase.updated', 'entry.updated', 'attempt.updated', 'oncourse.updated'].includes(m.type)));
    expect(quiet.some((m) => m.type === 'standing.updated'), 'precondition: phase-scope standings were emitted').toBe(true);
    expect(quiet.some((m) => m.type === 'sources.updated'), 'precondition').toBe(true);
    expect(mapUnit(quiet, seen.at(-1)!.core)).toEqual([]);
  });

  it('odp listings: the on-course set is pushed in course order, not by id (C §8.3 L1823 "in course order"; #527)', async () => {
    const seen = capture();
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    for (const u of ODP.listings(['2', '1'], [21, 22], [41, 42])) await feed(env, u);
    const last = pushes(seen).filter((d) => d.key === 'oncourse').at(-1)!;
    const order = [`${ODP.phaseId}:22`, `${ODP.phaseId}:21`]; // Position 1 (closest to the finish) first; by id bib 21 would lead
    const served = ((await get(env, '/api/oncourse')).body.attempts as J[]).map((a) => a.attemptId as string);
    expect(served, 'precondition: course order is not id order').toEqual(order);
    expect((last.body as OnCoursePut).attemptIds).toEqual(order);
  });

  it('odp: every attempt.updated carrying gates reaches live with them (Exhibit 9)', async () => {
    const { seen } = await odp();
    const withGates = seen.flatMap((s) => s.messages).filter((m) => m.type === 'attempt.updated' && 'gates' in m.fields);
    expect(withGates.length).toBeGreaterThan(0);
    const gatePushes = pushes(seen).filter((d) => d.key.startsWith('attempt:') && 'gates' in (d.body as J));
    expect(gatePushes.map((d) => (d.body as J)['gates'])).toEqual(withGates.map((m) => (m as any).fields.gates));
  });

  it('nkz: an upstream sort key of a marked row (RankOrder of the DNS row of bib 64) alone yields no descriptor; a presented placement does', async () => {
    const seen = capture();
    const env = await boot({ startAt: NKZ.startAt, eventDate: NKZ.day });
    for (const u of NKZ.units()) await feed(env, u);
    await feedTcp(env, derived(REC.n5Gone, { observedAt: '2026-09-19T12:45:00.000Z', edit: (d) => d.replace('RankOrder="1"', 'RankOrder="5"') }));
    const from = seen.length;
    await feedTcp(env, derived(REC.n5Gone, { observedAt: '2026-09-19T12:46:00.000Z', edit: (d) => d.replace('RankOrder="1"', 'RankOrder="6"') }));
    expect(pushes(seen, from), 'only the sort key moved').toEqual([]);
    // control (odp bib 56): a placed row's RankOrder is the presented placement.order
    const env2 = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    for (const u of ODP.units()) await feed(env2, u);
    const f2 = seen.length;
    await feedTcp(env2, derived(R19.c4RowB, { observedAt: new Date(Date.parse(R19.rcXml.observedAt) + 60_000).toISOString(), edit: (d) => d.replace(/RankOrder="\d+"/, 'RankOrder="61"') }));
    const p = pushes(seen, f2).find((d) => d.key === `attempt:${ODP.phaseId}:56`)!;
    expect((p.body as J)['placement']).toMatchObject({ state: 'known', value: { rank: 60, order: 61 } });
  });
});

describe('#492 removals and the re-baseline (C L1740-L1742)', () => {
  const OTHER = 'C1M_BR1_18';
  /** phase-removal-qph.test.ts's derived snapshot: the schedule names OTHER instead of the Phase, its results table dropped. */
  const removedXml = (ms: number): { observedAt: string; data: string } => {
    let d = ODP.xmlRec().data;
    d = d.replace(/(<Schedule>[\s\S]*?<RaceId>)C1M_BR2_18(<\/RaceId>[\s\S]*?<DisId>)BR2(<\/DisId>)/, `$1${OTHER}$2BR1$3`);
    d = d.replace(/<Results>[\s\S]*?<\/Results>\r?\n?/, '');
    return { observedAt: new Date(ms).toISOString(), data: d };
  };

  it('odp: phase.deleted is one Phase DELETE and no Attempt DELETE; the pending Attempt push of that Phase (an operator write) is dropped', async () => {
    const seen = capture();
    const env = await closedRun({ extra: { unitListeners: [...listeners] } });
    await env.clock.advance(30_000);
    const before = seen.length;
    expect((await write(env)).status).toBe(202);
    const pending = new Map(pushes(seen, before).map((d) => [d.key, d]));
    expect(pending.has(`attempt:${ODP.phaseId}:56`), 'precondition: the write pushed the optimistic gates').toBe(true);
    const at = seen.length;
    await feedXml(env, removedXml(env.clock.now() + 3_600_000));
    const removal = pushes(seen, at);
    expect(removal).toEqual([
      { key: `phase:${ODP.phaseId}`, method: 'DELETE', path: `/ingest/v2/phases/${ODP.phaseId}`, body: null },
      expect.objectContaining({ key: `phase:${OTHER}`, method: 'PUT' }),
    ]);
    for (const d of removal) for (const k of [...pending.keys()]) if (drops(k, d)) pending.delete(k);
    expect([...pending.keys()].filter((k) => k.startsWith(`attempt:${ODP.phaseId}:`))).toEqual([]);
  });

  it('odp: a re-baseline of the Phase and of the event is the whole-Phase replace, never single Attempt PUTs', async () => {
    const seen = capture();
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    for (const u of ODP.units()) await feed(env, u);
    env.fs.put(XML_PATH, ODP.xmlRec().data, env.clock.now() + 1000);
    env.clock.jump(env.clock.now() + 2000);
    for (const scope of [{ kind: 'phase', phaseId: ODP.phaseId }, { kind: 'event' }]) {
      const at = seen.length;
      expect((await post(env, '/api/rebaseline', { scope })).status).toBe(200);
      const out = pushes(seen, at);
      const attempts = (await get(env, `/api/phases/${ODP.phaseId}/attempts`)).body.attempts as J[];
      const body: PhaseAttemptsPut = { attempts: attempts.map(({ attemptId: _a, phaseId: _p, ...rest }) => rest) as PhaseAttemptsPut['attempts'] };
      const phases = scope.kind === 'phase' ? [ODP.phaseId] : seen.at(-1)!.core.phaseIds();
      expect(out.map((d) => d.key), JSON.stringify(scope)).toEqual(phases.map((p) => `phase-attempts:${p}`));
      expect(out.find((d) => d.key === `phase-attempts:${ODP.phaseId}`)).toEqual({ key: `phase-attempts:${ODP.phaseId}`, method: 'PUT', path: `/ingest/v2/phases/${ODP.phaseId}/attempts`, body });
    }
  });
});

describe('#492 classification (C L1738)', () => {
  async function cls(): Promise<{ env: Env; seen: Seen[] }> {
    const seen = capture();
    const env = await boot({ startAt: '2026-04-26T10:00:00.000Z', eventDate: '2026-04-26' });
    for (const r of CLS) if (r.kind === 'tcp') await feedTcp(env, r); else await feedXml(env, r);
    return { env, seen };
  }

  it('cp3-cross: a classification standing.updated is the rows and asOf as the core last built them', async () => {
    const { seen } = await cls();
    const s = seen.filter((x) => x.messages.some((m) => m.type === 'standing.updated' && m.standing.scope.kind === 'classification')).at(-1)!;
    const std = s.messages.find((m) => m.type === 'standing.updated')! as Extract<WsMessage, { type: 'standing.updated' }>;
    const phaseId = (std.standing.scope as { phaseId: string }).phaseId;
    const state = s.core.classification(phaseId)!;
    const p = s.pushes.find((d) => d.key === `classification:${phaseId}`)!;
    const body = p.body as ClassificationPut;
    expect(p.path).toBe(`/ingest/v2/phases/${phaseId}/classification`);
    expect(body.rows.length).toBeGreaterThan(0);
    expect(body).toEqual({ rows: state.rows, asOf: state.asOf });
    expect(body.rows.map((r) => r.entryId)).toEqual(std.standing.entries.map((e) => e.entryId));
  });

  it('cp3-cross: the start list re-received after the rows (an emptied table) yields no descriptor; an emptied state is never pushed as rows: []', async () => {
    const { env, seen } = await cls();
    const at = seen.length;
    await feedTcp(env, derived(CLS[0]!, { observedAt: '2026-04-26T10:50:00.000Z' }));
    expect(pushes(seen, at).filter((d) => d.key.startsWith('classification:'))).toEqual([]);
    // the recorded classification message against a core whose rows were emptied: the bridge sends no emptied classification (C L1738)
    const s = seen.find((x) => x.messages.some((m) => m.type === 'standing.updated' && m.standing.scope.kind === 'classification'))!;
    const msgs = s.messages.filter((m) => m.type === 'standing.updated');
    const emptied: CoreView = { ...s.core, classification: (id: string) => ({ ...s.core.classification(id)!, rows: [] }) } as unknown as CoreView;
    expect(mapUnit(msgs, emptied)).toEqual([]);
  });
});

describe('#492 the listener seam of emit', () => {
  it('a listener that throws stops neither the unit, the socket push nor the next listener', async () => {
    listeners.push(() => { throw new Error('listener failure'); });
    const seen = capture();
    const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
    const ws = await openWs(env);
    await ws.barrier();
    ws.take();
    const from = seen.length;
    for (const u of ODP.units()) await feed(env, u);
    await ws.barrier();
    const wire = ws.take();
    expect(wire.some((m) => m['type'] === 'attempt.updated' && m['attemptId'] === ODP.attemptId)).toBe(true);
    expect(seen.slice(from).flatMap((s) => s.messages).map((m) => m.seq)).toEqual(wire.map((m) => m['seq']));
    expect(pushes(seen).some((d) => d.key === `attempt:${ODP.phaseId}:56`)).toBe(true);
    const a = (await get(env, `/api/phases/${ODP.phaseId}/attempts`)).body.attempts as J[];
    expect(a.map((x) => x['attemptId'])).toContain(ODP.attemptId);
  });
});
