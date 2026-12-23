/**
 * The bridge's delivery to live (DERIVATIONS §11.9 L2001-L2013, §5 L1539-L1543; CONTRACTS §2.8 L859-L861, §8.3 L1813-L1816;
 * CLIENT-OBLIGATIONS L32). A fake Clock (time moves only on `advance`) and a scripted `fetch`: answers and failures in order, every call
 * recorded with the time it left. The evidence is the contract text the issue cites and the old system's breaker that stayed open
 * (DERIVATIONS §11.9).
 */
import { describe, expect, it } from 'vitest';
import { fakeClock, T0, type FakeClock } from '../../ingest/__tests__/xml-reader-harness.js';
import {
  BACKOFF_MAX_MS,
  createDelivery,
  REQUEST_TIMEOUT_MS,
  RUNNING_INTERVAL_MS,
  type ColdView,
  type Delivery,
  type DeliveryLogEntry,
  type LiveConfig,
} from '../delivery.js';
import type { PushDescriptor } from '../types.js';

type J = Record<string, unknown>;
interface Call { at: number; method: string; url: string; key: string | null; body: J | null }
type Answer = Response | Error | 'hang' | ((call: Call) => Response | Error | 'hang');

const CFG: LiveConfig = { baseUrl: 'https://live.example/', apiKey: 'k-1' };

/** A scripted `fetch`: `answers` in order, then `fallback`; `hold()` makes the next call wait until released. */
function scripted(clock: FakeClock, answers: Answer[] = [], fallback: Answer = () => new Response(null, { status: 204 })) {
  const calls: Call[] = [];
  const held: { release: (r: Response) => void }[] = [];
  let holdNext = 0;
  const fetchFn = (async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const call: Call = {
      at: clock.now() - T0,
      method: init?.method ?? 'GET',
      url: String(input),
      key: headers.get('x-api-key'),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as J) : null,
    };
    calls.push(call);
    if (holdNext > 0) {
      holdNext--;
      return new Promise<Response>((resolve) => held.push({ release: resolve }));
    }
    let a = answers.length > 0 ? answers.shift()! : fallback;
    if (typeof a === 'function') a = a(call);
    if (a === 'hang')
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    if (a instanceof Error) throw a;
    return a;
  }) as typeof fetch;
  return {
    fetchFn,
    calls,
    hold(): void { holdNext++; },
    release(r: Response = new Response(null, { status: 204 })): void { held.shift()!.release(r); },
  };
}

function setup(answers: Answer[] = [], fallback?: Answer, config: LiveConfig | null = CFG) {
  const clock = fakeClock();
  const f = scripted(clock, answers, fallback);
  const log: DeliveryLogEntry[] = [];
  const d: Delivery = createDelivery({ clock, fetch: f.fetchFn, config: config ?? undefined, adminLog: (e) => log.push(e) });
  return { clock, f, d, log };
}

const known = (value: unknown): J => ({ state: 'known', value, observedAt: '2026-09-15T10:00:00.000Z', source: 'tcp', confidence: 'authoritative', provisional: false });
const attempt = (phaseId: string, bib: string, body: J): PushDescriptor =>
  ({ key: `attempt:${phaseId}:${bib}`, method: 'PUT', path: `/ingest/v2/attempts/${phaseId}/${bib}`, body } as PushDescriptor);
const attemptDel = (phaseId: string, bib: string): PushDescriptor =>
  ({ key: `attempt:${phaseId}:${bib}`, method: 'DELETE', path: `/ingest/v2/attempts/${phaseId}/${bib}`, body: null });
const entry = (id: string): PushDescriptor =>
  ({ key: `entry:${id}`, method: 'PUT', path: `/ingest/v2/entries/${id}`, body: { classId: 'K1M', displayName: id, isTeam: false, club: null, nation: null, ageCategoryId: null, eventBib: null, members: [] } } as PushDescriptor);
