/**
 * The presented Attempt: envelopes, `provisional`, the gate cell merge and the values built from others (CONTRACTS §1.2, §2.6;
 * DERIVATIONS §4.4, §4.6). Computed from retention alone; nothing here is stored.
 */
import { r3 } from '../ingest/common.js';
import { isNoResultMark, present, presentStatus } from './precedence.js';
import { boundSlots, fmtFor, isInstant, siblingAttempt } from './registry.js';
import type { Observed, UnavailableReason } from '@opencanoetiming/c123-contract';
import type { Attempt, AttemptState, CoreState, Gate, Slot } from './types.js';

const NOT_YET = { state: 'not-yet' } as const;
const NOT_APPLICABLE = { state: 'unavailable', reason: 'not-applicable' } as const;

/**
 * A retained slot as the contract's envelope of `T` (§1.2): the one place retention meets the contract (#559). Retention keeps what the
 * elements state untyped (`Slot.value`, `Slot.reason`); `T` is the type the field was parsed as, named where the view names the field.
 */
export function envelope<T>(slot: Slot | undefined, provisional: boolean, eventTime?: string): Observed<T> {
  if (slot === undefined || slot.state === 'not-yet') return NOT_YET;
  if (slot.state === 'unavailable') return { state: 'unavailable', reason: slot.reason as UnavailableReason };
  return {
    state: 'known',
    value: slot.value as T,
    observedAt: slot.observedAt,
    ...(isInstant(eventTime) ? { eventTime } : {}),
    source: slot.source,
    confidence: slot.confidence,
    provisional,
  };
}

/**
 * INV-2 rule 1's exception: while the Attempt is listed each cell takes the newest judged value of either kind. `belowOperator`: the vector
 * presented from rules 1-3 alone, the base of a write's whole vector (rule 4).
 */
export function presentGates(a: AttemptState, belowOperator = false): Slot | undefined {
  const all = a.slots.get('gates');
  let fs = all;
  if (belowOperator && all !== undefined) {
    fs = { ...all };
    delete fs.operator;
  }
  const shown = present(fs);
  if (
    fs === undefined ||
    shown === undefined ||
    fs.operator !== undefined ||
    shown.kind === 'inference' ||
    shown.state !== 'known'
  )
    return shown;
  const inf = fs.inference;
  if (!a.listed || inf?.state !== 'known')
    return { ...shown, observedAt: cellsChangedAt(a, shown, shown.value as Gate[], shown) };
  const onCourse = new Map((inf.value as Gate[]).map((g) => [g.number, g.penalty]));
  // by first ingestion: a re-delivered row is no newer judging (INV-5)
  const newestIsOnCourse = inf.at > shown.at || (inf.at === shown.at && inf.seq > shown.seq);
  const value = (shown.value as Gate[]).map((g) => {
    const stream = onCourse.get(g.number) ?? null;
    return { ...g, penalty: newestIsOnCourse ? (stream ?? g.penalty) : (g.penalty ?? stream) };
  });
  return { ...shown, value, observedAt: cellsChangedAt(a, shown, value, newestIsOnCourse ? inf : shown) };
}

/** §1.2: the merged vector's `observedAt` is the element's that last changed the presented cells: unchanged cells keep the one presented (INV-5). */
function cellsChangedAt(a: AttemptState, row: Slot, cells: Gate[], newest: Slot): string {
  const text = a.sent.get('gates');
  if (text === undefined) return newest.observedAt;
  const sent = JSON.parse(text) as { value?: unknown; observedAt?: string; source?: string; confidence?: string };
  const same =
    sent.confidence === row.confidence &&
    sent.source === row.source &&
    JSON.stringify(sent.value) === JSON.stringify(cells);
  return same && sent.observedAt !== undefined ? sent.observedAt : newest.observedAt;
}

const judgedCells = (gates: Slot | undefined): boolean | undefined =>
  gates?.state === 'known' && Array.isArray(gates.value) && gates.value.length > 0
    ? (gates.value as Gate[]).every((g) => g.penalty !== null)
    : undefined;

const JUDGED: ReadonlySet<string> = new Set([
  'outcome',
  'gates',
  'faults',
  'placement',
  'pairTotal',
  'countingRun',
  'underReview',
  'qualified',
]);
/** §1.2's heat exemption: upstream's whole result, asserted after the judging. The heat's `faults` stays under the clause. */
const HEAT_ASSERTED: ReadonlySet<string> = new Set(['outcome', 'placement', 'underReview', 'qualified']);

interface Judging {
  gates: Slot | undefined;
  closed: boolean;
  /** Not `known` because no course is bound (§1.2). */
  unjudgeable: boolean;
  /** §1.2's first exemption: `status` absent or `not-started`, a row with neither time nor mark. */
  noRun: boolean;
  /** §1.2's second exemption: a Kayak Cross heat whose placement is presented. */
  heatPlaced: boolean;
}

