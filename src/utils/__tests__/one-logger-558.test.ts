/** #558: there is one way to log; the old logger and its buffer are gone and nothing imports them. */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve(__dirname, '../..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('one-logger-558.test.ts') ? [p] : [];
  });

describe('one way to log (#558)', () => {
  it('the files do not exist', () => {
    expect(existsSync(path.join(src, 'utils/logger.ts'))).toBe(false);
    expect(existsSync(path.join(src, 'utils/LogBuffer.ts'))).toBe(false);
  });
  it('nothing under src imports them', () => {
    const offenders = walk(src).filter((f) => /utils\/(logger|LogBuffer)(\.js)?['"]|from ['"]\.\/(logger|LogBuffer)(\.js)?['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
