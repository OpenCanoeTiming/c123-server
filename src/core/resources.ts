/**
 * Phases, Entries, Classes and Courses (CONTRACTS §2.3-§2.5, §2.12) and the classification rows (DERIVATIONS §4.10). They have no
 * run generation: same source, later-ingested (INV-6); across sources rule 2. Classification rows create no Attempt.
 */
import { fmtOf } from '../ingest/common.js';
import { present } from './precedence.js';
import { fmtFor } from './registry.js';
import { envelope } from './presentation.js';
import { fieldSlots, retain, slotOf } from './retention.js';
import { refuse } from './counters.js';
import { inRelayedOrder } from './standing.js';
import type { Class, Entry, Observed, Phase } from '@opencanoetiming/c123-contract';
import type {
  ClassificationRow,
  ClassView,
  CoreState,
  CourseView,
  EntryView,
  PhaseView,
  CourseRefresh,
  Observation,
  ResourceState,
  Source,
  Stamp,
} from './types.js';

/** Fields that are not `Observed` on the wire (§2.3, §2.4). */
const PLAIN: ReadonlySet<string> = new Set([
  'classId',
  'format',
  'kind',
  'scoringKind',
  'pair',
  'heats',
  'stage',
  'date',
  'code',
  'discipline',
]);

const PHASE_PLAIN = ['classId', 'format', 'kind', 'scoringKind', 'pair', 'heats', 'stage', 'date'] as const;

/** What follows from a Phase's format (DERIVATIONS §2.1): taken from the stated `format` element, never from the id. */
const FROM_FORMAT = ['stage', 'kind', 'scoringKind', 'heats'] as const;

/** §2.1, §10 item 37: a stated `format` and the fields it decides; once the snapshot's `DisId` is stated, a TCP statement moves none of them. */
function observeFormat(r: ResourceState, value: unknown, source: Source): boolean {
  if (typeof value !== 'string' || (r.formatSource === 'xml' && source !== 'xml')) return false;
  r.formatSource = source;
  const fmt = fmtOf(value);
  let changed = false;
  for (const [k, v] of [['format', value], ...FROM_FORMAT.map((f) => [f, fmt[f]] as const)] as const) {
    if (r.plain.get(k) === v) continue;
    r.plain.set(k, v);
    changed = true;
  }
  return changed;
}

/** One field of a Phase, Entry, Class or Course. Returns whether anything presented may have changed. */
export function observeResource(
  s: CoreState,
  r: ResourceState,
  el: Observation,
  field: string,
  source: Source,
  seq: number,
): boolean {
  if (field === 'format') return observeFormat(r, el.value, source);
  if ((FROM_FORMAT as readonly string[]).includes(field) && r.formatSource !== undefined) return false; // decided by the stated format
  if (PLAIN.has(field)) {
    if (field === 'date') {
      if (r.dateFixed === true) return false;
      r.dateFixed = true;
    }
    const value = el.value;
    const cur = r.plain.get(field) as { siblingPhaseId?: unknown } | undefined;
    if (
      field === 'pair' &&
      (value as { siblingPhaseId?: unknown } | null)?.siblingPhaseId === null &&
      cur?.siblingPhaseId
    )
      return false; // the schedule named it: a cold TCP guess never unnames it
    if (JSON.stringify(cur) === JSON.stringify(value)) return false;
    r.plain.set(field, value);
    return true;
  }
  const stated =
    el.state === 'unavailable' || el.state === 'not-yet' ? { state: el.state, reason: el.reason } : el.value;
  const slot = slotOf(
    s,
    el,
    source,
    'row',
    stated,
    seq,
    el.confidence === 'inferred' ? { confidence: 'inferred' } : {},
  );
  const fs = fieldSlots(r.fields, field);
  const shown = present(fs);
  return retain(fs, source, slot) || present(fs) !== shown;
}

/**
 * §2.3: a `RaceConfig` names no course. Every Course whose layout, with the `S` markers TCP strips removed, equals its gate string
 * takes its `captions`, and nothing else; a string matching none refreshes nothing. A fabricated one decides nothing (§4.6).
 */
export function refreshCourses(s: CoreState, el: CourseRefresh, seq: number): void {
  const { gateString, captions, splitsArmed, fabricated } = el.courseRefresh;
  if (fabricated) return;
  if (splitsArmed !== null) s.splitsArmed = splitsArmed;
  for (const course of s.courses.values()) {
    const layout = course.fields.get('layout')?.xml;
    if (layout?.state !== 'known' || String(layout.value).replaceAll('S', '') !== gateString) continue;
    if (retain(fieldSlots(course.fields, 'captions'), 'tcp', slotOf(s, el, 'tcp', 'row', captions, seq)))
      s.dirtyResources.add(dirtyHandle('course', course));
  }
}

const handles = new WeakMap<ResourceState, { type: 'entry' | 'class' | 'course'; resource: ResourceState }>();
/** The dirty set holds one handle per resource. */
export function dirtyHandle(
  type: 'entry' | 'class' | 'course',
  r: ResourceState,
): { type: 'entry' | 'class' | 'course'; resource: ResourceState } {
  let h = handles.get(r);
  if (h === undefined) {
    h = { type, resource: r };
    handles.set(r, h);
  }
  return h;
}

