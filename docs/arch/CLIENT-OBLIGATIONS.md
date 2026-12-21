# Client Obligations — c123 Ecosystem

A derived checklist, not a normative document: the sections each item cites are normative, and
where this file and a cited section differ, the cited section wins. **When a cited section changes,
update this file in the same change;** `scripts/check-obligations.js` checks both that every
citation resolves and that no cited section changed without this file. Citations name a document
without `.md` and its section, or `ADR-NNN` for `DECISIONS/ADR-NNN-*.md`.

For each deployable other than c123-server, as named in `ARCHITECTURE.md`'s "The five deployables",
its own section plus the Common section is the definition of done for its migration to the new
contract. Nothing here adds an obligation. Disagreements between documents, and duties implied but
not stated, are listed unresolved under "Gaps and conflicts". Derived at 0c199af, plus the working
tree's visual-regression bullet in TEST-ARCHITECTURE's "What is deliberately not tested", and kept
in step with every contract round since. Which round moved which duty, and which moved none, is
in the former decision log, in git under the tag `contract-archive-2026-11`; the duties themselves
are the lines below.

---

## Common

### All four deployables

- [ ] Never reinterpret upstream-derived data, not even "just this once" for one feature; c123-server's domain layer is the only interpreter (ADR-002; ARCHITECTURE §2).
- [ ] Import no interpretation logic from another repository; share only types and data (ADR-002; TEST-ARCHITECTURE §3.1).
- [ ] Take the contract's types and its three JSON schemas from `@opencanoetiming/c123-contract` as a pinned dependency; never restate the contract in a parallel hand-written schema (ARCHITECTURE §3, §5).
- [ ] Treat `phaseId` (Canoe123 `RaceId`), `entryId` (Canoe123 `Id`) and `classId` as opaque; never parse them for class, run, age category, crew or day (CONTRACTS §1.1, §2.3, §2.5; ADR-001).
- [ ] Take structure only from its own fields: `Class.discipline`, `Phase.kind`, `Phase.pair`, `Phase.scoringKind`, `Phase.heats` (CONTRACTS §2.3, §2.4; ADR-014).
- [ ] Key every Attempt-level record by `attemptId` = `(phaseId, bib)`, never by bib alone (CONTRACTS §2.6; ARCHITECTURE §5).
- [ ] In Kayak Cross, never join data across Phases by bib: a competitor across Phases by `entryId`, a run within a Phase by its Attempt (`phaseId`, `bib`), a classification row by its `entryId`. A round's bibs may be renumbered from the time trial or equal to it, and without its `t` a classification bib can repeat. This is the bib principle ("the bib is the key of a run's data", 2026-11-12) with each Cross round its own Phase (CONTRACTS §1.3, §2.5, §2.6; DERIVATIONS §4.10).
- [ ] Keep `null` distinct from an absent key and from `0`; never coerce `null` to `0` or `""` (CONTRACTS §1.2, §1.3; ARCHITECTURE §5).
- [ ] Branch on `error.code` only; never parse `error.message`; read `error.details` only on the three codes that define it, in the shape that code fixes: `[{field, issue}]` on `validation-failed`, `{ reason }` on `write-not-possible` and `source-unavailable`; expect the key absent on every other code (CONTRACTS §1.4).
- [ ] Keep tier-4 smoke tests few; they prove only that the wiring connects (TEST-ARCHITECTURE §3.4).

### Rendering clients — c123-scoreboard, c123-penalty-check, live-mini-client

**Boundary**
- [ ] Own only presentation: display lifetime, layout and pagination, locale, visual emphasis, non-domain filtering, the choice of featured competitor (ARCHITECTURE §2).
- [ ] Detect no finish, parse no gate string, merge no sources and apply no precedence (ARCHITECTURE §3; TEST-ARCHITECTURE §3.1).
- [ ] Take a finish only from `status` becoming `finished`; never from a change in `running.elapsedSeconds`, such as whole seconds turning into decimals during a split hold (CONTRACTS §2.6; DERIVATIONS §4.1).
- [ ] Compute no rank, age-category rank or order; show `placement` and `Standing` as delivered (ARCHITECTURE §2; CONTRACTS §5; ADR-012).
- [ ] Decide no Phase status; show `Phase.status` from its closed set (CONTRACTS §3.1; ARCHITECTURE §5).
- [ ] Never infer a correction from `Phase.status`; recognise changed results only from field-level changes of `outcome`, `gates` or `placement` (CONTRACTS §3.1).
- [ ] Treat no `Phase.status` value as final (CONTRACTS §3.1).
- [ ] Label status, format, round and discipline tokens by a client-side lookup; expect no natural-language domain text on the wire (CONTRACTS §1.3; ARCHITECTURE §2).
- [ ] Never assume `nation` is a country, for example by rendering it as a flag (CONTRACTS §2.5).
- [ ] Group results by day only from `Phase.date`, never from `Event.details.startDate` or `endDate` (CONTRACTS §2.2; ARCHITECTURE §6.E).

**Identity**
- [ ] Identify a run by `Attempt.bib`; expect `Entry.eventBib` to be `unavailable{not-applicable}` where bibs are issued per race (CONTRACTS §2.5).
- [ ] Infer nothing from a Kayak Cross bib: neither that a round's bibs run 1..N nor that they equal the time-trial bibs, and nothing about renumbering from a classification bib's `t` or its absence (CONTRACTS §2.5, §2.6; DERIVATIONS §4.10).
- [ ] Treat `Attempt.entry` as a mutable pointer: a `known → known` change is a correction of who raced, applied like any field update (CONTRACTS §2.6, §4; ARCHITECTURE §1).
- [ ] Treat `entryId` as identifying a competitor within one event only; use a member's `externalId` `{scheme, value}` for identity across events (CONTRACTS §2.5; ADR-006).
- [ ] Render a person with `externalId: null` as an ordinary participant, never a degraded one (CONTRACTS §2.5, §8.3).

