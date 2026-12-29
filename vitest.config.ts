import { defineConfig } from 'vitest/config';

// Real-process / real-port tests ("tools": dev-env spawns servers and stubs, pack runs
// `npm pack`) must never overlap with unit tests that bind ephemeral or random ports and
// assert on connection counts (issue #232). Two projects: units first, tools after, and
// tools run one file at a time. One `npm run test -- --run` still runs everything.
const TOOLS = [
  'scripts/__tests__/dev-env.test.ts',
  // pid ownership of --down and a real up/--down that also runs on Windows (issue #442)
  'scripts/__tests__/dev-env-down.test.ts',
  'packages/c123-contract/__tests__/pack.test.ts',
  // child vitest processes: the real conformance suite and the ratchet fixture (issue #200)
  'src/__tests__/conformance/suite-runs.test.ts',
  // a real child process rewriting a real file under the real XML reader (issue #202)
  'src/ingest/__tests__/xml-reader.real.test.ts',
  // a real child process killed between the temporary file and the rename (issue #211)
  'src/store/__tests__/checks.real.test.ts',
  // child processes replaying recordings through the real parsers and core (issue #242)
  'scripts/__tests__/replay-direct.test.ts',
  // data gate: committed re-run excerpts and one real window through replay-direct and the gate-2 checker (issue #207)
  'scripts/__tests__/rerun-paths.test.ts',
  // data gate: synthetic outage recording and stated real outages through replay-direct and the gate-2 checker (issue #208)
  'scripts/__tests__/outage.test.ts',
  // the on-site process fed by player.js over real sockets, compared with the direct-injection replay (issue #210)
  'scripts/__tests__/onsite-process.test.ts',
  // the write path against player.js (issue #212)
  'scripts/__tests__/onsite-write.test.ts',
  // the production clock wiring of the on-site entry, a real child process (issue #210)
  'src/onsite/__tests__/main-clock.real.test.ts',
  // `npm run gates` against a fake protocol-docs directory (issue #313)
  'scripts/__tests__/gates.test.ts',
  // the supervisor with real on-site child processes: restart, stop, second instance, crash line (issue #461)
  'src/supervisor/__tests__/supervisor.real.test.ts',
  // the detector of Canoe123's user configuration on real files, run on the Windows job (issue #457)
  'src/onsite/__tests__/canoe123-config.real.test.ts',
  // the production entry dist/cli.js as `npm start` runs it: supervisor and on-site process, Linux and the Windows job (issue #464)
  'src/supervisor/__tests__/cli.real.test.ts',
  // the on-site entry with --live-url pushing a recorded excerpt to a local HTTP stub of live (issue #494)
  'src/onsite/__tests__/live-bridge.real.test.ts',
];
// The stub data-gate files of gates.test.ts run only as children of it, which set C123_GATES_STUBS=1; a normal run never collects
// them (one of them always skips) (issue #324).
const STUBS = ['scripts/__tests__/fixtures/gates/**'];
// Tests of the legacy modules the on-site process keeps (src/sources: TCP source, UDP discovery) that flake on timing under CI
// load: retried up to 2 times under CI only. The rest of the legacy server and its tests were deleted (issue #466). Tests of the
// new code are never retried (issue #325).
const LEGACY = ['src/sources/**/*.test.ts'];
const EXCLUDE = ['dist/**', 'node_modules/**'];
// Scripts that read /proc and spawn POSIX-only commands (issue #538): the `tools` project needs Linux. On Windows these files are
// left out of the run, and the reason is printed once at startup.
const LINUX_ONLY = [
  'scripts/__tests__/gates.test.ts',
  'scripts/__tests__/replay-direct.test.ts',
  'scripts/__tests__/rerun-paths.test.ts',
  'scripts/__tests__/dev-env.test.ts',
  'scripts/__tests__/outage.test.ts',
  'packages/c123-contract/__tests__/pack.test.ts',
];
const SKIP_LINUX_ONLY = process.platform === 'win32';
if (SKIP_LINUX_ONLY)
  console.warn(`SKIPPED on Windows (the tools project needs Linux: its scripts read /proc, issue #538): ${LINUX_ONLY.join(', ')}`);

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          exclude: [...EXCLUDE, ...TOOLS, ...STUBS, ...LEGACY],
          sequence: { groupOrder: 1 },
          // Type-level tests of the contract package (issue #199): expectTypeOf is a no-op at
          // runtime, so exactly these files are run through tsc by vitest's typecheck mode.
          typecheck: {
            enabled: true,
            include: ['packages/c123-contract/__tests__/*.test-d.ts'],
            tsconfig: 'packages/c123-contract/__tests__/tsconfig.json',
          },
        },
      },
      {
        extends: true,
        test: {
          // Type-level tests of the on-site process (issue #536): run through tsc against the server's own compiler options; no runtime files.
          name: 'onsite-types',
          include: [],
          typecheck: {
            enabled: true,
            only: true,
            include: ['src/onsite/__tests__/*.test-d.ts'],
            tsconfig: 'src/onsite/__tests__/tsconfig.typecheck.json',
          },
        },
      },
      {
        extends: true,
        test: {
          // Type-level tests of the ingest elements (issue #398): the union of named kinds, run through tsc like the on-site ones.
          name: 'ingest-types',
          include: [],
          typecheck: {
            enabled: true,
            only: true,
            include: ['src/ingest/__tests__/*.test-d.ts'],
            tsconfig: 'src/ingest/__tests__/tsconfig.typecheck.json',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'tools',
          include: process.env.C123_GATES_STUBS === '1' ? [...TOOLS, ...STUBS] : TOOLS,
          exclude: SKIP_LINUX_ONLY ? [...EXCLUDE, ...LINUX_ONLY] : EXCLUDE,
          sequence: { groupOrder: 2 },
          fileParallelism: false,
          // They start real processes with a spawn limit of up to 120 s; vitest's 5 s would end the test first on a loaded machine.
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'legacy',
          include: LEGACY,
          exclude: EXCLUDE,
          sequence: { groupOrder: 1 },
          retry: process.env.CI ? 2 : 0,
        },
      },
    ],
  },
});
