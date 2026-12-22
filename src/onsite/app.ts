/**
 * The HTTP side of the on-site process (CONTRACTS §7.1, §1.4; CONSTRAINTS §1.3): hydration reads, the re-baseline, the discovery endpoint
 * the legacy server answers, and the admin page, all on the one port. Every handler reads the state in one synchronous step, so a body
 * and its `asOfSeq` come from the same instant.
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Router } from 'express';
import type { MergeCore } from '../core/index.js';
import { classWhole, courseWhole, onsiteEntryOf, onsiteEvent, phaseOfAttempt, type CurrentEvent } from './wire.js';
import type { J } from '../utils/json.js';
import type { EntryView } from '../core/types.js';
import type {
  ClassEntriesResponse,
  ClassStandingsResponse,
  DiagnosticsResponse,
  ErrorEnvelope,
  GateCheck,
  GateFlag,
  OnCourseResponse,
  PhaseAttemptsResponse,
  PhaseChecksResponse,
  RebaselineResponse,
  SourceStatus,
} from '@opencanoetiming/c123-contract';
import { ValidationError } from './validate.js';
import { originPolicy } from './origin.js';
import { APP_VERSION } from '../utils/appVersion.js';

const ADMIN_UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'admin-ui');

export type RebaselineScope = { kind: 'phase'; phaseId: string } | { kind: 'event' };
export type RebaselineOutcome =
  | { ok: true; body: RebaselineResponse }
  | { ok: false; status: 404; code: 'phase-not-found' }
  | { ok: false; status: 409; code: 'source-unavailable'; reason: 'not-configured' | 'unreadable' | 'invalid' };

export interface OnsiteApi {
  port(): number;
  asOfSeq(): number;
  event(): CurrentEvent | undefined;
  core(): MergeCore;
  sources(): SourceStatus;
  /** #460 (R-30, R-5): whether the XML file read is another event than Canoe123 runs; operator-only, outside the contract. */
  xmlMismatch(): J;
  /** #395: the last lines of the log file, oldest first. */
  logTail(limit: number): string[];
  checksOf(phaseId: string): { checks: GateCheck[]; flags: GateFlag[] };
  rebaseline(scope: RebaselineScope): Promise<RebaselineOutcome>;
  /** §7.3, §7.4: the write routes. Each answers with the status, body and `Location` the contract names; a refusal carries the error envelope. */
  penalty(a: AttemptRoute, key: string | undefined, body: unknown): Promise<RestReply>;
  /** The WriteRequest as the writes file holds it: that file is checked for its `writeId` only, so it stays `J`. */
  writeOf(writeId: string): J | undefined;
  putCheck(a: AttemptRoute, gate: string, body: unknown): Promise<RestReply>;
  deleteCheck(a: AttemptRoute, gate: string): Promise<RestReply>;
  createFlag(a: AttemptRoute, key: string | undefined, body: unknown): Promise<RestReply>;
  resolveFlag(flagId: string, body: unknown): Promise<RestReply>;
  /** #331: the admin action "start a new event"; throws ValidationError on bad input. Resolves with the new event as served. */
  startNewEvent(e: { eventId?: string; name: string }): Promise<J>;
  /** #459 (R-30): renames the current event; undefined when there is none; throws ValidationError on a name not a string or null. */
  renameEvent(name: unknown): Promise<CurrentEvent | undefined>;
  /** #494 (R-30): the current event's live entry, `{ url, enabled, keySet, state }`, never the key; undefined without an event. */
  liveSetting(): J | undefined;
  /** #494: saves `{ url, apiKey?, enabled }` for the current event; resolves as `liveSetting`; throws ValidationError on a bad body. */
  saveLive(body: unknown): Promise<J | undefined>;
  /** #328 (R-26): `/api/clients*`, outside the contract; absent, the routes do not exist. */
  clientRoutes?: Router;
  /** #457 (R-30): `/api/config/xml`, outside the contract; absent, the routes do not exist. */
  xmlRoutes?: Router;
}
export interface AttemptRoute {
  phaseId: string;
  bib: string;
}
export interface RestReply {
  status: number;
  body?: ErrorEnvelope | GateCheck | GateFlag;
  /** A write's answer, sent as the body: the WriteRequest as the writes file holds it (see `writeOf`). */
  write?: J | undefined;
  location?: string;
}

