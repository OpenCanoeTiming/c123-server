/**
 * The flush after a unit (CONTRACTS §1.6, §7.2): at most one message per changed resource, carrying every field the unit changed;
 * the message that creates an id carries the whole resource. Per-unit diagnostics are recomputed here, for what the unit touched.
 */
import { disagreement } from './precedence.js';
import { oncourseView } from './oncourse.js';
import { presentedFinish, settled, viewAttempt } from './presentation.js';
import { changedStandings, noteFacts, replacedStandings } from './publish.js';
import { viewClass, viewCourse, viewEntry, viewPhase } from './resources.js';
import { fmtFor, siblingAttempt } from './registry.js';
import { wireWrite } from './writes.js';
import type { AttemptState, CoreMessage, CoreState, Diagnostic, RebaselineScope, ResourceState } from './types.js';

const emit = (s: CoreState, m: CoreMessage): void => {
  s.log.push({ ...m, seq: ++s.counter });
};

function diff<V extends object>(
  view: V,
  sent: Map<string, string>,
  created: boolean,
  force?: ReadonlySet<string>,
): Partial<V> {
  const fields: Partial<V> = {};
  for (const k of Object.keys(view) as (keyof V & string)[]) {
    const text = JSON.stringify(view[k]);
    if (text === undefined) continue;
    if (!created || sent.get(k) !== text || force?.has(k) === true) fields[k] = view[k];
    sent.set(k, text);
  }
  return fields;
}

/** §7.2: the id key names the entity beside `fields`, never inside them (the creating message included). */
function withoutId<V, K extends keyof V>(fields: Partial<V>, idKey: K): Partial<Omit<V, K>> {
  delete fields[idKey];
  return fields;
}

const COMPARED = ['status', 'outcome', 'gates', 'placement', 'pairTotal', 'underReview', 'qualified'] as const;

function attemptDiagnostics(a: AttemptState): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const field of COMPARED) {
    const fs = a.slots.get(field);
    if (fs === undefined || !disagreement(fs, settled(a, fs.tcp) && settled(a, fs.xml))) continue;
    out.push({ kind: 'source-disagreement', attemptId: a.id, field, sources: ['tcp', 'xml'] });
  }
  if (a.contradiction !== undefined) out.push({ kind: 'contradicted-finish', attemptId: a.id, ...a.contradiction });
  if (a.withheld !== undefined) out.push({ kind: 'stale-mark', attemptId: a.id, run: a.gen.n, mark: a.withheld });
  return out;
}

/** §2.6: two Attempts of one Phase presenting the same finish `eventTime`. */
function duplicateFinishes(s: CoreState, phase: ResourceState): void {
  const byFinish = new Map<string, string[]>();
  for (const a of phase.attempts ?? []) {
    if (a.finish === undefined) continue;
    const bibs = byFinish.get(a.finish);
    if (bibs === undefined) byFinish.set(a.finish, [a.bib]);
    else bibs.push(a.bib);
  }
  const found: Diagnostic[] = [];
  for (const [finishTime, bibs] of byFinish)
    if (bibs.length > 1) found.push({ kind: 'duplicate-finish', phaseId: phase.id, finishTime, bibs: bibs.sort() });
  if (found.length > 0) s.phaseDiagnostics.set(phase.id, found);
  else s.phaseDiagnostics.delete(phase.id);
}

export function currentDiagnostics(s: CoreState): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const a of s.attempts.values()) out.push(...a.diagnostics);
  for (const d of s.phaseDiagnostics.values()) out.push(...d);
  out.push(...s.parserDiagnostics.values());
  return out;
}

const inScope = (scope: RebaselineScope, a: AttemptState): boolean =>
  scope.kind === 'event' || scope.phaseId === a.phaseId;

function flushRebaseline(s: CoreState, scope: RebaselineScope): void {
  // §7.1: a Phase re-baseline whose read removed its own Phase sends the `phase.deleted` alone (DERIVATIONS §10 item 54 (l))
  if (scope.kind === 'phase' && !s.phases.has(scope.phaseId)) {
    s.pendingRebaseline = undefined;
    return;
  }
  const attempts = [...s.attempts.values()].filter((a) => inScope(scope, a));
  const views = attempts.map((a) => {
    const view = viewAttempt(s, a);
    diff(view, a.sent, true);
    noteFacts(s, a, view);
    a.created = true;
    a.force.clear();
    s.dirtyAttempts.delete(a);
    return view;
  });
  emit(s, {
    type: 'scope.replaced',
    scope,
    attempts: views,
    standings: replacedStandings(s, scope),
  });
  s.pendingRebaseline = undefined;
}

