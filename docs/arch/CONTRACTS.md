# Contracts — c123 Ecosystem

This is the primary deliverable. Everything in `ARCHITECTURE.md` and `DECISIONS/` exists to justify
and explain what is stated here. Every clause is written to be testable before any implementation
exists. If a clause could not be turned into a failing test, it has been sharpened or cut.

The vocabulary comes from canoe slalom and Kayak Cross, not from Canoe123's wire format. Where a value
is shaped by what Canoe123 happens to emit, that is stated explicitly as a derivability note, never
left implicit.

**History.** How this document came to be, and every earlier version of it, is in git under the tag
`contract-archive-2026-11`. A maintainer's decision is one row of `RULINGS.md`, and a clause that
applies one names its row.

---

## 0. How to read this document

Each entity section states the entity's identity, its fields with their derivability, the invariants
that hold for it, and its legal state transitions where relevant.
- §1 defines vocabulary used everywhere else. Read it first.
- §2–§6 are the domain model that both wire contracts are built from.
- §7 is the on-site wire contract; §8 is the live wire contract.
- §6 points to the ledger of what today's sources can and cannot supply (`DERIVATIONS.md` §11.17)
  and says how a deployment sees which sources it has.
- §9 holds the defaults for situations no recording shows.
- `DERIVATIONS.md` says how each value here is produced from upstream fields. Its §9 lists every
  upstream field deliberately *not* modelled, with the reason.

Derivability tags, used throughout:

- **[D]** Derivable. Stated with its source.
- **[A]** Derivable only approximately. The approximation is part of the value's own semantics and is
  carried in its envelope, never a silent implementation guess.
- **[N]** Not derivable from any source available today. Collected in the ledger §6 points to.

**Sources.** Canoe123 is read through exactly two interfaces:
- the **TCP push** (`tcp`), which carries on-course state and event-driven result pushes;
- the **XML snapshot file** (`xml`), which carries the complete record, including facts TCP never
  carries.

CIS is not consumed (`DECISIONS/ADR-011`).

---

## 1. Conventions

### 1.1 Identity and its provenance

Every entity below has an identity field. Two rules apply to all of them:

**On-site, identity may be derived from Canoe123,** the only on-site upstream by fixed topology
(`CONSTRAINTS.md` §1.1).

**In the live/ingest contract, identity is opaque and provenance-neutral.** A field like `entryId`
or `eventId` is a stable string the contract keys on, whether the on-site bridge minted it (true
today) or a future central registry issues it (`DECISIONS/ADR-006`). Never derive the *meaning* of a
live-contract identity field from how it was produced. On-site identifiers taken from Canoe123
(`Id`, `RaceId`) are used verbatim and never parsed.

### 1.2 The observation envelope

Every value in this contract that comes from the outside world is wrapped. A structural field, such
as an entity's own id, is not.

```ts
type Observed<T> =
  | { state: 'known'; value: T; observedAt: Timestamp; eventTime?: Timestamp;
      source: SourceTag; confidence: 'authoritative' | 'inferred'; provisional: boolean }
  | { state: 'not-yet' }
  | { state: 'unavailable'; reason: UnavailableReason }

type SourceTag = 'tcp' | 'xml' | 'operator-write' | 'bridge'   // bridge: live tier only, §8.3
type UnavailableReason = 'not-configured' | 'source-unreachable' | 'not-applicable'
type Timestamp = string   // ISO-8601 with an explicit offset or Z
```

A field's envelope holds the single value the domain layer currently *presents* for it, chosen by
§4, not simply the observation that arrived last.

- **`observedAt`.** When *our own ingest boundary* captured the observation: the moment a TCP message
  or an XML snapshot is received and parsed, never at outbound serialisation. It is for display and
  staleness only; merge ordering uses the ingest sequence (INV-6).
- **`eventTime`.** Present only when Canoe123 gives a real event time for the fact: a start or finish
  time. Upstream sends it as a bare time of day on Canoe123's timing clock; `eventTime` is the owning
  Phase's `date`, plus that time of day, plus the venue's configured zone (`DERIVATIONS.md` §0.2).
  It stays on Canoe123's clock, the official time, and is never shifted to the server's clock or
  compared with `observedAt`. The gate-judging stamps upstream calls `GateTimes` are **not** event
  times (`DERIVATIONS.md` §9).
- **`source`.** The upstream channel that produced this observation.
- **`confidence`.** Two values only, never a numeric score, so that no client chooses its own
  threshold:
  - `authoritative`: the source states the fact directly, as a result-table row, a finish time or an
    operator's entry does.
  - `inferred`: the domain layer derived the value from evidence of the fact rather than from an
    assertion of it, such as a total computed from on-course time plus gate penalties before any
    result row exists, or a finish recognised from the on-course stream.
- **`provisional`.** `true` while **the value may still move**, that is while any of these four
  conditions holds; the first three are stated in full where the pointers below lead.
  1. **An inference.** It is an on-course inference not yet superseded by a results-table
     observation of the same run.
  2. **Judging open.** It is a result whose judging is incomplete — a presented gate cell is still
     blank (§4 rule 1 merges the cells) — or whose completeness cannot be judged yet because no
     course is bound, and whose run is not yet closed. Closed is defined in `DERIVATIONS.md` §4.4
     alone.
  3. **Carried from run 1.** It is a second run's `placement`, `pairTotal` or `countingRun`
     carried over from run 1, from the Attempt's first on-course listing in run 2 until a row of
     run 2 restates that field.
  4. **A write awaiting its echo.** It is an optimistic write still awaiting its echo (§2.9).

  Otherwise it is `false`. **`status` is never provisional:** that the run started or finished is a
  fact even while its outcome may move (`DERIVATIONS.md` §4.1).

  `provisional` answers "might this still move", `confidence` "how was this produced". A client
  needs both and must not conflate them. **A change of `provisional` alone moves no `observedAt`:**
  a closure or a course binding is no new observation of the value, so the envelope is pushed with
  the flag changed and its instant unchanged — also where the element that closes the run is a row
  restating the value already presented (INV-5).

*Checker condition for condition 1 in full, the gates vector's envelope: `TEST-ARCHITECTURE.md` §3.6.1.*

*Server procedure for condition 2 in full, the judging clause: `DERIVATIONS.md` §11.1.*

*Server procedure for condition 3 in full, the second-run carry: `DERIVATIONS.md` §11.2.*

**Wire encoding.** `state` is a JSON string discriminant, present on every envelope.
- A `known` envelope always carries `value`, `observedAt`, `source`, `confidence` and `provisional`,
  never `null`. It carries `eventTime` **only when applicable. Otherwise the key is omitted entirely,
  never sent as `null`.**
- `not-yet` carries no other key. `unavailable` carries only `reason`.

A decoder may treat a missing `eventTime` and an explicit `null` alike. An encoder must never emit
the `null`: `null` is a real, meaningful value elsewhere in this contract (`Gate.penalty`, §2.6).

```json
{ "state": "known", "value": 82.36, "observedAt": "2026-09-15T10:14:02.083Z",
  "eventTime": "2026-09-15T10:14:02.079Z", "source": "tcp", "confidence": "authoritative",
  "provisional": false }
{ "state": "known", "value": "K1M", "observedAt": "2026-09-15T09:00:00.000Z",
  "source": "xml", "confidence": "authoritative", "provisional": false }
{ "state": "not-yet" }
{ "state": "unavailable", "reason": "not-applicable" }
```

`reason` is a closed set, never free text:
- `'not-configured'`: the source that would carry this is not set up, such as no XML path
  configured or no course defined for the Phase.
- `'source-unreachable'`: the source is configured but not answering right now. The on-site
  process gives this reason for no field today (`DERIVATIONS.md` §4.5).
- `'not-applicable'`: the fact does not exist for this entity, permanently and by its nature, such
  as `eventBib` where bibs are issued per race (§2.5), or a heat number in a race without heats. A
  member with no registry identity is `externalId: null` inside a `known` `members` value (§2.5),
  not an envelope: the Entry field is the wrapped unit, and nothing inside a `value` is wrapped
  again.

**How a client renders `unavailable`.** By default all three reasons render alike, as "not known",
exactly as `not-yet` does; the reason is for the admin UI and diagnostics, and no client renders a
spectator-facing banner from it (maintainer answer A1). The one distinction a client may draw:
`not-applicable` may hide the field or column altogether (a heat column in a race without heats),
because the fact will never exist.

A `value` that is itself a discriminated union (`Outcome`, §2.6) nests its own `kind` inside `value`,
with no special-casing at the envelope level.

**The trichotomy**, *unknown* / *not yet* / *zero*:

- **`not-yet`.** The fact does not exist yet, such as an `Attempt`'s result fields before its start
  (its `status` is `not-started`, §3.2), or the run-scoped fields of a new run generation (§2.6).
- **`unavailable { reason }`.** Reserved for a fact that nothing configured can supply or that does
  not apply. It is **never** used because the latest message simply did not mention the field
  (INV-1, INV-3).
- **`known { value: 0 }`.** A real, asserted zero, structurally distinct from both of the above.

### 1.3 Units and encodings

- **Durations** are in **seconds**, decimal. The domain layer normalises upstream's units once, at
  ingest (`DERIVATIONS.md` §0.1).
- **Dates** are `YYYY-MM-DD`. **Timestamps** are full ISO-8601 with an explicit offset or `Z`.
- **Bibs** are strings, trimmed of upstream's padding before they are used anywhere
  (`DERIVATIONS.md` §0.1). A classification row's bib (`XER`, `SLER`, `WWER`) is relayed as
  Canoe123 writes it, trimmed, with its inner padding collapsed to one space (`RULINGS.md` R-21 for
  `XER`; `SLER` and `WWER` follow because one rule reads every classification row's bib,
  `DERIVATIONS.md` §4.10). A Kayak Cross row ranked from the time trial keeps its prefix and reads
  `t 13` where Canoe123 writes `t   13`: without the `t` the number can repeat within one
  classification. A bib never joins data across Phases: across Phases a competitor is its `entryId`
  (§2.6).
