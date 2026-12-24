# C123 Server

The on-site server for canoe slalom timing. It runs on a laptop at the venue, reads Canoe123 (the live TCP feed and the XML results file), merges them into one model of the event, and serves that model to the scoreboards and the penalty-check tablets over REST and one WebSocket, all on port 27123. It is the one place that interprets Canoe123 data: the clients show what it delivers. It also hosts the admin page the timekeeper uses to run it during a race.

> **Status: work in progress.** `main` is the rebuilt server and has not been released yet. Venues use the previous, race-proven line: the tagged releases up to v0.12.x (tag [`legacy-2026`](https://github.com/OpenCanoeTiming/c123-server/tree/legacy-2026), branch `legacy/2026`) until the new line is released for the spring 2027 season. Progress: [milestones](https://github.com/OpenCanoeTiming/c123-server/milestones). Design and contract: [`docs/arch`](docs/arch/README.md).

## How it fits with the other projects

[OpenCanoeTiming](https://github.com/OpenCanoeTiming) is a set of open-source tools that work alongside Canoe123, the timing software used at canoe slalom races in Czechia.

```text
Canoe123 (timing software on the timing PC)
   │  live TCP feed + XML results file
   ▼
c123-server              venue laptop: the single source of truth for the clients
   ├──► c123-scoreboard      big screens and LED walls at the venue
   ├──► c123-penalty-check   tablets for checking and correcting gate penalties
   └──► c123-live-mini       public live results on the internet

timing-design-system     shared styles for the server's admin page, penalty-check and the XML tools
c123-xml-tools           standalone browser tools for Canoe123 XML files
```

What a client reads and writes is the on-site contract, [`docs/arch/CONTRACTS.md`](docs/arch/CONTRACTS.md) section 7; what each client has to do with it is [`docs/arch/CLIENT-OBLIGATIONS.md`](docs/arch/CLIENT-OBLIGATIONS.md). This repository is the server side.

## How it runs

`npm start` (and the installed launcher) starts a **supervisor**. The supervisor starts the **on-site process**, restarts it if it stops, shows the tray icon and notifications, and refuses a second instance on the same port. The on-site process owns the data: the TCP source, the XML reader, the merge, REST and `/ws`, and the admin page.

| Port | What |
|------|------|
| 27123 | HTTP and WebSocket: the admin page at `/`, the contract's REST routes, `/ws` (contract), `/ws/client` (client configuration) |
| 27333 | Canoe123 (upstream): TCP, and the UDP broadcast the server listens to for finding it |

## Install (Windows)

The new line ships as a Windows installer: `c123-server-setup-2.0.0.exe` from a tagged release, or `c123-server-setup-2.0.0-preview.<commit>.exe` from the rolling `preview` release (the legacy line's installer is named in [docs/RUNBOOK.md](docs/RUNBOOK.md) section 8). Run it (it asks for administrator rights once) and start **C123 Server** from the Start Menu. On the last installer page you can tick **Open dashboard** (unchecked by default); the admin page is at http://localhost:27123. The installer bundles Node.js, opens TCP 27123 in the Windows Firewall, and keeps your data across upgrades and uninstall. Details, upgrade and the way back to the legacy release: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Until the new line is released, the **Latest** release on the [Releases page](https://github.com/OpenCanoeTiming/c123-server/releases) is the legacy line. The **Preview build** pre-release is rebuilt from `main` after every merge; it is for testing, not for races.

## Run from source

Needs Node.js 20 or newer. The design-system package comes from GitHub Packages, so the token needs `read:packages`: run `gh auth refresh -s read:packages`, then `export NODE_AUTH_TOKEN=$(gh auth token)` before installing.

```bash
npm ci
npm run build
npm start
```

The server listens on http://localhost:27123. It finds Canoe123 by its UDP broadcast, so Canoe123 has to run on the same network; without it the admin page still opens and shows the source as disconnected.

### Flags

Flags go after `--` when started through npm: `npm start -- --host 192.168.1.5`.

| Flag | Meaning |
|------|---------|
| `--host <ip>` | Canoe123 host; turns discovery off |
| `--port <port>` | Canoe123 TCP port (default 27333) |
| `--server-port <port>` | HTTP and WebSocket port (default 27123; or `C123_SERVER_PORT`, or `PORT`) |
| `--xml <path>` | XML results file for this run; wins over the saved setting and is not saved |
| `--data-dir <dir>` | Data directory (see below) |
| `--no-discovery` | Do not listen for the Canoe123 broadcast |
| `--no-tray` | No tray icon and no notifications (servers, CI) |
| `-h`, `--help`, `-v`, `--version` | Usage, version |

`--debug`, `-d` and `--no-autodetect` of the old command line are accepted and ignored, so an old shortcut still starts. The full text is `npm start -- --help` (source: `src/supervisor/args.ts`).

## Admin page

Open http://localhost:27123/. The page shows the state of the sources (Canoe123 TCP, XML file), and lets the operator:

- set the XML source (automatic from Canoe123's own settings on Windows, or a path), and see the banner when the XML file belongs to another event than Canoe123 runs;
- re-baseline one phase or the whole event from the XML snapshot;
- start a new event, or rename the current one;
- manage the scoreboard clients (label, parameters, assets, force refresh) and the default logo and banner images;
- read the log (`/api/logs`).

These operator routes are outside the contract; see [docs/REST-API.md](docs/REST-API.md) and [docs/CLIENT-CONFIG.md](docs/CLIENT-CONFIG.md).

## Data directory

`%APPDATA%\c123-server\onsite` on Windows, `~/.c123-server/onsite` elsewhere, or `--data-dir`. It holds the saved settings, the current event, the penalty checks and flags, the client records and the logs (`onsite.log`, `supervisor.log`). The files are listed in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Development

```bash
npm run dev          # the supervisor and on-site process, restarted on change
npm run onsite       # the on-site process alone (no tray, no restart)
npm run dev:env      # the on-site process and a recording player on free ports: npm run dev:env -- --recording <id>
npm test -- --run    # unit tests, the legacy project (src/sources), then the tests that run real processes
npm run typecheck
npm run lint
```

The `tools` test project (scripts, packing and replay tests) needs Linux. On Windows `npm test` skips six of its files and prints which and why; run those on Linux or WSL.

`npm run dev:env -- --down` stops what it started. Its flags are described at the top of `scripts/dev-env.mjs`. How changes are made: [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

- [docs/arch](docs/arch/README.md) - the design and the contract ([CONTRACTS.md](docs/arch/CONTRACTS.md), section 7 is what clients use; [ARCHITECTURE.md](docs/arch/ARCHITECTURE.md), [CLIENT-OBLIGATIONS.md](docs/arch/CLIENT-OBLIGATIONS.md))
- [docs/RUNBOOK.md](docs/RUNBOOK.md) - operator runbook (first draft)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) - installer, data directory, upgrade
- [docs/REST-API.md](docs/REST-API.md) - the operator routes outside the contract
- [docs/CLIENT-CONFIG.md](docs/CLIENT-CONFIG.md) - remote scoreboard configuration (`/ws/client`)
- [docs/XML-FORMAT.md](docs/XML-FORMAT.md), [docs/C123-PROTOCOL.md](docs/C123-PROTOCOL.md) - Canoe123 formats (being revised)
- Documents of the legacy line, including the former client integration guides, stay readable under the tag `legacy-2026` and on the branch `legacy/2026`
- [docs/discovery-client.ts](docs/discovery-client.ts) - example client of `GET /api/discover`

## Where this is going

The first release of the new line is meant for the spring 2027 season and brings all the parts onto it: the scoreboard, the penalty-check app and the public live results, which the server will then feed on the live-ingest contract (`docs/arch/CONTRACTS.md` section 8). After that the work is hardening from race experience. Kayak Cross is a later goal and not part of the current rebuild.

## License

[MIT](LICENSE)
