# Architecture implementation handoff

## E01 — private/public scenes and authority epochs

Implemented December 26, 2026 in `5acd0e6` on `codex/e01-scenes` and merged into main at the user’s request, based on integrated B04/B05/B07. Canonical scene queries use B04's consistent revision transaction and B05 session/encounter membership, placements and current entity HP. Separate strict builders retain private identities/HP only in the private scene; explicit public disclosure defaults to hidden, undisclosed visible names become `unknown`, and numeric HP is party-only. Player IPC also withholds private error messages/conflict rows. Authority-owned epochs invalidate old input on every replacement; resync returns the current detached filtered snapshot. Failed projections preserve the last good scene.

Changed paths: `packages/contracts/src/projections.ts`, `packages/engine/src/scenes.ts` and `index.ts`, desktop `engine-process.ts`/`ipc-boundary.ts`, six new `tests/integration/scenes.test.ts` cases, packaged smoke assertions, README, the E01 contract and status documents. A supporting one-line `packages/persistence/src/layout.ts` change increases the real Windows fixed-drive probe allowance from five to fifteen seconds after reproducible host PowerShell startup timeouts. Drive-type validation is retained. No dependencies, world/catalog schema versions (5/1), user data or main-checkout deletions changed.

TypeScript passes. The full 81-test run passed 79 cases, with two baseline storage tests reaching their explicit 30-second limits under load; both passed on their isolated sequential rerun. All six E01 cases passed in the full run. Exact verification: `node node_modules/vitest/vitest.mjs run --maxWorkers=2 --testTimeout=60000 --hookTimeout=60000 --reporter=dot`, then `node node_modules/vitest/vitest.mjs run tests/integration/assets.test.ts tests/integration/persistence.test.ts --maxWorkers=1 --testNamePattern='stores exact original bytes|registers and reopens' --reporter=dot`.

Windows packaging and `npm run test:e2e` pass (one packaged smoke case, 18.6 seconds). Assertions cover both scenes' shared identity, hidden/private data absence, `unknown` public labels, stale input, sender isolation and reopening. The initial package used a hidden temporary path and failed native sharp loading because the existing unpack glob left binaries archived. Rebuilding with `TEMP`/`TMP` at the plain path `C:/stuff/dnd/package-temp-e01` fixed native unpacking without build/dependency changes. Status: Complete and integrated into main at the user’s request.

See [E01 contract](docs/contracts/E01.md) for consumer APIs and downstream limits. E07 owns real visibility/exploration and safe assets; D04/E08 own Start and durable player-window lifecycle; G01 owns historical scene sources. The desktop remains an explicit development fixture and does not open real campaign gameplay. The E01 merge preserves the existing deletions and local S02 work separately from the published implementation.

B06 integration — December 26, 2026: B06 `d6678f1` is integrated with C05 and B04/B05/B07. World/catalog schemas remain 5/1. B08 and F01 are prerequisite-ready. Unpublished S02/S03 files and planning changes, existing main-checkout deletions and independently owned E01/E02 work are preserved.

## B06 — action groups, undo/redo and completion

Session commands record atomic or explicitly phased whole-action groups. Storage combines linked consequences and appends exact reversal/reapplication transactions, preserving recorded outcomes, links, assets and fresh monotonic record versions. A durable journal-derived cursor supports ordered undo/redo, future invalidation, a 100-group reversal horizon and restart recovery. External revision provenance, current snapshots and newer incoming references block conflicting reversals. Session inclusion remains a reservation boundary. Completion seals the immutable action history, freezes every field and releases reservations without advancing clocks or changing canonical gameplay state. Open actions must finish before completion.

The [B06 consumer contract](docs/contracts/B06.md) documents installation, command shapes, phase/record limits, dependency declarations and downstream boundaries. The desktop remains its existing fixture; C02 backup admission, D04 Start, F01/F02 rules, B08 recovery orchestration and G01 replay remain separate work. B07 checkpoints retain exact historical prefixes with no database migration.

