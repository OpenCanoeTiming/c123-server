/**
 * #550: the installer of the new line says which line and which build it is. On the venue laptop (2026-12-20) the preview
 * installer and the legacy installer were both `c123-server-setup-0.12.2.exe` and both registered as "C123 Server 0.12.2",
 * while `/api/discover` answered 2.0.0. The identity is derived from the one version in package.json; the Windows installer job
 * checks the built file, the registered entry and `/api/discover` against each other with `check` (installer/smoke-test.ps1).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkInstalled, installerIdentity, parseInstallerFileName } from '../installer-version.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'installer-version.mjs');

describe('#550: installer identity from the one version', () => {
  it('a release build is the plain version: file, Windows name and version', () => {
    expect(installerIdentity({ version: '2.0.0', channel: 'release', commit: 'abc1234' })).toEqual({
      fileVersion: '2.0.0',
      displayVersion: '2.0.0',
      displayName: 'C123 Server 2.0.0',
      baseFilename: 'c123-server-setup-2.0.0',
    });
  });

  it('a preview build is marked as preview and carries its commit', () => {
    expect(installerIdentity({ version: '2.0.0', channel: 'preview', commit: 'abc1234' })).toEqual({
      fileVersion: '2.0.0',
      displayVersion: '2.0.0-preview.abc1234',
      displayName: 'C123 Server 2.0.0 preview',
      baseFilename: 'c123-server-setup-2.0.0-preview.abc1234',
    });
  });

  it('refuses a version that is not x.y.z, an unknown channel, and a preview without a commit', () => {
    expect(() => installerIdentity({ version: '2.0', channel: 'release', commit: 'abc1234' })).toThrow();
    expect(() => installerIdentity({ version: '2.0.0', channel: 'nightly', commit: 'abc1234' })).toThrow();
    expect(() => installerIdentity({ version: '2.0.0', channel: 'preview', commit: 'unknown' })).toThrow();
  });

  it('parses the file names it produces, and not the legacy pattern as a preview', () => {
    expect(parseInstallerFileName('c123-server-setup-2.0.0-preview.abc1234.exe')).toEqual({
      version: '2.0.0',
      channel: 'preview',
      commit: 'abc1234',
    });
    expect(parseInstallerFileName('c123-server-setup-2.0.0.exe')).toEqual({ version: '2.0.0', channel: 'release' });
    expect(parseInstallerFileName('c123-server-setup-0.12.2.exe')).toEqual({ version: '0.12.2', channel: 'release' });
    expect(parseInstallerFileName('setup.exe')).toBeUndefined();
  });
});

describe('#550: the check of the Windows installer job', () => {
  const good = {
    fileName: 'c123-server-setup-2.0.0-preview.abc1234.exe',
    displayName: 'C123 Server 2.0.0 preview',
    displayVersion: '2.0.0-preview.abc1234',
    discoverVersion: '2.0.0',
    channel: 'preview',
  };

  it('agrees when file name, registered name and version and /api/discover say the same', () => {
    expect(checkInstalled(good)).toEqual([]);
  });

  it('the venue laptop case: a 0.12.2 file and entry against /api/discover 2.0.0 is a mismatch', () => {
    const problems = checkInstalled({
      fileName: 'c123-server-setup-0.12.2.exe',
      displayName: 'C123 Server 0.12.2',
      displayVersion: '0.12.2',
      discoverVersion: '2.0.0',
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('/api/discover');
  });

  it('each mismatched field is reported: registered name, registered version, channel', () => {
    expect(checkInstalled({ ...good, displayName: 'C123 Server 2.0.0' })).toHaveLength(1);
    expect(checkInstalled({ ...good, displayVersion: '2.0.0' })).toHaveLength(1);
    expect(checkInstalled({ ...good, channel: 'release' })).toHaveLength(1);
    expect(checkInstalled({ ...good, fileName: 'setup.exe' })).toHaveLength(1);
  });

  it('the command line exits 0 on agreement and 1 on a mismatch, naming it', () => {
    const args = (o: typeof good) => [
      SCRIPT,
      'check',
      '--file', o.fileName,
      '--display-name', o.displayName,
      '--display-version', o.displayVersion,
      '--discover', o.discoverVersion,
      '--channel', o.channel,
    ];
    expect(execFileSync(process.execPath, args(good), { encoding: 'utf8' })).toContain('OK');
    let status = 0;
    let stderr = '';
    try {
      execFileSync(process.execPath, args({ ...good, discoverVersion: '2.0.1' }), { encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      status = (e as { status: number }).status;
      stderr = String((e as { stderr: string }).stderr);
    }
    expect(status).toBe(1);
    expect(stderr).toContain('/api/discover');
  });
});