const running = (s: number): J => ({ outcome: known({ kind: 'running', elapsedSeconds: s, penaltySeconds: 0 }) });
const path = (c: Call): string => new URL(c.url).pathname;
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('one current state per resource (D L2004-L2005)', () => {
  it('three changes of one Attempt while a request is in flight produce exactly one further request, merged field by field', async () => {
    const { clock, f, d } = setup();
    f.hold();
    d.push([attempt('P1', '7', { status: known('on-course') })]);
    await clock.advance(0);
    expect(f.calls).toHaveLength(1);
    d.push([attempt('P1', '7', { gates: known([{ number: 1, penalty: 0 }]), status: known('on-course') })]);
    d.push([attempt('P1', '7', { gates: known([{ number: 1, penalty: 2 }]) })]);
    d.push([attempt('P1', '7', { timeToBeat: known(91.5) })]);
    await clock.advance(5000);
    expect(f.calls, 'nothing of one resource is in flight twice at once').toHaveLength(1);
    f.release();
    await clock.advance(5000);
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1]!.body).toEqual({ status: known('on-course'), gates: known([{ number: 1, penalty: 2 }]), timeToBeat: known(91.5) });
    expect(d.state().pendingResources).toBe(0);
  });

  it('a DELETE replaces everything waiting for its key; a PUT after a DELETE leaves after it, in the order produced (D L2004, issue: Order)', async () => {
    const { clock, f, d } = setup();
    f.hold();
    d.push([attempt('P1', '1', { status: known('at-start') })]);
    await clock.advance(0);
    d.push([attempt('P1', '7', { status: known('on-course') }), attemptDel('P1', '7')]);
    d.push([attemptDel('P1', '8'), attempt('P1', '8', { status: known('at-start') })]);
    f.release();
    await clock.advance(1000);
    expect(f.calls.map((c) => `${c.method} ${path(c)}`)).toEqual([
      'PUT /ingest/v2/attempts/P1/1',
      'DELETE /ingest/v2/attempts/P1/7',
      'DELETE /ingest/v2/attempts/P1/8',
      'PUT /ingest/v2/attempts/P1/8',
    ]);
    expect(f.calls[1]!.body).toBeNull();
    expect(f.calls[3]!.body).toEqual({ status: known('at-start') });
    expect(d.state().pendingResources).toBe(0);
  });

  it('a classification push queued before a Phase DELETE is not sent after it (comment of 2026-12-03; C L1741)', async () => {
    const { clock, f, d } = setup([new Error('ECONNREFUSED')]);
    d.push([{ key: 'phase:P1', method: 'PUT', path: '/ingest/v2/phases/P1', body: { status: 'running' } as never }]);
    await clock.advance(0); // fails: the Phase PUT waits again, first in line
    d.push([
      { key: 'classification:P1', method: 'PUT', path: '/ingest/v2/phases/P1/classification', body: { rows: [{ entryId: 'E1', bib: '1', rank: 1, order: 1, decidedIn: null }], asOf: '2026-09-15T10:00:00.000Z' } },
      attempt('P1', '7', { status: known('on-course') }),
      { key: 'phase:P1', method: 'DELETE', path: '/ingest/v2/phases/P1', body: null },
    ]);
    await clock.advance(BACKOFF_MAX_MS);
    const after = f.calls.slice(1).map((c) => `${c.method} ${path(c)}`);
    expect(after).toEqual(['DELETE /ingest/v2/phases/P1']);
    expect(d.state().pendingResources).toBe(0);
  });
});

