/**
 * The on-site process (CONTRACTS §1.6, §7.1, §7.2, §2.10; CONSTRAINTS §1.3): the production pieces behind REST and `/ws` on one port.
 * TCP messages and XML snapshots become ingest units (the parsers, `createXmlReader`), units go through one merge core, and what the core
 * says is stamped from one `seq` counter and pushed.
 *
 * One queue serialises everything that moves state or takes a `seq`: a unit is merged whole, then its messages are stamped and sent.
 * The core never sees a clock, a `seq` or an event id; this process stamps ingest times (the injected clock), `seq` and `eventId`.
 *
 * The parts share one context object (`context.ts`): event state and stores (`event-state.ts`; one `EventState` per event),
 * the unit pipeline (`units.ts`), sources (`sources.ts`), re-baseline (`rebaseline.ts`), REST handlers (`rest.ts`), HTTP and `/ws`
 * (`http.ts`). This file wires them.
 */
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { Clock, XmlFs } from '../ingest/index.js';
import type { IngestDiagnostic } from '../core/index.js';
import type { ChecksFs } from '../store/checks.js';
import type { Source } from '../sources/types.js';
import type { LogFile } from './log-file.js';
import { openSeq, type SeqCounter } from './seq.js';
import { createStepLog } from './step-log.js';
import { ValidationError } from './validate.js';
import { onsiteEvent, type CurrentEvent } from './wire.js';
import type { J } from '../utils/json.js';
import type { GateCheck, GateFlag } from '@opencanoetiming/c123-contract';
import { background, createBase, emit, enqueue, type OnsiteContext, type UnitListener } from './context.js';
import { bootEvent, buildEventState, writeEventFile } from './event-state.js';
import { unit } from './units.js';
import { arm, sourcesChange, startReader, startTcp } from './sources.js';
import { createRest, doCreateFlag, doDeleteCheck, doPutCheck, doResolveFlag } from './rest.js';
import { startHttp } from './http.js';
import { WindowsConfigDetector, type AvailableXmlPaths } from './canoe123-config.js';
import { openSettings, type LiveEntry } from './settings.js';
import { createBridge, type DeliveryLogEntry } from '../bridge/index.js';
import { createXmlSource } from './xml-source.js';
import { createXmlMismatch } from './xml-mismatch.js';

export { DEFAULT_PORT, HEARTBEAT_SECONDS } from './context.js';

/** The UDP listener of Canoe123's broadcast (`src/sources/UdpDiscovery.ts`): used for the TCP host only, its payload never read. */
export interface OnsiteDiscovery extends EventEmitter {
  start(): Promise<void> | void;
  stop(): void;
  reset(): void;
}

/**
 * A store file that failed validation was renamed aside and the store opened empty. A write of the writes store failed; what it
 * carried stays in memory until the next successful one (CONTRACTS §7.3). Admin log only; nothing goes on the wire.
 */
export type AdminLogEntry =
  | {
      kind: 'store-set-aside';
      store: 'checks' | 'writes' | 'seq' | 'event' | 'clients' | 'settings';
      eventId?: string;
      file: string;
      setAsideAs: string;
      reason: string;
    }
  | {
      kind: 'store-write-failed';
      store: 'writes';
      file: string;
      reason: string;
    };

