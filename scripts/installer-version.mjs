#!/usr/bin/env node
/**
 * The identity of the Windows installer, derived from the one version in package.json (#550): the file name, the name and
 * version Windows registers, and the check the Windows installer job runs against the installed server.
 *
 *   release  c123-server-setup-2.0.0.exe                  "C123 Server 2.0.0"          version 2.0.0
 *   preview  c123-server-setup-2.0.0-preview.<commit>.exe "C123 Server 2.0.0 preview"  version 2.0.0-preview.<commit>
 *
 * `/api/discover` reports the same package.json version, so the file name, the Windows entry and the running server agree.
 *
 * Command line (installer/smoke-test.ps1):
 *   node scripts/installer-version.mjs check --file <name> --display-name <s> --display-version <s> --discover <v> [--channel <c>]
 * exits 0 when they agree, 1 with one line per mismatch on stderr.
 */
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_NAME = 'C123 Server';
const PREFIX = 'c123-server-setup-';
const VERSION = /^\d+\.\d+\.\d+$/;
const COMMIT = /^[0-9a-f]{7,40}$/;
const FILE = /^c123-server-setup-(\d+\.\d+\.\d+)(?:-preview\.([0-9a-f]{7,40}))?\.exe$/;

/** `channel` is `release` (a tagged release) or `preview` (every other build); a preview carries its commit. */
export function installerIdentity({ version, channel, commit }) {
  if (!VERSION.test(version)) throw new Error(`version '${version}' is not x.y.z`);
  if (channel === 'release') {
    return {
      fileVersion: version,
      displayVersion: version,
      displayName: `${APP_NAME} ${version}`,
      baseFilename: `${PREFIX}${version}`,
    };
  }
  if (channel === 'preview') {
    if (!COMMIT.test(commit ?? '')) throw new Error(`a preview build needs its commit, got '${commit}'`);
    return {
      fileVersion: version,
      displayVersion: `${version}-preview.${commit}`,
      displayName: `${APP_NAME} ${version} preview`,
      baseFilename: `${PREFIX}${version}-preview.${commit}`,
    };
  }
  throw new Error(`channel '${channel}' is neither release nor preview`);
}

/** The version, channel and (preview) commit an installer file name carries; undefined for any other name. */
export function parseInstallerFileName(name) {
  const m = FILE.exec(name);
  if (!m) return undefined;
  return m[2] ? { version: m[1], channel: 'preview', commit: m[2] } : { version: m[1], channel: 'release' };
}

/** One line per disagreement between the installer file, what Windows registered and what the installed server reports. */
export function checkInstalled({ fileName, displayName, displayVersion, discoverVersion, channel }) {
  const parsed = parseInstallerFileName(basename(fileName));
  if (!parsed) return [`installer file name '${fileName}' is not ${PREFIX}<x.y.z>[-preview.<commit>].exe`];
  const problems = [];
  if (channel !== undefined && parsed.channel !== channel) {
    problems.push(`installer file '${fileName}' is a ${parsed.channel} build, this job builds ${channel}`);
  }
  const want = installerIdentity(parsed);
  if (displayName !== want.displayName) problems.push(`Windows display name '${displayName}', expected '${want.displayName}'`);
  if (displayVersion !== want.displayVersion) {
    problems.push(`Windows display version '${displayVersion}', expected '${want.displayVersion}'`);
  }
  if (discoverVersion !== parsed.version) {
    problems.push(`/api/discover version '${discoverVersion}', the installer file name says '${parsed.version}'`);
  }
  return problems;
}

function main(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  if (command !== 'check') {
    process.stderr.write('usage: installer-version.mjs check --file … --display-name … --display-version … --discover … [--channel …]\n');
    return 2;
  }
  const problems = checkInstalled({
    fileName: opts['--file'] ?? '',
    displayName: opts['--display-name'] ?? '',
    displayVersion: opts['--display-version'] ?? '',
    discoverVersion: opts['--discover'] ?? '',
    channel: opts['--channel'] || undefined,
  });
  if (problems.length > 0) {
    for (const p of problems) process.stderr.write(`installer identity mismatch: ${p}\n`);
    return 1;
  }
  process.stdout.write(`installer identity OK: ${opts['--file']}, "${opts['--display-name']}" ${opts['--display-version']}, /api/discover ${opts['--discover']}\n`);
  return 0;
}

const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && same(resolve(process.argv[1]), fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
