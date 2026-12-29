# Deployment guide

End-user installation, upgrade, uninstall and troubleshooting for C123 Server on Windows.

## Quick install

1. Go to [Releases](https://github.com/OpenCanoeTiming/c123-server/releases/latest).
2. Download `c123-server-setup-X.Y.Z.exe` (a tagged release; the rolling `preview` release, for testing only, has `c123-server-setup-X.Y.Z-preview.<commit>.exe`). The legacy line's installer is named in [RUNBOOK.md](RUNBOOK.md) section 8.
3. Double-click the installer. Windows will show a UAC prompt — accept it.
4. Walk through the wizard (defaults are fine).
5. On the last page you can tick **Open dashboard** (unchecked by default); the admin dashboard is at <http://localhost:27123>.

The installer does the following automatically:

- Copies files to `C:\Program Files\C123 Server\` (portable Node.js runtime + compiled app + production dependencies).
- Adds a Windows Firewall rule for incoming TCP connections on port 27123 so scoreboards on the local network can connect.
- Creates a Start Menu shortcut with a system tray icon.

The installer does **not** install the scoreboard or the penalty tablet; see the next section.

## Scoreboard and penalty tablet

Each client release carries a ready zip of static files: `c123-scoreboard-vX.Y.Z.zip` on the [scoreboard releases](https://github.com/OpenCanoeTiming/c123-scoreboard/releases), `c123-penalty-check-vX.Y.Z.zip` on the [penalty-check releases](https://github.com/OpenCanoeTiming/c123-penalty-check/releases). Use the versions that belong to this server: server 2.x with scoreboard 4.x and penalty-check 2.x.

1. Download the zip, on a computer with internet, **before** the race day: the venue network has none.
2. Unpack it and serve the folder with any static web server on the venue network.
3. Open the address of that web server on the board or the tablet, adding `?server=<laptop>:27123` (the laptop is the one that runs C123 Server), for example `http://<web server>/?server=192.168.1.5:27123`. A board without `?server=` looks for the server by itself, but only in the subnet (the /24, for example `192.168.1.x`) of the address its page was opened from. A page opened by a host name, or a server in another subnet than the web server, needs `?server=`; a page on `localhost` searches only the machine itself.

The clients do not need the server's installer, and the server does not serve them.

## What gets installed where

| Path | Contents |
|---|---|
| `C:\Program Files\C123 Server\runtime\` | `node.exe`, a portable Node.js runtime bundled so the app never depends on the user's own Node.js installation, and its `LICENSE`. |
| `C:\Program Files\C123 Server\docs\` | The operator runbook, `RUNBOOK.md` (English) and `RUNBOOK.cs.md` (Czech): the venue network has no internet. |
| `C:\Program Files\C123 Server\app\` | Compiled c123-server application + production `node_modules`. |
| `C:\Program Files\C123 Server\launcher.vbs` | Hidden launcher — starts the server without a console window. |
| `C:\Program Files\C123 Server\unins000.exe` | Uninstaller. |
| `%APPDATA%\c123-server\onsite\` | The data directory (below). **Preserved across upgrades and uninstall.** |

### The data directory

`%APPDATA%\c123-server\onsite` (`~/.c123-server/onsite` when run from source elsewhere; `--data-dir` changes it). Files the server writes there:

| File | Contents |
|---|---|
| `settings.json` | Saved settings: the XML source (mode and path) and, per event, the live address and key (**the key is in clear: never post this file publicly as it is**) |
| `event.json` | The current event (id, name) |
| `seq.json` | The sequence counter of the live stream |
| `clients.json` | Scoreboard client records and the default assets (penalty tablets are not recorded) |
| `checks-<eventId>.json` | Penalty checks and flags of an event |
| `writes-<eventId>.json` | Penalty writes of an event and their confirmation state |
| `onsite.log` | The on-site process log |
| `supervisor.log` | The supervisor: starts, restarts, tray |

A file the server cannot read is set aside next to itself under a new name and the server starts from empty; the operator re-enters what was in it. The legacy release's `settings.json` and `server.log` sit one level up, in `%APPDATA%\c123-server`, and are never touched.

### Port and firewall

The server listens on TCP 27123 (HTTP and WebSocket). The installer adds the inbound rule `C123 Server` for it and removes it on uninstall. Another port: `--server-port`, `C123_SERVER_PORT` or `PORT`; the rule then has to be added by hand:

```cmd
netsh advfirewall firewall add rule name="C123 Server" dir=in action=allow protocol=TCP localport=27123
```

## Running and stopping

C123 Server runs as a **tray application** in the user's session — like Canoe123 itself, you start it before a race and close it when done. The tray application is the supervisor: it starts the on-site process, restarts it if it stops, and writes `supervisor.log`.

### Starting

- **Start Menu:** Click **C123 Server** in the Start Menu. A tray icon appears in the system tray (notification area).
- **Command line:** `"C:\Program Files\C123 Server\runtime\node.exe" "C:\Program Files\C123 Server\app\dist\cli.js"`
- **Headless (no tray):** Add `--no-tray` for servers or CI environments.

The server does **not** auto-start at boot. If you want it to start at login, copy the Start Menu shortcut into `shell:startup`.

### Stopping

- **Tray icon:** Right-click the tray icon → **Quit**.
- **Command line:** Press <kbd>Ctrl</kbd>+<kbd>C</kbd>.

### System tray icon

The tray icon shows the status at a glance. The tooltip is the fixed text "C123 Server"; the status text is the **Status:** line at the top of the right-click menu.

| Icon | Status line | Meaning |
|------|-------------|---------|
| 🟢 Green | Connected to C123 | The TCP source to Canoe123 is `connected` |
| 🟢 Green | No C123 TCP source configured | Started with `--no-discovery` and no `--host`: there is nothing to connect to, nothing is wrong |
| 🟡 Yellow | Disconnected from C123 | Anything else: Canoe123 is not running yet, or it runs but its UDP broadcast on port 27333 does not reach the laptop (see Troubleshooting) |
| 🔴 Red | Server restarting | Only while the on-site process is down; it clears when the process listens again |

The XML file does not change the colour; an XML problem shows on the admin page and as a notification.

Right-click gives you **Open Dashboard** and **Quit**.

### Notifications

The supervisor sends Windows toast notifications for important events (connection changes, a client going offline, an XML mismatch). These appear in the Action Center and require the installed version — when running from source (`npm start`), notifications fall back to balloon tooltips.

### Single instance

Only one instance can run on a given port. If you try to start a second instance, it will detect the running server and exit with a clear error message.

## Upgrading

To install a newer version over an existing installation:

1. **Quit** the running server (right-click tray icon → Quit).
2. Run the new installer. It will overwrite the old files.
3. Your data directory is untouched.

No need to uninstall first. There is no update check or notice; look at the [Releases](https://github.com/OpenCanoeTiming/c123-server/releases/latest) page.

> **Upgrading from the service-based version (pre-v0.2):** The installer automatically detects and removes the old Windows service. No manual steps needed.

### Upgrading from the legacy line (0.12.x)

This is not an ordinary upgrade. Version 2.x is a rebuilt server and is installed over the legacy one, which it replaces: the installer stops the old server and takes its place.

- **Not taken over:** the legacy settings, the board configurations and images, the XML source, the live settings, the penalty checks and flags and the custom parameters. The new line reads only `%APPDATA%\c123-server\onsite`; the legacy `settings.json` and `server.log` in `%APPDATA%\c123-server` stay untouched and unread. Enter the XML source, the board configurations and images, and the live address and key (per event) again on the admin page.
- **Clients:** the legacy scoreboards and penalty tablets stop working with the new server. It needs scoreboard 4.x and penalty-check 2.x (see above), and the live service needs c123-live-mini 1.x.
- **The way back:** the new installer leaves no legacy server on the laptop. Before the race day keep the legacy installer (`c123-server-setup-0.12.2.exe` of release `v0.12.2`) and the legacy clients (scoreboard up to 3.5.x, penalty-check up to 1.6.0) on the laptop as files. Server 0.12.x cannot send to c123-live-mini 1.x, so once the live service runs 1.x the way back does not bring live results back: they return only with a live service of the previous line (live-mini v0.13.0); until then the boards on site work without live. The steps are in [RUNBOOK.md](RUNBOOK.md) section 8; the legacy installer is built from the tag `v0.12.2` (the tag `legacy-2026` holds 0.12.1).

## Uninstalling

**Settings → Apps → C123 Server → Uninstall**, or from the classic Control Panel, or run `C:\Program Files\C123 Server\unins000.exe`.

The uninstaller:

1. Removes the Windows Firewall rule.
2. Deletes `C:\Program Files\C123 Server\`.

**Your data in `%APPDATA%\c123-server\` is NOT deleted.** If you really want a clean wipe, remove that folder manually after uninstall.

> **Tip:** Quit the server before uninstalling; the uninstaller does not stop it.

## Troubleshooting

### Admin dashboard does not open / `http://localhost:27123` returns connection refused

Make sure C123 Server is running:

- Look for the tray icon in the system tray (notification area). If it's not there, start it from the Start Menu.
- If the tray icon is red, the on-site process is restarting; the **Status:** line of the right-click menu says so, and `supervisor.log` has the reason.

Common causes:

- Port 27123 already in use by another process (`netstat -ano | findstr :27123`).
- Firewall or antivirus blocking `node.exe`.

### The icon stays yellow although Canoe123 is running

The server finds Canoe123 by the UDP broadcast Canoe123 sends on port 27333. Check that both computers are on the same network and that Windows Firewall lets UDP 27333 in for `node.exe`. Or give the address of the Canoe123 computer and turn discovery off by starting from a command prompt:

```cmd
"C:\Program Files\C123 Server\runtime\node.exe" "C:\Program Files\C123 Server\app\dist\cli.js" --host <Canoe123 IP>
```

### SmartScreen warning "Windows protected your PC"

The installer is not code-signed yet. This is a known limitation and we'll look at adding a signing certificate in a future release. In the meantime:

1. Click **More info**.
2. Click **Run anyway**.

The installer source is open, so you can audit it at [github.com/OpenCanoeTiming/c123-server/tree/main/installer](https://github.com/OpenCanoeTiming/c123-server/tree/main/installer) if you want to verify before running.

### Scoreboards on the LAN cannot connect

The installer adds a firewall rule, but some third-party firewalls / endpoint protection suites ignore Windows Firewall rules and add their own. Check your security software and allow inbound TCP/27123 for `node.exe`.

### Debugging with log files

When launched via the Start Menu shortcut (wscript.exe), console output is not visible. The server logs to files in the data directory: `onsite.log` for the on-site process (a crash leaves its text there) and `supervisor.log` for the supervisor. Check them for startup errors or crash diagnostics. The last lines of `onsite.log` are also on the admin page. Each file is rotated when it grows large (the old one is kept beside it with `.1`).

To see live output, run the server from a command prompt instead:

```cmd
"C:\Program Files\C123 Server\runtime\node.exe" "C:\Program Files\C123 Server\app\dist\cli.js"
```


## Running without the installer (advanced)

Developers can skip the installer and run from source — see the main [README.md](../README.md#run-from-source).

The bundled installer is Windows-only. For Linux or macOS deployments, build from source and run `npm start` or `node dist/cli.js` directly. Toast notifications require the installer (AUMID registration); without it, notifications fall back to balloon tooltips.

## Reporting issues

- Issues: <https://github.com/OpenCanoeTiming/c123-server/issues>
- When reporting installer problems, include:
  - Installer version (visible in the filename)
  - Recent entries of `onsite.log` and `supervisor.log` from the data directory
  - `settings.json` from the data directory with every `apiKey` value removed. It holds the live service key in clear: never attach it to a public issue as it is.
