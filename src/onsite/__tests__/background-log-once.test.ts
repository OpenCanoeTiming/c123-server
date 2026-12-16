/** #537: a failing background task gives one log line in the operator's log, not two. */
import { describe, expect, it } from 'vitest';
import { background, type OnsiteContext } from '../context.js';

describe('background task failure (#537)', () => {
  it('logs one line for one failing task', async () => {
    const lines: unknown[][] = [];
    const cx = { tail: Promise.resolve(), dead: false, log: (...a: unknown[]) => lines.push(a) } as unknown as OnsiteContext;
    background(cx, () => {
      throw new Error('boom');
    });
    await cx.tail;
    await new Promise((r) => setImmediate(r));
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[0]).toBe('task failed');
  });
});
