/**
 * #540 (CONTRACTS §7 intro, §1.4 `forbidden`): a page from another origin calls only the routes of boards and tablets. The reads and
 * the tablet's writes answer it with `Access-Control-Allow-Origin: *` and a preflight that allows only what they need; every other
 * route, a route added later included, refuses it with `403 forbidden` before it acts and never carries an `Access-Control-*` header.
 * The streams `/ws` and `/ws/client` are upgrades and never reach this middleware.
 */
import type { NextFunction, Request, Response } from 'express';

interface Group {
  routes: [method: string, path: RegExp][];
  allowMethods: string;
  allowHeaders?: string;
}

const READS: Group = {
  routes: [
    /^\/api\/discover$/,
    /^\/api\/events\/current$/,
    /^\/api\/classes\/[^/]+\/(phases|entries|standings)$/,
    /^\/api\/phases\/[^/]+\/(attempts|checks)$/,
    /^\/api\/oncourse$/,
    /^\/api\/writes\/[^/]+$/,
    /^\/health$/,
  ].map((p) => ['GET', p]),
  allowMethods: 'GET',
};
const CHECK = /^\/api\/attempts\/[^/]+\/[^/]+\/checks\/[^/]+$/;
const TABLET_WRITES: Group = {
  routes: [
    ['POST', /^\/api\/attempts\/[^/]+\/[^/]+\/penalty$/],
    ['PUT', CHECK],
    ['DELETE', CHECK],
    ['POST', /^\/api\/attempts\/[^/]+\/[^/]+\/flags$/],
    ['POST', /^\/api\/flags\/[^/]+\/resolution$/],
  ],
  allowMethods: 'POST, PUT, DELETE',
  allowHeaders: 'Content-Type, Idempotency-Key',
};

/** The open group of a request; a preflight is matched by its path alone. Undefined: the closed group. */
function openGroupOf(req: Request): Group | undefined {
  const preflight = req.method === 'OPTIONS';
  return [READS, TABLET_WRITES].find((g) =>
    g.routes.some(([method, path]) => (preflight || method === req.method) && path.test(req.path)),
  );
}

/** `Origin` is `null`, unparseable, or its host and port differ from `Host`. No `Origin`: the server's own origin. */
function fromAnotherOrigin(req: Request): boolean {
  const origin = req.get('Origin');
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== (req.get('Host') ?? '').toLowerCase();
  } catch {
    return true;
  }
}

export function originPolicy(req: Request, res: Response, next: NextFunction): void {
  const group = openGroupOf(req);
  if (group === undefined) {
    if (fromAnotherOrigin(req))
      res.status(403).json({ error: { code: 'forbidden', message: 'this route answers only the server own origin' } });
    else next();
    return;
  }
  res.header('Access-Control-Allow-Origin', '*');
  if (req.method !== 'OPTIONS') {
    next();
    return;
  }
  res.header('Access-Control-Allow-Methods', group.allowMethods);
  if (group.allowHeaders !== undefined) res.header('Access-Control-Allow-Headers', group.allowHeaders);
  res.sendStatus(204);
}
