/**
 * #496: the Course push carries `layout`, `slots` and `captions`, each while the on-site core presents it `known` and left out otherwise
 * (CONTRACTS §8.3, "A Course is results data, and the venue sends it whole"; R-34, R-37). The event resource is not the bridge's (R-33):
 * `event.changed` pushes nothing. Real units through the on-site harness, on the recorded data set of src/onsite/__tests__ as #492 does;
 * the derived case is the recorded RaceConfig of the odp recording received again after the snapshot that binds its course.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { CoursePut, WsMessage } from '@opencanoetiming/c123-contract';
import { api, boot as bootEnv, derived, disposeAll, feedTcp, type Env, type J, type BootOptions } from '../../onsite/__tests__/onsite-harness.js';
import { feed, ODP } from '../../onsite/__tests__/datasets.js';
import { R19 } from '../../core/__tests__/fixtures/round19-excerpts.js';
import type { UnitListener } from '../../onsite/context.js';
import { mapUnit } from '../mapper.js';
import type { CoreView, PushDescriptor } from '../types.js';

/** The unit listeners of every process a test boots (#536: each process has its own; `OnsiteOptions.unitListeners`). */
const listeners: UnitListener[] = [];
const boot = (o: BootOptions): ReturnType<typeof bootEnv> => bootEnv({ ...o, unitListeners: [...listeners] });

afterEach(async () => {
  listeners.length = 0;
  await disposeAll();
});

interface Seen { messages: WsMessage[]; pushes: PushDescriptor[]; core: CoreView }
function capture(): Seen[] {
  const seen: Seen[] = [];
  listeners.push((ms, cx) => {
    const messages = ms as unknown as WsMessage[];
    seen.push({ messages, pushes: mapUnit(messages, cx.ev.core), core: cx.ev.core });
  });
  return seen;
}
const pushes = (seen: Seen[], from = 0): PushDescriptor[] => seen.slice(from).flatMap((s) => s.pushes);
const envelope = (core: CoreView, courseId: string, field: string): J => (core.course(courseId) as J)[field] as J;

async function odp(): Promise<{ env: Env; seen: Seen[] }> {
  const seen = capture();
  const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
  for (const u of ODP.units()) await feed(env, u);
  return { env, seen };
}

describe('#496 the Course push carries layout, slots and captions while known (C §8.3, R-34)', () => {
  it('odp: courses 1 and 2 are pushed with the layout and slots the core presents known, and without a captions key while captions are not-yet', async () => {
    const { seen } = await odp();
    const core = seen.at(-1)!.core;
    for (const id of ['1', '2']) {
      const layout = envelope(core, id, 'layout');
      const slots = envelope(core, id, 'slots');
      expect(layout['state'], `precondition: course ${id} layout known`).toBe('known');
      expect(slots['state'], `precondition: course ${id} slots known`).toBe('known');
      expect(envelope(core, id, 'captions'), `precondition: course ${id} captions not yet received`).toEqual({ state: 'not-yet' });
      const p = pushes(seen).filter((d) => d.key === `course:${id}`).at(-1)!;
      const body = p.body as CoursePut;
      expect(body.layout).toBe(layout['value']);
      expect(body.slots).toEqual(slots['value']);
      expect(Object.keys(body)).not.toContain('captions');
    }
    expect((pushes(seen).find((d) => d.key === 'course:1')!.body as CoursePut).layout).toBe('NNRRSNNNRSNRNSNNNSNRNSNRS');
  });

  it('odp: the recorded RaceConfig received after the snapshot changes only captions of course 1: one more Course push, whole, with them', async () => {
    const { env, seen } = await odp();
    const before = pushes(seen).filter((d) => d.key === 'course:1').at(-1)!.body as CoursePut;
    const at = seen.length;
    await feedTcp(env, derived(R19.rc19, { observedAt: new Date(Date.parse(R19.rcXml.observedAt) + 60_000).toISOString() }));
    const out = pushes(seen, at);
    const captions = Array.from({ length: 19 }, (_, i) => String(i + 1));
    expect(out).toEqual([{ key: 'course:1', method: 'PUT', path: '/ingest/v2/courses/1', body: { ...before, captions } }]);
  });
});

describe('#496 the event resource is not the bridge\'s (C §8.3, R-33)', () => {
  it('odp: renaming the current event in the admin UI emits event.changed and yields no push', async () => {
    const { env, seen } = await odp();
    const at = seen.length;
    expect((await api(env, 'PATCH', '/api/admin/events/current', { name: 'Jarni slalom 2027' })).status).toBe(200);
    const after = seen.slice(at);
    expect(after.flatMap((s) => s.messages).map((m) => m.type), 'precondition: the rename is an event.changed unit').toEqual(['event.changed']);
    expect(pushes(seen, at)).toEqual([]);
  });
});
