/**
 * #535: the one atomic file write (CONTRACTS §2.10): a temporary file, then a rename over the target, one write of a file after another.
 * The module's own behaviour on the injected file system.
 */
import { describe, expect, it } from 'vitest';
import { dataBase, readIfPresent, serialQueue, writeAtomic } from '../atomic.js';
import { fakeChecksFs, flush } from './checks-harness.js';

describe('writeAtomic', () => {
  it('CONTRACTS §2.10: the data goes to `<target>.tmp` and is renamed over the target, in that order, and the target is never written in place', async () => {
    const f = fakeChecksFs({ '/d/x.json': 'old' });
    await writeAtomic(f.fs, '/d/x.json', 'new');
    expect(f.ops).toEqual(['write /d/x.json.tmp', 'rename /d/x.json.tmp /d/x.json']);
    expect(f.files.get('/d/x.json')).toBe('new');
    expect(f.files.has('/d/x.json.tmp')).toBe(false);
    expect(f.violations).toEqual([]);
  });

  it('CONTRACTS §2.10: a failed rename leaves the previous file, rejects with the failure, and the next write goes through', async () => {
    const f = fakeChecksFs({ '/d/x.json': 'old' });
    f.failNextRename();
    await expect(writeAtomic(f.fs, '/d/x.json', 'new')).rejects.toMatchObject({ code: 'EIO' });
    expect(f.files.get('/d/x.json')).toBe('old');
    await writeAtomic(f.fs, '/d/x.json', 'newer');
    expect(f.files.get('/d/x.json')).toBe('newer');
  });
});

describe('serialQueue', () => {
  it('CONTRACTS §2.10: a task starts only when the one before it has finished, and they run in the order issued', async () => {
    const f = fakeChecksFs();
    const queue = serialQueue();
    const hold = f.holdRename();
    const first = queue(() => writeAtomic(f.fs, '/d/x.json', 'one'));
    const second = queue(() => writeAtomic(f.fs, '/d/x.json', 'two'));
    await hold.reached;
    await flush();
    expect(f.ops).toEqual(['write /d/x.json.tmp', 'rename /d/x.json.tmp /d/x.json']);
    hold.release();
    await Promise.all([first, second]);
    expect(f.ops).toEqual([
      'write /d/x.json.tmp', 'rename /d/x.json.tmp /d/x.json',
      'write /d/x.json.tmp', 'rename /d/x.json.tmp /d/x.json',
    ]);
    expect(f.files.get('/d/x.json')).toBe('two');
  });

  it('a task that fails rejects its own caller and does not stop the ones after it', async () => {
    const queue = serialQueue();
    const bad = queue(() => Promise.reject(new Error('boom')));
    const good = queue(() => Promise.resolve(7));
    await expect(bad).rejects.toThrow('boom');
    await expect(good).resolves.toBe(7);
  });
});

describe('readIfPresent and dataBase', () => {
  it('returns the text, undefined for a missing file, and rethrows any other error', async () => {
    const f = fakeChecksFs({ '/d/x.json': 'text' });
    expect(await readIfPresent(f.fs, '/d/x.json')).toBe('text');
    expect(await readIfPresent(f.fs, '/d/none.json')).toBeUndefined();
    const broken = { ...f.fs, readFile: () => Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' })) };
    await expect(readIfPresent(broken, '/d/x.json')).rejects.toMatchObject({ code: 'EACCES' });
  });

  it('the data directory with one trailing separator: kept when it has `/` or `\\`, `/` appended otherwise', () => {
    expect(dataBase('/d')).toBe('/d/');
    expect(dataBase('/d/')).toBe('/d/');
    expect(dataBase('C:\\data\\')).toBe('C:\\data\\');
    expect(dataBase('C:\\data')).toBe('C:\\data/');
  });
});
