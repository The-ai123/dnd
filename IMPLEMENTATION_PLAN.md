# Sequential implementation plan

Status: implementation authorized by the user, starting with architecture. A03 is complete with packaged Windows compatibility evidence in IMPLEMENTATION_STATUS.md. Other tasks retain their dependencies and completion criteria; fixture code does not satisfy production milestones. Read PLANNING_INDEX.md, ARCHITECTURE.md and current product specifications first.

**Execution authority:** [WORK_BOARD.md](WORK_BOARD.md) is the single source of task status, dependencies and owner claims. This document supplies deliverable/completion criteria; it must not maintain a second competing status list. [CONTENT_DATA_PLAN.md](CONTENT_DATA_PLAN.md) defines Open5e source acquisition/normalization. Phase letters are categories, not full-phase barriers: a task can start when its explicit dependencies and authorization gate are satisfied.

Each task below is a separate reviewable unit. Do not skip an unfinished dependency. Record changed files, design decisions, test evidence and unresolved issues in the handoff after each task. Do not call a partial rules subset the completed MVP.

## Phase A — specification and technical risk reduction

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| A01 | Resolve ARCHITECTURE.md section 14 product gaps; reconcile contradictory legacy review notes | None | One explicit state/ownership/behavior contract, with unresolved items clearly excluded from dependent work |
| A02 | Complete the SRD coverage plan through A02A and A02B | A02A, A02B | Both child deliverables integrated and their acceptance evidence recorded |
| A02A | Pin the working catalog and seed coverage/acceptance fixtures | A01, S01 | Reproducible 6,743-row inventory, 814-entry matrix, proposed availability/dependency policy, printed-heading reconciliation and 202 concrete cases linked to 209 entries; sufficient inputs for normalization and progression foundations |
| A02B | Finish SRD reconciliation and all entry-specific automation/progression acceptance | A02A, A05 | Resolve every category/variant and mixed-effect scope question, document missing definitions/correction requirements, and give every enabled feature/spell and selectable branch independent expected outcomes, handler requirements, progression/dependency and lifecycle/undo cases |
| A03 | Review stack and prove packaged Windows compatibility | User instruction to implement; architecture review | Minimal Electron/React app with two windows, packaged SQLite backup call, packaged sharp tile generation, Pixi WebGL initialization; versions/native ABI/build scripts pinned |
| A04 | Prove geometry feasibility against agreed cases/optimality tolerance | A01, A03 | Continuous-coordinate paths, weighted versus geometric optimization, footprint clearance, fog geometry, 0.1-ft precision and max-extent sparse memory evidence |
| A05 | Approve exact UI/editor schemas and validation/status behavior | A01, existing graphical decisions | Reviewed Home/manager/Play/inspector/editor layouts and a field contract; raw incomplete input separated from valid gameplay state |

A02 was split at the user's request on November 9, 2026. Both child planning deliverables are complete and integrated into main. A02A supplies the working catalog and seeded cases; A02B adds 870 consolidated cases across all 814 entries, the scope review, full-definition acceptance requirements and expanded source reconciliation. S02 and F04 consume A02A while retaining their other prerequisites. A02B carries the remaining full-catalog review and exhaustive expected outcomes, and is a prerequisite for F05. S03 retains its S02 dependency and full baseline validation requirements. Availability interpretations remain subject to A02B review.

A03/A04 are implementation-time spikes. A03 is complete; A04 still depends on A01. If a spike fails, revise its architecture decision before building dependent systems; do not silently swap libraries or weaken product guarantees.

## Dataset acquisition and normalization lane

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| S01 | Pin Open5e published 2024 JSON snapshot; audit license/provenance, category inventory and SRD 5.2.1 parity | None | Immutable source SHA/hash manifest; no scraping; actual counts/references; explicit patch-version corrections/gaps |
| S02 | Versioned Open5e adapter and validated internal content mapping | S01, A02A, A05, B01, B07 | Reproducible ID/provenance mapping, resolved dependencies, diagnostics, correction layer; mechanics not falsely marked complete |
| S03 | Deterministic offline bundle, attribution and regression fixtures | S02 | Offline seed bundle, hashes/inventory checks, all-category samples, no runtime API use; source update diff workflow |