export interface OnsiteOptions {
  /** Where the admin log goes, the core's ingest-only diagnostics included (DERIVATIONS §0.5); default one stderr line. */
  adminLog?: (entry: AdminLogEntry | IngestDiagnostic | DeliveryLogEntry) => void;
  port?: number;
  clock: Clock;
  /** Real time when `clock` runs at a replay rate; the bridge's request limit reads it. Default `clock`. */
  realClock?: Clock;
  fs: ChecksFs & XmlFs;
  dataDir: string;
  eventId?: string;
  eventName?: string;
  /**
   * The process owns its current event in `event.json` of the data dir. At boot without `eventId` it reopens the persisted one, or mints
   * and persists a new opaque id; an `eventId` given is persisted as current; an entered name is persisted with it. Off: no persistence, and
   * without `eventId` no event at all (the tests' default). `main.ts` always sets it.
   */
  persistEvent?: boolean;
  /**
   * The XML snapshot file for this run (`--xml`): it wins over the saved setting and is never saved. Absent: the file comes from `settings.json`
   * in the data dir, and the operator changes it through `/api/config/xml`.
   */
  xml?: { path: string; pollSeconds?: number };
  /** Canoe123's own configuration can be read, so the auto XML modes exist and are the default. `main.ts` sets it on Windows; default off. */
  windows?: boolean;
  /** Canoe123's configuration as read now (default: the real detector, `canoe123-config.ts`). Called only when `windows` is on. */
  xmlDetect?: () => AvailableXmlPaths;
  tcp?: { source: Source } | { host?: string; port?: number; create?: (host: string, port: number) => Source };
  discovery?: OnsiteDiscovery | null;
  zone?: string;
  eventDate?: string;
  externalIdScheme?: string;
  newId?: () => string;
  stepLog?: (line: string) => void;
  /** The log file (`main.ts` opens it in the data dir). Every admin log entry, source connect and disconnect, start and stop go to it. */
  logFile?: LogFile;
  /** The bridge's requests to live (default: the global `fetch`). */
  fetch?: typeof fetch;
  /** Saved at start as the current event's enabled entry. */
  live?: { url: string; apiKey: string };
  /** In-process listeners of this process's unit broadcasts (`UnitListener`), beside the bridge's own; none by default. */
  unitListeners?: readonly UnitListener[];
}

export interface OnsiteHandle {
  port: number;
  stop(): Promise<void>;
  kill(): void;
  /** Without `eventId` a new one is minted; one given that was current before is the return to it. */
  startNewEvent(e: { eventId?: string; name: string }): Promise<void>;
  /** The check and flag operations, run in the queue; each answers undefined once the process has stopped. */
  checks: {
    putCheck(i: {
      attemptId: string;
      run: number;
      gate: number;
      valueAtCheck: number | null;
      checkedBy?: string;
    }): Promise<GateCheck | undefined>;
    deleteCheck(k: { attemptId: string; run: number; gate: number }): Promise<void>;
    createFlag(i: {
      attemptId: string;
      run: number;
      gate: number;
      comment: string;
      suggestedValue?: number;
      createdBy?: string;
    }): Promise<GateFlag | undefined>;
    resolveFlag(flagId: string, i: { note?: string; resolvedBy?: string }): Promise<GateFlag | undefined>;
  };
}

