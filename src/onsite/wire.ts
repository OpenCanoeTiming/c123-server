/** The on-site serialisation (CONTRACTS §7 intro): `birthYear` for `birthDate`, no `organiserId`, the `eventId` the core never sees. */
import type { Message } from '../core/types.js';
import type { EventDetails, Observed } from '@opencanoetiming/c123-contract';

import type { J } from '../utils/json.js';
export type { J };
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
export const onsiteEvent = (e: CurrentEvent): J => ({ eventId: e.eventId, name: e.name, details: e.details });

/** DERIVATIONS `birthDate`: the year of the date as entered, `null` where there is none. */
const birthYear = (birthDate: unknown): number | null =>
  typeof birthDate === 'string' && /^\d{4}/.test(birthDate) ? Number(birthDate.slice(0, 4)) : null;

/** `members: Observed<Person[]>` to `Observed<OnsitePerson[]>`. */
function onsiteMembers(members: unknown): unknown {
  const m = members as { state?: string; value?: unknown } | undefined;
  if (m?.state !== 'known' || !Array.isArray(m.value)) return members;
  return {
    ...m,
    value: (m.value as J[]).map(({ birthDate, ...person }) => ({ ...person, birthYear: birthYear(birthDate) })),
  };
}

export function onsiteEntry(entry: J): J {
  return 'members' in entry ? { ...entry, members: onsiteMembers(entry['members']) } : entry;
}

export const classWhole = (cls: J, eventId: string): J => ({ ...cls, eventId });
export const courseWhole = (course: J, eventId: string): J => ({ ...course, eventId });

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
export function onsiteWrite(w: J): J {
  const req = w['requestedValue'];
  const gate = Array.isArray(req) ? (req as Cell[])[0]?.number : (req as { gate?: unknown } | undefined)?.gate;
  const out: J = { ...w, requestedValue: targetCell(req, gate) };
  if ('confirmedValue' in w) out['confirmedValue'] = targetCell(w['confirmedValue'], gate);
  return out;
}

/**
 * A core message as a client receives it, before `seq`. `classesSent` holds the Classes whose creating message has gone out: that one
 * carries the `eventId` the process gives every Class (§2.3), later ones are partial.
 */
export function toWire(m: Message, eventId: string, classesSent: Set<string>): J {
  const rest: J & { type: string } = { ...m };
  delete rest['seq']; // the core's own stamp: the process stamps from its one counter
  switch (rest.type) {
    case 'entry.updated':
      return { ...rest, fields: onsiteEntry(rest['fields'] as J) };
    case 'class.updated': {
      const id = rest['classId'] as string;
      if (classesSent.has(id)) return rest;
      classesSent.add(id);
      return { ...rest, fields: { ...(rest['fields'] as J), eventId } };
    }
    case 'course.updated':
      return { ...rest, course: courseWhole(rest['course'] as J, eventId) };
    case 'write.updated':
      return { ...rest, write: onsiteWrite(rest['write'] as J) };
    default:
      return rest;
  }
}

export const phaseOfAttempt = (attemptId: string): string => attemptId.slice(0, attemptId.lastIndexOf(':'));
