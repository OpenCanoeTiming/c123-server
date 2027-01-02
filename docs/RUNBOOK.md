Česká verze: [RUNBOOK.cs.md](RUNBOOK.cs.md)

# c123-server operator runbook

For the operator on the laptop at the venue. Every situation has three parts: **what you see**, **what you do**, **how you know it worked**. Button and field names stay in English, as the admin page (dashboard) shows them.

Dashboard address: `http://localhost:27123` (from another device `http://<laptop IP>:27123`).

Contents: 1 Installation and start · 2 Where things are · 3 Event · 4 XML source · 5 Boards and tablets · 6 When something looks wrong · 7 Accepted risks · 8 Back to the legacy line · 9 Recording the day · 10 Not in this version.

---

## 1. Installation and start

**Installation.** Run the new line's installer (needs administrator rights): `c123-server-setup-2.0.0.exe` from a tagged release, or `c123-server-setup-2.0.0-preview.<commit>.exe` from `preview`. A later release has a higher number, never one starting with `0.`. The installer:
- stops a running server (including an old one) and uninstalls a possible old Windows service `c123server.exe`,
- installs into `Program Files\C123 Server`,
- opens incoming TCP 27123 in Windows Firewall,
- creates Start Menu shortcuts **C123 Server**, **C123 Server Dashboard** and **C123 Server README**.

