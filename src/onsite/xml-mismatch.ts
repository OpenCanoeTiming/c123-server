/**
 * #460 (#430, R-30, R-5): does the XML file the server reads belong to the event Canoe123 is running? The race ids of the schedule the TCP feed
 * sends are compared with those of the snapshot last read. Nothing is checked until both are known and an XML path is set. A difference must
 * last `GRACE_SECONDS` and is then checked again before it counts; while it stands it is re-checked every `RECHECK_SECONDS` and it ends when
 * the two agree. Operator-only: the state is served at `GET /api/admin/xml-mismatch`, never on `/ws`, and its start and end are one log line each.
 * It reads what the sources delivered and changes nothing that is served to clients; the server never acts on it.
 */
import type { Clock, IngestElement } from '../ingest/index.js';

export const GRACE_SECONDS = 10;
export const RECHECK_SECONDS = 5;

export type XmlMismatchState = {
  detected: boolean;
  detectedAt?: string;
  unmatchedRaceIds?: string[];
  message?: string;
};

export interface XmlMismatch {
  /** The races a TCP `Schedule` message named (the elements of one unit); other units are ignored. */
  tcp(elements: readonly IngestElement[]): void;
  /** The races a snapshot's `Schedule` table named; an empty table or another unit is ignored. */
  xml(elements: readonly IngestElement[]): void;
  state(): XmlMismatchState;
  stop(): void;
}

/** A TCP Schedule's races are the Phase fragments it emits (`format` is stated for every race of it, and by nothing else on that source). */
function tcpRaces(elements: readonly IngestElement[]): string[] | undefined {
  const ids = elements
    .filter((e) => e['source'] === 'tcp' && e['kind'] === 'fragment' && e['field'] === 'format')
    .map((e) => e['phaseId'] as string);
  return ids.length === 0 ? undefined : ids;
}
function xmlRaces(elements: readonly IngestElement[]): string[] | undefined {
  for (const e of elements) {
    const s = e['schedule'] as { source?: string; phaseIds?: string[] } | undefined;
    if (s !== undefined && s.source === 'xml' && Array.isArray(s.phaseIds) && s.phaseIds.length > 0) return s.phaseIds;
  }
  return undefined;
}

export function createXmlMismatch(o: {
  clock: Clock;
  xmlPath: () => string | undefined;
  toFile: (text: string) => void;
}): XmlMismatch {
  const { clock } = o;
  let tcpIds: Set<string> | undefined;
  let xmlIds: Set<string> | undefined;
  let current: XmlMismatchState = { detected: false };
  let grace: unknown;
  let graceArmed = false;
  let again: unknown;
  let againArmed = false;

  const unmatched = (): string[] | undefined => {
    if (tcpIds === undefined || xmlIds === undefined || o.xmlPath() === undefined) return undefined;
    const x = xmlIds;
    const t = tcpIds;
    const missing = [...t].filter((id) => !x.has(id));
    return missing.length === 0 && [...x].every((id) => t.has(id)) ? undefined : missing;
  };
  const disarmGrace = (): void => {
    if (graceArmed) clock.clearTimeout(grace);
    graceArmed = false;
  };
  const disarmAgain = (): void => {
    if (againArmed) clock.clearTimeout(again);
    againArmed = false;
  };
  const end = (): void => {
    disarmGrace();
    disarmAgain();
    if (!current.detected) return;
    current = { detected: false };
    o.toFile('xml mismatch ended');
  };
  const armAgain = (): void => {
    disarmAgain();
    againArmed = true;
    again = clock.setTimeout(() => {
      againArmed = false;
      check();
      if (current.detected) armAgain();
    }, RECHECK_SECONDS * 1000);
  };
  const confirm = (): void => {
    const missing = unmatched();
    if (missing === undefined) return;
    current = {
      detected: true,
      detectedAt: new Date(clock.now()).toISOString(),
      unmatchedRaceIds: missing,
      message: `XML file does not match C123 live data (${missing.length} unmatched races)`,
    };
    o.toFile(`xml mismatch started: ${current.message}`);
    armAgain();
  };
  function check(): void {
    const missing = unmatched();
    if (missing === undefined) {
      end();
      return;
    }
    if (current.detected) {
      current = {
        ...current,
        unmatchedRaceIds: missing,
        message: `XML file does not match C123 live data (${missing.length} unmatched races)`,
      };
      return;
    }
    if (graceArmed) return;
    graceArmed = true;
    grace = clock.setTimeout(() => {
      graceArmed = false;
      confirm();
    }, GRACE_SECONDS * 1000);
  }

  return {
    tcp(elements) {
      const ids = tcpRaces(elements);
      if (ids === undefined) return;
      tcpIds = new Set(ids);
      check();
    },
    xml(elements) {
      const ids = xmlRaces(elements);
      if (ids === undefined) return;
      xmlIds = new Set(ids);
      check();
    },
    state: () => ({ ...current }),
    stop() {
      disarmGrace();
      disarmAgain();
    },
  };
}
