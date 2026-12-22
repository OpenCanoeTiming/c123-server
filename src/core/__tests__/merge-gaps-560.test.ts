import { describe, it, expect } from 'vitest';
import { createMergeCore } from '../index.js';
import type { GivenElement, MergePort } from '../../__tests__/conformance/port.js';
import { at, diagnosticKinds, field, kit } from './kit.js';

// #560 (#339 reconnect and equal ages; #265 survivors c5, d3, d4, e2, h2, h6): rules of the merge core that no test broke. Hand streams in the
// element shape of the conformance vectors (kit.ts), each from the contract sentence named in its title, never from running the core.

const A = 'K1M_BR1_6:9';
const P = 'K1M_BR1_6';
const dur = (runSeconds: number, penaltySeconds = 0) => ({ kind: 'duration', runSeconds, penaltySeconds, totalSeconds: runSeconds + penaltySeconds });
const row = (runSeconds: number) => ({ outcome: dur(runSeconds), judgingComplete: true });
const conn = (k: ReturnType<typeof kit>, name: 'tcp-connected' | 'tcp-disconnected', t: number): GivenElement[] => [k.event(name, at(t))];
const runOf = (c: ReturnType<ReturnType<typeof kit>['core']>): unknown => (field(c, A, 'outcome') as { value?: { runSeconds?: number } }).value?.runSeconds;

describe('#339 INV-2 rule 2 (DERIVATIONS §11.12): tcp wins while TCP has stayed connected since that tcp observation was ingested', () => {
  it('a connection announced twice with no disconnect between is not "stayed connected": an XML row of later content is presented', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), row(80))]);
    c.applyUnit(conn(k, 'tcp-connected', 20));
    c.applyUnit(k.xml(at(100), at(50), row(81)));
    expect(runOf(c)).toBe(81);
  });

  it('control: the same stream with no second connect keeps the tcp row (TCP never left)', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), row(80))]);
    c.applyUnit(k.xml(at(100), at(50), row(81)));
    expect(runOf(c)).toBe(80);
  });
});

describe('#339 INV-2c (DERIVATIONS §11.23): a results-table observation supersedes the other source\'s only when its content is newer', () => {
  const afterOutage = (changedAfter: number) => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), row(80))]);
    c.applyUnit(conn(k, 'tcp-disconnected', 20));
    c.applyUnit(conn(k, 'tcp-connected', 30));
    c.applyUnit(k.xml(at(100), at(changedAfter), row(81)));
    return c;
  };
  it('a content age equal to the tcp observation\'s latest delivery is not newer: the tcp row stays', () => {
    expect(runOf(afterOutage(10))).toBe(80);
  });
  it('control: one millisecond later it is newer and the XML row is presented', () => {
    expect(runOf(afterOutage(10.001))).toBe(81);
  });
});

describe('#265 c5 INV-2b (DERIVATIONS §11.28): a disagreement is raised only when both observations have settled', () => {
  it('a tcp row whose judging is not complete, an XML row of later content with another value: no source-disagreement; once it settles, raised', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit([k.snap('tcp', at(100), { outcome: dur(82.36, 2), judgingComplete: false })]);
    c.applyUnit(k.xml(at(160), at(150), { outcome: dur(82.36, 52), judgingComplete: true }));
    expect(diagnosticKinds(c)).not.toContain('source-disagreement');
    c.applyUnit([k.snap('tcp', at(200), { outcome: dur(82.36, 2), judgingComplete: true })]);
    c.applyUnit(k.xml(at(260), at(250), { outcome: dur(82.36, 52), judgingComplete: true }));
    expect(diagnosticKinds(c)).toContain('source-disagreement');
  });
});

describe('#265 e2 §2.6, DERIVATIONS §11.22: a mark the guard refused holds back the whole of its row, a field tcp does not hold included', () => {
  const finishedThenReconnect = () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(100), row(90))]);
    c.applyUnit(conn(k, 'tcp-disconnected', 110));
    c.applyUnit(conn(k, 'tcp-connected', 120));
    return { k, c };
  };
  it('after a reconnect an XML dsq of content older than the tcp row\'s delivery is refused: status stays finished, its countingRun (XML only) is not presented', () => {
    const { k, c } = finishedThenReconnect();
    c.applyUnit(k.xml(at(200), at(50), { status: 'dsq', countingRun: 1 }));
    expect(field(c, A, 'status')).toMatchObject({ value: 'finished', source: 'tcp' });
    expect(field(c, A, 'countingRun')).toEqual({ state: 'not-yet' });
  });
  it('control: the next read, of content later than the tcp delivery, presents the mark and the countingRun together', () => {
    const { k, c } = finishedThenReconnect();
    c.applyUnit(k.xml(at(200), at(50), { status: 'dsq', countingRun: 1 }));
    c.applyUnit(k.xml(at(260), at(250), { status: 'dsq', countingRun: 1 }));
    expect(field(c, A, 'status')).toMatchObject({ value: 'dsq', source: 'xml' });
    expect(field(c, A, 'countingRun')).toMatchObject({ state: 'known', value: 1 });
  });
});

