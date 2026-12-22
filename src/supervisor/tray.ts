/**
 * Tray and notifications on the supervisor (#462), so they survive a restart of the on-site process.
 *
 * While the child is up, `GET /api/sources` is asked every 4 s (tray: green "Connected to C123" on `tcp.state` `connected`, yellow
 * "Disconnected from C123" otherwise; `not-configured` is green "No C123 TCP source configured", without a notification), with `GET /api/clients` (a client going from online to offline) and `GET /api/admin/xml-mismatch`
 * (#460, detected or not). While the child is down or restarting the tray is red "Server restarting"; the next `listening` clears it.
 * A notification is sent once per change, never per poll. A failed or non-200 answer is "no change". A tray or notifier that throws
 * is logged and ignored: nothing here stops the supervisor or the child.
 */
import type { Clock } from '../ingest/index.js';
import type { TrayStatus } from '../tray/icons.js';

export const POLL_MS = 4000;

export interface TrayLike {
  setStatus(status: TrayStatus, message: string): void;
}
export interface NotifierLike {
  notify(o: { title: string; message: string; type?: 'info' | 'warning' | 'error' }): void;
}
export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface TrayDriver {
  /** The child printed `listening`; `restarted` when an earlier child exited unasked. */
  up(restarted: boolean): void;
  /** The child exited unasked and is being restarted. */
  down(): void;
  stop(): void;
}

export interface TrayDriverOptions {
  port: number;
  tray: TrayLike;
  notifier: NotifierLike;
  fetch: FetchLike;
  clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>;
  log: (line: string) => void;
}

const TITLE = 'C123 Server';
const TITLE_XML = 'C123 Server — XML';

export function createTrayDriver(o: TrayDriverOptions): TrayDriver {
  let generation = 0;
  let timer: unknown;
  let tcp: boolean | undefined;
  let clients: Map<string, boolean> | undefined;
  let mismatch = false;

  const guard = (what: string, f: () => void): void => {
    try {
      f();
    } catch (e) {
      o.log(`${what} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const status = (s: TrayStatus, m: string): void => guard('tray', () => o.tray.setStatus(s, m));
  const notify = (title: string, message: string, type: 'info' | 'warning' | 'error'): void =>
    guard('notification', () => o.notifier.notify({ title, message, type }));

  const get = async (path: string): Promise<Record<string, unknown> | undefined> => {
    try {
      const r = await o.fetch(`http://localhost:${o.port}${path}`, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return undefined;
      const body: unknown = await r.json();
      return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  };

  const poll = async (gen: number): Promise<void> => {
    const [sources, clientList, xml] = await Promise.all([
      get('/api/sources'),
      get('/api/clients'),
      get('/api/admin/xml-mismatch'),
    ]);
    if (gen !== generation) return;
    guard('poll', () => {
      const state = (sources?.['tcp'] as { state?: unknown } | undefined)?.state;
      if (state === 'not-configured') {
        // No TCP source is configured (an XML-only process): nothing is wrong, and a missing source must not nag (CONTRACTS §2.8).
        status('ok', 'No C123 TCP source configured');
        tcp = undefined;
      } else if (typeof state === 'string') {
        const connected = state === 'connected';
        if (connected) status('ok', 'Connected to C123');
        else status('warning', 'Disconnected from C123');
        if (connected && tcp !== true) notify(TITLE, 'Connected to C123', 'info');
        if (!connected && tcp === true) notify(TITLE, 'Disconnected from C123', 'warning');
        tcp = connected;
      }
      const list = clientList?.['clients'];
      if (Array.isArray(list)) {
        const next = new Map<string, boolean>();
        for (const c of list as { ip?: unknown; label?: unknown; online?: unknown }[]) {
          const ip = String(c.ip);
          const online = c.online === true;
          next.set(ip, online);
          if (clients?.get(ip) === true && !online) {
            notify(TITLE, `Client disconnected: ${typeof c.label === 'string' ? c.label : ip}`, 'warning');
          }
        }
        clients = next;
      }
      if (xml !== undefined && typeof xml['detected'] === 'boolean') {
        const detected = xml['detected'];
        if (detected && !mismatch) {
          notify(TITLE_XML, typeof xml['message'] === 'string' ? xml['message'] : 'XML mismatch', 'warning');
        }
        if (!detected && mismatch) notify(TITLE_XML, 'XML mismatch resolved', 'info');
        mismatch = detected;
      }
    });
  };

  const loop = (gen: number): void => {
    void poll(gen).then(() => {
      if (gen !== generation) return;
      timer = o.clock.setTimeout(() => loop(gen), POLL_MS);
    });
  };

  const halt = (): void => {
    generation++;
    if (timer !== undefined) o.clock.clearTimeout(timer);
    timer = undefined;
  };

  return {
    up(restarted) {
      halt();
      tcp = undefined;
      clients = undefined;
      mismatch = false;
      status('warning', 'Disconnected from C123');
      if (restarted) notify(TITLE, 'Server restarted', 'warning');
      loop(generation);
    },
    down() {
      halt();
      status('error', 'Server restarting');
    },
    stop() {
      halt();
    },
  };
}

export interface OpenTrayOptions {
  port: number;
  noTray: boolean;
  clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>;
  fetch?: FetchLike;
  log: (line: string) => void;
  onQuit: () => void;
  /** Builds the tray and the notifier; the real ones by default. May reject: the supervisor then runs without a tray. */
  make?: (
    onQuit: () => void,
    port: number,
    log: (line: string) => void,
  ) => Promise<{ tray: TrayLike & { start(): Promise<boolean>; stop(): void }; notifier: NotifierLike }>;
}

const makeReal: NonNullable<OpenTrayOptions['make']> = async (onQuit, port, log) => {
  const [{ TrayManager }, { NotificationManager }] = await Promise.all([
    import('../tray/TrayManager.js'),
    import('../tray/NotificationManager.js'),
  ]);
  return { tray: new TrayManager({ port, onQuit, log }), notifier: new NotificationManager(undefined, log) };
};

/**
 * `--no-tray` starts neither the tray nor any polling (resolves undefined). Otherwise the tray icon is started and the driver returned;
 * a failure of either leaves the supervisor without one.
 */
export async function openTray(o: OpenTrayOptions): Promise<(TrayDriver & { close(): void }) | undefined> {
  if (o.noTray) return undefined;
  try {
    const make = o.make ?? makeReal;
    const { tray, notifier } = await make(o.onQuit, o.port, o.log);
    void tray.start().catch((e: unknown) => {
      o.log(`tray start failed: ${e instanceof Error ? e.message : String(e)}`);
    });
    const driver = createTrayDriver({
      port: o.port,
      tray,
      notifier,
      fetch: o.fetch ?? ((url, init) => fetch(url, init)),
      clock: o.clock,
      log: o.log,
    });
    return {
      ...driver,
      close() {
        driver.stop();
        guard(o.log, () => tray.stop());
      },
    };
  } catch (e) {
    o.log(`tray not available: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}

function guard(log: (line: string) => void, f: () => void): void {
  try {
    f();
  } catch (e) {
    log(`tray stop failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
