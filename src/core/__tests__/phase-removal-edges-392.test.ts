/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from 'vitest';
import type { GivenElement } from '../../__tests__/conformance/port.js';
import { at } from './kit.js';
import { coreWith } from './streams.js';

/**
 * #392: two edges of removing a Phase (DERIVATIONS §10 item 54 (m), (n); §4.12 "The race is absent from the schedule"; §0.3 "The
 * schedule statement"). No recording reaches either edge (item 54: "default, nothing recorded"); the evidence is the ruling's text.
 *
 * Channel: the core, fed hand units in the element shape of the vectors, as phase-removal-qph.test.ts does: `xml-rewrite-detected` (the
 * content age), the read's `schedule` statement, then the race tables of the read. Read through `notifications()` (by index: the order of a
 * unit), `phaseIds()`, `attempts()`, `phase()` and `drainIngestDiagnostics()`. Time is offsets from kit.ts BASE, never a clock.
 */
const A = 'K1M_BR1_6';
const B = 'K1M_BR2_6';
type Msg = { type: string; [k: string]: any };

function world() {
  let seq = 0;
  const n = (): number => ++seq;
  const rw = (t: number, ca: number | null): GivenElement => ({ ingestSeq: n(), event: 'xml-rewrite-detected', observedAt: at(t), changedAfter: ca === null ? null : at(ca) }) as GivenElement;
  const sch = (t: number, ids: string[]): GivenElement => ({ ingestSeq: n(), schedule: { source: 'xml', phaseIds: ids }, observedAt: at(t) }) as unknown as GivenElement;
  const snap = (source: 'tcp' | 'xml', phaseId: string, t: number, rows: unknown[]): GivenElement =>
    ({ ingestSeq: n(), observedAt: at(t), snapshot: { source, phaseId, mode: 'start-list', rows } }) as GivenElement;
  const obs = (t: number, phaseId: string, field: string, value: unknown): GivenElement =>
    ({ ingestSeq: n(), observedAt: at(t), phaseId, field, source: 'xml', kind: 'result-row', value, confidence: 'authoritative' }) as unknown as GivenElement;
  /** The Phase as the XML parser states it in a read: class, format and pair. */
  const described = (t: number, phaseId: string, role: 'first' | 'second', sibling: string | null): GivenElement[] => [
    obs(t, phaseId, 'classId', 'K1M'),
    obs(t, phaseId, 'format', role === 'first' ? 'BR1' : 'BR2'),
    obs(t, phaseId, 'pair', { role, siblingPhaseId: sibling, combination: 'best' }),
  ];
  const rebaseline = (t: number): GivenElement => ({ ingestSeq: n(), event: 'rebaseline', observedAt: at(t), scope: { kind: 'event' } }) as GivenElement;
  /** One whole read: the event with its content age, the schedule statement, then the read's elements. */
  const read = (t: number, ca: number | null, ids: string[], ...rest: GivenElement[][]): GivenElement[] => [rw(t, ca), sch(t, ids), ...rest.flat()];
  return { snap, obs, described, read, rebaseline };
}
const msgsOf = (c: any, from: number): Msg[] => (c.notifications() as Msg[]).slice(from);
const ofType = (ms: Msg[], type: string): Msg[] => ms.filter((m) => m['type'] === type);
const sib = (c: any, id: string): unknown => (c.phase(id)['pair'] as { siblingPhaseId?: unknown } | null)?.siblingPhaseId;

/** A and B named and described by a first read; B a second run naming A, one start-list row each. */
function setup() {
  const w = world();
  const c: any = coreWith([], { classIdsFromIds: false }); // a classless observation stays classless (item 54 (n))
  c.applyUnit(w.read(100, null, [A, B], w.described(100, A, 'first', null), w.described(100, B, 'second', A),
    [w.snap('xml', A, 100, [{ bib: '1' }]), w.snap('xml', B, 100, [{ bib: '9' }])]));
  expect(c.phaseIds(), 'precondition: both Phases').toEqual(expect.arrayContaining([A, B]));
  expect(sib(c, B), 'precondition: B names A').toBe(A);
  c.drainIngestDiagnostics();
  return { w, c };
}

