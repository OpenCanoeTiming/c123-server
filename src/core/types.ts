/**
 * Internal shapes of the merge core (#203). Wire shapes come from `@opencanoetiming/c123-contract`; what is here is retention,
 * which never leaves the core. Nothing here reads a clock: every time is taken from an element.
 */
import type {
  Attempt,
  Class,
  ClassificationRow,
  Course,
  Diagnostic,
  Entry,
  Faults,
  Gate,
  Outcome,
  Phase,
  Placement,
  RebaselineScope,
  ResultMark,
  Standing,
  WriteRequest,
  WsPayload,
} from '@opencanoetiming/c123-contract';
import type { IngestElement, Stamp } from '../ingest/index.js';

export type { ClassificationRow, Diagnostic, Faults, Gate, Placement, ResultMark };
export type Element = IngestElement;
export type {
  CourseRefresh,
  DiagnosticElement,
  EventSignal,
  Observation,
  OperatorWrite,
  ScheduleStatement,
  ScopeSnapshot,
} from '../ingest/index.js';
/** What a retained slot takes of the element it came from: when it was observed. */
export type { Stamp };
export type Row = Record<string, unknown>;
export type Source = 'tcp' | 'xml';

/**
 * The core's views of the contract's resources (#559). The plain fields of a Phase, Entry or Class appear once an element states them;
 * an Entry holds `birthDate` and a Class or Course no `eventId`: the on-site serialisation adds and maps those (`onsite/wire.ts`).
 */
export type PhaseView = Pick<Phase, 'phaseId'> & Partial<Omit<Phase, 'phaseId'>>;
export type EntryView = Omit<Entry, 'classId'> & Partial<Pick<Entry, 'classId'>>;
export type ClassView = Pick<Class, 'classId'> & Partial<Omit<Class, 'classId' | 'eventId'>>;
export type CourseView = Omit<Course, 'eventId'>;
export type { Attempt, RebaselineScope };

/** A core message: the contract's `/ws` payload, its Entry and Course before the on-site serialisation (`onsite/wire.ts`). */
export type CoreMessage =
  | Extract<
      WsPayload,
      { type: 'attempt.updated' | 'attempt.deleted' | 'phase.updated' | 'phase.deleted' | 'class.updated' }
    >
  | Extract<WsPayload, { type: 'standing.updated' | 'write.updated' | 'oncourse.updated' | 'diagnostics.updated' }>
  | Extract<WsPayload, { type: 'scope.replaced' }>
  | { type: 'entry.updated'; entryId: string; fields: Partial<Omit<EntryView, 'entryId'>> }
  | { type: 'course.updated'; course: CourseView };
export type Message = { seq: number } & CoreMessage;

/** One retained observation. A retraction is one too: `state: 'not-yet'`, `marker: true`, with its own sequence (INV-7). */
export interface Slot {
  state: 'known' | 'not-yet' | 'unavailable';
  value?: unknown;
  reason?: string;
  source: Source | 'operator-write';
  kind: 'row' | 'inference' | 'operator';
  confidence: 'authoritative' | 'inferred';
  observedAt: string;
  /** `observedAt` as a number, for content-age comparisons on our own clock only (INV-2c). */
  at: number;
  /** Ingest sequence (INV-6). */
  seq: number;
  /** TCP continuity: how many disconnects preceded this observation (INV-2 rule 2). */
  epoch: number;
  /** Content age in ms (INV-2c): the event's `changedAfter` for xml, null = unknown; `at` for tcp. */
  age: number | null;
  eventTime?: string;
  judgingComplete?: boolean | null;
  /** A retraction or a contradiction, not an upstream value. */
  marker?: boolean;
  /** `operator-write` only (rule 4). */
  provisional?: boolean;
}

/** The latest observation per source of one field: refused candidates stay here, with their content age. */
export interface FieldSlots {
  tcp?: Slot;
  xml?: Slot;
  inference?: Slot;
  operator?: Slot;
  /** The two sources' values at which a `source-disagreement` was raised; it stands until one of them changes (INV-2b). */
  disagreement?: string;
}