**Observed states**
- [ ] Handle all three envelope states on every `Observed` field (`known`, `not-yet`, `unavailable`), and keep a `known` value of `0` distinct from both others (CONTRACTS §1.2).
- [ ] Render `unavailable` by default as "not known", exactly like `not-yet`, whatever its `reason`; the one allowed distinction is hiding a field or column that is `not-applicable` (CONTRACTS §1.2).
- [ ] Show a missing or degraded source only through the affected values; never a spectator-facing banner (CONTRACTS §1.2, §2.8, §6; ADR-011).
- [ ] Read `provisional` (may still move) and `confidence` (how it was produced) as two facts; never conflate them (CONTRACTS §1.2).
- [ ] Mark `provisional` and `underReview` visibly, distinctly from each other and from a settled value; both can be true at once (ARCHITECTURE §2, §6.H; CONTRACTS §2.6).
- [ ] Tell whether a value is still accruing from `outcome.kind` being `running`, never by cross-referencing `status` (CONTRACTS §2.6).
- [ ] Display `running.elapsedSeconds` and `penaltySeconds` as delivered: upstream's own display, including its split hold; a client may show their sum from one push, as display arithmetic that is never ranked, stored or sent on (`RULINGS.md` R-29) (CONTRACTS §2.6; DERIVATIONS §4.3).
- [ ] Tick the running time locally, if at all, only through the injected `Clock`, snapping to every new `running` value and stopping the instant `status` leaves `on-course` (CONTRACTS §2.6; TEST-ARCHITECTURE §5).
- [ ] Stop the tick `runningStaleAfterSeconds`, a named constant of 3 s, past the client's own receipt of the last `running` value, measured on its own injected clock; freeze the display at that value and show it as stale, with its age from receipt; never subtract `observedAt` from the client clock. On live a read is not a receipt (see live-mini-client) (CONTRACTS §2.6).
- [ ] Tie the whole on-course display to connection liveness: on site expect `sources.updated` at least every 10 s, on live a `heartbeat` message at least every 15 s; after two missed intervals mark everything shown as stale — never clear it (the live client hides the on-course display only by the calendar `status`, see live-mini-client) — and repeat the §1.6 handshake, so that an `at-start` or `finished` ghost on a half-open connection or a stalled upstream cannot stand indefinitely (CONTRACTS §1.6, §7.2, §8.4; ADR-017).
- [ ] Render `left-without-finish` as an observed removal with no reason, in a slalom Phase and in a Kayak Cross time trial alike (`stage: 'time-trial'`; never in a Cross heat); show a mark only once `status` carries one; never infer DNF (CONTRACTS §2.6, §3.2, §7.1; ARCHITECTURE §6.G).
- [ ] Render `outcome.kind: 'no-result'` as its mark, whatever time the row carried; never let a time suppress a mark (CONTRACTS §2.6).
- [ ] Show `non-ranked` as raced and timed but unranked, and `ral` where its `placement` puts it (CONTRACTS §2.6).
- [ ] Show a placed row whose `outcome` is `unavailable{not-applicable}` with its placement and no time, its `status` being `finished` and its `StandingEntry.result` `null`; never detect placeholder values such as `100.00` on the client (CONTRACTS §2.6, §2.7, §3.2, §5; DERIVATIONS §4.2, §4.4).
- [ ] Expect a `pair` standing only once the second Phase's `pair.siblingPhaseId` is known; before that the combined placement is on the Attempts and the `phase` standing (CONTRACTS §2.4, §5).
- [ ] In a Kayak Cross time trial, expect `duration.penaltySeconds: 0` and `totalSeconds = runSeconds` by rule, and show the judging from `faults` (CONTRACTS §2.6; DERIVATIONS §4.4, §4.6).
- [ ] Choose which Phase to display itself, from `Phase.status`, `stage`, `programmeOrder`, the on-course set and each Standing's `asOf`; expect no "current race" from the server; default to the Phase of the first on-course Attempt and the most recently changed Standing, and cycle or split when several Phases run at once; a rendering client may keep the Phase it last chose from the on-course set while it counts nobody on course (Attempts at the start or whose run has ended do not count; a finisher in the client's own grace period does), until an Attempt goes on course, and uses the default when it has no such memory (ARCHITECTURE §2; CONTRACTS §7.1, §7.2).
- [ ] Read a second-run mark as describing run 2 only; the combined result stays in `placement` and `pairTotal` (CONTRACTS §2.6, §5).
- [ ] Render `Gate.penalty: null` as not judged, never `0`; accept team values that are member sums such as 4, 52, 100 or 150 (CONTRACTS §1.3, §2.6; ADR-014).
- [ ] Expect `memberPenalties` to be absent until the next XML snapshot, and present afterwards (CONTRACTS §2.6; DERIVATIONS §4.6).
- [ ] Expect `gates: unavailable{not-configured}` when no course is configured, with the penalty sum still in `outcome.penaltySeconds` (CONTRACTS §2.6, §2.12).
- [ ] For Kayak Cross, show `faults` (its `gates` is `unavailable{not-applicable}`) and the heat order from `ordinal.order`; read `faults.lastCleanSlot` as upstream's 1-based slot position counting the start ramp and roll zone, never as a gate number, and map through `Course.slots` if a gate is wanted (CONTRACTS §2.6, §2.12; DERIVATIONS §4.6).
- [ ] Render `timeToBeat` by its `mode`, unsigned `target` or signed `delta`, with `holder`; never as a rank (CONTRACTS §2.6).
- [ ] Show the six diagnostic kinds, `source-disagreement`, `contradicted-finish`, `duplicate-finish`, `stale-mark`, `member-sum-mismatch` and `unparseable-cell`, in §4's `Diagnostic` shapes, to the admin audience only (CONTRACTS §4, §7.1, §7.2).
- [ ] While a half-correction stands, present exactly what upstream states, with no hiding and no marking (CONTRACTS §4; ARCHITECTURE §6.I).

**Results and standings**
- [ ] For a second run of a pair, show `outcome` as run 2's own time, penalty and total, and `pairTotal` as the combined result (CONTRACTS §2.6, §5).
- [ ] Take which run counts from `countingRun`, which carries upstream's own fact for display (CONTRACTS §2.6, §5).
- [ ] Show a result without a rank until `placement` is known; never fill in a computed rank (CONTRACTS §5; ADR-012).
- [ ] Render Standing entries in delivered order; unplaced entries (`rank: null`, `order: null`) come last, in an order with no ranking meaning (CONTRACTS §5).
- [ ] Where standings are shown, show age-category standings alongside the class standing, not instead of it (CONTRACTS §2.3; ADR-014).
- [ ] Render an age-category Standing as delivered: placed entries ranked as Canoe123 numbers them, so entries tied on class rank carry consecutive category ranks, then the category's unplaced entries with `rank: null` and `order: null`, as on a printed result list (CONTRACTS §5; ADR-012).
- [ ] Render a `classification` Standing from its own entries, with `decidedIn` as upstream's own round token (`F`, `SF`, `1/2`, `1/4`, `T`), shown verbatim and absent while `null`, as upstream last built it; a classification Phase has no Attempts (CONTRACTS §2.4, §2.7; DERIVATIONS §4.10).
- [ ] Take a classification row's `bib` as delivered, an opaque string with its inner padding already collapsed (a Kayak Cross row ranked from the time trial reads `t 13`); never strip the `t` to key on the number; how it is shown is presentation (CONTRACTS §1.3; DERIVATIONS §4.10).
- [ ] Where Kayak Cross is shown, expect a class with no classification Standing (the event result never calculated, or its `XER` table empty): show every Cross Phase that exists with its own standing, the time trial included, and no overall result; never wait for one or assemble one (CONTRACTS §2.4, §5; DERIVATIONS §4.10).
- [ ] Expect `pair.siblingPhaseId` to be `null` until the schedule names the other run; `role` and `combination` are already final (CONTRACTS §2.4; DERIVATIONS §2.1).
- [ ] Read a member's `externalId` inside the `known` `members` value, where `null` means no registry identity; expect no per-member envelope on either tier (CONTRACTS §1.2, §2.5, §8.3).
- [ ] Show a classification's age from its `Standing.asOf`, compared with the `asOf` of its contributing Phases' standings, so that a lag behind them is visible (CONTRACTS §2.4, §5).
- [ ] Read a running athlete's live time from the Attempt and the on-course set, never from a standing: a standing entry's `result` is `pending` while the athlete is on course, and `standing.updated` arrives only when the standing changed (CONTRACTS §2.7, §5, §7.2; ADR-017).
- [ ] Identify each Standing by its `standingKey` (CONTRACTS §2.7, §5).

