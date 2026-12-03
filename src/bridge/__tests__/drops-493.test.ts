/**
 * #493 (comment of 2026-12-03, folded in from the review of #500): a Phase `DELETE` on live removes the Phase's classification rows too
 * (CONTRACTS §8.3 L1741), so the pending classification push of that Phase is void as well as its Attempt pushes and its whole-Phase replace.
 */
import { describe, expect, it } from 'vitest';
import { drops } from '../mapper.js';
import type { PushDescriptor } from '../types.js';

const del: PushDescriptor = { key: 'phase:P1', method: 'DELETE', path: '/ingest/v2/phases/P1', body: null };

describe('#493 drops: a Phase DELETE voids the pending pushes of that Phase (C L1741)', () => {
  it('the classification push of the deleted Phase is dropped, with its Attempts and its replace', () => {
    expect(drops('classification:P1', del)).toBe(true);
    expect(drops('attempt:P1:7', del)).toBe(true);
    expect(drops('phase-attempts:P1', del)).toBe(true);
  });
  it('the pushes of another Phase and the other resources stay', () => {
    expect(drops('classification:P10', del)).toBe(false);
    expect(drops('classification:P2', del)).toBe(false);
    expect(drops('attempt:P10:7', del)).toBe(false);
    expect(drops('oncourse', del)).toBe(false);
    expect(drops('entry:P1', del)).toBe(false);
  });
});
