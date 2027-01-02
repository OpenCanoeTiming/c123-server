# Maintainer rulings

The decisions the maintainer made on the contract, one row each, stated as the rule that now holds, with where it is applied.
The full former decision log (defaults, contract rounds and process records) is in git under the tag `contract-archive-2026-11`.

A row is cited by its id, R-n.

## Principles

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-1 | 2026-11-12 | "Canoe123's results are the truth; the printed results come from there." Where the contract assembles or numbers what a result list prints (a rank, an order, which entries a list shows), it follows what Canoe123 prints, and a difference is a defect of the assembly. | `README.md`, ground rules; CONTRACTS §5 |
| R-2 | 2026-11-12 | "The bib is the key of a run's data; the competitor's identity under a bib may change." Times, penalties and the fact that penalties were checked are recorded against the bib, and a different competitor later under a bib is no error. | `README.md`, ground rules; CONTRACTS §2.6, §4 INV-4 |
| R-32 | 2026-12-07 | One timing XML file is one live event, with its own `eventId`, live event and token. A new file for the next race day is a new event, started by the operator ("start a new event"); the first file's results stay under the first event. Nothing is built for several files in one event (c123-live-mini#278). | ARCHITECTURE §6.E; CONTRACTS §2.2; c123-server#515; c123-live-mini#268 |

## Retraction, removal, re-baseline

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-3 | 2026-11-06 | A classification table emptied after it had rows keeps the last built Standing, never an empty one; its `asOf` shows its age. | CONTRACTS §5, §8.3, §8.6; DERIVATIONS §4.10 |
| R-4 | 2026-11-11 | An absent XML row retracts, as on TCP, under the content-age guard. A wholly empty XML table retracts nothing and raises a diagnostic. | ADR-015 Revision 5; CONTRACTS §4 INV-7; DERIVATIONS §0.3, §4.12 |
| R-5 | 2026-11-12 | `xml-table-emptied` and a store file set aside at load reach the admin log only, with no wire diagnostic: the Canoe123 operator watches the admin UI. | CONTRACTS §2.10; DERIVATIONS §10 items 26 and 33 |
| R-6 | 2026-11-12 | "A competitor removed upstream (deleted, moved or re-bibbed) has their Attempt REMOVED", when an admitted XML snapshot no longer carries it under the content-age guard. A moved competitor appears as a new Attempt in the other Phase. | ADR-015 Revision 6; CONTRACTS §2.6, §4 INV-7, §7.2 (`attempt.deleted` on site), §8.3 (`DELETE` to live); DERIVATIONS §4.12, §10 item 38 |
| R-7 | 2026-11-12 | "The data belongs to the bib." An Attempt is removed only when its bib leaves the race; a re-bib or swap that leaves the bib in the race keeps the Attempt and re-points its `entry`. Checks and flags stay keyed by the Attempt (Phase and bib) and are served whenever it exists, whoever the competitor is. | ADR-015 Revision 7; CONTRACTS §2.6, §2.10, §4 INV-7; DERIVATIONS §10 item 38 |
| R-8 | 2026-11-16 | A race that leaves Canoe123's schedule has its Phase removed, only from an admitted XML snapshot under the content-age guard. An empty table is not a removal. | ADR-015 Revision 9; CONTRACTS §2.4, §4 INV-7, §7.2 (`phase.deleted` on site), §8.3 (`DELETE` to live), §8.4 (`phase.deleted` on the public stream); DERIVATIONS §4.12, §10 item 54 |

## Re-runs and restarts

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-9 | 2026-11-06 | The leave constant `onCourseLeaveAfterSeconds` is 4 s. | DERIVATIONS §4.1; ADR-017 Revision 5 |
| R-10 | 2026-11-10 | A server restart during a re-run is an accepted risk: the server stores nothing extra, and the operator resolves mismatched checks and pending corrections by hand. | DERIVATIONS §10 item 25 |
| R-11 | 2026-11-11 | There is no manual "mark as re-run" admin action. The two shapes the stream cannot decide (a re-run whose start and finish both fall inside a TCP outage; a mid-run mark followed by a start change) are accepted risks, resolved by the operator by hand. | DERIVATIONS §4.11, §10 item 23 |
| R-12 | 2026-11-12 | The accepted restart risk (R-10) covers on site only: "Live must never show `run` decreasing." | CONTRACTS §8.3; DERIVATIONS §10 item 25 |