export function flush(s: CoreState, xmlInUnit: boolean): void {
  const phases = new Set<ResourceState>();
  // §4.5: a first run's `outcome` is `unavailable` once its second run has a result, so the sibling's change is the first run's too
  for (const a of [...s.dirtyAttempts]) {
    if (fmtFor(s, a.phaseId).pair?.role !== 'second') continue;
    const first = siblingAttempt(s, a.phaseId, a.bib);
    if (first !== undefined) s.dirtyAttempts.add(first);
  }
  for (const a of s.dirtyAttempts) {
    const raised = attemptDiagnostics(a);
    if (JSON.stringify(raised) !== JSON.stringify(a.diagnostics)) {
      a.diagnostics = raised;
      s.diagnosticsDirty = true;
    }
    const finish = presentedFinish(a);
    if (finish === a.finish) continue;
    if (finish === undefined) delete a.finish;
    else a.finish = finish;
    const p = s.phases.get(a.phaseId);
    if (p !== undefined) phases.add(p);
  }
  for (const a of s.removed) {
    if (a.diagnostics.length > 0) s.diagnosticsDirty = true;
    const p = s.phases.get(a.phaseId);
    if (a.finish !== undefined && p !== undefined) phases.add(p);
  }
  for (const p of phases) {
    duplicateFinishes(s, p);
    s.diagnosticsDirty = true;
  }

  // §7.2: a removed Phase's resolved writes precede its one `phase.deleted`, which implies its Attempts and Standings; the `phase.updated`
  // of each Phase whose sibling it was follows (DERIVATIONS §10 item 54 (d), (e), (h))
  for (const p of s.removedPhases) {
    for (const w of s.dirtyWrites) {
      if (w.attempt.phaseId !== p.id || s.attempts.has(w.attempt.id)) continue;
      emit(s, { type: 'write.updated', write: wireWrite(w) });
      s.dirtyWrites.delete(w);
    }
    emit(s, { type: 'phase.deleted', phaseId: p.id });
  }
  s.removedPhases = [];

  for (const p of s.dirtyPhases) {
    s.dirtyScopes.add(p.id);
    // §2.4 (round 27): a Phase is created at the first observation that states its class; until then no message, no hydration
    if (!p.plain.has('classId')) continue;
    const fields = withoutId(diff(viewPhase(p, s), p.sent, p.created), 'phaseId');
    p.created = true;
    if (Object.keys(fields).length > 0) emit(s, { type: 'phase.updated', phaseId: p.id, fields });
  }
  s.dirtyPhases.clear();
  for (const { type, resource } of s.dirtyResources) {
    const created = resource.created;
    resource.created = true;
    if (type === 'course') {
      if (Object.keys(diff(viewCourse(resource), resource.sent, created)).length > 0)
        emit(s, { type: 'course.updated', course: viewCourse(resource) });
    } else if (type === 'entry') {
      for (const phaseId of s.entryPhases.get(resource.id) ?? []) s.dirtyScopes.add(phaseId);
      const fields = withoutId(diff(viewEntry(resource), resource.sent, created), 'entryId');
      if (Object.keys(fields).length > 0) emit(s, { type: 'entry.updated', entryId: resource.id, fields });
    } else {
      const fields = withoutId(diff(viewClass(resource), resource.sent, created), 'classId');
      if (Object.keys(fields).length > 0) emit(s, { type: 'class.updated', classId: resource.id, fields });
    }
  }
  s.dirtyResources.clear();

  // §7.2: a removed Attempt's resolved write precedes its `attempt.deleted`, and the Standings that held it follow
  for (const a of s.removed) {
    for (const w of s.dirtyWrites) {
      if (w.attempt !== a) continue;
      emit(s, { type: 'write.updated', write: wireWrite(w) });
      s.dirtyWrites.delete(w);
    }
    emit(s, { type: 'attempt.deleted', attemptId: a.id });
  }
  s.removed = [];

  const rebaseline = s.pendingRebaseline;
  if (rebaseline !== undefined) {
    if (xmlInUnit) flushRebaseline(s, rebaseline);
    else for (const a of [...s.dirtyAttempts]) if (inScope(rebaseline, a)) s.dirtyAttempts.delete(a);
  }
  for (const a of s.dirtyAttempts) {
    const view = viewAttempt(s, a);
    noteFacts(s, a, view);
    const fields = withoutId(diff(view, a.sent, a.created, a.force), 'attemptId');
    a.created = true;
    a.force.clear();
    if (Object.keys(fields).length > 0) emit(s, { type: 'attempt.updated', attemptId: a.id, fields });
  }
  s.dirtyAttempts.clear();
  for (const standing of changedStandings(s)) emit(s, { type: 'standing.updated', standing });

  for (const w of s.dirtyWrites) emit(s, { type: 'write.updated', write: wireWrite(w) });
  s.dirtyWrites.clear();

  const on = oncourseView(s);
  const key = JSON.stringify([on.attemptIds, on.featuredByUpstream]);
  if (key !== s.oncourseSent) {
    s.oncourseSent = key;
    s.oncourseAsOf = s.unitAt; // §7.1/§7.2: the ingest time of the unit at which the set last changed
    emit(s, { type: 'oncourse.updated', ...on, asOf: s.unitAt });
  }
  if (!s.diagnosticsDirty) return;
  s.diagnosticsDirty = false;
  const diagnostics = currentDiagnostics(s);
  const text = JSON.stringify(diagnostics);
  if (text !== s.diagnosticsSent) {
    s.diagnosticsSent = text;
    emit(s, { type: 'diagnostics.updated', diagnostics });
  }
}