**Push, snapshot and sequencing**
- [ ] Hydrate by the handshake: open the stream, buffer messages by `seq`, request every snapshot needed, discard buffered messages with `seq` at or below the smallest `asOfSeq`, apply the rest in `seq` order, then apply live messages in `seq` order (CONTRACTS §1.6, §7.2, §8.4).
- [ ] After any reconnection, repeat the whole handshake for every resource held; there is no replay and no resume, and the last applied `seq` serves only to discard already-applied messages after re-hydration (CONTRACTS §1.6, §8.4).
- [ ] Use `seq` only to tell whether a change is already incorporated; never as ranking or authority (CONTRACTS §1.6).
- [ ] Create an entity when a `*.updated` message names an id not held; the first message for a new id carries the whole resource (CONTRACTS §1.6).
- [ ] At hydration request `/api/phases/{phaseId}/attempts` for every id in `/api/events/current`'s `pendingPhaseIds` as for a listed Phase; tolerate an Attempt whose `phaseId` names a Phase not yet held and render what it carries: at a TCP cold start the Phase arrives whole with its class, at the race's next `Results` message or the snapshot (CONTRACTS §1.6, §2.4, §7.1; DERIVATIONS §2.1).
- [ ] Apply `attempt.updated`, `phase.updated`, `entry.updated` and `class.updated` as per-field deltas: the id under `attemptId`/`phaseId`/`entryId`/`classId`, the changed fields under `fields`; an omitted field is untouched, never reset; the first message for an unknown id creates the entity from `fields`, which then carries the whole resource (CONTRACTS §1.6, §7.2).
- [ ] Apply an explicit `{ "state": "not-yet" }` in a delta as a reset of that field (CONTRACTS §7.2, §8.3).
- [ ] Replace the whole resource on `standing.updated` (under `standing`) and `course.updated` (under `course`) (CONTRACTS §7.2).
- [ ] Replace the whole on-course set, in the message's order, on every `oncourse.updated` (CONTRACTS §7.2, §8.4).
- [ ] Apply `scope.replaced` as a replace, never a merge: remove every Attempt and Standing of the scope absent from the message, and leave Phases, Entries, Classes and Courses untouched (CONTRACTS §7.2, §8.4; ADR-015).
- [ ] On `attempt.deleted` — on site over `/ws`, on live over the stream — remove the Attempt and its standing entries; keep its Entry; expect the Standings that held it as `standing.updated` in the same unit; a later `attempt.updated` for the same `attemptId` creates a new Attempt, whole, which may carry another competitor's `entry`, and the same competitor may reappear in another Phase or under another bib (CONTRACTS §1.6, §2.6, §7.2, §8.4; ADR-015).
- [ ] On `phase.deleted` — on site over `/ws`, on live over the stream — remove the Phase, every Attempt whose `phaseId` it is, and every Standing whose scope names it (`phase`, `heat`, `classification`, a `pair` on either side; whole class and every age category); keep its Class, the Entries and the Courses; expect no `attempt.deleted` and no `standing.updated` for what it removes; the `phase.updated` of each Phase whose `pair.siblingPhaseId` named it follows in the same unit (a first run's derived again, a second run's `null`); a later `phase.updated` for the same `phaseId` creates a new Phase, whole, and a surviving second run's `pair` standing may return as `standing.updated`; a Phase the client was showing falls back to its Phase-choice default (CONTRACTS §1.6, §2.4, §7.2, §8.4; ARCHITECTURE §2; ADR-015).

**Retraction and re-run**
- [ ] Show a retraction at once: `status` back to what the on-course stream shows or `not-started`, the retracted fields `not-yet`, the entry out of the placed standing (CONTRACTS §2.6, §3.2; ARCHITECTURE §6.I).
- [ ] Tell a removal from a retraction: a bib that leaves the race upstream (a competitor deleted, moved, or given a bib the race does not otherwise hold) arrives as `attempt.deleted`, and the Attempt leaves every list the client shows, start lists included; a re-bib or swap that leaves the bib in the race arrives as `attempt.updated` with a re-pointed `entry`, never as a removal; a race deleted upstream arrives as `phase.deleted`, never as `Phase.status` `cancelled`, which is a race that stays scheduled (CONTRACTS §2.4, §2.6, §3.1, §4, §7.2, §9.8, §9.10).
- [ ] Show a contradicted finish as running again: `status: on-course`, `outcome: running`, no placement (CONTRACTS §2.6, §4; ARCHITECTURE §6.I).
- [ ] On a new run generation, stop showing the old result and show the athlete as if that run had not happened; to say "re-run", read `run > 1` with the current status (CONTRACTS §2.6; ADR-013; ARCHITECTURE §6.F).

**Clock and display lifetime** — part of every client migration's definition of done
- [ ] Read time in every display-lifetime rule through an injected `Clock` (`now`, `setTimeout`, `clearTimeout`, `requestFrame`, `cancelFrame`); never call `Date.now()`, `setTimeout`, `setInterval` or `requestAnimationFrame` directly (TEST-ARCHITECTURE §5).
- [ ] Re-evaluate every display-lifetime rule on a clock tick, not only when data arrives, so a lapsed grace period evicts on elapsed time alone; state the tick period with the policy, since a rule takes effect no later than one period after its deadline and tier 3 asserts at deadline + period (ARCHITECTURE §2; TEST-ARCHITECTURE §3.3, §5).
- [ ] Wrap the real `requestAnimationFrame` in the production `Clock`; advance frames explicitly in the test `Clock` (TEST-ARCHITECTURE §5).
- [ ] Use a fake `Clock` in tests, never a global fake-timer patch (TEST-ARCHITECTURE §5).
- [ ] Keep compositor-driven animation (smooth `scrollTo` or `scrollIntoView`, CSS `@keyframes`) behind `prefers-reduced-motion`, asserted by Playwright once settled (TEST-ARCHITECTURE §5).
- [ ] Apply the Clock rule during this migration, not as a retrofit; rewrite or delete the sites the server now covers, such as the on-course reducer, the run-2 merger and the on-course penalty cache (TEST-ARCHITECTURE §5).
- [ ] State the client's own display-lifetime policy, such as grace periods, highlight duration, auto-scroll pacing and the departing timeout, so tests assert against it (TEST-ARCHITECTURE §3.3, §7).

**Tests**
- [ ] Give every display-lifetime rule a tier-3 test that advances a fake `Clock` (TEST-ARCHITECTURE §5).
- [ ] Drive the tier-3 harness as specified: initialise from the fixture's `kind: "hydration"` step as the handshake would, clock at a stated non-zero offset from its `observedAt`; per step, advance the clock by the gap between steps and apply the delta as the transport would; assert after steps and after advancing the clock with no new step, at deadline + the stated tick period (TEST-ARCHITECTURE §3.3, §4, §5).
- [ ] Own the assertions and thresholds in the client's repository; share only the fixture format (TEST-ARCHITECTURE §3.3).
- [ ] Retire bespoke mock-WebSocket servers and fixture loaders; do not port penalty-check's mock server into live-mini (TEST-ARCHITECTURE §9).
- [ ] Write no tier-1 tests: a rendering client implements no merge rule (TEST-ARCHITECTURE §3.1).

### On-site clients — c123-scoreboard, c123-penalty-check