S01 can be prepared alongside product/visual planning; acquisition is a separately claimed task, not work performed merely by adopting the source. Dataset adapter work can proceed alongside map/recovery/UI work once its schemas and dependencies are complete. F05 remains the separate executable-mechanics release gate.

## Phase B — authority and durable foundation

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| B01 | Define strict domain/IPC schemas and role-scoped command/query envelopes | A01, A03 | No renderer filesystem/SQL access; invalid sender/schema/world binding rejected |
| B02 | World/catalog folder contracts, schema migrations, single-writer repositories | B01 | Two sample worlds isolated; crash-safe schema upgrade; foreign keys/version checks and local-storage diagnostics |
| B03 | Immutable asset ingestion and reference tracking | B02 | Original hash storage, publish-before-reference invariant, historical references safe, derived files disposable |
| B04 | Atomic command execution, idempotency, record revisions and query projections | B02, B03 | Crash/duplicate-command tests prove current state and history agree, exactly one acknowledged outcome |
| B05 | World/campaign/entity/location/session identities, independent clocks, membership/reservations | B04 | Canonical shared records, one-party campaign, read-only reserved manager access and present-state continuation |
| B06 | Session action grouping, bounded conflict-aware undo/redo and completion seals | B05 | Multi-record action reversals, external-change conflict, redo invalidation and completed-history integrity |
| B07 | Durable editor/document/draft revisions and checkpoints | B04, A05 | Noncombat edits/assets/setup drafts reconstructable; incomplete form drafts do not corrupt valid values |
| B08 | Recovery of in-flight jobs/actions and per-world operation intents | B06, B07 | Restart cases distinguish committed phase, pending choice, unfinished import and orphan temporary files |

Keep gameplay modules minimal until this foundation passes. UI-local stores are not durable truth. Native SQLite rollback/WAL is not product history.

## Phase C — data safety and outer application

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| C01 | Consistent world backup and manifest verification | B03, B04, B08 | Snapshot revision/assets agree; missing disk/permissions fail without marking backup complete |
| C02 | Backup-gated New Session and Restore orchestration | C01, B05 | Failure blocks, Retry/Choose Folder works, retry creates no duplicate sessions/restores |
| C03 | Full-world export/import and historical restore into separate worlds | C01, B07, C02 | Original unchanged, internal links/assets/history preserved, target revision reconstructs all approved durable state |
| C04 | World Trash, restore, confirmed emptying, cross-volume recovery | C03 | No expiry/automatic pruning; only owned Trash targets deleted; backups travel with world; interruption recovery |
| C05 | Chooser, world/campaign creation/switching, Home, workspace tabs | B05, B07, A05 | Last tabs/focus restored; missing-path fallback; one tab per record and one Play; no game-time changes from navigation |
| C06 | World Manager, session controls/history lists, Settings/Data views | C02, C04, C05 | Approved seven manager sections and six settings sections; reserved-record Open Session; durable save/error UI |
| C07 | Global library and explicit versioned campaign-copy/update workflow | B03, B07, C05 | Update preview/dependencies, no retroactive generated-entity/encounter changes, offline archive independence |

## Phase D — content and encounter preparation

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| D01 | Images/items/entities/presets/variant/spell/option editors with seeded content | C07, S03, A05 | Autosave/version recovery, runtime validation, exact approved transforms; thumbnail/table/grid views and built-in dataset integration |
| D02 | Saved location/area templates and instance lifecycle | B05, B07, C07, A05 | Canonical location effects versus encounter/template data follow approved ownership; no hidden HP copies; not dependent on every unrelated editor being finished |
| D03 | Autosaved isolated map staging and player-camera preview | D02, B07 | Staged HP/enemies/terrain independent of live state across restart |
| D04 | Atomic Start/cancel, stale-base/capacity/reservation validation | D03, B06, C05 | Start commits together; failure holds old scene; Keep Draft/discard and previous-map resume work |
| D05 | Rich-text session notes, lightweight quests and world/location lore | D01, C06 | Tags, record links/images, editable quest statuses, historical reconstruction, no document code execution |
| D06 | Tiered loot tables, shop generation drafts/finalized stock | D01, B07 | Exact approved formula/shuffle/caps/stops, no auto-reroll, manual over-budget warning, persistent stock |

