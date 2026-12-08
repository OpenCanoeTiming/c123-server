/**
 * #486 (tier 3): starting a new event writes one onsite.log line naming the new event and the previous one, so the operator who started
 * an event by mistake can read the earlier eventId on the admin page's Logs tab (`GET /api/logs`) and return with the #430 one-liner.
 * No route, page or contract change. Evidence: the issue's Check; runbook section 3 "Going back to an earlier event".
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogFile } from '../log-file.js';
import { boot, disposeAll, post } from './onsite-harness.js';

const dirs: string[] = [];
afterEach(async () => {
  await disposeAll();
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const logLines = async (port: number): Promise<string[]> =>
  ((await (await fetch(`http://127.0.0.1:${port}/api/logs?limit=500`)).json()) as { lines: string[] }).lines;

describe('new event log line (#486)', () => {
  it('the second start is logged with the first event id and name, readable through /api/logs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'onsite-486-'));
    dirs.push(dir);
    const env = await boot({ startAt: '2026-09-15T10:00:00.000Z', logFile: createLogFile({ dir, clock: { now: () => Date.parse('2026-09-15T10:00:00.000Z') } as never }) });
    const first = await post(env, '/api/admin/events', { name: 'Saturday', eventId: 'ev-sat' });
    expect(first.status).toBe(201);
    const second = await post(env, '/api/admin/events', { name: 'Sunday', eventId: 'ev-sun' });
    expect(second.status).toBe(201);
    const lines = (await logLines(env.h.port)).filter((l) => l.includes('new event'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('id=ev-sat name="Saturday" previous id=ev-1 name="Test Event"');
    expect(lines[1]).toContain('id=ev-sun name="Sunday" previous id=ev-sat name="Saturday"');
  });
});
