# Claude Code Instructions - C123 Server

## Project

C123 Server — smart middleware layer between Canoe123 and web clients for canoe slalom races. Provides WebSocket bridge, REST API, and Admin UI on a single port.

**GitHub:** OpenCanoeTiming/c123-server | **License:** MIT | **Status:** Rebuild 2026/27 on `main` (0.x); venues run `legacy-2026`

---

## Rebuild 2026/27 — read first

- **Design (normative):** c123-server `main`, `docs/arch/` — start at `README.md` (reading order, implementation sequence); then `CONTRACTS.md`, `DECISIONS/ADR-*`, `TEST-ARCHITECTURE.md`. Point to it, never restate it. A default for a case nobody recorded gets no rule; a maintainer ruling is one row in `docs/arch/RULINGS.md`.
- **Legacy line:** venues run tag `legacy-2026`; branch `legacy/2026` takes `fix:` commits only. `main` is the rebuild, in place: replaced code is deleted, never kept beside the new.
- **Releases:** rebuild releases are 0.x and reach no venue; `Release-As: 1.0.0` only when M6 Release 1.0 closes.
- **Target:** the Jarní slalom, early April 2027, slalom only. Everything runs on the new line, the new live included: no shadow run, the legacy line is the fallback. Order of work: server shell → scoreboard → penalty-check → live-mini.
- **Work items:** one issue each in project "Rebuild 2026/27" (https://github.com/orgs/OpenCanoeTiming/projects/3), milestones M2 Server shell · M3 Scoreboard · M4 Penalty-check · M5 Live · M6 Release 1.0 (Jarní slalom). The milestone `Hardening (after Jarní slalom)` is a parking place: nobody works on it before the race.
- **How a change is made:** `CONTRIBUTING.md`. The failing test is its own commit before the code that passes it; a review blocks only for a defect; no rule or test for a situation nobody recorded. Tiers and the `Clock` rule: `TEST-ARCHITECTURE.md` §3, §5.
- **Upstream provenance** stays in the private c123-protocol-docs repo; public repos state behaviour only, never how it was established.
- **Gates:** the maintainers' gate runner runs `npm run gates` on every new `main` commit and writes the commit status `gates/recordings`. A PR touching `src/core`, `src/ingest`, `scripts/replay-direct.ts` or the checker pin runs two recordings before it merges (`npm run gates -- --only cp3-cross,jarni-ne-odp`). The pin and how to bump it: `scripts/gates/README.md`.
- **Git:** conventional commits; Release Please owns versions and CHANGELOG; squash merges; `git add <file>`, never commit `.claude/` or `.superpowers/`. Czech with the maintainer, English in code, commits and docs.

---

## Architecture

```
src/
├── cli.ts       # Production entry (`npm start`, bin, installer): starts the supervisor
├── supervisor/  # Supervisor: on-site child process, restart, tray wiring, CLI args, data dir
├── onsite/      # On-site process: HTTP + WS on one port, REST, sources, settings, admin routes
├── ingest/      # TCP and XML parsers (upstream → ingest elements)
├── core/        # Domain layer: merge, Standing, writes, presentation
├── store/       # Durable checks and flags
├── adapters/    # Real adapters of the injected seams (clock, fs)
├── sources/     # TCP source, UDP discovery (kept from the legacy tree)
├── admin-ui/ tray/ types/ utils/
└── __tests__/   # Conformance suite
```

The legacy server (`src/server.ts`, `unified/`, `ws/`, `live/` and the rest) was deleted by #466; it lives on tag `legacy-2026`.

The target structure is `docs/arch/ARCHITECTURE.md` §3; the contract package `@opencanoetiming/c123-contract` lives in `packages/c123-contract/` (npm workspace; hand-written `index.d.ts`, schemas copied from `docs/arch/schemas/` on `prepack`; types only, devDependency of the server).

### Ports

| Service | Port | Note |
|---------|------|------|
| C123 (upstream) | 27333 | Canoe123 protocol (TCP + UDP), cannot be changed |
| **C123 Server** | 27123 | One port for everything (HTTP + WS) |

### Endpoints on Port 27123

| Path | Protocol | Purpose |
|------|----------|---------|
| `/` | HTTP | Admin dashboard (SPA) |
| `/ws` | WebSocket | Push of CONTRACTS §7 |
| `/ws/client` | WebSocket | Client registration (assets, configuration) |
| `/api/*` | HTTP | REST API of CONTRACTS §7, admin routes, `/api/logs` |

Port 27123 is mnemonic (C-1-2-3) and IANA unassigned.

---

## Key References

| Purpose | Path |
|---------|------|
| **Architecture design (normative)** | `./docs/arch/README.md` → CONTRACTS, ADRs, TEST-ARCHITECTURE |
| **Protocol documentation** | `../c123-protocol-docs/c123-protocol.md` |
| **XML format reference** | `../c123-protocol-docs/c123-xml-format.md` |
| **Recordings for testing** | `../c123-protocol-docs/recordings/` |
| **Replay tools** | `../c123-protocol-docs/tools/` |
| **Design system** | `../timing-design-system/` |

---

## Important Rules

1. **Single port** — all services (Admin, WS, API) on one port 27123
2. **Design system mandatory** — use `@opencanoetiming/timing-design-system` for all UI, no inline styles for things the design system covers
3. **Cross-platform** — Windows primary, but must run on Linux/macOS
4. **Ingest per the design** — TCP push and the XML snapshot (a complete statement of a race; absence retracts), UDP for discovery only, CIS not consumed (ARCHITECTURE §3, ADR-011, ADR-015). c123-server's domain layer is the only interpreter of upstream data (ADR-002).
5. **docs/arch changes** — `CLIENT-OBLIGATIONS.md` changes in the same PR as the sections it cites; `scripts/check-obligations.js` fails the PR otherwise. Label `obligations-unchanged` when no obligation is affected. A default for a case nobody recorded gets no rule; a maintainer ruling is one row in `docs/arch/RULINGS.md`.

---

## Development

```bash
# Install
npm install

# Start the supervisor and the on-site process (connects to C123 or replay); `npm start -- --help` lists the flags
npm start -- --host localhost

# The on-site process alone, without supervisor and tray
npm run onsite -- --data-dir <dir> --tcp-host 127.0.0.1

# Run tests
npm test

# Build
npm run build
```

Rebuild work is test-first: tier-1 vectors (`docs/arch/vectors/tier1-conformance.json`) land as failing tests before the code; any time-windowed rule reads an injected `Clock` (TEST-ARCHITECTURE §3.1, §5). The recorded-data recipe below is tier 4 (whole line) and manual checks.

### Dev environment (one command)

`npm run dev:env -- --recording <id> [--speed N]` installs dependencies if needed, fetches the
recording (cached), starts `player.js` and the on-site process (`src/onsite/main.ts`) on free ports (detached), and
prints the ports, the data dir and how to attach. Stop with `npm run dev:env -- --down`. Needs
`c123-protocol-docs` (`--protocol-docs`, `C123_PROTOCOL_DOCS`, or beside the main checkout).

State lives in `.dev-env/` (gitignored; override with `--state-dir`): `state.json`, `player.log`,
`server.log`, `replay.xml`, `data/` (the process's `--data-dir`, kept across `--down` so a restart keeps durable state). Read ports from `.dev-env/state.json`:
`player.tcpPort`, `player.controlPort`, `server.port` (plus pids). Each worktree has its own
state dir and ports, so several environments run side by side.

Flags: `--recording`, `--speed N` (also `--clock-rate N` for the process, whose clock runs at the player's rate from its own start; none at speed 1), `--protocol-docs`, `--state-dir`, `--down`. Passed through to the process: `--event-id`, `--event-name`, `--zone`, `--event-date`, `--external-id-scheme`. Without `--event-id` the process reopens the event kept in its data dir, or mints one there on the first run (#330); `--event-name` alone names that event. Pausing or seeking the player does not stop the process's clock, so ages keep growing during a pause.

### Testing with recorded data

```bash
# Fetch a recording (one-time per event) and start the player
cd ../c123-protocol-docs
node tools/recordings-cli.js list                      # see what's available
node tools/recordings-cli.js fetch 2026-04-19-jarni-ne-odp
node tools/player.js \
  "$(node tools/recordings-cli.js path 2026-04-19-jarni-ne-odp)" \
  --autoplay --xml-out /tmp/c123-replay.xml

# In another terminal — start c123-server pointing at the player
cd ../c123-server
npm start -- --host 127.0.0.1 --xml /tmp/c123-replay.xml --no-discovery
```

Player emulates TCP, UDP, CIS HTTP and writes the XML snapshot file. For
Control API (programmatic seek/speed from tests) and other recipes see
[`../c123-protocol-docs/recordings/README.md`](../c123-protocol-docs/recordings/README.md#quick-start).

---

## Key Qualities

What the server owns is `docs/arch/ARCHITECTURE.md` §3 (row c123-server): the domain layer, the merge invariants (CONTRACTS §4), Standing assembly, write routing and confirmation, durable checks and flags (CONTRACTS §2.10, ADR-016), and both serialisations (§7 on-site, §8 live ingest). It serves no "current race"; clients choose what to show. Cross-platform: Windows primary, also Linux/macOS.

---

## Persistent Settings

The on-site process keeps its settings and durable state in its data dir (`src/onsite/settings.ts`; default from `src/supervisor/data-dir.ts`):

| Platform | Path |
|----------|------|
| Windows | `%APPDATA%\c123-server\onsite\` |
| Linux/macOS | `~/.c123-server/onsite/` |

**Principle:** Every manual setting made in the admin page (XML source, clients, assets) is saved there. The legacy `settings.json` beside it is not read.

---

## Design System

**`@opencanoetiming/timing-design-system` is mandatory for all UI components.**

1. Always use design system classes first — buttons, cards, modals, tabs, badges, tables, forms
2. Only create local styles when component doesn't exist in design system
3. Never duplicate — if design system has it, use it
4. Consider contributing missing components back to design system

```
node_modules/@opencanoetiming/timing-design-system/dist/  # Source (devDependency, ^1.1)
src/admin-ui/vendor/                                      # timing.css + fonts, copied by scripts/sync-design-system.js on postinstall, prebuild and dev start (predev, preonsite, dev:env); gitignored
```

---

## Workflow

Rebuild rules: see "Rebuild 2026/27 — read first" above. Every change starts with a GitHub issue.

### 1. Rozbor (Analysis)
- Comment on issue: restate problem, challenge the idea, define scope, identify risks
- Use `/second-opinion` for non-trivial architectural decisions

### 2. Plan
- Use Claude Code plan mode to design implementation
- Post plan summary to issue: key decisions, files to change, approach
- Get user confirmation before implementation

### 3. Implement
- Branch from main: `feat/{N}-{slug}` or `fix-{N}-{slug}`
- Commit incrementally, push regularly
- Comment on issue with progress updates

### 4. PR & Review
- Every issue → PR with `Closes #N`
- Include the verification: commands run, exit codes and the CI run link; for docs/arch changes, the obligations check result
- Summarize what changed and why

---

## DEVLOG.md

Append-only record of dead ends, surprising problems, and solutions. Never edit existing entries.

```markdown
## YYYY-MM-DD — Short description

**Problem:** What went wrong or didn't work
**Attempted:** What was tried
**Solution:** What actually worked (or: still open)
**Lesson:** What to remember next time
```

---

## Language

- User communication: **Czech**
- Documentation (README, docs): **English**
- Code, comments, commit messages: **English**

---

## Commit Message Format

```
feat: add TcpSource with reconnect logic
fix: correct XML parsing for Results
test: add unit tests for FinishDetector
```

---

## Versioning & Releases

This project uses **Release Please** (commit-based) for automatic versioning. **Never manually bump `package.json` version or edit `CHANGELOG.md`** — Release Please owns both via its rolling release PR.

### How it works

1. Every push to `main` runs `.github/workflows/release-please.yml`.
2. Release Please keeps a rolling **release PR** open (label `autorelease: pending`) that aggregates pending changes and proposes the next version.
3. Merging the release PR creates:
   - A commit `chore(main): release X.Y.Z` on `main`
   - A git tag `vX.Y.Z`
   - A GitHub Release with generated CHANGELOG
   - Triggers `release.yml` (the Windows installer build) → attaches `c123-server-setup-X.Y.Z.exe` to the stable release
4. `release.yml` produces a rolling `preview` pre-release on every push to `main`. During the rebuild `preview` and all 0.x releases are the rebuild line: no venue installs them; venues use the latest `legacy-2026` release.

### Commit types and bump rules

| Commit type | Bump | Shown in CHANGELOG |
|---|---|---|
| `feat:` | **minor** (see 0.x note) | ✓ Features |
| `fix:` / `perf:` | **patch** | ✓ Bug Fixes / Performance |
| `feat!:` or `BREAKING CHANGE:` | **minor** (see 0.x note) | ✓ Features |
| `revert:` | none | ✓ Reverts |
| `docs:` | none | hidden |
| `chore:` / `ci:` / `test:` / `style:` / `refactor:` / `build:` | **none** | hidden |
| `chore(deps):` / `chore(deps-dev):` (dependabot) | **none** | hidden |

**0.x series note:** Project is configured with `bump-minor-pre-major: true`. While in 0.x, `feat!:` bumps **minor** instead of major so breaking changes don't accidentally promote to 1.0.0. See "Graduating to 1.0.0" below.

### Rules for agents preparing PRs

1. **Always use conventional commits** (`feat:`, `fix:`, `chore:`...). Release Please reads commit prefixes to decide bumps.
2. **Don't edit `package.json` version or `CHANGELOG.md`** in regular PRs — Release Please owns those.
3. **Don't merge the release PR together with feature PRs** — it must be the last to merge in a release cycle.
4. **PR title should keep the commit prefix** (squash merges — ensure the final merged commit stays conventional).
5. **Never commit skill state** — `.superpowers/` and `.claude/` are local per-session tool state. Prefer `git add <file>` over `git add -A`.
6. **Dependency bumps on `@opencanoetiming/timing-design-system`** are a separate `chore:` commit, not bundled with feature work. Let Release Please decide whether it matters for the release.

### Graduating to 1.0.0

1.0.0 is minted only on the commit that closes milestone M6 Release 1.0 (maintainer decision), with this footer:

```
Release-As: 1.0.0
```
