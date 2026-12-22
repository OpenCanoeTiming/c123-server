import { describe, it, expect } from 'vitest';
import { parseTcp, parseXmlSnapshot } from '../index.js';
import { TCP } from './fixtures/tcp.js';
import { ctx, xmlFixture, obsOf, rowOf } from './helpers.js';

// #247 (DERIVATIONS §0.2): `eventTime = Phase.date + time of day + the venue's IANA zone`, never a fixed offset. Recorded lines (nkz-19so, fixtures/tcp.ts and
// fixtures/xml.ts) with the Phase's date on each switch day of 2026 (2026-03-29 spring, 2026-10-25 autumn). The recorded times of day (9:55, 11:11) lie after
// the switch hour on both days, so the offsets that §0.2 fixes are +02:00 on the spring day and +01:00 on the autumn day; a fixed +02:00 passes the first only.
// The repeated autumn hour is not exercised here: its rule has its own unit tests (event-time.test.ts).

const utc = (iso: string): number => Date.parse(iso);

describe('#247 §0.2 on switch days, recorded lines', () => {
  const finished = (date: string) => parseTcp(TCP.onCourseFinished, ctx({ phaseDates: { K1M_BR1_19: date } }));

  it('TCP OnCourse (dtStart 9:54:18.070, dtFinish 9:55:46.920), Phase date 2026-03-29: +02:00, the status eventTime and the onCourse instants', () => {
    const els = finished('2026-03-29');
    expect(utc(obsOf(els, 'status')!['eventTime'])).toBe(utc('2026-03-29T07:55:46.920Z'));
    expect(obsOf(els, 'onCourse')!['value']).toEqual({ dtStart: '2026-03-29T07:54:18.070Z', dtFinish: '2026-03-29T07:55:46.920Z' });
    expect(utc(obsOf(els, 'outcome')!['eventTime'])).toBe(utc('2026-03-29T07:55:46.920Z'));
  });

  it('the same line, Phase date 2026-10-25: +01:00 (08:55:46.920Z, not the +02:00 of the summer day)', () => {
    const els = finished('2026-10-25');
    expect(utc(obsOf(els, 'status')!['eventTime'])).toBe(utc('2026-10-25T08:55:46.920Z'));
    expect(obsOf(els, 'onCourse')!['value']).toEqual({ dtStart: '2026-10-25T08:54:18.070Z', dtFinish: '2026-10-25T08:55:46.920Z' });
    expect(utc(obsOf(els, 'outcome')!['eventTime'])).toBe(utc('2026-10-25T08:55:46.920Z'));
  });

  // The XML takes a Phase's date from its own Schedule row, so the switch day is put into the recorded StartTime (K1M_BR2_19, bib 108, dtFinish 11:11:52.840).
  const xmlOn = (startTime: string) =>
    rowOf(parseXmlSnapshot(xmlFixture('slalom.xml').replace('<StartTime>2026-09-19T11:04:20+02:00</StartTime>', `<StartTime>${startTime}</StartTime>`), ctx()), 'K1M_BR2_19', '108');

  it('XML row (dtFinish 11:11:52.840), Schedule date 2026-03-29: finishTime 09:11:52.840Z', () => {
    expect(utc(xmlOn('2026-03-29T11:04:20+02:00')['finishTime'])).toBe(utc('2026-03-29T09:11:52.840Z'));
  });

  it('XML row, Schedule date 2026-10-25: finishTime 10:11:52.840Z', () => {
    expect(utc(xmlOn('2026-10-25T11:04:20+01:00')['finishTime'])).toBe(utc('2026-10-25T10:11:52.840Z'));
  });
});
