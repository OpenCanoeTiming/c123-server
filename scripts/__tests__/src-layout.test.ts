/**
 * Guard of the source tree after the legacy server code was deleted (#466): `main` holds one server. `src/` has only the kept
 * top-level entries, and `src/sources` only the three kept modules (TCP source, UDP discovery, their types) besides their tests.
 * A new top-level entry or a legacy module coming back fails here.
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src')

const TOP = ['__tests__', 'adapters', 'admin-ui', 'bridge', 'cli.ts', 'core', 'ingest', 'onsite', 'sources', 'store', 'supervisor', 'tray', 'types', 'utils']
const SOURCES = ['TcpSource.ts', 'UdpDiscovery.ts', 'types.ts']

describe('src layout (#466)', () => {
  it('src/ has no top-level entry outside the kept list', () => {
    const extra = readdirSync(SRC).filter((e) => !TOP.includes(e))
    expect(extra).toEqual([])
  })

  it('src/sources has no file other than the three kept modules (and their tests)', () => {
    const extra = readdirSync(path.join(SRC, 'sources')).filter((e) => e !== '__tests__' && !SOURCES.includes(e))
    expect(extra).toEqual([])
  })
})