- [ ] Hydrate from the REST reads that apply: `/api/events/current` (its `pendingPhaseIds` included), `/api/classes/{classId}/phases`, `/entries`, `/standings`, `/api/phases/{phaseId}/attempts`, `/api/oncourse`, each carrying `asOfSeq`, in the §7.1 response types (CONTRACTS §7.1).
- [ ] Expect the on-site serialisations: a person carries `birthYear: number | null` and no `birthDate`, and the Event carries no `organiserId` (CONTRACTS §7).
- [ ] Take live updates from the WebSocket `/ws`, every message carrying `seq` (CONTRACTS §7.2; ARCHITECTURE §8).
- [ ] Handle `404 event-not-found` on `/api/events/current` as "no event configured yet" (CONTRACTS §1.4, §7.1).
- [ ] On `event.changed` naming a different `eventId` than the one held, discard everything and re-hydrate; on `event.changed` naming the held `eventId`, replace the held Event whole, with no re-hydration: it comes mid-session when the Event's `details` or `name` change (CONTRACTS §1.6, §7.2).
- [ ] Read `birthYear: number | null`; the on-site tier carries no birth date (CONTRACTS §2.5, §7; ADR-006).
- [ ] Use `format` and `phaseId` as Canoe123-native tokens, verbatim (CONTRACTS §7; ADR-007).
- [ ] Show an unknown `format` token verbatim, with what the structural fields say; never invent a name and never fail to render (CONTRACTS §2.4; DERIVATIONS §9).
- [ ] Keep the on-course set from `/api/oncourse` and `oncourse.updated`, in `courseOrder` with those lacking one last by `startOrder`; several at once and an empty set are both valid. The set is upstream's list: a finisher stays in it as `finished` or a mark until upstream closes the run, typically about 20 s but a venue setting no client may assume; leaving the set is upstream's removal, never the finish; take the set's age from `asOf` on `/api/oncourse` and on `oncourse.updated`, the instant the set last changed, which the two agree on (CONTRACTS §7.1, §7.2; ADR-009).
- [ ] Keep a Kayak Cross heat that has left the on-course list at `on-course` until its order arrives; never treat leaving the list as a finish; a Cross time-trial athlete who leaves is not a heat and arrives as `left-without-finish` or `not-started`, as in slalom (CONTRACTS §2.6, §7.1, §7.2; ARCHITECTURE §6.D).
- [ ] Ignore `Standing.anomalies`, which on-site serves for the admin UI only (CONTRACTS §2.7, §5).
- [ ] Treat `/api/sources`, `/api/diagnostics`, `diagnostics.updated` and `POST /api/rebaseline` as admin-audience only; ignore diagnostics and never expose the re-baseline (CONTRACTS §2.8, §4, §7.1, §7.2).
- [ ] Served from another origin than the on-site server's, call only the routes §7's origin table opens to another origin, with only the methods and request headers it lists; every other route refuses such a request with `403 forbidden` (CONTRACTS §1.4, §7).
- [ ] Expect an optimistic write in the targeted field as `source: 'operator-write'`, `provisional: true`, in the same push cycle as its `WriteRequest`; where the field already presents that value from an earlier pending write, `write.updated` arrives alone, so never wait for a `gates` push per write (CONTRACTS §2.9, §4, §9.7; ARCHITECTURE §6.B).
- [ ] Keep the client's own screenshot suite for visual regression as its own discipline, outside the four tiers, which neither adopt nor retire it; tier-3 tests assert behaviour on the DOM or view-model, not appearance (TEST-ARCHITECTURE §3.3, §8).

---

## c123-scoreboard

- [ ] Own display-lifetime policy, layout, locale and visual emphasis for the on-site contract (ARCHITECTURE §3).
- [ ] Remove finish detection (`detectFinish`, the inline reducer rule), gate parsing (`parseGates`, `getPenaltyGates`), merge and precedence from `providers/utils/` (ARCHITECTURE §3, §5).
- [ ] Remove the parsing of `raceId` for run, class and category in `raceUtils`, and the Czech " - N. jízda" label built from it; label from `format` and `pair` by lookup (ARCHITECTURE §5; CONTRACTS §1.3; DERIVATIONS §9).
- [ ] Remove the domain rulings in `c123ServerMapper`: time over mark, `*` as under review, race status collapsed to two strings, on-course by `dtStart`, partial-or-full guessing; use `outcome`, `underReview`, `Phase.status`, the on-course set and the delta rules instead (ARCHITECTURE §5; CONTRACTS §2.6, §3.1, §7.1, §7.2).
- [ ] Delete the run-2 merger `br1br2Merger` and its penalty fallback chain; show run 2 from `outcome` and the combined result from `pairTotal` (CONTRACTS §2.6; TEST-ARCHITECTURE §5).
- [ ] Feature by default the first Attempt of the on-course set, the athlete next to pass the finish; offer `featuredByUpstream` only as an optional alternative, never the default (CONTRACTS §7.1; ARCHITECTURE §2; DERIVATIONS §4.8).
- [ ] Show all four Kayak Cross competitors of a heat, ordered by the on-course set (CONTRACTS §7.1, §7.2; ADR-009).
- [ ] Label a Cross Phase by its `stage` (time trial, semi-final, final) and `title`, never by guessing from the heat count (CONTRACTS §2.4).
- [ ] Decide how long a finished Cross heat stays prominent as display policy, and test it at tier 3 over the gap between the order push and the next heat (ARCHITECTURE §6.D; TEST-ARCHITECTURE §3.3).
- [ ] Show result and rank as soon as they are pushed, with the provisional mark while judging is in flight (ARCHITECTURE §2, §6.A).
- [ ] Show `underReview` on the board (CONTRACTS §2.6; ARCHITECTURE §6.H).
- [ ] Show "off course" at once for `left-without-finish`, in slalom and in a Kayak Cross time trial, and the mark when it is known; a removed time-trial athlete's clock is not shown frozen as on course (CONTRACTS §2.6; ARCHITECTURE §6.G).
- [ ] Put the finisher grace period under the `Clock` and a tier-3 test; today it recomputes only when an action is dispatched. Delete stale-competitor eviction with the on-course reducer: membership of the on-course set is the server's, the set arrives whole, and a client has nothing per Attempt to time out (CONTRACTS §7.1; ARCHITECTURE §2; TEST-ARCHITECTURE §3.3; ADR-017).
- [ ] Decide how long a finisher stays in the on-course display as display policy (`FINISHED_GRACE_PERIOD` today), from `status: finished` and the injected `Clock`; never from the Attempt leaving the set, which is upstream's closure, typically about 20 s later and a venue setting (CONTRACTS §7.1; ARCHITECTURE §2; TEST-ARCHITECTURE §3.3).
- [ ] Route today's timing sites (`context/constants.ts`, `useDeparting.ts`, `useAutoScroll.ts`, `useHighlight.ts`) through the `Clock` (TEST-ARCHITECTURE §5).
- [ ] Do not expose the re-baseline on a venue board (CONTRACTS §4).
- [ ] Drop an Attempt named by `attempt.deleted` from every start list, result list and on-course view the board holds; a removed Attempt is never in the on-course set when the message arrives (CONTRACTS §7.2, §9.8).
- [ ] Drop a Phase named by `phase.deleted`, with its Attempts and Standings, from every race selector, start list, result list and on-course view the board holds; none of its Attempts is in the on-course set when the message arrives (CONTRACTS §2.4, §7.2, §9.10).
- [ ] Keep client configuration and remote control (ConfigPush, `clientId`, per-IP records) on today's mechanism, outside the contract, pinned by regression tests; take it from its own WebSocket `/ws/client`, not from `/ws` (ARCHITECTURE §8).

---

## c123-penalty-check

**The penalty write and gates**
- [ ] Write only through `POST /api/attempts/{phaseId}/{bib}/penalty`, body `{ gate, value }` with `value` in {0, 2, 50, null}, the `value` key always present; it is the only write (CONTRACTS §2.9, §7.3).
- [ ] Cancel a penalty entered by mistake only with `value: null`, never with `0`: `0` judges the gate clean, `null` leaves it not judged (CONTRACTS §1.3, §7.3).
- [ ] Offer the clear wherever a correction is offered, and nowhere else: a finished single boat whose run is closed, in a Phase with a configured course, closed Phases included; its refusals are a correction's (CONTRACTS §7.3).
- [ ] Offer no status or mark write; the operator sets and clears marks in Canoe123 (CONTRACTS §2.9, §7.3; ADR-010).
- [ ] Write only finished runs; never write for an athlete on course (CONTRACTS §7.3; ARCHITECTURE §6.B).
- [ ] Offer no penalty write and no check on an Attempt of a Kayak Cross Phase; show `faults`, `placement` and `underReview` read-only; a flag may still be raised; treat `409 write-not-possible` with `reason: 'cross'` as the backstop (CONTRACTS §7.3, §7.4; ARCHITECTURE §3).
- [ ] Send an `Idempotency-Key` on every write: generated once per correction attempt, a UUID sufficing; the same key on a retry; a new key for a revised correction (CONTRACTS §1.5, §7.3).
- [ ] Handle `202` with `Location: /api/writes/{writeId}` and a pending `WriteRequest` on submit, and `200` with the current `WriteRequest` on a retry (CONTRACTS §7.3).
- [ ] While the Attempt is in the on-course set — which lists a finisher as `finished` until upstream's closure, typically about 20 s after the finish and a venue setting — disable the write, or on `409 write-not-possible` with `reason: 'run-not-closed'` tell the judge (CONTRACTS §7.1, §7.3; ARCHITECTURE §6.B).
- [ ] Retry a write refused as `run-not-closed` on the first `oncourse.updated` whose `attemptIds` no longer contain the Attempt; reusing the `Idempotency-Key` or taking a new one are both correct, since a `409` creates no `WriteRequest` (CONTRACTS §1.5, §7.3).
- [ ] On `409 write-not-possible` with `reason: 'upstream-disconnected'` tell the judge the server has no connection to Canoe123 and let them retry later; nothing was sent, created or bound (CONTRACTS §1.4, §7.3).
- [ ] Hide or disable the penalty write up front for an Attempt whose Entry has `isTeam: true`, since the operator corrects team boats in Canoe123; treat `409 write-not-possible` with `reason: 'team-boat'` only as the backstop (CONTRACTS §2.5, §7.3; ARCHITECTURE §6.B).
- [ ] Handle `404 attempt-not-found` and `400 validation-failed` with `error.details: [{field, issue}]`: a body without `value` or a value outside {0, 2, 50, null}, a gate outside the course, a course not configured; and `409 write-not-possible` with `error.details.reason` from `run-not-closed`, `team-boat`, `cross`, `upstream-disconnected`; a missing `Idempotency-Key` is `400` with `field: 'Idempotency-Key'` (CONTRACTS §1.4, §1.5, §7.3, §7.4).
- [ ] Allow writes against closed Phases; they are tracked identically (CONTRACTS §2.9, §7.3; ARCHITECTURE §3).
- [ ] Send every write through the server and keep no terminal channel; nothing reacts to the operator's "reset scoring terminals" (CONTRACTS §7.3; ARCHITECTURE §3; ADR-011).
- [ ] Read penalties only from `Attempt.gates`; delete its own gate parser, including the REST trim path (ARCHITECTURE §3; CONTRACTS §2.6).