Validation: TypeScript passes and all 88 tests pass, including thirteen B06 integration cases. The full suite ran outside the sandbox for the existing Windows junction-protection test, serially with a local untracked NODE_OPTIONS preload extending the real PowerShell drive probe from 5 to 30 seconds (also inherited by child processes). No tests were skipped or storage checks mocked, and no timeout/dependency changes are shipped. Ordinary runs encountered existing Windows startup timeouts; the sandbox run passed 87 tests and lacked junction-creation privileges for the remaining asset case. A transient shared Pixi declaration removal during concurrent installation resolved before the final typecheck. No packaging or playable UI claim is made.

C05 main integration, December 26, 2026 (UTC): **Complete and integrated from `codex/c05-workspace` (`2f18706`) at the user’s request.** The desktop now has a private chooser, explicit world/campaign creation with SRD defaults and optional retained covers, Home, world/campaign switching and durable per-campaign tabs/focus. Missing paths offer Locate/Remove from Recents without deleting files. Navigation preserves exact B05 reservation/clock/history state. Public freeze notifications suppress selection without replacing the held canvas; authority independently rejects frozen input. World/catalog schemas remain 5/1; local workspace preferences use separate schema 1. See [C05 contract](docs/contracts/C05.md).

C05 validation: TypeScript and **83 tests** pass, including eight C05 integration cases; Windows package and the extended packaged two-window/privacy smoke test pass. Sharp/SQLite native binaries are explicitly unpacked. Hidden worktree packaging uses a normal TEMP/TMP directory because the native-unpack glob skips hidden staging paths. The main integration preserves existing deletions and unpublished S02 changes locally and excludes them from publication. C07 becomes ready on the integrated base; C06 remains blocked by C02/C04. Dedicated tools, backup-gated sessions, archive recovery and production public-scene publication remain their downstream tasks.

Integration updated December 24, 2026: `main` combines completed B05 (`ce71829`) with B04 and B07 (`192b8df`). TypeScript and the combined 75-test suite pass, including eleven B05 cases and a reservation/clock checkpoint-and-reopen regression. World/catalog schemas are 5/1. Current prerequisite-ready unclaimed work is B06, S02, C05 and E01; E02 remains on its separate branch. Main-checkout local deletions are preserved and excluded from publication.

## B05 — canonical identities, sessions, clocks and reservations

Completed December 24, 2026 on `codex/b05-sessions`, based on completed B04 (`d808a32`). Strict canonical documents, trusted lifecycle handlers and transactional final-graph guards enforce immediate party reservations, committed shared-record inclusion, owning-session edits, completed-session immutability and one current placement per canonical creature. Present-state Resume/Continue preserves canonical HP/inventory/effects. Manager inspection reports read-only ownership. Campaign clocks advance independently through explicit commands; shared-effect handoffs preserve duration and record required turn-trigger rulings, including an explicit choice to retain existing context before a new encounter exists.

`npm run check` passes TypeScript and 75 tests, including eleven B05 integration cases. Windows packaging and the final packaged two-window/native/privacy smoke test pass. The final suite ran independently after an existing asset test timed out during concurrent packaging. Packaging used a normal temporary directory, as required by the existing native-unpack glob behavior; no packaging/dependency changes were made. Main checkout's pre-existing package-file deletions remain untouched. B05 is integrated with B07 on main.

[B05 consumer contract](docs/contracts/B05.md) documents APIs and downstream requirements. World/catalog database schema versions are 5/1. Production session creation still requires a trusted C02 successful-backup admission; the desktop remains its existing fixture. B06 supplies completion/history seals and undo/redo, D02/D04 own full layout/transfer/Start integration, B07 provides editor/draft versions and checkpoints, and F02 owns full effects/turn resolution. Other downstream tasks remain incomplete.

Updated November 6, 2026. The user authorized implementation in the architecture chat. Planning-only wording in older documents records prior scope; unresolved product decisions remain unresolved.

