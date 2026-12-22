/**
 * The bridge mapper (#492; CONTRACTS §8.3): the stamped messages of one on-site unit and a read-only view of the core in, the live pushes they
 * ask for out. Pure: no I/O, no clock. Whole resources (Class, Course, Phase, Entry) are read from the core as it presents them now; an Attempt
 * push carries exactly the fields of its message, envelopes as they are, so an explicit `not-yet` reaches live as the reset it is.
 */
import type {
  Attempt,
  AttemptPut,
  ClassificationPut,
  ClassPut,
  CoursePut,
  EntryPut,
  EntryPutMember,
  OnCoursePut,
  PhaseAttemptsPut,
  Observed,
  Person,
  PhasePut,
  WsMessage,
} from '@opencanoetiming/c123-contract';
import type { ClassView, CourseView, EntryView, PhaseView } from '../core/types.js';
import { phaseOfAttempt } from '../onsite/wire.js';
import type { CoreView, PushDescriptor, PushKey } from './types.js';

const BASE = '/ingest/v2';
const seg = encodeURIComponent;

/** A nullable body field: the `known` value, else `null` (§8.3). */
const orNull = <T>(o: Observed<T> | undefined): T | null => (o?.state === 'known' ? o.value : null);

const bibOf = (attemptId: string): string => attemptId.slice(attemptId.lastIndexOf(':') + 1);
const attemptKey = (attemptId: string): PushKey => `attempt:${phaseOfAttempt(attemptId)}:${bibOf(attemptId)}`;
const attemptPath = (attemptId: string): string =>
  `${BASE}/attempts/${seg(phaseOfAttempt(attemptId))}/${seg(bibOf(attemptId))}`;

/** The Attempt fields of a message or a presented Attempt, without its identity (the path carries it). */
const attemptFields = ({ attemptId: _a, phaseId: _p, bib: _b, ...rest }: Partial<Attempt>): AttemptPut => rest;

function classPut(c: ClassView): ClassPut | undefined {
  const { code, discipline, name, ageCategories } = c;
  if (code === undefined || discipline === undefined || name?.state !== 'known' || ageCategories?.state !== 'known')
    return undefined;
  return { code, name: name.value, discipline, ageCategories: ageCategories.value };
}

/**
 * A course whose layout is not configured has no known `gates` (§2.12): it is not pushed until it has. `layout`, `slots` and `captions`
 * go while the core presents them `known` and are left out otherwise (§8.3, R-34).
 */
function coursePut(c: Partial<CourseView>): CoursePut | undefined {
  const { gates, sectorEndsAfterGate: sectors, splitsAfterGate: splits, layout, slots, captions } = c;
  if (gates?.state !== 'known' || sectors?.state !== 'known' || splits?.state !== 'known') return undefined;
  return {
    gates: gates.value,
    sectorEndsAfterGate: sectors.value,
    splitsAfterGate: splits.value,
    ...(layout?.state === 'known' ? { layout: layout.value } : {}),
    ...(slots?.state === 'known' ? { slots: slots.value } : {}),
    ...(captions?.state === 'known' ? { captions: captions.value } : {}),
  };
}

/** `LivePhase` has no `format` (ADR-007). */
function phasePut(p: PhaseView): PhasePut | undefined {
  const { classId, kind, stage, scoringKind, pair, heats, date, status } = p;
  if (
    status?.state !== 'known' ||
    classId === undefined ||
    kind === undefined ||
    stage === undefined ||
    scoringKind === undefined ||
    pair === undefined ||
    heats === undefined ||
    date === undefined
  )
    return undefined;
  return {
    classId,
    kind,
    stage,
    scoringKind,
    pair,
    heats,
    date,
    courseId: orNull(p.courseId),
    scheduledStart: orNull(p.scheduledStart),
    programmeOrder: orNull(p.programmeOrder),
    title: orNull(p.title),
    status: status.value,
  };
}

/** Each member's `birthDate` as the core holds it, the key left out where there is none; `externalId` always present (§8.3). */
function member(m: Person): EntryPutMember {
  return {
    givenName: m.givenName,
    familyName: m.familyName,
    ...(typeof m.birthDate === 'string' ? { birthDate: m.birthDate } : {}),
    externalId: m.externalId ?? null,
  };
}
function entryPut(e: Partial<EntryView>): EntryPut | undefined {
  const { classId, displayName, isTeam, members } = e;
  if (
    classId === undefined ||
    displayName?.state !== 'known' ||
    isTeam?.state !== 'known' ||
    members?.state !== 'known'
  )
    return undefined;
  return {
    classId,
    displayName: displayName.value,
    isTeam: isTeam.value,
    club: orNull(e.club),
    nation: orNull(e.nation),
    ageCategoryId: orNull(e.ageCategoryId),
    eventBib: orNull(e.eventBib),
    members: members.value.map(member),
  };
}

