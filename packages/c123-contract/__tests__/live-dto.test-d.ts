// Live half. Shape equality is checked in contract-drift.test.ts; this keeps the narrowing of the public
// stream and the heartbeat's missing seq (§8.4), and null-versus-absent on the live reads.
import { expectTypeOf, test } from 'vitest'
import type {
  AdminEventCreateResponse, AttemptPut, CoursePut, EventPut, EventStatus, PublicEventResponse, PublicEventSummary,
  PublicEventsQuery, PublicEventsResponse, PublicHeartbeat, PublicOnCourseResponse, PublicPerson, PublicStanding,
  PublicStreamMessage, Timestamp,
} from '../index.js'

type StreamType = PublicStreamMessage['type']
type Frame<T extends StreamType> = Extract<PublicStreamMessage, { type: T }>

test('PublicStreamMessage narrows payload by type (§8.4)', () => {
  function narrow(m: PublicStreamMessage) {
    switch (m.type) {
      case 'attempt.deleted':
        expectTypeOf(m.attemptId).toEqualTypeOf<string>()
        expectTypeOf(m.seq).toEqualTypeOf<number>()
        break
      case 'standing.updated':
        expectTypeOf(m.standing).toEqualTypeOf<PublicStanding>()
        break
      case 'scope.replaced':
        expectTypeOf(m.scope).toEqualTypeOf<{ kind: 'phase'; phaseId: string }>()
        expectTypeOf(m.standings).toEqualTypeOf<PublicStanding[]>()
        break
      case 'oncourse.updated':
        expectTypeOf(m.asOf).toEqualTypeOf<Timestamp>()
        break
      case 'heartbeat':
        expectTypeOf(m.serverTime).toEqualTypeOf<Timestamp>()
        expectTypeOf(m.asOfSeq).toEqualTypeOf<number>()
        break
      default:
        break
    }
    // @ts-expect-error a payload key is not available before narrowing
    void m.attemptId
  }
  void narrow
})

test('the stream never carries the on-site-only messages (§8.4)', () => {
  expectTypeOf<
    Extract<StreamType, 'write.updated' | 'sources.updated' | 'check.updated' | 'flag.updated' | 'event.changed' | 'diagnostics.updated'>
  >().toBeNever()
})

test('heartbeat is a member of PublicStreamMessage and has no seq; every other frame has one (§8.4, §1.6)', () => {
  expectTypeOf<Frame<'heartbeat'>>().toEqualTypeOf<PublicHeartbeat>()
  expectTypeOf<'seq' extends keyof PublicHeartbeat ? true : false>().toEqualTypeOf<false>()
  expectTypeOf<Exclude<PublicStreamMessage, { type: 'heartbeat' }>['seq']>().toEqualTypeOf<number>()
  // @ts-expect-error no seq on a heartbeat
  const hb: PublicHeartbeat = { type: 'heartbeat', asOfSeq: 1, serverTime: '2026-09-15T10:00:00Z', seq: 1 }
  void hb
})

test('null versus absent on the live reads (§8.3, §8.4)', () => {
  // nextCursor is always present, null on the last page
  expectTypeOf<PublicEventsResponse['nextCursor']>().toEqualTypeOf<string | null>()
  // dateRange and asOf are present and null before anything exists
  expectTypeOf<PublicEventSummary['dateRange']>().toEqualTypeOf<{ start: string; end: string } | null>()
  expectTypeOf<PublicOnCourseResponse['asOf']>().toEqualTypeOf<Timestamp | null>()
  // birth data: keys are omitted per publication setting; birthYear may be null where none was pushed
  expectTypeOf<PublicPerson['birthYear']>().toEqualTypeOf<number | null | undefined>()
  expectTypeOf<PublicPerson['birthDate']>().toEqualTypeOf<string | undefined>()
  const none: PublicPerson = { givenName: 'A', familyName: 'B', externalId: null }
  void none
  // an explicit not-yet resets a field; omission leaves it (§8.3)
  const reset: AttemptPut = { outcome: { state: 'not-yet' } }
  const untouched: AttemptPut = {}
  void [reset, untouched]
  // @ts-expect-error identity is the path, never the body
  const withId: AttemptPut = { attemptId: 'x:1' }
  void withId
})

test("the calendar's status is the event's stored state; recency is receiving (§8.3, §8.4)", () => {
  expectTypeOf<EventStatus>().toEqualTypeOf<'upcoming' | 'live' | 'finished' | 'official'>()
  expectTypeOf<Extract<PublicEventSummary['status'], 'past'>>().toBeNever()
  expectTypeOf<PublicEventSummary['status']>().toEqualTypeOf<EventStatus>()
  expectTypeOf<PublicEventSummary['receiving']>().toEqualTypeOf<boolean>()
  expectTypeOf<PublicEventSummary['subtitle']>().toEqualTypeOf<string | null>()
  expectTypeOf<PublicEventSummary['imageUrl']>().toEqualTypeOf<string | null>()
  expectTypeOf<PublicEventResponse['receiving']>().toEqualTypeOf<boolean>()
  expectTypeOf<NonNullable<PublicEventsQuery['status']>>().toEqualTypeOf<EventStatus | 'all'>()
})

test('a Course push may carry layout, slots and captions, each optional (§2.12, §8.3)', () => {
  const bare: CoursePut = { gates: [], sectorEndsAfterGate: [], splitsAfterGate: [] }
  const full: CoursePut = {
    gates: [{ number: 1, kind: 'downstream' }], sectorEndsAfterGate: [], splitsAfterGate: [], layout: 'N',
    slots: [{ slot: 1, kind: 'gate', gateNumber: 1 }], captions: ['1'],
  }
  void [bare, full]
})

test('the event resource and the master answer (§8.1, §8.3)', () => {
  const nameOnly: EventPut = { name: 'Jarní pohár 2026' }
  // @ts-expect-error the key is the scope: the event resource names no event
  const withId: EventPut = { eventId: 'evt_9f2a' }
  void [nameOnly, withId]
  expectTypeOf<AdminEventCreateResponse['key']>().toEqualTypeOf<{ keyId: string; apiKey: string }>()
})
