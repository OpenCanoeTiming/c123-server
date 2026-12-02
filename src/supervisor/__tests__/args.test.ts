/**
 * #464: the command line of `npm start` / the `c123-server` bin, mapped to the supervisor's flags (which pass through to the on-site entry).
 * Each legacy flag gives its on-site flag; `--data-dir` and everything after `--` pass untouched; `--debug` and `--no-autodetect` are accepted
 * and ignored; an unknown flag or a missing value is an error (the entry prints the usage and exits 2).
 */
import { describe, expect, it } from 'vitest';
import { parseCli, USAGE } from '../args.js';
import { childArgs } from '../data-dir.js';

describe('command line of the production entry (#464)', () => {
  it.each([
    [['--host', '192.168.1.5'], ['--tcp-host', '192.168.1.5']],
    [['--port', '27334'], ['--tcp-port', '27334']],
    [['--server-port', '8080'], ['--port', '8080']],
    [['--xml', 'C:\\race\\results.xml'], ['--xml', 'C:\\race\\results.xml']],
    [['--no-discovery'], ['--no-discovery']],
    [['--no-tray'], ['--no-tray']],
    [['--data-dir', '/srv/c123'], ['--data-dir', '/srv/c123']],
  ])('legacy %j gives %j', (given, want) => {
    expect(parseCli(given)).toEqual({ kind: 'run', argv: want, ignored: [] });
  });

  it('maps a full legacy shortcut in order', () => {
    expect(
      parseCli(['--host', '10.0.0.2', '--port', '27333', '--server-port', '27124', '--xml', 'r.xml', '--no-discovery', '--no-tray']),
    ).toEqual({
      kind: 'run',
      argv: ['--tcp-host', '10.0.0.2', '--tcp-port', '27333', '--port', '27124', '--xml', 'r.xml', '--no-discovery', '--no-tray'],
      ignored: [],
    });
  });

  it('hands everything after -- to the on-site entry untouched', () => {
    expect(parseCli(['--no-tray', '--', '--event-id', 'ev-1', '--port', '9', '--whatever'])).toEqual({
      kind: 'run',
      argv: ['--no-tray', '--event-id', 'ev-1', '--port', '9', '--whatever'],
      ignored: [],
    });
  });

  it('accepts --debug and --no-autodetect and drops them, so an old shortcut still starts', () => {
    expect(parseCli(['--debug', '--no-autodetect', '--no-tray'])).toEqual({
      kind: 'run',
      argv: ['--no-tray'],
      ignored: ['--debug', '--no-autodetect'],
    });
  });

  it('-h and --help ask for the usage, -v and --version for the version', () => {
    expect(parseCli(['-h'])).toEqual({ kind: 'help' });
    expect(parseCli(['--help'])).toEqual({ kind: 'help' });
    expect(parseCli(['-v'])).toEqual({ kind: 'version' });
    expect(parseCli(['--version'])).toEqual({ kind: 'version' });
  });

  it('an unknown flag or a flag without its value is an error', () => {
    expect(parseCli(['--bogus'])).toMatchObject({ kind: 'error' });
    expect(parseCli(['--host'])).toMatchObject({ kind: 'error' });
    expect(parseCli(['--server-port'])).toMatchObject({ kind: 'error' });
    expect(parseCli(['--event-id', 'x'])).toMatchObject({ kind: 'error' });
    for (const f of ['--host', '--port', '--server-port', '--xml', '--no-discovery', '--no-tray', '--data-dir', '--'])
      expect(USAGE).toContain(f);
  });

  it('with no flags, as the installer starts it: default data dir and port 27123, discovery on, no --xml', () => {
    const cmd = parseCli([]);
    expect(cmd).toEqual({ kind: 'run', argv: [], ignored: [] });
    const { args, dataDir, port } = childArgs(cmd.kind === 'run' ? cmd.argv : [], { platform: 'win32', env: { APPDATA: 'C:\\Users\\op\\AppData\\Roaming' }, home: 'C:\\Users\\op' });
    expect(dataDir).toBe('C:\\Users\\op\\AppData\\Roaming\\c123-server\\onsite');
    expect(port).toBe(27123);
    expect(args).toEqual(['--data-dir', dataDir, '--port', '27123']);
  });
});
