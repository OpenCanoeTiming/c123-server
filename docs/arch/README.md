# Design and contract of the 2.x line

This folder is the design of the c123 line and the normative contract that its parts keep. It
belongs to these versions, which work together:

| Part | Version |
|---|---|
| `c123-server` | 2.x |
| `c123-scoreboard` | 4.x |
| `c123-penalty-check` | 2.x |
| `c123-live-mini` | 1.x |

The earlier line (server 0.12.x, scoreboard up to 3.5.x, penalty-check up to 1.6.0, live-mini up to
0.13.0) is not described here. Its releases are the tags of each repository; the branch `legacy/2026`
is where its fixes go.

## What is normative

| Document | Role |
|---|---|
| `CONTRACTS.md` | The contract: domain entities, the observation envelope, merge invariants, ranking, the derivability ledger, the on-site contract (§7) and the live-ingest contract (§8) |
| `schemas/` | JSON Schema of the observation envelope, the error response and a fixture's admission block. The `@opencanoetiming/c123-contract` package is built from it |
| `RULINGS.md` | The maintainer's rulings on the contract, one row each, with the sections that apply them |
| `DERIVATIONS.md` | For every value `CONTRACTS.md` asserts: the upstream source field, the transformation, the conditions and the resulting envelope. §9 lists every upstream field deliberately not modelled; §10 lists the cases left to a default and the questions answered or still open |

## What explains the contract

| Document | Role |
|---|---|
| `CLIENT-OBLIGATIONS.md` | A checklist derived from the contract: what each part other than the server must do, each line citing the section it comes from. Where it differs from `CONTRACTS.md`, the contract holds |
| `ARCHITECTURE.md` | The domain model, the deployable boundaries, the data flow, the principles, and nine scenario walkthroughs (A–I) |
| `DECISIONS/` | Seventeen ADRs, `ADR-001` to `ADR-017`, each with the alternatives considered and what the choice costs. `ADR-004` and `ADR-008` are superseded by `ADR-011` and `ADR-012`; their original text is kept |
| `TEST-ARCHITECTURE.md` | The four test tiers, the fixture format and the clock-control requirement |
| `CONFORMANCE-VECTORS.md` and `vectors/tier1-conformance.json` | The tier-1 conformance vectors: format, coverage map, and what could not be written |

## Historical inputs

The files in `inputs/` are the working material the design started from, written in 2026-09. Each says in its first line that it is
historical. They are kept as the reasons behind the design.

| File | Content |
|---|---|
| `inputs/BRIEF.md` | The assignment: mission, method, the questions the design had to answer, the scenarios it had to survive |
| `inputs/EVIDENCE.md` | Fourteen documented symptoms in the legacy code, with file and line references |
| `inputs/DOMAIN-FACTS.md` | What Canoe123 is as a data source, as known in 2026-09: unequal interfaces, cadences, known data loss |
| `inputs/CURRENT-STATE.md` | Map of what the four components did in the legacy line |
| `inputs/CONSTRAINTS.md` | What was fixed, what was open, operating reality |

## Where to start

The contract is long. Nobody should read this folder front to back. Depending on what you are here
for:

| You are | Read, in order |
|---|---|
| **Integrating a client or a feed** | `CONTRACTS.md` §7 (on-site) or §8 (live ingest) → `CLIENT-OBLIGATIONS.md` → `schemas/` |
| **Judging whether the design is right** | `inputs/EVIDENCE.md` (the symptoms it answers) → `ARCHITECTURE.md` → `CONTRACTS.md` §1–§4 |
| **Checking where a value comes from** | `DERIVATIONS.md` → `vectors/tier1-conformance.json` |
| **Looking for a specific decision** | `RULINGS.md`, then `DECISIONS/` |
| **Working on the tests** | `TEST-ARCHITECTURE.md`, then `CONFORMANCE-VECTORS.md` |
| **Short on time** | `ARCHITECTURE.md`, then `CONTRACTS.md` §1.2 (the observation envelope) and §4 (the merge invariants). Those two sections are the design; everything else follows from them |

## How the design came about

An independent review, an adversarial pass under an evidence standard, a wire-precision pass and a
derivation pass came first. The consolidated revision (`DECISIONS/ADR-011` to `ADR-014`) then
absorbed a reverse pass over every field Canoe123 emits, a finish-to-result latency measurement and
the maintainer's answers to eight operational questions. Its outcomes: CIS is no longer consumed,
standings relay Canoe123's own order, re-runs are run generations, and `Category` is renamed `Class`
with age categories first-class. Later rounds made retraction first-class (`ADR-015`), added durable
workflow state (`ADR-016`) and applied the spike run against recordings (`ADR-017`). The full
record of the rounds is in git under the tag `contract-archive-2026-11`.

## Open questions, collected

Each question sits in the document where it arose; this table lists the places.

| Question | Where |
|---|---|
| Cases left to a default, and the technical questions still open, each with what would reopen it | `DERIVATIONS.md` §10 |
| Every upstream field deliberately not modelled, and why | `DERIVATIONS.md` §9 |
| What the tier-1 vectors deliberately do not cover | `CONFORMANCE-VECTORS.md` §3 |
| What is deliberately not tested at all | `TEST-ARCHITECTURE.md` §8 |
| What could not be derived from the upstream sources | `DERIVATIONS.md` §7 |

## Ground rules

- **Provenance of upstream behaviour stays in the private `c123-protocol-docs` repository.** This
  folder documents behaviour, not how it was established.
- **Canoe123's results are the truth; the printed results come from there** (maintainer,
  2026-11-12). Where the contract assembles or numbers what a result list prints — a rank, an
  order, which entries a list shows — it follows what Canoe123 prints, and a difference from
  Canoe123 is a defect of the assembly, never a choice of ours (`CONTRACTS.md` §5).
- **The bib is the key of a run's data; the competitor's identity under a bib may change**
  (maintainer, 2026-11-12). Times, penalties and the fact that penalties were checked are
  recorded against the bib, as they are collected on the course. An Attempt is `phaseId:bib`; who
  raced under the bib is its `entry` pointer, and a different competitor later under a bib that
  stays in the race is a re-pointed `entry`, never an error and never a new Attempt (`CONTRACTS.md`
  §2.6, §2.10, §4 INV-4, INV-7; a swap through an intermediate bib removes and recreates the
  Attempt, `DECISIONS/ADR-015` Revision 7 rule 3).
- **`CLIENT-OBLIGATIONS.md` changes in the same PR as the sections it cites.** It is derived, so the
  cited sections win. `scripts/check-obligations.js` runs in CI (`.github/workflows/docs-arch.yml`)
  and fails in two cases: a citation no longer resolves, or a cited section or ADR changed while the
  checklist did not. Label the PR `obligations-unchanged` when the change affects no obligation.
- **The normative documents state each rule as it stands; a maintainer ruling is one row in
  `RULINGS.md`.** A clause that applies a ruling names its row, and a rule that took several
  rulings is restated as one rule with its examples, never as layered amendments. The ruling
  history of the contract rounds is in git under the tag `contract-archive-2026-11`.
- **A core/checker disagreement that moves no client obligation gets one row in
  `DERIVATIONS.md` §10, and only when a recording or a known operator action shows the case**;
  the core and the gate-2 checker follow the row. A case nobody recorded gets no rule: it is
  recovered by re-baseline, restart or reload. A round is kept for a disagreement that moves what
  a client must do.
- **There is no OpenAPI specification.** If one is ever written it must *replace* the
  `CONTRACTS.md` §7 and §8 tables as the normative source rather than sit alongside them: two
  sources of truth for one set of shapes is what this design avoids.
