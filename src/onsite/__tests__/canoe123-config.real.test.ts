/**
 * #457: the detector on real files, on the Windows CI job (it reads Canoe123's per-user configuration only on Windows; elsewhere the file skips).
 * A synthetic user configuration (RULINGS R-27) in the layout the detector reads: `<LOCALAPPDATA>\SIWIDATA\Canoe123.exe_Url_<id>\<version>\user.config`
 * with the `CurrentEventFile` (the event file Canoe123 has open) and `AutoCopyFolder` (where it keeps its automatic copy) settings.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WindowsConfigDetector } from '../canoe123-config.js';

const onWindows = process.platform === 'win32';
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const userConfig = (eventFile: string, copyFolder: string): string => `<?xml version="1.0" encoding="utf-8"?>
<configuration>
    <userSettings>
        <Settings>
            <setting name="CurrentEventFile" serializeAs="String">
                <value>${eventFile}</value>
            </setting>
            <setting name="AutoCopyFolder" serializeAs="String">
                <value>${copyFolder}</value>
            </setting>
        </Settings>
    </userSettings>
</configuration>
`;

/** A LOCALAPPDATA with one Canoe123 configuration naming `races\event.xml` and the copy folder `races\copy`; which files exist is the caller's. */
function venue(o: { main: boolean; copy: boolean }): { localAppData: string; main: string; copy: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'c123-canoe123-config-'));
  dirs.push(root);
  const localAppData = path.join(root, 'AppData', 'Local');
  const versionDir = path.join(localAppData, 'SIWIDATA', 'Canoe123.exe_Url_abc123', '2.25.3.30510');
  mkdirSync(versionDir, { recursive: true });
  const races = path.join(root, 'races');
  const copyFolder = path.join(races, 'copy');
  mkdirSync(copyFolder, { recursive: true });
  const main = path.join(races, 'event.xml');
  const copy = path.join(copyFolder, 'event.xml');
  writeFileSync(path.join(versionDir, 'user.config'), userConfig(main, copyFolder));
  if (o.main) writeFileSync(main, '<Canoe123Data />');
  if (o.copy) writeFileSync(copy, '<Canoe123Data />');
  return { localAppData, main, copy };
}

describe.runIf(onWindows)('#457: Canoe123 user configuration on real files (Windows)', () => {
  it('both files exist: auto-offline is the automatic copy, auto-main the event file Canoe123 has open', () => {
    const v = venue({ main: true, copy: true });
    const d = new WindowsConfigDetector({ localAppData: v.localAppData });
    expect(d.getAvailablePaths()).toMatchObject({ main: { path: v.main, exists: true }, offline: { path: v.copy, exists: true } });
    expect(d.detectByMode('auto-offline')).toMatchObject({ path: v.copy, exists: true });
    expect(d.detectByMode('auto-main')).toMatchObject({ path: v.main, exists: true });
  });

  it('the copy is missing: it is reported as missing; auto-offline falls back to the event file', () => {
    const v = venue({ main: true, copy: false });
    const d = new WindowsConfigDetector({ localAppData: v.localAppData });
    expect(d.getAvailablePaths()).toMatchObject({ main: { path: v.main, exists: true }, offline: { path: v.copy, exists: false } });
    expect(d.detectByMode('auto-offline')).toMatchObject({ path: v.main, exists: true });
  });

  it('no Canoe123 configuration: no path, with the reason', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'c123-canoe123-config-'));
    dirs.push(root);
    const d = new WindowsConfigDetector({ localAppData: root });
    const r = d.getAvailablePaths();
    expect(r).toMatchObject({ main: { path: null, exists: false }, offline: { path: null, exists: false } });
    expect(r.error).toBe('Canoe123 configuration not found in AppData');
    expect(d.detectByMode('auto-offline')).toMatchObject({ path: null, exists: false });
  });
});