/** §1.2, §4.4. `status` is never provisional, and neither is what no judging can move. */
function isProvisional(a: AttemptState, field: string, slot: Slot, j: Judging): boolean {
  if (slot.kind === 'operator') return slot.provisional === true;
  if (slot.kind === 'inference') return JUDGED.has(field);
  if (!JUDGED.has(field)) return false;
  if (a.carried.has(field)) return true;
  if (j.closed || j.noRun || (j.heatPlaced && HEAT_ASSERTED.has(field))) return false;
  const complete = judgedCells(j.gates) ?? slot.judgingComplete;
  return complete === false || complete === null || (complete === undefined && j.unjudgeable);
}

function outcomeValue(s: CoreState, a: AttemptState, slot: Slot, gates: Slot | undefined): unknown {
  const o = slot.value as { kind?: string; runSeconds?: number } | undefined;
  // §4.4: a second run's penalty is the sum of the merged cells; the row's own Pen and Total describe the counting run
  if (
    slot.kind !== 'row' ||
    slot.source !== 'tcp' ||
    o?.kind !== 'duration' ||
    fmtFor(s, a.phaseId).pair?.role !== 'second'
  )
    return slot.value;
  if (gates?.state !== 'known' || o.runSeconds === undefined) return slot.value;
  const penaltySeconds = (gates.value as Gate[]).reduce((sum, g) => sum + (g.penalty ?? 0), 0);
  return { ...o, penaltySeconds, totalSeconds: r3(o.runSeconds + penaltySeconds) };
}

/**
 * §1.2, §4.4: a run-2 outcome whose penalty is the merged sum is presented with the instant of the element that last changed
 * `runSeconds` or a presented merged cell; an unchanged value keeps the one presented (INV-5).
 */
function mergedOutcomeAt(a: AttemptState, row: Slot, value: unknown, gates: Slot | undefined): string {
  const text = a.sent.get('outcome');
  if (text === undefined) return row.observedAt;
  const sent = JSON.parse(text) as {
    value?: { kind?: string; runSeconds?: number };
    observedAt?: string;
    source?: string;
    confidence?: string;
  };
  if (sent.source !== row.source || sent.confidence !== row.confidence || sent.observedAt === undefined)
    return row.observedAt;
  if (JSON.stringify(sent.value) === JSON.stringify(value)) return sent.observedAt;
  const sameRun =
    sent.value?.kind === 'duration' && sent.value.runSeconds === (value as { runSeconds?: number }).runSeconds;
  return sameRun && gates?.state === 'known' ? gates.observedAt : row.observedAt;
}

/** `eventTime` of a presented outcome: its own, else the on-course finish with the same `Time`, whichever arrived first (§4.4); a row INV-2c's guard refuses gives none (round 24). */
export function finishOf(a: AttemptState, slot: Slot): string | undefined {
  if (slot.eventTime !== undefined) return slot.eventTime;
  const time = slot.value as { kind?: string; runSeconds?: number } | undefined;
  if (time?.kind !== 'duration') return undefined;
  if (a.gen.finish?.runSeconds === time.runSeconds && a.gen.finish?.eventTime !== undefined)
    return a.gen.finish.eventTime;
  const xml = a.slots.get('outcome')?.xml;
  // against the row's first ingestion, not its age: a rotation re-delivering the row must not take the time back (INV-5)
  const later = xml?.age !== null && xml?.age !== undefined && xml.age > slot.at;
  return later && (xml.value as { runSeconds?: number } | undefined)?.runSeconds === time.runSeconds
    ? xml.eventTime
    : undefined;
}

/** The finish `eventTime` an Attempt presents, for `duplicate-finish` (§2.6). */
export function presentedFinish(a: AttemptState): string | undefined {
  if (isNoResultMark(presentStatus(a.slots.get('status'))?.value)) return undefined;
  const slot = present(a.slots.get('outcome'));
  if (slot?.state !== 'known' || (slot.value as { kind?: string } | undefined)?.kind !== 'duration') return undefined;
  const finish = finishOf(a, slot);
  return isInstant(finish) ? finish : undefined;
}

/** §4.5: run 1 unavailable once run 2 has been observed and neither path can supply it. */
function firstRunUnavailable(s: CoreState, phaseId: string, bib: string): Observed<never> | undefined {
  const reason = s.options.xmlConfigured === false ? 'not-configured' : undefined;
  if (reason === undefined || s.xmlRead) return undefined;
  const fmt = fmtFor(s, phaseId);
  if (fmt.pair?.role !== 'first') return undefined;
  const second = siblingAttempt(s, phaseId, bib);
  if (second === undefined) return undefined;
  if (
    present(second.slots.get('outcome'))?.state !== 'known' &&
    !isNoResultMark(presentStatus(second.slots.get('status'))?.value)
  )
    return undefined;
  return { state: 'unavailable', reason };
}