## Writes

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-13 | 2026-11-11 | A pending write whose result was deleted resolves `mismatched`, to be revisited with the penalty-check operators in M4 (c123-penalty-check#169). | CONTRACTS §4 INV-2 rule 4 |
| R-38 | 2026-12-06 | The judges' tablet can again cancel a penalty entered by mistake, which is not the same as setting the gate to 0; now, not after the Jarní slalom (2026-12-07). It does what the legacy line did: the one penalty write with `value: null`, sent to Canoe123 as the correction command with an empty value, on the Attempts a correction may target. | CONTRACTS §7.3; DERIVATIONS §11.18; CLIENT-OBLIGATIONS c123-penalty-check; c123-server#511, #521; c123-penalty-check#194 |

## Durability

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-14 | 2026-11-11 | A corrupt store file must not stop the server from starting. | CONTRACTS §2.10; DERIVATIONS §10 item 33 |
| R-15 | 2026-11-12 | Power loss on the venue laptop may roll back the last acknowledged check or flag: accepted. The venue documentation tells the operator to run the laptop on a charged battery. | CONTRACTS §2.10; DERIVATIONS §10 item 34 |
| R-16 | 2026-11-14 | The residual of the `seq` floor (a second set-aside with the clock set back below an earlier recovery's floor regresses `seq` once) is accepted as a residual risk, with no further narrowing. | CONTRACTS §1.6; DERIVATIONS §10 item 33 |

## Classes, formats, pairing

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-17 | 2026-11-11 | An attribute sub-class such as `K1M-HO` or `K1M-ST` is a separate class until one race = one XML is solved in the live ingest (M5, c123-live-mini#268); such classes were a workaround for several races of a day in one XML, and more such tricks are to be expected. | DERIVATIONS §2.1, §10 item 5 |
| R-18 | 2026-11-11 | A second run is paired with its first by `ClassId` and the `DisId` map, as upstream does. The `RaceId` is never parsed for pairing. | CONTRACTS §2.4, "Pairing"; DERIVATIONS §2.1 |
| R-19 | 2026-11-12 | "NHT combination: there is none." `NHT1` and `NHT2` are single runs, `pair: null`. | CONTRACTS §2.4; ADR-014 Revision 2; DERIVATIONS §10 item 31 |

## Standings

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-20 | 2026-11-12 | A category standing lists its unplaced entries too, after the placed ones and without a rank, as on a result list. Category ranks follow Canoe123's numbering (5 and 6 where upstream numbers them so), not a shared rank. | CONTRACTS §5 step 4; ADR-012 Revision 2 |

## Kayak Cross

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-21 | 2026-11-15 | The `XER` bib is relayed as Canoe123 writes it, its inner padding collapsed to one space (`t 13`). Nothing joins across Kayak Cross Phases by bib: a competitor across Phases is its `entryId`. | CONTRACTS §1.3, §2.6; DERIVATIONS §4.10; ADR-001 Revision 3 |
| R-22 | 2026-11-15 | No `XER` means no overall result; "heats only" never meant hiding the time trial, so such a class shows every Cross Phase's own standing, the time trial included. | CONTRACTS §2.4; DERIVATIONS §4.10 |
| R-23 | 2026-11-16 | A Kayak Cross time-trial athlete who leaves upstream's on-course list without a finish becomes `left-without-finish`, as in slalom. The heats are unchanged. | CONTRACTS §2.6, §3.2, §7.1; DERIVATIONS §4.1, §10 item 43 |

## Wire

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-24 | 2026-11-10 | `/api/events/current` carries `pendingPhaseIds`, the Phases whose class is not yet known, so a hydrating client can request their Attempts. | CONTRACTS §1.6, §7.1 |
| R-25 | 2026-11-14 | `event.changed` is sent with the same `eventId` when the presented Event's `details` or `name` change. A client holding that `eventId` replaces the Event whole, with no re-hydration. | CONTRACTS §7.2 |
| R-26 | 2026-11-21 | Client configuration and remote control (ConfigPush, ClientState, ForceRefresh, `clientId`, per-IP records, `/api/clients`) keep today's message shapes. The on-site process serves them on their own WebSocket path `/ws/client` on the same port; `/ws` carries only the contract's §7 messages. A record is keyed by the client's `clientId`, else by its IP, the IPv6 loopback and IPv4-mapped forms counted as IPv4. Setting a new `clientId` moves the record to it. All of it stays outside the contract. | ARCHITECTURE §8; CLIENT-OBLIGATIONS c123-scoreboard; c123-server#328 |
| R-30 | 2026-12-02 | The admin UI does what it does today, on the new server. Returning: per-client asset overrides, default assets, the XML source settings, the event name, the XML mismatch banner. Later: the live panel (with M5), the update banner (with the release). Not returning: the log WebSocket (the log view polls `/api/logs`); a return to an earlier event in the admin UI (a runbook line instead, #402). Their routes are operator-only and outside the contract, as R-26 says for `/api/clients`: `GET /api/config/assets`, `PUT /api/config/assets`, `DELETE /api/config/assets/{key}`; `GET /api/config/xml`, `POST /api/config/xml`; `GET /api/admin/events/current` (the Event and where its name comes from, for the page), `PATCH /api/admin/events/current`; `GET /api/admin/xml-mismatch`. Default assets reach a client only inside ConfigPush on `/ws/client`. The operator may rename the current event; it reaches clients as `event.changed` with the same `eventId` (R-25). What an image can be, and what Clear means, is R-40. | ARCHITECTURE §8; CONTRACTS §2.2; c123-server#430, #452 |

## Events on live

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-33 | 2026-12-06 | Everything about an event on live is doable through live's API, part of it with a master credential and part (also) with the event's token. The on-site server sends the inside of the race (results, start list, schedule, course layout and the states of the races) and no event name, details or event state, whoever created the event; whoever creates or configures the event in live sets those (confirmed 2026-12-07). | CONTRACTS §2.1, §2.2, §8.1, §8.3; c123-live-mini#268; c123-server#225 |
| R-34 | 2026-12-06 | The course structure is results data, like the start list or the schedule. It is often set in the timing shortly before the race, so the timing sends it; nobody copies it to a second place. | CONTRACTS §2.12, §8.3; c123-live-mini#268; c123-server#496 |
| R-35 | 2026-12-06 | An event on live is live at the latest when its data start to arrive. It ends through the API or by hand, or by deduction from the states of its races. Only a person makes it official. Not the 5-minute rule. | CONTRACTS §8.3, §8.4; c123-live-mini#268, #277 |
| R-36 | 2026-12-06 | The event image comes back. | CONTRACTS §8.1, §8.3, §8.4; c123-live-mini#277 |
| R-37 | 2026-12-06 | A Course whose layout is empty on site is not pushed to live; live holds the stub from the Phase's `courseId` until a layout is set. Most races have a layout; a sprint run as a slalom may not, which is rare. | CONTRACTS §8.3; c123-server#501 |
| R-39 | 2026-12-21 | The public live routes get abuse protection. The public reads and the opening of the public stream may be refused per client address with `429 rate-limited` and `Retry-After`, and the service may close the stream of a reader that does not take its messages; the limits are settings of the service. A client keeps what it shows, marked stale, and repeats the handshake no sooner than `Retry-After` says. The on-site contract gets no limit. | CONTRACTS §1.4, §8.1, §8.4; CLIENT-OBLIGATIONS live-mini-server, live-mini-client; c123-server#554, #556; c123-live-mini#360 |
| R-40 | 2026-12-28 | The three board images (logo, partner logo, footer banner) have a neutral default graphic. When the operator removes an image on the admin page, the board shows nothing in that place, because an organiser without a logo for it must be able to leave it empty. Each image, server-wide and per client, is in one of three states: not set (the default graphic; per client, the server-wide setting), `none` (nothing shown) or an image. In `ConfigPush.assets` the string `none` means nothing, a URL or `data:image/` URI is an image and `null` is the default graphic; the push always carries all three keys, also on connect and for a client without a record. A client's own value, `none` included, wins over the server-wide one. Clear sets `none`; Use default returns a key to not set. Operator-only, outside the contract, like the rest of R-30. | ARCHITECTURE §8; CLIENT-CONFIG.md |

## Display

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-28 | 2026-12-01 | With nobody on course, a board keeps the results of the race just finished until the first athlete of the next race is on course. A rendering client may remember the Phase it last chose from the on-course set and keep showing it while it counts nobody on course: an Attempt of the set that is at the start or whose run has ended does not count, a finisher the client still shows in its own grace period does. It hands over when an Attempt goes on course. A client without that memory (reloaded, or opened in the gap) uses the default, the most recently changed Standing, until the next start, so two boards may differ for that stretch. Nothing in the contract changes. | ARCHITECTURE §2; CLIENT-OBLIGATIONS Common; c123-scoreboard#192; wording c123-scoreboard#201 |
| R-29 | 2026-12-02 | A rendering client may show, for an athlete on course, the sum of the delivered `running.elapsedSeconds` and `running.penaltySeconds`, as the legacy board did (50 s more at a missed gate). It is display arithmetic on two values of one Attempt from one push: it is not a result, and it is never ranked, stored or sent on. Nothing in the contract or the server changes. | CLIENT-OBLIGATIONS Rendering clients; c123-scoreboard#200 |
| R-31 | 2026-12-04 | On live, a `running` value the client got from a read (the hydration, the re-read after a reconnect or after the host ends the stream) is shown frozen and stale from the start, without an age. Only a `running` value received in a stream message ticks, for at most `runningStaleAfterSeconds` past its receipt, as on site. No comparison of `observedAt` with the client's clock. The live client shows no on-course display unless the event's calendar `status` is `live` and its `receiving` is `true`. The server keeps the last on-course set and its running values (unchanged); the on-site clients keep the rule of CONTRACTS §2.6 as it was. | CONTRACTS §2.6, §8.4; CLIENT-OBLIGATIONS live-mini-client; c123-server#508 (seen on staging in c123-live-mini#303; recorded in c123-live-mini#276) |

## Tests

| id | date | ruling | where it is applied |
|---|---|---|---|
| R-27 | 2026-11-23 | A rendering client's CI runs on hand-authored synthetic fixtures (for good since R-41) in the TEST-ARCHITECTURE §4 format, each with a `reason`, failing on a `domainLayerVersion.contract` mismatch. They are evidence for the client's own rules (display lifetime, rendering, delta application) and for nothing about upstream behaviour. The proof on real data for a client milestone is a run of the built client against the server replaying a recording, its final tables compared with the server's REST results (c123-scoreboard#166). | TEST-ARCHITECTURE §4; CLIENT-OBLIGATIONS Rendering clients, Tests; c123-server#435 |
| R-41 | 2027-01-02 | The fixture machinery planned in October 2026 is not built, and R-27 holds for good. Dropped: the capture of recordings into domain-state fixtures, their admission (by machine and by a person), the fixture catalogue, a shared set of synthetic fixtures, the converter from a recording to a fixture, and the golden view-model log. What does the job: the gates on the seven whole recordings, each client's own synthetic fixtures, and the clients' real-race checks, run locally against the real server on a recording. | TEST-ARCHITECTURE §3.2, §4, §6; ADR-017 D5; CLIENT-OBLIGATIONS; c123-protocol-docs#15, #16, #20; c123-server#437 |