- **Gate penalties** are an integer number of seconds, or `null` for not yet judged or passed. `null`
  is never coerced to `0`. A single boat's value is `0`, `2` or `50`. A team's value is the sum over
  its members (§2.6), so 4, 52, 100 and 150 occur. A gate cell that is not an integer (upstream's
  cells are free text in the operator's grid) parses as `null` and raises an `unparseable-cell`
  diagnostic (`DERIVATIONS.md` §4.6(b)).
- **No field carries natural-language text describing domain state.** Status, format, round and
  discipline are closed or opaque identifiers; a human-readable label is a client-side lookup, in
  whatever language the client chooses. **Organiser-authored text** (an event title, a class name, a
  race title, like a competitor's name) is carried verbatim and never generated by the domain layer.
  Canoe123's own localised labels, such as round subtitles and warnings, are not carried
  (`DERIVATIONS.md` §9).

### 1.4 Errors

One envelope, shared by §7 and §8:

```json
{ "error": { "code": "phase-not-found", "message": "no Phase K1M_ST_BR3_6 in this event" } }
```

**`code` is the contract; `message` is not.** `code` is a closed, kebab-case identifier that cannot
change without a breaking-change bump. `message` is for logs and a human reading them; it may be
reworded at any time without a breaking change, and no client may parse it. Codes used anywhere in
§7 or §8, each with the HTTP status it always carries:

| `code` | HTTP status | Where |
|---|---|---|
| `event-not-found` | 404 | §7 (no event configured yet), §8.1 master routes, §8.4 |
| `class-not-found` | 404 | §7, §8.4 |
| `course-not-found` | 404 | §7, §8.4 |
| `phase-not-found` | 404 | §7, §8.4 |
| `attempt-not-found` | 404 | §7 writes — `phaseId`/`bib` don't resolve to a known Attempt |
| `write-not-found` | 404 | §7 |
| `flag-not-found` | 404 | §7.4 |
| `image-not-found` | 404 | §8.4 — the event has no image |
| `write-not-possible` | 409 | §7.3, §7.4 — the write is well-formed but upstream offers no safe path for it now; `error.details: { reason: WriteNotPossibleReason }` says why |
| `validation-failed` | 400 | both — malformed body; carries `error.details: [{field, issue}]`, one element per refused field |
| `vendor-payload-rejected` | 400 | §8.6 — a raw vendor export where a structured resource was required |
| `unauthorized` | 401 | §8 — missing or unrecognised `X-API-Key`; on a master route, missing or wrong `X-Master-Key` (§8.1) |
| `forbidden` | 403 | §8 — key recognised but revoked or suspended; §7 — a request from another origin on a route that answers only the server's own origin (§7, intro) |
| `rate-limited` | 429 | §8.3; §8.4 — a public read or the opening of the stream, when the service limits a client address; always carries an HTTP `Retry-After` header, seconds |
| `source-unavailable` | 409 | §7.1 re-baseline — the XML snapshot is not configured, not readable, or did not validate; `error.details: { reason: SourceUnavailableReason }` says which |
| `payload-too-large` | 413 | both — a body larger than the server reads on that route; the event image over its limit stays `400 validation-failed` naming `image` (§8.3) |
| `internal-error` | 500 | both — a failure inside the server, not in the request; `message` names no internals |

**Every error answer of the routes of §7 and §8 carries this envelope, and so does an error no route
answers itself, on any path either server serves:** a body the server cannot read as the route's
JSON (malformed, empty, or of another type) is `400 validation-failed` with
`details: [{ field: 'body', issue }]`, a body larger than the server reads `413 payload-too-large`,
anything else `500 internal-error`. The operator routes outside the contract (`RULINGS.md` R-26,
R-30) are bound by this sentence only for such errors, not for their own refusals. A path no route
serves is outside this section.

**`details` is present on exactly three codes, and its shape follows from `code`.** On every other
code the key is absent, never `null`. `error.schema.json` (§1.7) enforces this per code.

```ts
type ErrorCode =
  | 'event-not-found' | 'class-not-found' | 'course-not-found' | 'phase-not-found'
  | 'attempt-not-found' | 'write-not-found' | 'flag-not-found' | 'image-not-found' | 'write-not-possible'
  | 'validation-failed' | 'vendor-payload-rejected' | 'unauthorized' | 'forbidden'
  | 'rate-limited' | 'source-unavailable' | 'payload-too-large' | 'internal-error'
type WriteNotPossibleReason = 'run-not-closed' | 'team-boat' | 'cross' | 'upstream-disconnected'   // §7.3, §7.4
type SourceUnavailableReason = 'not-configured' | 'unreadable' | 'invalid'   // §7.1 re-baseline: not configured,
                                                                             // not readable, did not validate
type ErrorEnvelope = { error:
  | { code: Exclude<ErrorCode, 'validation-failed' | 'write-not-possible' | 'source-unavailable'>; message: string }
  | { code: 'validation-failed'; message: string; details: { field: string; issue: string }[] }
  | { code: 'write-not-possible'; message: string; details: { reason: WriteNotPossibleReason } }
  | { code: 'source-unavailable'; message: string; details: { reason: SourceUnavailableReason } }
}
```

§7 has no `unauthorized`, and uses `forbidden` only to refuse a request from another origin (§7,
intro): the on-site network is trusted (`CONSTRAINTS.md` §1.2, venue LAN), and no operation in §7
requires a credential.

### 1.5 Idempotency

**`PUT` (§8.3) is idempotent by construction, per INV-5, with no header.** Retrying an identical body
any number of times is always safe. A retried `PUT` returns `200` with the current resolved resource
every time, whether the body was new, a duplicate, or superseded in the interim; a client never needs
to tell these cases apart.

**`POST` (§7 writes) means "submit a new correction", so it requires a client-supplied
`Idempotency-Key` header,** an opaque string the client generates once per correction attempt (a
UUID is sufficient). The server retains the mapping from key to the `WriteRequest` it produced for
at least 24 hours. A retry with the **same** key returns `200` with that same `WriteRequest`,
whatever its current `status`, and never submits a second command upstream. A **different** key is
always a new correction, even against the same field: a judge revising their own just-submitted
correction makes a second legitimate `WriteRequest`.

The key maps, of writes and of flags (§7.4), and every `WriteRequest` are **the writes store**: one
durable unit per event, written whole, apart from §2.10's checks and flags, and durable with §2.10's
discipline. A restart undoes neither guarantee: a same-key retry never submits a second command or
raises a second flag, and a `pending` write persists until its echo is ingested (§2.9). The map may
be dropped after the 24 hours, a later retry being a new correction. A durable `WriteRequest`
carries `target.run`, and the generation itself is not persisted: a restart during a re-run is an
accepted risk, the operator resolving a pending correction by hand (`RULINGS.md` R-10). A missing
header is `400 validation-failed`, `details: [{ field: 'Idempotency-Key', issue: 'missing' }]`.

*Default for the two cases that leave a key in memory only, or lose it: §9.1.*

### 1.6 Snapshot and subscription ordering

**`seq` is one counter per server.** Every push-capable stream (§7's WebSocket, §8.4's public feed)
stamps each outbound message with `seq`, and each outbound message takes the next value of the
counter. It is the same number on every connection and in every `asOfSeq` a REST response carries.
It is strictly increasing and **never regresses across a server restart**: its high-water mark is
persisted with §2.10's discipline (on site, one accepted residual, `RULINGS.md` R-16).
live-mini-server keeps its own counter with the same rules, and the on-site residual does not apply
to it. `seq` only lets a client tell whether it has already incorporated a given change, the way a
log offset would; it carries no ranking or authority information, precedence among sources being
settled in the domain layer (§4) before anything reaches the wire.

**The one message without `seq` is §8.4's `heartbeat`:** it carries `asOfSeq` instead, since it
carries no state; a client neither buffers nor applies it, and steps 2 and 4 below concern only
messages that carry `seq`. On site the heartbeat is `sources.updated`, which does carry `seq` (§7.2).

**The unit of ingest is one upstream message:** one TCP message, one XML snapshot, one operator
write, one connection event, one re-baseline with the snapshot it re-reads (§4); on the live tier,
one §8.3 request. Every observation a unit yields is merged before anything is emitted, and then at
most one message per changed resource is sent: §7.2's `attempt.updated` carries every field that
unit changed, never one message per field.

*Server procedure for the ingest sequence, notifying per unit and the `seq` floor: `DERIVATIONS.md` §11.20.*

**Every message is idempotent to apply.** A message carries state, never an increment: a field's
envelope, a whole resource, or a scope replace. Applying a message whose content is already
reflected changes nothing.

**The handshake.** A snapshot fetched over REST and a subscription opened afterward leave a gap, so
every hydration/snapshot response carries a top-level `asOfSeq: number`, and the required sequence
is:

1. Open the stream connection first.
2. Buffer every message received, by `seq`, without applying it yet.
3. Request every snapshot the client needs (§7.1, §8.4). Each response carries its own `asOfSeq`.
4. Let `hydratedSeq` be the **smallest** `asOfSeq` among those responses. Discard every buffered
   message with `seq ≤ hydratedSeq` and apply the rest, in `seq` order. A message already reflected in
   a later-fetched response is applied again harmlessly (it is idempotent).
5. Apply every subsequent message as it arrives, in `seq` order.

**Reconnection.** A stream does not replay and has no resume-from-`seq`. After any reconnection, on
either tier, the client repeats steps 1–5 in full for every resource it holds. A client may use its
last applied `seq` for one thing only: to discard, after re-hydration, any message it has already
applied.

**Creation over the push.** A `*.updated` message for an id the client does not hold creates the
entity. The first message for a new id carries the whole resource, with every `Observed` field that
is not yet known as `not-yet`; later messages for it are partial. A client never needs to re-hydrate
to learn of a new Attempt, Entry, Phase, Class or Course. **A Phase is created at the first
observation that states its `classId`:** an on-course listing creates the Attempt, whose `phaseId`
names the Phase, and not yet the Phase. Hydration stays complete meanwhile: `/api/events/current`
names every such `phaseId` in `pendingPhaseIds`, and a hydrating client requests
`/api/phases/{phaseId}/attempts` for each as it does for a listed Phase, so an Attempt that left the
course before the client connected is held too and its later partial messages apply (`RULINGS.md`
R-24). The window lasts about one poll with the snapshot configured, and without it until the race's
`Results` message — its first push or its turn in the rotation (§4 INV-2). `/api/classes/{classId}/phases`
lists created Phases only; a client renders what such an Attempt carries until its Phase arrives,
whole, `classId` included.

**Removal over the push.** Outside `scope.replaced`'s replace, two entities are removed by a
message. An Attempt: `attempt.deleted` names it (§2.6; §7.2, §8.4), and the client removes the
Attempt and its standing entries. A Phase: `phase.deleted` names it (§2.4; §7.2, §8.4), and the
client removes the Phase, every Attempt of it and every Standing whose scope names it. A later
`attempt.updated` for the same `attemptId`, or `phase.updated` for the same `phaseId`, creates a
new one, whole, as above.

Both on-site client applications and the public spectator client are required to implement this; §7 and §8.4 each
restate only the connection-specific detail, not this sequence.

### 1.7 Machine-readable schemas — scoped narrowly, deliberately

`docs/arch/schemas/observed.schema.json`, `error.schema.json` and `fixture-admitted.schema.json` (the
fixture admission block of `TEST-ARCHITECTURE.md` §4: a machine-checked gate, not a wire shape) are
real JSON Schema, not illustration: every envelope and every error response in §7 and §8 validates
against one of them. Each compiles under a strict JSON Schema 2020-12 validator (Ajv `strict: true`,
which is how the contract package's tests load them); a schema that needs strictness relaxed is a
defect in the schema.

---

## 2. Domain entities

```
Organiser (cloud tenant only)
  └─ Event
       ├─ Course            (referenced by Phases, §2.12)
       └─ Class             (K1M, C1W… carries discipline and its age categories)
            ├─ Entry        (one competitor or crew within the Class, 1..N members)
            └─ Phase        (one Canoe123 race: a run, a round, or a classification)
                 └─ Attempt (keyed by phaseId + bib; carries a run generation)
Standing — assembled per scope (phase, pair, heat, classification) × (whole class | one age category)
```

### 2.1 Organiser

The cloud-tier tenant boundary (`CONSTRAINTS.md` §1.7). It is not modelled on site: an on-site
deployment is single-tenant.

```ts
type Organiser = { organiserId: string; name: string }
```

**Invariant:** every `Event` belongs to exactly one `Organiser`. An organiser is created with its
first event on live, and later events join it by its `organiserId` (§8.1). Every write to an event's
data is authorised by that event's key or by the service's master credential (§8.1). The public read
contract (§8.4) never requires knowing which organiser owns an event.

### 2.2 Event

```ts
type Event = {
  eventId: string                  // opaque, §1.1
  organiserId: string              // cloud tier only
  name: string                     // organiser-authored title
  details: Observed<EventDetails>  // [D] xml
}
type EventDetails = {
  subtitle?: string; venue?: string; facility?: string
  startDate: string; endDate: string   // as the organiser entered them in Canoe123 — fallible
}
```

**Event identity is asserted, never discovered.** The on-site bridge mints `eventId` and persists it
across restarts; one timing XML file is one event (Scenario E, `ARCHITECTURE.md`; `RULINGS.md` R-32).

- **The event title** is the name the operator entered, at boot or in the "start a new event"
  action; the snapshot's title never displaces it. Where the operator entered none (an empty or
  whitespace-only name counts as none), it is the snapshot's own title and follows it as it changes.
  The operator may also change the name of the current event later, in the admin UI: the entered
  name is the title, and an empty name hands the title back to the snapshot's own. The change
  reaches clients as `event.changed` with the same `eventId` (§7.2, `RULINGS.md` R-25).
- **`details`** is the snapshot's `Events` table: `SubTitle`, `Location` as `venue`, `Facility`, and
  the date parts of `StartDate` and `EndDate`; `not-yet` until the snapshot states it. The date part
  is the `YYYY-MM-DD` as written before the time part, with no zone conversion (the file writes a
  time of day and an offset). An empty or whitespace-only `SubTitle`, `Location` or `Facility`
  leaves its optional field absent.
  *Default for a date part that is not a calendar date, and for a missing or unparseable date: §9.11.*
- **Upstream's own event id** in the snapshot is **not** exposed and is never an identity.

**On live, the bridge sends neither `name` nor `details`** (`RULINGS.md` R-33). Whoever creates or
configures the event in live sets them through live's API (§8.1, §8.3). There `details` is `not-yet`
until it is set, then `known` with `source: 'operator-write'`. The on-site title and `details` above
stay on site.

**Both file layouts work,** one Canoe123 file for a whole multi-day event, or one per race day with
a new event started for each file (`RULINGS.md` R-32); nothing in this contract builds for several
files in one event.

- **Day grouping** comes from each Phase's own `date` (§2.4), never from `details.startDate`/`endDate`,
  which are operator-entered and fallible.

**Invariant:** `eventId`, once minted, never changes and is never reused for a different competition.
Starting a new competition on the same laptop is a deliberate operator action, never inferred from a
changed source. Returning to an earlier event is not reuse: its §2.10 store reopens as left,
`event.changed` carries it and clients re-hydrate (§7.2). The action and the return are the admin
UI's own, not §7 paths; whether the UI offers the return is the maintainer's.

### 2.3 Class

Exactly one Canoe123 class, such as K1M or C1W.

```ts
type Class = {
  classId: string                          // = Canoe123 ClassId, verbatim — [D]
  eventId: string
  code: string                             // = classId; opaque, never translated
  name: Observed<string>                   // organiser-authored class title — [D] xml, tcp
  discipline: 'slalom' | 'cross'           // [D] structural, from the formats of its Phases
  ageCategories: Observed<AgeCategory[]>   // [D] xml; empty list where the event uses none
}
type AgeCategory = { ageCategoryId: string; name: string }   // Canoe123 CatId and its name
```

- **`classId` is read from Canoe123's class field, never from a `RaceId` prefix:** a started race
  keeps its old prefix after an operator renames a class or moves a race, while the class field
  follows (`DERIVATIONS.md` §1). No part of a `RaceId` is read to find a Phase's other run (§2.4)
  either.
- **Canoe123's pseudo-classes, such as "not assigned", are never Classes.** The race staged with the
  literal id `<unassigned>` is never a Phase (`DERIVATIONS.md` §0.3).
- **`discipline`** decides the `Outcome` variant (§2.6) and the finish strategy
  (`DECISIONS/ADR-009`).

**Age categories are relayed, never computed** (`DECISIONS/ADR-014`): Canoe123 assigns each entry to
one. Age-category standings are official results, shown *alongside* the class standing, not instead
of it (§5).

### 2.4 Phase

One Canoe123 race, exactly one `RaceId`: a run, a round, or a classification.

```ts
type Phase = {
  phaseId: string                     // = Canoe123 RaceId, verbatim — [D]
  classId: string                     // [D] xml, tcp Results; the Phase is created once it is known (§1.6)
  format: string                      // upstream's format token, verbatim, open vocabulary — [D]
  kind: 'race' | 'classification'     // [D] structural, from format
  scoringKind: 'duration' | 'ordinal' // [D] structural, from format
  pair: PairRole | null               // [D] structural, from format and schedule
  heats: boolean                      // [D] structural, from format
  stage: Stage                        // [D] structural, from format — where in the progression this Phase sits
  date: string                        // YYYY-MM-DD, the snapshot's, then immutable — INV-5
  courseId: Observed<string>          // [D] xml; not-applicable for a classification
  scheduledStart: Observed<Timestamp> // [D] xml, the scheduled start
  programmeOrder: Observed<number>    // [D] tcp, xml — position in the event's running order
  title: Observed<string>             // organiser-authored race title, where set — [D] xml
  status: Observed<PhaseStatus>       // [D] — §3.1
}
type PairRole = { role: 'first' | 'second'; siblingPhaseId: string | null; combination: 'best' | 'sum' }
                                    // siblingPhaseId null until the schedule names the other run — DERIVATIONS §2.1
```

**`format` is open** (maintainer answer Q6; `DECISIONS/ADR-014`): every format Canoe123 supports is
representable, even where live results do not implement it yet.

*Server procedure, the table from a format token to `kind`, `pair`, `scoringKind` and `heats`: `DERIVATIONS.md` §11.3.*

**Pairing** (`RULINGS.md` R-18).
- *Server procedure for how a second run names its first: `DERIVATIONS.md` §11.4.*
- *Default for a tie between several Phases that match: §9.2.*
- *Server procedure for reading no `RaceId` in pairing, and for `combination`: `DERIVATIONS.md` §11.5.*
- *Default for `NHT1` and `NHT2`: §9.3.*
- `role` and `combination` come from the token alone; `siblingPhaseId` is `null` until the schedule
  names the other run, that is until a Phase with that class and format is known (a TCP-first cold
  start, `DERIVATIONS.md` §2.1). A second-run Phase reads its rows as a second run from its first row,
  sibling resolved or not (`DERIVATIONS.md` §4.4).
- *Default for the two further pairings, a super-final and a final after a semi-final: §9.4.*

```ts
type Stage = 'run' | 'time-trial' | 'heats' | 'quarter-final' | 'semi-final' | 'final'
           | 'super-final' | 'classification'
```

**`stage` says where in a progression the Phase sits.** It is structural, not a vendor token, and
travels to the live tier (§8.3), where it alone tells a Cross semi-final from a Cross final. From the
format: `BR1`/`BR2`, `HT*`, `EL*`, `TR*`, `SR*`, `TS1`/`TS2` → `run`; `XT`, `XT1`, `XT2` →
`time-trial`; `X8` → `heats`; `X4`, `QF` → `quarter-final`; `XS`, `SF`, `SFB` → `semi-final`; `XF`,
`FI`, `FIB`, `TSF`, `TFI`, `SPF` → `final`; `SUF` → `super-final`; every `*ER` → `classification`;
an unknown token → `run`.

**Labelling a format** is a client-side lookup keyed on the token (§1.3). An unknown token is shown
verbatim, with what the structural fields say (`stage`, run 1 or 2 of a pair, heats,
classification); a client never invents a name and never fails to render.

**`XER`, `SLER` and `WWER` are classifications, not rounds.** Their rows are upstream's event result; each row says which round decided that athlete's place.
A classification Phase holds
no Attempts; it feeds a `classification` Standing (§2.7). It is relayed as upstream last built it,
never recomputed: upstream rebuilds it only when the operator presses "calculate event result", so a
later correction in a contributing Phase reaches it only then. **`Standing.asOf` tells a client how
old it is** (§5): the ingest time of the latest snapshot that changed its rows, which a client
compares with the `asOf` of the contributing Phases' standings to see the lag. **A Kayak Cross class may have no classification at
all**, or an `XER` whose table holds no rows. No classification Standing is published then (§5
step 1): the class has no overall result, and its Cross results are its race Phases' own
standings, the time trial's included (`RULINGS.md` R-22).

**A Phase exists until its race leaves upstream's schedule** (`RULINGS.md` R-8). It is removed at
the first admitted XML snapshot whose schedule no longer names its race: deleted upstream, or rebuilt
under another `RaceId` after a class rename (§4 INV-7). Only a Phase an XML schedule has named is
removed, a snapshot whose schedule names no race removes nothing, and the content-age guard covers
the whole Phase (the conditions in full, the read's own tables included: `DERIVATIONS.md` §10 item
54). The removal takes the Phase's Attempts, its classification rows and every Standing whose scope
names it, and is sent as one `phase.deleted` (§7.2) and to live as `DELETE` (§8.3). A first run
whose sibling was removed names another second run or `null`, and a second run whose first run was
removed names `null` until a first run is named; a race that returns is a new Phase, created whole.
The Class and its Entries stay. `cancelled` (§3.1) is a race that stays scheduled, not a removal.

**`date` is assigned once and never changes**, even under a correction pushed a week later. Before
the snapshot is read it is inferred from the Phase's first observation, and it is replaced by the
snapshot's date exactly once (`DERIVATIONS.md` §2.1).

### 2.5 Entry

A competitor within a Class: one athlete, crew or team, persistent across every Phase of that Class.

```ts
type ExternalId = { scheme: string; value: string }   // scheme: open string, e.g. 'icf', 'cz-rgc'

type Person = {
  givenName: string
  familyName: string
  birthDate?: string                  // YYYY-MM-DD as entered upstream; see "Birth date" below
  externalId: ExternalId | null       // null = no registry identity at all; served as null on both tiers, never wrapped (§1.2)
}

type Entry = {
  entryId: string                     // opaque, §1.1 — on-site, Canoe123 Id verbatim, never parsed
  classId: string
  displayName: Observed<string>       // upstream's pre-assembled name, or a team's name — [D]
  members: Observed<Person[]>         // 1..N — [D] xml
  club: Observed<string>              // [D] xml, tcp
  nation: Observed<string>            // [D] xml — see "Nation" below
  ageCategoryId: Observed<string>     // [D] xml; not-applicable where the class has no age categories
  eventBib: Observed<string>          // [D] xml; not-applicable where bibs are issued per race
  isTeam: Observed<boolean>           // [D] xml — a team or patrol boat (judged per member); a C2 double is not
}
```

- **`entryId` is opaque**, never parsed for class, category or crew. It identifies a competitor
  within one event only, never a person: the same athlete can have a different `Id` at another event.
  Cross-event identity is each member's `externalId`.
- **Members.** A single boat has one member. A two-person crew has two; the second member's names,
  birth date and registry number come from the participant record's own second-member fields. A team
  or patrol has its members resolved from upstream's member references (ids in the snapshot, never
  parsed) against the participant records. A team's own registry number is synthetic and not
  carried.
- **External identity, per person,** is read from the participant record's own registry-number
  elements, never from inside `Id`, and always qualified by `scheme`. Which registry a value belongs
  to is **[N]**; the bridge operator asserts it from configuration (§6). A person with no registry
  identity (a forerunner, a placeholder, an unregistered or foreign entrant) has `externalId: null`
  and is an ordinary participant, fully renderable in seeding order, never a degraded one. The
  `null` sits inside the `known` `members` value on site and on live alike (§8.3); there is no
  per-member envelope (§1.2).
- **Birth date** (maintainer answer Q4). The on-site contract (§7) carries only the **birth year**.
  The live ingest contract (§8.3) carries the birth date as entered, often `YYYY-01-01` with only the
  year meaningful; the live store keeps it, and whether and how it is published is the per-event
  `birthDatePublication` setting of §8.4, default year only.
- **Nation** is upstream's nation code, relayed as a string. Organisers may fill it with regional
  codes, and a foreign entrant's country may appear only inside the club name. A client must not
  assume `nation` is a country, for example by rendering it as a flag.
- **`club` and `nation` are derived from the snapshot and results rows only**, never from the
  on-course stream, which blanks them according to the event's club-usage setting
  (`DERIVATIONS.md` §3).
- **Bibs.** `eventBib` is present only where the event issues bibs event-wide; where bibs are issued
  per race it is `unavailable{not-applicable}`. A Kayak Cross round's bibs may be new or equal the
  time-trial bibs; neither is guaranteed (`DERIVATIONS.md` §4.10). The bib that identifies a run is
  always `Attempt.bib` (§2.6); the competitor across the Phases of a class is `entryId`, never a bib.

### 2.6 Attempt

One Entry's participation in one race Phase: the unit with a lifecycle. An Attempt exists from the
first observation that names it, a start-list row included, until its bib leaves the race
upstream: it is removed at the first admitted XML snapshot of the race in which no row carries its
bib, as when a competitor is deleted, moved to another race or class, or given a bib the race does
not otherwise hold (§4 INV-7; `RULINGS.md` R-6, R-7). **The bib is the key of a run's data; the
competitor's identity under a bib may change** (`RULINGS.md` R-2): a re-bib or swap that
leaves the bib in the race keeps the Attempt and re-points its `entry` (INV-4). A retraction never
removes an Attempt; a removal is sent as `attempt.deleted` (§7.2, §8.4).

```ts
type Attempt = {
  attemptId: string                    // = `${phaseId}:${bib}`
  phaseId: string
  bib: string                          // this race's bib, trimmed — structural identity
  entry: Observed<{ entryId: string }> // mutable pointer (INV-4)
  run: Observed<number>                // run generation, 1-based — DECISIONS/ADR-013
  startOrder: Observed<number>         // [D] tcp, xml
  scheduledStart: Observed<Timestamp>  // [D] slalom; not-applicable in Cross
  heat: Observed<number>               // [D] Cross heats; not-applicable otherwise
  startLane: Observed<number>          // [D] Cross heats; not-applicable otherwise
  status: Observed<AttemptStatus>      // §3.2
  outcome: Observed<Outcome>
  gates: Observed<Gate[]>              // not-applicable in Cross (see faults)
  splits: Observed<Split[]>            // [D] where splits are armed; not-applicable otherwise
  faults: Observed<Faults>             // Cross only; derived from the judging cells, never from Pen — DERIVATIONS §4.6(d)
  courseOrder: Observed<number>        // on course only: 1 = closest to the finish — [D] tcp
  timeToBeat: Observed<TimeToBeat>     // on course only — [D] tcp
  placement: Observed<Placement>       // upstream's rank and order — §5
  pairTotal: Observed<number | null>   // second run of a pair only: the combined result, seconds
  countingRun: Observed<1 | 2>         // second run of a 'best' pair only: which run counts
  underReview: Observed<boolean>       // upstream's "under review" mark
  qualified: Observed<boolean>         // progression mark (Q): known on every placed or marked row, false without Q; not-applicable in a final, super-final or classification — DERIVATIONS §4.7
}

type AttemptStatus =
  | 'not-started' | 'at-start' | 'on-course' | 'left-without-finish' | 'finished' | 'non-ranked'
  | 'dns' | 'dnf' | 'dsq' | 'dsq-r' | 'dqb' | 'cap' | 'ral' | 'other'
type ResultMark = Exclude<AttemptStatus, 'not-started' | 'at-start' | 'on-course' | 'left-without-finish' | 'finished'>
                                         // a result mark (§3.2): every status that is not a lifecycle state

type Outcome =
  | { kind: 'pending' }                                                    // nothing yet
  | { kind: 'running'; elapsedSeconds: number; penaltySeconds: number }   // on course, ticking
  | { kind: 'duration'; runSeconds: number; penaltySeconds: number; totalSeconds: number }
  | { kind: 'ordinal'; order: number }                                     // Cross, within heat
  | { kind: 'no-result'; status: 'dns' | 'dnf' | 'dsq' | 'dsq-r' | 'dqb' | 'cap' | 'ral' | 'other' }

type Gate = { number: number; penalty: number | null; memberPenalties?: (number | null)[] }
type Split = { number: number; elapsedSeconds: number }
type Faults = {
  count: number          // faulted judging slots
  gates: string[]        // their names, from the slot itself: 'ST', '1'…'6', 'RZ', '7' — DERIVATIONS §4.6(d)
  lastCleanSlot: number  // upstream's 1-based SLOT position of the last slot judged clean before the
}                        // first fault, counting the start ramp and roll zone; 0 = none; a clean run =
                         // the slot count (9 on the recorded 9-slot, 7-gate course). Not a gate number:
                         // map through Course.slots (§2.12) if a gate number is wanted
type TimeToBeat = { mode: 'target' | 'delta'; seconds: number; holder?: string }
type Placement = { rank: number; order: number }   // known only when upstream ranks the row — §5
```

**Identity is `(phaseId, bib)`.** *Who* raced under the bib is the correctable assertion `entry`: a
competitor can turn out, even a week later, to have raced under the wrong bib.
- The bib is this race's bib; the key claims no stability across Phases.
- **Nothing joins across Phases by bib.** Across Phases a competitor is its `entryId`; within a
  Phase, a run is its Attempt. In Kayak Cross each round is its own Phase, and its bibs may be
  renumbered from the time trial or equal to it (`DERIVATIONS.md` §4.10): the same bib can name two
  athletes in two rounds, and one athlete can carry two bibs. A classification row is matched by
  its `entryId` (`DERIVATIONS.md` §4.10; `TEST-ARCHITECTURE.md` §3.2 property 15).
- Kayak Cross's four simultaneous competitors are the same Phase with different bibs, and two
  classes reusing a bib number are different Phases: neither collides.

**Run generation** (`DECISIONS/ADR-013`, maintainer answer Q2). A re-run deletes the recorded result,
and the run is raced again. Meanwhile, it looks as if the athlete never did that run.
- *Server procedure for what increments `run`: `DERIVATIONS.md` §11.6.*
- On increment, every run-scoped field becomes `not-yet`, and the change is pushed: `status`,
  `outcome`, `gates`, `splits`, `faults`, `placement`, `pairTotal`, `countingRun`, `underReview`,
  `qualified`, `courseOrder` and `timeToBeat`.
- The old result is **not** shown while the re-run happens. A client that wants to say "re-run" reads
  `run > 1`.
- *Server procedure for attributing observations to a generation: `DERIVATIONS.md` §11.7.*

**Outcome, by phase of the run.**
- **`pending`:** nothing yet.
- **`running`:** on course: upstream's own ticking running time and penalties so far, displayed as
  upstream displays it, including its split hold (`DERIVATIONS.md` §4.3). **A client may tick
  locally** between messages, adding elapsed local time (through its injected clock,
  `TEST-ARCHITECTURE.md` §5) to the last `elapsedSeconds`, provided it snaps to every new `running`
  value as it arrives and stops the instant `status` leaves `on-course`. **The tick also stops when
  the feed goes quiet:** a client ticks for at most `runningStaleAfterSeconds` (a named constant,
  3 s) **past its own receipt of the last `running` value, measured on its own injected clock**,
  then freezes the display at that value and shows it as stale. It never subtracts `observedAt`
  from its own clock. Age is shown the same way, from receipt; `observedAt` is displayed as a
  timestamp, not used in arithmetic against a different clock. The rule is the same on both tiers:
  a TCP outage on site, or a quiet bridge on live (a value from a read on live: below). The value is never cleared by time, and it never
  runs on as if the athlete were still moving. On site, `SourceStatus.tcp` says why; on live,
  `oncourse.updated`'s `asOf` and the calendar's `receiving` do.
  **On live, a read is not a receipt** (`RULINGS.md` R-31). A `running` value the live client got
  from a read (the hydration, the re-read after a reconnect or after the host ends the stream,
  §1.6, §8.4) is shown frozen and stale from the start, without an age, because the read cannot say
  how old the value is on the client's own clock. Only a `running` value received in a stream message ticks as above. On site
  the rule is unchanged: the hydration counts as a receipt.
- **`duration`:** a slalom run's own time, penalties and total. On a second run of a pair these are
  **run 2's own** figures: run 2's own time, and the sum of run 2's own gate cells as penalties.
  Upstream's `Pen` and `Total` on a second-run result row describe the *counting* run, so they are
  never used for run 2. The combined result is `pairTotal`.
  - **In a Kayak Cross time trial** (`XT`, `XT1`, `XT2`: duration-scored, `DERIVATIONS.md` §4.4),
    `penaltySeconds` is `0` and `totalSeconds = runSeconds` by rule, on the `running` value too; the
    judging is `faults` (`DERIVATIONS.md` §4.6(d)). This is a stated constant, not an empty read as
    zero.
- **`ordinal`:** Cross. The athlete's order within the heat, **taken from upstream's placement, never
  from `Time`.** Athletes with faults rank after every clean finisher, whatever their finish order
  (`DECISIONS/ADR-009` addendum).
- **`no-result`:** a result mark that removes the run from the ranking.
- **Untimed rows.** In a duration-scored Phase, a result row that carries a placement but **no finish
  time** is an operator-typed row, not a measured run. It presents
  `outcome: unavailable{reason:'not-applicable'}` and its `placement` as stated; its time field is
  never presented, on either tier. A client shows the placement and no time, and never detects a
  placeholder such as `100.00` on its own. Its `status` is `finished` (`DERIVATIONS.md` §4.2).
  Untimed is read from the snapshot row (`dtFinish` empty, time and placement present) and inherited
  by the Attempt's TCP row, which carries no finish time of its own; before the first snapshot a TCP
  row is presumed timed.
- A client never has to cross-reference `status` to know whether a value is still
  accruing.

**Left without a finish.** In slalom and in a Kayak Cross time trial (`XT`, `XT1`, `XT2`; the time
trial follows slalom, `RULINGS.md` R-23), an Attempt that leaves upstream's on-course list after a
start and without a finish has `status` `left-without-finish`: an observed removal, with no finish.
**The leave reads the stream's state at the leave** (`DERIVATIONS.md` §4.1): a start or a finish
the stream has since withdrawn counts as not observed, so an Attempt last listed `at-start` leaves
to `not-started`, one last listed `on-course` to `left-without-finish`, and a stream `finished`
stays.
- **The reason is not yet known**, and `outcome` stays pending — `not-yet`, the stream's `running`
  inference withdrawn with the listing (`DERIVATIONS.md` §4.3; `{ kind: 'pending' }` is a
  Standing's `result`, §2.7). It is **never** inferred as `dnf`.
- **The mark** follows from the XML snapshot at the next save (§4 INV-2, rule 2's exception) or from
  TCP's next push of the race, whichever comes first. A late DNS is acceptable: the athlete
  never reached the course.
- **A Kayak Cross heat never uses this status:** the whole heat leaves the list together, before
  the operator asserts the order, and leaving the set changes no `status` in a heat Phase
  (`heats: true`, §2.4; §7.1).

**Retraction** (`DECISIONS/ADR-015`; §4 INV-7). A cleared DNS, a deleted result or a finish moved to
the right bib reaches the server only as absence in a complete statement of the race: a row missing
from a TCP result push, or a row emptied in the XML snapshot. The domain layer turns that absence
into an explicit retraction:
- the retracted fields become `not-yet`, and the change is pushed like any other;
- `status` returns to what the on-course stream currently shows for the Attempt (`at-start`,
  `on-course`; where the Attempt left the list and the leave drew `left-without-finish`,
  that), else `not-started`;
- an on-course inference is never retracted by a result push.

**A stale finish is contradicted by the on-course stream** (§4 INV-2d). When the on-course stream
lists the bib running again, with the same start and no finish:
- `status` returns to `on-course`, `outcome` to `running`, and `placement`, `pairTotal` and
  `countingRun` to `not-yet`;
- rows carrying the contradicted finish stay unpresented — matched by `dtFinish` where the row has
  one, else by run time — until a row carries a different finish by the same comparison, a mark or
  a retraction, or the on-course stream shows a finish again; after a lift by the on-course stream
  they stay unpresented;
- the contradiction is surfaced as a `contradicted-finish` diagnostic (§7.1).

**A mark overrides a time.** A result row can carry a mark and a time at once. A row with a mark
presents `no-result`, whatever time it carries. **`no-result` is the presentation of the presented
`status`, not a field of the row:** `outcome` is `{ kind: 'no-result', status }` exactly when the
presented `status` is a result mark other than `non-ranked`, with that status's envelope; the row's
time, where it has one, is retained in the `outcome` slot and presented only where the mark is not
(a withheld stale mark, below).
*Server procedure for a row whose mark the guard refused: `DERIVATIONS.md` §11.22.*

**Duplicate finishes are surfaced, never resolved by us.** Two Attempts of one Phase presenting the
same finish `eventTime` raise a `duplicate-finish` diagnostic. A TCP row carries no finish time and
takes part only once the snapshot supplies its `dtFinish`; two rows with the same run time are a tie,
never a duplicate. The operator resolves it upstream.

**Marks.**
- `status` carries upstream's full result-mark vocabulary (`DERIVATIONS.md` §4.1): `non-ranked`
  raced and has a time, but is excluded from the ranking; `ral` is placed last, and placement says
  where; `dsq-r` and `dqb` are distinct disqualifications.
- **In a second run of a pair, a mark describes run 2 only.** The athlete keeps a combined placement
  from run 1, which `placement` and `pairTotal` carry independently of `status`. From the Attempt's
  first listing in run 2, staged or started, until a row of run 2 carrying its time or its mark
  restates them — `placement` and `pairTotal` at the TCP row, `countingRun` at the XML row — the
  values carried over from run 1 are `provisional: true` (§1.2).
- *Default for a mark left over from before a re-run: §9.5.*
- **`underReview`** is upstream's "under review" mark, shown as an asterisk on upstream's own output.
  It is first-class (maintainer answer Q7): clients show it on the scoreboard and in live results.
  It is independent of `provisional`: `underReview` means an official is holding the result,
  `provisional` that judging may still move it. Both can be true at once.

**`gates` is position-correct by construction.** The domain layer owns gate numbering
(`DERIVATIONS.md` §4.6), and a client never sees a raw gate string. `gates` has exactly the Phase's
course gate count. Where no course is configured, `gates` is `unavailable{not-configured}` (§2.12),
and `outcome.penaltySeconds` still carries upstream's own penalty sum. **A team boat's `penalty` is
the sum over its members, with `memberPenalties` alongside.** The crew cell stays blank until all
three members are judged. TCP carries only the sums, so `memberPenalties` is absent until the next
XML snapshot and present afterwards. A crew cell that is not the sum of its members is upstream's
own crew-level edit, presented as upstream states it and surfaced as a `member-sum-mismatch`
diagnostic.

**On-course facts.**
- **`courseOrder`** is upstream's on-course position: 1 is closest to the finish.
  `/api/oncourse` is ordered by it (§7.1). It is the only way to order Kayak Cross's four
  simultaneous competitors (`DECISIONS/ADR-009` addendum).
- **`timeToBeat`** is upstream's comparison with the leader: an unsigned **target** time on
  approach to a split or the finish, or a signed **delta** at a split, at the finish, or at the
  start of a second run; `holder` is the leader's short display name, organiser data. It is **not**
  a rank.
- Upstream's on-course rank field is not used for `placement`.

*Server procedure for the finish per discipline: `DERIVATIONS.md` §11.8.*

### 2.7 Standing

Assembled, not primary state, and never ranked by us (`DECISIONS/ADR-012`); §5 specifies the
assembly.

```ts
type Standing = {
  standingKey: string          // stable key of (scope, ageCategoryId) — §5
  classId: string              // the Phase's classId (§2.4), never the RaceId prefix (§2.3); on site published no earlier than its Phase (§5 step 1), on live carried by §8.3's PhasePut
  scope: { kind: 'phase'; phaseId: string }
       | { kind: 'pair'; firstPhaseId: string; secondPhaseId: string }
       | { kind: 'heat'; phaseId: string; heat: number }
       | { kind: 'classification'; phaseId: string }
  ageCategoryId: string | null // null = the whole class
  asOf: Timestamp
  entries: StandingEntry[]
  anomalies: Anomaly[]
}

type StandingEntry = {
  entryId: string
  bib: string
  rank: number | null          // relayed; age-category rank assembled — §5
  order: number | null         // null until placed
  result: Outcome | null       // the Attempt's outcome when it is a result; { kind: 'pending' } while pending or running; null for an untimed row (outcome unavailable{not-applicable}, §2.6) — §5
  pairTotalSeconds?: number | null // pair scope only: the combined result the placement is based on
  behindSeconds: number | null // this entry's ranked value minus the leader's; duration scopes only
  provisional: boolean
  underReview: boolean
  decidedIn?: string | null    // classification scope only: upstream's own round token (F, SF, 1/2, 1/4, T), verbatim, not a format; null until the snapshot states it — DERIVATIONS §4.10
}

type Anomaly =
  | { kind: 'order-disagreement'; entryId: string; aheadOfEntryId: string }
  | { kind: 'category-rank-disagreement'; entryId: string; assembled: number; upstream: number }
```

`anomalies` is an on-site diagnostic, served and pushed in §7 for the admin UI (a scoreboard ignores
it) and **never in §8.4**: the public `Standing` is serialised without the field.

**A standing is pushed only when its serialised form changes** (§5 step 1; INV-5 applied to a whole
resource). A running athlete's ticks never reach a standing: `result` is `{ kind: 'pending' }` while
the Attempt is on course, and the live time is read from the Attempt and the on-course set.

### 2.8 Source status

Diagnostic and admin-facing only; a missing source must not nag (maintainer answer A1).

```ts
type SourceStatus = {
  tcp: { state: ConnState | 'not-configured'; upstreamInstance: 'main' | 'backup' | 'offline' | null;
         timingClockOffsetSeconds: number | null }
  xml: { state: ConnState | 'not-configured'; lastRewriteDetectedAt: Timestamp | null }
  live: { state: 'connected' | 'retrying' | 'unreachable' | 'rejected' | 'not-configured';
          pendingResources: number; lastAcceptedAt: Timestamp | null;
          lastError: { code: string; at: Timestamp } | null }
}
type ConnState = 'connected' | 'reconnecting' | 'unreachable'
```

*Server procedure for the bridge's delivery to live: `DERIVATIONS.md` §11.9.*

**`tcp.state`** is `not-configured` when the process has no TCP source at all: no TCP host given,
no source attached and discovery off (an XML-only process). It is no fault and no state to nag
about (maintainer answer A1); admin and clients show it as "no TCP source". While discovery is on
and has found no host yet, or a host is set, the state is the connection's own (`reconnecting`
until the first connect). A TCP-bound write is refused as `upstream-disconnected` (§7.3).

**`upstreamInstance`** is the Canoe123 instance the TCP feed comes from, as every upstream message
states it. Switching to a backup instance is the timekeeper's manual work, the server re-pointed by
hand (maintainer answer Q8); automatic failover is **out of scope**.

**`xml.lastRewriteDetectedAt`** is the first detection of the change last read whole; a change still
under retry, or abandoned, is not reported until it is read whole, so the field dates the last
snapshot the reader delivered (the re-baseline's own read is reported on its response, §7.1).
**`xml.state`** is `connected` when the last poll found the file either unchanged since the last
whole read or read it whole (a fresh change still under retry counts); `reconnecting` when the last
poll failed, fewer than five in a row: the file missing, unreadable, or failing validation with a
stat unchanged since its detection (a wrong root, a save upstream never completed); `unreachable`
from the fifth consecutive failure. A well-formed file whose root closes but that names no race is a
valid read that states nothing: `connected`, `lastRewriteDetectedAt` advances, nothing presented
changes.

*Server procedure for when upstream writes the file and how it is read: `DERIVATIONS.md` §11.21.*

**`timingClockOffsetSeconds`** is the offset of Canoe123's timing clock from the server clock,
measured from upstream's once-a-second time-of-day message: a diagnostic only, never used to correct
anything (§1.2 `eventTime`).

### 2.9 Write request

```ts
type WriteRequest = {
  writeId: string
  target: { phaseId: string; bib: string; run: number; field: 'gate-penalty' }   // the only writable field, §7.3
  requestedValue: unknown
  submittedAt: Timestamp
  status: 'pending' | 'confirmed' | 'mismatched' | 'superseded'
  confirmedValue?: unknown
  confirmedAt?: Timestamp
}
```

- **`pending` persists until an echo of the same field, for the same run generation, is ingested:**
  `confirmed` if the echo matches, `mismatched` if it differs, `superseded` if a re-run replaces the
  targeted generation first (`DECISIONS/ADR-013`).
- No state is reached by the passage of time alone.

**A tablet renders only what the server pushes.** The domain layer applies the optimistic value in
the same step as it creates the `WriteRequest` and pushes both (§7.2); a client never shows a value
of its own before that push. Where the field already presents that value from an earlier pending
write, the `WriteRequest` is pushed alone (§4 rule 4). The client shows the write as `pending`,
distinctly, from the `WriteRequest`. **A lost echo counts as a failed write** (maintainer answer
A6): a write that stays `pending` is never shown as settled, is never cleared by the client on its
own, and is resolved with the user: re-submitted, or checked against Canoe123 by hand. No duration
triggers this; the client shows how long the write has been pending, measured as §2.6 measures age:
from its own receipt of the `pending` `WriteRequest` (the push, or the hydration that first
delivered it), on its injected clock. `submittedAt` is displayed as a timestamp, not subtracted from
the client's clock. After a reload the age restarts from the hydration, which can understate it but
never overstates it.

**`confirmed` describes the echo, not permanence.** A later change by a judge, an operator, or
upstream's own closure of the run is an ordinary later observation, visible on the field, and the
`WriteRequest` stays `confirmed`. Upstream's save from the on-course state overwriting a correction
made while the athlete was on course is prevented by §7.3 refusing every write until the run is
closed, not surfaced afterwards.

**Writes may target a closed Phase** (maintainer answer A2) and are accepted and tracked identically
to current-phase ones.

### 2.10 Durable workflow state: gate checks and flags

Penalty-check's own bookkeeping (`DECISIONS/ADR-016`): whether a judge has compared a displayed
penalty against the paper protocol, and the review requests judges raise on a gate. Neither is a
sport-domain fact. Both are stored on the server, shared by every tablet, and never cross to the
live tier.

```ts
type GateCheck = {
  attemptId: string; run: number; gate: number   // key
  checkedAt: Timestamp
  checkedBy?: string
  valueAtCheck: number | null   // the presented Gate.penalty the moment the check was made; null = not judged then
  status: 'verified' | 'stale'  // derived by the server at serialisation, never stored — see below
}

type GateFlag = {
  flagId: string
  attemptId: string; run: number; gate: number
  createdAt: Timestamp; createdBy?: string
  comment: string                // judge's free text: workflow, not domain state
  suggestedValue?: number        // integer seconds
  resolution?: { resolvedAt: Timestamp; resolvedBy?: string; note?: string }   // absent = open
}
```

**Keyed on the domain's own identity plus the run generation.** `attemptId` is `(phaseId, bib)`;
`run` is the Attempt's generation at the moment the check or flag was made.

**Staleness is derived by the server every time it is served or pushed.** A check's `status` is
`verified` when `valueAtCheck` equals the presented value of `Attempt.gates[gate].penalty` for that
Attempt and generation, and `stale` otherwise, where:
- `null` and `0` are distinct: a check made while the gate was unjudged is `stale` once it is judged
  clean, and a check made against `0` is `stale` once the gate is retracted to `null`;
- when `gates` is not `known`, the presented value is `null`;
- a team's penalty is the sum over its members, compared as a sum;
- a check whose `run` is not the Attempt's presented generation (`DECISIONS/ADR-013`) has nothing
  presented to equal and is `stale`, `valueAtCheck: null` included.

A gate's display state is then a lookup, the same on every tablet: `flagged` if an open flag exists,
else the check's `status` if a check exists, else `plain`.

**With the rest of the contract:**
- **Run generation** (`DECISIONS/ADR-013`): a new generation starts with no checks and no open flags;
  the old generation's remain readable under their own `run`.
- **Retraction and contradiction** (`DECISIONS/ADR-015`) never delete a check; its `status` follows
  the presented `null`.
- **A result moved to another bib** leaves the check with the bib it was made on; the receiving bib
  has no check. Re-pointing `entry` (INV-4) does not move a check either: it belongs to the Attempt,
  Phase and bib, not the person (`RULINGS.md` R-7). A re-bib or swap that leaves a bib in the race
  keeps its Attempt (§2.6), so the bib's checks and flags stay served under it, for whichever
  competitor the bib now carries.
- *Default for the checks and flags of an Attempt removed upstream: §9.6.*
- **The re-baseline** (§4) keeps every check and flag and recomputes `status` against the rebuilt
  values.
- **A late correction** changes the presented penalty; every check on that gate becomes `stale` and
  is pushed as such (§7.2).

**The store is keyed by `eventId`** (§2.2). Starting a new event, an explicit admin action, opens a
new, empty store; the previous event's file stays on disk and is never merged. A change of XML file,
of race day, or of upstream's own event id inside one event changes nothing here.

*Server procedure for the durability of checks and flags: `DERIVATIONS.md` §11.10.*

### 2.11 Worked example: the envelope through a finish

`Attempt` `K1M_BR2_6:9`, a second run that beats the first, with ranking on incomplete penalties
(values illustrative).

```ts
// t+0.0s — on-course finish-time transition. Our computation from on-course time + gates so far.
outcome:   { state:'known', value:{kind:'duration', runSeconds:82.36, penaltySeconds:0, totalSeconds:82.36},
             observedAt:'…T10:14:02.083Z', eventTime:'…T10:14:02.079Z',
             source:'tcp', confidence:'inferred', provisional:true }
status:    { state:'known', value:'finished', eventTime:'…T10:14:02.079Z', source:'tcp',
             confidence:'authoritative', provisional:false, … }

// t+0.3s — event-driven result push for this race (Current="Y"). A results-table observation now
// supersedes the inference (INV-2). Gate 14 is still blank, so it stays provisional.
outcome:   { …, source:'tcp', confidence:'authoritative', provisional:true }
placement: { state:'known', value:{ rank:3, order:3 }, source:'tcp', confidence:'authoritative',
             provisional:true }                       // the combined better-run rank
pairTotal: { state:'known', value:82.36, … provisional:true }

// t+2.1s — the judge enters gate 14 = 2. Upstream recalculates and pushes again.
outcome:   { value:{…, penaltySeconds:2, totalSeconds:84.36}, provisional:false, … }
placement: { value:{ rank:4, order:4 }, provisional:false, … }

// t+~35s — the XML snapshot is rewritten with the same row. TCP has stayed connected since t+2.1s,
// so the tcp observation remains presented (INV-2). No change, no push.

// Run 1's Attempt "K1M_BR1_6:9" is untouched throughout (INV-1). Its own fields are never mentioned
// by run 2's messages.
```

### 2.12 Course (#165)

A course layout, referenced by Phases, not owned by one: several races run on one course.

```ts
type Course = {
  courseId: string                       // Canoe123 course number — [D] xml only
  eventId: string
  layout: Observed<string>               // upstream's layout string, one char per element
  gates: Observed<{ number: number; kind: 'downstream' | 'upstream' }[]>
  slots: Observed<{ slot: number; kind: 'gate' | 'start-ramp' | 'roll-zone'; gateNumber?: number; caption?: string }[]>
  sectorEndsAfterGate: Observed<number[]>
  splitsAfterGate: Observed<number[]>
  captions: Observed<string[]>           // [D] tcp only, current course only
}
```

**The layout string is the single truth**; everything else is derived from it (`DERIVATIONS.md`
§2.3):
- **Gates:** `N` is a downstream gate and `R` an upstream gate.
- **`S` marks a sector boundary**, not a split.
- **`I` marks a split (intermediate) timing point**, not a sector. An unarmed split (upstream reports
  arming separately) yields no split times.

- **Gate count comes from the layout. Upstream's transmitted gate count is ignored.**
- A Phase whose course has an empty layout has `Course.gates` as `unavailable{not-configured}`, and so
  does its Attempts' `gates` (§2.6).
- **Only the snapshot carries course numbers.** TCP describes only the currently selected course,
  without its number and without naming a race; it need not be any running Phase's course. The core
  finds it by its gate string and refreshes only its `captions`, which only TCP sends; `layout` and
  `sectorEndsAfterGate` are the snapshot's alone and are never derived from TCP (the match:
  `DERIVATIONS.md` §2.3).
- **`sectorEndsAfterGate` is strictly increasing.** A sector that ends after a non-gate slot (the
  Cross roll zone) ends after the last gate before it, and an end equal to its predecessor is not
  repeated; the slot itself is in `slots`.
- **`D` is the Kayak Cross start ramp and `E` the roll zone.** Each is a **judging slot**: it counts
  in upstream's transmitted gate count and in the width of every gate string, and it carries a
  judging cell, but neither advances the gate number. `Course.slots` lists every slot in layout
  order with its kind and, for a gate, its number; `Course.gates` lists gates only. Gate strings are
  parsed per slot (`DERIVATIONS.md` §4.6).

---

## 3. State machines

### 3.1 `Phase.status`

Canoe123's 14-value race status is collapsed into a closed set by the server, never by a client.

```ts
type PhaseStatus =
  | 'scheduled' | 'running' | 'paused' | 'unofficial' | 'official' | 'revised'
  | 'protested' | 'postponed' | 'cancelled' | 'other'
```

| Closed value | Canoe123 race status values mapped |
|---|---|
| `scheduled` | 0 Scheduled, 1 Start list, 8 Getting ready, 12 Rescheduled |
| `running` | 3 In progress |
| `paused` | 2 Delayed, 11 Interrupted |
| `unofficial` | 4 Unofficial, 9 Unconfirmed |
| `official` | 5 Official |
| `revised` | 6 Revised |
| `protested` | 10 Protested |
| `postponed` | 13 Postponed |
| `cancelled` | 7 Cancelled |
| `other` | any value outside the 14 |

**Legal transitions:**
- `scheduled → running`, `running ⇄ paused`, `running → unofficial`;
- `unofficial ⇄ revised`, `unofficial → official`, `official → revised` (without passing back
  through `unofficial`);
- any state `→ protested`, and `protested → unofficial | official`;
- `scheduled → cancelled | postponed`.

No state is final.

**A client must never infer a correction from this field:** upstream sets it only by operator
action, and penalty corrections never touch it. A Phase's results changed when an Attempt's
`outcome`, `gates` or `placement` presents a newer observation.

### 3.2 `Attempt.status`

- **The normal path:** `not-started → at-start → on-course → finished`.
  - `not-started` is presented from the first results-table row that names the Attempt, a
    start-list row included, with that row's envelope (`provisional: false`): the floor every later
    status is read against, and what a retraction or an unstaging returns to. `status` is `not-yet`
    only for an Attempt no row and no listing has named.
  - `at-start`: staged in the start gate, armed for the start impulse and not yet started.
  - `not-started → on-course` directly is legal too, when staging is not observed.
  - `not-started → finished`, when a result row states a finish for an Attempt never listed on course:
    a timed row after an outage or a cold start (`DERIVATIONS.md` §0.3, §4.1: empty mark with a time
    means `finished`), an untimed row (§2.6), or a Kayak Cross result whose heat's listing was missed
    (`DERIVATIONS.md` §4.2).
  - `at-start → not-started`, when the Attempt leaves the list with no start standing at the leave:
    unstaged before any start, or after the stream withdrew its start (`DERIVATIONS.md` §4.1).
  - `left-without-finish → at-start | on-course`, when upstream lists it again in the same
    generation; this is also what makes a false leave under `DERIVATIONS.md` §4.1's leave rule
    harmless.
  - `on-course → at-start`, when the start impulse is deleted: the listing carries no `dtStart` and
    no clock (`DERIVATIONS.md` §4.1); the generation's recorded start is kept, and a start given
    again is a start correction (§2.6), not a new generation.
  - `at-start → finished`, when the listing carries a `dtFinish` and no `dtStart`: a finish impulse
    with no start (`DERIVATIONS.md` §4.1); the generation's recorded start, if any, is kept.
- **No-results:**
  - `not-started | at-start → dns`;
  - `on-course → dnf | dsq | dsq-r | dqb | cap | ral | other`;
  - `not-started → cap`, `on-course → dns` and `finished → dns | dnf`, when a result row of the
    same generation states the mark: the operator types a mark the on-course stream does not show
    (recorded: `CAP` on a competitor unstaged before any start; `DNS` typed on a competitor on
    course, then withdrawn; a time replaced by `DNS` in a Kayak Cross time trial and by `DNF` in
    slalom). The row's time, if any, is retained as §2.6 says.
- **Left without a finish** (§2.6; never a Cross heat):
  - `on-course → left-without-finish`, when the Attempt leaves upstream's on-course list with a
    start and no finish standing at the leave;
  - `left-without-finish → dns | dnf | dsq | dsq-r | dqb | cap | ral | other`, when the mark arrives;
  - `left-without-finish → finished`, when a finish is recorded afterwards (a manually entered
    finish).
  - `finished → at-start | on-course`, when the on-course stream withdraws a finish it alone had
    stated and no results-table row has recorded (§2.6): the next listing of the Attempt carries no
    `dtFinish` (`DERIVATIONS.md` §4.1; slalom and the Cross time trial alike). No diagnostic. A
    start correction (§2.6) is no transition of its own: the listing's status is this section's.
- **Post-finish decisions and corrections:**
  - `finished → non-ranked | dsq | dsq-r | dqb | ral | other`;
  - any no-result status `→ finished`, when a mark is withdrawn.
- **Retraction and contradiction** (`DECISIONS/ADR-015`):
  - `finished → on-course`, on a contradicted finish (§2.6; §4 INV-2d);
  - `finished | non-ranked` or any no-result status `→ not-started | at-start | on-course |
    left-without-finish`, on a retraction (§2.6; §4 INV-7): the target is what the on-course stream
    currently shows — its latest inference for the generation, so `left-without-finish` where the
    leave drew it, whichever of the leave and the retracted row came first — else `not-started`.
- **Re-run** (`DECISIONS/ADR-013`): `finished` or any no-result status `→ at-start | on-course`,
  **only together with a `run` increment.** This is the one transition that retracts known facts. It
  is explicit and observed, never inferred from omission.

**Monotonic within a run generation** (§4 INV-1). A message that does not mention this Attempt never
reverts its status.

---

## 4. Merge and time invariants

Invariants a merge implementation must satisfy, not an algorithm. A **scope snapshot** is a
complete statement of one race's results table. Exactly two messages are scope snapshots: a TCP
result push, for the race it names, and an XML snapshot, for every race in it.

*Server procedure, the four kinds of observation: `DERIVATIONS.md` §11.11.*

- **INV-1 (monotonic knowledge against omission, per run generation).** A field's `state` never
  regresses from `known` to `not-yet` or `unavailable` because a message **omits** it. Omission is:
  a non-snapshot message that does not mention the field, a source that is missing or disconnected,
  or a scope snapshot of *another* race. Merge is per field, never whole-object. Two things are not
  omission and do retract, explicitly and pushed: a scope snapshot's stated absence (INV-7) and a
  new run generation (`DECISIONS/ADR-013`).
- **INV-2 (precedence).** The domain layer retains the latest observation *per source* for each field.
  The presented value is chosen as follows:
  *Server procedure for rules 1 to 3: `DERIVATIONS.md` §11.12.*

  4. **`operator-write` sits outside rules 1–3.**
     - **`provisional: true`** is an optimistic write awaiting one specific echo (§2.9), presented
       the instant it is submitted. The next results-table observation of that field, for that run
       generation, supersedes it. **An echo is an observation that changes its source's retained
       value of the field or states the requested value;** a re-delivery of what the source already
       held is none (INV-5), so a rotation, or a row re-pushed for another field's sake, leaves the
       write `pending`. From `xml` it must also pass INV-2c's guard against the write's
       `submittedAt`. The comparison is the target gate's cell (`DERIVATIONS.md` §6). **A retraction
       (INV-7) is such an observation of every field it retracts:** it displaces the write's
       presentation and an assertion alike, and resolves a pending write `mismatched` with no
       `confirmedValue` (`RULINGS.md` R-13). A removal of the Attempt (INV-7, an absent XML row)
       resolves it the same way, in the removal's unit and before it.
       **The presented value under this rule is a whole `gates` vector:** the vector presented from
       rules 1–3 with the target cell replaced by the requested one, `source: operator-write` on the
       envelope (`gates` keeps the course's count, §2.6; the vectors' one-cell `gates` are one-gate
       courses). Where no vector is `known` at submission, the base is the course's gates with every
       cell `null` (a default; a write is refused without a course, §7.3).
       *Default for several writes pending on one Attempt: §9.7.*
     - **`provisional: false`** is an assertion with no echo expected, such as a direct correction
       against the cloud store after the on-site session ended (§8.5). It is superseded by a later
       assertion of the same kind, or by a results-table observation that **changes** its own
       source's retained value after the assertion. A re-delivery of the value that source already
       held never displaces an assertion (INV-5).
- **INV-2b (disagreement is surfaced, never silently adopted).** A retained, non-presented
  observation that disagrees with the presented one after both have settled is surfaced as the
  admin diagnostic `source-disagreement` (the `Diagnostic` block below). It never changes the
  presented value by itself. There is no re-query.
  *Server procedure for when it is raised and cleared: `DERIVATIONS.md` §11.28.*
- **INV-2c (content age across sources).** *Server procedure: `DERIVATIONS.md` §11.23.*
- **INV-2d (the on-course stream contradicts a stale finish).** *Server procedure: `DERIVATIONS.md` §11.13.*
- **INV-7 (a scope snapshot's stated absence is a retraction).** For an Attempt whose presented
  result fields came from results-table observations, a scope snapshot of its race that states no
  result is a retraction observation:
  - *Server procedure for absence in a TCP result push: `DERIVATIONS.md` §11.14.*
  - *Server procedure for a present XML row that states no result: `DERIVATIONS.md` §11.15.*
  - *Default for an absent XML row, the Attempt's removal: §9.8.*
  - *Default for a wholly empty XML table: §9.9.*
  - *Default for a race absent from the schedule, the Phase's removal: §9.10.*
  - **Never retracted:** an on-course inference, `entry`, `bib`, `startOrder`, `heat`, `startLane`,
    `run`, or a field whose Attempt was never present in a results-table observation.
  - *Server procedure for the content-age guard on XML retractions: `DERIVATIONS.md` §11.24.*
  - A retraction is an explicit observation with its own ingest sequence, pushed as `not-yet`
    values: a cleared DNS, a deleted result, or a finish moved to the right bib.
- **INV-3 (`unavailable` is asserted, never defaulted).** `unavailable{reason}` is set only by an
  explicit determination that the fact cannot be supplied, or does not apply. It is never the default
  for "this message did not include the field".
- **INV-4 (identity bindings carry the same envelope).** `Attempt.entry` is `Observed`, like any other
  field. A correction to who raced under a bib is an ordinary `known → known` change, whether
  upstream's (a re-bib or swap that leaves the bib in the race, §2.6, INV-7) or an operator's
  (§8.5). The Attempt, its run generation and its checks stay with the bib.
- **INV-5 (idempotent supersession).** Re-delivering an identical observation, with the same `value`
  from the same source for the same run generation, is a no-op for what is presented and triggers no
  client-visible notification where that value is already presented from that source. **The
  re-delivery is still an observation in its own right:** it takes its own ingest sequence and, on
  `tcp`, continuity since its own ingestion (rule 2), so a value TCP re-sends after a reconnect —
  the connect burst, a rotation — regains precedence over an `xml` value that displaced it during
  the outage; that is an envelope change and is pushed, with the re-delivery's envelope,
  `observedAt` included (where the value is already presented from that source nothing of the
  retained envelope changes). `Phase.date` is assigned once and is never re-derived.
  *Server procedure for the content age a re-delivery keeps or advances:
  `DERIVATIONS.md` §11.29.*
- **INV-6 (ordering is a monotonic ingest sequence, never the wall clock).** Every "later" or "newer"
  above is defined over an internal, strictly increasing sequence, assigned at the ingest boundary
  together with `observedAt` (for an XML unit `observedAt` is its detection, `DERIVATIONS.md` §0.3,
  and its sequence its apply, so the two need not run together), never by comparing `observedAt`
  values. A clock jump cannot reorder a merge decision. The sequence is exposed on the wire only as
  `seq` (§1.6).

**Diagnostics** (INV-2b). The six kinds, each with the fields the rule that raises it records.
All six are admin-facing: served by `GET /api/diagnostics` (§7.1), the same audience as
`SourceStatus`, and pushed as `diagnostics.updated` (§7.2); never on the live tier, and never
rendered by a scoreboard. A diagnostic carries no envelope of its own: it is a derived admin fact,
not an observation.

```ts
type Diagnostic =
  | { kind: 'source-disagreement'; attemptId: string; field: string; sources: SourceTag[] }          // INV-2b
  | { kind: 'contradicted-finish'; attemptId: string; finishTime: Timestamp | null; runSeconds: number }   // INV-2d
  | { kind: 'duplicate-finish'; phaseId: string; finishTime: Timestamp; bibs: string[] }           // §2.6: the shared finish eventTime
  | { kind: 'stale-mark'; attemptId: string; run: number; mark: ResultMark }                       // §2.6: the mark not presented
  | { kind: 'member-sum-mismatch'; attemptId: string; gate: number; crew: number; members: (number | null)[] }   // §2.6
  | { kind: 'unparseable-cell'; attemptId: string; source: 'tcp' | 'xml'; slot: number; text: string }           // §1.3: slot = Course.slots[].slot
```

**The operator re-baseline** (`DECISIONS/ADR-015`; §7.1) clears what no message will: a stale row
upstream keeps sending, or a half-correction that never completed. The re-baseline, per Phase or
per Event:
1. discards every retained upstream observation (`tcp` and `xml`), every contradiction record and
   every diagnostic for the scope's result fields: `status` marks, `outcome`, `gates`, `splits`,
   `faults`, `placement`, `pairTotal`, `countingRun`, `underReview`, `qualified`. Identities,
   `entry`, `bib`, `startOrder`, `heat`, `startLane`, `run`, every gate check and flag (§2.10) and
   every `WriteRequest` survive; a pending write stays pending, and a check's `status` is recomputed.
   A classification Phase's rows (§2.4) survive too, with their `decidedIn`: step 2's read replaces
   them as any snapshot does, under INV-2c's guard (`DERIVATIONS.md` §4.10, §10 item 52 (b));
2. reads the current XML snapshot, validated, and ingests it as a scope snapshot with a fresh ingest
   sequence. *Server procedure for its content age: `DERIVATIONS.md` §11.25.* An absent row's
   removal (INV-7) still counts every `tcp` delivery that named the Attempt: step 1 discards a row's
   result values, not its identity and lifecycle `status` observations (`DERIVATIONS.md` §10
   item 38 (l)). If no valid snapshot can be read, the action fails with `409 source-unavailable`
   and changes nothing: the read precedes step 1, and steps 1 and 2 reach the core as one ingest
   unit, the `rebaseline` event followed by the snapshot's elements, so the discard and the rebuild
   are one step and `scope.replaced` goes with it;
3. lets the on-course stream and the next TCP push of each race in scope refill the `tcp` slots;
   until then the `xml` observation is presented (rule 2);
4. pushes the whole scope to every on-site client as `scope.replaced` (§7.2), and to live as a Phase
   replace (§8.3).

The re-baseline is an event in the ingest sequence. It asserts no value of its own: every presented
value still carries `tcp` or `xml`. Its snapshot can capture half a correction; the response reports
the snapshot's write time, and the action is safe to repeat once the correction is complete.

The re-baseline is an admin action only; venue boards do not expose it. While a half-correction
stands, clients present what upstream states, with no hiding and no marking. The upstream
operator's own remedy is to force an XML save in Canoe123 after the correction; the file watch picks
up the new snapshot within one poll interval, and it applies as a scope snapshot under INV-7.

*Server procedure for determinism: `DERIVATIONS.md` §11.16.*

---

## 5. Standing assembly

Standings **relay** Canoe123's own order and rank. They are assembled identically on both tiers, and
no tier ranks (`DECISIONS/ADR-012`).

1. **Scopes.** Each class publishes:
   - one `phase` standing per race Phase;
   - one `pair` standing per second-run Phase, keyed by the second Phase;
   - one `heat` standing per heat of a heat Phase;
   - one `classification` standing per classification Phase.

   Each duration-scored `phase` or `pair` standing is published twice: once for the whole class, and
   once per age category its entries carry. **The categories are the `ageCategoryId`s (§2.5) of the
   standing's entries, placed or unplaced (steps 2, 3), never the list `Class.ageCategories`
   (§2.3):** an entry whose category the class does not list has its category's standing, a listed
   category with no entry has none until its first entry, a category whose only entries are unplaced has its
   standing, and an entry whose `ageCategoryId` is not `known` is in no category standing.

   `standingKey = "<scope.kind>:<phaseId>[:<heat>]/<ageCategoryId | 'all'>"`, with `phaseId` being the
   second Phase for a pair. **A `pair` standing exists once the second Phase's `pair.siblingPhaseId`
   is known**, that is stated on the Phase (§2.4): its scope names both Phases. Until the schedule
   names the first run (a TCP-first cold start), `siblingPhaseId` is `null` (`DERIVATIONS.md` §2.1)
   and the combined placement is on the Attempts and in the second Phase's `phase` standing only.
   *Checker condition for the conformance vectors' `pair` and class: `TEST-ARCHITECTURE.md` §3.6.4.*
   **`asOf`** is the ingest time of the latest observation that changed the standing as serialised;
   for a classification, the latest scope snapshot that changed its rows (§2.4,
   `DERIVATIONS.md` §4.10), not a snapshot re-sending the same rows and not an emptied table, which
   leaves the Standing as last built (`RULINGS.md` R-3). **A standing is first published at its
   first entry:** before one, its key is known and nothing is sent, and §7.1's hydration lists it
   only once it has been published. A standing emptied afterwards (a retraction, a re-run) stays
   published, empty, its emptying being a change. **On site, no earlier than
   its Phase:** a Phase exists once its class is known (§1.6) and the standing's `classId` is the
   Phase's (§2.7), so a standing whose first entry is a running athlete at a TCP cold start waits for
   the race's `Results` message or the snapshot (§1.6's window), and within that unit the Phase's
   creating message precedes its standing's.
   **A standing is pushed only when its serialised form changes** (§2.7): an entry added or
   removed, or an entry's `rank`, `order`, `result`, `pairTotalSeconds`, `behindSeconds`,
   `provisional`, `underReview` or `decidedIn`, or `anomalies`.
2. **Whole-class entries.**
   - Each Attempt of the Phase with a `known` `placement` (upstream ranks the row, §2.6) is an
     entry, with that `placement`'s `rank` and `order`. An untimed row's entry (§2.6: `outcome` is
     `unavailable{not-applicable}`) has `result: null` and `behindSeconds: null`; a client shows its
     placement and no time.
   - Entries sort by `order`.
   - In a heat Phase's `phase` standing, entries sort by `(heat, order)`, as upstream does.
   - For a `pair`, the Attempts are the second Phase's. Their placement is already the combined one,
     and upstream pushes it as soon as the *first* run changes. `result` is the second run's own
     outcome when it is a result, and `{ kind: 'pending' }` while the second run is pending or on
     course; `pairTotalSeconds` is `pairTotal`.
   - A `classification` takes its rows from the classification Phase's rows (`DERIVATIONS.md` §4.10);
     on the live tier, from the classification push (§8.3), which carries them already placed.
3. **Unplaced entries** — Attempts presenting an outcome other than `pending` or `running`, or a
   mark, and no placement; start-list rows and running athletes are not entries — are listed after
   all placed ones, with `rank: null`, `order: null`. They are
   ordered by `status`, in the declaration order of `AttemptStatus` (§2.6), then by `bib`, compared
   numerically where both bibs are integers and as strings otherwise. This order is deterministic and
   carries no ranking meaning.
   - There is **no server-computed display rank**.
   - Relayed marks keep upstream's placement. A `ral` athlete is placed last. A second-run `dns` keeps
     the combined placement from run 1.
4. **Age-category entries** (maintainer answer Q3; `DECISIONS/ADR-014`; `RULINGS.md` R-1, R-20).
   Take the whole-class standing's entries whose Entry has this `ageCategoryId`, placed and
   unplaced, in the class standing's order. Then:
   - a placed entry's `order` is its position among the category's placed entries, and its
     `rank` equals its `order`: Canoe123's own category numbering, which numbers entries tied on
     class rank consecutively, in class order;
   - an unplaced entry (step 3) has `rank: null` and `order: null` and is listed after every
     placed one, in step 3's order, as on a printed result list.

   *Example.* Bibs 53 and 54 share class rank 43 and are the category's fifth and sixth placed
   entries: category ranks 5 and 6. Bib 64, `DNF`, has no class rank: it follows the placed entries
   with `rank: null`.

   When the snapshot's category rank of a placed entry arrives and differs from the assembled one,
   a `category-rank-disagreement` anomaly is recorded and the assembled rank stays presented.
   *Server procedure for when the comparison is made: `DERIVATIONS.md` §11.26.*
5. **`provisional`** is `true` if any of the entry's Attempt's `outcome`, `placement` or
   `pairTotal` is provisional (§1.2). **`underReview`** is copied from the Attempt's `underReview`.
6. **`behindSeconds`** is the entry's ranked value minus the first-ordered entry's, for duration
   scopes, and `null` otherwise. **The ranked value is the value the entry's placement is based
   on:** `pairTotal` for an entry of a second-run Phase, in its `phase` standing and in the `pair`
   standing alike (its placement is the combined one, step 2, `DERIVATIONS.md` §4.7), and
   `result.totalSeconds` otherwise. `behindSeconds` is `null` for entries without a numeric ranked
   value: an unplaced entry (step 3) and an untimed row's entry (step 2), in a second-run Phase too.
   **It is never negative:** where the entry's value is smaller than the first-ordered entry's it
   is `null`.
7. **Anomaly check** (`order-disagreement`). *Server procedure: `DERIVATIONS.md` §11.27.*
   Anomalies go to the admin audience only and never reorder anything. **The live tier assembles
   standings without step 7 and without step 4's check**, and serves no anomalies (§2.7, §8.4).

---

## 6. Derivability ledger

*Server-side ledger of what today's sources can and cannot supply: `DERIVATIONS.md` §11.17.*

**How a deployment sees which sources it has:** through `SourceStatus` (§2.8), and through
`unavailable{reason}` and `provisional` on the specific values affected. There is never a
spectator-facing banner (maintainer answer A1).

---

## 7. On-site contract — c123-server ↔ scoreboard / penalty-check

This contract serves clients that display *this* timing system (`DECISIONS/ADR-007`). It uses
Canoe123-native tokens directly: `format`, and `phaseId` equal to `RaceId`. **There is no
authentication:** the venue LAN is trusted (`CONSTRAINTS.md` §1.2).

**A page from another origin calls only the routes of boards and tablets** (c123-server#540). A
board or a tablet is often served from another origin than the on-site server: another host, another
port, or a file. A request is *from another origin* when it carries an `Origin` header that is
`null` or whose host and port differ from the request's `Host`. A request without `Origin`, or with
the server's own, comes from the server's own origin. The admin UI is served by the server itself
(`/`, `/admin-ui`), so its requests always do.

| Routes | A request from another origin |
|---|---|
| The reads of boards and tablets: `GET /api/discover`, `GET /api/events/current`, `GET /api/classes/{classId}/phases`, `…/entries`, `…/standings`, `GET /api/phases/{phaseId}/attempts`, `…/checks`, `GET /api/oncourse`, `GET /api/writes/{writeId}`, `GET /health` | answered, with `Access-Control-Allow-Origin: *`. A preflight allows `GET` and no request header |
| The tablet's writes (§7.3, §7.4): `POST /api/attempts/{phaseId}/{bib}/penalty`, `PUT` and `DELETE /api/attempts/{phaseId}/{bib}/checks/{gate}`, `POST /api/attempts/{phaseId}/{bib}/flags`, `POST /api/flags/{flagId}/resolution` | answered, with `Access-Control-Allow-Origin: *`. A preflight allows `POST`, `PUT`, `DELETE` and the headers `Content-Type` and `Idempotency-Key` |
| The streams `/ws` and `/ws/client` | accepted; an upgrade's `Origin` is not checked |
| Every other route: the operator's `GET /api/sources`, `GET /api/diagnostics` and `POST /api/rebaseline`, and the routes outside the contract that read or change the server's own settings (the live address and key, client records and assets, the XML source, the event: `/api/admin/…`, `/api/clients…`, `/api/broadcast/refresh`, `/api/config/…`, `/api/logs`; `ARCHITECTURE.md` §8, `RULINGS.md` R-26, R-30) | refused with `403 forbidden` before the route acts, its preflight too. No answer of these routes carries an `Access-Control-*` header. A route added later belongs to this row unless the table names it |

This is not authentication. A program other than a browser sends any `Origin` or none, and the
network at the venue is trusted as before (c123-server#332).

**Tier-specific serialisation.** `Person.birthDate` is replaced by `birthYear: number | null`, and
`Event` is served without `organiserId` (§2.1, §2.2). Every other shape is exactly §2's.

```ts
type OnsitePerson = Omit<Person, 'birthDate'> & { birthYear: number | null }   // null: neither a birth date nor a year entered upstream (DERIVATIONS `birthDate`)
type OnsiteEntry = Omit<Entry, 'members'> & { members: Observed<OnsitePerson[]> }
type OnsiteEvent = Omit<Event, 'organiserId'>
```

### 7.1 Hydration (REST, snapshot)

Every response except `/api/sources` carries `asOfSeq: number` (§1.6) at the top level.

| Method & path | 200 body | Error |
|---|---|---|
| `GET /api/events/current` | `{ asOfSeq, event: OnsiteEvent, classes: Class[], courses: Course[], pendingPhaseIds: string[] }`: `pendingPhaseIds` the `phaseId`s observed whose class is not yet known (§1.6); a client hydrates their Attempts as it does a listed Phase's | `404 event-not-found` |
| `GET /api/classes/{classId}/phases` | `{ asOfSeq, phases: Phase[] }` | `404 class-not-found` |
| `GET /api/classes/{classId}/entries` | `{ asOfSeq, entries: OnsiteEntry[] }` | `404 class-not-found` |
| `GET /api/phases/{phaseId}/attempts` | `{ asOfSeq, attempts: Attempt[] }`: every Attempt of the `phaseId`, a Phase whose class is not yet known included (§1.6) | `404 phase-not-found`: a `phaseId` the server does not hold, never observed or removed (§2.4) |
| `GET /api/classes/{classId}/standings` | `{ asOfSeq, standings: Standing[] }`: every published scope of §5 (step 1: from its first entry), for the whole class and per age category | `404 class-not-found` |
| `GET /api/oncourse` | `{ asOfSeq, attempts: Attempt[], featuredByUpstream: string \| null, asOf: Timestamp \| null }`: **every Attempt upstream currently lists on its on-course list**, across every running Phase, whatever its `status` (`at-start`, `on-course`, `finished` or a mark; membership below). `asOf` is the ingest time of the unit at which the set last changed — membership, order or `featuredByUpstream`: a listing, `oncourse-empty`, or the TCP message at which a leave was derived (`DERIVATIONS.md` §4.1) — `null` before any; a listing that changes nothing does not move it, so this response and the last `oncourse.updated` agree (§1.6); liveness is §7.2's heartbeat, never `asOf`. **Ordered by `courseOrder` ascending**; Attempts without one come last, by `startOrder`. Plural; an empty array is valid. `featuredByUpstream` is the `attemptId` Canoe123 itself currently features on its TV output, or `null` (`DERIVATIONS.md` §4.8). Kept current by `oncourse.updated` (§7.2) | — |
| `GET /api/phases/{phaseId}/checks` | `{ asOfSeq, checks: GateCheck[], flags: GateFlag[] }`: every check and flag of the Phase's existing Attempts, all run generations, `status` derived at serialisation (§2.10) | `404 phase-not-found`: a `phaseId` the server does not hold, as the attempts row |
| `GET /api/sources` | `SourceStatus`, unwrapped | — |
| `GET /api/diagnostics` | `{ asOfSeq, diagnostics: Diagnostic[] }`: every current diagnostic, of the six kinds of §4's `Diagnostic`. Admin audience only | — |
| `POST /api/rebaseline` | body `{ "scope": { "kind": "phase", "phaseId": string } \| { "kind": "event" } }`. `200 { asOfSeq, scope, snapshotWrittenAt, snapshotDetectedAt, attempts: number }`: the operator re-baseline (§4). `snapshotWrittenAt` is the snapshot file's modification time as the filesystem reports it, `snapshotDetectedAt` the ingest time of the re-baseline's own read of the file (§4 step 2), not `xml.lastRewriteDetectedAt`; both are present on `200`. `attempts` counts the Attempts of the scope after the re-baseline: `0` where the read removed the scope's Phase (§2.4), which then sends `phase.deleted` and no `scope.replaced`. Admin audience only; safe to repeat | `404 phase-not-found`; `409 source-unavailable` with `details.reason` (§1.4) |

The `200` bodies, normatively (the table is the reading version):

```ts
type EventCurrentResponse = { asOfSeq: number; event: OnsiteEvent; classes: Class[]; courses: Course[]; pendingPhaseIds: string[] }
type ClassPhasesResponse = { asOfSeq: number; phases: Phase[] }
type ClassEntriesResponse = { asOfSeq: number; entries: OnsiteEntry[] }
type PhaseAttemptsResponse = { asOfSeq: number; attempts: Attempt[] }
type ClassStandingsResponse = { asOfSeq: number; standings: Standing[] }
type OnCourseResponse = { asOfSeq: number; attempts: Attempt[]; featuredByUpstream: string | null; asOf: Timestamp | null }
type PhaseChecksResponse = { asOfSeq: number; checks: GateCheck[]; flags: GateFlag[] }
type SourcesResponse = SourceStatus
type DiagnosticsResponse = { asOfSeq: number; diagnostics: Diagnostic[] }
type RebaselineScope = { kind: 'phase'; phaseId: string } | { kind: 'event' }
type RebaselineRequest = { scope: RebaselineScope }
type RebaselineResponse = { asOfSeq: number; scope: RebaselineScope; snapshotWrittenAt: Timestamp;
                            snapshotDetectedAt: Timestamp; attempts: number }
```

**Which competitor to feature** is a presentation decision (`ARCHITECTURE.md` §2). The default the
maintainer named is the first Attempt in this list, the athlete next to pass the finish;
`featuredByUpstream` is an optional alternative, never the default.

Membership of the on-course set is tracked from the on-course stream; the set is upstream's list.
- An Attempt enters the set when upstream first lists it.
- An Attempt leaves the set only when upstream stops listing it: at closure, upstream's
  auto-complete delay after a finish (a venue setting, typically about 20 s; **no client may assume
  a fixed value**); when the operator removes it; when a heat leaves; or on upstream's explicit
  "course empty" message. **A finish does not remove it:** a finisher stays listed, with `status:
  finished` or a mark, until closure. The `oncourse.updated` that drops the Attempt is the closure
  signal of §7.3's write rule and INV-2's `gates` exception. How long a finisher stays *displayed* is
  the client's policy (`ARCHITECTURE.md` §2), never read from the set.
- **In slalom and in a Kayak Cross time trial**, an Attempt that leaves the set with no finish
  recorded becomes `left-without-finish` (§2.6; `RULINGS.md` R-23). It is never inferred as DNF.
- **In a Kayak Cross heat**, leaving the set never changes `status`: a heat leaves together, before
  the operator has asserted the order, and stays `on-course` until that assertion arrives through its
  result row (`DERIVATIONS.md` §4.1, §4.2).

### 7.2 Live updates (WebSocket `/ws`, delta)

Every message carries `seq` (§1.6).
- `attempt.updated`, `phase.updated`, `entry.updated` and `class.updated` carry the entity's id under
  its own key (`attemptId`, `phaseId`, `entryId`, `classId`) and, under `fields`, only the changed
  fields. An omitted field is untouched, never reset. A run-generation change is sent as explicit
  `not-yet` values (INV-1). The message that creates an id (§1.6) carries the whole resource in
  `fields`, its structural fields included (`phaseId` and `bib` of an Attempt, `classId` of an Entry,
  a Phase's format-derived fields); no later message restates identity.
- `standing.updated`, `course.updated`, `write.updated` and `sources.updated` carry the whole resource,
  under `standing`, `course`, `write` and `sources`.
  `standing.updated` is sent only when the standing's serialised form changed (§2.7), never for a
  running athlete's ticks.
- **Liveness.** `sources.updated` is re-sent at least every `heartbeatSeconds` (a named server
  constant, 10 s) even when `SourceStatus` is unchanged: it is the stream's heartbeat, and the one
  message exempt from INV-5's no-op rule. A client that receives nothing for two heartbeat intervals
  treats the connection as dead: it marks everything it shows as stale, never clears it, and repeats
  §1.6's handshake.
- **`check.updated`** carries `{ attemptId, run, gate, check: GateCheck | null }`, whole; `null` means
  the check was removed. It is sent on every check write and **whenever a check's derived `status`
  changes** because the presented gate penalty changed (§2.10). **`flag.updated`** carries the whole
  `GateFlag` under `flag`. Neither is ever sent on the live tier (§8.4). *Default for an Attempt
  created over checks and flags the store already holds: §9.12.*
- **A retraction** (§4 INV-7) or a contradiction (INV-2d) is sent as `attempt.updated` with explicit
  `not-yet` values, never by omission.
- **`attempt.deleted`** carries `{ attemptId }`: upstream removed the Attempt (§2.6, §4 INV-7;
  `RULINGS.md` R-6), and the client removes it and its standing entries. It is the only message for
  that Attempt in its unit; the unit's `write.updated` of a pending write of it (resolved
  `mismatched`) precedes it and the `standing.updated` of each Standing that held it follows it. No
  `check.updated` is sent: a client drops the Attempt's checks and flags with it, and the store keeps
  them (§2.10). The shape is §8.4's. A removal in a re-baseline's unit is sent the same way, before
  the unit's `scope.replaced`, which then does not carry the Attempt.
- **`phase.deleted`** carries `{ phaseId }`: upstream's schedule no longer names the race (§2.4,
  §4 INV-7; `RULINGS.md` R-8). The client removes the Phase, every Attempt whose `phaseId` it is, and
  every Standing whose scope names it (`phase`, `heat`, `classification`, a `pair` on either side;
  whole class and every age category); the Class, Entries and Courses stay. It is the only message
  for the Phase, its Attempts and those Standings in its unit: the unit's `write.updated` of each
  pending write of its Attempts (resolved `mismatched`) precedes it, and no `attempt.deleted`,
  `standing.updated` or `check.updated` is sent for what it removes; a client drops the Attempts'
  checks and flags with them, and the store keeps them (§2.10). The `phase.updated` of each Phase
  whose `pair.siblingPhaseId` named it follows it in the same unit (a first run's derived again, a
  second run's `null`); no message in between names the removed Phase. In a re-baseline's unit it
  precedes `scope.replaced`, which then carries nothing of the removed Phase. A later `phase.updated`
  for the same `phaseId` creates a new Phase, whole. The shape follows `attempt.deleted`'s.
- **`oncourse.updated`** carries the whole on-course set: `{ attemptIds: string[], featuredByUpstream:
  string | null, asOf: Timestamp }`, `attemptIds` in `courseOrder` and `asOf` the ingest time of the
  unit at which the set last changed (§7.1), so it equals what `/api/oncourse` serves. It is sent
  whenever membership, order or the featured competitor changes. The Attempts themselves arrive by
  `attempt.updated`; a finish is an `attempt.updated` and changes no membership (§7.1).
- **`diagnostics.updated`** carries the whole current `Diagnostic[]` under `diagnostics` whenever it
  changes. Admin audience only; a scoreboard ignores it.
- **`event.changed`** carries the whole `Event`. It is sent when the current event changes, on the
  explicit "start a new event" action (`ARCHITECTURE.md` Scenario E; an admin UI action, not a §7
  path, §2.2), or when a client connects while an event is configured. It is also sent, with the
  same `eventId`, when the presented `Event`'s `details` (§2.2) or `name` changes during a session;
  `name` follows the snapshot's title unless the operator entered one (§2.2). A snapshot restating
  the presented `Event` sends nothing (for `details`, an `Observed` value, by INV-5). On a
  *different* `eventId` than the one the client holds, the client discards everything and
  re-hydrates (§1.6); on the `eventId` it holds, the client replaces the held `Event` whole, with no
  re-hydration (`RULINGS.md` R-25).
- **`scope.replaced`** carries, after a re-baseline (§4), **every Attempt of the scope and every
  Standing whose scope names one of its Phases** (phase, pair on either side, heat, classification;
  whole class and every age category); for `{ kind: 'event' }`, every Attempt and every Standing of
  the event. It never carries Phases, Entries, Classes or Courses. A client applies it as a
  **replace**, never a merge: Attempts and Standings of that scope absent from the message are
  removed. **A Standing whose own Attempts give no entry after the rebuild is not carried** — its own
  Attempts being those §5 names for its scope: the Phase's, the second Phase's for a `pair` (step 2,
  so a `pair` Standing on the first Phase's re-baseline is fed by Attempts the message does not
  carry), the heat's, and for an age category the entries of that category, placed or not (step 4) —
  judged on the state after the message's Attempts are applied. The client's replace removes such a
  Standing it held, and `standing.updated` creates it again, whole, when an entry returns.

The message set, normatively; `type` is the discriminant and every message carries `seq`:

```ts
type WsMessage = { seq: number } & WsPayload
type WsPayload =
  | { type: 'attempt.updated'; attemptId: string; fields: Partial<Omit<Attempt, 'attemptId'>> }
  | { type: 'attempt.deleted'; attemptId: string }
  | { type: 'phase.updated'; phaseId: string; fields: Partial<Omit<Phase, 'phaseId'>> }
  | { type: 'phase.deleted'; phaseId: string }
  | { type: 'entry.updated'; entryId: string; fields: Partial<Omit<OnsiteEntry, 'entryId'>> }
  | { type: 'class.updated'; classId: string; fields: Partial<Omit<Class, 'classId'>> }
  | { type: 'standing.updated'; standing: Standing }
  | { type: 'course.updated'; course: Course }
  | { type: 'write.updated'; write: WriteRequest }
  | { type: 'sources.updated'; sources: SourceStatus }
  | { type: 'check.updated'; attemptId: string; run: number; gate: number; check: GateCheck | null }
  | { type: 'flag.updated'; flag: GateFlag }
  | { type: 'oncourse.updated'; attemptIds: string[]; featuredByUpstream: string | null; asOf: Timestamp }
  | { type: 'diagnostics.updated'; diagnostics: Diagnostic[] }
  | { type: 'event.changed'; event: OnsiteEvent }
  | { type: 'scope.replaced'; scope: RebaselineScope; attempts: Attempt[]; standings: Standing[] }
```

```json
{ "seq": 1043, "type": "phase.updated", "phaseId": "K1M_BR2_6",
  "fields": { "status": { "state": "known", "value": "running", ... } } }
{ "seq": 1044, "type": "attempt.updated", "attemptId": "K1M_BR2_6:9",
  "fields": { "outcome": { "state": "known", "value": {"kind":"duration", ...}, ... } } }
{ "seq": 1045, "type": "attempt.updated", "attemptId": "K1M_BR2_6:9",
  "fields": { "run": { "state": "known", "value": 2, ... }, "outcome": { "state": "not-yet" },
              "placement": { "state": "not-yet" }, "status": { "state": "known", "value": "on-course", ... } } }
{ "seq": 1046, "type": "standing.updated", "standing": { "standingKey": "pair:K1M_BR2_6/all", ... } }
{ "seq": 1047, "type": "write.updated", "write": { ...WriteRequest... } }
{ "seq": 1050, "type": "check.updated", "attemptId": "C1W_BR1_19:38", "run": 1, "gate": 7,
  "check": { "attemptId": "C1W_BR1_19:38", "run": 1, "gate": 7, "checkedAt": "…T08:39:10.000Z",
             "valueAtCheck": 50, "status": "stale" } }
{ "seq": 1048, "type": "attempt.updated", "attemptId": "K1W_BR1_19:53",
  "fields": { "status": { "state": "known", "value": "not-started", ... }, "outcome": { "state": "not-yet" },
              "placement": { "state": "not-yet" } } }
{ "seq": 1049, "type": "scope.replaced", "scope": { "kind": "phase", "phaseId": "K1M_BR1_19" },
  "attempts": [ ...Attempt... ], "standings": [ ...Standing... ] }
{ "seq": 1051, "type": "oncourse.updated", "attemptIds": ["K1M_BR1_19:57", "K1M_BR1_19:58"],
  "featuredByUpstream": "K1M_BR1_19:57", "asOf": "2026-09-15T10:00:01.500Z" }
{ "seq": 1052, "type": "event.changed", "event": { ...Event... } }
{ "seq": 1053, "type": "attempt.deleted", "attemptId": "K1M_BR1_6:11" }
{ "seq": 1054, "type": "phase.deleted", "phaseId": "K1M_BR2_6" }
```

Clients **must** follow §1.6's subscribe-before-snapshot sequence.

### 7.3 Writes (REST)

**There is one write: a gate penalty on a closed run.** It requires an `Idempotency-Key` (§1.5), may
target a closed Phase (§2.9), targets the Attempt's run generation current at submission, and is
accepted only once the Attempt has left the on-course set (§7.1). "Closed" here, and in
`reason: 'run-not-closed'`, is that test alone, narrower than `DERIVATIONS.md` §4.4's closure of a
run, which `Completed` reaches while the Attempt is still listed.

**There is no status write.** No inbound command can set or clear a result mark (DNS, DNF, DSQ, CAP)
on a closed run. Every result mark is relayed (§2.6) and none is writable here: marks are set and
cleared by the operator in Canoe123. *Upstream's status command: `DERIVATIONS.md` §11.30.*

| Method & path | Body | First response | Retry (same key) | Error |
|---|---|---|---|---|
| `POST /api/attempts/{phaseId}/{bib}/penalty` | `{ "gate": number, "value": 0\|2\|50\|null }` | `202`, `Location: /api/writes/{writeId}`, body = `WriteRequest{status:'pending'}` | `200`, current `WriteRequest` | `404 attempt-not-found`; `400 validation-failed` (`value` absent or not in `{0,2,50,null}`; `gate` outside the Phase's course gates; or the course not configured); `409 write-not-possible` with `reason: 'run-not-closed'`, `'team-boat'`, `'cross'` or `'upstream-disconnected'` (below) |
| `GET /api/writes/{writeId}` | — | `200 WriteRequest` | — | `404 write-not-found` |

```ts
type PenaltyWriteRequest = { gate: number; value: 0 | 2 | 50 | null }
```

**`value: null` clears the gate: the penalty entered there is cancelled, and the gate reads as not
judged** (maintainer, 2026-12-06 and 2026-12-07; `RULINGS.md` R-38). A clear is not a write of `0`:
`0` judges the gate clean, `null` leaves it unjudged (§1.3). It is the same one write, not a write
of its own: the same route, `Idempotency-Key`, order of refusal, `202` and `200`, offered on the
same Attempts as a correction and refused for the same reasons; `target.field` stays
`'gate-penalty'` and `requestedValue` is `{ gate, value: null }`. The `value` key must be present: a
body without it is `400 validation-failed`, since an absent key is no `null` here. While pending,
the gate presents `penalty: null` under INV-2 rule 4 (§4); upstream's penalty sum and total move
only with its own row, as for any correction. The life of the `WriteRequest` is §2.9's: `confirmed`
with `confirmedValue: { gate, value: null }` when a row of the same generation carries the gate's
cell blank in a `known` `gates`; `mismatched` with the other value when the cell arrives changed to
one; `pending` while the old value is only delivered again; a retraction resolves it `mismatched`
without `confirmedValue`, as any write. The server deletes no check and resolves no flag on the
gate: a check's `status` follows the presented `null` (§2.10), and an open flag stays open.

**Penalty-check writes only finished runs, never for an athlete on course** (maintainer, 2026-09-25,
binding). The only upstream write command in this contract is the **correction command**, which
carries the race id and edits the stored row; upstream's on-course scoring command, and its
back-fill of earlier blank gates, are outside the contract.

**The window after the finish: refuse, never hold.** Between a finish and closure the Attempt is
still in the on-course set (§7.1), and the server **refuses** a write: `409 write-not-possible`,
`reason: 'run-not-closed'`. The tablet says so and retries once the Attempt has left the set
(`oncourse.updated`, §7.2). The server never holds a write to send it at closure.

**Retrying after `409 run-not-closed`.** A `409` creates no `WriteRequest` and binds no
`Idempotency-Key`, so the retry may reuse the key or take a new one; either is one correction. The
trigger is the first `oncourse.updated` (§7.2) whose `attemptIds` no longer contain the Attempt: the
closure, not the finish (§7.1). A tablet may also disable the write while the Attempt is listed.

**The key first, then the order of refusal, then the send.** A request whose `Idempotency-Key` is
already bound — to a `WriteRequest`, or to a write in flight — is answered from it before any
refusal: `200` with the `WriteRequest`, whatever its status (§1.5), or, while the first request's
socket write is still pending, its outcome once known. A missing header stays `400`. For a new key
the refusals are checked most permanent first: `404 attempt-not-found`; `409 cross`, then
`team-boat`; `400 validation-failed`, the header and body before the course; `409 run-not-closed`;
`409 upstream-disconnected` — no instance to address the envelope to: `SourceStatus.tcp.state` not
`connected`, or `connected` with `upstreamInstance` `null` or `'offline'` (§2.8), or the command's
socket write failed. No refusal exists for a missing generation (an Attempt presents `run` from the
observation that creates it, §2.6): `validation-failed` is for the header, the body and the course
alone.

*Server procedure for sending the write, and the command's format: `DERIVATIONS.md` §11.18.*

**Kayak Cross: no penalty writes and no checks.** A penalty write, or a check, on an Attempt of a
Cross Phase is refused: `409 write-not-possible`, `reason: 'cross'`. Penalty-check is read-only for
Cross (`faults`, `placement`, `underReview`), except that a **flag** may still be raised.

**Team boats: the operator corrects them in Canoe123, never the tablet** (maintainer, binding). A
penalty write for a team-boat Attempt is refused: `409 write-not-possible`, `reason: 'team-boat'`.
The tablet knows a team boat from `Entry.isTeam` (§2.5) and hides or disables the write up front;
the `409` is the backstop. The read side is unchanged: per-member cells from the snapshot, and
`member-sum-mismatch` when the crew cell is not their sum (§2.6). *Upstream's correction command on
a team boat: `DERIVATIONS.md` §11.31.*

**All writes go through the server.** Penalty-check keeps no direct terminal channel. The operator's
"reset scoring terminals" action in Canoe123 resets only the hardware judge terminals on their own
port and never touches the TCP command receiver these writes use; nothing here reacts to it.

*Server procedure for addressing each write to the connected instance: `DERIVATIONS.md` §11.19.*

**The confirmation lifecycle over the wire** (§2.9, `DECISIONS/ADR-010`): snapshots of one
`WriteRequest` over time.

```json
{ "writeId": "w-8f3a", "target": { "phaseId": "K1M_BR1_6", "bib": "9", "run": 1, "field": "gate-penalty" },
  "requestedValue": { "gate": 4, "value": 2 }, "submittedAt": "2026-09-15T14:02:11.000Z", "status": "pending" }
{ ..., "status": "confirmed", "confirmedValue": { "gate": 4, "value": 2 }, "confirmedAt": "2026-09-15T14:02:14.500Z" }
{ ..., "status": "mismatched", "confirmedValue": { "gate": 4, "value": 50 }, "confirmedAt": "2026-09-15T14:02:14.500Z" }
{ ..., "status": "mismatched", "confirmedAt": "2026-09-15T14:02:14.500Z" }   // a retraction resolved it: upstream's table holds no result (§4 rule 4)
{ ..., "status": "superseded" }
```

No field ever encodes a timeout or a deadline. On the wire `requestedValue` and `confirmedValue`
(`unknown` in §2.9) are `{ gate, value }`, the target cell. *Checker condition for a tier-1 vector's
`confirmedValue`: `TEST-ARCHITECTURE.md` §3.6.5.*

### 7.4 Gate checks and flags (REST)

The durable workflow state of §2.10. Every write below is acknowledged only after it is durable, and
is followed by a `check.updated` or `flag.updated` push (§7.2). `run` is never in a path: a write
targets the Attempt's current generation.

| Method & path | Body | Response | Error |
|---|---|---|---|
| `PUT /api/attempts/{phaseId}/{bib}/checks/{gate}` | `{ "checkedBy"?: string }` | `200 GateCheck`: the check for the current generation, `valueAtCheck` set to the presented penalty at this moment, `status: 'verified'`. Repeating it replaces the snapshot, which is how a judge re-verifies after a correction | `404 attempt-not-found`; `400 validation-failed` (`gate` outside the Phase's course, or the course not configured); `409 write-not-possible`, `reason: 'cross'` on a Cross Attempt (§7.3) |
| `DELETE /api/attempts/{phaseId}/{bib}/checks/{gate}` | — | `204`, whether or not a check existed; `check.updated` with `check: null` only where one did (§1.6) | `404 attempt-not-found` |
| `POST /api/attempts/{phaseId}/{bib}/flags` | `{ "gate": number, "comment": string, "suggestedValue"?: number, "createdBy"?: string }`, with `Idempotency-Key` (§1.5) | `201 GateFlag`, open; a retry with the same key `200`, the same flag (§1.5) | `404 attempt-not-found`; `400 validation-failed` |
| `POST /api/flags/{flagId}/resolution` | `{ "note"?: string, "resolvedBy"?: string }` | `200 GateFlag`, resolved. Repeating it on a resolved flag returns `200` unchanged | `404 flag-not-found`; `404 attempt-not-found` while the flag's Attempt does not exist (§2.10) |

```ts
type GateCheckRequest = { checkedBy?: string }
type GateFlagCreateRequest = { gate: number; comment: string; suggestedValue?: number; createdBy?: string }
type FlagResolutionRequest = { note?: string; resolvedBy?: string }
```

A flag never changes a penalty. A judge who agrees with a flag's suggested value corrects the
penalty through §7.3, and the flag is resolved separately.

---

## 8. Live ingest contract — bridge/organiser ↔ live-mini

Designed to outlive Canoe123 (`BRIEF.md` §5.7). Nothing in this section names a Canoe123 field,
message type or wire quirk. **live-mini assembles standings exactly as §5 does. It ranks nothing and
recomputes nothing else** (`DECISIONS/ADR-012`).

### 8.1 Authentication and tenancy

`X-API-Key` resolves to exactly one `(organiserId, eventId)` pair. **The key is the scope.** No request
names its target event by a client-supplied id checked against the key.

**Beside the event's key there is a master credential** (`RULINGS.md` R-33): a secret of the
service, sent as `X-Master-Key`. It is no event's key. A master route answers `401 unauthorized`
when it is missing or wrong, and on every request when the service has no master secret configured.

| What | master | the event's key |
|---|---|---|
| create or delete an event; issue, list and revoke its keys | yes | no |
| `organiserName`, `birthDatePublication` | yes | no |
| `name`, `details`, the image, the state (§8.3) | yes | yes |
| results data: every push of §8.3 other than the event resource and its image | no | yes |

The master routes. An unknown `eventId` is `404 event-not-found`; a malformed body is
`400 validation-failed`.

| Method & path | Body | Answer |
|---|---|---|
| `POST /admin/v1/events` | `AdminEventCreate` | `201 AdminEventCreateResponse` |
| `GET /admin/v1/events` | none | `200 AdminEventsResponse` |
| `GET /admin/v1/events/{eventId}` | none | `200 AdminEventResponse` |
| `PATCH /admin/v1/events/{eventId}` | `AdminEventPatch`, non-empty | `200 AdminEventResponse` |
| `DELETE /admin/v1/events/{eventId}` | none | `204` |
| `POST /admin/v1/events/{eventId}/keys` | none | `201 AdminKey` |
| `DELETE /admin/v1/events/{eventId}/keys/{keyId}` | none | `204` |
| `PUT`, `DELETE /admin/v1/events/{eventId}/image` | the image (§8.3) | as `/ingest/v2/event/image` |

- **Creating an event.** Live mints the `eventId`; the state starts `upcoming` (§8.3). The answer
  carries the event's first key, `apiKey` in clear this once and never again. Without `organiserId`
  a new organiser is minted (§2.1). `organiserName` is the organiser's name: setting it, at creation
  or by `PATCH`, renames that organiser for all its events.
- **`PATCH`** sets only the keys it carries. `details` is set whole, as on the event resource
  (§8.3); `status` is a request of §8.3's state rule.
- **Deleting an event** removes it, everything stored under it and its keys. Its open streams end,
  and its public reads answer `404 event-not-found`.
- **A revoked key** answers `403 forbidden` from then on.

```ts
type EventStatus = 'upcoming' | 'live' | 'finished' | 'official'
type AdminEvent = { eventId: string; organiserId: string; organiserName: string; name: string;
                    details: Observed<EventDetails>; birthDatePublication: 'none' | 'year' | 'full';
                    status: EventStatus; statusChangedAt: Timestamp; imageUrl: string | null;
                    lastPushAt: Timestamp | null; createdAt: Timestamp;
                    keys: { keyId: string; createdAt: Timestamp; revokedAt: Timestamp | null }[] }
type AdminEventCreate = { organiserName: string; name: string; details?: EventDetails;
                          birthDatePublication?: 'none' | 'year' | 'full'; organiserId?: string }
type AdminEventPatch = { organiserName?: string; name?: string; details?: EventDetails;
                         birthDatePublication?: 'none' | 'year' | 'full'; status?: EventStatus }   // non-empty at runtime
type AdminKey = { keyId: string; apiKey: string }
type AdminEventCreateResponse = { event: AdminEvent; key: AdminKey }
type AdminEventResponse = { event: AdminEvent }
type AdminEventsResponse = { events: AdminEvent[] }
```

Every request with the event's key, in §8.3 and §8.5, can fail with:
- `401 unauthorized`: the key is missing or unrecognised;
- `403 forbidden`: the key is revoked;
- `429 rate-limited`: sent with `Retry-After`.

§8.4's public reads and stream are never refused with `401` or `403`; they may be refused with
`429 rate-limited`, as §8.4 says.

**Every id below `Event` is unique only within its event.** `classId`, `phaseId`, `courseId`,
`entryId` and `bib` are Canoe123-derived tokens. Two independent venues running the same class on the
same numbered day mint the same `RaceId`. The store's key for every such entity is therefore always
the compound `(eventId, localId)`. An implementation that keys on a bare `classId`/`phaseId`/
`entryId` merges two organisers' data the first time they coincide.

### 8.2 Identity provenance invariance

`eventId` and `entryId` are opaque strings to this contract. Today live mints the `eventId` (§8.1) and
the on-site bridge mints the `entryId`. A future central registry could issue them. The shape of every endpoint below is the same either way
(`DECISIONS/ADR-006`).

### 8.3 Push — resource-based, Attempt-level

Every push is an idempotent `PUT` upsert by identity (§1.5, INV-5). A successful push returns
`200 { <resource> }`, the current resolved resource under its singular noun (`class`, `course`,
`phase`, `entry`, `attempt`; the `*PutResponse` block below), as stored: §8.4's `birthDatePublication`
setting applies to public reads and the stream, not to this response, so `EntryPutResponse` carries
`birthDate` as pushed. A malformed body gets `400 validation-failed`, with `error.details` naming the field.

| Method & path | Body |
|---|---|
| `PUT /ingest/v2/classes/{classId}` | `{ "code": string, "name": string, "discipline": "slalom"\|"cross", "ageCategories": [{ "ageCategoryId": string, "name": string }] }` |
| `PUT /ingest/v2/courses/{courseId}` | `{ "gates": [{ "number": number, "kind": "downstream"\|"upstream" }], "sectorEndsAfterGate": number[], "splitsAfterGate": number[], "layout"?: string, "slots"?: [...], "captions"?: string[] }`, `slots` as §2.12's |
| `PUT /ingest/v2/phases/{phaseId}` | `{ "classId": string, "kind": "race"\|"classification", "stage": Stage, "scoringKind": "duration"\|"ordinal", "pair": { "role": "first"\|"second", "siblingPhaseId": string \| null, "combination": "best"\|"sum" } \| null, "heats": boolean, "date": "YYYY-MM-DD", "courseId": string \| null, "scheduledStart": Timestamp \| null, "programmeOrder": number \| null, "title": string \| null, "status": PhaseStatus }` |
| `PUT /ingest/v2/entries/{entryId}` | `{ "classId": string, "displayName": string, "isTeam": boolean, "club": string \| null, "nation": string \| null, "ageCategoryId": string \| null, "eventBib": string \| null, "members": [{ "givenName": string, "familyName": string, "birthDate"?: "YYYY-MM-DD", "externalId": { "scheme": string, "value": string } \| null }] }` |
| `PUT /ingest/v2/attempts/{phaseId}/{bib}` | any non-empty subset of the `Observed` fields of §2.6, each wrapped per §1.2. **An explicit `{ "state": "not-yet" }` resets that field** |
| `PUT /ingest/v2/phases/{phaseId}/classification` | `{ "rows": [ { "entryId": string, "bib": string, "rank": number \| null, "order": number, "decidedIn": string \| null } ], "asOf": Timestamp }`: **the rows of a classification Phase (§2.4), whole, replaced on every push**, as upstream last built them. The store assembles the `classification` Standing from them and emits `standing.updated`. The Phase must have `kind: 'classification'` and `rows` must be non-empty, else `400 validation-failed` (§8.6; the bridge never sends an emptied classification: on site an emptied table leaves the last built Standing as it is, `DERIVATIONS.md` §4.10) |
| `PUT /ingest/v2/oncourse` | `{ "attemptIds": string[], "featuredByUpstream": string \| null }`: **the whole on-course set, in course order**, replaced on every push. An `attemptId` not yet pushed is stubbed (forward reference). Emits `oncourse.updated` |
| `DELETE /ingest/v2/attempts/{phaseId}/{bib}` | no body. `204` whether or not the Attempt existed; the Attempt and its standing entries are removed. The bridge sends it for every Attempt the on-site domain layer removes (§2.6, §4 INV-7), in its ingest order |
| `DELETE /ingest/v2/phases/{phaseId}` | no body. `204` whether or not the Phase existed; the Phase, every Attempt of it, its classification rows and every Standing whose scope names it are removed. The bridge sends it for every Phase the on-site domain layer removes (§2.4, §4 INV-7), in its ingest order, and no Attempt `DELETE` for that Phase's Attempts. A later `PUT` of the Phase creates it again |
| `PUT /ingest/v2/phases/{phaseId}/attempts` | `{ "attempts": [ { "bib": string, ...the Observed fields of §2.6 } ] }`: **replaces every Attempt of the Phase**; Attempts absent from the body are removed. This is what an on-site re-baseline (§4) emits |
| `PUT /ingest/v2/event` | any non-empty subset of `{ "name": string, "details": EventDetails, "status": EventStatus }`: **the event resource**, below. Answers `200 EventPutResponse` |
| `PUT /ingest/v2/event/image` | the image itself, below. Answers `200 EventImagePutResponse` |
| `DELETE /ingest/v2/event/image` | no body. `204` whether or not the event had an image |

The bodies and the `200` responses, normatively. `LivePhase` is §2.4's `Phase` without `format`, the
shape every live read and push carries.

```ts
type LivePhase = Omit<Phase, 'format'>   // no format token on the live tier — ADR-007

type ClassPut = { code: string; name: string; discipline: 'slalom' | 'cross'; ageCategories: AgeCategory[] }
type CoursePut = { gates: { number: number; kind: 'downstream' | 'upstream' }[]; sectorEndsAfterGate: number[];
                   splitsAfterGate: number[]; layout?: string;
                   slots?: { slot: number; kind: 'gate' | 'start-ramp' | 'roll-zone'; gateNumber?: number; caption?: string }[];
                   captions?: string[] }
type PhasePut = { classId: string; kind: 'race' | 'classification'; stage: Stage; scoringKind: 'duration' | 'ordinal';
                  pair: PairRole | null; heats: boolean; date: string; courseId: string | null;
                  scheduledStart: Timestamp | null; programmeOrder: number | null; title: string | null;
                  status: PhaseStatus }
type EntryPutMember = { givenName: string; familyName: string; birthDate?: string; externalId: ExternalId | null }
type EntryPut = { classId: string; displayName: string; isTeam: boolean; club: string | null; nation: string | null;
                  ageCategoryId: string | null; eventBib: string | null; members: EntryPutMember[] }
type AttemptPut = Partial<Omit<Attempt, 'attemptId' | 'phaseId' | 'bib'>>   // non-empty at runtime; identity is the path
type ClassificationRow = { entryId: string; bib: string; rank: number | null; order: number; decidedIn: string | null }
type ClassificationPut = { rows: ClassificationRow[]; asOf: Timestamp }
type OnCoursePut = { attemptIds: string[]; featuredByUpstream: string | null }
type PhaseAttemptsPut = { attempts: ({ bib: string } & AttemptPut)[] }
type EventPut = { name?: string; details?: EventDetails; status?: EventStatus }   // non-empty at runtime; the key is the scope

type ClassPutResponse = { class: Class }
type CoursePutResponse = { course: Course }
type PhasePutResponse = { phase: LivePhase }
type EntryPutResponse = { entry: Entry }                       // as stored: birthDate as pushed, §8.4's setting applies to reads
type AttemptPutResponse = { attempt: Attempt }
type ClassificationPutResponse = { standing: PublicStanding }  // the classification Standing assembled from the rows
type OnCoursePutResponse = { attemptIds: string[]; featuredByUpstream: string | null; asOf: Timestamp }
type PhaseAttemptsPutResponse = { attempts: Attempt[] }
type EventPutResponse = { event: Event; status: EventStatus }
type EventImagePutResponse = { imageUrl: string }
```

- **No format token on `Phase`.** The live contract carries only the structural properties of the
  format: `kind`, `scoringKind`, `pair` and `heats`. A vendor's round names would not fit a
  Canoe123-shaped vocabulary (`DECISIONS/ADR-007`).
- **Attempt pushes are partial. An omitted field is untouched; an explicit `not-yet` resets it.** A
  run-generation change, a retraction and a contradiction (§4) are all pushed as explicit `not-yet`
  values. A store that cannot reset a field, delete an Attempt or replace a Phase cannot carry a
  correction at all: today's live path is upsert-only, and no clear ever reaches it
  (`EVIDENCE.md` Exhibit 12). **Every completed Attempt's `gates`
  must eventually be pushed:** that is the fix for `EVIDENCE.md` Exhibit 9.
- **`externalId` is a required key per member, with `null` allowed.** Omitting it is
  `400 validation-failed`. So is a bare string, or an object without `scheme`. The store keeps the
  `null` as `null` inside the `known` `members` value, as on site (§2.5); only Entry-level fields are
  wrapped. Such an entry is accepted and fully renderable (§2.5).
- **`birthDate` is optional, and carried as entered.** The store keeps it as pushed; publication is
  governed by the per-event `birthDatePublication` setting (§8.4, maintainer answer Q4). A birth
  date upstream states whose first ten characters are not a calendar date is absent on site, so
  the bridge does not push it (`DERIVATIONS.md` §10 item 42).
- **Bare values are wrapped by the store.** Class, Phase, Entry and Course bodies carry bare values,
  because a vendor-neutral bridge has no per-field provenance to offer for them. The store presents
  each such `Observed` field as `{ state: 'known', value, observedAt: <ingest time of the push>,
  source: 'bridge', confidence: 'authoritative', provisional: false }`. A `null` in a nullable body
  field (`club`, `nation`, `ageCategoryId`, `eventBib`, `courseId`, `scheduledStart`, `programmeOrder`,
  `title`) becomes `unavailable{reason:'not-applicable'}`; a member's `externalId: null` and a
  `pair.siblingPhaseId: null` stay `null` inside their value. Attempt fields arrive already wrapped
  and keep the `source` the bridge states.
- **On-course state is carried, because live shows who is on course and how their time and
  penalties come in** (maintainer, gap 21: "an important feature"). It rides on two things already
  here. **The set** is its own resource: `PUT /ingest/v2/oncourse`, whole, in course order, pushed
  whenever membership, order or the featured competitor changes, which is rare (a start, a closure
  typically about 20 s after a finish, a heat leaving; a finish itself changes `status`, not membership, as on
  site, §7.1). Its order is the order; `courseOrder` on an Attempt is informational and may lag.
  **The per-athlete state** rides on the partial Attempt `PUT`: `status` (`at-start`, `on-course`,
  `left-without-finish`), `outcome` as `running`, `gates` as cells are judged, `timeToBeat`. The
  bridge pushes only what the on-site domain layer presents, in its own ingest order, so an
  on-course inference never follows a result row for the same generation on the wire. A Results push
  becomes an Attempt `PUT` only for rows whose **presented** fields changed: upstream's row-level sort
  keys that the domain does not present, such as a marked row's `RankOrder`, never trigger a push
  (§2.6: `placement` is known only when upstream ranks the row). **Rate:** the
  bridge coalesces on-course pushes to at most one per Attempt per second, and pushes at once on a
  status change or a gate judgement; upstream sends about two on-course messages per competitor per
  second, and a spectator gains nothing from the second. The live client ticks locally between
  pushes (§2.6). **Stale over flicker:** when pushes stop, the store keeps the last set and the last
  running values, ageing; the calendar's `receiving` (§8.4) and each envelope's `observedAt` say how
  old they are, and nothing is cleared by the passage of time.
- **Merge on the live tier** is §4 reduced to what the wire carries. The wire brings resolved
  observations from one automated source, the bridge, plus operator writes (§8.5). So the store
  applies INV-1 (omission), INV-3, INV-4, INV-5, INV-6 and INV-2 rule 4, and honours explicit
  `not-yet`, both `DELETE`s and the Phase replace. **It never lowers an Attempt's `run`:** a push, or a
  Phase replace, carrying a `run` lower than the stored one leaves `run` as stored and applies the
  other fields, so live never shows `run` decreasing after an on-site restart (maintainer,
  2026-11-12; `DERIVATIONS.md` §10 item 25). It has nothing to apply INV-2 rules 1–3, INV-2b, INV-2c,
  INV-2d or INV-7 to: those need the on-course stream, TCP connection events and scope snapshots,
  which never leave the venue. A retraction reaches live already resolved, as explicit `not-yet`.
  Among bridge observations of one field, the later-ingested one is presented (INV-6).
  `CONFORMANCE-VECTORS.md` §1 lists which vectors apply to the live tier.
- **What each push emits on the public stream** (§8.4): a partial Attempt `PUT` emits
  `attempt.updated`; an Attempt `DELETE` emits `attempt.deleted` and a Phase `DELETE`
  `phase.deleted`, with no `standing.updated` for the Standings it removes; the whole-Phase `PUT` emits `scope.replaced`
  with `{ kind: 'phase' }`; Class, Phase, Entry and Course `PUT`s emit their `*.updated`; the on-course
  `PUT` emits `oncourse.updated`; every affected Standing follows as `standing.updated`, only where
  its serialised form changed (§5). The event resource and the image emit nothing.
- **Naming a round on the live tier.** With no format token, a client labels a Phase from its
  organiser-authored `title` when present, else from the structural fields: `stage` ("time trial",
  "semi-final", "final"…), `pair.role` and `combination` ("run 1", "run 2", "best of two", "sum of
  two"), `heats`, `scoringKind`, and `kind: 'classification'`. That is exactly what those fields exist
  for (`DECISIONS/ADR-007`); `stage` is what tells a Cross semi-final from its final.
- **Forward references are allowed.** A Phase may name a `classId` or `courseId` not yet pushed. The
  store creates a stub. A bridge cannot guarantee discovery order under upstream's unsynchronised
  cadences.
- **A Course is results data, and the venue sends it whole** (`RULINGS.md` R-34). `layout`, `slots`
  and `captions` are optional keys: a present one is stored `known`, wrapped like every bare value,
  and an absent one is stored `not-yet`. The bridge sends each of them while the on-site core
  presents it `known`. **A Course whose `gates` is not known on site is not pushed**, and live holds
  the stub from the Phase's `courseId` until it is (`RULINGS.md` R-37).
- **The event resource** is `name`, `details` and `status` under the event's key; its path names no
  event, because the key is the scope. `details` is set whole, both dates required, and stored `known` with
  `source: 'operator-write'` and the time of the request. The request is idempotent. It is not results
  data: it does not move the event's state by the rules below, and it does not move `receiving`
  (§8.4). **The bridge does not call it** (`RULINGS.md` R-33).
- **The image.** The body of `PUT /ingest/v2/event/image` (and of its master twin, §8.1) is the image
  itself, with `Content-Type` `image/png`, `image/jpeg` or `image/webp`, at most 524,288 bytes
  (512 KiB). Anything else is `400 validation-failed` naming `image`. It is served at
  `GET /public/events/{eventId}/image` (§8.4), and `imageUrl` is that path with a version that
  changes whenever the image changes, `null` while there is none (`RULINGS.md` R-36).
- **The event's state** (`EventStatus`, §8.1) is stored with the time it last changed
  (`RULINGS.md` R-35). It starts `upcoming`. Without a person, only these move it:
  - **First data:** an accepted results push, any push of this section other than the event
    resource and its image, while the state is `upcoming` makes it `live`.
  - **Races over:** while the state is `live`, a push that changes the `status` of a Phase of
    `kind: 'race'` live already holds, or removes such a Phase, makes it `finished` if the event then
    has at least one race Phase and none of them is `scheduled`, `running` or `paused`. Creating a
    Phase is no such change, so the first burst into a new event cannot finish it, in whatever
    order its Phases arrive. Recorded: at the end of `2026-09-20-2026-nkz-20ne` every race of the
    file is `official`, so the event becomes `finished`; at the end of the first day of the same file
    (`2026-09-19-2026-nkz-19so`) the ten races of the second day are still `scheduled`, so the
    event stays `live` overnight.
  - **Racing again:** a push that makes a race Phase `running` while the state is `finished` makes
    it `live`.

  A request, with the master credential or the event's key, may set any of the four states at any
  time; the rules then go on from it. `official` is set only by a request, and only a request
  leaves it. Pushes are accepted in every state (§8.5). The bridge sends no state: the Phase push
  already carries `status`.
- **The unit of transfer is one resource changing.** It is never a file, a day or an event. Saturday's
  and Sunday's races of one file push independently under the same `eventId`; a file per day is an
  event per file (Scenario E, `RULINGS.md` R-32).

### 8.4 Read — public, unauthenticated

**`GET /public/events?status=upcoming|live|finished|official|all&cursor=&limit=`** is the calendar:
several organisers' events, running in parallel, each visibly carrying live results.

```json
{ "asOfSeq": 88213,
  "events": [
    { "eventId": "evt_9f2a", "organiserName": "TJ Slalom Praha", "name": "Jarní pohár 2026",
      "subtitle": "Český pohár", "venue": "Praha Troja",
      "dateRange": { "start": "2026-09-19", "end": "2026-09-20" }, "status": "live", "receiving": true,
      "imageUrl": "/public/events/evt_9f2a/image?v=3" } ],
  "nextCursor": "eyJvZmZzZXQiOjUwfQ==" }
```

- **`status` is the event's stored state** (§8.3), never derived from push recency.
- **`receiving` is `true` while a results push (§8.3) was accepted in the last 5 minutes**, a named
  constant, with "now" read through an injected clock.
- **`dateRange`** spans the dates of the event's Phases once it has any; before that it is
  `details.startDate` to `details.endDate`; with neither it is `null`. Results stay grouped by
  `Phase.date` (§2.2).
- **`subtitle` and `venue`** are those of `details`, `null` while `details` is not known or lacks
  the field. `imageUrl` is as §8.3 says.
- **`organiserName` and `birthDatePublication`** are set with the master credential (§8.1).

**The live client shows no on-course display unless the event's `status` is `live` and `receiving`
is `true`** (`RULINGS.md` R-31): the on-course set as last pushed stays in the store and in the
on-course read, since nothing clears it by time, but it says nothing current once the pushes have
stopped.

`limit` defaults to 50, with a maximum of 200. `nextCursor` is always present: an opaque string while
more events follow, `null` on the last page. Omitting `status` returns every event:
- `live` events first, latest push first;
- then `upcoming` ones, soonest start first, those without a `dateRange` after them;
- then `finished` and `official` ones together, most recent end first.

An empty list is the answer to "no events match", never a `404`.

| Method & path | 200 body | Error |
|---|---|---|
| `GET /public/events/{eventId}` | `{ asOfSeq, event: Event, status, receiving, imageUrl, classes: Class[], phases: LivePhase[], courses: Course[] }`, the three middle keys as on the calendar | `404 event-not-found` |
| `GET /public/events/{eventId}/image` | the event's image, with the `Content-Type` it was stored with | `404 event-not-found`, else `404 image-not-found` |
| `GET /public/events/{eventId}/classes/{classId}/entries` | `{ asOfSeq, entries: Entry[] }`, birth data per the publication setting below | `404 event-not-found`, else `404 class-not-found` |
| `GET /public/events/{eventId}/classes/{classId}/standings` | `{ asOfSeq, standings: Standing[] }`, each `Standing` **without `anomalies`** (§2.7) | as above |
| `GET /public/events/{eventId}/phases/{phaseId}/attempts` | `{ asOfSeq, attempts: Attempt[] }` | `404 event-not-found`, else `404 phase-not-found` |
| `GET /public/events/{eventId}/oncourse` | `{ asOfSeq, attempts: Attempt[], featuredByUpstream: string \| null, asOf: Timestamp \| null }`: the on-course set as last pushed, Attempts in course order, `asOf` the push's ingest time, `null` before the event's first on-course push, when the set is empty. Same shape as §7.1's. The featured competitor defaults to the first Attempt; `featuredByUpstream` is the optional alternative | `404 event-not-found` |

**Birth-date publication is a live-mini-server setting, per event.** The store keeps whatever the
bridge pushed, so the setting can change later without a re-push. The setting,
`birthDatePublication: 'none' | 'year' | 'full'`, is set with the master credential (§8.1) and
**defaults to `'year'`**: each member is served with `birthYear`
only, `null` where no `birthDate` was pushed, as on-site (§7). `'full'` serves `birthDate` as pushed,
absent where none was; `'none'` serves neither key. Public reads and the stream apply the same
setting.

**Push transport: Server-Sent Events.** `GET /public/events/{eventId}/stream`, with
`Accept: text/event-stream`. It carries `attempt.updated`, `attempt.deleted` (`{ seq, attemptId }`,
after a `DELETE`; the client removes the Attempt and its standing entries), `phase.updated`,
`phase.deleted` (`{ seq, phaseId }`, after a Phase `DELETE`; the client removes the Phase, its
Attempts and every Standing whose scope names it, as on site, §7.2),
`entry.updated`, `class.updated`, `course.updated`, `standing.updated` (without `anomalies`),
`oncourse.updated` (the whole set, as §7.2) and `scope.replaced`, in §7.2's shapes, and a
**`heartbeat`** message `{ type: 'heartbeat', asOfSeq, serverTime }` at least every 15 s, since the live tier has no
`SourceStatus`: a client receiving nothing for two intervals treats the stream as dead, marks its
display stale and re-hydrates (§1.6). **Framing:** every SSE frame is a default `message` event, no
`event:` field, whose `data` is one JSON object carrying `type`, so a client branches on `type`
exactly as the WebSocket client does. The heartbeat is a member of that same union; it carries
`asOfSeq` in place of `seq`, because it changes no state and a client applies nothing from it. A
`scope.replaced` is applied as a replace, exactly as on-site; on this tier its scope is always
`{ kind: 'phase' }` (§8.3).
The stream never carries `write.updated`, `sources.updated`, `check.updated`, `flag.updated`,
`diagnostics.updated` or `event.changed`. §1.6's subscribe-before-snapshot and reconnection rules
apply. A changed name, details, state or image reaches an open page only by a re-read of the calendar
or of the event; how often a client re-reads is its own.

**The service may limit a client address** (`RULINGS.md` R-39). Any public read of this section,
and the opening of the stream, may be answered `429 rate-limited` with the error envelope (§1.4)
and an HTTP `Retry-After` header, in seconds, when one client address asks too often or holds too
many streams. The service may also close the stream of a reader that does not take its messages.
The limits are settings of the service, not part of the contract. **A client meets a `429` from any
of these, and a closed stream, in one way:** it keeps everything it shows, marked stale, never
clears it, and repeats the §1.6 handshake in full (a page that holds no stream repeats the refused
read alone), sending no request to the service until `Retry-After` seconds have passed since the
`429`. A closed stream carries no `Retry-After`: the client repeats the handshake as after any
reconnection, and a `429` on the way sets the wait.

The public shapes, normatively (`PublicStanding` is §2.7's `Standing` without `anomalies`, in reads
and on the stream alike):

```ts
type PublicEventsQuery = { status?: EventStatus | 'all'; cursor?: string; limit?: number }
type PublicEventSummary = { eventId: string; organiserName: string; name: string;
                            subtitle: string | null; venue: string | null;
                            dateRange: { start: string; end: string } | null;
                            status: EventStatus; receiving: boolean; imageUrl: string | null }
type PublicEventsResponse = { asOfSeq: number; events: PublicEventSummary[]; nextCursor: string | null }
type PublicEventResponse = { asOfSeq: number; event: Event; status: EventStatus; receiving: boolean; imageUrl: string | null;
                             classes: Class[]; phases: LivePhase[]; courses: Course[] }
type PublicPerson = Omit<Person, 'birthDate'> & { birthYear?: number | null; birthDate?: string }   // per birthDatePublication
type PublicEntry = Omit<Entry, 'members'> & { members: Observed<PublicPerson[]> }
type PublicEntriesResponse = { asOfSeq: number; entries: PublicEntry[] }
type PublicStanding = Omit<Standing, 'anomalies'>
type PublicStandingsResponse = { asOfSeq: number; standings: PublicStanding[] }
type PublicAttemptsResponse = { asOfSeq: number; attempts: Attempt[] }
type PublicOnCourseResponse = { asOfSeq: number; attempts: Attempt[]; featuredByUpstream: string | null; asOf: Timestamp | null }
type PublicHeartbeat = { type: 'heartbeat'; asOfSeq: number; serverTime: Timestamp }
type PublicStreamMessage =
  | { seq: number; type: 'attempt.updated'; attemptId: string; fields: Partial<Omit<Attempt, 'attemptId'>> }
  | { seq: number; type: 'attempt.deleted'; attemptId: string }
  | { seq: number; type: 'phase.updated'; phaseId: string; fields: Partial<Omit<LivePhase, 'phaseId'>> }
  | { seq: number; type: 'phase.deleted'; phaseId: string }
  | { seq: number; type: 'entry.updated'; entryId: string; fields: Partial<Omit<PublicEntry, 'entryId'>> }
  | { seq: number; type: 'class.updated'; classId: string; fields: Partial<Omit<Class, 'classId'>> }
  | { seq: number; type: 'course.updated'; course: Course }
  | { seq: number; type: 'standing.updated'; standing: PublicStanding }
  | { seq: number; type: 'oncourse.updated'; attemptIds: string[]; featuredByUpstream: string | null; asOf: Timestamp }
  | { seq: number; type: 'scope.replaced'; scope: { kind: 'phase'; phaseId: string }; attempts: Attempt[];
      standings: PublicStanding[] }
  | PublicHeartbeat
```

### 8.5 Corrections after the on-site session has ended

A correction can surface up to a week later (maintainer answer A7), when the on-site laptop is long
gone. Any request with the event's key (§8.1) may `PUT` a correction directly, using
§8.3's shapes, with `source: 'operator-write'` and `provisional: false`.
- It is presented immediately.
- A routine bridge push of the same content does not displace it (§4 INV-2, rule 4).
- It is displaced only by a later assertion of the same kind, or by a results-table observation that
  changes the bridge's own retained value afterwards: a genuine later upstream correction.

This is also how a mis-bibbed run is corrected: `entry` is re-pointed (INV-4).

### 8.6 What this contract refuses

- A raw vendor payload of any kind: `400 vendor-payload-rejected`.
- A classification pushed as Attempts, Attempts pushed to a classification Phase, or a
  classification pushed with `rows: []`: `400 validation-failed`. A classification carries placed
  rows and nothing else (§2.4, §8.3); an emptied one is never shown, on either tier (maintainer,
  2026-11-06; `DERIVATIONS.md` §4.10).
- A body that matches none of §8.3's shapes, including one missing a required identity key:
  `400 validation-failed`.
- Any non-idempotent operation. There is no "append a result", only "assert the current value",
  "reset this field", "delete this Attempt" and "replace this Phase's Attempts", each idempotent.
- A value outside the closed vocabularies: `400 validation-failed`. This covers `discipline`,
  `scoringKind`, `kind`, `combination`, statuses and marks. A different timing system's bridge
  translates into these vocabularies; it does not extend them.

**What a different timing system supplies** to use this contract:
- classes, courses, phases (with structural format properties), entries;
- attempts carrying outcome, status, placement and honest provenance.

Nothing presumes TCP, an XML file or CIS exists. **The cost, stated plainly:** the on-site bridge must
translate, not forward. It does this with the same domain layer §7 already requires.

---

## 9. Defaults for situations nobody recorded

Each subsection below is a default for a situation no recording shows, moved word for word
from the place its title names, where a one-line pointer to it now stands. "Above" and "below"
inside them refer to that place.

### 9.1 Two cases that lose an `Idempotency-Key` (from section 1.5)

**Two cases leave a key in memory only, or lose it.** In both, what is lost is the guarantee
across a restart, never the one inside a lifetime:
- **A store write that fails after the socket accepted the command** (§7.3). The `WriteRequest`
  and its key stay bound in memory, the `202` and the push go out, and a same-key retry is
  answered from the key. This is §7.3's one exception to "durable before acknowledged". The
  next successful write of the writes store stores them (§7.3), so the key is lost only by a
  restart before that write.
- **A store file set aside at load** because it failed validation (§2.10). The new lifetime has
  none of the earlier keys and none of its `pending` writes.

A same-key retry that arrives after a restart that lost the key finds none and is a new request. For a write
the same gate and value go upstream a second time, as a second `WriteRequest`; for a flag a
second flag is raised. This is an accepted residual (a default, `DERIVATIONS.md` §10 item 44 (a)):
it needs a failed or invalid store, a restart, and a retry carried across it.

### 9.2 A tie between several Phases that pair (from section 2.4, Pairing)

- **The same day breaks a tie.** For a second run: when one Phase matches, it is the sibling,
  whatever its day. When several match, the sibling is the one whose `date` is this Phase's.
  When that does not leave exactly one, `siblingPhaseId` stays `null` (a default; no recording
  holds such an event). For a first run: the second run that names it; where several do, the
  one on its day; where that does not leave exactly one, `null`. So a first run's sibling
  always names it back.

### 9.3 `NHT1` and `NHT2` (from section 2.4, Pairing)

- **`NHT1` and `NHT2` are two single runs, `pair: null`** (maintainer, 2026-11-12;
  `RULINGS.md` R-19): the heats with direct qualification. Upstream builds no combined result
  for them: `NHT2` is ranked as its own run, and `NHT1` only qualifies its runners and seeds
  `NHT2`'s start list (upstream behaviour). That link is a qualification and start-list relation,
  which the contract does not model, so neither token is in the pairing table. *Example:* an
  `NHT2` row's `Rank` and `Total` are run 2's own; they are its `placement` and `outcome`, and it
  has no `pairTotal` and no `pair` standing. Neither token is in any recording.

### 9.4 Two further pairings (from section 2.4, Pairing)

- **Two further pairings** (observed upstream behaviour; neither appears in the corpus): a
  super-final after a second run, and a final after a semi-final. Both combine as the **sum** of the
  two runs, with a tie broken by the better run. The super-final gets no automatic copy of run 2;
  the operator types it. The final-after-semi pairing counts only under a legacy-finals setting that
  is stored **per machine**, not in the event file, so two machines could rank the same final
  differently. The contract therefore never computes either combination: `pairTotal` and
  `placement` are relayed, and a final's pairing with its semi-final (`FI` or `FIB` with `SF`,
  `TFI` with `TSF`) is asserted only when the final's rows carry a combined total, with
  `confidence: 'inferred'` on `pair`.

### 9.5 A mark left over from before a re-run (from section 2.6, Marks)

- **A mark left over from before a re-run is stale.** Upstream does not clear an old mark when a
  re-run finishes over it (observed upstream behaviour; no recorded instance). So on any row of the
  current generation — attributed by its finish, or carrying no time and so not attributable — a mark
  identical to the one the Attempt carried before the generation started is not presented, and is
  surfaced as a `stale-mark` diagnostic (§7.1). A mark first seen in the current generation is
  presented normally, whether the athlete is still on course (a DSQ entered mid-run) or not. The rule
  applies before attribution, not only after it: in the usual arrival order a stale mark-only row
  reaches the server while the athlete is still running (`DERIVATIONS.md` §4.12).

### 9.6 Checks and flags of a removed Attempt (from section 2.10)

- **An Attempt removed upstream** (§2.6, §4 INV-7) keeps its checks and flags in the store; nothing
  deletes them. While the Attempt does not exist they are not served (`/checks` lists none for it,
  a check or flag write, a flag's resolution included, is `404 attempt-not-found`,
  `DERIVATIONS.md` §10 item 38 (k)) and no
  `check.updated` or `flag.updated` is sent. If a row with the same bib returns to the race, the
  recreated Attempt's reads serve them again, `status` derived as above, whoever the competitor
  under the bib is (maintainer, 2026-11-12; `DERIVATIONS.md` §10 item 38 (g)), and the unit that
  creates it pushes each of them, `check.updated` and `flag.updated` after its `attempt.updated`
  (§7.2; `DERIVATIONS.md` §10 item 38 (m)).

### 9.7 Several writes pending on one Attempt (from section 4, INV-2 rule 4)

**Several writes can be pending on one Attempt.** Then the target cell of every pending
write is replaced, and the base is the rules 1–3 vector as it stands at each step: a row
that moves another cell shows at once, and a write that resolves hands its cell back to
the rows while the others keep theirs. Two pending writes on one cell present the later
one's value and are answered in the order sent (`DERIVATIONS.md` §6; a default, §10
item 50). A write that changes no presented cell, such as a second write of a value
already pending on its gate, pushes its `WriteRequest` alone. While no course is bound,
which a pending write meets only after a restart, it presents nothing: `gates` keeps
the course's count (§2.6).

### 9.8 An absent XML row: the Attempt's removal (from section 4, INV-7)

- **XML, the row is absent** — no row of a table that carries other rows carries the
  Attempt's bib: **the Attempt is removed** (maintainer, 2026-11-12; `DECISIONS/ADR-015`
  Revisions 6 and 7). Upstream rewrites the file whole from its current tables at every save,
  and a competitor deleted, moved to another race or class, or given another bib is gone from
  the race's next file; so is a row a redrawn start list no longer holds (observed upstream
  behaviour, `DERIVATIONS.md` §4.12; no recording holds a removal). The row is the race's row in
  the snapshot's results table that carries the bib, the one row per Attempt, start-list rows
  included; a deleted result keeps it, blanked (the present-row case above). **The trigger is
  the bib, not the competitor** (the bib is the key of a run's data, maintainer, 2026-11-12): a
  re-bib or swap that leaves the bib in the race removes nothing; the row that carries the bib
  is the present-row case, and its `Id` re-points `entry` (INV-4). A moved competitor's bib
  leaving race A removes A's Attempt; a swap of two bibs in one race keeps both Attempts and
  swaps their Entries.
  The removal applies to an Attempt a results-table row of its race has named, when the
  snapshot is admitted for the Attempt: its `changedAfter` is later than the latest delivery of
  every `tcp` observation of the Attempt, an on-course listing included (INV-2c; `null` never
  qualifies), and the Attempt is not in the on-course set. Where the snapshot is not admitted,
  the row is retracted instead, as the TCP absent-row case (`pairTotal` and `countingRun`
  included in a paired second run), under the guard below field by field, and a later snapshot
  settles the removal. TCP's absent row only retracts, never removes. A removed Attempt is gone from every read and every Standing; on site
  it is sent as `attempt.deleted` (§7.2), also in a re-baseline's unit, and to live as `DELETE`
  (§8.3), or by the Phase replace a re-baseline sends. A pending `WriteRequest`
  of it resolves `mismatched` without `confirmedValue`, as on a retraction; its checks and
  flags stay in the store (§2.10). The Entry is not removed. A moved competitor's row in the
  other race, or under the new bib, creates that Attempt by the ordinary rule; a row that
  returns creates a new Attempt, `run` 1, carrying none of the removed one's result state; its
  checks and flags, the bib's, are served again (§2.10).
  *Example:* bib 11 holds a TCP result of 10:40:59 and the operator deletes the competitor. The
  next save lists the race without bib 11. Its content age, 10:41:32, is later than the push
  and bib 11 is off course, so the Attempt `K1M_BR1_6:11` is removed: one `attempt.deleted`,
  and the race's Standings without its entry. Had the save's content age been 10:40:55, bib
  11's TCP fields would stand until the next save.

### 9.9 A wholly empty XML table (from section 4, INV-7)

- **XML, a wholly empty table retracts nothing.** That is a race the snapshot's schedule names
  with no result row at all. It is not a table whose rows are all blank: there each row
  retracts as a present row. One read of the lagging source does not clear a whole race: a
  deliberate "delete all results" keeps the rows, blanked, and TCP pushes it at once in
  start-list mode. Where the race holds at least one result an absent row would have retracted
  — the guard below applied, so a table read before the results it lacks raises nothing —
  the core raises `xml-table-emptied`, once per emptying. It is an ingest-only diagnostic: it
  reaches the admin log and never `GET /api/diagnostics` (`DERIVATIONS.md` §0.5, §4.12). Such a
  table removes no Attempt either. If the race really was emptied, the re-baseline below is
  the remedy. A classification Phase's
  emptied table is `DERIVATIONS.md` §4.10's case. Not recorded: no table lost its rows in any
  recording.

### 9.10 A race absent from the schedule: the Phase's removal (from section 4, INV-7)

- **XML, the race is absent from the schedule** — no row of the snapshot's `Schedule` table
  names it: **the Phase is removed** (maintainer, 2026-11-16; `DECISIONS/ADR-015` Revision 9;
  `DERIVATIONS.md` §4.12, §10 item 54). The removal applies to a Phase an XML snapshot's
  schedule has named, when the snapshot is admitted for the Phase: its `changedAfter` is later
  than the latest delivery of every `tcp` observation of the Phase or of any Attempt of it (a
  TCP `Schedule` naming it, a `Results` message of it, an on-course listing of one of its
  Attempts; `null` never qualifies), and no Attempt of it is in the on-course set. Where the
  snapshot is not admitted, nothing of the Phase moves: for its Attempts it is a snapshot of
  another race (INV-1). TCP's `Schedule` never removes. In the removal's unit a pending
  `WriteRequest` of any of its Attempts resolves `mismatched` without `confirmedValue`, as
  above; then the Phase, every Attempt of it, its classification rows (and the `decidedIn` kept
  for them), the diagnostics of it and its Attempts and every Standing whose scope names it
  (`phase`, `heat`, `classification`, a `pair` on either side; whole class and every age
  category) are gone from every read. On site that is one `phase.deleted` (§7.2), with no
  `attempt.deleted` or `standing.updated` for what it takes; to live, `DELETE` of the Phase
  (§8.3). Checks and flags stay in the store (§2.10). A first run whose sibling it was has its
  `pair` derived again in the unit, and a second run whose sibling it was presents
  `siblingPhaseId: null` (§2.4). A race that returns creates a new Phase by the
  ordinary rule, whole, its Attempts `run` 1, the checks and flags of each returning
  `attemptId` served again. **A schedule that names no race removes nothing:** where it would
  have removed a Phase the guard admits, the core raises `xml-schedule-emptied`, ingest-only
  like `xml-table-emptied`, once per emptying (`DERIVATIONS.md` §0.5, §4.12).
  *Example:* `K1M_BR1_6` and `K1M_BR2_6` are scheduled and the operator deletes the second
  run. The next save, content age 09:10:00, later than every TCP delivery naming `K1M_BR2_6`,
  schedules `K1M_BR1_6` alone: one `phase.deleted` for `K1M_BR2_6`, then a `phase.updated`
  for `K1M_BR1_6` whose `pair.siblingPhaseId` is `null`. Had the first run been deleted
  instead, the `phase.updated` would be `K1M_BR2_6`'s, its sibling `null`.

### 9.11 An unparseable or missing event date (from section 2.2)

- The date part is the first ten characters; one that is not a calendar date (`2026-13-45`,
  `2026-02-29`, `2026-4-25T…`) is unparseable, and what follows it is not read (`DERIVATIONS.md`
  §10 item 40).
  A missing or unparseable `StartDate` or `EndDate`
  means the snapshot states no `details`: what is presented stays, `not-yet` before any, and an
  unparseable one raises the parser's ingest-only `unparseable-field` (`DERIVATIONS.md` §0.5;
  default, never recorded: every recorded snapshot carries both). M2 P2 ruling, 2026-11-14.

### 9.12 Checks and flags of an Attempt created again (from section 7.2)

- In the unit that creates an Attempt whose checks or flags the store
  already holds (one returning after its removal, or created again by a restarted process), one
  `check.updated` per check and one `flag.updated` per flag of it follow its `attempt.updated`:
  what its reads now serve (§2.10).
