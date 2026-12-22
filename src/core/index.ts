/**
 * The merge core: the single interpretation locus (CONTRACTS §4; ADR-003, ADR-013, ADR-015, ADR-017). Pure: no wall clock, no
 * timers, no I/O; time comes only from the elements. Elements are `parseTcp` and `parseXmlSnapshot` output plus the reader's and
 * the connection's events, delivered one unit at a time (`applyUnit`), and a unit notifies once, after its last element (§1.6).
 *
 * This file only dispatches. Retention, precedence, generations, retraction and presentation live in their own modules.
 */
import {
  applyListing,
  applyLeaveRule,
  leave,
  list,
  observeStreamOutcome,
  observeStreamStatus,
  oncourseView,
} from './oncourse.js';
import { isMark } from './precedence.js';
import { currentDiagnostics, flush } from './notify.js';
import { phaseResource, attemptFor, createdAgain, deriveFirstRunSiblings, fmtFor, resource } from './registry.js';
import {
  FIRST_RUN_FIELDS,
  PAIR_FIELDS,
  SECOND_RUN_EMPTY_FIELDS,
  absentRow,
  applySchedule,
  emptied,
  settleSchedule,
  hasResult,
  retract,
} from './retraction.js';
import { retain, fieldSlots, slotOf, tick } from './retention.js';
import { applyRow, floorStatus, putCells, putIdentity, putStanding, rebindCells } from './rows.js';
import {
  applyClassification,
  dirtyHandle,
  observeResource,
  refreshCourses,
  viewClass,
  viewCourse,
  viewEntry,
  viewPhase,
} from './resources.js';
import { settleWrites, submitWrite, wireWrite } from './writes.js';
import { viewAttempt, viewUnknownAttempt } from './presentation.js';
import { markOf, startGeneration } from './generations.js';
import type { Standing, WriteRequest } from '@opencanoetiming/c123-contract';
import type {
  Attempt,
  AttemptState,
  ClassificationRow,
  ClassificationState,
  ClassView,
  CoreState,
  CourseView,
  Diagnostic,
  DiagnosticElement,
  Element,
  EntryView,
  EventSignal,
  IngestDiagnostic,
  MergeCoreOptions,
  Message,
  Observation,
  OperatorWrite,
  PhaseView,
  Row,
  ScopeSnapshot,
  SnapshotRow,
  Source,
} from './types.js';

export type { IngestDiagnostic, MergeCoreOptions } from './types.js';

export interface MergeCore {
  /** Merges one unit and notifies once. Returns what the core derived at it: the `oncourse-left` of the leave rule (DERIVATIONS §4.1). */
  applyUnit(elements: readonly Element[]): Element[];
  presented(attemptId: string): Attempt;
  /** The Entry `entryId`; without one, the Entry a vector's unnamed observations address; none, `{}`. */
  entry(entryId?: string): EntryView | Record<string, never>;
  /** An unknown id: the id alone. */
  phase(phaseId: string): PhaseView;
  attempts(): string[];
  /** Read-only views for hydration (CONTRACTS §7.1): every resource the core holds, as `phase()` and `entry()` serve them. */
  phaseIds(): string[];
  entryIds(): string[];
  classIds(): string[];
  courseIds(): string[];
  class(classId: string): ClassView;
  course(courseId: string): CourseView | Pick<CourseView, 'courseId'>;
  /** The Standings as last sent. */
  standings(): Standing[];
  oncourse(): { attemptIds: string[]; featuredByUpstream: string | null; asOf: string | null };
  diagnostics(): Diagnostic[];
  writeRequest(): WriteRequest | undefined;
  /** What the write recorded at submission as the TCP source's retained target cell (DERIVATIONS §6), for its durable record; not wire. */
  retainedCell(writeId: string): { penalty: number | null } | null | undefined;
  notifications(): Message[];
  /** Hands over the messages so far and forgets them: a long run keeps no log (the sweep, later the WebSocket). */
  drainNotifications(): Message[];
  /** Hands over the ingest-only diagnostics raised so far and forgets them: the admin log's (DERIVATIONS §0.5), never `diagnostics()`. */
  drainIngestDiagnostics(): IngestDiagnostic[];
  /** The rows of a classification Phase as last admitted (DERIVATIONS §4.10), for the Standing assembly. */
  classification(phaseId: string): ClassificationState | undefined;
  counters(): CoreState['counters'];
}

const sourceOf = (el: Element): Source | undefined => {
  const v = el.source;
  return v === 'tcp' || v === 'xml' ? v : undefined;
};
const isXmlFact = (el: Element): boolean =>
  ('field' in el && el.source === 'xml') || ('snapshot' in el && el.snapshot.source === 'xml');

