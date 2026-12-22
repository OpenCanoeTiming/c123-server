/**
 * #559: what the server builds for a view, a message or an answer is a contract type. `Record<string, unknown>` and the `J` alias stay only
 * where a value is really not known yet, or outside what the server sends: each use in non-test `src/` is listed here with its reason, and a
 * use not listed, or a listed one that is gone, fails. Counted per file: each `Record<string, unknown>`, each `type J` and each
 * `import type { J }`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNTYPED = /Record<string, unknown>|\btype J\b|import type \{[^}]*\bJ\b[^}]*\}/g;

const ALLOWED: Record<string, { uses: number; reason: string }> = {
  'utils/json.ts': { uses: 2, reason: 'the J alias itself and its guard: a JSON object before anything is known of it' },
  // the ingest's own shapes: parsed upstream nodes and the rows a scope snapshot carries into the core, not a view, message or answer
  'ingest/common.ts': { uses: 1, reason: 'a parsed XML node' },
  'ingest/rows.ts': { uses: 3, reason: 'a scope snapshot row as the parser builds it' },
  'ingest/tcp.ts': { uses: 1, reason: 'the scope snapshot rows a TCP Results message builds' },
  'ingest/types.ts': { uses: 1, reason: 'the rows of a scope snapshot element' },
  'ingest/xml.ts': { uses: 5, reason: 'parsed XML members, the Event details value and the snapshot rows the parser builds' },
  'core/types.ts': { uses: 1, reason: '`Row`: a scope snapshot row as the ingest hands it to the core' },
  'core/workflow.ts': { uses: 3, reason: "the vectors' JSON at the conformance port: the given checks and flags, and their guard" },
  // parsed request bodies before validation, stored files before their check, and bodies outside the contract
  'onsite/validate.ts': { uses: 2, reason: 'a parsed request body before validation' },
  'onsite/clients.ts': { uses: 4, reason: 'the client registry (outside the contract): its stored file and parsed request bodies' },
  'onsite/writes-store.ts': { uses: 1, reason: 'the stored writes file before its check, and its records with the retained cell' },
  'onsite/units.ts': { uses: 1, reason: 'the stored write records (the retained cell beside the WriteRequest)' },
  'onsite/xml-source.ts': { uses: 1, reason: 'the admin page XML path info, outside the contract' },
  'onsite/step-log.ts': { uses: 3, reason: 'the step log digests any JSON value by sorted keys' },
  'supervisor/tray.ts': { uses: 2, reason: 'a parsed HTTP body of the on-site process before it is read' },
  // REST answers of the writes, the error envelope and the admin bodies (#559 follow-up), and the bridge's push bodies
  'onsite/app.ts': { uses: 1, reason: 'REST: write answers, the error envelope and the admin bodies (follow-up of #559)' },
  'onsite/rest.ts': { uses: 1, reason: 'REST: the write and flag answers (follow-up of #559)' },
  'onsite/http.ts': { uses: 1, reason: 'REST: the admin live setting body (follow-up of #559)' },
  'onsite/index.ts': { uses: 1, reason: "the handle's check and flag answers and the admin live setting (follow-up of #559)" },
  'bridge/delivery.ts': { uses: 1, reason: "the live push bodies merged by key, and the cold start's synthesised messages" },
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(p);
    return e.name.endsWith('.ts') && !/\.test(-d)?\.ts$/.test(e.name) ? [p] : [];
  });
}

describe('#559 untyped JSON in non-test src/ only where it is listed with a reason', () => {
  const found = new Map<string, number>();
  for (const file of sources(SRC)) {
    const uses = (readFileSync(file, 'utf8').match(UNTYPED) ?? []).length;
    if (uses > 0) found.set(path.relative(SRC, file).split(path.sep).join('/'), uses);
  }

  it('every use is listed, with its count', () => {
    const unlisted = [...found].filter(([file, uses]) => ALLOWED[file]?.uses !== uses);
    expect(unlisted, 'files whose Record<string, unknown> / J uses are not the listed ones').toEqual([]);
  });

  it('every listed file still has its uses', () => {
    expect(Object.keys(ALLOWED).filter((file) => !found.has(file))).toEqual([]);
  });
});