describe('item 54 (m): a race the read\'s own tables still carry is not removed by that read', () => {
  it('item 54 (m): a read whose schedule omits B while its table of B has one row keeps B (no phase.deleted); the next read that carries neither removes B, once', () => {
    const { w, c } = setup();
    const m = c.notifications().length;
    c.applyUnit(w.read(200, 190, [A], [w.snap('xml', A, 200, [{ bib: '1' }]), w.snap('xml', B, 200, [{ bib: '9' }])]));
    expect(ofType(msgsOf(c, m), 'phase.deleted'), 'carried by its own table: not removed').toEqual([]);
    expect(c.phaseIds()).toContain(B);
    expect(c.attempts()).toContain(`${B}:9`);

    const m2 = c.notifications().length;
    c.applyUnit(w.read(300, 290, [A], [w.snap('xml', A, 300, [{ bib: '1' }])]));
    expect(ofType(msgsOf(c, m2), 'phase.deleted').map((x) => x['phaseId']), 'neither schedule row nor table: removed').toEqual([B]);
    expect(c.phaseIds()).not.toContain(B);

    const m3 = c.notifications().length;
    c.applyUnit(w.read(400, 390, [A], [w.snap('xml', A, 400, [{ bib: '1' }])]));
    expect(ofType(msgsOf(c, m3), 'phase.deleted'), 'removed once').toEqual([]);
  });

  it('item 54 (m): a table with no rows carries nothing: the read removes B', () => {
    const { w, c } = setup();
    const m = c.notifications().length;
    c.applyUnit(w.read(200, 190, [A], [w.snap('xml', A, 200, [{ bib: '1' }]), w.snap('xml', B, 200, [])]));
    expect(ofType(msgsOf(c, m), 'phase.deleted').map((x) => x['phaseId'])).toEqual([B]);
    expect(c.phaseIds()).not.toContain(B);
  });

  it('item 54 (m), empty schedule: B carried by the read\'s table is not one the statement would have removed; xml-schedule-emptied counts A only, and B stays', () => {
    const { w, c } = setup();
    const m = c.notifications().length;
    c.applyUnit(w.read(200, 190, [], [w.snap('xml', B, 200, [{ bib: '9' }])]));
    expect(ofType(msgsOf(c, m), 'phase.deleted'), 'an empty statement removes nothing').toEqual([]);
    expect(c.phaseIds()).toEqual(expect.arrayContaining([A, B]));
    const raised = (c.drainIngestDiagnostics() as Array<Record<string, any>>).filter((d) => d['kind'] === 'xml-schedule-emptied');
    expect(raised, 'raised once').toHaveLength(1);
    expect(raised[0], 'A would have gone; B is carried by its own table').toMatchObject({ count: 1 });
  });

  it('item 54 (m), re-baseline: an event re-baseline whose read omits B from the schedule while its table of B has one row keeps B; scope.replaced carries B\'s Attempt', () => {
    const { w, c } = setup();
    const m = c.notifications().length;
    c.applyUnit([w.rebaseline(200), ...w.read(200, 190, [A], [w.snap('xml', A, 200, [{ bib: '1' }]), w.snap('xml', B, 200, [{ bib: '9' }])])]);
    const unit = msgsOf(c, m);
    expect(ofType(unit, 'phase.deleted'), 'carried by its own table: not removed').toEqual([]);
    expect(c.phaseIds()).toContain(B);
    const replaced = ofType(unit, 'scope.replaced');
    expect(replaced).toHaveLength(1);
    expect((replaced[0]!['attempts'] as Array<{ attemptId: string }>).map((a) => a.attemptId)).toContain(`${B}:9`);
  });
});

describe('item 54 (n): "created again" means published', () => {
  it('item 54 (n): after A was removed, a classless observation of A\'s id sends no phase.updated and B keeps presenting sibling null; the first observation stating A\'s class sends the creating phase.updated once, B\'s phase.updated after it in the same unit', () => {
    const { w, c } = setup();
    c.applyUnit(w.read(200, 190, [B], [w.snap('xml', B, 200, [{ bib: '9' }])]));
    expect(sib(c, B), 'precondition: A removed, B presents null').toBeNull();

    const m = c.notifications().length;
    c.applyUnit([w.snap('tcp', A, 250, [{ bib: '1' }])]); // a TCP table of A states no class
    expect(msgsOf(c, m).filter((x) => x['type'].startsWith('phase.')), 'a classless observation creates nothing for a client').toEqual([]);
    expect(sib(c, B), 'B\'s stated sibling keeps presenting null').toBeNull();

    const m2 = c.notifications().length;
    c.applyUnit(w.read(300, 290, [A, B], w.described(300, A, 'first', null)));
    const unit = msgsOf(c, m2);
    const created = unit.findIndex((x) => x['type'] === 'phase.updated' && x['phaseId'] === A && x['fields']?.['classId'] === 'K1M');
    const second = unit.findIndex((x) => x['type'] === 'phase.updated' && x['phaseId'] === B && x['fields']?.['pair']?.['siblingPhaseId'] === A);
    expect(created, 'the creating phase.updated of A').toBeGreaterThanOrEqual(0);
    expect(second, 'B\'s phase.updated follows it in the same unit').toBeGreaterThan(created);
    expect(sib(c, B)).toBe(A);

    const m3 = c.notifications().length;
    c.applyUnit(w.read(400, 390, [A, B], w.described(400, A, 'first', null)));
    expect(ofType(msgsOf(c, m3), 'phase.updated').filter((x) => x['fields']?.['classId'] !== undefined), 'created once').toEqual([]);
  });
});