/** Content age comes from the event alone (CONFORMANCE-VECTORS §1 "Content age"). Its absence is a programming error, found before anything is applied. */
function validate(s: CoreState, elements: readonly Element[]): void {
  let seen = s.rewrite !== undefined;
  for (const el of elements) {
    if ('event' in el && el.event === 'xml-rewrite-detected') {
      if (!('changedAfter' in el))
        throw new Error('xml-rewrite-detected without changedAfter: the reader always stamps it (DERIVATIONS §0.3)');
      seen = true;
    } else if (isXmlFact(el) && !seen)
      throw new Error('an xml element with no xml-rewrite-detected before it (CONFORMANCE-VECTORS §1, content age)');
  }
}

/** The parsers always name an Attempt; only a vector leaves it to `context.attemptId`. Anything else is a programming error. */
function keylessAttempt(s: CoreState): string {
  if (s.options.attemptId === undefined)
    throw new Error('an element that names no Attempt, with no attemptId option (CONFORMANCE-VECTORS §1)');
  return s.options.attemptId;
}

function applyEvent(s: CoreState, el: EventSignal): void {
  switch (el.event) {
    case 'tcp-connected':
      if (s.tcpUp === true) s.epoch++; // a reconnect nobody announced still broke continuity
      s.tcpUp = true;
      return;
    case 'tcp-disconnected':
      s.tcpUp = false;
      s.epoch++;
      return;
    case 'xml-rewrite-detected': {
      const age = el.changedAfter;
      s.rewrite = { changedAfter: age === null ? null : Date.parse(age) };
      return;
    }
    case 'oncourse-empty':
      for (const a of [...s.listed.values()]) leave(s, a, el);
      return;
    case 'oncourse-left': {
      const a = s.attempts.get(el.attemptId ?? keylessAttempt(s));
      if (a !== undefined) leave(s, a, el);
      return;
    }
    case 'rebaseline':
      rebaseline(s, el);
      return;
  }
}

/** §4 step 1's list, `status` marks apart; `courseOrder`, `timeToBeat` and `status`'s lifecycle values are not on it. */
const REBASELINED = [
  'outcome',
  'gates',
  'splits',
  'faults',
  'placement',
  'pairTotal',
  'countingRun',
  'underReview',
  'qualified',
] as const;

/** Step 1 of the re-baseline (§4): upstream's result observations go; identities, `run` and the writes stay. */
function rebaseline(s: CoreState, el: Extract<EventSignal, { event: 'rebaseline' }>): void {
  const scope = el.scope;
  for (const a of s.attempts.values()) {
    if (scope.kind !== 'event' && a.phaseId !== scope.phaseId) continue;
    for (const f of REBASELINED) {
      const fs = a.slots.get(f);
      if (fs === undefined) continue;
      delete fs.tcp;
      delete fs.xml;
      delete fs.inference;
    }
    const st = a.slots.get('status');
    for (const side of ['tcp', 'xml'] as const)
      if (st !== undefined && (isMark(st[side]?.value) || st[side]?.marker === true)) delete st[side]; // lifecycle values stay
    a.cells = {};
    a.held = [];
    a.pending = [];
    a.history = {};
    a.carried.clear();
    a.gen.restated.clear();
    delete a.contradiction;
    delete a.withheld;
    s.dirtyAttempts.add(a);
    floorStatus(s, a, 'xml', el, tick(s));
  }
  if (scope.kind === 'event') s.parserDiagnostics.clear();
  else
    for (const [k, d] of s.parserDiagnostics)
      if ('attemptId' in d && d.attemptId.startsWith(`${scope.phaseId}:`)) s.parserDiagnostics.delete(k);
  s.diagnosticsDirty = true;
  s.pendingRebaseline = scope;
}

/** A `tcp` observation of the Attempt, by its delivery (§4.12: the guard of a removal reads the latest). */
const delivered = (a: AttemptState, el: Element): void => {
  a.tcpAt = Math.max(a.tcpAt ?? -Infinity, Date.parse(el.observedAt));
};

const isBlank = (row: Row): boolean =>
  !('outcome' in row) &&
  markOf(row) === undefined &&
  row['status'] !== 'finished' &&
  (row['placement'] === null || row['placement'] === undefined) &&
  !('underReview' in row) &&
  !('finishTime' in row) &&
  row['untimed'] !== true;

