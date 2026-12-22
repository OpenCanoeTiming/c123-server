import { describe, it, expect } from 'vitest';
import { slalomSlots } from '../../ingest/__tests__/helpers.js';
import type { GivenElement } from '../../__tests__/conformance/port.js';
import { at, kit, type Core, type Unit } from './kit.js';

// #560 (#265 N9 and survivors f1 to f4; the #334 test is in row-cell-and-carry.test.ts): the second-run carry (CONTRACTS §1.2 condition 3, DERIVATIONS §11.2). It begins at the Attempt's first
// on-course listing in run 2, staged or started; it ends field by field at a row of run 2 carrying its time or its mark; a row without either restates
// run 1's values and leaves them carried; a retraction of the restating row ends its restatement. Hand streams (no recording holds the shapes), a bound
// course throughout, so a field that is not carried is `provisional: false` (an unbound course would make it provisional by the judging clause, §4.4).

const P = 'K1M_BR2_19';
const A = `${P}:9`;
const el = (e: unknown): GivenElement => e as GivenElement;
const connect: Unit = [el({ ingestSeq: 0, event: 'tcp-connected', observedAt: at(0) })];
/** The Phase's bound course: `courseId` from the XML, its slots from the course. */
const bound = (rewrite: GivenElement): Unit => [
  rewrite,
  el({ ingestSeq: 0, observedAt: at(0), phaseId: P, field: 'courseId', source: 'xml', kind: 'result-row', value: '1', confidence: 'authoritative' }),
  el({ ingestSeq: 0, observedAt: at(0), courseId: '1', field: 'slots', source: 'xml', kind: 'result-row', value: slalomSlots(19), confidence: 'authoritative' }),
];
const RUN1 = { placement: { rank: 3, order: 3 }, pairTotal: 82.36 };
const dur = (s: number) => ({ kind: 'duration', runSeconds: s, penaltySeconds: 0, totalSeconds: s });
const prov = (c: Core, f: string): unknown => (c.presented(A)[f] as { provisional?: boolean }).provisional;
const both = (c: Core): unknown[] => [prov(c, 'placement'), prov(c, 'pairTotal')];
const fresh = () => {
  const k = kit(A, P);
  const c = k.core();
  for (const u of [connect, bound(k.rewrite(at(0), null))]) c.applyUnit(u);
  return { k, c };
};

describe('#560 f1, f2: a row of run 2 without time or mark, past the first listing, leaves the fields carried (DERIVATIONS §11.2 "A row of run 2 without either restates run 1\'s values and leaves them carried")', () => {
  it('f1: the listing first, nothing known; then the time-empty row: placement and pairTotal provisional', () => {
    const { k, c } = fresh();
    c.applyUnit(k.listing(at(1), null));
    expect(both(c)).toEqual([undefined, undefined]);
    c.applyUnit([k.snap('tcp', at(10), { ...RUN1, timeEmpty: true })]);
    expect(both(c)).toEqual([true, true]);
  });

  it('f2: the same with a row that has no time but is not flagged time-empty (a row stating the fields only): provisional', () => {
    const { k, c } = fresh();
    c.applyUnit(k.listing(at(1), null));
    c.applyUnit([k.snap('tcp', at(10), { ...RUN1 })]);
    expect(both(c)).toEqual([true, true]);
  });
});

describe('#560 f3, f4: where the carry begins', () => {
  it('f3: a result of this run was already presented from the table (time and placement), then the first listing carries the finish: nothing carried, the row restated the fields', () => {
    const { k, c } = fresh();
    c.applyUnit([k.snap('tcp', at(1), { ...RUN1, outcome: dur(82.36) })]);
    expect(both(c)).toEqual([false, false]);
    c.applyUnit(k.listing(at(3), at(-80), at(2), { runSeconds: 82.36 }));
    expect(both(c)).toEqual([false, false]);
  });

  it('f4: a first listing that already carries a finish (no row of this run yet) begins the carry: provisional', () => {
    const { k, c } = fresh();
    c.applyUnit([k.snap('tcp', at(1), { ...RUN1, timeEmpty: true })]);
    c.applyUnit(k.listing(at(3), at(-80), at(2)));
    expect(both(c)).toEqual([true, true]);
  });
});

describe('#560 N9: every clearing of the restated fields (DERIVATIONS §11.2 "A retraction of the restating row ends its restatement"; INV-2d; re-baseline step 1)', () => {
  it('N9 retract: a dns row restated the fields, the dns cleared in place (a time-empty row), the row leaves them carried again', () => {
    const { k, c } = fresh();
    c.applyUnit(k.listing(at(1), null));
    c.applyUnit([k.snap('tcp', at(10), { ...RUN1, status: 'dns' })]);
    expect(both(c)).toEqual([false, false]);
    c.applyUnit([k.snap('tcp', at(20), { ...RUN1, timeEmpty: true })]);
    expect(both(c)).toEqual([true, true]);
  });

  it('N9 contradict: a time row restated the fields, the stream contradicts its finish (listed started, no finish), the time-empty row that follows leaves them carried', () => {
    const { k, c } = fresh();
    c.applyUnit(k.listing(at(1), null));
    c.applyUnit([k.snap('tcp', at(10), { ...RUN1, outcome: dur(82.36) })]);
    expect(both(c)).toEqual([false, false]);
    c.applyUnit(k.listing(at(12), at(-70)));
    c.applyUnit([k.snap('tcp', at(20), { ...RUN1, timeEmpty: true })]);
    expect(both(c)).toEqual([true, true]);
  });

  it('N9 re-baseline: a dns row restated the fields, the Phase is re-baselined (the mark goes, nothing of a result stays), the time-empty row that follows leaves them carried', () => {
    const { k, c } = fresh();
    c.applyUnit(k.listing(at(1), null));
    c.applyUnit([k.snap('tcp', at(10), { ...RUN1, status: 'dns' })]);
    expect(both(c)).toEqual([false, false]);
    c.applyUnit([el({ ingestSeq: 0, event: 'rebaseline', observedAt: at(15), scope: { kind: 'phase', phaseId: P } })]);
    c.applyUnit([k.snap('tcp', at(20), { ...RUN1, timeEmpty: true })]);
    expect(both(c)).toEqual([true, true]);
  });
});
