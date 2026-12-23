/**
 * The bridge as the on-site process runs it (DERIVATIONS §5 `live`, §11.9; CONTRACTS §2.8): one delivery for the current event's
 * enabled entry, fed by the mapper. Without an enabled entry there is no delivery: `not-configured`, nothing waits, nothing leaves.
 *
 * - `reset` is the event change: the delivery of the previous event stops at once with everything it held, and one for the new event's own entry
 *   starts with the whole state of the core;
 * - `update` is a saved entry of the current event: a changed `url` or `apiKey` keeps what waited, clears `rejected` and re-pushes the whole
 *   state (a 404 or a 401/403 is only fixed by configuration); disabling drops the delivery; enabling starts one;
 * - `onChange` is called when `state`, `lastError.code` or the zero/non-zero of `pendingResources` changed, never for an accepted push alone.
 */
import type { Clock } from '../ingest/index.js';
import type { WsMessage } from '@opencanoetiming/c123-contract';
import { createDelivery, type ColdView, type Delivery, type DeliveryLogEntry, type LiveStatus } from './delivery.js';
import { mapUnit } from './mapper.js';

export type { DeliveryLogEntry, LiveStatus } from './delivery.js';

/** The bridge's settings for one event (`settings.json` `live`). */
export interface BridgeEntry {
  url: string;
  apiKey: string;
  enabled: boolean;
}

export interface BridgeOptions {
  clock: Clock;
  /** Real time for the limit on a request to live; default `clock` (see `DeliveryOptions.requestClock`). */
  requestClock?: Clock;
  fetch: typeof fetch;
  adminLog?: (entry: DeliveryLogEntry) => void;
  onChange?: () => void;
}

export interface Bridge {
  /** The event changed: drop everything of the previous one; start again only with `entry`, if enabled. */
  reset(entry: BridgeEntry | undefined, view: ColdView): void;
  /** The current event's entry was saved. */
  update(entry: BridgeEntry | undefined, view: ColdView): void;
  /** One on-site unit's stamped messages. */
  push(messages: readonly unknown[], view: ColdView): void;
  state(): LiveStatus;
  stop(): void;
}

const NOT_CONFIGURED: LiveStatus = {
  state: 'not-configured',
  pendingResources: 0,
  lastAcceptedAt: null,
  lastError: null,
};
const summary = (s: LiveStatus): string => `${s.state}|${s.lastError?.code ?? ''}|${s.pendingResources > 0}`;

export function createBridge(opts: BridgeOptions): Bridge {
  let delivery: Delivery | undefined;
  let entry: BridgeEntry | undefined;
  let last = summary(NOT_CONFIGURED);
  let stopped = false;

  const state = (): LiveStatus => delivery?.state() ?? NOT_CONFIGURED;
  const check = (): void => {
    if (stopped) return;
    const now = summary(state());
    if (now === last) return;
    last = now;
    opts.onChange?.();
  };
  /** The delivery settles a request in its own promise callbacks: the state is read once they ran. */
  const later = (): void => {
    setImmediate(check);
  };
  /** Each response is read whole here, so the delivery's own reading of it settles without further I/O before `later` reads the state. */
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    try {
      const res = await opts.fetch(input, init);
      const text = await res.text();
      const empty = text === '' || res.status === 204 || res.status === 205 || res.status === 304;
      return new Response(empty ? null : text, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    } finally {
      later();
    }
  }) as typeof fetch;
  const checked = (base: Clock): Clock => ({
    ...base,
    setTimeout: (fn, ms) =>
      base.setTimeout(() => {
        fn();
        check();
      }, ms),
  });
  const clock = checked(opts.clock);
  const requestClock = opts.requestClock === undefined ? clock : checked(opts.requestClock);

  const drop = (): void => {
    delivery?.stop();
    delivery = undefined;
  };
  const start = (e: BridgeEntry, view: ColdView): void => {
    delivery = createDelivery({
      clock,
      requestClock,
      fetch: fetchFn,
      config: { baseUrl: e.url, apiKey: e.apiKey },
      ...(opts.adminLog !== undefined ? { adminLog: opts.adminLog } : {}),
    });
    delivery.coldStart(view);
  };

  return {
    reset(next, view) {
      drop();
      entry = next?.enabled === true ? { ...next } : undefined;
      if (entry !== undefined) start(entry, view);
      check();
    },
    update(next, view) {
      const was = entry;
      entry = next?.enabled === true ? { ...next } : undefined;
      if (entry === undefined) drop();
      else if (delivery === undefined || was === undefined) start(entry, view);
      else if (was.url !== entry.url || was.apiKey !== entry.apiKey) {
        delivery.configure({ baseUrl: entry.url, apiKey: entry.apiKey });
        delivery.coldStart(view);
      }
      check();
    },
    push(messages, view) {
      if (delivery === undefined) return;
      delivery.push(mapUnit(messages as readonly WsMessage[], view));
      check();
    },
    state,
    stop() {
      drop();
      stopped = true;
    },
  };
}