## A03 — desktop architecture and compatibility

Implemented a strict TypeScript/npm workspace with Electron Forge/Vite, React, role-specific sandboxed preloads, engine and asset utility processes, runtime schemas, serialized engine operations, allowlisted public projections, and a PixiJS WebGL scene fixture. All dependencies are exact-pinned in `package.json` and `package-lock.json`.

The native compatibility probes create a synthetic SQLite database, verify a consistent backup and integrity check, and generate sharp/libvips Deep Zoom tiles. No real world storage schema or gameplay mutation is implemented. Public scene identity includes world instance, scene epoch, revision and context. Hidden entities and enemy numeric HP are omitted from public payloads.

Verification: `npm run check` passes TypeScript and five tests covering public-data omission, stale/foreign/frozen selection rejection, strict payload schemas, queue ordering/failure recovery and dependency boundaries. `npm run package` succeeds. `npm run test:e2e` passes against the Windows x64 executable: two separate renderer processes, SQLite 3.53.4 consistent backup/integrity check, sharp tile generation, WebGL canvas, hidden-data omission, stale-selection rejection, unregistered-sender rejection, and complete player-window close/reopen/render. Expected rejected IPC calls appear in test output. Both window screenshots were visually inspected in the light appearance on this machine.

Packaged compatibility fixes: preserve external native dependencies through Vite's packaging filter, unpack sharp's adjacent libvips DLLs alongside its native binary, and load Pixi's CSP adapter (which replaces eval-based functions). Electron sandbox/context isolation and the script CSP remain enabled. Exact dependency pins and the lockfile capture the tested build. Mixed-monitor/DPI, 4K, fault-injection and clean-machine installer checks remain later release gates; this smoke test does not certify them.

## Scope and next gates

- A01 is now Complete through subsequent user decisions in the product-contract chat: session/reservation, clock/transfer and recovery boundaries are recorded in WORLDS_AND_SESSIONS.md and DATA_AND_RECOVERY.md. They were specified after A03, not implemented by its scaffold.
- A05 is Complete. UI_EDITOR_CONTRACT.md records the approved visual baseline, functional editor requirements and whole-gold valuation rules. The saved mock and portable preview checks are under docs/design. Product editor and persistence work remain implementation tasks.
- B01 is integrated and defines strict domain and IPC envelopes, role and sender validation, world binding and record-version conflicts.
- B02 and B03 are integrated. The engine opens the catalog at startup and the shell still displays the development scene. Immutable originals and versioned asset references are available; B04 and E02 are prerequisite-ready.
- A04 is integrated with continuous geometry feasibility, accuracy certificates and benchmark evidence in `docs/geometry/A04.md`. Production routing, fog persistence and renderer integration remain later tasks.
- A02A/A02B planning is integrated with the working SRD catalog, scope review and 870 acceptance cases across all 814 entries. Source corrections/normalization belong to S02 and executable mechanics coverage to F05. See `docs/content/CONTENT_COVERAGE.md`.
- SQLite probe backup is not the C01/C02 product backup/recovery gate. Fixture records are not production world entities or durable history.
- The Home shell is a development screen, not A05-approved application/editor design.
- S01's pinned SRD snapshot and audit are integrated. Application seed normalization and mechanics/editor implementation remain later tasks.

The computer crash interrupted initial runtime verification; source files survived, and the packaged compatibility milestone was subsequently completed. This handoff is included with the architecture foundation commit. See `WORK_BOARD.md` for task ownership and dependencies.

## B01 — domain and IPC contracts

Completed October 27, 2026 in the isolated worktree `C:/Users/adafo/.codex/worktrees/b01-domain-ipc/dnd`, branch `codex/b01-domain-ipc-contracts`. Runtime schemas now define protocol-versioned, role-scoped requests and structured results/errors, world-qualified record identities, safe revisions, explicit expected record versions, approved session states, reservation/placement DTOs and bounded non-executable formula terms. The host checks registered sender/main-frame identity before dispatch, the engine validates current world binding within its serialized queue, and preloads expose only typed capabilities. Unknown operations/fields and wrong world/role/schema input cannot reach handlers. Durable result types are distinct from transient acknowledgements, with response correlation and world/command binding checked.