describe('rate: running at most once a second per Attempt, status and gates at once (C L1813-L1816)', () => {
  it('a running tick is not sent twice within a second; the latest one leaves when the second has passed', async () => {
    const { clock, f, d } = setup();
    d.push([attempt('P1', '7', running(10))]);
    await clock.advance(300);
    d.push([attempt('P1', '7', running(10.3))]);
    await clock.advance(300);
    d.push([attempt('P1', '7', running(10.6))]);
    await clock.advance(RUNNING_INTERVAL_MS - 600 - 1);
    expect(f.calls.map((c) => c.at)).toEqual([0]);
    await clock.advance(1);
    expect(f.calls.map((c) => c.at)).toEqual([0, RUNNING_INTERVAL_MS]);
    expect(f.calls[1]!.body).toEqual(running(10.6));
    expect(RUNNING_INTERVAL_MS).toBe(1000);
  });

  it('a gate judgement or a status change after a running tick leaves at once', async () => {
    const { clock, f, d } = setup();
    d.push([attempt('P1', '7', running(10))]);
    await clock.advance(300);
    d.push([attempt('P1', '7', { gates: known([{ number: 1, penalty: 50 }]) })]);
    await clock.advance(0);
    expect(f.calls.map((c) => c.at)).toEqual([0, 300]);
    await clock.advance(100);
    d.push([attempt('P1', '7', { ...running(10.4), status: known('left-without-finish') })]);
    await clock.advance(0);
    expect(f.calls.map((c) => c.at)).toEqual([0, 300, 400]);
  });

  it('the rate is per Attempt: another Attempt\'s tick is not held by the first one\'s', async () => {
    const { clock, f, d } = setup();
    d.push([attempt('P1', '7', running(10))]);
    await clock.advance(300);
    d.push([attempt('P1', '7', running(10.3)), attempt('P1', '8', running(3))]);
    await clock.advance(0);
    expect(f.calls.map((c) => `${c.at} ${path(c)}`)).toEqual(['0 /ingest/v2/attempts/P1/7', '300 /ingest/v2/attempts/P1/8']);
  });
});

describe('failure: backoff for ever, no breaker (D L2006-L2007)', () => {
  it('network errors: the waits are 1, 2, 4 … s capped at 60 s, still trying after five failures and after a minute', async () => {
    const { clock, f, d } = setup([], new Error('ECONNREFUSED'));
    d.push([entry('E1')]);
    await clock.advance(0);
    expect(d.state().state).toBe('retrying');
    await clock.advance(60_000);
    expect(d.state().state, 'failing for a minute is not connected').toBe('retrying');
    await clock.advance(30 * 60_000);
    const waits = f.calls.slice(1).map((c, i) => c.at - f.calls[i]!.at);
    expect(waits.slice(0, 9)).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
    expect(waits.every((w) => w <= BACKOFF_MAX_MS)).toBe(true);
    expect(f.calls.length).toBeGreaterThan(30);
    expect(d.state().state).toBe('unreachable');
    expect(d.state().pendingResources).toBe(1);
    expect(d.state().lastError?.code).toBeTypeOf('string');
  });

  it('a 5xx and a timeout back off the same way, and the first accepted push clears it to connected', async () => {
    const { clock, f, d } = setup([json(503, { error: { code: 'x', message: 'down' } }), 'hang', new Error('reset')]);
    d.push([entry('E1')]);
    await clock.advance(0);
    await clock.advance(1000);
    expect(f.calls.map((c) => c.at)).toEqual([0, 1000]);
    await clock.advance(REQUEST_TIMEOUT_MS + 2000);
    expect(f.calls.map((c) => c.at)).toEqual([0, 1000, 1000 + REQUEST_TIMEOUT_MS + 2000]);
    await clock.advance(4000);
    expect(f.calls).toHaveLength(4);
    expect(d.state()).toEqual({ state: 'connected', pendingResources: 0, lastAcceptedAt: new Date(clock.now()).toISOString(), lastError: d.state().lastError });
    expect(d.state().lastError).not.toBeNull();
  });

  it('a 429 with Retry-After: 7 is not retried before 7 s', async () => {
    const { clock, f, d } = setup([json(429, { error: { code: 'rate-limited', message: 'slow down' } }, { 'retry-after': '7' })]);
    d.push([entry('E1')]);
    await clock.advance(6999);
    expect(f.calls).toHaveLength(1);
    await clock.advance(1);
    expect(f.calls.map((c) => c.at)).toEqual([0, 7000]);
    expect(d.state().pendingResources).toBe(0);
  });
});