## Phase E — map and player presentation

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| E01 | Separate private/public projection builders and scene epochs | B04, B05 | Player payload/IPC snapshots contain no hidden entities/private stats; stale cross-world input rejected; initial fixtures precede final staging/lifecycle integration |
| E02 | Background image pyramid jobs, GPU cache, viewport rendering | A03, B03 | Large original remains off GPU; tiles visible at mixed DPI; bounded memory; cancellation/resource errors recover |
| E03 | Drawing/mechanical geometry editor, grid/scale, cameras | A04, E02, D02 | 5-foot scale/fractional positions, uniform grid density hiding, Alt detail, independent camera preview |
| E04 | Square tokens, stack cycling, health/status/selection/target markers | E01, E03, A05 | Approved thresholds/zero/dead behavior and simultaneous markers; no numeric overlays in low-detail mode |
| E05 | Hover/click/pinned inspectors and player HP panel | E04, D01 | Space/Q/Alt+Q/Shift+Q behavior, stable numbers, guards, one-way selection/hover, remembered safe bounds |
| E06 | Around routing/measurement/terrain, then Over/Through adapters | A04, E03, B06 | W waypoints/R modes, footprint clearance, route cost/distance distinction, speed warning only, collision overrides recorded |
| E07 | Wall/door/radius visibility and explored memory | E01, E03 | Shared party vision, dim exploration, unseen enemies absent, historical visibility revisions and safe public assets; can develop beside token styling |
| E08 | Frozen/staging/live/replay player-window lifecycle | E01, E07, D04 | Reopen safely, hold old map with label, cross-world pan/zoom-only snapshot, Start camera, Cancel and Close Play behavior |

Public filtering is designed in E01, not left until a final UI pass. Build only development fixtures before visibility filtering is usable; do not deliver a supposedly private two-monitor release with filtering deferred.

## Phase F — turn/rules engine and progression

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| F01 | Initiative/rounds/actions/resources/movement budgets | B05, B06, B01 | Manual rolls/order, ties, zero-HP membership control, warning-only action/resource use, explicit clocks; use movement contracts/fixtures until F06 integrates paths |
| F02 | Effects, modifiers, triggers, timers, defenses, concentration | A01, F01 | Approved origin-clock policy, trigger ordering, recurring saves/damage, undo and expiry cases |
| F03 | Persisted resolution stack and reaction/ruling prompts | B08, F02 | Restart while choosing, nested reaction choices, phase grouping and no reroll/duplicate spending |
| F04 | Guided creation/leveling and multiclass choice ledger | A02A, D01, F02 | Levels 1–20, supported score/HP methods, derived sheets, override preservation, deferred-feature acknowledgment |
| F05 | Complete enabled SRD feature/spell implementations in coverage slices | A02B, F03, F04, E07 | Per-entry fixtures, terrain/templates/targets, resources, saves/damage/conditions/progression; all enabled entries complete before MVP |
| F06 | Movement interruption integration and whole-action correction | F03, F05, E06 | Stop mid-path, keep traveled segment, resource/effect interactions; whole-group undo with conflict protection |

Progress through rules by dependency (damage/conditions before spells depending on them). Track exact matrix status; no unchecked “generic automation complete” milestone.

## Phase G — history, release and final handoff

