/**
 * #398: an element that travels from the parsers to the merge core has a named shape the compiler knows. Each `@ts-expect-error` below
 * is a shape no kind has; while `IngestElement` keeps an index signature every one of them compiles, the directive is unused and the
 * type check fails. Run through tsc by vitest's typecheck mode (vitest.config.ts), like the #536 test of the on-site process.
 */
import { expectTypeOf, test } from 'vitest';
import type { IngestElement } from '../types.js';

test('#398 an element with a field no kind has does not compile', () => {
  // @ts-expect-error `colour` is a field of no element kind
  const signal: IngestElement = { ingestSeq: 0, observedAt: '2026-04-04T09:00:00.000Z', event: 'tcp-connected', colour: 'red' };
  expectTypeOf(signal).toEqualTypeOf<IngestElement>();
});

test('#398 a scope snapshot without its rows does not compile', () => {
  const snapshot: IngestElement = {
    ingestSeq: 0,
    observedAt: '2026-04-04T09:00:00.000Z',
    // @ts-expect-error a scope snapshot always carries its rows (INV-7: no rows is an empty table, never a missing one)
    snapshot: { source: 'xml', phaseId: 'K1M_BR1_6', mode: 'results' },
  };
  expectTypeOf(snapshot).toEqualTypeOf<IngestElement>();
});

test('#398 an observation has no `event`', () => {
  const read = (el: IngestElement): unknown => {
    if (!('field' in el)) return undefined;
    // @ts-expect-error an observation is no connection or operator signal
    return el.event;
  };
  expectTypeOf(read).returns.toBeUnknown();
});
