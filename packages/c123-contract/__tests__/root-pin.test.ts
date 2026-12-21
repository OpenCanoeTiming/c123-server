// Issue #230. The root's dependency on the contract workspace must not name a version that goes stale.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from './paths.js'

const NAME = '@opencanoetiming/c123-contract'
const json = (f: string) => JSON.parse(readFileSync(join(ROOT, f), 'utf8')) as Record<string, any>

/** The root pins either `*` (every version satisfies) or an exact version; nothing else is used here. */
const satisfies = (spec: string, version: string) => spec === '*' || spec === version

describe('root dependency on the contract workspace (#230)', () => {
  const root = json('package.json')
  const spec: string | undefined = root.dependencies?.[NAME] ?? root.devDependencies?.[NAME]
  const version: string = json('packages/c123-contract/package.json').version

  test('the root spec is satisfied by the workspace version', () => {
    expect(spec, 'root declares the dependency').toBeDefined()
    expect(satisfies(spec!, version), `spec ${spec} vs workspace ${version}`).toBe(true)
  })

  test('the lock file names the workspace version', () => {
    const lock = json('package-lock.json')
    expect(lock.packages['packages/c123-contract'].version).toBe(version)
    const rootDeps = lock.packages[''].devDependencies ?? {}
    expect(satisfies(rootDeps[NAME], version)).toBe(true)
  })

  test('a contract release also bumps the lock entry of the workspace', () => {
    const cfg = json('release-please-config.json')
    const extra: any[] = cfg.packages['packages/c123-contract']['extra-files'] ?? []
    // a leading "/" makes the path relative to the repository root, not to the package
    const item = extra.find((e) => typeof e === 'object' && e.path === '/package-lock.json')
    expect(item, 'extra-files item for /package-lock.json').toBeDefined()
    expect(item.type).toBe('json')
    expect(item.jsonpath).toBe("$.packages['packages/c123-contract'].version")
  })
})