**Write confirmation**
- [ ] Show no value of its own before the server's push; render the server's optimistic value (CONTRACTS §2.9; ARCHITECTURE §6.B).
- [ ] Show a pending clear as a pending correction: the gate carries the server's optimistic `null` with the pending marker, and the write is listed with its age like any other (CONTRACTS §2.9, §4, §7.3).
- [ ] Read `value: null` in `requestedValue` and `confirmedValue` as an empty gate, not judged, never as `0` or as a missing value; a clear `confirmed` means Canoe123's row carries the gate blank (CONTRACTS §2.9, §7.3).
- [ ] Track each write through `write.updated`, which carries the whole `WriteRequest` under `write`, or `GET /api/writes/{writeId}` (CONTRACTS §7.2, §7.3).
- [ ] Show a write as `pending`, distinctly, until it resolves; never show it as settled and never clear it on the client's own (CONTRACTS §2.9; ARCHITECTURE §2).
- [ ] Render all four statuses: `pending`, `confirmed`, `mismatched` with `confirmedValue` or — when a retraction removed the result the write targeted — without one, and `superseded` (CONTRACTS §2.9, §4, §7.3; ADR-010).
- [ ] On `mismatched`, show what upstream actually holds, as `Attempt.gates` presents it; after a retraction that is `not-yet`, so say the result is gone rather than show a value (CONTRACTS §4; ARCHITECTURE §6.B).
- [ ] Read `confirmed` as describing the echo, not permanence; show the field's current presented value, and leave the write `confirmed` when a later change arrives (CONTRACTS §2.9; ADR-010).
- [ ] Resolve nothing by elapsed time; show how long a write has been pending from the client's own receipt of the `pending` `WriteRequest` (push or hydration), on the injected `Clock`; show `submittedAt` as a timestamp, never subtract it from the client's clock (CONTRACTS §2.6, §2.9, §7.3; ADR-010).
- [ ] Treat a write that stays `pending` as failed and resolve it with the user: re-submit, or check Canoe123 by hand (CONTRACTS §2.9; ARCHITECTURE §6.B).
- [ ] Expect a pending write against a replaced run generation to resolve to `superseded` (CONTRACTS §2.9; ADR-013).
- [ ] Cover the write round trip in the tier-4 smoke test: request, pending `WriteRequest`, push, and the player's echo resolving it `confirmed`; a mismatched echo and the echo's other cases belong to tier 1 (TEST-ARCHITECTURE §3.4).

**Gate checks and flags**
- [ ] Hydrate checks and flags from `GET /api/phases/{phaseId}/checks`, which returns every run generation and `asOfSeq` (CONTRACTS §7.1).
- [ ] Apply `check.updated`, whole, where `check: null` means removed, and `flag.updated`, the whole `GateFlag` under `flag` (CONTRACTS §7.2).
- [ ] Check a gate with `PUT /api/attempts/{phaseId}/{bib}/checks/{gate}`, body `{ checkedBy? }`; re-verify after a correction by repeating it (CONTRACTS §7.4).
- [ ] Remove a check with `DELETE /api/attempts/{phaseId}/{bib}/checks/{gate}`, which returns `204` whether or not one existed (CONTRACTS §7.4).
- [ ] Raise a flag with `POST /api/attempts/{phaseId}/{bib}/flags`, body `{ gate, comment, suggestedValue?, createdBy? }`, with an `Idempotency-Key`; expect `201` and an open `GateFlag`, and `200` with the same flag on a retry with the same key (CONTRACTS §1.5, §7.4).
- [ ] Resolve a flag with `POST /api/flags/{flagId}/resolution`, body `{ note?, resolvedBy? }`; repeating it is safe; handle `404 flag-not-found`, and `404 attempt-not-found` while the flag's Attempt does not exist (CONTRACTS §1.4, §7.4, §9.6).
- [ ] Put no `run` in any path; check and flag writes target the Attempt's current generation (CONTRACTS §7.4).
- [ ] Never change a penalty through a flag: apply a suggested value with a penalty write, and resolve the flag separately (CONTRACTS §7.4).
- [ ] Never derive `stale` on the tablet; show the server's `GateCheck.status`, `verified` or `stale` (CONTRACTS §2.10; ADR-016).
- [ ] Show a gate's state by the lookup: `flagged` if an open flag exists, else the check's `status`, else `plain` (CONTRACTS §2.10; DERIVATIONS §6).
- [ ] Key checks and flags by `(attemptId, run, gate)`; a new run generation starts with no checks and no open flags, and a check never carries to a re-run (CONTRACTS §2.10; ADR-013; ADR-016).
- [ ] Keep a check with the Attempt it was made on: a retraction, a contradiction, a result moved to another bib or a re-pointed `entry` never moves or deletes it (CONTRACTS §2.10; ADR-016).
- [ ] Expect checks, flags and pending writes to survive a re-baseline, with each check's `status` recomputed (CONTRACTS §2.10, §4).
- [ ] On `attempt.deleted`, drop the Attempt with its checks and flags from the tablet's view; no `check.updated` comes for them and the server keeps them; a pending write of it arrives first as `mismatched` without `confirmedValue`, to be shown as "competitor removed in Canoe123"; a later check, flag or penalty write for it, a flag's resolution included, is `404 attempt-not-found`; if the same `attemptId` returns, its checks and flags come back as `check.updated` and `flag.updated` after the `attempt.updated` that creates it, and with any later hydration, whoever the competitor under the bib now is (CONTRACTS §4, §7.1, §7.2, §9.6, §9.8).
- [ ] On `phase.deleted`, drop the Phase and its Attempts with their checks and flags from the tablet's view, as for `attempt.deleted` but with no message per Attempt; a pending write of any of them arrives first as `mismatched` without `confirmedValue`, to be shown as "race removed in Canoe123"; while the Phase does not exist its reads answer `404 phase-not-found` and a check, flag or write on its Attempts `404 attempt-not-found`; if it returns, its Attempts' checks and flags come back as for a returning Attempt (CONTRACTS §2.4, §7.1, §7.2, §9.6, §9.10).
- [ ] Drop its own event fingerprint; the server keys the store by `eventId` (CONTRACTS §2.10; ARCHITECTURE §3; ADR-016).
- [ ] Follow the rendering clients' Phase-choice default in the race selector and let the judge override it (ARCHITECTURE §2).

