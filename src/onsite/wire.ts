/** The on-site serialisation (CONTRACTS §7 intro): `birthYear` for `birthDate`, no `organiserId`, the `eventId` the core never sees. */
import type { ClassView, CoreMessage, CourseView, EntryView, Message } from '../core/types.js';
import type {
  EventDetails,
  Observed,
  OnsiteEntry,
  OnsiteEvent,
  OnsitePerson,
  Person,
  WriteRequest,
  WsPayload,
} from '@opencanoetiming/c123-contract';
/**
 * The core holds no Event (§2.2): `details` and `name` are bridge-level state, kept here alone (#283). `nameFrom`
 * (#368 CQ1, DERIVATIONS §10 item 40 (a)) is internal, never served: `'operator'` once a non-blank name was entered
 * (the boot flag, "start a new event" or the rename of #459), so the snapshot's own title never displaces it; `'snapshot'` otherwise.
 * `snapshotTitle` (#459, internal) is the snapshot's own title as last seen, which a cleared rename hands the title back to.
 */
export interface CurrentEvent {
  eventId: string;
  name: string;
  details: Observed<EventDetails>;
  nameFrom: 'operator' | 'snapshot';
  snapshotTitle?: string;
}

/** `OnsiteEvent`. */
export const onsiteEvent = (e: CurrentEvent): OnsiteEvent => ({ eventId: e.eventId, name: e.name, details: e.details });

/** DERIVATIONS `birthDate`: the year of the date as entered, `null` where there is none. */
const birthYear = (birthDate: unknown): number | null =>
  typeof birthDate === 'string' && /^\d{4}/.test(birthDate) ? Number(birthDate.slice(0, 4)) : null;

/** `members: Observed<Person[]>` to `Observed<OnsitePerson[]>`. */
function onsiteMembers(members: Observed<Person[]>): Observed<OnsitePerson[]> {
  if (members.state !== 'known') return members;
  return {
    ...members,
    value: members.value.map(({ birthDate, ...person }) => ({ ...person, birthYear: birthYear(birthDate) })),
  };
}

export function onsiteEntry(entry: Partial<EntryView>): Partial<OnsiteEntry> {
  const { members, ...rest } = entry;
  return members === undefined ? rest : { ...entry, members: onsiteMembers(members) };
}
/** A whole Entry of a Class, as its entries read serves it: `onsiteEntry` of a view that names its Class. */
export const onsiteEntryOf = (entry: EntryView & { classId: string }): OnsiteEntry => ({
  ...entry,
  members: onsiteMembers(entry.members),
});

/** A Class or Course with the `eventId` the process gives it (§2.3, §2.12). */
export const classWhole = <V extends Pick<ClassView, 'classId'>>(cls: V, eventId: string): V & { eventId: string } => ({
  ...cls,
  eventId,
});
export const courseWhole = <V extends Pick<CourseView, 'courseId'>>(
  course: V,
  eventId: string,
): V & { eventId: string } => ({
  ...course,
  eventId,
});

type Cell = { number?: unknown; penalty?: unknown };
/** The target cell of a core `gates` vector as §7.3's `{ gate, value }`; a value already in that shape passes unchanged. */
function targetCell(value: unknown, gate: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const cell = (value as Cell[]).find((c) => c.number === gate);
  return { gate, value: cell?.penalty ?? null };
}

/**
 * `WriteRequest` on REST and in `write.updated` (round 28-3): `requestedValue` and `confirmedValue` are the target cell `{ gate, value }`;
 * the core keeps its cell vector (the merge port's value, CONFORMANCE-VECTORS §1).
 */
export function onsiteWrite(w: WriteRequest): WriteRequest {
  const req = w.requestedValue;
  const gate = Array.isArray(req) ? (req as Cell[])[0]?.number : (req as { gate?: unknown } | undefined)?.gate;
  const out: WriteRequest = { ...w, requestedValue: targetCell(req, gate) };
  if ('confirmedValue' in w) out.confirmedValue = targetCell(w.confirmedValue, gate);
  return out;
}

/** The core's own stamp: the process stamps from its one counter. */
const withoutSeq = ({ seq: _seq, ...rest }: Message): CoreMessage => rest;

/**
 * A core message as a client receives it, before `seq`. `classesSent` holds the Classes whose creating message has gone out: that one
 * carries the `eventId` the process gives every Class (§2.3), later ones are partial.
 */
export function toWire(m: Message, eventId: string, classesSent: Set<string>): WsPayload {
  const p = withoutSeq(m);
  switch (p.type) {
    case 'entry.updated':
      return { ...p, fields: onsiteEntry(p.fields) };
    case 'class.updated':
      if (classesSent.has(p.classId)) return p;
      classesSent.add(p.classId);
      return { ...p, fields: { ...p.fields, eventId } };
    case 'course.updated':
      return { ...p, course: courseWhole(p.course, eventId) };
    case 'write.updated':
      return { ...p, write: onsiteWrite(p.write) };
    default:
      return p;
  }
}

export const phaseOfAttempt = (attemptId: string): string => attemptId.slice(0, attemptId.lastIndexOf(':'));
