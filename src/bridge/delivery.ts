/**
 * The bridge's delivery to live (DERIVATIONS §11.9, §5 `live`; CONTRACTS §2.8, §8.3). The mapper's descriptors in, requests out:
 * one current state per resource, coalesced; running ticks at most once a second per Attempt; backoff for ever with no breaker; `429` waits
 * for `Retry-After`; `401`/`403`/`404` stop sending and keep everything waiting until the configuration changes; a `400` drops that resource until it
 * changes again. Requests leave one at a time, in the order the keys first waited, so changes of one resource are never in flight twice and a
 * `DELETE` keeps its place before a later `PUT` of its key. Time only through the injected Clock, requests only through the injected `fetch`.
 */
import type { SourceStatus, WsMessage } from '@opencanoetiming/c123-contract';
import type { MergeCore } from '../core/index.js';
import type { Clock } from '../ingest/index.js';
import { sendPush, type LiveConfig } from './http.js';
import { drops, mapUnit } from './mapper.js';
import type { CoreView, PushDescriptor, PushKey } from './types.js';
import type { J } from '../utils/json.js';

export type { LiveConfig } from './http.js';

/** An Attempt whose waiting change is only its running outcome leaves at most once in this interval (CONTRACTS §8.3). */
export const RUNNING_INTERVAL_MS = 1000;
/** The first wait after a failure; each further failure doubles it up to the cap (DERIVATIONS §11.9). */
export const BACKOFF_MIN_MS = 1000;
export const BACKOFF_MAX_MS = 60_000;
/** A request not answered by then counts as a network failure. */
export const REQUEST_TIMEOUT_MS = 10_000;

export type LiveStatus = SourceStatus['live'];

/** A push live refused for its content (`400` and the other `4xx` that no retry fixes): the resource is dropped until it changes again. */
export interface DeliveryLogEntry {
  kind: 'live-push-refused';
  key: PushKey;
  method: 'PUT' | 'DELETE';
  path: string;
  status: number;
  code: string | null;
  /** Only on the codes that define it (CONTRACTS §1.4). */
  details?: unknown;
}

/** What a cold start reads: the mapper's view plus the lists of every resource the core presents. */
export type ColdView = CoreView & Pick<MergeCore, 'classIds' | 'courseIds' | 'entryIds' | 'oncourse'>;

export interface DeliveryOptions {
  clock: Clock;
  /** Real time, for the limit on one request to live; default `clock`. A replay runs `clock` faster than the network answers. */
  requestClock?: Clock;
  fetch: typeof fetch;
  /** No configuration: nothing leaves, everything waits (`not-configured`). */
  config?: LiveConfig;
  adminLog?: (entry: DeliveryLogEntry) => void;
}

export interface Delivery {
  /** The descriptors of one unit, in the unit's order. */
  push(descriptors: readonly PushDescriptor[]): void;
  /** After a restart there is no memory: the current state of every resource the core presents, each Attempt by its own `PUT`. */
  coldStart(view: ColdView): void;
  /** A changed configuration clears `rejected` and sends everything waiting. */
  configure(config: LiveConfig | undefined): void;
  state(): LiveStatus;
  stop(): void;
}

/** What waits for one key: a `DELETE` and the current `PUT` after it, never more. */
interface Slot {
  del?: PushDescriptor;
  put?: PushDescriptor;
}

const DETAILED = new Set(['validation-failed', 'write-not-possible', 'source-unavailable']);

const isAttempt = (key: PushKey): boolean => key.startsWith('attempt:');

/** A partial Attempt merges field by field, the newer field winning; every other resource is replaced whole. */
function merge(older: PushDescriptor | undefined, newer: PushDescriptor): PushDescriptor {
  if (older === undefined || !isAttempt(newer.key) || older.method !== 'PUT' || newer.method !== 'PUT') return newer;
  return { ...newer, body: { ...(older.body as J), ...(newer.body as J) } as PushDescriptor['body'] } as PushDescriptor;
}

/** The waiting change is only the Attempt's running outcome. */
function onlyRunning(p: PushDescriptor): boolean {
  if (!isAttempt(p.key) || p.method !== 'PUT') return false;
  const body = p.body as J;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'outcome') return false;
  const o = body['outcome'] as { state?: unknown; value?: { kind?: unknown } } | undefined;
  return o?.state === 'known' && o.value?.kind === 'running';
}