describe('#265 h2 INV-2d (DERIVATIONS §11.13, §11.12): non-ranked is a finished run, so a stream that lists the Attempt on course contradicts it; a mark is no finish', () => {
  it('a non-ranked row with a time, then the listing with the start and no finish: status on-course, contradicted-finish raised', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), { status: 'non-ranked', ...row(90) })]);
    expect(field(c, A, 'status')).toMatchObject({ value: 'non-ranked' });
    c.applyUnit(k.listing(at(20), at(-80)));
    expect(field(c, A, 'status')).toMatchObject({ value: 'on-course' });
    expect(diagnosticKinds(c)).toContain('contradicted-finish');
  });
  it('control: a dsq row with a time is no finish, the listing contradicts nothing', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), { status: 'dsq', ...row(90) })]);
    c.applyUnit(k.listing(at(20), at(-80)));
    expect(diagnosticKinds(c)).not.toContain('contradicted-finish');
  });
});

describe('#265 d3 INV-5 (CONTRACTS §4): a row that changes the source\'s status takes its own envelope', () => {
  it('a tcp dsq, then a tcp row with a time and no mark: status finished carries the second row\'s observedAt, not the dsq\'s', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit(conn(k, 'tcp-connected', 0));
    c.applyUnit([k.snap('tcp', at(10), { status: 'dns' })]);
    c.applyUnit([k.snap('tcp', at(20), row(90))]);
    expect(field(c, A, 'status')).toMatchObject({ value: 'finished', observedAt: at(20) });
  });
});

describe('#265 d4 (DERIVATIONS §4.5 "Failure mode"): run 1 is unavailable{not-configured} once run 2 has been observed, a mark of run 2 included', () => {
  it('xml not configured, run 1 never observed, run 2 stated only as a dns: the first run\'s outcome is unavailable{not-configured}', () => {
    const state = (id: string, f: string, value: unknown): GivenElement =>
      ({ ingestSeq: 0, observedAt: at(0), phaseId: id, field: f, source: 'tcp', kind: 'result-row', value, confidence: 'authoritative' }) as GivenElement;
    const c = createMergeCore({ attemptId: 'K1M_BR2_6:9', xmlConfigured: false }) as MergePort;
    c.applyUnit([
      state('K1M_BR2_6', 'classId', 'K1M'), state('K1M_BR2_6', 'format', 'BR2'),
      state('K1M_BR2_6', 'pair', { role: 'second', siblingPhaseId: 'K1M_BR1_6', combination: 'best' }),
    ]);
    c.applyUnit([{ ingestSeq: 1, attemptId: 'K1M_BR2_6:9', field: 'status', source: 'tcp', kind: 'result-row', observedAt: at(5), value: 'dns', confidence: 'authoritative' } as GivenElement]);
    expect(c.presented('K1M_BR2_6:9')['status']).toMatchObject({ value: 'dns' });
    expect(c.presented('K1M_BR1_6:9')['outcome']).toMatchObject({ state: 'unavailable', reason: 'not-configured' });
  });
});

describe('#265 h6 INV-2 rule 4 (CONTRACTS §2.9 example): a retraction resolves a pending write mismatched, with the time the table said so', () => {
  it('the write request carries confirmedAt of the retracting push and no confirmedValue', () => {
    const k = kit(A, P);
    const c = k.core();
    c.applyUnit([k.snap('tcp', at(0), { outcome: dur(82.36), gates: [{ number: 4, penalty: 0 }], judgingComplete: true })]);
    c.applyUnit([k.obs('gates', 'tcp', 'result-row', at(10), [{ number: 4, penalty: 2 }], { source: 'operator-write', kind: 'operator', run: 1 } as never)]);
    expect((c.writeRequest() as { status?: string }).status).toBe('pending');
    c.applyUnit([k.snap('tcp', at(100), {}, 'start-list')]);
    const w = c.writeRequest() as { status?: string; confirmedAt?: string; confirmedValue?: unknown };
    expect(w.status).toBe('mismatched');
    expect(w.confirmedAt).toBe(at(100));
    expect(w).not.toHaveProperty('confirmedValue');
  });
});