/** CONTRACTS §5 step 4's check: the latest XML snapshot's row of the Attempt (placement, category rank), absent where the snapshot names none. */
function snapshotRow(s: CoreState, a: AttemptState, row: Row | undefined): void {
  let next: SnapshotRow | undefined;
  if (row !== undefined) {
    const p = row['placement'] as { rank: number; order: number } | null | undefined;
    next = { placement: p === null || p === undefined ? null : { rank: p.rank, order: p.order } };
    if (typeof row['categoryRank'] === 'number') next.categoryRank = row['categoryRank'];
  }
  if (JSON.stringify(next) === JSON.stringify(a.snapshotRow)) return;
  if (next === undefined) delete a.snapshotRow;
  else a.snapshotRow = next;
  s.dirtyAttempts.add(a);
}

function applySnapshot(s: CoreState, el: ScopeSnapshot, inUnit: ReadonlySet<string>): void {
  const { source, phaseId, mode } = el.snapshot;
  const rows: Row[] = el.snapshot.rows;
  const fmt = fmtFor(s, phaseId);
  const phase = phaseResource(s, phaseId, el.observedAt);
  if (source === 'tcp') phase.tcpAt = Math.max(phase.tcpAt ?? -Infinity, Date.parse(el.observedAt));
  if (source === 'xml' && rows.length > 0) s.carried.add(phaseId); // §10 item 54 (m)
  if (fmt.kind === 'classification') {
    applyClassification(s, phaseId, source, el, rows as ClassificationRow[]);
    return;
  }
  const seq = tick(s);
  const second = fmt.pair?.role === 'second';
  const named = new Set<AttemptState>();
  for (const row of rows) {
    const a = attemptFor(s, `${phaseId}:${String(row['bib'])}`, el.observedAt, source);
    named.add(a);
    a.rowNamed = true;
    if (source === 'tcp') delivered(a, el);
    if (source === 'xml') snapshotRow(s, a, row);
    rebindCells(s, a);
    a.splitsUnarmed = s.splitsArmed === false;
    if (second && (row['timeEmpty'] === true || isBlank(row))) {
      if (hasResult(a, SECOND_RUN_EMPTY_FIELDS)) retract(s, a, source, el, SECOND_RUN_EMPTY_FIELDS, seq);
      putIdentity(s, a, source, el, row, seq);
      putStanding(s, a, source, el, row, seq);
      floorStatus(s, a, source, el, seq);
    } else if (isBlank(row) || (source === 'tcp' && mode === 'start-list')) {
      if (hasResult(a, FIRST_RUN_FIELDS)) retract(s, a, source, el, FIRST_RUN_FIELDS, seq);
      putIdentity(s, a, source, el, row, seq);
      floorStatus(s, a, source, el, seq);
    } else applyRow(s, a, source, el, row, seq);
    s.dirtyAttempts.add(a);
  }
  clearRestated(s, source, named, inUnit);
  const fields = second ? [...FIRST_RUN_FIELDS, ...PAIR_FIELDS] : FIRST_RUN_FIELDS;
  if (source === 'xml') {
    if (rows.length === 0) {
      emptied(s, phase, fields); // an XML table with no rows retracts nothing (INV-7)
      return;
    }
    phase.xmlTable = 'rows';
    for (const a of phase.attempts ?? []) if (!named.has(a)) snapshotRow(s, a, undefined);
  }
  for (const a of phase.attempts ?? []) if (!named.has(a)) absentRow(s, a, source, el, fields, seq);
}

const rowOfField = (el: Observation, field: string): Row => {
  const row: Row = { [field]: el.state === 'unavailable' ? { state: 'unavailable', reason: el.reason } : el.value };
  if ('judgingComplete' in el) row['judgingComplete'] = el.judgingComplete;
  if ('runClosed' in el) row['runClosed'] = el.runClosed;
  if (el.source === 'xml' && el.eventTime !== undefined) row['finishTime'] = el.eventTime;
  return row;
};

/** A listing's cells, in Kayak Cross the `faults` built from them, are an on-course inference however the element is stamped (§1.2). */
const STREAM_CELLS = { confidence: 'inferred' } as const;