The installer never changes the settings in `%APPDATA%\c123-server\`. **The old server's settings are not taken over**: the new line reads only `%APPDATA%\c123-server\onsite` (see 2 and 5).

**The installer does not install the scoreboard or the penalty tablet**; how they get to the venue is in 5. It puts this runbook, in both languages, into the `docs` folder of the installation, because the venue network has no internet.

**The `preview` release** on GitHub (`releases/tag/preview`) is the latest `main`, that is, the new line. It is not a way back to the legacy line (see 8).

**Windows may block the installer.** It is not signed: SmartScreen blocks it until you choose **More info**. This is expected.

**Installing over a running legacy server replaces it.** The installer stops the old server and takes its place; afterwards no legacy server is left on the laptop. The way back (8) therefore needs the legacy installer and the legacy clients on the laptop **before** the race day, as files.

**Which line is installed:** Windows Settings → Apps lists **C123 Server 2.0.0** (a release) or **C123 Server 2.0.0 preview** (a `preview` build) for the new line, **C123 Server 0.12.2** for the legacy line. The installer's file name carries the same number. The new line's `/api/discover` answers the same version number, but the legacy server 0.12.2 also answers 2.0.0 there, so the address does not tell the lines apart; Settings → Apps or the installer's file name does.

**Start.** Start Menu, **C123 Server**. No window opens; an icon appears in the notification area (tray).

| Icon colour | Text | Meaning |
|---|---|---|
| green | Connected to C123 | the TCP connection to Canoe123 is up |
| green | No C123 TCP source configured | started with `--no-discovery` and no `--host`: there is nothing to connect to and nothing is wrong |
| yellow | Disconnected from C123 | not connected to Canoe123: it is not running (also right after start, before it connects), or it runs and its UDP broadcast on port 27333 does not reach the laptop (6) |
| red | Server restarting | the server process crashed and the supervisor will start it again shortly (6) |

Icon menu (right click): **Open Dashboard**, **Quit**. Windows also shows notifications (connection, board disconnected, XML mismatch, server restart); after a restart "Connected to C123" may be announced again.

**How you know it worked:** the icon is green and on the dashboard the **Sources** card has the row `TCP (Canoe123)` with status `connected`.

**Venue network.** The timing line runs in an isolated network, not a public one, as Canoe123 itself already requires: the timing laptop, the boards and the tablets are its only members. The server has no setting for this.

**A second start** (for example a second double click on the shortcut) while the server runs does nothing: the new process logs `already running, exiting` and ends, and one supervisor, one server and one tray icon stay. The icon may appear twice for a moment. Two starts at the same moment with no server running were not tried.

**Not yet checked on the venue laptop** (Canoe123 was not licensed there): the tray's colour and the notifications on a Canoe123 connection, the XML mismatch banner (4), and the uninstall. The descriptions of these are the intended behaviour, not something seen on the laptop.

**Quit.** Right click the icon, **Quit**: the icon disappears and the server stops within 10 s. Quit right after start, before the first connection, may take up to 10 s to stop.

---

## 2. Where things are

Data directory: `%APPDATA%\c123-server\onsite` (paste this path, including `%APPDATA%`, into Explorer). It survives an update and an uninstall.

| File | What is in it |
|---|---|
| `event.json` | the current event (`eventId`, and the name entered by the operator if any) |
| `settings.json` | the saved XML source (**Sources**, 4) and, per event, the live address and key (**the key is in clear**) |
| `clients.json` | boards: labels, configuration, default and custom images (5); penalty tablets are not recorded |
| `checks-<eventId>.json` | checks and flags of one event |
| `writes-<eventId>.json` | penalty writes and their keys, one file per event |
| `seq.json` | message-order safeguard, do not delete |
| `onsite.log`, `onsite.log.1` | server log (also in the **Logs** card on the dashboard) |
| `supervisor.log`, `supervisor.log.1` | supervisor log: starts, crashes, restarts |
| `*.invalid-<number>` | a file that failed validation was set aside and the server started empty; the reason is in the log |

`<eventId>` is encoded in the file name (characters such as `:` become `%3A`); an ordinary UUID is unchanged.

**When asked after a report**: copy the `onsite` directory (or at least `onsite.log*`, `supervisor.log*`, `event.json`, `settings.json`) and say what you did and at what time. **`settings.json` holds the live key in clear: remove every `apiKey` value before you send or attach it, and never post it publicly as it is.**

---

## 3. Event

**What you see.** The **Event** card: **Name**, next to it `(xml)` or `(manual)` (where the name comes from), and **Event id**.

### New event

It is never created by itself. A change of the XML file, of the day or of the race does not start a new event.

**Before clicking, write down or copy the current Event id** (see "Going back" below).

**What you do.** Type a name into the *Name of the new event* field, **Start a new event**.
**How you know:** the message `New event started: <name>` with a new **Event id**; the **Event** card shows the new event. The server rebuilds its state from Canoe123; the checks and flags of the old event stay in its files, nothing is merged.

**Then, for live: enter the live address and the event's key.** A new event starts without a live entry; nothing goes to live until it has one. The address of the live service and the event's key come from whoever runs the live service: the holder of its master credential creates the live event and hands them out (see the [c123-live-mini runbook](https://github.com/OpenCanoeTiming/c123-live-mini/blob/main/docs/RUNBOOK.md)). On the **Live** card, type the *Address of the live service* and the *Key* of this event, **Save**, then tick **Send to live** (for a new file on the next race day, only after the race list is right, see "Next race day"). **How you know:** `Key` shows `set`, `State` goes to `connected` and `Pending resources` to 0; `rejected` means the key was refused or the address is wrong: correct it and **Save** again. After a restart the whole event is sent to live again, which can take minutes; do not restart again and do not enter the key again (see 6, Restart). Going back to an earlier event brings its own address and key back. Live needs the laptop to reach the public live service, which the venue network cannot provide: use a separate internet connection for the laptop; without one `State` stays `unreachable` and nothing else is affected.
A new timing file for the next race day needs a new live event and its key (see "Next race day" below): create them on the live service ahead, so that they are at hand when you start the new event.

### Next race day (new file)

One Canoe123 XML file is one live event, with its own key and token. When the timing opens a new file for the next race day, the operator starts a new event in the admin UI (**Start a new event**, see above) **before the timing opens the new file in Canoe123**: the server reads a changed file within 30 s. The first day keeps its results under the first event; live shows one calendar entry per file. Until the timing opens the new file, the new event shows the first day's races read again from the old file. They do not disappear when the server first reads the new file, and a **Re-baseline** does not remove them. They go at the first save in Canoe123 after that read. So: open the new file, wait until the new races are listed in **Scope** on the **Re-baseline** card, then **save once in Canoe123**. If the old races are still listed after a minute, save again. A race with a run still on the course goes at the first save after that run is closed. A new file read under the running event removes the first day's races the same way, from the next save, on live too. Tick **Send to live** only after the race list is right, or first-day races can stay on the second day's public page (#633). If you start the server on the next day with the same file, **Re-baseline** the whole event, so that athletes withdrawn while it was off disappear from live (#633). Several files feeding one event is not supported.


### Rename

**Edit** next to the name, type the name, **Save**. **Use the name from XML** restores the name from the XML. **How you know:** `Event name saved` and the name changes; `(manual)` / `(xml)` shows the source. The Event id does not change. An empty **Save** shows `Please enter an event name`; only **Use the name from XML** restores the XML name. Until the server has read any XML, `eventId` is shown instead of the name.

### Going back to an earlier event (started by mistake)

The admin page cannot do this; it is one command. You need the **Event id** of the earlier event:
1. Copied from the **Event** card before the mistake. This is the safer way.
2. Otherwise from the log. Starting a new event writes one line to `onsite.log`, shown on the **Logs** card: `new event id=<new id> name="<new name>" previous id=<earlier id> name="<earlier name>"`. The `previous id=` is the event to go back to. (If an event was started twice by mistake, follow the `previous` chain back to the one you want.)

PowerShell (replace `<eventId>`):

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:27123/api/admin/events `
  -ContentType 'application/json' -Body '{"name":"","eventId":"<eventId>"}'