/**
 * The plain fields an element stated, in the order they were first stated (§2.3, §2.4). Retention keeps them untyped (`plain`); the view
 * names the contract type they were parsed as, the one place it does (#559).
 */
function plainOf<V>(r: ResourceState, keys: readonly (keyof V & string)[]): Partial<V> {
  const out: Partial<V> = {};
  for (const [k, v] of r.plain) if ((keys as readonly string[]).includes(k)) out[k as keyof V] = v as V[keyof V];
  return out;
}
const field = <T>(r: ResourceState, name: string): Observed<T> => envelope(present(r.fields.get(name)), false);

export function viewPhase(r: ResourceState, s: CoreState): PhaseView {
  const plain = plainOf<Phase>(r, PHASE_PLAIN);
  // a first run presents its derived sibling; its stated role and combination stand (DERIVATIONS §10 item 48)
  const pair = plain.pair;
  if (pair?.role === 'first') plain.pair = { ...pair, siblingPhaseId: r.derivedSibling ?? null };
  // a stated sibling naming a Phase removed and not created again is retained and presents null (DERIVATIONS §10 item 54 (h))
  else if (pair?.role === 'second' && typeof pair.siblingPhaseId === 'string' && s.removedIds.has(pair.siblingPhaseId))
    plain.pair = { ...pair, siblingPhaseId: null };
  // DERIVATIONS §10 item 49 (d): neither `format` nor `pair` stated, named by a second run: that pair's first run; nothing else follows until a format is stated
  if (!r.plain.has('pair') && !r.plain.has('format')) {
    const named = fmtFor(s, r.id).pair;
    if (named?.role === 'first')
      plain.pair = { role: 'first', siblingPhaseId: r.derivedSibling ?? null, combination: named.combination };
  }
  return {
    phaseId: r.id,
    ...plain,
    courseId: field(r, 'courseId'),
    scheduledStart: field(r, 'scheduledStart'),
    programmeOrder: field(r, 'programmeOrder'),
    title: field(r, 'title'),
    status: field(r, 'status'),
  };
}

export function viewEntry(r: ResourceState): EntryView {
  return {
    entryId: r.id,
    ...plainOf<Entry>(r, ['classId']),
    displayName: field(r, 'displayName'),
    members: field(r, 'members'),
    club: field(r, 'club'),
    nation: field(r, 'nation'),
    ageCategoryId: field(r, 'ageCategoryId'),
    eventBib: field(r, 'eventBib'),
    isTeam: field(r, 'isTeam'),
  };
}

export function viewClass(r: ResourceState): ClassView {
  return {
    classId: r.id,
    ...plainOf<Class>(r, ['code', 'discipline']),
    name: field(r, 'name'),
    ageCategories: field(r, 'ageCategories'),
  };
}

export function viewCourse(r: ResourceState): CourseView {
  return {
    courseId: r.id,
    layout: field(r, 'layout'),
    gates: field(r, 'gates'),
    slots: field(r, 'slots'),
    sectorEndsAfterGate: field(r, 'sectorEndsAfterGate'),
    splitsAfterGate: field(r, 'splitsAfterGate'),
    captions: field(r, 'captions'),
  };
}

/**
 * §4.10: replaced whole, whichever source, under INV-2c's guard alone; a refused snapshot moves nothing, `decidedIn` included. A table
 * with no rows, from either source, moves nothing either (maintainer, 2026-11-06): the last built Standing stays, `asOf` showing its age.
 */
export function applyClassification(
  s: CoreState,
  phaseId: string,
  source: Source,
  el: Stamp,
  rows: ClassificationRow[],
): void {
  if (rows.length === 0) return;
  const cur = s.classifications.get(phaseId);
  const at = Date.parse(el.observedAt);
  // the guard compares with the latest tcp delivery of the rows: a tcp build, or a tcp re-delivery of equal rows an xml snapshot built
  if (cur?.tcpAt !== undefined && source === 'xml') {
    const age = s.rewrite?.changedAfter ?? null;
    if (age === null || age <= cur.tcpAt) {
      refuse(s, 'classification-guard');
      return;
    }
  }
  // item 52 (a): an admitted xml snapshot carrying rows replaces the kept `decidedIn` whole; it is not merged across snapshots
  const decided =
    source === 'xml' ? new Map(rows.map((r) => [r.entryId, r.decidedIn] as const)) : new Map(cur?.xmlDecided ?? []);
  const next = rows.map((r) =>
    source === 'tcp' && r.decidedIn === null ? { ...r, decidedIn: decided.get(r.entryId) ?? null } : r,
  );
  // TCP re-sends the same rows on rotation: those move nothing, `asOf` included; the delivery still dates what the guard compares
  if (cur !== undefined && JSON.stringify(inRelayedOrder(cur.rows)) === JSON.stringify(inRelayedOrder(next))) {
    if (source === 'tcp') cur.tcpAt = at;
    cur.xmlDecided = decided;
    return;
  }
  s.classifications.set(phaseId, {
    rows: next,
    asOf: el.observedAt,
    builtBy: source,
    ...(source === 'tcp' ? { tcpAt: at } : {}),
    xmlDecided: decided,
  });
  s.dirtyScopes.add(phaseId);
}