---

## live-mini-server

**Boundary**
- [ ] Store exactly what the ingest contract asserts, per tenant, durable across on-site disconnection (ARCHITECTURE §3).
- [ ] Apply INV-1, INV-3, INV-4, INV-5, INV-6 and INV-2 rule 4, and honour explicit `not-yet`, both `DELETE`s (Attempt and Phase) and the Phase replace; apply none of INV-2 rules 1 to 3, INV-2b, INV-2c, INV-2d or INV-7 (CONTRACTS §4, §8.3; ARCHITECTURE §3).
- [ ] Among bridge observations of one field, present the later-ingested one (CONTRACTS §4, §8.3).
- [ ] Never lower a stored Attempt's `run`: a push or a Phase replace carrying a lower `run` leaves `run` as stored and applies its other fields (CONTRACTS §8.3; DERIVATIONS §10).
- [ ] Accept `stage` on the Phase push and serve it; it is structural, not a vendor token (CONTRACTS §2.4, §8.3; ADR-007).
- [ ] Accept `pair.siblingPhaseId: null` on the Phase push and serve it as `null`; publish the `pair` standing only once it is non-null (CONTRACTS §2.4, §5, §8.3).
- [ ] Expect the bridge to re-push the current state of every changed resource after an outage, a cleared rejection or a restart, and treat each as the idempotent `PUT` it is (CONTRACTS §1.5, §2.8, §8.3).
- [ ] Assemble standings as c123-server does, from the pushed `placement` and `ageCategoryId`, without the category-rank check and without the order-anomaly check; rank nothing; publish an age-category standing for each `ageCategoryId` the standing's entries carry, placed or unplaced, never for each id of `Class.ageCategories` (CONTRACTS §5 step 1); in an age-category standing number the placed entries by their position in class order and list the category's unplaced entries after them with `rank: null` (CONTRACTS §5 step 4); emit `standing.updated` only when the standing's serialised form changed, never for a running athlete's ticks (CONTRACTS §5, §8, §8.3; ADR-012; ADR-017).
- [ ] Set each Standing's `asOf` to the ingest time of the latest observation that changed the standing as serialised; a re-delivery or an observation that leaves the serialised standing unchanged does not move it (CONTRACTS §5).
- [ ] Accept `PUT /ingest/v2/phases/{phaseId}/classification` for a Phase of `kind: 'classification'`, replace its rows whole (`decidedIn: string | null`, relayed as pushed), assemble the `classification` Standing from them as delivered and emit `standing.updated`; refuse Attempts on a classification Phase, classifications pushed as Attempts, and `rows: []` (`400 validation-failed`: an emptied classification is never shown; the bridge keeps the last built Standing and never sends one) (CONTRACTS §2.4, §5, §8.3, §8.6; DERIVATIONS §4.10).
- [ ] Recompute nothing else: retire `EventLifecycleService`'s independent judgement (the event's state follows only the rule of CONTRACTS §8.3), the independent ranking and the second XML parser (ARCHITECTURE §3; CONTRACTS §8, §8.3).
- [ ] Store a second run's `outcome`, which is run 2's own, and its `pairTotal` and `countingRun` as pushed; never recombine the runs (CONTRACTS §2.6, §8).
- [ ] Keep its own `seq` counter: one per server, strictly increasing, persisted, never regressing across a restart (CONTRACTS §1.6).
- [ ] Answer an error no route answers itself in the envelope: a body that cannot be read as the route's JSON `400 validation-failed` with `details: [{ field: 'body', issue }]`, a body too large `413 payload-too-large`, anything else `500 internal-error` whose `message` names no internals; a path no route serves is outside this (CONTRACTS §1.4).

**Authentication and tenancy**
- [ ] Resolve `X-API-Key` to exactly one `(organiserId, eventId)`; the key is the scope, and no request names its event by a client-supplied id, the event resource and its image included (CONTRACTS §8.1, §8.3).
- [ ] Fail a request made with the event's key with `401 unauthorized`, `403 forbidden`, or `429 rate-limited` with `Retry-After`; never fail a public read or the stream for a key; limit them, if at all, per client address: a public read or the opening of the stream with `429 rate-limited`, the error envelope and `Retry-After` in seconds, and a stream whose reader does not take its messages by closing it; keep the limits as settings of the service (`RULINGS.md` R-39) (CONTRACTS §1.4, §8.1, §8.4).
- [ ] Take the master credential as `X-Master-Key`, a secret of the service and no event's key; answer `401 unauthorized` on a master route when it is missing or wrong, and on every master route when no master secret is configured; allow each operation only to the credential the table of CONTRACTS §8.1 names, results pushes to the event's key alone (CONTRACTS §1.4, §8.1).
- [ ] Implement the master routes under `/admin/v1`: create an event (live mints the `eventId`, the state starts `upcoming`, the answer carries the first key with `apiKey` in clear this once, and without `organiserId` a new organiser is minted), list and read events as `AdminEvent`, `PATCH` a non-empty subset (`organiserName` renaming the organiser for all its events), delete an event (everything stored under it and its keys gone, its open streams ended, its public reads `404 event-not-found`), issue a key and revoke one (`403 forbidden` from then on); `404 event-not-found` for an unknown `eventId` (CONTRACTS §2.1, §8.1).
- [ ] Key every entity below Event by `(eventId, localId)`: class, phase, course, entry, attempt (CONTRACTS §8.1; ADR-005).
- [ ] Treat `eventId` and `entryId` as opaque; give no field a meaning derived from how it was minted (CONTRACTS §1.1, §8.2; ADR-006).