```

The `curl` equivalent (for `curl.exe` on Windows use the quoting `"{\"name\":\"\",\"eventId\":\"<eventId>\"}"`):

```bash
curl -X POST http://localhost:27123/api/admin/events -H 'Content-Type: application/json' \
  -d '{"name":"","eventId":"<eventId>"}'
```

**How you know:** a `201` response with `event.eventId` equal to the one you gave; after refreshing the dashboard, **Event id** shows it and the checks, flags and writes of that event are back. The error `400 validation-failed`, `is the event that is already current` means you are already in it. A mistyped id also answers `201` and opens an **empty** event; if the checks are not back, repeat the command with the right id. Windows PowerShell 5.1 (the default on the laptop) shows the error only as `(400) Bad Request` without the text, and `Invoke-RestMethod` prints the `event` object, not `201`; PowerShell 7 or `curl` shows the error text and code.

Known limit: **the name entered by the operator does not come back**. After going back the name is the one from the XML (or `eventId` until the XML is read); enter it again with **Edit**.

---

## 4. XML source

**What you see.** The **Sources** card: a table `TCP (Canoe123)`, `XML snapshot`, `Live` with a status (`connected`, `reconnecting`, `unreachable`, `retrying`, `rejected`, `not configured`) and below it the XML source block: `Current path: <path> (<source>)`.

**Three modes** (on Windows; elsewhere only the manual path exists):

| Mode | Reads | When |
|---|---|---|
| **Auto - offline copy (recommended)** | Canoe123's automatic offline copy, else the main file | **use this at a race** |
| **Auto - main event file** | the main file of the event Canoe123 has open | when the offline copy is missing |
| **Manual path** | the path you enter (**Set Path**) | when the automatic mode finds nothing |

On the venue laptop (Canoe123 installed, not licensed) the automatic mode found both of Canoe123's paths and picked the offline copy. The path in use is the `Current path:` line, with `(autodetect)` after it in an automatic mode.

Each mode shows its path and a `(not found)` / `(not configured)` mark; a green path exists. The automatic mode searches again every 30 s. A mode change is saved and **does not start a new event**.

**What you do to change it.** Choose a mode; for **Manual path** type the path and **Set Path**. **How you know:** `Current path:` shows the new path and `XML snapshot` is `connected`. A path to a nonexistent file is accepted and `XML snapshot` shows `unreachable`; the red error under the block is only for an empty path.

Note: an automatic mode that finds nothing keeps the previous file and reports it as automatic.

**Several races of a day in one Canoe123 file.** When one file holds several races of a day as sub-classes (for example `K1M-HO` and `K1M-ST`), give each sub-class its own class name in Canoe123, and pin a board with the full sub-class code (`?category=K1M-HO`). The system shows each sub-class as a separate class with its own runs and results; the live site lists them as separate classes, not grouped under `K1M`. If two sub-classes share one class name, the tablet's race list and the board title cannot tell them apart.

### XML mismatch banner

**What you see.** A yellow banner at the top with the server's text: the XML file the server reads does not belong to the race running in Canoe123 (the schedule from TCP and from XML differ for longer than 10 s). The notification **C123 Server — XML** says the same. The server does nothing about it, it only warns.

**What you do.**
- In automatic mode: **Re-detect XML** (starts the search at once).
- In manual mode: in the XML source block correct the path to the file of the current race (**Set Path**).
- Then check that Canoe123 really saves into that file.

**How you know:** the banner disappears (within a few seconds), notification `XML mismatch resolved`.

Known limit: after switching to an unreadable file the banner stays until the right one is loaded; the fix is to set the right path.

---

## 5. Boards and tablets

**How the clients get to the venue.** The installer does not install them. Each client release carries a ready zip of static files: `c123-scoreboard-vX.Y.Z.zip` on the [scoreboard releases](https://github.com/OpenCanoeTiming/c123-scoreboard/releases), `c123-penalty-check-vX.Y.Z.zip` on the [penalty-check releases](https://github.com/OpenCanoeTiming/c123-penalty-check/releases). This server (2.x) needs scoreboard 4.x and penalty-check 2.x. Before the race day, on a computer with internet: download the zip, unpack it, serve the folder with any static web server on the venue network, and open its address on the board or the tablet with `?server=<laptop>:27123` added (the laptop runs C123 Server). Without `?server=` a client searches only the subnet of the address its page was opened from, so a page opened by a host name, or a server in another subnet, needs it. The venue network has no internet, so this cannot be done at the venue.

At the **first** start of the new line the board configurations and images are empty: the old `settings.json` is not taken over. They are entered once and saved in `clients.json`.

**What you see.** The **Clients** card: `N online`, `N total` and tiles: label (or `(unnamed)`), `Online`/`Offline`, IP (or ID), and Layout, Rows, Title where set. A board appears when it connects. **Penalty tablets are not listed here**: a tablet never shows on this card, so do not take its absence for an offline tablet; check it on the tablet itself (below).

**Client settings.** **Edit** on the tile: **Label** (e.g. "Finish"), **Client ID** (empty = by IP), **Layout Type** (auto / Vertical / LED Wall), **Rows**, **Custom Title**, four options (**Scroll to finished competitor**, **Browse results after highlight**, **Show club**, **Show nation**), **Assets** (Logo, Partner logo, Footer banner: image, **Clear** = nothing on this board, **Use default** = the server-wide setting). **Save Configuration**. **How you know:** `Config saved and pushed to N session(s)`; the board reconfigures. **Delete** removes the client.

**Default images** for all boards: the **Default assets** card (Logo max 200×80, Partner logo max 300×80, Footer banner max 1920×200). Drag an image in, paste it (Ctrl+V on the focused area) or click; the upload is saved at once. A place that is not set shows the neutral default graphic. **Clear** leaves the place empty on the boards: use it when you have no logo for that place. **Use default** brings the default graphic back. A client's own image, or its own **Clear**, takes precedence.

Recommendation: **upload images as files**. An address (**Load**) is checked only in the browser and a foreign server must allow CORS; a wrong address is not checked on the server.

On **LED Wall**, **Rows** (3 to 20) is the number of result rows the layout is scaled to; the board scales itself from its measured height, so any allowed number fits.

**Refresh.** On the tile (online client only) **Refresh** reloads one board; **Refresh all** (card header) reloads all. **How you know:** the board reloads for a moment and returns (the board stays `Online`).

A board without `?server=` in its address searches only the subnet of the address its page was opened from; a page opened by a host name searches nothing (`localhost` searches only the machine itself). If the server is in that subnet but not yet running, the board looks again by itself, with pauses growing from 5 s to at most a minute; nobody has to reload it, and a reload (F5 on the device) or `?server=` only speeds it up. If the page was opened by a host name, or the server is in another subnet, the board never finds it by searching: add `?server=` to its address.

Penalty tablet: if it keeps showing `connecting`, check the server address and that the laptop is running (green icon), then reload the page. A saved address is corrected in the tablet's Settings (Server tab, then Save & Reconnect); once one is saved, `?server=` in the page address is ignored. A "send again" that does nothing, or a flag that returns as the earlier one after a failed send: reload the tablet.

---

## 6. When something looks wrong: re-baseline, restart or reload

Always from the lightest.

| Symptom | What |
|---|---|
| one race has an old or stuck result that Canoe123 has already corrected | **re-baseline** the same race |
| after a correction in Canoe123 several races or the whole event look odd | **re-baseline** the whole event |
| a board shows something different from the others, or does not respond | **reload** the board |
| the dashboard does not offer a new race in the **Scope** choice | wait up to 20 s: the list reloads by itself (a list that is open is redrawn later); or scope **The whole event** |
| the server does not respond (a red line at the top of the admin page says "Server does not answer, data from HH:MM:SS", in the time of the computer the page is open on; the values under it stay as they were, and reloading the page fails), or the icon is red for more than a minute | **restart** |
| Canoe123 runs but the icon stays yellow | check that both computers are on the same network and that Windows Firewall lets UDP 27333 in for `node.exe`; or quit the server and start it from a command prompt with the Canoe123 address: `"C:\Program Files\C123 Server\runtime\node.exe" "C:\Program Files\C123 Server\app\dist\cli.js" --host <Canoe123 IP>` |

### Re-baseline

**What you do.** The **Re-baseline** card: in **Scope** choose **The whole event** or a particular race (`Class: name (phaseId)`), **Re-baseline**. It discards the held results from TCP and XML for that scope and rebuilds them from the current XML file. **Kept:** names, order, checks, flags and pending writes. It is safe to repeat.

**How you know:** `Re-baseline done for ...` with the lines `Snapshot file written at`, `Snapshot read at`, `Attempts in scope`. If `Snapshot file written at` is **older** than the correction in Canoe123, save again in Canoe123 and run it once more.

Failure: `The XML snapshot is not available, nothing was changed` and `Reason`: `not-configured` (set the source, 4), `unreadable` (the file cannot be read), `invalid` (the file is half-written or damaged; try again in a moment). Nothing changed.

### Restart

After a crash the supervisor does it itself: after 1, 2, 5, 10 s and then every 30 s, never giving up; the icon is red meanwhile and after `listening` returns it is yellow/green again. The state of checks, flags, writes, the event and the message order stays. The reasons are in `supervisor.log`.

**By hand:** right click the icon, **Quit**, wait until the icon disappears (up to 10 s), then Start Menu, **C123 Server**. **How you know:** the icon is green and `Sources` shows `connected`.

**Live after a restart.** The server sends the whole event to live again; this can take minutes. A falling `Pending resources` on the **Live** card means it works. Do not restart again and do not enter the key again.

If after a hard kill (Task Manager) the start reports port 27123 in use: end the leftover `node.exe` in the installation directory (Task Manager, `runtime\node.exe`) or restart the laptop.

### Reload a client

From the dashboard **Refresh** (5). On the device: F5 in the browser. **How you know:** the board shows the current race again.

### What to look for in the log

The **Logs** card (and `onsite.log`): `tcp connected/disconnected`, `xml connected/reconnecting`, `xml torn read (N so far)` (the file was read during a write, it is counted, do nothing), `xml read abandoned after retries`, `xml mismatch started/ended`, `tcp source connected to <host>:<port>`, `tcp source disconnected from <host>:<port> (<reason>)` followed by `tcp source reconnect in <n>ms` (the connection to Canoe123 failed and is retried by itself), `discovery found C123 at <host>` / `discovery lost <host>, searching again`. `supervisor.log` also carries the tray's own failures (`tray ...`, `notification failed: ...`); they do not affect timing. The **Diagnostics** card shows what the server did not understand (`No diagnostics.` is fine).

---

## 7. Accepted risks and their remedy

Each line: **a known limit, how to recover.** Nothing is added as a new rule.

- **Power loss on the laptop.** A disk write confirmed just before the loss may go back one step; it is never left half-written (DERIVATIONS §10, item 34; verification on the laptop is in #198). **Run on a charged battery.** After a loss: start the server, **Re-baseline** the whole event, check the latest checks and penalty writes.
- **Run order (`run`) after a restart.** It is not stored, the server derives it again from Canoe123 (item 25). A repeated run (re-run) may show run `1` after a restart. Do not restart in the middle of a re-run.
- **A set-aside `*.invalid-<number>` file.** A store file that failed validation is set aside and the server starts empty (item 33). The server sends nothing to clients. The checks and flags from that file are gone and pending penalty writes are resolved by hand (in Canoe123); keep the file for the report.
- **Doubled penalty correction.** With a lost key a correction may be sent a second time (item 44 (a)). Check the penalty in Canoe123 and correct by hand.
- **Event name after going back** and **the race list in Scope**: see 3 and 6.
- **Supervisor and wrong parameters.** The installed shortcut passes none. An unknown parameter ends with a message in the console and nothing starts. A bad value (for example a port that is not a number) makes the server process restart, with the reason in `supervisor.log`, after 30 s again and again. Start again without them.
- **An orphaned process holds the port** after a hard kill: see 6, Restart.
- **A penalty write still pending on a tablet when a new event starts** is dropped without a message. Start the new event before the race, not during a run; if it happened, **reload** the tablet and check the penalty in Canoe123.
- **A penalty correction that stays pending** is listed only on the tablet that sent it; other tablets show the cell as pending until reloaded. Check it in Canoe123.
- **A live update refused with a 400** (a replace sent after a re-baseline) no longer carries the Attempt changes it had absorbed; live may miss them. **Re-baseline** the same scope.
- **A title typed by hand into a board's address** (`?customTitle=`) disappears at the next configuration push that carries other settings (a client with a record, or **Save** in the client dialog). A push that carries only the three images, which every board gets when it connects, leaves it alone. Set the title in **Custom Title** on the client's tile (5).
- **A lost or unreadable `clients.json`, or a new data directory,** sets the images kept in the boards back to the default graphics when they connect. Enter the default images and the clients' own images again (5).
- **A long Canoe123 outage fills the log.** It writes three lines per connection attempt and the 512 KB file rotates in about a day; `onsite.log.1` keeps only the one before. After a long outage copy the logs before they rotate (2).

The other notes from the milestone `Hardening (after Jarní slalom)` do not concern the operator.

---

## 8. Back to the legacy line

A checklist for when the new line fails during the race and the maintainer decides to go back. The time it takes is measured by the maintainer in #401 and written in here then; until it is, this text claims no number.

**Preconditions, before the race day** (the new install leaves no legacy server on the laptop, see 1):
- [ ] The legacy installer is on the laptop as a file: `c123-server-setup-0.12.2.exe` of release `v0.12.2` (`releases/tag/v0.12.2`), 23,909,461 bytes. Not `c123-server-setup-2.0.0.exe` nor `c123-server-setup-2.0.0-preview.<commit>.exe`, which are the new line.
- [ ] The legacy clients (scoreboard and penalty tablet) are on the laptop too.
- [ ] Where these files lie: the folder the maintainer chose (#401). Write it here when it is chosen.

**Steps, in this order**
1. Write down which penalties were sent in the last minutes and the **Event id** (3). Checks and flags of the new line are not carried to legacy.
2. Right click the tray icon, **Quit**; wait until the icon disappears (up to 10 s).
3. Run `c123-server-setup-0.12.2.exe` (administrator rights). It replaces the new line.
4. **How you know:** Settings → Apps lists **C123 Server 0.12.2**.
5. Start the legacy server and the legacy clients as the legacy documents say, and open the boards and the penalty tablet on them.
   **Ignore the new-version banner of the legacy admin page.** After a fallback it offers the new line (2.0.0) again; do not install it during the race. The banner is switched off with `"updateCheck": false` in the legacy `settings.json`; set it before starting the legacy server, which reads the file only at start.
6. **How you know it worked:** the boards show the current race and results from the same Canoe123.
7. Check in Canoe123 the penalties written in the last minutes before the switch.

**What is lost by the switch.** The checks and flags of the new line stay in `%APPDATA%\c123-server\onsite` and the legacy line does not read them; pending penalty writes stay there too. The live event of the new line gets no more data, and legacy 0.12.x cannot send to live-mini 1.x: live results return only with a live service of the previous line (v0.13.0). Where legacy live runs on race day, and that it receives data, is written in by the maintainer (#401); until then it is not stated here.

The new data directory stays; the legacy line does not read it and changes nothing in it.

---

## 9. Recording the day

The recorder runs beside the new line on the same laptop: it holds its own connection to Canoe123, and both read the same XML file. It is in `c123-protocol-docs` (a private repository, maintainers only; other venues skip this section; its `tools` directory; run `npm ci` there once, the tool needs `ws`). From `c123-protocol-docs/`:

```bash
node tools/recorder.js <canoe123-host> --name "<event>" --xml-path "<path to the event .xml>"
```

- `<canoe123-host>`: the IP of the computer running Canoe123 (`127.0.0.1` when the recorder runs on that computer).
- `--name`: the event name; it becomes part of the directory name.
- `--xml-path`: the XML file Canoe123 writes, the same file the server reads (the `Current path:` line in 4). Without it no XML snapshots are recorded.
- Output: `recordings/{date}-{name}/` next to `tools/`: `manifest.json` and one `NNN-*.jsonl` file per 30 minutes.

**How you know it records:** the recorder's own dashboard lists each source with a message counter. `TCP:27333` must read `connected` and its counter must grow; the XML line must show snapshots after the XML file changes. `manifest.json` is updated as chunks close, and the first chunk file grows while the race runs. To pause or stop, press `[Q]`: it closes the chunk and writes the manifest.

---

## 10. Not in this version

- **New-version notice (update banner)**: there is none in this version. Look at the [Releases page](https://github.com/OpenCanoeTiming/c123-server/releases/latest) before an event.
- **Going back to an earlier event on the admin page**: only the command from 3.
- **Log over WebSocket**: the **Logs** card refreshes by reading every few seconds.