Verification: `npm run check` passes TypeScript and 12 tests. `npm run package` and `npm run test:e2e` pass against the worktree's packaged Windows application. The expanded smoke test covers current/foreign world queries, unavailable lifecycle handlers, malformed request rejection, valid/stale scene selection, unregistered IPC sender rejection, public privacy, native probes, WebGL and player-window reopening. Electron launch and worktree-local test cache access required running checks outside the sandbox. Dependencies were copied locally for worktree isolation; package manifests and lockfile are unchanged.

Consumer contract and exact scope: [docs/contracts/B01.md](docs/contracts/B01.md). Session create/complete envelopes intentionally return `UNSUPPORTED_OPERATION`; B02 owns repositories/migrations and B04–B06 own transactions, idempotency, lifecycle/reservations/history and enforcement of all approved gameplay policies. Version-conflict helpers are tested contracts for those future handlers, not evidence of durable command execution. B02 becomes prerequisite-ready when this branch is integrated.

## B02 — world and catalog storage

Commit `5257b25` adds the application catalog, one SQLite writer per world, a versioned world identity manifest, transactional migrations and local storage diagnostics in the storyteller window. The repositories validate database identity, schema versions and foreign keys before returning a writer.

`npm run check` passed TypeScript and 16 tests, including two isolated worlds with matching internal record IDs, writer contention and abrupt process exit during migration. `npm run package` and `npm run test:e2e` passed for the Windows x64 package. The smoke test verified catalog startup and storyteller-only diagnostics. [Storage contract](docs/contracts/B02.md)

## B03 — immutable originals and retained asset references

Completed November 9, 2026 in commit `20e99fd` on `codex/b03-assets` in an isolated checkout and integrated into main at the user's request. B03 is Complete on the board, with implementation, verification and final diff review finished. The main checkout's pre-existing package deletions are preserved as local changes, outside the committed implementation.

`packages/assets/src/originals.ts` streams exact bytes into flushed, same-directory staging files and publishes immutable SHA-256 originals before metadata registration. Duplicate imports verify and reuse existing bytes; corrupt/missing originals cannot receive new references. World schema 3 retains immutable per-record-version asset sets and writes them atomically with current records and links. Historical references survive subsequent versions, and derived tiles are independently disposable. No original/history pruning API is introduced.

Verification: `npm run check` passed TypeScript and all 42 tests, including eight B03 integration tests. Coverage includes pre/post-publication process exits, failed transaction rollback, historical references after reopen, world isolation, corrupt/missing files, duplicate/empty/multi-chunk originals, linked-directory rejection, disposable/rebuilt tiles and schema upgrades from B02. `npm run package` and `npm run test:e2e` both passed for the isolated Windows x64 package. Dependency versions are unchanged; persistence adds the local assets workspace dependency. [Consumer contract and scope](docs/contracts/B03.md)

B04 still owns durable command/version/revision-journal semantics, B07 owns historical document payloads, B08 owns orphan recovery and E02 owns image decoding/preflight and production tile jobs. B04/E02 are now prerequisite-ready. Product import UI and public asset transport are later work.


## B04 — atomic command foundation (November 9, 2026)

Branch `codex/b04-commands` implements schema-4 command outcomes, ordered world revisions, immutable before/after record history and atomic multi-record/link/asset updates. A storage-independent engine authority serializes commands/queries, installs trusted handlers and notifies only after commit. Retries retain the original durable result across restart; conflicts are durable terminal outcomes; command ID reuse with altered input is rejected. Revision-zero adoption preserves current legacy payloads/links/assets and then forbids direct record writes. Deletion retains history/assets and recreation advances record versions.