/**
 * A pending push a later descriptor makes void: a Phase `DELETE` drops every push of that Phase's Attempts (§8.3), their whole-Phase replace,
 * and its classification rows, which the `DELETE` removes on live too (#493). A whole-Phase replace drops every pending push of that Phase's
 * Attempts: it replaces every Attempt of the Phase with the state the core presents now, so it already carries their content (#531).
 */
export function drops(pendingKey: PushKey, by: PushDescriptor): boolean {
  if (by.method === 'PUT' && by.key.startsWith('phase-attempts:'))
    return pendingKey.startsWith(`attempt:${by.key.slice('phase-attempts:'.length)}:`);
  if (by.method !== 'DELETE' || !by.key.startsWith('phase:')) return false;
  const phaseId = by.key.slice('phase:'.length);
  return (
    pendingKey.startsWith(`attempt:${phaseId}:`) ||
    pendingKey === `phase-attempts:${phaseId}` ||
    pendingKey === `classification:${phaseId}`
  );
}

/** The pushes one unit asks for, in the unit's order. */
export function mapUnit(messages: readonly WsMessage[], view: CoreView): PushDescriptor[] {
  let out: PushDescriptor[] = [];
  const put = (key: PushKey, path: string, body: PushDescriptor['body'] | undefined): void => {
    if (body !== undefined && body !== null) out.push({ key, method: 'PUT', path, body });
  };
  for (const m of messages) {
    switch (m.type) {
      case 'class.updated':
        put(`class:${m.classId}`, `${BASE}/classes/${seg(m.classId)}`, classPut(view.class(m.classId)));
        break;
      case 'course.updated': {
        const id = m.course.courseId;
        put(`course:${id}`, `${BASE}/courses/${seg(id)}`, coursePut(view.course(id)));
        break;
      }
      case 'phase.updated':
        put(`phase:${m.phaseId}`, `${BASE}/phases/${seg(m.phaseId)}`, phasePut(view.phase(m.phaseId)));
        break;
      case 'entry.updated':
        put(`entry:${m.entryId}`, `${BASE}/entries/${seg(m.entryId)}`, entryPut(view.entry(m.entryId)));
        break;
      case 'attempt.updated': {
        const body = attemptFields(m.fields);
        if (Object.keys(body).length > 0) put(attemptKey(m.attemptId), attemptPath(m.attemptId), body);
        break;
      }
      case 'attempt.deleted':
        out.push({ key: attemptKey(m.attemptId), method: 'DELETE', path: attemptPath(m.attemptId), body: null });
        break;
      case 'phase.deleted': {
        const d: PushDescriptor = {
          key: `phase:${m.phaseId}`,
          method: 'DELETE',
          path: `${BASE}/phases/${seg(m.phaseId)}`,
          body: null,
        };
        out = out.filter((p) => !drops(p.key, d));
        out.push(d);
        break;
      }
      case 'scope.replaced': {
        const phases = m.scope.kind === 'phase' ? [m.scope.phaseId] : view.phaseIds();
        const ids = view.attempts();
        for (const phaseId of phases) {
          const body: PhaseAttemptsPut = {
            attempts: ids
              .filter((a) => phaseOfAttempt(a) === phaseId)
              .map((a) => ({ bib: bibOf(a), ...attemptFields(view.presented(a)) })),
          };
          put(`phase-attempts:${phaseId}`, `${BASE}/phases/${seg(phaseId)}/attempts`, body);
        }
        break;
      }
      case 'oncourse.updated': {
        const body: OnCoursePut = { attemptIds: [...m.attemptIds], featuredByUpstream: m.featuredByUpstream };
        put('oncourse', `${BASE}/oncourse`, body);
        break;
      }
      case 'standing.updated': {
        // live assembles every other Standing itself (§8.3); a classification is relayed, never emptied
        const scope = m.standing.scope;
        if (scope.kind !== 'classification') break;
        const rows = view.classification(scope.phaseId);
        if (rows === undefined || rows.rows.length === 0) break;
        const body: ClassificationPut = {
          rows: rows.rows.map((r) => ({
            entryId: r.entryId,
            bib: r.bib,
            rank: r.rank,
            order: r.order,
            decidedIn: r.decidedIn,
          })),
          asOf: rows.asOf,
        };
        put(`classification:${scope.phaseId}`, `${BASE}/phases/${seg(scope.phaseId)}/classification`, body);
        break;
      }
      default:
        // write.updated, check.updated, flag.updated, sources.updated, diagnostics.updated, event.changed: nothing on live
        break;
    }
  }
  return out;
}
