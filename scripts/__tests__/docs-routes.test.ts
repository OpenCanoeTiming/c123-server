/**
 * The operator-facing documents (and the runbook, in both languages) describe the new line. A route a document names must be registered by the on-site process
 * (asked of the running app: an unregistered route gets Express's own "Cannot METHOD /path" page, a registered one answers in JSON),
 * and no document names a deleted path: a `src/`, `scripts/`, `docs/`, `installer/` path that does not exist, or a deleted module.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { boot, disposeAll } from '../../src/onsite/__tests__/onsite-harness.js'

afterEach(disposeAll)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DOCS = ['README.md', 'docs/DEPLOYMENT.md', 'docs/REST-API.md', 'docs/CLIENT-CONFIG.md', 'docs/XML-FORMAT.md', 'docs/RUNBOOK.md', 'docs/RUNBOOK.cs.md']
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const LATER: string[] = []
const DELETED = /\b(FileWatcher|XmlFileSource|ws-capture2?|UnifiedServer|AdminServer|LiveClient|ChecksStore|AppSettings)\b/

interface Mention {
  doc: string
  method?: string
  route: string
}

const read = (doc: string): string => readFileSync(path.join(ROOT, doc), 'utf8')

/** Routes the text names: `/api/...`, `/health`, `/ws`, `/ws/client`, with the method when one stands right before it. */
function mentions(doc: string): Mention[] {
  const out: Mention[] = []
  const re = /(?:\b(GET|POST|PUT|PATCH|DELETE)\s+(?:https?:\/\/[\w.:-]+)?|(?:^|[^\w./-])(?:https?:\/\/[\w.:-]+)?)(\/(?:api\/[\w\-/:.{}]*|health|ws(?:\/client)?)(?![\w/-]))/gm
  for (const m of read(doc).matchAll(re)) {
    const route = m[2]!.replace(/[.:]+$/, '')
    out.push({ doc, ...(m[1] !== undefined ? { method: m[1] } : {}), route })
  }
  return out
}
const concrete = (route: string): string => route.replace(/:[A-Za-z]+/g, 'x').replace(/\{[^}]*\}/g, 'x')

async function registered(port: number, route: string, method?: string): Promise<boolean> {
  if (route === '/ws' || route === '/ws/client') return upgrades(port, route)
  for (const mth of method !== undefined ? [method] : METHODS) {
    const res = await fetch(`http://127.0.0.1:${port}${concrete(route)}`, {
      method: mth,
      ...(mth === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    })
    const text = await res.text()
    if (!(res.status === 404 && text.includes(`Cannot ${mth} `))) return true
  }
  return false
}
const upgrades = (port: number, route: string): Promise<boolean> =>
  new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${route}`)
    ws.on('open', () => { ws.close(); resolve(true) })
    ws.on('error', () => resolve(false))
  })

describe('the documents against the on-site process', () => {
  it('every route a document names is registered by the running app', async () => {
    const env = await boot({ startAt: '2026-04-19T10:00:00.000Z' })
    const unknown: string[] = []
    const seen = new Set<string>()
    for (const doc of DOCS)
      for (const m of mentions(doc)) {
        const key = `${doc} ${m.method ?? '*'} ${m.route}`
        if (seen.has(key)) continue
        seen.add(key)
        if (!(await registered(env.h.port, m.route, m.method))) unknown.push(key)
      }
    expect(unknown).toEqual([])
  })

  it('no document names a path that does not exist, or a deleted module', () => {
    const bad: string[] = []
    for (const doc of DOCS) {
      const text = read(doc)
      for (const m of text.matchAll(/(?<![\w./-])((?:src|scripts|docs|installer|packages)\/[\w\-./]*[\w-])/g)) {
        const p = m[1]!
        if (p.includes('*') || LATER.includes(p)) continue
        if (!existsSync(path.join(ROOT, p))) bad.push(`${doc}: ${p}`)
      }
      const d = DELETED.exec(text)
      if (d !== null) bad.push(`${doc}: ${d[1]}`)
    }
    expect(bad).toEqual([])
  })
})

/** Every Markdown file in the repository, except the folders that describe the past and may name what was retired. */
function markdownFiles(dir = ''): string[] {
  const out: string[] = []
  for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name)
    if (e.isDirectory()) {
      if (['node_modules', '.git', 'archive', 'dist'].includes(e.name)) continue
      if (rel === 'docs/arch/inputs' || rel === 'docs/arch/DECISIONS') continue
      out.push(...markdownFiles(rel))
    } else if (e.name.endsWith('.md')) out.push(rel)
  }
  return out
}

describe('the retired client documents', () => {
  it('the document of the legacy WebSocket message set is gone: it described messages the server no longer sends', () => {
    expect(existsSync(path.join(ROOT, 'docs/C123-PROTOCOL.md'))).toBe(false)
  })

  it('no current document links it: a reader is sent to the contract instead', () => {
    const linking = markdownFiles().filter((doc) => /C123-PROTOCOL\.md/.test(read(doc)))
    expect(linking).toEqual([])
  })

  it('the two documents that told clients how to interpret the data are gone', () => {
    expect(existsSync(path.join(ROOT, 'docs/INTEGRATION.md'))).toBe(false)
    expect(existsSync(path.join(ROOT, 'docs/SCOREBOARD-REQUIREMENTS.md'))).toBe(false)
  })

  it('no current document links them: a reader is sent to the contract instead', () => {
    const linking = markdownFiles().filter((doc) => /INTEGRATION\.md|SCOREBOARD-REQUIREMENTS\.md/.test(read(doc)))
    expect(linking).toEqual([])
  })
})
