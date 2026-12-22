/**
 * #559: what the on-site server sends is typed by the contract package. The core's views and messages and the `/ws` payloads are the
 * contract's types, so a misspelt field, an Attempt without its `status` or a `phase.updated` carrying an Attempt does not compile. Run
 * through tsc by vitest's typecheck mode (vitest.config.ts).
 */
import { expectTypeOf, test } from 'vitest';
import type {
  Attempt,
  Course,
  ErrorEnvelope,
  GateCheck,
  GateFlag,
  OnsiteEntry,
  Standing,
  WsMessage,
  WsPayload,
} from '@opencanoetiming/c123-contract';
import type { MergeCore } from '../../core/index.js';
import type { Message } from '../../core/types.js';
import type { viewAttempt } from '../../core/presentation.js';
import type { errorBody, RestReply } from '../app.js';
import type { emit, UnitListener } from '../context.js';
import type { OnsiteHandle } from '../index.js';
import type { onsiteEntryOf, toWire } from '../wire.js';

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

test('the REST answers of the checks and flags and the error envelope are the contract types', () => {
  expectTypeOf<ReturnType<typeof errorBody>>().toEqualTypeOf<ErrorEnvelope>();
  expectTypeOf<RestReply['body']>().toEqualTypeOf<ErrorEnvelope | GateCheck | GateFlag | undefined>();
  // the handle's operations answer undefined once the process has stopped
  expectTypeOf<Awaited<ReturnType<OnsiteHandle['checks']['putCheck']>>>().toEqualTypeOf<GateCheck | undefined>();
  expectTypeOf<Awaited<ReturnType<OnsiteHandle['checks']['createFlag']>>>().toEqualTypeOf<GateFlag | undefined>();
  expectTypeOf<Awaited<ReturnType<OnsiteHandle['checks']['resolveFlag']>>>().toEqualTypeOf<GateFlag | undefined>();
});

test("a Class's entries are served as the contract OnsiteEntry", () => {
  expectTypeOf<ReturnType<typeof onsiteEntryOf>>().toEqualTypeOf<OnsiteEntry>();
});

test('an error code the contract does not name, a refusal without its details and a misspelt flag answer do not compile', () => {
  // @ts-expect-error an error code the contract does not name
  const unnamed: Parameters<typeof errorBody>[0] = { code: 'teapot', message: 'no' };
  // @ts-expect-error a validation refusal without the fields it refuses
  const noDetails: Parameters<typeof errorBody>[0] = { code: 'validation-failed', message: 'the request is not valid' };
  // @ts-expect-error a flag answer with a misspelt field
  const misspelt: RestReply['body'] = { flagId: 'f', attemptId: 'K1M_BR1_19:7', run: 1, gate: 3, createdAt: 't', coment: '' };
  expectTypeOf([unnamed, noDetails, misspelt]).not.toBeNever();
});