export type Contradicted = { finishTime: string | null; runSeconds: number };

export interface Generation {
  n: number;
  /** The generation's recorded start, as an instant; undefined until one is observed. */
  start?: string;
  /** The same start as listed: what a listing is compared by (§4.11), the instant depending on the Phase date known at the time. */
  startText?: string;
  /** A row with a time or a mark has recorded this run (DERIVATIONS §4.11 "Recorded"); kept through a retraction, cleared by a contradiction. */
  recorded: boolean;
  /** The marks either source held when the start was recorded: a row carrying one records nothing (§4.11, K1M_BR2_19:54). */
  markAtStart: ResultMark[];
  /** The listing being applied moved the start inside this generation (§4.11); §4.3's stops do not hold its `Time` back. */
  correcting: boolean;
  /** The generation began with an observed new start (DERIVATIONS §4.11): rows need attributing. */
  needsAttribution: boolean;
  finish?: { eventTime?: string; runSeconds?: number };
  /** The Attempt has been listed in this generation, staged or started (§1.2, the carried-over fields). */
  started: boolean;
  /** Carried fields a row of this run, with its time or its mark, has restated: the carry does not start again on them (§1.2). */
  restated: Set<string>;
  /** `Completed="Y"` was seen on a listing carrying its finish, or a result stated `runClosed` (§4.4). */
  completed: boolean;
  /** The leave's `status` inference drawn behind a presented table `finished` or mark: recorded, not presented, a retraction's fallback (§4.12). */
  leftBehind?: Slot;
  firstEnvelope: { observedAt: string; source: Source };
}

export interface AttemptState {
  id: string;
  phaseId: string;
  bib: string;
  slots: Map<string, FieldSlots>;
  gen: Generation;
  listed: boolean;
  lastListedAt: number;
  /** The leave flag (DERIVATIONS §4.1): clears on re-listing. */
  left: boolean;
  /** A results-table row of its race has named it, a start-list row included: only such an Attempt is removed (§4.12, §10 item 38 (b)). */
  rowNamed: boolean;
  /** The latest delivery of any `tcp` observation of it, a listing included: the whole-Attempt guard of a removal (§4.12). */
  tcpAt?: number;
  /** The mark carried when the generation incremented (§4.12). */
  remembered?: ResultMark;
  /** A remembered mark withheld from the row last seen: the `stale-mark` diagnostic. */
  withheld?: ResultMark;
  /** The active contradiction (INV-2d), until lifted. */
  contradiction?: Contradicted;
  /** Every finish contradicted in this generation: rows carrying one stay unpresented, also after the lift. */
  held: Contradicted[];
  /** TCP rows with a time waiting for this generation's finish (§4.11). */
  pending: { row: Row; source: Source; observedAt: string; seq: number; epoch: number; age: number | null }[];
  /** Rows retained and never presented: a replaced run's, or one carrying a contradicted finish. */
  history: Partial<Record<Source, Row>>;
  /** Latest cells per channel while no course is bound (§0.5, §4.6). */
  cells: Partial<Record<'tcp' | 'xml' | 'inference', { cells: (number | null)[]; slot: Slot }>>;
  /** Fields carried over from run 1 while run 2 runs (§1.2). */
  carried: Set<string>;
  /** `splits` is `unavailable{not-applicable}`: decided at a step carrying splits or a scope snapshot, never at the `RaceConfig` (§4.8). */
  splitsUnarmed?: boolean;
  untimed: boolean;
  created: boolean;
  sent: Map<string, string>;
  /** Fields a generation change sends even when already `not-yet` (TEST-ARCHITECTURE property 10). */
  force: Set<string>;
  diagnostics: Diagnostic[];
  /** The finish `eventTime` last presented, for `duplicate-finish`. */
  finish?: string;
  /** What the Standing assembly reads of the presented Attempt, and its serialised form (#205): a change marks the Phase's scopes. */
  facts?: StandingFacts;
  factsText?: string;
  /** The latest XML snapshot's row of it, for step 4's check only: its placement and its category rank (`CatRnk`, first-run and single-run rows with a `CatId`). */
  snapshotRow?: SnapshotRow;
}

