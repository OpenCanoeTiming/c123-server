/**
 * The parser context a recording driver rebuilds from the parsers' own output (sweep:parse, sweep:merge, replay:direct): phase dates
 * and the Course slots each Phase uses. The drivers share only this; how they feed the core differs.
 */
import type { CourseSlot, IngestContext, IngestElement } from './index.js';

export interface ContextTracker {
  ctx: IngestContext;
  /** Learns from the elements one record produced; `isXml` is true for an XML snapshot's elements. */
  learn(elements: readonly IngestElement[], isXml: boolean): void;
}

export function createContextTracker(
  zone: string,
  eventDate: string | undefined,
  externalIdScheme: string,
): ContextTracker {
  const phaseDates: Record<string, string> = {};
  const phaseClasses: Record<string, string> = {};
  const phaseFormats: Record<string, string> = {};
  const phaseCourse = new Map<string, string>();
  const courseSlots = new Map<string, CourseSlot[]>();
  const ctx: IngestContext = {
    observedAt: '',
    zone,
    phaseDates,
    phaseClasses,
    phaseFormats,
    courses: {},
    eventDate,
    externalIdScheme,
  };
  const rebuild = (): void => {
    const courses: Record<string, { courseId: string; slots: CourseSlot[] }> = {};
    for (const [phaseId, courseId] of phaseCourse) {
      const slots = courseSlots.get(courseId);
      if (slots !== undefined) courses[phaseId] = { courseId, slots };
    }
    ctx.courses = courses;
  };
  const learn = (elements: readonly IngestElement[], isXml: boolean): void => {
    let refresh = false;
    for (const e of elements) {
      if (!('field' in e) || e.source === 'operator-write' || e.state !== undefined) continue; // a resolved observation teaches
      const { field, phaseId, courseId, value } = e;
      if (field === 'classId' && phaseId !== undefined && typeof value === 'string') phaseClasses[phaseId] = value;
      else if (isXml && field === 'format' && phaseId !== undefined && typeof value === 'string')
        phaseFormats[phaseId] = value;
      else if (isXml && field === 'date' && phaseId !== undefined) phaseDates[phaseId] = value as string;
      else if (isXml && field === 'courseId' && phaseId !== undefined && typeof value === 'string') {
        phaseCourse.set(phaseId, value);
        refresh = true;
      } else if (field === 'slots' && courseId !== undefined && Array.isArray(value)) {
        courseSlots.set(courseId, value as CourseSlot[]);
        refresh = true;
      }
    }
    if (refresh) rebuild();
  };
  return { ctx, learn };
}