function observeAttempt(s: CoreState, a: AttemptState, el: Observation | OperatorWrite, field: string): void {
  const seq = tick(s);
  const source = sourceOf(el) ?? 'tcp';
  if (field === 'splits') {
    a.splitsUnarmed = s.splitsArmed === false;
    s.dirtyAttempts.add(a);
  }
  if (el.source === 'operator-write') {
    submitWrite(s, a, el, field, seq);
    return;
  }
  if (source === 'tcp') delivered(a, el);
  if (el.kind !== 'inference') {
    a.rowNamed = true;
    applyRow(s, a, source, el, rowOfField(el, field), seq);
    return;
  }
  if (field === 'run') {
    if (typeof el.value === 'number' && el.value > a.gen.n) startGeneration(s, a, el, el.eventTime, seq);
    s.dirtyAttempts.add(a);
    return;
  }
  list(s, a, el);
  switch (field) {
    case 'onCourse':
      applyListing(s, a, el, el.value as { dtStart: string | null; dtFinish: string | null }, seq);
      return;
    case 'status':
      observeStreamStatus(s, a, el, el.value, seq);
      return;
    case 'outcome':
      observeStreamOutcome(s, a, el, el.value as { kind: string; runSeconds?: number }, seq);
      return;
    case 'cells':
      putCells(
        s,
        a,
        'inference',
        el.value as (number | null)[],
        slotOf(s, el, 'tcp', 'inference', [], seq, STREAM_CELLS),
      );
      return;
  }
  const extra = el.judgingComplete !== undefined ? { judgingComplete: el.judgingComplete } : {};
  const value = el.state === 'unavailable' ? { state: 'unavailable', reason: el.reason } : el.value;
  const confidence = el.confidence === 'inferred' || field === 'gates' || field === 'faults' ? STREAM_CELLS : {};
  // A listing's `entry` is rule 2's `tcp` side, so an `xml` row restating it moves nothing
  if (
    retain(
      fieldSlots(a.slots, field),
      field === 'entry' ? 'tcp' : 'inference',
      slotOf(s, el, 'tcp', 'inference', value, seq, { ...extra, ...confidence }),
    )
  )
    s.dirtyAttempts.add(a);
}

function observe(s: CoreState, el: Observation | OperatorWrite): void {
  const field = el.field;
  const source = sourceOf(el) ?? 'tcp';
  if (field === 'featuredByUpstream') {
    s.featured = el.value as CoreState['featured'];
    return;
  }
  // a write addresses its Attempt, or the vector's keyless one
  if (el.source === 'operator-write' || el.attemptId !== undefined) {
    observeAttempt(s, attemptFor(s, el.attemptId ?? keylessAttempt(s), el.observedAt, source), el, field);
    return;
  }
  const { entryId, classId, courseId, phaseId } = el;
  if (entryId !== undefined || el.resource === 'entry') {
    const r = resource(s.entries, entryId ?? '');
    if (observeResource(s, r, el, field, source, tick(s))) s.dirtyResources.add(dirtyHandle('entry', r));
  } else if (classId !== undefined) {
    const r = resource(s.classes, classId);
    if (observeResource(s, r, el, field, source, tick(s))) s.dirtyResources.add(dirtyHandle('class', r));
  } else if (courseId !== undefined) {
    const r = resource(s.courses, courseId);
    if (observeResource(s, r, el, field, source, tick(s))) s.dirtyResources.add(dirtyHandle('course', r));
  } else if (phaseId !== undefined) {
    const r = phaseResource(s, phaseId, el.observedAt);
    if (el.source === 'tcp') r.tcpAt = Math.max(r.tcpAt ?? -Infinity, Date.parse(el.observedAt)); // §4.12: the removal's guard
    if (observeResource(s, r, el, field, source, tick(s))) s.dirtyPhases.add(r);
  } else observeAttempt(s, attemptFor(s, keylessAttempt(s), el.observedAt, source), el, field);
}

/** Parser diagnostics of the kinds `GET /api/diagnostics` serves; a restated row replaces its Attempt's. Every other kind the parser raises is ingest-only (DERIVATIONS §0.5): relayed to the admin log, never this list. */
function applyDiagnostic(s: CoreState, el: DiagnosticElement, inUnit: Set<string>): void {
  const d = el.diagnostic;
  if (d.kind === 'unparseable-cell' || d.kind === 'member-sum-mismatch') {
    const key = JSON.stringify(d);
    inUnit.add(key);
    if (!s.parserDiagnostics.has(key)) s.diagnosticsDirty = true;
    s.parserDiagnostics.set(key, d as Diagnostic);
  } else {
    s.ingestLog.push(d);
  }
}

/** A row restated without a cell problem it had: the diagnostic is no longer current. */
function clearRestated(
  s: CoreState,
  source: Source,
  named: ReadonlySet<AttemptState>,
  inUnit: ReadonlySet<string>,
): void {
  if (s.parserDiagnostics.size === 0) return;
  const ids = new Set([...named].map((a) => a.id));
  for (const [key, d] of s.parserDiagnostics) {
    if (inUnit.has(key) || !('attemptId' in d) || !ids.has(d.attemptId)) continue;
    if (d.kind === 'unparseable-cell' ? d.source === source : source === 'xml') {
      s.parserDiagnostics.delete(key);
      s.diagnosticsDirty = true;
    }
  }
}

