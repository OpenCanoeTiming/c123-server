/**
 * The one atomic file write of the on-site process's durable files (CONTRACTS §2.10, #535): the data goes to `<target>.tmp` (synced by the
 * fs seam), then the temporary file is renamed over the target. The target is never written in place. `serialQueue` makes the writes of
 * one file follow one another. Every store uses this module, so a fault fixed here is fixed for all.
 */

/** What the atomic write and the read need of the file system seam (a subset of `ChecksFs`). */
export interface AtomicFs {
  readFile(path: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** The data directory with one trailing separator (`/` or `\`; `/` is appended when there is none). */
export const dataBase = (dir: string): string => (dir.endsWith('/') || dir.endsWith('\\') ? dir : `${dir}/`);

/** Temporary file, then rename over `target`. A failure of either step rejects; the previous target stays. */
export async function writeAtomic(fs: AtomicFs, target: string, data: string): Promise<void> {
  const tmp = `${target}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, target);
}

/** The file's text, or undefined when it does not exist; any other read error is rethrown. */
export async function readIfPresent(fs: AtomicFs, target: string): Promise<string | undefined> {
  try {
    return await fs.readFile(target);
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e;
    return undefined;
  }
}

/** One task at a time, in the order issued; a failed task rejects its own caller and the next one still runs. */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}