/** §1.4's error envelope; `error` is written `code`, `message`, then `details`, the order the body is sent in. */
export const errorBody = (error: ErrorEnvelope['error']): ErrorEnvelope => ({ error });

export function createApp(api: OnsiteApi): express.Express {
  const app = express();
  app.use(originPolicy);
  // #454: the two routes that carry images take bodies up to 50 MB, as the legacy server did; every other route 1 MB
  app.put(['/api/config/assets', '/api/clients/:ip/config'], express.json({ limit: '50mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/discover', (_req, res) => {
    res.json({
      service: 'c123-server',
      // #550: the package.json version, the one the installer's file name and Windows entry carry
      version: APP_VERSION,
      port: api.port(),
      eventName: api.event()?.name ?? null,
    });
  });

  app.get('/api/events/current', (_req, res) => {
    const event = api.event();
    if (event === undefined) {
      res.status(404).json(errorBody({ code: 'event-not-found', message: 'no event is configured' }));
      return;
    }
    const core = api.core();
    res.json({
      asOfSeq: api.asOfSeq(),
      event: onsiteEvent(event),
      classes: core.classIds().map((id) => classWhole(core.class(id), event.eventId)),
      courses: core.courseIds().map((id) => courseWhole(core.course(id), event.eventId)),
      // §7.1 (round 27b): observed Phases whose class is not yet stated, created by no message yet; their Attempts are fetched as for a listed Phase
      pendingPhaseIds: core.phaseIds().filter((p) => core.phase(p)['classId'] === undefined),
    });
  });

  const classOr404 = (req: Request, res: Response): string | undefined => {
    const id = String(req.params['classId']);
    if (api.core().classIds().includes(id)) return id;
    res.status(404).json(errorBody({ code: 'class-not-found', message: `no Class ${id} in this event` }));
    return undefined;
  };
  const phaseOr404 = (req: Request, res: Response): string | undefined => {
    const id = String(req.params['phaseId']);
    if (api.core().phaseIds().includes(id)) return id;
    res.status(404).json(errorBody({ code: 'phase-not-found', message: `no Phase ${id} in this event` }));
    return undefined;
  };

  app.get('/api/classes/:classId/phases', (req, res) => {
    const id = classOr404(req, res);
    if (id === undefined) return;
    const core = api.core();
    res.json({
      asOfSeq: api.asOfSeq(),
      phases: core
        .phaseIds()
        .map((p) => core.phase(p))
        .filter((p) => p['classId'] === id),
    });
  });
  app.get('/api/classes/:classId/entries', (req, res) => {
    const id = classOr404(req, res);
    if (id === undefined) return;
    const core = api.core();
    res.json({
      asOfSeq: api.asOfSeq(),
      entries: core
        .entryIds()
        .map((e) => core.entry(e))
        // the filter is the narrowing: an Entry it keeps has the Class's id as its `classId`
        .filter((e): e is EntryView & { classId: string } => e['classId'] === id)
        .map(onsiteEntryOf),
    } satisfies ClassEntriesResponse);
  });
  app.get('/api/classes/:classId/standings', (req, res) => {
    const id = classOr404(req, res);
    if (id === undefined) return;
    res.json({
      asOfSeq: api.asOfSeq(),
      standings: api
        .core()
        .standings()
        .filter((s) => s.classId === id),
    } satisfies ClassStandingsResponse);
  });
  app.get('/api/phases/:phaseId/attempts', (req, res) => {
    const id = phaseOr404(req, res);
    if (id === undefined) return;
    const core = api.core();
    res.json({
      asOfSeq: api.asOfSeq(),
      attempts: core
        .attempts()
        .filter((a) => phaseOfAttempt(a) === id)
        .map((a) => core.presented(a)),
    } satisfies PhaseAttemptsResponse);
  });
  app.get('/api/phases/:phaseId/checks', (req, res) => {
    const id = phaseOr404(req, res);
    if (id === undefined) return;
    res.json({ asOfSeq: api.asOfSeq(), ...api.checksOf(id) } satisfies PhaseChecksResponse);
  });
  app.get('/api/oncourse', (_req, res) => {
    const core = api.core();
    const on = core.oncourse();
    res.json({
      asOfSeq: api.asOfSeq(),
      attempts: on.attemptIds.map((a) => core.presented(a)),
      featuredByUpstream: on.featuredByUpstream,
      asOf: on.asOf,
    } satisfies OnCourseResponse);
  });
  app.get('/api/sources', (_req, res) => {
    res.json(api.sources());
  });
  // the legacy `/api/logs` limits: default 100, at most 500
  app.get('/api/logs', (req, res) => {
    const n = parseInt(String(req.query['limit']), 10);
    res.json({ lines: api.logTail(Number.isNaN(n) ? 100 : Math.min(Math.max(1, n), 500)) });
  });
  app.get('/api/diagnostics', (_req, res) => {
    res.json({ asOfSeq: api.asOfSeq(), diagnostics: api.core().diagnostics() } satisfies DiagnosticsResponse);
  });

  app.post('/api/rebaseline', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = scopeOf(req.body, (details) => {
        res
          .status(400)
          .json(errorBody({ code: 'validation-failed', message: 'malformed re-baseline request', details }));
      });
      if (scope === undefined) return;
      const r = await api.rebaseline(scope);
      if (r.ok) res.json(r.body);
      else if (r.status === 404)
        res.status(404).json(
          errorBody({
            code: r.code,
            message: `no Phase ${(scope as { phaseId?: string }).phaseId ?? ''} in this event`,
          }),
        );
      else
        res
          .status(409)
          .json(errorBody({ code: r.code, message: `the XML snapshot is ${r.reason}`, details: { reason: r.reason } }));
    } catch (e) {
      next(e);
    }
  });

  // #331: outside the §7 contract, like `/api/clients`: the one deliberate admin action that starts a new event
  app.post('/api/admin/events', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as {
        name?: unknown;
        eventId?: unknown;
      };
      const event = await api.startNewEvent({
        name: b.name as string,
        ...(b.eventId !== undefined ? { eventId: b.eventId as string } : {}),
      });
      res.status(201).json({ event });
    } catch (e) {
      if (e instanceof ValidationError)
        res
          .status(400)
          .json(errorBody({ code: 'validation-failed', message: 'cannot start a new event', details: e.details }));
      else next(e);
    }
  });

  app.get('/api/admin/xml-mismatch', (_req, res) => {
    res.json(api.xmlMismatch());
  });

  // #459 (R-30): outside the §7 contract; `nameFrom` tells the admin page where the name comes from, null before any snapshot title
  const nameFromOf = (e: CurrentEvent): 'manual' | 'xml' | null =>
    e.nameFrom === 'operator' ? 'manual' : e.snapshotTitle !== undefined ? 'xml' : null;
  const noEvent = (res: Response): void => {
    res.status(404).json(errorBody({ code: 'event-not-found', message: 'no event is configured' }));
  };
  app.get('/api/admin/events/current', (_req, res) => {
    const event = api.event();
    if (event === undefined) noEvent(res);
    else res.json({ event: onsiteEvent(event), nameFrom: nameFromOf(event) });
  });
  app.patch('/api/admin/events/current', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body: unknown = req.body;
      const name =
        typeof body === 'object' && body !== null && !Array.isArray(body)
          ? (body as { name?: unknown }).name
          : undefined;
      const event = await api.renameEvent(name);
      if (event === undefined) noEvent(res);
      else res.json({ event: onsiteEvent(event) });
    } catch (e) {
      if (e instanceof ValidationError)
        res
          .status(400)
          .json(errorBody({ code: 'validation-failed', message: 'cannot rename the event', details: e.details }));
      else next(e);
    }
  });

  // #494 (R-30): outside the §7 contract; the key is write-only here
  app.get('/api/admin/live', (_req, res) => {
    const l = api.liveSetting();
    if (l === undefined) noEvent(res);
    else res.json(l);
  });
  app.put('/api/admin/live', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const l = await api.saveLive(req.body);
      if (l === undefined) noEvent(res);
      else res.json(l);
    } catch (e) {
      if (e instanceof ValidationError)
        res
          .status(400)
          .json(errorBody({ code: 'validation-failed', message: 'cannot save the live setting', details: e.details }));
      else next(e);
    }
  });

  // ---- §7.3, §7.4: writes, checks and flags
  const send = (res: Response, r: RestReply): void => {
    if (r.location !== undefined) res.header('Location', r.location);
    const body = r.body ?? r.write;
    if (body === undefined) res.status(r.status).end();
    else res.status(r.status).json(body);
  };
  const route = (req: Request): AttemptRoute => ({
    phaseId: String(req.params['phaseId']),
    bib: String(req.params['bib']),
  });
  const keyOf = (req: Request): string | undefined => {
    const k = req.get('Idempotency-Key');
    return k === undefined || k.trim() === '' ? undefined : k;
  };
  const handle =
    (fn: (req: Request) => Promise<RestReply>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        send(res, await fn(req));
      } catch (e) {
        next(e);
      }
    };
  app.post(
    '/api/attempts/:phaseId/:bib/penalty',
    handle((req) => api.penalty(route(req), keyOf(req), req.body)),
  );
  app.get('/api/writes/:writeId', (req, res) => {
    const w = api.writeOf(String(req.params['writeId']));
    if (w === undefined)
      res
        .status(404)
        .json(errorBody({ code: 'write-not-found', message: `no write ${String(req.params['writeId'])}` }));
    else res.json(w);
  });
  app.put(
    '/api/attempts/:phaseId/:bib/checks/:gate',
    handle((req) => api.putCheck(route(req), String(req.params['gate']), req.body)),
  );
  app.delete(
    '/api/attempts/:phaseId/:bib/checks/:gate',
    handle((req) => api.deleteCheck(route(req), String(req.params['gate']))),
  );
  app.post(
    '/api/attempts/:phaseId/:bib/flags',
    handle((req) => api.createFlag(route(req), keyOf(req), req.body)),
  );
  app.post(
    '/api/flags/:flagId/resolution',
    handle((req) => api.resolveFlag(String(req.params['flagId']), req.body)),
  );

  if (api.clientRoutes !== undefined) app.use('/api', api.clientRoutes);
  if (api.xmlRoutes !== undefined) app.use('/api', api.xmlRoutes);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/admin-ui', express.static(ADMIN_UI_DIR));
  // `root`, not an absolute path: send() ignores dotfiles on every segment of an absolute one, and an install may sit below a dot-directory
  app.get('/', (_req, res) => {
    res.sendFile('index.html', { root: ADMIN_UI_DIR });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const type = (err as { type?: string }).type;
    if (type === 'entity.parse.failed')
      res.status(400).json(
        errorBody({
          code: 'validation-failed',
          message: 'the body is not valid JSON',
          details: [{ field: 'body', issue: 'not valid JSON' }],
        }),
      );
    else if (type === 'charset.unsupported' || type === 'encoding.unsupported')
      res.status(400).json(
        errorBody({
          code: 'validation-failed',
          message: 'the body cannot be read',
          details: [
            {
              field: 'body',
              issue: type === 'charset.unsupported' ? 'unsupported charset' : 'unsupported content encoding',
            },
          ],
        }),
      );
    else if (type === 'entity.too.large')
      res
        .status(413)
        .json(errorBody({ code: 'payload-too-large', message: 'the request body is larger than this route accepts' }));
    else res.status(500).json(errorBody({ code: 'internal-error', message: 'unexpected error' }));
  });
  return app;
}

/** `RebaselineRequest` (§7.1): reports what is wrong, one `{field, issue}` per refused field, and returns undefined. */
function scopeOf(
  body: unknown,
  refuse: (details: { field: string; issue: string }[]) => void,
): RebaselineScope | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    refuse([{ field: 'body', issue: 'must be an object' }]);
    return undefined;
  }
  const scope = (body as { scope?: unknown }).scope;
  if (typeof scope !== 'object' || scope === null || Array.isArray(scope)) {
    refuse([{ field: 'scope', issue: 'must be an object' }]);
    return undefined;
  }
  const { kind, phaseId } = scope as { kind?: unknown; phaseId?: unknown };
  if (kind === 'event') return { kind: 'event' };
  if (kind === 'phase') {
    if (typeof phaseId === 'string' && phaseId !== '') return { kind: 'phase', phaseId };
    refuse([{ field: 'scope.phaseId', issue: 'must be a non-empty string' }]);
    return undefined;
  }
  refuse([{ field: 'scope.kind', issue: "must be 'phase' or 'event'" }]);
  return undefined;
}
