/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #445: several tablets write checks at once (CONTRACTS §2.10 serialised, durable writes; §7.4 PUT …/checks/{gate}, `check.updated`;
 * GET /api/phases/{phaseId}/checks). Synthetic scenarios over recorded datasets (RULINGS R-27); no real timers.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, disposeAll, get, openWs, put, virtualClock, type Env, type J } from './onsite-harness.js';
import { ODP, feed } from './datasets.js';

afterEach(disposeAll);

const AID = ODP.attemptId;
const CHECK = (gate: number, a = `${ODP.phaseId}/56`): string => `/api/attempts/${a}/checks/${gate}`;
const checksOf = async (env: Env, phaseId = ODP.phaseId): Promise<J> => (await get(env, `/api/phases/${phaseId}/checks`)).body;

async function odp(): Promise<Env> {
  const env = await boot({ startAt: ODP.startAt, eventDate: ODP.day });
  for (const u of ODP.unitsXmlFirst()) await feed(env, u);
  await feed(env, ODP.emptyAt(env.clock.now() + 1000));
  return env;
}
async function restartedAfterKill(env: Env): Promise<Env> {
  const fs2 = env.fs.afterKill();
  env.h.kill();
  const env2 = await boot({ startAt: ODP.startAt, eventDate: ODP.day, fs: fs2, clock: virtualClock(env.clock.now() + 60_000) });
  for (const u of ODP.unitsXmlFirst()) await feed(env2, u);
  await feed(env2, ODP.emptyAt(env2.clock.now() + 1000));
  return env2;
}
const gatesOf = (b: J): number[] => b.checks.map((c: J) => c.gate).sort((x: number, y: number) => x - y);

describe('#445 several tablets writing checks', () => {
  it('case 1, §2.10 + §7.4: two clients check different gates of one Attempt at the same moment: both acknowledged, both pushed as check.updated, both durable after a restart', async () => {
    const env = await odp();
    const ws = await openWs(env);
    await ws.barrier(); ws.take();
    // The first write is held at its rename, the second request arrives meanwhile: both are in flight at the same moment.
    const hold = env.fs.holdRename();
    const pa = put(env, CHECK(ODP.gate), { checkedBy: 'tablet-a' });
    await hold.reached;
    const pb = put(env, CHECK(5), { checkedBy: 'tablet-b' });
    for (let i = 0; i < 3; i++) await ws.barrier();
    hold.release();
    const [a, b] = await Promise.all([pa, pb]);
    expect([a.status, b.status]).toEqual([200, 200]);
    await ws.barrier();
    const pushed = ws.take().filter((m) => m.type === 'check.updated');
    expect(pushed.map((m) => m.gate).sort((x, y) => x - y)).toEqual([5, ODP.gate]);
    expect(pushed.find((m) => m.gate === ODP.gate)!.check).toEqual(a.body);
    expect(pushed.find((m) => m.gate === 5)!.check).toEqual(b.body);

    const env2 = await restartedAfterKill(env);
    const after = await checksOf(env2);
    expect(gatesOf(after)).toEqual([5, ODP.gate]);
    expect(after.checks.find((c: J) => c.gate === 5)).toMatchObject({ attemptId: AID, checkedBy: 'tablet-b' });
    expect(after.checks.find((c: J) => c.gate === ODP.gate)).toMatchObject({ attemptId: AID, checkedBy: 'tablet-a' });
  });

  it('case 2, §2.10: a write the store rejects (disk write fails) does not block the next one: the next is acknowledged and durable', async () => {
    const env = await odp();
    env.fs.failNextWrite();
    const failed = await put(env, CHECK(5), { checkedBy: 'tablet-a' });
    expect(failed.status, 'the rejected write is not acknowledged').toBeGreaterThanOrEqual(500);
    expect((await checksOf(env)).checks, 'a rejected write leaves nothing').toEqual([]);

    const ok = await put(env, CHECK(ODP.gate), { checkedBy: 'tablet-b' });
    expect(ok.status).toBe(200);
    const env2 = await restartedAfterKill(env);
    expect(gatesOf(await checksOf(env2))).toEqual([ODP.gate]);
  });

  it('case 3, §2.10 + §7.4: a run-2 check on a gate keeps the run-1 check of that gate: GET /checks serves both, each under its run', async () => {
    const env = await odp();
    const runOf = async (): Promise<number> =>
      (await get(env, `/api/phases/${ODP.phaseId}/attempts`)).body.attempts.find((x: J) => x.attemptId === AID).run.value as number;
    const run1 = await runOf();
    const r1 = await put(env, CHECK(ODP.gate), { checkedBy: 'run1' });
    expect(r1.status).toBe(200);
    await feed(env, ODP.rerun(env.clock.now() + 1000)); // the re-run: a new generation of the same Attempt
    const run2 = await runOf();
    expect(run2, 'precondition: the generation moved').toBe(run1 + 1);
    const r2 = await put(env, CHECK(ODP.gate), { checkedBy: 'run2' });
    expect(r2.status).toBe(200);

    const list = (await checksOf(env)).checks as J[];
    expect(list.filter((c) => c.gate === ODP.gate).map((c) => [c.run, c.checkedBy]).sort()).toEqual([[run1, 'run1'], [run2, 'run2']]);
  });
});
