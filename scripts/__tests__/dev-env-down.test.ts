// Issue #442: --down on Windows (Git Bash) stopped nothing because `ps -o` failed and the empty answer meant "not ours".
// Part 1 decides pid ownership with injected sources; part 2 runs a real up and --down and asserts the ports are free
// (this file is also run by the windows-latest CI job).
import { execFile, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs helper without types
import { cmdlineOf, imageOf, isOurs } from '../lib/dev-env-pids.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const SCRIPT = path.join(ROOT, 'scripts/dev-env.mjs')
const FIXTURE_DOCS = path.join(HERE, 'fixtures/protocol-docs')
const STATE = '/tmp/state-x'

const noProcfs = { readProc: () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }) }, procfsPresent: () => false }
const failingPs = () => { throw Object.assign(new Error('ps: unknown option -- o'), { status: 1 }) }

describe('pid ownership', () => {
  it('a failing ps is unknown (null), not "no such process"', () => {
    expect(cmdlineOf(42, { ...noProcfs, ps: failingPs })).toBeNull()
  })

  it('a missing ps is unknown', () => {
    const ps = () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }) }
    expect(cmdlineOf(42, { ...noProcfs, ps })).toBeNull()
  })

  it('an empty ps answer is unknown', () => {
    expect(cmdlineOf(42, { ...noProcfs, ps: () => '\n' })).toBeNull()
  })

  it('a live pid whose command line cannot be read is ours', () => {
    expect(isOurs(42, STATE, { ...noProcfs, ps: failingPs, alive: () => true })).toBe(true)
  })

  it('a dead pid is not ours', () => {
    expect(isOurs(42, STATE, { ...noProcfs, ps: failingPs, alive: () => false })).toBe(false)
  })

  it('a readable command line decides', () => {
    const io = (cmd: string) => ({ ...noProcfs, ps: () => cmd, alive: () => true })
    expect(isOurs(42, STATE, io(`node player.js --xml-out ${STATE}/replay.xml`))).toBe(true)
    expect(isOurs(42, STATE, io('sleep 300'))).toBe(false)
  })

  it('procfs: a vanished pid is not ours', () => {
    const io = {
      readProc: () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }) },
      procfsPresent: () => true, ps: failingPs, alive: () => true,
    }
    expect(isOurs(42, STATE, io)).toBe(false)
  })
})

describe('pid ownership on win32 without a command line (tasklist image)', () => {
  const win = (tasklist: () => string, warn: (m: string) => void = () => {}) =>
    ({ ...noProcfs, ps: failingPs, alive: () => true, platform: 'win32', tasklist, warn })

  it('imageOf reads the first CSV field, none for no row, null for a failure', () => {
    expect(imageOf(42, { tasklist: () => '"node.exe","42","Console","1","50,000 K"\r\n' })).toBe('node.exe')
    expect(imageOf(42, { tasklist: () => 'INFO: No tasks are running which match the specified criteria.\r\n' })).toBe('')
    expect(imageOf(42, { tasklist: () => { throw new Error('x') } })).toBeNull()
  })

  it('node.exe is ours', () => {
    expect(isOurs(42, STATE, win(() => '"node.exe","42","Console","1","50,000 K"'))).toBe(true)
  })

  it('another image is not ours, and it is said', () => {
    const said: string[] = []
    expect(isOurs(42, STATE, win(() => '"chrome.exe","42","Console","1","50,000 K"', (m) => said.push(m)))).toBe(false)
    expect(said.join(' ')).toContain('chrome.exe')
  })

  it('no row is dead', () => {
    expect(isOurs(42, STATE, win(() => 'INFO: No tasks are running which match the specified criteria.'))).toBe(false)
  })

  it('a failing tasklist is unknown: trusted', () => {
    expect(isOurs(42, STATE, win(() => { throw new Error('x') }))).toBe(true)
  })

  it('off win32 tasklist is not asked', () => {
    const io = { ...win(() => { throw new Error('asked') }), platform: 'linux' }
    expect(isOurs(42, STATE, io)).toBe(true)
  })
})

const tmpDirs: string[] = []
const stateDirs: string[] = []
const tmp = (p: string) => { const d = mkdtempSync(path.join(tmpdir(), p)); tmpDirs.push(d); return d }
const env = () => { const e = { ...process.env }; delete e.C123_PROTOCOL_DOCS; return e }
function run(args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], { cwd: ROOT, env: env(), timeout: 90_000 }, (err, _o, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stderr })
    })
  })
}
const portOpen = (port: number) => new Promise<boolean>((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' })
  s.once('connect', () => { s.destroy(); resolve(true) })
  s.once('error', () => resolve(false))
})
const alive = (pid: number) => {
  try { // a zombie still answers signal 0
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    if (stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z') return false
  } catch { /* no procfs */ }
  try { process.kill(pid, 0); return true } catch (e: any) { return e.code === 'EPERM' }
}

afterEach(async () => {
  for (const s of stateDirs.splice(0)) await run(['--down', '--state-dir', s])
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('dev-env up and --down (real processes)', () => {
  it('--down stops what up started, frees the ports and removes state.json', async () => {
    const docs = path.join(tmp('devenv-down-docs-'), 'docs')
    cpSync(FIXTURE_DOCS, docs, { recursive: true })
    const state = path.join(tmp('devenv-down-state-'), 'state')
    stateDirs.push(state)
    const u = await run(['--recording', 'rec-1', '--protocol-docs', docs, '--state-dir', state])
    expect(u.code, u.stderr).toBe(0)
    const st = JSON.parse(readFileSync(path.join(state, 'state.json'), 'utf8'))
    const ports = [st.player.tcpPort, st.player.controlPort, st.server.port]
    for (const p of ports) expect(await portOpen(p)).toBe(true)

    const d = await run(['--down', '--state-dir', state])
    expect(d.code, d.stderr).toBe(0)
    expect(alive(st.player.pid)).toBe(false)
    expect(alive(st.server.pid)).toBe(false)
    for (const p of ports) expect(await portOpen(p)).toBe(false)
    expect(existsSync(path.join(state, 'state.json'))).toBe(false)
  }, 90_000)
})

describe.skipIf(process.platform === 'win32')('--down with a pid that stays alive', () => {
  it('fails, does not print "stopped" and keeps state.json', async () => {
    const state = path.join(tmp('devenv-live-'), 'state')
    mkdirSync(state, { recursive: true })
    // alive, and its command line holds the state dir, so --down takes it for its own
    const live = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', state], { stdio: 'ignore' })
    try {
      writeFileSync(path.join(state, 'state.json'), JSON.stringify({
        recording: 'rec-1', speed: 1, xmlPath: path.join(state, 'replay.xml'), startedAt: new Date().toISOString(),
        player: { pid: live.pid, tcpPort: 1, controlPort: 2 }, server: { pid: 999999, port: 3 },
      }))
      const noKill = path.join(HERE, 'fixtures/no-kill.cjs')
      const r = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [SCRIPT, '--down', '--state-dir', state], {
          cwd: ROOT, env: { ...env(), NODE_OPTIONS: `--require ${noKill}` }, timeout: 60_000,
        }, (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }))
      })
      expect(r.code).not.toBe(0)
      expect(r.stdout).not.toContain('dev-env: stopped')
      expect(r.stderr).toContain('state.json kept')
      expect(existsSync(path.join(state, 'state.json'))).toBe(true)
    } finally {
      live.kill('SIGKILL')
    }
  }, 90_000)
})