| ID | Task | Depends on | Completion evidence |
| --- | --- | --- | --- |
| G01 | Session replay checkpoints/seeking and historical public views | B07, E08, F06 | Step/speed/seek; recorded outcomes and old content/assets; no live mutation |
| G02 | Full offline campaign/world rehearsal and fault injection | C04, C06, C07, D05, D06, E05, E08, F06, G01 | Long encounter, 100 entities, multiple campaigns/shared reservations, setup cancellation, export/restore/Trash, crashes and backup failures; explicit terminal dependencies replace vague all-functional wording |
| G03 | UI/accessibility/performance pass on agreed hardware | G02, A05 | Comfortable/Dense and light/dark; 1080p–4K/mixed DPI; no overlapping state markers; measured CPU/memory/latencies |
| G04 | Windows release package, attribution, migration and user recovery instructions | G02, G03 | Clean offline install/start; native modules/assets/content bundled; backup/restore documented; no cloud dependency |

## Completion reporting

October 27, 2026 — **A03 completed** following the user's instruction to implement, starting with architecture. See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for changed paths, pinned build choices, passing checks, packaged compatibility evidence and remaining limits. **A01 is now Complete:** approved contract and evidence in WORLDS_AND_SESSIONS.md, DATA_AND_RECOVERY.md and WORK_BOARD.md. At that point, A05 had an accepted visual baseline and was awaiting final functional approval. A04 and B01 are prerequisite-ready but unclaimed; S01 is still MVP acquisition work. Production implementation is not completed by these specifications. WORK_BOARD.md remains the status/ownership authority.

For each task append a concise implementation note when actually performed: status, commit/files, dependencies satisfied, behavioral evidence, tests/fixtures, known limits and next task. The final MVP is complete only when the product coverage checklist, full enabled SRD matrix, recovery cases and two-window workflows all pass. Build times/cost estimates are intentionally not invented before technical spikes and content enumeration.

November 6, 2026: **A05 is Complete.** See [UI_EDITOR_CONTRACT.md](UI_EDITOR_CONTRACT.md) for the approved editor, validation and workflow contract and [WORK_BOARD.md](WORK_BOARD.md) for the completion evidence and remaining prerequisites.


December 24, 2026: **B07 is Complete and integrated with its B04 prerequisite.** Implementation `192b8df` adds durable raw/validated editor revisions, trusted validation/ownership integration, retained draft links/images, editor history, immutable schema-5 checkpoints and exact historical reconstruction. TypeScript and all 64 tests pass, including twelve B07 cases and checkpoint process-exit recovery; Windows packaging and packaged smoke verification pass. See [B07 contract](docs/contracts/B07.md), [implementation status](IMPLEMENTATION_STATUS.md) and [current TODO board](WORK_BOARD.md). S02 is ready. B05 was subsequently completed and integrated as recorded below.

December 24, 2026: **B05 is Complete and integrated with B07.** Canonical identities, reservations, present-state session continuation, independent clocks and explicit shared-effect handoffs are implemented. Current TODO scheduling is maintained in WORK_BOARD.md; B06, S02, C05 and E01 are ready. See docs/contracts/B05.md for API and downstream limits.

December 26, 2026: **S02 is Complete locally.** The versioned Open5e adapter, closed runtime field contracts, retained original/provenance records, complete typed/generic/child dependency mapping, reviewed correction/addition layer, availability/valuation diagnostics and hash-bound parity-review gate are implemented. Verification passes isolated TypeScript, 93 integration/geometry tests, six snapshot tests, source/catalog audits, exact official-PDF excerpt comparison and deterministic normalization evidence. See [S02 contract](docs/contracts/S02.md) and [current board](WORK_BOARD.md). This completes the normalization/correction/diagnostic task, not full semantic parity: S03 must finish the documented review and completeness gate before shipping. F05 mechanics remain separate.

December 26, 2026: **B06 is Complete and integrated into main (`d6678f1`).** Atomic/phased whole-action history, bounded conflict-aware undo/redo and completion seals build on B04/B05/B07 without a migration. See [B06](docs/contracts/B06.md) and WORK_BOARD.md for validation and integration boundaries. B08 and F01 are now prerequisite-ready on main. Concurrent S02/E01 work and main's existing deletions remain preserved.