export interface SnapshotRow {
  placement: { rank: number; order: number } | null;
  categoryRank?: number;
}

/** The presented Attempt as a Standing entry sees it (CONTRACTS §5 steps 2, 3, 5). A running time is not in it, so a tick changes nothing. */
export interface StandingFacts {
  entryId: string;
  bib: string;
  status: string;
  placement: { rank: number; order: number } | null;
  result: Outcome | null;
  pairTotal: number | null;
  provisional: boolean;
  underReview: boolean;
  heat: number | null;
  /** The latest XML snapshot's row (CONTRACTS §5 step 4's check). */
  snapshotRow?: SnapshotRow;
}

export interface ResourceState {
  id: string;
  fields: Map<string, FieldSlots>;
  plain: Map<string, unknown>;
  created: boolean;
  sent: Map<string, string>;
  /** Phase only: the snapshot has assigned `date` (INV-5). */
  dateFixed?: boolean;
  /** Phase only: the attempts of this race. */
  attempts?: Set<AttemptState>;
  /** Phase only: the race's XML table has carried a row since it was last reported emptied, or it was emptied and reported (§4.12). */
  xmlTable?: 'rows' | 'emptied';
  /** Phase only, a first run: its sibling, the second run that names it back (DERIVATIONS §10 item 48); `null` where none does. */
  derivedSibling?: string | null;
  /** Phase only: the source whose element stated `format` (DERIVATIONS §10 item 37: a snapshot's `DisId` holds against a later TCP statement). */
  formatSource?: Source;
  /** Phase only: the latest delivery of a `tcp` observation of the Phase itself (a TCP `Schedule`, a `Results` message): with its Attempts', the guard of its removal (§4.12). */
  tcpAt?: number;
}

/**
 * An ingest-only diagnostic (DERIVATIONS §0.5): the admin log's, never `GET /api/diagnostics` or the wire. The
 * core's own (`xml-table-emptied`); every other kind is the parser's (`unknown-format-token`, `unresolved-member`,
 * `unparseable-field`, `gates-absent`, ...), relayed here unchanged (#367).
 */
export type IngestDiagnostic =
  | { kind: 'xml-table-emptied'; phaseId: string; count: number }
  | { kind: 'xml-schedule-emptied'; count: number }
  | { kind: string; [key: string]: unknown };

export interface ClassificationState {
  rows: ClassificationRow[];
  asOf: string;
  builtBy: Source;
  /** Content age of the latest TCP delivery of these rows, a re-send of equal rows after an XML build included (INV-2c's guard); `asOf` dates the change. */
  tcpAt?: number;
  /** §4.10: `decidedIn` per `entryId` from the last admitted XML row; read where a TCP row states null. */
  xmlDecided?: Map<string, string | null>;
}

export interface WriteState extends WriteRequest {
  attempt: AttemptState;
  fieldName: string;
  /** The TCP source's retained value of the target cell at submission, `null` when none was retained (DERIVATIONS §6); not on the wire. */
  retainedCell: { penalty: Gate['penalty'] } | null;
  /** A resolution of an earlier write on the cell moved `retainedCell` in this lifetime (item 50 (g)); not on the wire, not stored. */
  retainedMoved?: boolean;
}

export interface Counters {
  generations: number;
  retractions: number;
  contradictions: number;
  leaves: number;
  refusals: Record<string, number>;
}

export interface MergeCoreOptions {
  /** IANA zone of the venue (DERIVATIONS §0.2); without it a bare time of day stays unbuilt, `eventTime` omitted. */
  zone?: string;
  /** The XML source is not configured (SourceStatus.xml): nothing can ever bind a course. */
  xmlConfigured?: boolean;
  /** First `seq` (the persisted high-water mark, CONTRACTS §1.6). */
  initialSeq?: number;
  /** The Attempt a keyless observation addresses (CONFORMANCE-VECTORS §1, `context.attemptId`). The parsers always name one. */
  attemptId?: string;
}

