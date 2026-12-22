/**
 * Shapes of the ingest unit (#201). One upstream message or one XML snapshot is one unit: every element it
 * yields shares `source` and `observedAt` (CONTRACTS §1.6, CONFORMANCE-VECTORS §1 "Ingest units").
 *
 * The elements are the vocabulary of the conformance port (`src/__tests__/conformance/port.ts`), minus what only the
 * core can know. `ingestSeq` here is the position inside the unit; the core renumbers. Each kind is named (#398): a
 * field no kind has, or a kind without what it always carries, does not compile.
 */
import type { ClassificationRow, Course } from '@opencanoetiming/c123-contract';

/** What every element carries. */
export interface Stamp {
  ingestSeq: number;
  observedAt: string;
}
type Upstream = 'tcp' | 'xml';
/** What an element states besides its stamp: the shape a parser builds before the unit stamps it. */
type Stated<E> = E extends unknown ? Omit<E, keyof Stamp> : never;

/** The resource an observation addresses: one key, or none (a keyless one is the vector's `context.attemptId`, or `featuredByUpstream`). */
export interface Address {
  attemptId?: string;
  entryId?: string;
  classId?: string;
  phaseId?: string;
  courseId?: string;
  /** The conformance harness's resolution of CONFORMANCE-VECTORS §1 "Scope of a field"; never set by a parser. */
  resource?: 'attempt' | 'entry' | 'phase';
}
export type ObservationKind = 'inference' | 'result-row' | 'fragment';
interface ObservationBase extends Stamp, Address {
  field: string;
  /** Absent only on a vector's source-less statement. */
  source?: Upstream;
  kind?: ObservationKind;
  confidence?: 'authoritative' | 'inferred';
  /** `'phase'`: the `status` is the Phase's (CONFORMANCE-VECTORS §1 "Scope of a field"). */
  scope?: 'phase';
  eventTime?: string;
  /** The listing's start text as upstream wrote it (§4.11). */
  listedStart?: string;
  judgingComplete?: boolean | null;
  runClosed?: boolean;
}
/** A resolved observation. */
export interface Observed extends ObservationBase {
  value: unknown;
  state?: never;
  reason?: never;
}
/** A field stated not-applicable or not-configured: no value. */
export interface StatedUnavailable extends ObservationBase {
  state: 'unavailable';
  reason: string;
  value?: never;
}
/** An explicit not-yet: no value. */
export interface NotYet extends ObservationBase {
  state: 'not-yet';
  value?: never;
  reason?: never;
}
/** An operator's write of a cell (§2.9), from the REST command or a stored pending write resumed. */
export interface OperatorWrite extends Stamp {
  field: string;
  attemptId?: string;
  source: 'operator-write';
  kind: 'operator';
  value: unknown;
  confidence?: 'authoritative' | 'inferred';
  /** The run the write targets (§2.9). */
  run?: number;
  writeId?: string;
  retainedCell?: unknown;
  provisionalOverride?: boolean;
  state?: never;
  reason?: never;
}
export type Observation = Observed | StatedUnavailable | NotYet;

/** A scope snapshot (INV-7): every row the source states for one Phase; no rows is an empty table. */
export interface ScopeSnapshot extends Stamp {
  snapshot: {
    source: Upstream;
    phaseId: string;
    mode: 'results' | 'start-list';
    rows: Record<string, unknown>[] | ClassificationRow[];
  };
  source?: Upstream;
}
/** The races an XML read's `Schedule` table names (§0.3); an empty table states the empty set. */
export interface ScheduleStatement extends Stamp {
  schedule: { source: 'xml'; phaseIds: string[] };
  source?: Upstream;
}
/** A string-valued connection or operator signal (CONFORMANCE-VECTORS §1), a closed set. */
export type EventSignal = Stamp & { source?: Upstream } & (
    | { event: 'tcp-connected' | 'tcp-disconnected' | 'oncourse-empty' }
    | { event: 'oncourse-left'; attemptId?: string }
    | { event: 'rebaseline'; scope: { kind: 'event' } | { kind: 'phase'; phaseId: string } }
    /** The content age of the snapshot that follows, `null` = unknown (INV-2c). */
    | { event: 'xml-rewrite-detected'; changedAfter: string | null }
  );
/** The Event's own `name`/`details` (#283/#368 N1): never under `event`. */
export interface EventFact extends Stamp {
  eventFact: { field: string; value: unknown; source: Upstream };
  source?: Upstream;
}
/** A parser diagnostic (DERIVATIONS §0.5). */
export interface DiagnosticElement extends Stamp {
  diagnostic: { kind: string; [key: string]: unknown };
  source?: Upstream;
}
/** What a TCP message tells of the source itself. */
export interface SourceStatus extends Stamp {
  sourceStatus: { tcp: { upstreamInstance: string; timingClockOffsetSeconds?: number } };
  source?: Upstream;
}
/** A message that could not be read. */
export interface Unparseable extends Stamp {
  unparseable: { reason: string; text: string };
  source?: Upstream;
}
/** A TCP message type nobody models. */
export interface UnknownType extends Stamp {
  unknownType: { name: string };
  source?: Upstream;
}
/** §2.3: a `RaceConfig`, keyed by its gate string; the Course it refreshes is the core's to find. */
export interface CourseRefresh extends Stamp {
  courseRefresh: { gateString: string; captions: string[]; splitsArmed: boolean | null; fabricated: boolean };
  source?: Upstream;
}

export type IngestElement =
  | Observation
  | OperatorWrite
  | ScopeSnapshot
  | ScheduleStatement
  | EventSignal
  | EventFact
  | DiagnosticElement
  | SourceStatus
  | Unparseable
  | UnknownType
  | CourseRefresh;
/** An element as a parser builds it, before the unit stamps `ingestSeq` and `observedAt`. */
export type UnstampedElement = Stated<IngestElement>;

/** The value type inside an `Observed<T>` (the known arm). */
export type Known<O> = Extract<O, { state: 'known' }> extends { value: infer V } ? V : never;
export type CourseSlot = Known<Course['slots']>[number];

/** What a derivation needs from outside the message. No clock, no I/O (#201 Shape). */
export interface IngestContext {
  /** When the message was received (ISO). Stamped on every element; never read as a time of the timing clock. */
  observedAt: string;
  /** IANA zone of the venue (DERIVATIONS §0.2). Absent: `eventTime` is omitted, never guessed. */
  zone?: string | undefined;
  /** phaseId -> `YYYY-MM-DD`, the Phase.date known to the caller. */
  phaseDates?: Record<string, string> | undefined;
  /** phaseId -> `classId`, learned from a snapshot or a Results message; pairing reads it (never the RaceId). */
  phaseClasses?: Record<string, string> | undefined;
  /** phaseId -> format token, learned from a snapshot's `DisId`; a Phase absent here reads the token of its `RaceId` (TCP has no other). */
  phaseFormats?: Record<string, string> | undefined;
  /** Unused by the parsers and the core; the vector harness's setting (CONFORMANCE-VECTORS §1). */
  xmlPollIntervalSeconds?: number | undefined;
  /** phaseId -> the course bound to it (slots as in CONTRACTS §2.12). */
  courses?: Record<string, { courseId: string; slots: CourseSlot[] }> | undefined;
  /** Date of Canoe123's timing clock, for `TimeOfDay` (§5). */
  eventDate?: string | undefined;
  /** Registry scheme, supplied by bridge configuration (§3). */
  externalIdScheme?: string | undefined;
}