**Ingest**
- [ ] Implement `PUT /ingest/v2/classes/{classId}`, `/courses/{courseId}`, `/phases/{phaseId}`, `/entries/{entryId}` and `/attempts/{phaseId}/{bib}` as idempotent upserts returning `200` with the current resolved resource under its singular noun (`class`, `course`, `phase`, `entry`, `attempt`; the `*PutResponse` types), whether new, duplicate or superseded (CONTRACTS §1.5, §8.3).
- [ ] Treat an identical re-delivery as a no-op with no client-visible notification (CONTRACTS §4, §8.3).
- [ ] Apply Attempt pushes partially: an omitted field is untouched, and an explicit `{ "state": "not-yet" }` resets it (CONTRACTS §8.3).
- [ ] Implement `DELETE /ingest/v2/attempts/{phaseId}/{bib}`: `204` whether or not it existed; remove the Attempt and its standing entries (CONTRACTS §8.3).
- [ ] Implement `DELETE /ingest/v2/phases/{phaseId}`: `204` whether or not it existed; remove the Phase, every Attempt of it, its classification rows and every Standing whose scope names it; a later `PUT` of the Phase creates it again (CONTRACTS §8.3).
- [ ] Implement `PUT /ingest/v2/phases/{phaseId}/attempts` as a replace: Attempts absent from the body are removed (CONTRACTS §8.3; ADR-015).
- [ ] Implement `PUT /ingest/v2/oncourse` as a whole replace of the on-course set, in course order, with `featuredByUpstream`; stub an `attemptId` not yet pushed (CONTRACTS §8.3).
- [ ] Never be upsert-only: a retraction, a contradiction and a run-generation change arrive as explicit `not-yet` and must take effect (CONTRACTS §8.3; ADR-005; ADR-015).
- [ ] Store every Attempt's `gates` as pushed (CONTRACTS §8.3).
- [ ] Accept the Entry body's `isTeam` flag and serve it as `Entry.isTeam` (CONTRACTS §2.5, §8.3).
- [ ] Wrap the bare values of Class, Phase, Entry and Course bodies as `known`, `source: 'bridge'`, `observedAt` the ingest time, `confidence: 'authoritative'`, `provisional: false`; keep the `source` the bridge states on Attempt fields (CONTRACTS §1.2, §8.3).
- [ ] Store a `null` in a nullable body field (`club`, `nation`, `ageCategoryId`, `eventBib`, `courseId`, `scheduledStart`, `programmeOrder`, `title`) as `unavailable{reason:'not-applicable'}`; keep a member's `externalId: null` as `null` inside the `known` `members` value, never wrapped (CONTRACTS §2.5, §8.3).
- [ ] Accept forward references: create a stub for a `classId` or `courseId` not yet pushed (CONTRACTS §8.3).
- [ ] Accept `layout`, `slots` and `captions` as optional keys of the Course push: store a present one `known`, wrapped as every bare value, and an absent one `not-yet` (CONTRACTS §2.12, §8.3).
- [ ] Expect no Course push for a course whose `gates` is not known on site, and hold the stub from the Phase's `courseId` until one comes (CONTRACTS §8.3).
- [ ] Implement `PUT /ingest/v2/event` with any non-empty subset of `name`, `details` and `status`, answering `200 { event, status }`; set `details` whole, both dates required, stored `known` with `source: 'operator-write'` and the time of the request; count it as no results push, neither for the event's state nor for `receiving`; emit nothing on the stream (CONTRACTS §2.2, §8.3).
- [ ] Store the event's state with the time it last changed, starting `upcoming`; without a person move it only by the three rules of CONTRACTS §8.3 (first data: `upcoming` to `live`; races over: `live` to `finished`, never on a push that creates a Phase; racing again: `finished` to `live`); let a request with either credential set any of the four states at any time; leave `official` only on a request; accept pushes in every state (CONTRACTS §8.3, §8.5).
- [ ] Accept the event image at `PUT /ingest/v2/event/image` and `PUT /admin/v1/events/{eventId}/image` as `image/png`, `image/jpeg` or `image/webp` of at most 524,288 bytes, else `400 validation-failed` naming `image`; remove it with `DELETE` on the same paths; serve it without authentication at `GET /public/events/{eventId}/image` with its stored type, `404 image-not-found` for an event without one; give `imageUrl` a version that changes with the image, `null` without one (CONTRACTS §1.4, §8.1, §8.3, §8.4).
- [ ] Expect no `format` token on a Phase; store `kind`, `scoringKind`, `pair` and `heats`, and serve `LivePhase` (CONTRACTS §8.3; ADR-007).
- [ ] Take one resource changing as the unit of transfer, never a file, a day or an event (CONTRACTS §8.3; ADR-005).
- [ ] When pushes stop, keep the last on-course set and the last running values; clear nothing by the passage of time (CONTRACTS §8.3).
- [ ] Emit per push, one request being one ingest unit (CONTRACTS §1.6): `attempt.updated` for a partial Attempt push, `attempt.deleted` for an Attempt `DELETE`, `phase.deleted` for a Phase `DELETE` (with no `standing.updated` for the Standings it removes), `scope.replaced` for a Phase replace, the matching `*.updated` for Class, Phase, Entry and Course, `oncourse.updated` for the on-course set, then `standing.updated` for every affected Standing; nothing for the event resource or the image (CONTRACTS §8.3, §8.4).

**Validation**
- [ ] Reject a malformed body with `400 validation-failed` and `error.details: [{field, issue}]` naming each refused field (CONTRACTS §1.4, §8.3).
- [ ] Require the `externalId` key on every member, `null` allowed; reject an omitted key, a bare string or an object without `scheme` with `400 validation-failed` (CONTRACTS §8.3; ADR-006).
- [ ] Reject values outside the closed vocabularies, such as `discipline`, `scoringKind`, `kind`, `combination`, statuses and marks, with `400 validation-failed`; never extend them (CONTRACTS §8.6).
- [ ] Reject a raw vendor payload with `400 vendor-payload-rejected` (CONTRACTS §8.6; ADR-005).
- [ ] Reject a body missing a required identity key; offer no non-idempotent operation (CONTRACTS §8.6).
- [ ] Accept `birthDate` as optional and as entered, and keep whatever was pushed (CONTRACTS §8.3, §8.4).

**Organiser corrections**
- [ ] Accept a direct correction, with the event's key, with `source: 'operator-write'` and `provisional: false`, whether or not the bridge is online (CONTRACTS §8.5; ARCHITECTURE §3).
- [ ] Present it immediately; let no routine bridge re-delivery displace it; displace it only by a later assertion of the same kind, or by a results-table observation that changes the bridge's retained value (CONTRACTS §4, §8.5; ADR-005).
- [ ] Accept the correction of a mis-bibbed run as a re-pointed `entry` (CONTRACTS §4, §8.5).

**Public read**
- [ ] Serve `GET /public/events` with `status=upcoming|live|finished|official|all`, `cursor`, `limit` (default 50, maximum 200), `nextCursor` (always present, `null` on the last page) and `asOfSeq` (CONTRACTS §8.4).
- [ ] Serve each calendar entry's `status` as the event's stored state, never derived from push recency; serve `receiving` as `true` while a results push was accepted within the last 5 minutes, a named constant (CONTRACTS §8.3, §8.4).
- [ ] Read "now" for `receiving` through an injected `Clock`, never `Date.now()` (TEST-ARCHITECTURE §3.1, §5).
- [ ] Compute `dateRange` from the event's Phase dates once it has any, else from `details.startDate` and `details.endDate`, else `null`; serve `subtitle` and `venue` from `details`, `null` while it is not known or lacks the field; order an unfiltered list `live` by latest push, then `upcoming` by soonest start with those lacking a `dateRange` last, then `finished` and `official` together by latest end; answer "no match" with an empty list, never `404` (CONTRACTS §8.4).
- [ ] Take `organiserName` and `birthDatePublication` from the event's creation or a master `PATCH` (CONTRACTS §8.1, §8.4).
- [ ] Serve the event, entries, standings and attempts reads with `asOfSeq` and their `404` codes, the event read with `status`, `receiving` and `imageUrl` as on the calendar, without authentication and without requiring the reader to know the owning organiser (CONTRACTS §2.1, §8.4).
- [ ] Serve `GET /public/events/{eventId}/oncourse`, and push `oncourse.updated`, each with the set as last pushed, in course order, `featuredByUpstream`, and `asOf` the push's ingest time, `null` on the read before the event's first on-course push (CONTRACTS §7.2, §8.4).
- [ ] Serve every public `Standing`, in reads and on the stream, without `anomalies` (CONTRACTS §2.7, §8.4).
- [ ] Apply the per-event `birthDatePublication` setting, set with the master credential: `'year'` by default, serving `birthYear` only, `null` where no `birthDate` was pushed; `'full'` serving `birthDate` as pushed, absent where none was; `'none'` serving neither key; the same in reads and on the stream (CONTRACTS §8.4).
- [ ] Serve `GET /public/events/{eventId}/stream` as `text/event-stream`, carrying `attempt.updated`, `attempt.deleted`, `phase.updated`, `phase.deleted`, `entry.updated`, `class.updated`, `course.updated`, `standing.updated`, `oncourse.updated` and `scope.replaced`, each with its `seq`, and a `heartbeat` `{ type: 'heartbeat', asOfSeq, serverTime }` at least every 15 s; every frame a default `message` event whose `data` is one JSON object carrying `type` (CONTRACTS §1.6, §8.4).
- [ ] Never send `write.updated`, `sources.updated`, `check.updated`, `flag.updated`, `event.changed` or `diagnostics.updated` on the stream (CONTRACTS §2.10, §4, §8.4).
- [ ] Encode every envelope as the wire encoding requires, `eventTime` omitted rather than `null`, so that every envelope and error validates against the two wire schemas (CONTRACTS §1.2, §1.7).