function dispatch(s: CoreState, el: Element, inUnit: Set<string>): void {
  if ('event' in el) applyEvent(s, el);
  else if ('snapshot' in el) applySnapshot(s, el, inUnit);
  else if ('schedule' in el) applySchedule(s, el);
  else if ('diagnostic' in el) applyDiagnostic(s, el, inUnit);
  else if ('courseRefresh' in el) refreshCourses(s, el, tick(s));
  else if ('field' in el) observe(s, el);
  // `sourceStatus`, `unparseable` and `unknownType` state nothing the merge reads
}

export function createMergeCore(options: MergeCoreOptions = {}): MergeCore {
  const s: CoreState = {
    options,
    counter: options.initialSeq ?? 0,
    epoch: 0,
    tcpUp: undefined,
    rewrite: undefined,
    xmlRead: false,
    previousTcpAt: undefined,
    attempts: new Map(),
    phases: new Map(),
    entries: new Map(),
    classes: new Map(),
    courses: new Map(),
    classifications: new Map(),
    listed: new Map(),
    oncourseAsOf: null,
    oncourseSent: '[[],null]',
    featured: null,
    writes: [],
    splitsArmed: undefined,
    parserDiagnostics: new Map(),
    phaseDiagnostics: new Map(),
    diagnosticsSent: '[]',
    diagnosticsDirty: false,
    log: [],
    ingestLog: [],
    dirtyAttempts: new Set(),
    dirtyPhases: new Set(),
    dirtyResources: new Set(),
    dirtyWrites: new Set(),
    removed: [],
    removedPhases: [],
    removedIds: new Set(),
    scheduled: new Set(),
    scheduleArmed: true,
    carried: new Set(),
    pendingRebaseline: undefined,
    dirtyScopes: new Set(),
    unitAt: '',
    standingsSent: new Map(),
    standingKeys: new Map(),
    standingsHeld: new Map(),
    entryPhases: new Map(),
    counters: { generations: 0, retractions: 0, contradictions: 0, leaves: 0, refusals: {} },
  };
  return {
    applyUnit(elements) {
      validate(s, elements);
      s.unitAt = elements.at(-1)?.observedAt ?? s.unitAt;
      const inUnit = new Set<string>();
      for (const el of elements) dispatch(s, el, inUnit);
      const tcp = elements.find((el) => el.source === 'tcp');
      const derived = tcp === undefined ? [] : applyLeaveRule(s, tcp);
      const xml = elements.some(isXmlFact);
      if (xml && !s.xmlRead) {
        s.xmlRead = true;
        for (const a of s.attempts.values()) s.dirtyAttempts.add(a);
      }
      settleSchedule(s);
      createdAgain(s);
      if (s.dirtyPhases.size > 0 || s.removedPhases.length > 0) deriveFirstRunSiblings(s);
      settleWrites(s, s.unitAt);
      flush(s, xml);
      return derived;
    },
    presented: (id) => {
      const a = s.attempts.get(id);
      return a === undefined ? viewUnknownAttempt(s, id) : viewAttempt(s, a);
    },
    entry: (entryId = '') => {
      const r = s.entries.get(entryId) ?? [...s.entries.values()][0];
      return r === undefined ? {} : viewEntry(r);
    },
    phase: (phaseId) => {
      const r = s.phases.get(phaseId);
      return r === undefined ? { phaseId } : viewPhase(r, s);
    },
    attempts: () => [...s.attempts.keys()],
    phaseIds: () => [...s.phases.keys()],
    entryIds: () => [...s.entries.keys()],
    classIds: () => [...s.classes.keys()],
    courseIds: () => [...s.courses.keys()],
    class: (id) => {
      const r = s.classes.get(id);
      return r === undefined ? { classId: id } : viewClass(r);
    },
    course: (id) => {
      const r = s.courses.get(id);
      return r === undefined ? { courseId: id } : viewCourse(r);
    },
    standings: () => [...s.standingsHeld.values()].map((st) => structuredClone(st)), // copies, never the held objects: a caller that changes one must not change the core's state
    oncourse: () => oncourseView(s),
    diagnostics: () => currentDiagnostics(s),
    writeRequest: () => {
      const w = s.writes.at(-1);
      return w === undefined ? undefined : wireWrite(w);
    },
    retainedCell: (id) => s.writes.find((w) => w.writeId === id)?.retainedCell,
    notifications: () => s.log,
    drainNotifications: () => s.log.splice(0),
    drainIngestDiagnostics: () => s.ingestLog.splice(0),
    classification: (phaseId) => s.classifications.get(phaseId),
    counters: () => s.counters,
  };
}
