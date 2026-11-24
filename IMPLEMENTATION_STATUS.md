# Architecture implementation handoff

E02 branch completion, November 24, 2026: `8981a63` on `codex/e02-image-tiles` implements image pyramid jobs and viewport tile rendering. E02 is Complete in `WORK_BOARD.md` after verification and final acceptance review. The evidence below belongs to this branch; main integration remains separate.

Integration verified November 9, 2026: `main` includes A02A, A04 and B02, with their completion records reconciled in `WORK_BOARD.md`. `npm run check` passes TypeScript and 34 tests; Windows packaging and the packaged desktop smoke test pass. Offline snapshot/catalog verification and all six snapshot audit tests pass. The work board has 52 unique task rows, valid statuses/dependencies and no cycles. A02B remains open.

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

## E02 — image pyramids, texture ownership and viewport rendering

The asset utility process now runs serial bounded-queue image jobs with hash verification, JPEG/PNG/WebP/TIFF preflight, EXIF normalization, resource allowances, a small preview, staged 256-pixel PNG pyramids, structured recoverable errors and cooperative cancellation. Successful results publish under unique disposable derived directories; originals and retained asset references are unchanged. The host worker client forwards cancellation, retains image-job error codes and waits for image completion without abandoning jobs at the generic IPC timeout.

The map adapter selects/culls tiles for camera zoom and device pixel ratio, keeps a low-resolution overview beneath loading detail, bounds texture ownership with LRU eviction, limits concurrent loads, and destroys stale/evicted/disposed textures and bitmaps. Pan/zoom, container/display-scale changes and restored WebGL contexts invalidate an otherwise idle renderer. The packaged development scene displays actual worker-generated tiles through a protocol restricted to the synthetic public fixture.

Verification: TypeScript and all 53 source tests pass, including 11 E02 tests; Windows packaging and the expanded packaged smoke test pass. Cases include an 8,192 × 4,096 original producing 512 full-resolution tiles with an explicit 512 MiB engineering allowance, lower-resource rejection, supported formats, edge/overview/preview output, exact original preservation/rebuilds, cancellation and cleanup, queue limits, culling/DPI selection, bounded cache/in-flight work and stale completion disposal. The packaged test covers native utility-process cancellation/retry, tile fetch/decode/WebGL display, emulated 1×/2× display scale, physical canvas resolution, cache accounting, invalid tile rejection, public privacy and player reopen. The player screenshot was visually inspected.

Detailed API, cancellation boundary, memory-accounting limits, supported formats and downstream responsibilities: [E02 consumer contract](docs/contracts/E02.md). Real world/role/scene asset grants and fog-composited pixels remain E01/E07; product import/editor workflows remain later tasks. G03 still owns physical mixed-monitor, representative hardware, total process/GPU memory and frame-time certification. No dependency versions or persistence schemas changed.
