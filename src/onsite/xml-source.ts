/**
 * #457 (R-30): which XML snapshot file the on-site process reads, and the operator-only routes that change it while it runs, in the legacy
 * server's shapes (`GET` and `POST /api/config/xml`). Modes: `manual` (a path the operator gives), `auto-main` (the event file Canoe123 has
 * open) and `auto-offline` (Canoe123's automatic copy of it, else that file), the auto modes on Windows only and re-detected every 30 s.
 *
 * `--xml` (`OnsiteOptions.xml`) wins for its run and is never saved; without it the saved setting (`settings.ts`) is used. A change re-points
 * the running reader through `apply`, is saved and is one log line. It never starts a new event (CONTRACTS §2.2): the first whole read of the
 * new file is applied like any rewrite of the snapshot.
 */
import { Router, type Request, type Response } from 'express';
import type { Clock } from '../ingest/index.js';
import type { AvailableXmlPaths, XmlSourceMode } from './canoe123-config.js';
import { XML_MODES, type SettingsStore } from './settings.js';

/** The legacy server's re-detection period. */
export const XML_DETECT_SECONDS = 30;

export interface XmlSource {
  /** The file read now; undefined when none is configured. */
  path(): string | undefined;
  /** `/api/config/xml`, to mount under the app like the client routes. */
  routes: Router;
  /** Starts the detection of an auto mode; `apply` re-points the reader. */
  start(apply: (path: string) => void): void;
  stop(): void;
}

const NONE: AvailableXmlPaths = { main: { path: null, exists: false }, offline: { path: null, exists: false } };

/** The file an auto mode reads, as the legacy server chose it: only a file that exists. */
function pathFor(mode: XmlSourceMode, a: AvailableXmlPaths): string | null {
  if (mode === 'auto-main') return a.main.exists ? a.main.path : null;
  if (mode === 'auto-offline') {
    if (a.offline.exists && a.offline.path !== null) return a.offline.path;
    return a.main.exists ? a.main.path : null;
  }
  return null;
}

export function createXmlSource(o: {
  settings: SettingsStore;
  windows: boolean;
  /** Canoe123's configuration as read now; called on Windows only. */
  detect: () => AvailableXmlPaths;
  /** `--xml`: the file for this run, not saved. */
  override?: string;
  clock: Clock;
  toFile: (text: string) => void;
}): XmlSource {
  const { settings, clock } = o;
  const available = (): AvailableXmlPaths => (o.windows ? o.detect() : NONE);
  const auto = (m: XmlSourceMode): boolean => m !== 'manual';
  let mode: XmlSourceMode = o.override !== undefined ? 'manual' : settings.xml().mode;
  // an auto mode saved on a machine that is not Windows reads nothing
  let current: string | undefined =
    o.override ??
    (auto(mode)
      ? o.windows
        ? (pathFor(mode, available()) ?? undefined)
        : undefined
      : (settings.xml().path ?? undefined));
  let apply: ((path: string) => void) | undefined;
  let timer: unknown;
  let armed = false;

  const disarm = (): void => {
    if (armed) clock.clearTimeout(timer);
    armed = false;
  };
  /** Re-points the reader when the file changed; resolves once the setting is saved. */
  const change = async (path: string | null): Promise<void> => {
    const moved = path !== null && path !== current;
    if (moved) {
      current = path;
      apply?.(path);
    }
    if (moved || mode !== settings.xml().mode) o.toFile(`xml source ${mode} ${current ?? '(none)'}`);
    await settings.saveXml({ mode, path: current ?? null });
  };
  const detectNow = async (): Promise<void> => {
    const found = pathFor(mode, available());
    if (found !== null && found !== current) await change(found);
  };
  const arm = (): void => {
    disarm();
    if (!auto(mode) || !o.windows) return;
    armed = true;
    timer = clock.setTimeout(() => {
      armed = false;
      void detectNow()
        .catch((e: unknown) => {
          o.toFile(`xml detection failed: ${e instanceof Error ? e.message : String(e)}`);
        })
        .finally(arm);
    }, XML_DETECT_SECONDS * 1000);
  };

  const info = (): Record<string, unknown> => {
    const a = available();
    return {
      path: current ?? null,
      source: current === undefined ? null : auto(mode) ? 'autodetect' : 'manual',
      mode,
      availablePaths: { main: a.main, offline: a.offline },
      isWindows: o.windows,
    };
  };

  const routes = Router();
  routes.get('/config/xml', (_req: Request, res: Response) => {
    res.json(info());
  });
  routes.post('/config/xml', async (req: Request, res: Response) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as {
      mode?: unknown;
      path?: unknown;
    };
    const path = body.path;
    let next: XmlSourceMode;
    if (body.mode !== undefined) {
      if (!XML_MODES.includes(body.mode as XmlSourceMode)) {
        res.status(400).json({ error: 'Invalid mode. Must be one of: auto-main, auto-offline, manual' });
        return;
      }
      next = body.mode as XmlSourceMode;
      if (next === 'manual' && (typeof path !== 'string' || path === '')) {
        res.status(400).json({ error: 'path is required for manual mode' });
        return;
      }
      if (auto(next) && !o.windows) {
        res.status(400).json({ error: 'Auto modes are only available on Windows' });
        return;
      }
    } else if (path !== undefined && path !== '' && path !== null) {
      if (typeof path !== 'string') {
        res.status(400).json({ error: 'path must be a string' });
        return;
      }
      next = 'manual';
    } else {
      res.status(400).json({ error: 'Either path or mode is required' });
      return;
    }
    try {
      mode = next;
      if (next === 'manual') await change(path as string);
      else await change(pathFor(next, available()));
      arm();
      res.json({ success: true, ...info() });
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : 'Unknown error' });
    }
  });

  return {
    path: () => current,
    routes,
    start(a) {
      apply = a;
      arm();
    },
    stop() {
      apply = undefined;
      disarm();
    },
  };
}
