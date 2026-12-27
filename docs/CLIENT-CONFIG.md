# Client configuration (remote scoreboard management)

The operator sets display parameters for each scoreboard from the admin page; the server pushes them to the scoreboard over WebSocket. All of this is **operator-only, outside the contract (R-26, R-29)**: the contract ([`docs/arch/CONTRACTS.md`](arch/CONTRACTS.md) section 7) carries the data a scoreboard shows on `/ws` and REST, and nothing on this page. A scoreboard works without any of it. Rulings: [`docs/arch/RULINGS.md`](arch/RULINGS.md) R-26 (client configuration), R-30 (default assets); the reasoning is [`docs/arch/ARCHITECTURE.md`](arch/ARCHITECTURE.md) section 8. The other operator routes are in [REST-API.md](REST-API.md).

A client keeps two connections to port 27123: `/ws` for the contract's data, and `/ws/client` for what is on this page.

## Identification

A record is keyed by the `clientId` the client connects with, else by its IP address.

1. **Explicit client id** (recommended; several scoreboards on one machine stay apart): connect to `ws://<server>:27123/ws/client?clientId=main-display`.
2. **IP address** (fallback): the socket's remote address. `::1` counts as `127.0.0.1` and `::ffff:a.b.c.d` as `a.b.c.d`. All clients behind one IP share a record.

Setting a new `clientId` on a record moves the record, and its connected sessions, to the new key. The server then sends it in ConfigPush; the client stores it and uses it on its next connection.

## Parameters

| Parameter | Type | Values | Description |
|-----------|------|--------|-------------|
| `type` | string | `vertical`, `ledwall` | Layout mode |
| `displayRows` | number | 3-20 | Rows for LED wall scaling |
| `customTitle` | string | any | Title override |
| `raceFilter` | string[] | phase ids | Only show these |
| `showOnCourse` | boolean | | Show athletes on course |
| `showResults` | boolean | | Show results |
| `scrollToFinished` | boolean | | Scroll to the finished athlete |
| `browseAfterHighlight` | boolean | | Browse results after the highlight |
| `showClub` | boolean | | Show the club column (a board that does not know it ignores it; unset: not pushed) |
| `showNation` | boolean | | Show the nation column (as `showClub`) |
| `assets` | object | `logoUrl`, `partnerLogoUrl`, `footerImageUrl` | Images: an `http(s)` URL or a `data:image/...` URI; `null` clears one |
| `clientId` | string | non-empty | The key the client should use (see above) |
| `label` | string | non-empty | Operator's name for the client; server-managed, set by its own route |

Only parameters that are set are pushed; an unset one means "use the client's own default". `lastSeen` is recorded by the server and never pushed. A client's own asset wins over the default asset of the same key.

## WebSocket `/ws/client`

Messages are `{ "type", "timestamp", "data" }`.

**ConfigPush** (server to client), sent when the client connects (if it has a record or there are default assets) and whenever the operator changes its record or the default assets. `data` holds the set parameters above, except `lastSeen`, with `assets` already merged with the defaults. An asset the operator just cleared arrives as `null`.

```json
{
  "type": "ConfigPush",
  "timestamp": "2026-12-03T10:30:00.000Z",
  "data": { "type": "ledwall", "displayRows": 8, "label": "TV in Hall A", "assets": { "logoUrl": "https://example.com/logo.png" } }
}
```

**ClientState** (client to server), optional, the client's report of what it is showing. The server keeps the last one in memory and shows it on the admin page.

```json
{
  "type": "ClientState",
  "timestamp": "2026-12-03T10:30:01.000Z",
  "data": { "current": { "type": "ledwall", "displayRows": 8 }, "version": "3.0.0", "capabilities": ["configPush", "forceRefresh"] }
}
```

`current` is required; `version` and `capabilities` are optional.

**ForceRefresh** (server to client), sent by the refresh routes below; the client reloads. `data` is `{ "reason": "<text>" }` or `{}`.

## REST routes

Errors are `{ "error": "<text>" }`, except `403`, `413` and an invalid JSON body (`400`), which use the contract's error envelope. A page from another origin is refused with `403 forbidden` on these routes (see [REST-API.md](REST-API.md)). A body over 1 MB is refused, except the two that carry images (`PUT /api/config/assets` and `PUT /api/clients/:ip/config`), which take 50 MB.

| Route | Body | Answer |
|-------|------|--------|
| `GET /api/clients` | | `{ "clients": [ ... ] }`, online first, then by key. Each: `ip` and `configKey` (the key), `hasExplicitId`, `label`, `online`, `sessionId`, `sessionCount`, `ipAddress` (of the first online session), `serverConfig` (the record's parameters, or `null`), `clientState`, `lastSeen` |
| `PUT /api/clients/:ip/config` | parameters above (`:ip` is the key) | `{ "success": true, "ip": <key>, "config": <record>, "pushedToSessions": <n> }`; 400 for a value outside its range |
| `PUT /api/clients/:ip/label` | `{ "label": "<text>" }` | `{ "success": true, "ip", "label" }` |
| `DELETE /api/clients/:ip` | | `{ "success": true, "ip", "message" }`; 404 without a record |
| `POST /api/clients/:ip/refresh` | `{ "reason"?: "<text>" }` | `{ "success": true, "ip", "sessionsRefreshed": <n>, "reason" }`; 404 without an online session |
| `POST /api/broadcast/refresh` | `{ "reason"?: "<text>" }` | `{ "success": true, "clientsNotified": <n>, "reason" }` |

### Default assets

`GET /api/config/assets` returns `{ "assets": { "logoUrl": ..., "partnerLogoUrl": ..., "footerImageUrl": ... } }`, a missing one as `null`. `PUT /api/config/assets` takes any of the three keys (a value as above, `null` clears) and answers `{ "success": true, "assets": { ... } }`. `DELETE /api/config/assets/:key` clears one key (`logoUrl`, `partnerLogoUrl` or `footerImageUrl`). Every connected client gets a ConfigPush with its new effective assets.

## Persistence

Records and default assets are one file, `clients.json`, in the data directory (see [DEPLOYMENT.md](DEPLOYMENT.md#the-data-directory)), written atomically whenever a record changes: `{ "version": 1, "clients": { "<key>": { ... } }, "defaultAssets": { ... } }`. ClientState is not stored. A file that cannot be read is set aside under a new name and the server starts with no records.
