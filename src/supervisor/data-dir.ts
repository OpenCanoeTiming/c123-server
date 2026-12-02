/**
 * Defaults the supervisor adds to the on-site flags (#461): the data dir `%APPDATA%\c123-server\onsite` on Windows and
 * `~/.c123-server/onsite` elsewhere (beside the legacy server's `settings.json` and `server.log`, never inside their files), and the port
 * 27123, or `C123_SERVER_PORT`, or `PORT`.
 */
import path from 'node:path';
import { DEFAULT_PORT } from '../onsite/context.js';

export interface Where {
  platform: string;
  env: Record<string, string | undefined>;
  home: string;
}

export function defaultDataDir(w: Where): string {
  if (w.platform === 'win32') {
    const appData = w.env.APPDATA || path.win32.join(w.home, 'AppData', 'Roaming');
    return path.win32.join(appData, 'c123-server', 'onsite');
  }
  return path.posix.join(w.home, '.c123-server', 'onsite');
}

export function defaultPort(env: Record<string, string | undefined>): number {
  const text = env.C123_SERVER_PORT || env.PORT;
  const n = text === undefined ? NaN : parseInt(text, 10);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : DEFAULT_PORT;
}

/** The flags passed through, plus `--data-dir` and `--port` where they are missing; the data dir and port the child will use. */
export function childArgs(argv: string[], w: Where): { args: string[]; dataDir: string; port: number } {
  const value = (flag: string): string | undefined => {
    const k = argv.indexOf(flag);
    return k === -1 ? undefined : argv[k + 1];
  };
  const args = [...argv];
  let dataDir = value('--data-dir');
  if (dataDir === undefined) {
    dataDir = defaultDataDir(w);
    args.push('--data-dir', dataDir);
  }
  const portText = value('--port');
  let port = portText === undefined ? NaN : Number(portText);
  if (portText === undefined) {
    port = defaultPort(w.env);
    args.push('--port', String(port));
  }
  return { args, dataDir, port };
}