describe('rejected: 401/403 stop sending and keep everything waiting (D L2008-L2009)', () => {
  it('a 401 is not retried and nothing waiting is thrown away; a new configuration sends it all', async () => {
    const { clock, f, d } = setup([json(401, { error: { code: 'unauthorized', message: 'bad key' } })]);
    d.push([entry('E1'), entry('E2')]);
    await clock.advance(0);
    d.push([entry('E3')]);
    await clock.advance(60 * 60_000);
    expect(f.calls).toHaveLength(1);
    expect(d.state()).toMatchObject({ state: 'rejected', pendingResources: 3, lastError: { code: 'unauthorized' } });
    d.configure({ ...CFG, apiKey: 'k-2' });
    await clock.advance(0);
    expect(f.calls.slice(1).map((c) => `${c.key} ${path(c)}`)).toEqual([
      'k-2 /ingest/v2/entries/E1',
      'k-2 /ingest/v2/entries/E2',
      'k-2 /ingest/v2/entries/E3',
    ]);
    expect(d.state()).toMatchObject({ state: 'connected', pendingResources: 0 });
  });

  it('a 403 is rejected the same way', async () => {
    const { clock, f, d } = setup([json(403, { error: { code: 'forbidden', message: 'no' } })]);
    d.push([entry('E1')]);
    await clock.advance(10 * 60_000);
    expect(f.calls).toHaveLength(1);
    expect(d.state()).toMatchObject({ state: 'rejected', pendingResources: 1 });
  });

  it('with no configuration nothing leaves, the state is not-configured, and a configuration sends what waits', async () => {
    const { clock, f, d } = setup([], undefined, null);
    d.push([entry('E1')]);
    await clock.advance(60_000);
    expect(f.calls).toHaveLength(0);
    expect(d.state()).toEqual({ state: 'not-configured', pendingResources: 1, lastAcceptedAt: null, lastError: null });
    d.configure(CFG);
    await clock.advance(0);
    expect(f.calls.map((c) => c.url)).toEqual(['https://live.example/ingest/v2/entries/E1']);
  });
});

describe('400: that resource dropped and logged by error.code, the others go on (D L2006; CLIENT-OBLIGATIONS L32)', () => {
  it('a 400 on one Entry does not stop the others; it is logged with code and details and sent again only when it changes', async () => {
    const details = [{ field: 'members', issue: 'required' }];
    const { clock, f, d, log } = setup([], (c) =>
      path(c) === '/ingest/v2/entries/E1' && f.calls.filter((x) => path(x) === path(c)).length === 1
        ? json(400, { error: { code: 'validation-failed', message: 'members: E2 is fine', details } })
        : new Response(null, { status: 204 }),
    );
    d.push([entry('E1'), entry('E2'), entry('E3')]);
    await clock.advance(10_000);
    expect(f.calls.map(path)).toEqual(['/ingest/v2/entries/E1', '/ingest/v2/entries/E2', '/ingest/v2/entries/E3']);
    expect(log).toEqual([expect.objectContaining({ key: 'entry:E1', code: 'validation-failed', details })]);
    expect(JSON.stringify(log)).not.toContain('E2 is fine');
    expect(d.state()).toMatchObject({ state: 'connected', pendingResources: 0 });
    d.push([entry('E1')]);
    await clock.advance(0);
    expect(f.calls.map(path).at(-1)).toBe('/ingest/v2/entries/E1');
  });
});

