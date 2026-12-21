# REST API

**What a client reads is the contract.** The hydration routes, the write routes (penalties, checks, flags), `/ws`, the error envelope and `asOfSeq` are specified in [`docs/arch/CONTRACTS.md`](arch/CONTRACTS.md) section 7 and nowhere else; this page does not repeat them.

This page covers what is **outside the contract**: routes for the operator and the admin page. Each is **operator-only, outside the contract (R-26, R-29)**; no client may depend on one, and the contract never changes because of them. Rulings: [`docs/arch/RULINGS.md`](arch/RULINGS.md) R-26 (client configuration), R-30 (the admin page).

All routes are on port 27123, carry no authentication (the venue LAN is trusted), answer JSON, and send `Access-Control-Allow-Origin: *`. These routes report errors as `{ "error": "<text>" }` (not the contract's envelope), except the admin routes (Event, XML mismatch), which use the contract's envelope.

| Route | What | Section |
|-------|------|---------|
| `GET /api/discover` | Is there a server here | [Discovery](#discovery) |
| `GET /api/logs` | Last lines of the on-site log | [Log](#log) |
| `GET /api/clients`, `PUT /api/clients/:ip/config`, `PUT /api/clients/:ip/label`, `DELETE /api/clients/:ip`, `POST /api/clients/:ip/refresh` | Scoreboard client records | [Client configuration](CLIENT-CONFIG.md#rest-routes) |
| `POST /api/broadcast/refresh` | Force every client to reload | [Client configuration](CLIENT-CONFIG.md#rest-routes) |
| `GET /api/config/assets`, `PUT /api/config/assets`, `DELETE /api/config/assets/:key` | Default logo and banner images | [Client configuration](CLIENT-CONFIG.md#default-assets) |
| `GET /api/config/xml`, `POST /api/config/xml` | The XML source | [XML source](#xml-source) |
| `GET /api/admin/events/current`, `PATCH /api/admin/events/current`, `POST /api/admin/events` | Name, rename, start an event | [Event](#event) |
| `GET /api/admin/xml-mismatch` | XML file of another event than Canoe123 runs | [XML mismatch](#xml-mismatch) |
| `/ws/client` | ConfigPush, ClientState, ForceRefresh | [CLIENT-CONFIG.md](CLIENT-CONFIG.md#websocket-wsclient) |

`GET /health` answers `{ "status": "ok" }`.

## Discovery

`GET /api/discover` returns `{ "service": "c123-server", "version": "2.0.0", "port": 27123, "eventName": "<name>" | null }`; `eventName` is the event id when the event has no name. `version` is the server's version from `package.json`; the installer's file name and its Windows entry carry the same number. [`discovery-client.ts`](discovery-client.ts) is an example client that scans the local network for it.

## Log

`GET /api/logs?limit=<n>` returns `{ "lines": [ ... ] }`: the last `n` lines of `onsite.log`, oldest first (default 100, at most 500). The admin page polls it.

## XML source

`GET /api/config/xml`:

```json
{
  "path": "C:\\Canoe123\\Event.xml",
  "source": "autodetect",
  "mode": "auto-offline",
  "availablePaths": { "main": { "path": "...", "exists": true }, "offline": { "path": "...", "exists": true } },
  "isWindows": true
}
```

`path` is `null` and `source` is `null` while none is set; `source` is `autodetect` or `manual`. `mode` is `auto-main`, `auto-offline` or `manual` (`manual` while nothing is set).

`POST /api/config/xml` takes `{ "mode": "auto-main" | "auto-offline" }`, `{ "mode": "manual", "path": "<file>" }`, or `{ "path": "<file>" }` (the same as manual). It answers `{ "success": true, ...<the GET body> }`. Refusals are 400: an unknown mode, `manual` without a path, an automatic mode off Windows. The setting is saved in `settings.json` of the data directory; the `--xml` flag wins over it for one run.

## Event

`GET /api/admin/events/current` returns `{ "event": <Event>, "nameFrom": "manual" | "xml" | null }`: the Event as the contract serves it, and where its name comes from (`null` before any snapshot title). 404 `event-not-found` when no event is configured.

`PATCH /api/admin/events/current` with `{ "name": "<text>" | null }` renames the current event and answers `{ "event": <Event> }`. Clients see it as `event.changed` with the same `eventId` (R-25). `null` returns to the name from the XML.

`POST /api/admin/events` with `{ "name": "<text>", "eventId"?: "<id>" }` starts a new event (a new `eventId` is minted unless one is given that was current before) and answers 201 `{ "event": <Event> }`. This is the one deliberate action that changes the event; going back to an earlier event is a runbook step.

## XML mismatch

`GET /api/admin/xml-mismatch` returns `{ "detected": false }`, or `{ "detected": true, "detectedAt": "<ISO time>", "unmatchedRaceIds": [ ... ], "message": "<text>" }` while the races Canoe123 sends differ from those in the XML file for longer than 10 seconds. The server only reports it; nothing it serves to clients changes.
