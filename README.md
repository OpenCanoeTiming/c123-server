# C123 Server

The on-site server for canoe slalom timing. It reads Canoe123 (the live TCP feed and the XML results file), merges them into one model of the event, and serves that model to scoreboards and the penalty-check app over REST and one WebSocket, all on port 27123. It also hosts the operator's admin page.

What a client reads and writes is the on-site contract, [`docs/arch/CONTRACTS.md`](docs/arch/CONTRACTS.md) section 7. This repository is the server side of it; the design behind it is in [`docs/arch`](docs/arch/README.md).

## How it runs

`npm start` (and the installed launcher) starts a **supervisor**. The supervisor starts the **on-site process**, restarts it if it stops, shows the tray icon and notifications, and refuses a second instance on the same port. The on-site process owns the data: the TCP source, the XML reader, the merge, REST and `/ws`, and the admin page.

| Port | What |
|------|------|
| 27123 | HTTP and WebSocket: the admin page at `/`, the contract's REST routes, `/ws` (contract), `/ws/client` (client configuration) |
| 27333 | Canoe123 (upstream): TCP, and the UDP broadcast the server listens to for finding it |

## Install (Windows)

Download `c123-server-setup-x.y.z.exe` from the [latest release](https://github.com/OpenCanoeTiming/c123-server/releases/latest), run it (it asks for administrator rights once) and start **C123 Server** from the Start Menu. On the last installer page you can tick **Open dashboard** (unchecked by default); the admin page is at http://localhost:27123. The installer bundles Node.js, opens TCP 27123 in the Windows Firewall, and keeps your data across upgrades and uninstall. Details, upgrade and the way back to the legacy release: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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

`npm run dev:env -- --down` stops what it started. Its flags are described at the top of `scripts/dev-env.mjs`.

## Documentation

- [docs/arch](docs/arch/README.md) - the design and the contract ([CONTRACTS.md](docs/arch/CONTRACTS.md), section 7 is what clients use)
- [docs/RUNBOOK.md](docs/RUNBOOK.md) - operator runbook (first draft)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) - installer, data directory, upgrade
- [docs/REST-API.md](docs/REST-API.md) - the operator routes outside the contract
- [docs/CLIENT-CONFIG.md](docs/CLIENT-CONFIG.md) - remote scoreboard configuration (`/ws/client`)
- [docs/XML-FORMAT.md](docs/XML-FORMAT.md), [docs/C123-PROTOCOL.md](docs/C123-PROTOCOL.md) - Canoe123 formats (being revised)
- [docs/discovery-client.ts](docs/discovery-client.ts) - example client of `GET /api/discover`

## License

MIT