December 26, 2026: **E01 is Complete and integrated into main (`5acd0e6`).** Separate canonical private/public projection builders, explicit fail-closed disclosure, unknown public identities, party-only numeric HP, sanitized player errors and authority-owned scene epochs are implemented. TypeScript, all 81 cases across the full run and isolated timeout rerun, Windows packaging and the packaged two-window/native/privacy smoke test pass. See [E01 contract](docs/contracts/E01.md), [implementation evidence](IMPLEMENTATION_STATUS.md) and [board](WORK_BOARD.md). Main integration preserves existing deletions and local S02 work outside publication. E07/E08/D04/G01 retain their visibility/lifecycle/history scope and dependencies.

December 26, 2026 integration follow-up: E01 is reconciled with the published C05 workspace. TypeScript and all 90 combined tests pass, including the added authoritative-freeze regression. C05’s workspace, fixed-drive cache/timeout and native-unpack configuration are preserved. See WORK_BOARD.md for final publication and preservation evidence.

Final main reconciliation: E01 retains published B06 `4e30f66`/`d6678f1` and C05 `d29cf55`/`2f18706`. TypeScript and all **103 tests** in thirteen files pass on this combined base. B08, F01 and C07 remain prerequisite-ready; E01 is Complete. Existing S02/S03 overlays and eighteen tracked deletions are preserved outside publication.

Historical S03 checkpoint (superseded by the final acceptance below), December 26, 2026: **S03 remained unfinished at this checkpoint.** Offline bundling/load/version-retention/update tooling is implemented, with 37,621 passing source comparisons across ten bounded reports. Current review generation `df511428c228675b00895ed5ba6f5803c2114dce5e39be79c4f2bacb82450ea5` has 7,080 records and 66 files; overlay `srd-5.2.1@5` has 3,116 field overlays, 375 annotations and 193 additions. Complete spell headers, populated casting options and creature header/subtype/language projections are reconciled, and LF byte stability is verified. TypeScript, all 140 integration/geometry tests, six snapshot tests and source/bundle checks pass; evidence is in WORK_BOARD.md. Spell target/shape/base roll/save data and null option-override completeness, creature action metadata, other equipment tables, magic-item variants, repeated class grants/column placeholders and enclosing/creation prose still prevent a baseline-complete seed. [S03 handoff](docs/contracts/S03.md) records the remaining acceptance scope; D01 stays gated.

## S03 final acceptance — December 26, 2026

S03 is **Complete locally** — December 26, 2026. The approved production seed is `1c1e9da59715c5dd4c9568b0652a3560719caa3236770eedacc1df58434597be`: **7,107 records, 46 models, 99 files and 105,449,086 bytes**. Adapter `open5e/srd-2024@9` / overlay `srd-5.2.1@12` retain 6,887 unchanged originals, 15,374 guarded overlays, 403 annotations and 220 attributed additions. Twenty hash-bound source reports pass **76,459 comparisons** and all **45 generic cross-reference anchors**; the real baseline attestation is reviewed. Independent PDF/preimage checks, default production build/load and idempotent byte verification pass.

TypeScript, all **147 integration/geometry tests in fifteen files** and six snapshot tests pass. The full run passed 144 cases; three stale assertions in the bundle file were corrected (original grant provenance, expanded comparison count and model-qualified identity), then all 26 cases in that file passed. The suite includes a standalone default seed load with source reads and networking forbidden. Verification uses `.cache/s03/verification` to preserve the eighteen original tracked deletions and independent B06/C05/E01 integrations. Earlier development generations remain in ignored `.cache/s03/intermediate-bundles`.

See [S03 acceptance contract](docs/contracts/S03.md), [source review](docs/content/S03_PARITY_REVIEW.md), [attestation](docs/content/baseline-review.json) and [production bundle report](docs/content/s03-bundle-report.json). This satisfies D01's S03 dependency; C07 and D01's other prerequisites remain. F05 executable mechanics, durable installation and editor integration retain their separate scope. No commit, push or deployment is included.


## E02 main integration — December 28, 2026

E02 is **Complete and integrated** from `codex/e02-image-tiles` (`2aac527`, implementation `8981a63`) with published S02/S03 main `dadaa74`. The host retains C05 workspace actions and E01 role/frozen-scene enforcement while adding the native pyramid worker, synthetic tile protocol and bounded viewport renderer. The merged packaged regression uses the tiled renderer through workspace switching and retains the held player canvas.