Consumer API, retry semantics, adoption limits and downstream boundaries: [B04 contract](docs/contracts/B04.md). Production session handlers remain uninstalled until B05/B06 implement the lifecycle/reservation/backup policies. The desktop fixture remains unchanged; this task does not claim playable session workflows, product replay/restore, editor checkpoints or production E01 scene projections.

Final verification, November 24, 2026: `npm run check` passes TypeScript and all 52 tests, including ten B04 cases; `npm run package` and `npm run test:e2e` pass. Native packaging requires a normal staging directory outside the hidden worktree/cache path so existing native-unpack globs match. No dependency or packaging-configuration changes were needed. B04 is Complete on `codex/b04-commands` in implementation commit `9c93d16`; main integration remains pending.

## B07 - durable editor/document/draft revisions and checkpoints

Completed December 24, 2026 in `192b8df` on `codex/b07-document-revisions`, based on completed B04 (`d808a32`) and approved A05. B04/B07 are now integrated into main at the user's request. The original main checkout and its pre-existing package deletions are preserved.

`packages/contracts/src/documents.ts` defines strict versioned raw draft/valid document envelopes and `editor.commit`. `packages/engine/src/documents.ts` supplies a trusted aggregate-validation/ownership handler: invalid input and unavailable links remain durable private drafts; valid application and its draft commit atomically. Selected links, original references, errors, timestamp/actor/source, changed fields and session ownership survive restart. Conflicts preserve existing documents/draft branches, retries use B04 outcomes, completed owners block both save modes, and restoring historical raw values creates a new revision after current validation.

World schema 5 adds immutable retained checkpoints through `packages/persistence/src/checkpoints.ts`. `editorHistory` combines draft and valid history newest first; `historicalState` reconstructs all recorded durable state at a selected acknowledged revision from a checkpoint plus only the applicable history prefix. Deletion/recreation, record format versions, links and old images are preserved. Checkpointing creates no edit revision and cannot capture mutable pre-journal bootstrap state. No history or original pruning is added.

Verification: `npm run check` passes TypeScript and all 64 tests, including twelve B07 cases. A checkpoint child exits after insertion before COMMIT; reopening/retry preserves acknowledged state. Existing B04 command crash tests, migration tests and B03 original-reference tests pass. `npm run package` and `npm run test:e2e` pass for the Windows x64 package, including two windows, native storage/image probes and privacy boundaries. Dependencies and package configuration are unchanged; native rebuilds use a worktree-local SQLite copy. [Consumer API, acceptance evidence and limits](docs/contracts/B07.md).

B07 supplies persistence primitives and explicitly synthetic validation fixtures. D01/D03/D05 implement concrete editor/setup/rich-text schemas and UI triggers; B05/B06 supply lifecycle/reservation policy integration, B08 handles operation recovery, C03 creates separate restored worlds/history prefixes, and G01 creates replay/public projections. The desktop remains the development fixture without installed production editor/session handlers. S02 is prerequisite-ready; B05 is already Active in its separate worktree and must reconcile the B07 schema-5 migration before integration. B08 still requires B06 and C05 still requires B05.

Final combined verification: TypeScript and all 90 tests pass; Windows packaging and the extended packaged two-window/native/privacy test pass (5.8 seconds). The expected denied-workspace-sender message is the negative authorization case.

B06/C05 integration verification (December 26, 2026): TypeScript and all 96 integration/geometry tests pass on the combined committed implementation, with the real C05 storage checks, no test preload and Windows junction privileges. No S02/S03 source or dependency changes are included in this publication; their local overlays are preserved separately. E01's own integration remains independent.

Final main reconciliation: E01 retains published B06 `4e30f66`/`d6678f1` and C05 `d29cf55`/`2f18706`. TypeScript and all **103 tests** in thirteen files pass on this combined base. B08, F01 and C07 remain prerequisite-ready; E01 is Complete. Existing S02/S03 overlays and eighteen tracked deletions are preserved outside publication.

The final E01/B06/C05 Windows package and packaged two-window/native/privacy smoke pass (13.0 seconds).