export async function startOnsite(opts: OnsiteOptions): Promise<OnsiteHandle> {
  const b = createBase(opts);
  const { clock, fs, dataDir } = b;

  /**
   * An invalid seq file is copied aside, not renamed: it stays at its name until `openSeq` replaces it with a valid mark (§1.6 with
   * §2.10's discipline), so a crash in between leaves the invalid file and the next start recovers again, never at zero.
   */
  const seq: SeqCounter = await openSeq(fs, dataDir, {
    floor: () => clock.now(),
    keep: async (path, content, reason) => {
      const setAsideAs = await b.setAsideName(path);
      await fs.writeFile(setAsideAs, content);
      b.report('seq', path, setAsideAs, reason);
    },
  });

  // ------------------------------------------------------------------------------------------------ the XML source
  const windows = opts.windows === true;
  const settings = await openSettings({
    fs,
    dir: dataDir,
    windows,
    setAside: async (file, reason) => {
      const setAsideAs = await b.setAsideName(file);
      await fs.rename(file, setAsideAs);
      b.report('settings', file, setAsideAs, reason);
    },
  });
  const xmlSource = createXmlSource({
    settings,
    windows,
    detect: opts.xmlDetect ?? ((): AvailableXmlPaths => new WindowsConfigDetector().getAvailablePaths()),
    ...(opts.xml !== undefined ? { override: opts.xml.path } : {}),
    clock,
    toFile: b.toFile,
  });
  const xmlPath = (): string | undefined => xmlSource.path();

  // ------------------------------------------------------------------------------------------------ event, core, checks store
  const event: CurrentEvent | undefined = await bootEvent(b);
  if (event !== undefined && opts.live !== undefined)
    await settings.saveLive(event.eventId, { url: opts.live.url, apiKey: opts.live.apiKey, enabled: true });
  const cx: OnsiteContext = {
    ...b,
    dead: false,
    stopping: false,
    seq,
    ev: await buildEventState(b, event, xmlPath),
    tail: Promise.resolve(),
    clients: new Set(),
    unitListeners: new Set(opts.unitListeners),
    tcp: undefined,
    tcpState: 'reconnecting',
    upstreamInstance: null,
    timingClockOffsetSeconds: null,
    xmlStatus: {
      state: xmlSource.path() === undefined ? 'not-configured' : 'reconnecting',
      lastRewriteDetectedAt: null,
      tornReads: 0,
      abandonedReads: 0,
    },
    xmlSource,
    xmlMismatch: createXmlMismatch({ clock, xmlPath, toFile: b.toFile }),
    sourcesSent: '',
    reader: undefined as unknown as OnsiteContext['reader'], // set by startReader below, before anything reads it
    beat: undefined,
    stepLog: undefined,
    port: 0,
    bridge: createBridge({
      clock,
      ...(opts.realClock !== undefined ? { requestClock: opts.realClock } : {}),
      fetch: opts.fetch ?? ((input, init) => fetch(input, init)),
      adminLog: (en) => {
        b.adminLog(en);
      },
      onChange: () => {
        background(cx, async () => {
          await emit(cx, sourcesChange(cx));
        });
      },
    }),
  };
  // The bridge hears every unit broadcast of this process, after the sockets
  cx.unitListeners.add((messages) => {
    cx.bridge.push(messages, cx.ev.core);
  });
  cx.bridge.reset(event === undefined ? undefined : settings.live(event.eventId), cx.ev.core);

  // ------------------------------------------------------------------------------------------------ units and sources
  cx.stepLog = opts.stepLog === undefined ? undefined : createStepLog(opts.stepLog, () => cx.ev.core, seq.current());
  const onUnit = (elements: Parameters<typeof unit>[1]): void => {
    unit(cx, elements);
  };
  startTcp(cx, onUnit);
  startReader(cx, onUnit);
  xmlSource.start((path) => {
    cx.reader.setPath(path);
  });
  arm(cx);

  // ------------------------------------------------------------------------------------------------ HTTP and /ws
  const startNewEvent = async (e: { eventId?: string; name: string }): Promise<void> => {
    await enqueue(cx, async () => {
      if (
        (e.eventId !== undefined && (typeof e.eventId !== 'string' || e.eventId === '')) ||
        typeof e.name !== 'string'
      )
        throw new ValidationError([
          { field: 'event', issue: 'needs a name, and an eventId that is non-empty when given' },
        ]);
      const eventId = e.eventId ?? randomUUID();
      if (cx.ev.event?.eventId === eventId)
        throw new ValidationError([{ field: 'eventId', issue: 'is the event that is already current' }]);
      // §10 item 40 (a): a blank or whitespace-only name counts as none entered; `name` then awaits the snapshot's title.
      const entered = e.name.trim() !== '';
      // The whole new state first (both stores open), then the file, then the swap; a failure before the swap leaves the
      // previous event in memory, in the file and in the reader
      const next = await buildEventState(
        cx,
        {
          eventId,
          name: entered ? e.name : eventId,
          details: { state: 'not-yet' },
          nameFrom: entered ? 'operator' : 'snapshot',
        },
        xmlPath,
      );
      if (opts.persistEvent === true) await writeEventFile(cx, eventId, entered ? e.name : undefined);
      const previous = cx.ev.event;
      cx.ev = next;
      // Nothing of the previous event leaves or waits; the new event's own entry, if any, starts again
      cx.bridge.reset(settings.live(eventId), next.core);
      cx.stepLog?.reset();
      cx.reader.stop();
      startReader(cx, onUnit);
      const current = next.event as CurrentEvent;
      // The earlier id survives here for the operator who started this event by mistake (runbook section 3)
      cx.toFile(
        `new event id=${eventId} name=${JSON.stringify(current.name)}` +
          (previous === undefined
            ? ' previous none'
            : ` previous id=${previous.eventId} name=${JSON.stringify(previous.name)}`),
      );
      await emit(cx, [{ type: 'event.changed', event: onsiteEvent(current) }]);
    });
  };
  /**
   * CONTRACTS §2.2, R-25, R-30: the operator renames the current event. A non-blank name is entered and wins; `null`, empty or
   * whitespace-only hands the title back to the snapshot's own. Same `eventId`, stores and `seq`; `event.changed` when the name moves.
   * Resolves with the event, or undefined when there is none; throws ValidationError for a name that is not a string or null.
   */
  const renameEvent = async (name: unknown): Promise<CurrentEvent | undefined> =>
    enqueue(cx, async () => {
      if (name !== null && typeof name !== 'string')
        throw new ValidationError([{ field: 'name', issue: 'must be a string or null' }]);
      const was = cx.ev.event;
      if (was === undefined) return undefined;
      const entered = typeof name === 'string' && name.trim() !== '';
      if (opts.persistEvent === true) await writeEventFile(cx, was.eventId, entered ? name : undefined);
      const next: CurrentEvent = {
        ...was,
        name: entered ? name : (was.snapshotTitle ?? was.eventId),
        nameFrom: entered ? 'operator' : 'snapshot',
      };
      cx.ev.event = next;
      if (next.name !== was.name) await emit(cx, [{ type: 'event.changed', event: onsiteEvent(next) }]);
      return next;
    });
  /** R-30: the current event's entry as the admin page sees it; the key never leaves. Undefined without an event. */
  const liveSetting = (): J | undefined => {
    if (cx.ev.event === undefined) return undefined;
    const e = settings.live(cx.ev.event.eventId);
    return {
      url: e?.url ?? null,
      enabled: e?.enabled ?? false,
      keySet: e !== undefined && e.apiKey !== '',
      state: cx.bridge.state() as unknown as J,
    };
  };
  /** Saves the current event's entry (an absent `apiKey` keeps the stored one) and applies it; throws ValidationError on a bad body. */
  const saveLive = async (body: unknown): Promise<J | undefined> =>
    enqueue(cx, async () => {
      const event = cx.ev.event;
      if (event === undefined) return undefined;
      const b = (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as {
        url?: unknown;
        apiKey?: unknown;
        enabled?: unknown;
      };
      const stored = settings.live(event.eventId);
      const details: { field: string; issue: string }[] = [];
      if (typeof b.url !== 'string' || !/^https?:\/\/[^\s]+$/i.test(b.url))
        details.push({ field: 'url', issue: 'must be an http or https address' });
      if (typeof b.enabled !== 'boolean') details.push({ field: 'enabled', issue: 'must be a boolean' });
      if (b.apiKey !== undefined && (typeof b.apiKey !== 'string' || b.apiKey === ''))
        details.push({ field: 'apiKey', issue: 'must be a non-empty string when given' });
      if (b.apiKey === undefined && stored === undefined)
        details.push({ field: 'apiKey', issue: 'is required while no key is stored' });
      if (details.length > 0) throw new ValidationError(details);
      const entry: LiveEntry = {
        url: b.url as string,
        apiKey: (b.apiKey as string | undefined) ?? (stored as LiveEntry).apiKey,
        enabled: b.enabled as boolean,
      };
      await settings.saveLive(event.eventId, entry);
      cx.bridge.update(entry, cx.ev.core);
      return liveSetting();
    });
  const closeSockets = await startHttp(cx, createRest(cx), startNewEvent, renameEvent, {
    get: liveSetting,
    save: saveLive,
  });

  // ------------------------------------------------------------------------------------------------ the handle
  const haltSources = (): void => {
    cx.bridge.stop();
    clock.clearTimeout(cx.beat);
    xmlSource.stop();
    cx.xmlMismatch.stop();
    cx.reader.stop();
    cx.tcp?.stop();
    opts.discovery?.stop();
  };

  return {
    get port() {
      return cx.port;
    },
    async stop() {
      if (cx.stopping) return;
      cx.stopping = true;
      cx.toFile('stop');
      haltSources();
      await cx.tail;
      await seq.close();
      cx.stepLog?.end();
      cx.dead = true;
      closeSockets();
    },
    kill() {
      cx.dead = true;
      cx.stopping = true;
      haltSources();
      closeSockets();
    },
    startNewEvent,
    checks: {
      putCheck: (input) => enqueue(cx, () => doPutCheck(cx, input)),
      deleteCheck: async (key) => {
        await enqueue(cx, () => doDeleteCheck(cx, key));
      },
      createFlag: (input) => enqueue(cx, () => doCreateFlag(cx, input)),
      resolveFlag: (flagId, input) => enqueue(cx, () => doResolveFlag(cx, flagId, input)),
    },
  };
}