/** Everything one core holds. No module state: two cores never share anything. */
export interface CoreState {
  options: MergeCoreOptions;
  counter: number;
  /** TCP disconnects so far. */
  epoch: number;
  tcpUp: boolean | undefined;
  /** The latest `xml-rewrite-detected`; `null` age = unknown. */
  rewrite: { changedAfter: number | null } | undefined;
  xmlRead: boolean;
  /** Receipt of the previous TCP message, for the leave rule. */
  previousTcpAt: number | undefined;
  attempts: Map<string, AttemptState>;
  phases: Map<string, ResourceState>;
  entries: Map<string, ResourceState>;
  classes: Map<string, ResourceState>;
  courses: Map<string, ResourceState>;
  classifications: Map<string, ClassificationState>;
  listed: Map<string, AttemptState>;
  /** The ingest time of the unit at which the on-course set last changed, `null` before any (§7.1, §7.2). */
  oncourseAsOf: string | null;
  oncourseSent: string;
  featured: { odd: { attemptId: string } | null; even: { attemptId: string } | null } | null;
  writes: WriteState[];
  /** The latest `RaceConfig`'s armed splits (§2.3, §4.8): session state, held for no Phase. */
  splitsArmed: boolean | undefined;
  parserDiagnostics: Map<string, Diagnostic>;
  phaseDiagnostics: Map<string, Diagnostic[]>;
  diagnosticsSent: string;
  diagnosticsDirty: boolean;
  log: Message[];
  /** Ingest-only diagnostics raised since the last drain, for the admin log. */
  ingestLog: IngestDiagnostic[];
  dirtyAttempts: Set<AttemptState>;
  dirtyPhases: Set<ResourceState>;
  dirtyResources: Set<{ type: 'entry' | 'class' | 'course'; resource: ResourceState }>;
  dirtyWrites: Set<WriteState>;
  /** Attempts and fields that took a resumed write in this unit: their first delivery is judged once, after the unit's last one (item 50 (d)). */
  resumed?: Map<AttemptState, Set<string>>;
  /** Attempts the unit removed (an absent XML row, §4.12): each one `attempt.deleted` at the flush. */
  removed: AttemptState[];
  /** Phases the unit removed (the schedule statement, §4.12): each one `phase.deleted` at the flush. */
  removedPhases: ResourceState[];
  /** Phases removed and not created again: a stated sibling naming one presents `null` (§10 item 54 (h)). */
  removedIds: Set<string>;
  /** The Phases an XML schedule statement has named, admitted or not: only these are removed (§10 item 54 (b)). */
  scheduled: Set<string>;
  /** `xml-schedule-emptied` is armed: raised once per emptying, re-armed by a statement naming a race (§10 item 54 (k)). */
  scheduleArmed: boolean;
  /** The unit's XML schedule statement, decided at the end of the read (§10 item 54 (m)). */
  statement?: { named: Set<string>; observedAt: string };
  /** The Phases a scope snapshot of the unit carried with at least one row: not removed by that read (§10 item 54 (m)). */
  carried: Set<string>;
  /** Phases whose Standings a unit may have changed (#205). */
  dirtyScopes: Set<string>;
  /** Ingest time of the unit in hand, for the `asOf` of the Standings it changes. */
  unitAt: string;
  /** Serialised entries and anomalies of each Standing as last sent, by `standingKey`. */
  standingsSent: Map<string, string>;
  /** The keys sent per Phase: an age category that empties is pushed empty. */
  standingKeys: Map<string, Set<string>>;
  /** The Standings as last sent, by `standingKey`: what a hydration serves (§7.1). */
  standingsHeld: Map<string, Standing>;
  /** The Phases an Entry's Attempts are in, for an Entry whose age category changed. */
  entryPhases: Map<string, Set<string>>;
  pendingRebaseline: RebaselineScope | undefined;
  counters: Counters;
}
