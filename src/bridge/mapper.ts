/**
 * The bridge mapper (#492; CONTRACTS §8.3): the stamped messages of one on-site unit and a read-only view of the core in, the live pushes they
 * ask for out. Pure: no I/O, no clock. Whole resources (Class, Course, Phase, Entry) are read from the core as it presents them now; an Attempt
 * push carries exactly the fields of its message, envelopes as they are, so an explicit `not-yet` reaches live as the reset it is.
 */
import type {
  AttemptPut,
  ClassificationPut,
  ClassPut,
  CoursePut,
  EntryPut,
  EntryPutMember,
  OnCoursePut,
  PhaseAttemptsPut,
  PhasePut,
  WsMessage,
} from '@opencanoetiming/c123-contract';
import { phaseOfAttempt } from '../onsite/wire.js';
import type { J } from '../utils/json.js';
import type { CoreView, PushDescriptor, PushKey } from './types.js';

const BASE = '/ingest/v2';
const seg = encodeURIComponent;

/** A `known` envelope's value; `undefined` for any other state. */
function known(o: unknown): { value: unknown } | undefined {
  const e = o as { state?: unknown; value?: unknown } | undefined;
  return e?.state === 'known' ? { value: e.value } : undefined;
}
/** A nullable body field: the `known` value, else `null` (§8.3). */
const orNull = <T>(o: unknown): T | null => (known(o)?.value ?? null) as T | null;

const bibOf = (attemptId: string): string => attemptId.slice(attemptId.lastIndexOf(':') + 1);
const attemptKey = (attemptId: string): PushKey => `attempt:${phaseOfAttempt(attemptId)}:${bibOf(attemptId)}`;
const attemptPath = (attemptId: string): string =>
  `${BASE}/attempts/${seg(phaseOfAttempt(attemptId))}/${seg(bibOf(attemptId))}`;

/** The Attempt fields of a message or a presented Attempt, without its identity (the path carries it). */
function attemptFields(fields: J): AttemptPut {
  const rest: J = { ...fields };
  for (const k of ['attemptId', 'phaseId', 'bib']) delete rest[k];
  return rest as AttemptPut;
}

function classPut(c: J): ClassPut | undefined {
  const name = known(c['name']);
  const ageCategories = known(c['ageCategories']);
  if (
    typeof c['code'] !== 'string' ||
    c['discipline'] === undefined ||
    name === undefined ||
    ageCategories === undefined
  )
    return undefined;
  return {
    code: c['code'],
    name: name.value as string,
    discipline: c['discipline'] as ClassPut['discipline'],
    ageCategories: ageCategories.value as ClassPut['ageCategories'],
  };
}

/**
 * A course whose layout is not configured has no known `gates` (§2.12): it is not pushed until it has. `layout`, `slots` and `captions`
 * go while the core presents them `known` and are left out otherwise (§8.3, R-34).
 */
function coursePut(c: J): CoursePut | undefined {
  const gates = known(c['gates']);
  const sectors = known(c['sectorEndsAfterGate']);
  const splits = known(c['splitsAfterGate']);
  if (gates === undefined || sectors === undefined || splits === undefined) return undefined;
  const body: CoursePut = {
    gates: gates.value as CoursePut['gates'],
    sectorEndsAfterGate: sectors.value as number[],
    splitsAfterGate: splits.value as number[],
  };
  for (const k of ['layout', 'slots', 'captions'] as const) {
    const v = known(c[k]);
    if (v !== undefined) (body as J)[k] = v.value;
  }
  return body;
}

/** `LivePhase` has no `format` (ADR-007). */
function phasePut(p: J): PhasePut | undefined {
  const status = known(p['status']);
  const bare = ['classId', 'kind', 'stage', 'scoringKind', 'pair', 'heats', 'date'] as const;
  if (status === undefined || bare.some((k) => p[k] === undefined)) return undefined;
  return {
    classId: p['classId'] as string,
    kind: p['kind'] as PhasePut['kind'],
    stage: p['stage'] as PhasePut['stage'],
    scoringKind: p['scoringKind'] as PhasePut['scoringKind'],
    pair: p['pair'] as PhasePut['pair'],
    heats: p['heats'] as boolean,
    date: p['date'] as string,
    courseId: orNull<string>(p['courseId']),
    scheduledStart: orNull<string>(p['scheduledStart']),
    programmeOrder: orNull<number>(p['programmeOrder']),
    title: orNull<string>(p['title']),
    status: status.value as PhasePut['status'],
  };
}

/** Each member's `birthDate` as the core holds it, the key left out where there is none; `externalId` always present (§8.3). */
function member(m: J): EntryPutMember {
  return {
    givenName: m['givenName'] as string,
    familyName: m['familyName'] as string,
    ...(typeof m['birthDate'] === 'string' ? { birthDate: m['birthDate'] } : {}),
    externalId: (m['externalId'] ?? null) as EntryPutMember['externalId'],
  };
}
function entryPut(e: J): EntryPut | undefined {
  const displayName = known(e['displayName']);
  const isTeam = known(e['isTeam']);
  const members = known(e['members']);
  if (typeof e['classId'] !== 'string' || displayName === undefined || isTeam === undefined || members === undefined)
    return undefined;
  return {
    classId: e['classId'],
    displayName: displayName.value as string,
    isTeam: isTeam.value as boolean,
    club: orNull<string>(e['club']),
    nation: orNull<string>(e['nation']),
    ageCategoryId: orNull<string>(e['ageCategoryId']),
    eventBib: orNull<string>(e['eventBib']),
    members: (members.value as J[]).map(member),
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
        const body = attemptFields(m.fields as J);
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
