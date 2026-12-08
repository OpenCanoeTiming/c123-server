/**
 * #531: after a re-baseline (CONTRACTS §4 step 4, §8.3) an Attempt change that waits in a slot queued before the whole-Phase replace must not
 * leave before it and be overwritten by it. Evidence: recording `jarni-so-odp` with a re-baseline of `C1M_BR2_18`, where live kept
 * `C1M_BR2_18:10 courseOrder 2` while the on-site server held 1 (found by `check:live`); the sequence below is the issue's reproduction.
 */
import { describe, expect, it } from 'vitest';
import { fakeClock, type FakeClock } from '../../ingest/__tests__/xml-reader-harness.js';
import { createDelivery, type LiveConfig } from '../delivery.js';
import type { PushDescriptor } from '../types.js';

type J = Record<string, unknown>;
interface Call { method: string; path: string; body: J | null }

const CFG: LiveConfig = { baseUrl: 'https://live.example/', apiKey: 'k-1' };

/**
 * A fake live: every `PUT`/`DELETE` it accepts is applied, so `courseOrder(bib)` is what live holds. `hold()` keeps the next request in flight
 * until `release()`; `failNext()` makes the next request a network error.
 */
function fakeLive(clock: FakeClock) {
  const calls: Call[] = [];
  const attempts = new Map<string, J>();
  const held: (() => void)[] = [];
  let holdNext = 0;
  let failNext = 0;
  const apply = (c: Call): void => {
    const m = /^\/ingest\/v2\/(?:attempts\/([^/]+)\/([^/]+)|phases\/([^/]+)\/attempts)$/.exec(c.path);
    if (m === null) return;
    if (m[3] !== undefined) {
      for (const k of [...attempts.keys()]) if (k.startsWith(`${m[3]}:`)) attempts.delete(k);
      for (const a of (c.body!['attempts'] as J[])) {
        const { bib, ...rest } = a;
        attempts.set(`${m[3]}:${bib as string}`, rest);
      }
    } else if (c.method === 'DELETE') attempts.delete(`${m[1]}:${m[2]}`);
    else attempts.set(`${m[1]}:${m[2]}`, { ...attempts.get(`${m[1]}:${m[2]}`), ...c.body });
  };
  const fetchFn = (async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const call: Call = {
      method: init?.method ?? 'GET',
      path: new URL(String(input)).pathname,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as J) : null,
    };
    calls.push(call);
    if (failNext > 0) {
      failNext--;
      throw new Error('ECONNRESET');
    }
    if (holdNext > 0) {
      holdNext--;
      await new Promise<void>((resolve) => held.push(resolve));
    }
    apply(call);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return {
    fetchFn,
    calls,
    hold(): void { holdNext++; },
    failNext(): void { failNext++; },
    release(): void { held.shift()!(); },
    courseOrder(phaseId: string, bib: string): unknown {
      return (attempts.get(`${phaseId}:${bib}`)?.['courseOrder'] as { value?: unknown } | undefined)?.value;
    },
  };
}

const known = (value: unknown): J =>
  ({ state: 'known', value, observedAt: '2026-04-18T10:00:00.000Z', source: 'tcp', confidence: 'authoritative', provisional: false });
const P = 'C1M_BR2_18';
const attempt = (bib: string, body: J): PushDescriptor =>
  ({ key: `attempt:${P}:${bib}`, method: 'PUT', path: `/ingest/v2/attempts/${P}/${bib}`, body } as PushDescriptor);
const replace = (rows: J[]): PushDescriptor =>
  ({ key: `phase-attempts:${P}`, method: 'PUT', path: `/ingest/v2/phases/${P}/attempts`, body: { attempts: rows } } as PushDescriptor);
const other: PushDescriptor =
  { key: 'oncourse', method: 'PUT', path: '/ingest/v2/oncourse', body: { attemptIds: [], featuredByUpstream: null } } as PushDescriptor;

describe('#531 an Attempt change queued before a whole-Phase replace is not overwritten by it', () => {
  it('the issue sequence: live ends at the on-site value, courseOrder 1', async () => {
    const clock = fakeClock();
    const live = fakeLive(clock);
    const d = createDelivery({ clock, fetch: live.fetchFn, config: CFG });
    live.hold();
    d.push([other]); // one push in flight holds the queue
    await clock.advance(0);
    d.push([attempt('10', { courseOrder: known(2) })]);
    d.push([replace([{ bib: '10', courseOrder: known(2) }])]);
    d.push([attempt('10', { courseOrder: known(1) })]);
    live.release();
    await clock.advance(1000);
    expect(live.courseOrder(P, '10')).toBe(1);
    expect(d.state().pendingResources).toBe(0);
  });

  it('an Attempt push that fails while the replace waits does not carry a newer value of that Attempt before the replace', async () => {
    const clock = fakeClock();
    const live = fakeLive(clock);
    const d = createDelivery({ clock, fetch: live.fetchFn, config: CFG });
    live.failNext();
    d.push([attempt('10', { courseOrder: known(2) })]); // in flight, will fail
    d.push([replace([{ bib: '10', courseOrder: known(2) }])]);
    d.push([attempt('10', { courseOrder: known(1) })]);
    await clock.advance(0);
    await clock.advance(60_000);
    expect(live.courseOrder(P, '10')).toBe(1);
    expect(d.state().pendingResources).toBe(0);
  });
});
