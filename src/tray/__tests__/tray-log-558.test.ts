/**
 * #558: what the tray and its notifier report goes through the log function the supervisor gives them (supervisor.log).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as childProcess from 'node:child_process';

vi.mock('node:child_process', () => ({ exec: vi.fn() }));
const sendAction = vi.fn();
vi.mock('systray2', () => ({
  default: class {
    onClick = vi.fn();
    sendAction = sendAction;
    ready = vi.fn().mockResolvedValue(undefined);
    kill = vi.fn();
  },
}));

import { NotificationManager } from '../NotificationManager.js';
import { TrayManager } from '../TrayManager.js';

describe('tray log (#558)', () => {
  let platform: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    vi.mocked(childProcess.exec).mockReset();
  });
  afterEach(() => platform.mockRestore());

  it('a notification that fails in both ways leaves a line with the message', () => {
    vi.mocked(childProcess.exec).mockImplementation(((_c: string, cb: (e: Error | null) => void) => {
      cb(new Error('powershell gone'));
    }) as never);
    const lines: string[] = [];
    new NotificationManager(0, (l) => lines.push(l)).notify({ title: 'T', message: 'M' });
    expect(lines.filter((l) => /powershell gone/.test(l)).length).toBeGreaterThanOrEqual(1);
    expect(lines.some((l) => /notification failed/i.test(l))).toBe(true);
  });

  it('a notification that works leaves no line', () => {
    vi.mocked(childProcess.exec).mockImplementation(((_c: string, cb: (e: Error | null) => void) => {
      cb(null);
    }) as never);
    const lines: string[] = [];
    new NotificationManager(0, (l) => lines.push(l)).notify({ title: 'T', message: 'M' });
    expect(lines).toEqual([]);
  });

  it('a tray that cannot send an action to the icon leaves one line', async () => {
    sendAction.mockImplementation(() => {
      throw new Error('icon gone');
    });
    const lines: string[] = [];
    const tray = new TrayManager({ port: 1, onQuit: () => {}, log: (l) => lines.push(l) });
    await tray.start();
    lines.length = 0;
    tray.setStatus('error', 'x');
    tray.setStatus('error', 'x');
    expect(lines.filter((l) => /icon gone/.test(l))).toHaveLength(2);
    tray.stop();
  });
});