/** The value type of an enveloped Attempt field. */
type ValueOf<K extends keyof Attempt> = Attempt[K] extends Observed<infer T> ? T : never;

export function viewAttempt(s: CoreState, a: AttemptState): Attempt {
  const fmt = fmtFor(s, a.phaseId);
  const statusSlot = presentStatus(a.slots.get('status'));
  const closed = a.gen.completed || a.left || isNoResultMark(statusSlot?.value);
  const gates = presentGates(a);
  // §1.2, §4.4: not `known` because no course is bound or configured (provisional until the run closes). A parser stamps a row only against
  // a course (null without one), so an unstamped result is this case
  const judging = fmt.cross ? present(a.slots.get('faults')) : gates;
  const judged: Judging = {
    gates,
    closed,
    unjudgeable: boundSlots(s, a.phaseId) === undefined && judging?.state !== 'known',
    noRun: statusSlot === undefined || statusSlot.value === 'not-started',
    heatPlaced: fmt.heats && present(a.slots.get('placement'))?.state === 'known',
  };
  const field = <K extends keyof Attempt>(
    name: K,
    slot: Slot | undefined = present(a.slots.get(name)),
  ): Observed<ValueOf<K>> => envelope(slot, slot !== undefined && isProvisional(a, name, slot, judged));

  const outcomeSlot = present(a.slots.get('outcome'));
  let outcome: Attempt['outcome'];
  if (statusSlot !== undefined && isNoResultMark(statusSlot.value)) {
    outcome = envelope({ ...statusSlot, value: { kind: 'no-result', status: statusSlot.value } }, false); // §2.6: the presentation of `status`
  } else if (outcomeSlot === undefined || outcomeSlot.state !== 'known') {
    outcome =
      (outcomeSlot === undefined ? firstRunUnavailable(s, a.phaseId, a.bib) : undefined) ??
      field('outcome', outcomeSlot);
  } else {
    const value = outcomeValue(s, a, outcomeSlot, gates);
    const observedAt =
      value === outcomeSlot.value ? outcomeSlot.observedAt : mergedOutcomeAt(a, outcomeSlot, value, gates);
    outcome = envelope(
      { ...outcomeSlot, value, observedAt },
      isProvisional(a, 'outcome', outcomeSlot, judged),
      finishOf(a, outcomeSlot),
    );
  }

  return {
    attemptId: a.id,
    phaseId: a.phaseId,
    bib: a.bib,
    entry: envelope(present(a.slots.get('entry')), false),
    run: {
      state: 'known',
      value: a.gen.n,
      observedAt: a.gen.firstEnvelope.observedAt,
      source: a.gen.firstEnvelope.source,
      confidence: 'authoritative',
      provisional: false,
    },
    status: envelope(
      statusSlot,
      false,
      statusSlot?.value === 'finished' ? (a.gen.finish?.eventTime ?? statusSlot.eventTime) : undefined,
    ),
    outcome,
    gates: fmt.cross ? NOT_APPLICABLE : field('gates', gates),
    splits: a.splitsUnarmed === true ? NOT_APPLICABLE : field('splits'),
    faults: field('faults'),
    placement: field('placement'),
    pairTotal: field('pairTotal'),
    countingRun: field('countingRun'),
    startOrder: field('startOrder'),
    scheduledStart: field('scheduledStart'),
    heat: field('heat'),
    startLane: field('startLane'),
    courseOrder: field('courseOrder'),
    timeToBeat: field('timeToBeat'),
    underReview: field('underReview'),
    qualified: field('qualified'),
  };
}

/** A never-observed Attempt: every field `not-yet`, or run 1 unavailable (§4.5). */
export function viewUnknownAttempt(s: CoreState, id: string): Attempt {
  const cut = id.lastIndexOf(':');
  return {
    attemptId: id,
    phaseId: id.slice(0, cut),
    bib: id.slice(cut + 1),
    entry: NOT_YET,
    run: NOT_YET,
    startOrder: NOT_YET,
    scheduledStart: NOT_YET,
    heat: NOT_YET,
    startLane: NOT_YET,
    status: NOT_YET,
    outcome: firstRunUnavailable(s, id.slice(0, cut), id.slice(cut + 1)) ?? NOT_YET,
    gates: NOT_YET,
    splits: NOT_YET,
    faults: NOT_YET,
    courseOrder: NOT_YET,
    timeToBeat: NOT_YET,
    placement: NOT_YET,
    pairTotal: NOT_YET,
    countingRun: NOT_YET,
    underReview: NOT_YET,
    qualified: NOT_YET,
  };
}

/** Whether the two sources' values of a field are both settled (INV-2b). */
export function settled(a: AttemptState, slot: Slot | undefined): boolean {
  if (slot === undefined || a.gen.completed || a.left) return slot !== undefined;
  return slot.judgingComplete === undefined || slot.judgingComplete === true;
}
