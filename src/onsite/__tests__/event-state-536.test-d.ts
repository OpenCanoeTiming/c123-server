/**
 * #536: the per-event state is one type, and the one function that builds it returns the whole type. A field added to `EventState` without a
 * value in the builder does not compile, because no field of it is optional. Run through tsc by vitest's typecheck mode (vitest.config.ts).
 */
import { expectTypeOf, test } from 'vitest';
import { buildEventState, type EventState } from '../event-state.js';

type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

test('#536 the builder returns the whole EventState, and none of its fields is optional', () => {
  expectTypeOf<Awaited<ReturnType<typeof buildEventState>>>().toEqualTypeOf<EventState>();
  expectTypeOf<OptionalKeys<EventState>>().toBeNever();
});

test('#536 a state that leaves out one field is no EventState', () => {
  const whole = {} as EventState;
  const { liveAttempts: _gone, ...rest } = whole;
  // @ts-expect-error a state without its live Attempts does not compile
  const partial: EventState = rest;
  expectTypeOf(partial).toEqualTypeOf<EventState>();
});
