// Pid ownership for scripts/dev-env.mjs. Sources are injectable so the decision can be tested without a platform.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

export const realIo = {
  readProc: (pid) => fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'),
  procfsPresent: () => fs.existsSync('/proc/self'),
  ps: (pid) => execFileSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  alive: (pid) => {
    try {
      process.kill(pid, 0)
    } catch (e) {
      return e.code === 'EPERM'
    }
    // A zombie (exited, not yet reaped) still answers signal 0; treat it as gone.
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      if (stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z') return false
    } catch { /* no procfs */ }
    return true
  },
}

/** Command line of a pid: /proc first, then ps. null = unknown (no source answered); '' = procfs says the pid is gone. */
export function cmdlineOf(pid, io = realIo) {
  try {
    return io.readProc(pid).replace(/\0/g, ' ')
  } catch (e) {
    if (io.procfsPresent()) return e.code === 'ENOENT' ? '' : null // procfs present, pid gone
  }
  try {
    const out = io.ps(pid)
    return out.trim() === '' ? null : out
  } catch {
    return null // ps missing or without -o (Git Bash): the caller already knows the pid is alive, so this is "unknown"
  }
}

/** A pid read from disk is this env's process only if it is alive and its command line holds the state dir. */
export function isOurs(pid, stateDir, io = realIo) {
  if (!Number.isInteger(pid) || !io.alive(pid)) return false
  const cmd = cmdlineOf(pid, io)
  if (cmd === null) return true // no way to tell: trust the pid from state.json
  return cmd.includes(stateDir)
}
