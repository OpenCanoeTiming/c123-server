# Client configuration (remote scoreboard management)

The operator sets display parameters for each scoreboard from the admin page; the server pushes them to the scoreboard over WebSocket. All of this is **operator-only, outside the contract (R-26, R-29)**: the contract ([`docs/arch/CONTRACTS.md`](arch/CONTRACTS.md) section 7) carries the data a scoreboard shows on `/ws` and REST, and nothing on this page. A scoreboard works without any of it. Rulings: [`docs/arch/RULINGS.md`](arch/RULINGS.md) R-26 (client configuration), R-30 (default assets), R-40 (an image can be shown, empty or the default graphic); the reasoning is [`docs/arch/ARCHITECTURE.md`](arch/ARCHITECTURE.md) section 8. The other operator routes are in [REST-API.md](REST-API.md).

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
| `assets` | object | `logoUrl`, `partnerLogoUrl`, `footerImageUrl` | Images, see [Default assets](#default-assets): an `http(s)` URL or a `data:image/...` URI is an image, `"none"` shows nothing in that place, `null` is the default graphic (in a request: back to not set) |
| `clientId` | string | non-empty | The key the client should use (see above) |
| `label` | string | non-empty | Operator's name for the client; server-managed, set by its own route |

Only parameters that are set are pushed; an unset one means "use the client's own default". `lastSeen` is recorded by the server and never pushed. A client's own asset, `"none"` included, wins over the default asset of the same key. `assets` is the exception to "only parameters that are set": it is always pushed with all three keys.

## WebSocket `/ws/client`

Messages are `{ "type", "timestamp", "data" }`.

**ConfigPush** (server to client), sent when the client connects (also a client without a record) and whenever the operator changes its record or the default assets. `data` holds the set parameters above, except `lastSeen`, and `assets` with all three keys already merged with the defaults: an image, `"none"` or `null`.

```json
{
  "type": "ConfigPush",
  "timestamp": "2026-12-03T10:30:00.000Z",
  "data": { "type": "ledwall", "displayRows": 8, "label": "TV in Hall A", "assets": { "logoUrl": "https://example.com/logo.png", "partnerLogoUrl": "none", "footerImageUrl": null } }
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

Each of the three images (`logoUrl`, `partnerLogoUrl`, `footerImageUrl`), server-wide and per client, is in one of three states:

- **not set**: the board shows its default graphic (per client: the server-wide setting applies);
- **`"none"`**: nothing is shown in that place, for an organiser who has no image for it;
- **an image**: an `http(s)` URL or a `data:image/...` URI.

`GET /api/config/assets` returns `{ "assets": { "logoUrl": ..., "partnerLogoUrl": ..., "footerImageUrl": ... } }`, each as `"none"`, the image, or `null` for not set. `PUT /api/config/assets` takes any of the three keys (an image or `"none"`; `null` returns the key to not set) and answers `{ "success": true, "assets": { ... } }`. `DELETE /api/config/assets/:key` returns one key to not set. `PUT /api/clients/:ip/config` accepts the same values in its `assets`. Every connected client gets a ConfigPush with its new effective assets. On the admin page, **Clear** sets `none` and **Use default** returns the key to not set; a key that is not set previews the default graphic.

## Persistence

Records and default assets are one file, `clients.json`, in the data directory (see [DEPLOYMENT.md](DEPLOYMENT.md#the-data-directory)), written atomically whenever a record changes: `{ "version": 1, "clients": { "<key>": { ... } }, "defaultAssets": { ... } }`. An asset is stored as the literal `"none"`, an image or absent, and a file written before `none` existed stays valid. ClientState is not stored. A file that cannot be read is set aside under a new name and the server starts with no records.
