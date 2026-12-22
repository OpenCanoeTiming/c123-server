/**
 * #559: what the on-site server sends is typed by the contract package. The core's views and messages and the `/ws` payloads are the
 * contract's types, so a misspelt field, an Attempt without its `status` or a `phase.updated` carrying an Attempt does not compile. Run
 * through tsc by vitest's typecheck mode (vitest.config.ts).
 */
import { expectTypeOf, test } from 'vitest';
import type { Attempt, Course, Standing, WsMessage, WsPayload } from '@opencanoetiming/c123-contract';
import type { MergeCore } from '../../core/index.js';
import type { Message } from '../../core/types.js';
import type { viewAttempt } from '../../core/presentation.js';
import type { emit, UnitListener } from '../context.js';
import type { toWire } from '../wire.js';

test('#559 the core presents the contract Attempt and its messages are the contract payloads', () => {
  expectTypeOf<ReturnType<typeof viewAttempt>>().toEqualTypeOf<Attempt>();
  expectTypeOf<ReturnType<MergeCore['presented']>>().toEqualTypeOf<Attempt>();
  expectTypeOf<ReturnType<MergeCore['standings']>>().toEqualTypeOf<Standing[]>();
  expectTypeOf<Extract<Message, { type: 'attempt.updated' }>>().toEqualTypeOf<
    { seq: number } & Extract<WsPayload, { type: 'attempt.updated' }>
  >();
});

test('#559 the /ws messages are built and sent as WsPayload and WsMessage', () => {
  expectTypeOf<ReturnType<typeof toWire>>().toEqualTypeOf<WsPayload>();
  expectTypeOf<Parameters<typeof emit>[1]>().toEqualTypeOf<WsPayload[]>();
  expectTypeOf<Awaited<ReturnType<typeof emit>>>().toEqualTypeOf<WsMessage[]>();
  expectTypeOf<Parameters<UnitListener>[0]>().toEqualTypeOf<readonly WsMessage[]>();
  expectTypeOf<Extract<ReturnType<typeof toWire>, { type: 'course.updated' }>['course']>().toEqualTypeOf<Course>();
});

test('#559 a misspelt field, an Attempt without its status and a phase.updated carrying an Attempt do not compile', () => {
  const attempt = {} as ReturnType<MergeCore['presented']>;
  // @ts-expect-error a core message with a misspelt field
  const misspelt: Message = { seq: 1, type: 'attempt.updated', attemptId: 'K1M_BR1_19:7', feilds: {} };
  const { status: _gone, ...rest } = attempt;
  // @ts-expect-error an Attempt view without its status
  const noStatus: ReturnType<MergeCore['presented']> = rest;
  // @ts-expect-error a phase.updated carrying an Attempt
  const phaseAsAttempt: Message = { seq: 1, type: 'phase.updated', phaseId: 'K1M_BR1_19', fields: attempt };
  // @ts-expect-error a payload pushed to the clients with a misspelt field
  const pushed: Parameters<typeof emit>[1][number] = { type: 'flag.updated', falg: {} };
  expectTypeOf([misspelt, noStatus, phaseAsAttempt, pushed]).not.toBeNever();
});