export function createDelivery(opts: DeliveryOptions): Delivery {
  const { clock, adminLog } = opts;
  const requestClock = opts.requestClock ?? clock;
  let config = opts.config;
  let waiting = new Map<PushKey, Slot>();
  let inFlight: { key: PushKey; push: PushDescriptor } | null = null;
  const lastSentAt = new Map<PushKey, number>();
  let generation = 0;
  let stopped = false;
  let rejected = false;
  let failing = false;
  let backoffMs = 0;
  let pauseTimer: unknown = null;
  let rateTimer: unknown = null;
  let lastAcceptedAt: string | null = null;
  let lastError: { code: string; at: string } | null = null;
  let abortInFlight: (() => void) | null = null;

  const iso = (): string => new Date(clock.now()).toISOString();
  const noteError = (code: string): void => {
    lastError = { code, at: iso() };
  };

  function enqueue(d: PushDescriptor): void {
    if (d.method === 'DELETE') {
      for (const k of [...waiting.keys()]) if (k !== d.key && drops(k, d)) waiting.delete(k);
      waiting.set(d.key, { del: d });
      return;
    }
    for (const k of [...waiting.keys()]) if (k !== d.key && drops(k, d)) waiting.delete(k);
    const slot = waiting.get(d.key);
    if (slot === undefined) waiting.set(d.key, { put: d });
    else slot.put = merge(slot.put, d);
  }

  /**
   * A push that did not land waits again, first in line, under anything newer for its key; a push a waiting one makes void (a whole-Phase replace over it) is not
   * requeued, so a newer change of its key keeps its place after that one.
   */
  function requeue(key: PushKey, sent: PushDescriptor): void {
    for (const [k, s] of waiting) if (k !== key && s.put !== undefined && drops(key, s.put)) return;
    const slot = waiting.get(key);
    let next: Slot;
    if (sent.method === 'DELETE') next = slot?.del ? slot : { del: sent, ...(slot?.put ? { put: slot.put } : {}) };
    else if (slot?.del) next = slot;
    else next = { put: slot?.put ? merge(sent, slot.put) : sent };
    const rest = [...waiting].filter(([k]) => k !== key);
    waiting = new Map([[key, next], ...rest]);
  }

  function clearRateTimer(): void {
    if (rateTimer !== null) clock.clearTimeout(rateTimer);
    rateTimer = null;
  }

  /** The first key due: a running-only Attempt waits out its interval without holding back the others. */
  function pick(): PushKey | undefined {
    const now = clock.now();
    let earliest = Infinity;
    for (const [key, slot] of waiting) {
      if (slot.del !== undefined || slot.put === undefined || !onlyRunning(slot.put)) return key;
      const due = (lastSentAt.get(key) ?? -Infinity) + RUNNING_INTERVAL_MS;
      if (now >= due) return key;
      earliest = Math.min(earliest, due);
    }
    if (earliest !== Infinity) {
      rateTimer = clock.setTimeout(() => {
        rateTimer = null;
        pump();
      }, earliest - now);
    }
    return undefined;
  }

  function pump(): void {
    if (stopped || config === undefined || rejected || pauseTimer !== null || inFlight !== null) return;
    clearRateTimer();
    const key = pick();
    if (key === undefined) return;
    const slot = waiting.get(key)!;
    let push: PushDescriptor;
    if (slot.del !== undefined) {
      push = slot.del;
      if (slot.put !== undefined) waiting.set(key, { put: slot.put });
      else waiting.delete(key);
    } else {
      push = slot.put!;
      waiting.delete(key);
    }
    send(key, push, config);
  }

  function send(key: PushKey, push: PushDescriptor, cfg: LiveConfig): void {
    inFlight = { key, push };
    if (push.method === 'PUT' && isAttempt(key)) lastSentAt.set(key, clock.now());
    const gen = generation;
    const controller = new AbortController();
    let settled = false;
    const settle = (): boolean => {
      if (settled) return false;
      settled = true;
      requestClock.clearTimeout(timer);
      abortInFlight = null;
      inFlight = null;
      return true;
    };
    const timer = requestClock.setTimeout(() => {
      if (!settle()) return;
      controller.abort();
      failed(key, push, 'timeout', gen);
    }, REQUEST_TIMEOUT_MS);
    abortInFlight = () => {
      if (settle()) controller.abort();
    };
    sendPush(opts.fetch, cfg, push, controller.signal).then(
      async (res) => {
        if (res.status >= 200 && res.status < 300) {
          if (!settle()) return;
          accepted();
          return;
        }
        const body = (await res.json().catch(() => undefined)) as
          { error?: { code?: unknown; details?: unknown } } | undefined;
        if (!settle()) return;
        answered(key, push, res, body?.error, gen);
      },
      () => {
        if (settle()) failed(key, push, 'network-error', gen);
      },
    );
  }

  function reached(): void {
    failing = false;
    backoffMs = 0;
  }

  function accepted(): void {
    lastAcceptedAt = iso();
    reached();
    pump();
  }

  function pause(ms: number): void {
    pauseTimer = clock.setTimeout(() => {
      pauseTimer = null;
      pump();
    }, ms);
  }

  function failed(key: PushKey, push: PushDescriptor, code: string, gen: number): void {
    requeue(key, push);
    if (gen !== generation) return pump();
    noteError(code);
    failing = true;
    backoffMs = backoffMs === 0 ? BACKOFF_MIN_MS : Math.min(backoffMs * 2, BACKOFF_MAX_MS);
    pause(backoffMs);
  }

  function answered(
    key: PushKey,
    push: PushDescriptor,
    res: Response,
    error: { code?: unknown; details?: unknown } | undefined,
    gen: number,
  ): void {
    const status = res.status;
    const code = typeof error?.code === 'string' ? error.code : null;
    if (status >= 500) return failed(key, push, code ?? `http-${status}`, gen);
    if (gen !== generation) {
      requeue(key, push);
      return pump();
    }
    // The ingest answers no 404 (CONTRACTS §8.3, §1.4): a 404 is a wrong base address, a configuration error like a refused key
    if (status === 401 || status === 403 || status === 404) {
      requeue(key, push);
      noteError(code ?? (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : 'not-found'));
      rejected = true;
      return;
    }
    if (status === 429) {
      const seconds = Number(res.headers.get('retry-after'));
      if (!Number.isFinite(seconds) || seconds < 0) return failed(key, push, code ?? 'rate-limited', gen);
      requeue(key, push);
      noteError(code ?? 'rate-limited');
      failing = true;
      return pause(seconds * 1000);
    }
    // 400 and every other 4xx: no retry fixes the content; the resource waits for its next change, the others go on
    noteError(code ?? `http-${status}`);
    reached();
    adminLog?.({
      kind: 'live-push-refused',
      key,
      method: push.method,
      path: push.path,
      status,
      code,
      ...(code !== null && DETAILED.has(code) && error?.details !== undefined ? { details: error.details } : {}),
    });
    pump();
  }

  function coldStart(view: ColdView): void {
    const m = (o: J): WsMessage => o as unknown as WsMessage;
    const oc = view.oncourse();
    const messages: WsMessage[] = [
      ...view.classIds().map((classId) => m({ type: 'class.updated', classId, fields: {} })),
      ...view.courseIds().map((courseId) => m({ type: 'course.updated', course: { courseId } })),
      ...view.phaseIds().map((phaseId) => m({ type: 'phase.updated', phaseId, fields: {} })),
      ...view.entryIds().map((entryId) => m({ type: 'entry.updated', entryId, fields: {} })),
      ...view
        .attempts()
        .map((attemptId) => m({ type: 'attempt.updated', attemptId, fields: view.presented(attemptId) })),
      ...view
        .phaseIds()
        .map((phaseId) => m({ type: 'standing.updated', standing: { scope: { kind: 'classification', phaseId } } })),
      m({
        type: 'oncourse.updated',
        attemptIds: oc.attemptIds,
        featuredByUpstream: oc.featuredByUpstream,
        asOf: oc.asOf,
      }),
    ];
    push(mapUnit(messages, view));
  }

  function push(descriptors: readonly PushDescriptor[]): void {
    for (const d of descriptors) enqueue(d);
    pump();
  }

  return {
    push,
    coldStart,
    configure(next) {
      config = next;
      generation++;
      rejected = false;
      reached();
      if (pauseTimer !== null) clock.clearTimeout(pauseTimer);
      pauseTimer = null;
      pump();
    },
    state() {
      const pendingResources = waiting.size + (inFlight !== null && !waiting.has(inFlight.key) ? 1 : 0);
      const state: LiveStatus['state'] =
        config === undefined
          ? 'not-configured'
          : rejected
            ? 'rejected'
            : failing
              ? backoffMs >= BACKOFF_MAX_MS
                ? 'unreachable'
                : 'retrying'
              : 'connected';
      return { state, pendingResources, lastAcceptedAt, lastError };
    },
    stop() {
      stopped = true;
      if (pauseTimer !== null) clock.clearTimeout(pauseTimer);
      pauseTimer = null;
      clearRateTimer();
      abortInFlight?.();
    },
  };
}
