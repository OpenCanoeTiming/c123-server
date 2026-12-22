/**
 * The bridge's push descriptors (CONTRACTS §8.3): what one on-site unit asks the live tier to change, one resource each. Nothing here is sent;
 * the sender (the delivery) keeps one current state per `key`.
 */
import type {
  AttemptPut,
  ClassificationPut,
  ClassPut,
  CoursePut,
  EntryPut,
  OnCoursePut,
  PhaseAttemptsPut,
  PhasePut,
} from '@opencanoetiming/c123-contract';
import type { MergeCore } from '../core/index.js';

/**
 * The resource a descriptor names: `class:<classId>`, `course:<courseId>`, `phase:<phaseId>`, `entry:<entryId>`, `attempt:<phaseId>:<bib>`,
 * `phase-attempts:<phaseId>` (the whole-Phase replace), `classification:<phaseId>`, `oncourse`.
 */
export type PushKey = string;

export type PutBody =
  ClassPut | CoursePut | PhasePut | EntryPut | AttemptPut | ClassificationPut | OnCoursePut | PhaseAttemptsPut;

/** One push: `path` is the §8.3 path under the ingest base, the event being the API key's (§8.1). */
export type PushDescriptor =
  | { key: PushKey; method: 'PUT'; path: string; body: PutBody }
  | { key: PushKey; method: 'DELETE'; path: string; body: null };

/** The read-only view of the core the mapper reads the whole resources through, as the core presents them now. */
export type CoreView = Pick<
  MergeCore,
  'class' | 'course' | 'phase' | 'entry' | 'presented' | 'attempts' | 'phaseIds' | 'classification'
>;
