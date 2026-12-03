/**
 * #457 (R-30): the on-site process's saved settings, `settings.json` in the data dir, written atomically (temp file, rename) like the client
 * records: `{ version: 1, xml: { mode, path }, live?: { [eventId]: { url, apiKey, enabled } } }`. Without the file the legacy defaults hold: `auto-offline` on Windows, `manual` with no path
 * elsewhere. A file that is not this shape is set aside and the defaults hold until the operator saves again. The legacy server's own
 * `settings.json` is never read (#452, choice 4).
 *
 * #494: `live` holds the bridge's entry per on-site event: a key belongs to one event on live, so it is saved under the event that was current
 * when it was entered. A file without `live` reads as no entries.
 */
import type { ChecksFs } from '../store/checks.js';
import type { XmlSourceMode } from './canoe123-config.js';

export const XML_MODES: readonly XmlSourceMode[] = ['auto-offline', 'auto-main', 'manual'];

export interface XmlSetting {
  mode: XmlSourceMode;
  path: string | null;
}

/** #494: where the bridge pushes for one event and the key live knows that event by. */
export interface LiveEntry {
  url: string;
  apiKey: string;
  enabled: boolean;
}

export interface SettingsStore {
  xml(): XmlSetting;
  /** Resolves once the file is renamed into place. */
  saveXml(s: XmlSetting): Promise<void>;
  /** The entry saved for `eventId`, if any. */
  live(eventId: string): LiveEntry | undefined;
  /** Resolves once the file is renamed into place. */
  saveLive(eventId: string, entry: LiveEntry): Promise<void>;
}

const isEntry = (e: unknown): e is LiveEntry => {
  const x = e as Partial<LiveEntry> | null;
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof x.url === 'string' &&
    typeof x.apiKey === 'string' &&
    typeof x.enabled === 'boolean'
  );
};

export async function openSettings(o: {
  fs: ChecksFs;
  dir: string;
  windows: boolean;
  setAside: (file: string, reason: string) => Promise<void>;
}): Promise<SettingsStore> {
  const { fs, dir } = o;
  const base = dir.endsWith('/') || dir.endsWith('\\') ? dir : `${dir}/`;
  const target = `${base}settings.json`;
  const tmp = `${target}.tmp`;
  let xml: XmlSetting = { mode: o.windows ? 'auto-offline' : 'manual', path: null };
  let live: Record<string, LiveEntry> = {};
  let text: string | undefined;
  try {
    text = await fs.readFile(target);
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e;
  }
  if (text !== undefined) {
    try {
      const raw = JSON.parse(text) as {
        version?: unknown;
        xml?: { mode?: unknown; path?: unknown };
        live?: unknown;
      } | null;
      const x = raw?.xml;
      if (
        raw === null ||
        typeof raw !== 'object' ||
        raw.version !== 1 ||
        typeof x !== 'object' ||
        x === null ||
        !XML_MODES.includes(x.mode as XmlSourceMode) ||
        (x.path !== null && typeof x.path !== 'string') ||
        (raw.live !== undefined &&
          (typeof raw.live !== 'object' ||
            raw.live === null ||
            Array.isArray(raw.live) ||
            !Object.values(raw.live).every(isEntry)))
      )
        throw new Error('not a version 1 settings file');
      xml = { mode: x.mode as XmlSourceMode, path: x.path };
      if (raw.live !== undefined) live = { ...(raw.live as Record<string, LiveEntry>) };
    } catch (e) {
      await o.setAside(target, e instanceof Error ? e.message : String(e));
    }
  }

  let tail: Promise<unknown> = Promise.resolve();
  const save = (): Promise<void> => {
    const run = tail.then(async () => {
      await fs.mkdir(dir);
      await fs.writeFile(tmp, JSON.stringify({ version: 1, xml, ...(Object.keys(live).length > 0 ? { live } : {}) }));
      await fs.rename(tmp, target);
    });
    tail = run.catch(() => undefined);
    return run;
  };
  return {
    xml: () => ({ ...xml }),
    saveXml(s) {
      xml = { ...s };
      return save();
    },
    live: (eventId) => (Object.hasOwn(live, eventId) ? { ...live[eventId]! } : undefined),
    saveLive(eventId, entry) {
      live = { ...live, [eventId]: { ...entry } };
      return save();
    },
  };
}
