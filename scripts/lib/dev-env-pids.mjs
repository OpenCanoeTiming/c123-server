// Pid ownership for scripts/dev-env.mjs. Sources are injectable so the decision can be tested without a platform.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

export const realIo = {
  readProc: (pid) => fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'),
  procfsPresent: () => fs.existsSync('/proc/self'),
  ps: (pid) => execFileSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  platform: process.platform,
  tasklist: (pid) => execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  warn: (msg) => console.error(`dev-env: ${msg}`),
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

/** Image name of a pid on Windows: '' = no such process, null = tasklist failed. */
export function imageOf(pid, io = realIo) {
  let out
  try {
    out = io.tasklist(pid)
  } catch {
    return null
  }
  const m = /^"([^"]*)"/m.exec(out)
  return m ? m[1] : ''
}

/** A pid read from disk is this env's process only if it is alive and its command line holds the state dir. */
export function isOurs(pid, stateDir, io = realIo) {
  if (!Number.isInteger(pid) || !io.alive(pid)) return false
  const cmd = cmdlineOf(pid, io)
  if (cmd === null) {
    // No command line (Windows without a usable ps): the image name still rules out a pid reused by a foreign process.
    if (io.platform === 'win32') {
      const image = imageOf(pid, io)
      if (image === '') return false
      if (image !== null && image.toLowerCase() !== 'node.exe') {
        io.warn?.(`pid ${pid} is ${image}, not this env's node process; leaving it alone`)
        return false
      }
    }
    return true // no way to tell: trust the pid from state.json
  }
  return cmd.includes(stateDir)
}