**Tests**
- [ ] Run, through a thin adapter into its own merge function, the 24 tier-1 vectors CONFORMANCE-VECTORS §1 lists for the live tier, applying each vector's ingest units as §1 defines them, one ingest request being one unit, resolving each field name and `scope` to the Attempt, its Entry or its Phase as §1 defines ("Scope of a field"), matching `expect` as §1 defines (a `not-yet` or `unavailable` envelope whole, a `known` one as a subset), and asserting that count: `INV-1` except the two scope-snapshot ones, `INV-3`, `trichotomy`, `INV-4`, `INV-5`, `INV-6`, `under-review`, `phase-status-transition`, `live-ingest`, the two `operator-correction-*` vectors, and `standing-assembly` except the three anomaly vectors (CONFORMANCE-VECTORS §1, §2; CONTRACTS §1.6; TEST-ARCHITECTURE §3.1).
- [ ] Add tier-1 time-window vectors for the calendar's `receiving`: just under, exactly at and just over 5 minutes (TEST-ARCHITECTURE §3.1).
- [ ] Verify tenant isolation with the store's own integration tests: no leakage between two keys with equal local ids, no cross-event access, the event resource and its image reaching only the key's event, a master route refusing an event's key and a results push refusing the master credential, `403` for a revoked key, `404` for an unknown `eventId` (TEST-ARCHITECTURE §3.5; CONFORMANCE-VECTORS §3; CONTRACTS §8.1).

---

## live-mini-client

- [ ] Own spectator-facing layout, locale and its own, likely lighter, display-lifetime policy (ARCHITECTURE §3).
- [ ] Provide the on-course view, with running time and penalties as they come in (ARCHITECTURE §3; CONTRACTS §8.3).
- [ ] Hydrate from the public reads, including `/public/events/{eventId}/oncourse`, and take updates from the SSE stream, branching on `data.type` of default `message` events; apply nothing from `heartbeat`, which carries `asOfSeq` and no `seq` (CONTRACTS §8.4; ARCHITECTURE §8).
- [ ] Handle `404 event-not-found`, `class-not-found` and `phase-not-found` (CONTRACTS §1.4, §8.4).
- [ ] On `429 rate-limited` from a public read or the opening of the stream, and on a stream the service closed: keep everything shown, marked stale, never cleared; repeat the §1.6 handshake in full (without a stream, the refused read alone), sending no request until `Retry-After` seconds have passed since the `429` (`RULINGS.md` R-39) (CONTRACTS §1.4, §1.6, §8.4).
- [ ] Render the calendar from the delivered `status` (`upcoming`, `live`, `finished`, `official`), with `subtitle`, `venue`, `dateRange` and `imageUrl` as delivered; page with `cursor` and `nextCursor`, stopping at `null`; treat an empty list as "no events match" (CONTRACTS §8.4).
- [ ] Take a changed name, details, state or image from a re-read of the calendar or of the event, at an interval of its own; the stream carries none of them (CONTRACTS §8.4).
- [ ] Show an event (one timing file, which may span days) as one calendar entry, with results grouped by Phase `date` (ARCHITECTURE §6.E; CONTRACTS §2.2).
- [ ] Order the on-course view by the pushed set; treat an Attempt's `courseOrder` as informational, since it may lag (CONTRACTS §8.3, §8.4).
- [ ] Take the on-course set's age from `asOf` on the on-course read (`null` before any push) and on `oncourse.updated` (CONTRACTS §2.6, §7.2, §8.4).
- [ ] Show a `running` value from a read (hydration, the re-read after a reconnect or after the stream ends) frozen and stale from the start, without an age; tick only a `running` value received in a stream message, for at most `runningStaleAfterSeconds` past its receipt (`RULINGS.md` R-31) (CONTRACTS §2.6, §8.4).
- [ ] Show no on-course display unless the event's `status` is `live` and `receiving` is `true` (`RULINGS.md` R-31) (CONTRACTS §8.4).
- [ ] Feature by default the first Attempt of the on-course set; offer `featuredByUpstream` only as the optional alternative (CONTRACTS §8.4; ARCHITECTURE §2).
- [ ] Take each on-course athlete's `status`, `running` outcome, judged `gates` and `timeToBeat` from `attempt.updated` (CONTRACTS §8.3).
- [ ] Show a listed Attempt whose `status` is `finished` or a mark as a finisher still on upstream's list; how long it stays visible is the client's own policy (CONTRACTS §8.3, §8.4; ARCHITECTURE §2).
- [ ] On `attempt.deleted`, remove the Attempt and its standing entries (CONTRACTS §8.4).
- [ ] On `phase.deleted`, remove the Phase, its Attempts and every Standing whose scope names it (CONTRACTS §8.4).
- [ ] Show a classification Standing (`XER`, `SLER`, `WWER`) as delivered, dated by its `asOf`, which lags the contributing Phases until the operator recalculates; a Kayak Cross class may have none, and then shows every Cross Phase's own standing, the time trial included, and no overall result (CONTRACTS §2.4, §5, §8.3).
- [ ] Label a Phase from its organiser-authored `title` when present, else from `stage`, `pair.role`, `combination`, `heats`, `scoringKind` and `kind`; expect no `format` token; `stage` is what tells a Cross semi-final from its final (CONTRACTS §2.4, §8.3; ADR-007; DERIVATIONS §9).
- [ ] Show birth data only as served: `birthYear`, `birthDate` or neither, per the event's publication setting (CONTRACTS §8.4).
- [ ] Expect no `anomalies`, diagnostics, `write.updated`, `sources.updated`, `check.updated`, `flag.updated` or `event.changed` on the live tier (CONTRACTS §2.7, §4, §8.4).

---

## Gaps and conflicts

None open.

---

## Parked: needs machinery that is not built

These obligations need the fixture capture, admission and catalogue that are not built (TEST-ARCHITECTURE §3.2, §6); they return to their sections above when that machinery exists.

Until then a rendering client's CI may run on its own hand-authored synthetic fixtures (`RULINGS.md` R-27). It validates them and fails on a `domainLayerVersion.contract` mismatch with the version of its pinned contract package, as TEST-ARCHITECTURE §4 says for a client's own synthetic fixtures.

### From Common — All four deployables

- [ ] Pin a specific domain-state fixture set by id and version in a committed reference; never a floating "latest" (TEST-ARCHITECTURE §6).
- [ ] Consume only fixtures whose `admitted.status` is `admitted`, which `schemas/fixture-admitted.schema.json` allows only with gate 1 and gate 2 true, a window spanning whole races checked against published results with no mismatch, and a `human-checked-<date> by <name>` line certifying the fixture; read `evidence.gate2.exercised` for the properties the window evaluated zero times, for which the fixture is no evidence (TEST-ARCHITECTURE §3.2, §4, §6; ADR-017).
- [ ] Fail, loudly, on a `domainLayerVersion.contract` mismatch between a fixture and the consumer (for a client's own synthetic fixtures until the admission machinery exists, the `version` of its pinned contract package); re-pin deliberately instead of warning; a `generator` change is re-admitted upstream, never re-pinned here (TEST-ARCHITECTURE §4, §6).

### From Common — Rendering clients, Tests

- [ ] Feed tier-3 tests domain-state fixtures, from tier 2 or synthetic, never recordings or raw Canoe123 traffic (TEST-ARCHITECTURE §3.3).
- [ ] Write threshold cases as hand-authored `source.kind: "synthetic"` fixtures with a `reason`, in the same format (TEST-ARCHITECTURE §3.3, §4).

### From live-mini-server, Tests

- [ ] Replay each admitted domain-state fixture's deltas as the §8.3 pushes they correspond to, check that values read back over the public reads match, and run the deltas-only gate-2 properties (those marked **D**) on the resulting public stream (TEST-ARCHITECTURE §3.2, §7).