describe('re-push: after an outage every waiting resource, after a restart the whole current state (D L2010-L2011)', () => {
  it('after an outage everything changed during it is sent, once each', async () => {
    const { clock, f, d } = setup([new Error('down'), new Error('down'), new Error('down')]);
    d.push([entry('E1')]);
    await clock.advance(0);
    d.push([entry('E2'), attempt('P1', '7', { status: known('on-course') }), entry('E1')]);
    await clock.advance(10_000);
    expect(f.calls.slice(3).map(path)).toEqual(['/ingest/v2/entries/E1', '/ingest/v2/entries/E2', '/ingest/v2/attempts/P1/7']);
    expect(d.state()).toMatchObject({ state: 'connected', pendingResources: 0 });
  });

  it('a restart with a core of 3 Phases and 40 Attempts sends every Attempt by its own PUT and never the Phase replace', async () => {
    const phases = ['P1', 'P2', 'P3'];
    const attempts = Array.from({ length: 40 }, (_, i) => `${phases[i % 3]}:${i + 1}`);
    const view: ColdView = {
      classIds: () => ['K1M'],
      courseIds: () => ['1'],
      phaseIds: () => phases,
      entryIds: () => ['E1'],
      attempts: () => attempts,
      class: () => ({ classId: 'K1M', code: 'K1M', discipline: 'slalom', name: known('K1 men'), ageCategories: known([]) }),
      course: () => ({ courseId: '1', gates: known([{ number: 1, kind: 'downstream' }]), sectorEndsAfterGate: known([]), splitsAfterGate: known([]) }),
      phase: (id: string) => ({ phaseId: id, classId: 'K1M', kind: 'race', stage: 'run', scoringKind: 'duration', pair: null, heats: false, date: '2026-09-15', status: known('running') }),
      entry: () => ({ entryId: 'E1', classId: 'K1M', displayName: known('A'), isTeam: known(false), members: known([]) }),
      presented: (a: string) => ({ attemptId: a, phaseId: a.split(':')[0], bib: a.split(':')[1], status: known('finished'), gates: known([]) }),
      classification: () => undefined,
      oncourse: () => ({ attemptIds: ['P1:1'], featuredByUpstream: null, asOf: null }),
    } as unknown as ColdView;
    const { clock, f, d } = setup();
    d.coldStart(view);
    await clock.advance(60_000);
    const puts = f.calls.filter((c) => c.method === 'PUT').map(path);
    expect(puts.filter((p) => p.startsWith('/ingest/v2/attempts/'))).toHaveLength(40);
    expect(puts.filter((p) => p.endsWith('/attempts') && p.startsWith('/ingest/v2/phases/')), 'no Phase replace').toEqual([]);
    expect(puts).toEqual(expect.arrayContaining(['/ingest/v2/classes/K1M', '/ingest/v2/courses/1', '/ingest/v2/phases/P1', '/ingest/v2/phases/P2', '/ingest/v2/phases/P3', '/ingest/v2/entries/E1', '/ingest/v2/oncourse']));
    expect(d.state()).toMatchObject({ state: 'connected', pendingResources: 0 });
  });
});

describe('the request (http.ts): base address, X-API-Key, JSON', () => {
  it('a PUT carries the key and a JSON body under the base address; a DELETE carries no body', async () => {
    const { clock, f, d } = setup();
    d.push([entry('E1'), attemptDel('P1', '7')]);
    await clock.advance(0);
    expect(f.calls.map((c) => [c.method, c.url, c.key])).toEqual([
      ['PUT', 'https://live.example/ingest/v2/entries/E1', 'k-1'],
      ['DELETE', 'https://live.example/ingest/v2/attempts/P1/7', 'k-1'],
    ]);
    expect(f.calls[0]!.body).toMatchObject({ classId: 'K1M', displayName: 'E1' });
  });
});

describe('the request timeout is a limit of real time, whatever the replay speed', () => {
  it('at replay speed 15 a request answered after 2 s of real time is not timed out', async () => {
    const replay = fakeClock();
    const wall = fakeClock();
    const f = scripted(replay);
    const d = createDelivery({ clock: replay, requestClock: wall, fetch: f.fetchFn, config: CFG });
    f.hold();
    d.push([entry('E1')]);
    await replay.advance(0);
    expect(f.calls).toHaveLength(1);
    // 2 s of real time are 30 s on the replay clock, three times the timeout
    await replay.advance(2000 * 15);
    await wall.advance(2000);
    f.release();
    await replay.advance(0);
    expect(d.state().state).toBe('connected');
    expect(d.state().lastError ?? null).toBeNull();
    expect(f.calls, 'nothing was re-sent').toHaveLength(1);
  });

  it('a request that stays unanswered for the timeout in real time is timed out', async () => {
    const replay = fakeClock();
    const wall = fakeClock();
    const f = scripted(replay, ['hang']);
    const d = createDelivery({ clock: replay, requestClock: wall, fetch: f.fetchFn, config: CFG });
    d.push([entry('E1')]);
    await replay.advance(0);
    await wall.advance(REQUEST_TIMEOUT_MS);
    expect(d.state().lastError?.code).toBe('timeout');
  });
});