Combined validation passes TypeScript, **all 158 tests in sixteen files**, Windows packaging and the packaged two-window/native/tile/privacy/workspace smoke test (10.8 seconds; runner 12.7 seconds). The expected unauthorized-workspace-sender message is a negative test. The final package uses a plain temporary directory so sharp/libvips native libraries are unpacked; the initial hidden-temp build was replaced. No dependency, database-schema or production timeout changes are needed. G03 retains physical mixed-monitor/4K performance certification.

Main's eighteen original tracked deletions remain deleted. Concurrent C07 implementation and its Active claim remain unpublished and preserved, including shared host/board edits. C07 is separately owned; D01/D02 remain gated on C07, and E03 remains gated on D02. B08 and F01 remain prerequisite-ready. See [E02 contract](docs/contracts/E02.md).

December 28, 2026: **C07 is Complete**, validated with integrated E02 main `981e775`. Durable global versions, campaign-owned dependency/asset copies, explicit update previews and per-field local/incoming conflicts, immutable history/provenance and previewed Publish Back are implemented. TypeScript, 177 combined tests in seventeen files, final 19 C07 cases, Windows packaging and both packaged two-window smoke tests pass. See [C07 contract](docs/contracts/C07.md), [implementation status](IMPLEMENTATION_STATUS.md) and [board](WORK_BOARD.md). Original deletions and concurrent work are preserved. The user subsequently authorized main/GitHub publication of C07 and its TODO handoff. D01/D02 are now prerequisite-ready on main; typed seed/editor integration and archive implementation retain their separate scope.

December 28, 2026: **B08 is Complete and integrated** from `0055280` with E02 `981e775` and C07 `375630a`, under explicit user authorization to merge, update GitHub and update the TODO board. World/catalog schemas are 6/1. Recovery continuations preserve recorded outcomes and action phases; original imports resume safely across publication and cleanup only removes recognized safe temporary leaves. See [B08](docs/contracts/B08.md). C01 is ready; F03 still needs F02. Main's eighteen original deletions and unrelated worktrees remain preserved.

Combined integration validation passes TypeScript and all 173 regression tests in seventeen files on the B08/E02 base, plus all 19 C07 library cases against the exact combined code (192 distinct cases). Verification uses serial workers, normal Windows junction/child-process access, and a 60-second CLI test/hook allowance for the existing large content tests; production/test defaults and dependencies are unchanged. This source/storage integration does not repeat E02/C07 packaged acceptance or claim new UI/physical-monitor certification.

December 28, 2026: **F01 is Complete locally** on `codex/f01-rules` in `.worktrees/f01`, based on `dadaa74`. B01/B05/B06 are satisfied. Initiative/round/action/resource/movement bookkeeping, explicit clocks, warning-only overspending and zero-HP membership controls use durable B06 history and strict canonical ownership. TypeScript and all **168 integration/geometry tests** are verified across the full run (167 passes) and an isolated successful seed-load timeout rerun; all **21 F01 tests** pass independently. See [F01](docs/contracts/F01.md), IMPLEMENTATION_STATUS.md and WORK_BOARD.md for files, exact validation and limits. Main integration/publication remains pending; concurrent C07/E02 work and original main deletions are preserved. F02 is prerequisite-ready only where this F01 implementation is present; no downstream task is claimed.

December 28, 2026 — **F01 is Complete and integrated** from `e100f0b`, retaining E02 `981e775`, C07 `375630a` and B08 main `26caf87`. TypeScript and all 179 E02/F01 tests pass, plus 59 combined rules/library/tile/workspace checks with C07. The exact final B08/C07/E02/F01 tree passes TypeScript and 108 rules/library/tiles/workspace/recovery/commands/sessions/history cases, retaining B08's world schema 6. User-authorized Git publication excludes the eighteen original local deletions. C07 and B08 remain intact; F02 is ready. Earlier pending-integration statements are historical.
