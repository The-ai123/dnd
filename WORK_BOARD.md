# Agent work board — task status and scheduling authority

Updated: December 28, 2026. C07 is Complete and included in the authorized Git publication with combined regression and packaged acceptance. B06, B08, C05, E01, E02 and F01 are integrated into main. S02 and S03 are Complete with reviewed production-seed acceptance and final regression evidence. Eighteen original local deletions remain preserved.

## 1. Status rules

Use exactly **To Do**, **Active**, or **Complete** in Status. Eligibility/blockers are separate from status.

- **To Do:** unclaimed or returned for more work. Includes blocked/unapproved tasks; it does not mean ready.
- **Active:** one named owner has claimed the task, its prerequisites are Complete, required authorization exists, and exact write paths are recorded in the claim log. Work interrupted before completion remains Active only while a live owner continues it; otherwise return it to To Do with a handoff.
- **Complete:** acceptance evidence from IMPLEMENTATION_PLAN.md is recorded and reviewed/integrated. Files or partial scaffolds alone do not qualify. A report of completion without evidence does not satisfy downstream dependencies.
- Record actual owner/agent/chat identity; never invent owners for existing files. A03 ownership and completion evidence are recorded below.
- Parent tasks spanning several records/features may be split into child tasks before claiming. Enumerate child IDs/dependencies/paths; mark the parent Complete only when every required child and integration check is Complete. Do not let separate agents claim both parent and children simultaneously.

Planning deliverables marked Complete below mean that the named documents exist and have been checked, not that every product question is settled or the stack is approved/validated.

## 2. Authorization and readiness gates

- **Planning gate:** investigation and specification work may continue. User decisions required by A01/A05 cannot be fabricated or marked Complete by an agent.
- **Build gate:** open following the user's instruction to implement the plan, starting with architecture. Task dependencies and unresolved product decisions still apply; authorization alone does not complete them.
- **Acquisition gate:** S01 can be investigated/planned now, but do not download/vendor a dataset merely because this board was created. Claim and perform source acquisition when that work is authorized; no automatic bulk download in a planning-status update.
- A task is claimable only if every listed dependency is Complete, its gate is open, an owner can finish its acceptance scope, and it does not conflict with another Active claim. Empty dependencies mean no task prerequisite, not bypass of authorization or existing ownership.
- Phase letters are work categories, not phase-wide barriers. Use the actual dependency graph. DAG eligibility and safe concurrent writes are separate checks.

## 3. Current board

P tasks are completed planning deliverables. A–G/S tasks use completion criteria in IMPLEMENTATION_PLAN.md; S details additionally live in CONTENT_DATA_PLAN.md. A task without listed evidence remains To Do even if someone has started related code elsewhere.

| ID | Work item | Status | Owner | Depends on | Gate |
| --- | --- | --- | --- | --- | --- |
| P01 | Architecture baseline and detailed build-plan documents | Complete | Planning chat | — | Planning |
| P02 | Adopt Open5e source and define no-scrape ingestion plan | Complete | Planning chat | P01 | Planning |
| P03 | Dependency/status board and agent handoff organization | Complete | Planning chat | P01, P02 | Planning |
| A01 | Close product-state/ownership gaps and reconcile legacy notes | Complete | Codex — A01 product-contract chat (this chat) | — | Planning |
| S01 | Pin/audit published Open5e snapshot and 5.2.1 parity | Complete | Codex — S01 implementation chat | — | Acquisition |
| A02 | Full SRD coverage plan, tracked through A02A and A02B | Complete | Codex — A02 chat (`codex/a02`) | A02A, A02B | Planning |
| A02A | Working SRD catalog, proposed scope and seeded acceptance cases | Complete | Codex — A02 chat (`codex/a02`) | A01, S01 | Planning |
| A02B | Full catalog reconciliation and remaining per-entry acceptance cases | Complete | Codex — A02 chat (`codex/a02`) | A02A, A05 | Planning |
| A03 | Stack review and packaged Windows compatibility proof | Complete | Architecture implementation chat | — | Build |
| A04 | Continuous geometry feasibility and optimality/performance proof | Complete | Codex — A04 geometry chat | A01, A03 | Build |
| A05 | Approve exact UI/editor schemas and validation behavior | Complete | Codex — A05 completion chat (`codex/a05`) | A01 | Planning |
| B01 | Strict domain/IPC contracts and role-scoped envelopes | Complete | Codex — B01 implementation chat | A01, A03 | Build |
| B02 | World/catalog storage, migrations, writer repositories | Complete | Codex — B02 implementation chat (`codex/b02-world-storage`) | B01 | Build |
| B03 | Immutable original-asset ingestion/references | Complete | Codex — B03 chat (`codex/b03-assets`) | B02 | Build |
| B04 | Atomic commands, idempotency, revisions/projections | Complete | Codex — B04 chat (`codex/b04-commands`) | B02, B03 | Build |
| B05 | Canonical identities, sessions, clocks, reservations | Complete | Codex — B05 session chat (`codex/b05-sessions`) | B04 | Build |
| B06 | Session action groups, conflict-aware undo/redo, completion | Complete | Codex — B06 history chat (`d6678f1`, integrated) | B05 | Build |
| B07 | Durable editor/draft versions and checkpoints | Complete | Codex - B07 chat (`codex/b07-document-revisions`) | B04, A05 | Build |
| B08 | In-flight job/action and filesystem-intent recovery | Complete | Codex — B08 recovery chat (`0055280`, integrated) | B06, B07 | Build |
| S02 | Open5e adapter, corrections and normalized content schemas | Complete | Codex — S02 chat | S01, A02A, A05, B01, B07 | Build |
| S03 | Reproducible offline bundle, attribution and data regression | Complete | Codex — S03 completion | S02 | Build |
| C01 | Consistent snapshot/asset-manifest backups | To Do | — | B03, B04, B08 | Build |
| C02 | Backup-gated New Session/Restore | To Do | — | C01, B05 | Build |
| C03 | World archives/import/historical restore into separate worlds | To Do | — | C01, B07, C02 | Build |
| C04 | World Trash/restore/confirmed empty/cross-volume recovery | To Do | — | C03 | Build |
| C05 | Chooser/Home/world-campaign switch/tab shell | Complete | Codex — C05 chat (`codex/c05-workspace`) | B05, B07, A05 | Build |
| C06 | World Manager/session controls/Settings/Data views | To Do | — | C02, C04, C05 | Build |
| C07 | Global library/campaign-copy/update workflows | Complete | Codex — C07 implementation chat | B03, B07, C05 | Build |
| D01 | Content/entity/preset/variant editors and bundled data integration | To Do | — | C07, S03, A05 | Build |
| D02 | Saved location/area templates and instances | To Do | — | B05, B07, C07, A05 | Build |
| D03 | Isolated autosaved setup draft/player-camera preview | To Do | — | D02, B07 | Build |
| D04 | Atomic Start/cancel/conflict/capacity/reservation checks | To Do | — | D03, B06, C05 | Build |
| D05 | Notes/quests/lore with rich text and record links | To Do | — | D01, C06 | Build |
| D06 | Tiered loot/shop generation drafts/finalized stock | To Do | — | D01, B07 | Build |
| E01 | Private/public scene projections and epochs | Complete | Codex — E01 chat (`5acd0e6`, integrated) | B04, B05 | Build |
| E02 | Tile-image jobs, GPU cache and viewport renderer | Complete | Codex — E02 integration (`2aac527`) | A03, B03 | Build |
| E03 | Geometry editor/grid/scale/cameras | To Do | — | A04, E02, D02 | Build |
| E04 | Square tokens/stacks/health/conditions/selection/targets | To Do | — | E01, E03, A05 | Build |
| E05 | Hover/retained/pinned inspectors and party HP panel | To Do | — | E04, D01 | Build |
| E06 | Around routing/measurement and Over/Through | To Do | — | A04, E03, B06 | Build |
| E07 | Wall/door/radius visibility/exploration memory | To Do | — | E01, E03 | Build |
| E08 | Frozen/staging/live/replay player-window lifecycle | To Do | — | E01, E07, D04 | Build |
| F01 | Initiative/rounds/actions/resources/movement budgets | Complete | Codex — F01 integration (`e100f0b`) | B05, B06, B01 | Build |
| F02 | Effects/modifiers/triggers/timers/defenses/concentration | To Do | — | A01, F01 | Build |
| F03 | Persisted resolution stack and reaction/ruling prompts | To Do | — | B08, F02 | Build |
| F04 | Guided leveling/multiclass choice ledger | To Do | — | A02A, D01, F02 | Build |
| F05 | All enabled bundled feature/spell mechanics and coverage | To Do | — | A02B, F03, F04, E07 | Build |
| F06 | Path interruption and whole-action correction integration | To Do | — | F03, F05, E06 | Build |
| G01 | Session replay/seek/historical private-public views | To Do | — | B07, E08, F06 | Build |
| G02 | Full offline world/game rehearsal and fault injection | To Do | — | C04, C06, C07, D05, D06, E05, E08, F06, G01 | Build |
| G03 | UI/accessibility/mixed-DPI performance validation | To Do | — | G02, A05 | Build |
| G04 | Windows release/attribution/migrations/recovery instructions | To Do | — | G02, G03 | Build |

### To Do / Active / Complete snapshot

- **To Do:** remaining tasks in the table above.
- **Active:** no task remains active in this chat. C07 acceptance/publication, E02 integration and S03 acceptance are complete.
- **Complete on main:** P01, P02, P03, A01, A02, A02A, A02B, A03, A04, A05, B01, B02, B03, B04, B05, B06, B07, B08, S01, S02, S03, C05, C07, E01, E02 and F01. C07 publication is included in this update.
- **Latest integration:** F01 `e100f0b` retains B08 main `26caf87`, C07 `375630a`, integrated E02 `981e775`, S02/S03, B06, C05 and E01. World/catalog schemas are 6/1; existing deletions remain excluded.
- **C05 integration:** chooser, creation/switching, Home and durable tabs pass all acceptance checks; see [C05 contract](docs/contracts/C05.md).
- **Next:** D01 (typed editors and reviewed seed installation) and D02 (saved location/area templates) are prerequisite-ready on main. C01 backups and F02 effects are also ready; F03 still needs F02. E02 is integrated; E03 still requires D02, and E04/E07/E08 retain their other prerequisites. No downstream task is claimed.

### Current ready work after S03 acceptance

The following lanes have completed prerequisites. Each new owner must claim exact paths before writing and meet its own acceptance criteria.

| Lane | Ready work / scope boundary | Coordination and next unlock |
| --- | --- | --- |
| B08 / C01 | B08 Complete; C01 backups ready | Consume [B08](docs/contracts/B08.md) and [B06](docs/contracts/B06.md); F03 still needs F02 |
| F02 | Effects and turn triggers | Consume [F01](docs/contracts/F01.md); preserve explicit clocks, transitions and grouped consequences |
| S03 | Complete: reviewed offline seed and source parity | [Acceptance contract](docs/contracts/S03.md); D01 can now consume it with published C07 |
| C07 / D01 / D02 | C07 Complete; D01/D02 ready | [C07 contract](docs/contracts/C07.md) defines durable installation, merge and editor integration boundaries. No downstream task is claimed. |
| E01 | Complete and integrated into main | Public/private projections and epochs verified; E04/E07/E08 retain other prerequisites |
| E02 | Complete and integrated from `codex/e02-image-tiles` (`2aac527`) | TypeScript, 158 tests and packaged native/tile/privacy/workspace smoke pass; E03 still needs D02 |

Keep shared persistence, contracts, migrations, native dependencies and root status files under one integrator when scopes overlap. No downstream task is claimed by this integration.

### C07 claim — December 28, 2026

Codex — this chat owns C07. Prerequisites B03/B07/C05 are Complete. Write scope: new `packages/contracts/src/library.ts`, `packages/engine/src/library.ts`, `packages/persistence/src/library.ts`, `apps/desktop/main/library.ts`, `apps/desktop/storyteller/library.tsx`; integration in desktop engine/main/preload/storyteller files; `tests/integration/library.test.ts`, `tests/e2e/library.spec.ts`, the existing `tests/e2e/desktop.spec.ts` sender regression, `docs/contracts/C07.md`, and task status documents. Preserve eighteen pre-existing tracked deletions and unrelated untracked files. Verify against an isolated complete source tree. No commit, push, downstream editor implementation or archive implementation is included.

### B03 completed claim — November 9, 2026

Codex — this B03 chat owns `codex/b03-assets`. B02 is integrated. Write scope: `packages/assets/**`, `packages/persistence/src/repositories.ts`, `packages/persistence/src/index.ts`, `packages/persistence/package.json`, `package-lock.json`, `tests/integration/assets.test.ts`, `tests/integration/persistence.test.ts`, `docs/contracts/B03.md`, `IMPLEMENTATION_STATUS.md`, and this board. Implement hash-addressed originals, publication before references, retained historical references and disposable derivatives. Existing deletions in the main checkout are outside this claim and remain untouched.

Implementation and verification finished November 9 in commit `20e99fd`: TypeScript and all 42 tests pass, including eight B03 integration cases; Windows packaging and the packaged two-window/native/privacy smoke test pass. [B03 contract and evidence](docs/contracts/B03.md), [implementation status](IMPLEMENTATION_STATUS.md). Final diff review passed. Status is **Complete**; user-authorized main integration unlocks B04/E02. Existing local deletions in the main checkout are preserved separately from committed implementation.

## 4. Sequential spine and parallel lanes

The required shared-foundation spine is:

`A01 + A03 → B01 → B02 → B03 → B04 → B05 → B06`

Separately `A01 → A05`, `S01 + A01 → A02A → A02B`, and `A01 + A03 → A04`. These converge into content/UI/geometry work as listed in the board. B07 joins B08 after B06. Do not serialize everything by waiting for an entire lettered phase.

| Opportunity | Can progress together once each task is eligible | Coordination requirement |
| --- | --- | --- |
| Early preparation | A01 product decisions; S01 source audit; A03 packaging proof after build authorization | Only A01 product owner resolves requirements; separate paths and acquisition/build gates |
| Approved behavior | A02 content coverage, A04 geometry proof, A05 UI schema review | Shared data/field contracts reviewed before code depends on them |
| Durable foundation | B05 memberships versus B07 editor revisions; E02 tile rendering once B03 exists | Only if exact files/migrations are disjoint; shared persistence integration has one owner |
| Post-foundation | Recovery lane C01→C02→C03→C04; UI C05→C07; E01 projection work; S02→S03; F01→F02 | Each branch still meets board dependencies; no shared barrel/schema editing without owner coordination |
| Preparation | D01 content editors; D02→D03→D04 area staging; continuing recovery/manager work | D02 does not wait for unrelated spell/item editors; records/contracts remain stable |
| Play features | E04 token states, E06 path UI, E07 visibility after E03; rules/progression lane and management D05/D06 when eligible | Map layer/input ownership coordinated; do not assign one canvas/input controller to multiple writers |
| Rules catalog | Distinct F05 child feature/spell families | Create child rows with prerequisite mechanics; shared primitives owned by one integration task; per-entry evidence required |
| Integration/release | G01 replay then G02 rehearsal then G03/G04 release path | Integration gates are sequential, not independently declared done by feature agents |

These are **conditional parallel opportunities**, not a promise all listed tasks are ready at once or share no files. If file claims overlap, serialize or agree an explicit integration boundary before editing.

## 5. File ownership and interface freeze

| Lane | Expected write scope | Shared boundary requiring coordination |
| --- | --- | --- |
| Product/planning coordinator | Root planning documents and board | User decisions, IDs/dependencies/status; other agents send findings rather than simultaneously rewriting plans |
| Source/data | `data/upstream`, `data/corrections`, `docs/content`, `packages/content` | Internal schemas from contracts; rules handler availability is a separate responsibility |
| Desktop/bootstrap | `apps/desktop/main`, `apps/desktop/preload`, root build/package configuration | One integrator for dependency manifests/lockfiles, native ABIs and role bridges |
| Authority/storage | `packages/domain`, `packages/engine`, `packages/persistence` | One owner for shared schema/migration numbering/command registry; subdivide by files before concurrent tasks |
| Recovery/assets | `packages/recovery`, `packages/assets`, asset/archive job entry points | Asset/reference and transaction contracts frozen by B03/B04; shared code owners review changes |
| Geometry/map | `packages/geometry`, `packages/map-view` | One geometry API, one map input/layer integrator; feature contributors get disjoint modules |
| Management UI | Individual `apps/desktop/storyteller/features/<tool>` modules | Shared `packages/ui`, tab/router/store contracts owned by UI integrator |
| Public UI | `apps/desktop/player` | Public schemas/projection filtering owned by E01; do not import private record objects |
| Rules/progression | Disjoint `packages/rules` modules and coverage fixtures | Trusted handler registry/primitive semantics owned by one rules integrator |

Paths are intended boundaries, not evidence those modules exist. Exact claimed paths must be recorded before work. Never edit another task's active files, overwrite untracked work, regenerate a lockfile concurrently, or change an interface without notifying consumers and updating its dependent tasks.

## 6. Claim, handoff, integration and completion

1. Read PLANNING_INDEX.md and the task's specification/acceptance rows. Inspect live filesystem, relevant local instructions and Active claims. Locate owner of conflicting existing work before editing it.
2. Check gate/dependencies. If waiting on a decision or artifact, keep To Do and record blocker; work on a different eligible task. Do not fake dependencies Complete to unblock yourself.
3. Coordinator serializes claims: update Status→Active and Owner, then append the claim below with exact paths, prerequisites, intended evidence and date. Simultaneous agents cannot safely claim by racing Markdown writes; use a single coordinator to assign/edit the board.
4. Implement only the claimed scope. Use explicit contracts/fixtures for unfinished neighbors; fixtures do not satisfy final integration. Report cross-boundary changes to their owner before editing shared interfaces.
5. Validate completion evidence, integrate changes, and record commit or exact files, tests/manual checks, known limits and follow-up IDs. Then coordinator marks Complete, clears stale blockers and computes newly eligible tasks.
6. If abandoned/interrupted, write partial-work handoff and return To Do (or transfer owner explicitly). Preserve uncommitted files. Reopen a Complete task to To Do if a later change invalidates its evidence; audit descendants before proceeding.

### Active claim / blocker log

**A02B — completed by Codex — A02 chat, November 9, 2026.**

- Prerequisites A02A and A05 Complete; user requested continuation.
- Exact write paths: `docs/content/**`, plus `WORK_BOARD.md` and the A02 handoff/dependency descriptions in `IMPLEMENTATION_PLAN.md`, `CONTENT_DATA_PLAN.md` and `PLANNING_INDEX.md` when completion changes them.
- Scope completed: catalog/category and variant reconciliation, scope review, full-definition acceptance contracts and per-entry concrete cases. Exact source correction requirements are assigned to S02. The original A02A completion remains recorded independently.

**A04 — November 9, 2026 publication.** Reconciled this board with current main, preserving the completed A05, B01 and S01 work. A04 is Complete on `codex/a04-geometry-feasibility`. Typecheck and 30 functional tests pass after integration. The isolated hardware benchmark passes and certifies all 50 weighted routes. The combined concurrent run reached weighted p95 112.86 ms, above its target, before the isolated check. The published B02 branch has its own completion evidence and awaits integration into main.

**A04 — November 6, 2026 completion.** On `codex/a04-geometry-feasibility`, adaptive rectangle transit bounds certify all 50 weighted queries on the agreed fixture. The 100 warm queries measure p95 39.33 ms and maximum 90.57 ms, with weighted p95 46.53 ms. Typecheck and 24 tests pass. [A04 proof and handoff](docs/geometry/A04.md) and [raw benchmark evidence](docs/geometry/benchmark.json) record the acceptance cases and production limits. E03 and E06 retain their other dependencies.

**A04 — November 6, 2026 continuation.** The branch adds geometric, sampling, strip and isolated-rectangle bounds. Typecheck and 23 tests pass. The recorded warm fixture meets latency at p95 54.73 ms and maximum 122.79 ms. It certifies 19 of 50 weighted queries, so A04 stays To Do and its dependent gates stay closed. The proof, unsuccessful experiments and sparse subdivision follow-up are recorded in `docs/geometry/A04.md` and `docs/geometry/benchmark.json`.

**A04 — partial handoff by Codex — A04 geometry chat, October 27, 2026; remains To Do.** User requested its own branch; `codex/a04-geometry-feasibility` has an isolated managed worktree. Exact writes: `packages/geometry/**`, `tests/geometry/**`, `docs/geometry/**`, `vitest.config.ts` (geometry test discovery), and this A04-only handoff. A01/A03 prerequisites are Complete and build authorization exists. User agreed max(0.1 ft, 0.5%) optimality error, 1e-6-ft comparison tolerance, p95 <=100 ms / max <=250 ms on this PC for 5,280-ft extent, 100 tokens, 200 blocking edges and 50 terrain regions. Continuous footprint routing, weighted analytic cases, visibility and sparse storage are implemented; 22 checks pass and candidate-query benchmark records p95 50.02 ms / max 74.90 ms. **Global weighted optimality certification remains unproved**, so A04 is not Complete and E03/E06's A04 gate remains closed. Evidence, exact commands, measured limitations and remaining work: `docs/geometry/A04.md`, `docs/geometry/benchmark.json`. No shared runtime contracts, dependencies or other task states changed.

**B01 — completed by Codex — B01 implementation chat, October 27, 2026.**

- Branch: `codex/b01-domain-ipc-contracts`. Prerequisites A01/A03 Complete; user explicitly requested B01 on its own branch.
- Isolated managed worktree: `C:/Users/adafo/.codex/worktrees/b01-domain-ipc/dnd`. Moved verified task files out of the shared checkout after another chat switched its branch; preserved unrelated acquisition/geometry work.
- Exact write paths: `packages/contracts/src/**`, `packages/domain/src/**`, `apps/desktop/main/{index,ipc-boundary,engine-process}.ts`, `apps/desktop/preload/{storyteller,player}.ts`, `tests/integration/{contracts,ipc-boundary}.test.ts`, `tests/e2e/desktop.spec.ts`, `docs/contracts/B01.md`, `WORK_BOARD.md`, `IMPLEMENTATION_STATUS.md`.
- Evidence: strict domain and role-scoped request/result schemas; registered top-frame sender checks; authoritative world binding; structured version conflicts; negative boundary tests and packaged two-window smoke test.
- Boundary: B02–B06 own storage, durable execution/idempotency, reservations and lifecycle handlers. A05 editor/content details remain pending; no competing editor or planning paths are claimed beyond this task's board/status evidence.

**A05 — claimed by Codex — A01/A05 product-contract chat (this chat), October 27, 2026.**

- Exact repository write paths: `WORK_BOARD.md`, `UI_EDITOR_CONTRACT.md` (new review contract), `GRAPHICAL_DESIGN.md`, `APP_NAVIGATION.md`, `PLANNING_INDEX.md`, `PROJECT_PLAN.md`, `IMPLEMENTATION_PLAN.md`. Review previews: thread-owned visualization directory `C:/Users/adafo/.codex/visualizations/2026/10/27/01a17dbf-3873-7e01-82a5-774ea25be09e/`.
- Prerequisites / authorization: A01 Complete; planning gate open; user requested A05. No competing Active claim recorded. Preserve existing uncommitted A01 document edits.
- Inputs / consumers: A01 contract, approved navigation and graphical decisions; B07/C05–C07/D01–D06/E04–E05 and content schemas consume reviewed field/interaction contracts.
- Intended evidence: reviewable Home/manager/Play/inspector/editor layouts; exact field/validation/save/recovery contracts and explicit user approvals. Raw form drafts must remain separate from valid gameplay values. Visual previews do not implement production behavior.
- Current scope: drafting and review; no approval of new fields/layouts inferred from this claim. A05 remains Active until required review and reconciliation finish.
- Initial deliverables: `UI_EDITOR_CONTRACT.md` drafts R01–R05 (save/validation, shell/visuals, management/recovery, content fields, preparation/progression/shop workflows). Thread preview `a05-interface-review.html` includes Home, Play, World Manager, entity input states, appearance controls and player-window presentation. Local headless Edge checks and inspected light/dark/invalid-input screenshots pass; no page overflow at 320/736/1024/1920px. These verify the mock only. Direct user review, complete content field schemas and remaining screen approval are outstanding; no A05 completion claimed.
- First user review: save only on leaving a field or Enter, rejecting timer/debounce saves. Keep the general arrangement but replace floating retained/pinned inspection with a bottom dock visible without scrolling the workspace. Contract/source revisions recorded; revising the preview. Multiline key handling and internal long-content navigation asked separately; no broad approval of unreviewed fields/palette/dimensions.
- Revised preview/QA: bottom inspector dock with section and pin/selection tabs; fixed active header and independent sheet content scroll. Desktop preview fits without document scrolling, dock position unchanged during sheet scroll, timer does not save, Enter/blur commit, invalid HP and error/retry behavior checked. Remaining responsive/local checks pass. A05 stays Active pending remaining review; exact dock dimensions/tabs and fields are still proposals.
- Further approvals: multiline Ctrl+Enter/field-departure commits, Enter newline; long dock content scrolls internally with fixed header/workspace. Failure/conflict retains text and warns before world exit unless resolved or explicitly abandoned; document fields/editable quest statuses and name/tag limits approved. Updating preview demonstrations and continuing R01–R05 review; A05 remains Active.
- Dock approval and latest QA: full-width dock, creature/pin and five section tabs, 230px default/180–420px adjustable height, fixed header/internal scrolling approved. Local multiline newline/commit checks and long-inventory scroll checks pass. Creature-field list and HP validation questions still pending; no broad R04 approval.
- Latest requested changes: HP beside creature name (placement scope being clarified); player initiative becomes horizontally scrollable turn queue, with projecting arrow tab for up/down collapse (top/bottom anchoring being clarified). Unknown visible identities show `unknown`; hidden entities remain absent. Replacing obsolete public left-list preview/spec; storyteller initiative unchanged, enemy exact HP remains private.
- Queue preview QA: expanded/collapsed states and arrow accessibility, contained horizontal scroll at 320/736/1024px, unknown-name/initials replacement and absence of enemy numeric HP checked; dark screenshots inspected. Header HP independently follows inspected/active creatures. Full existing mock checks pass. Top anchor and header-versus-initiative HP scope remain provisional pending user answers.
- Clarification approved: top-mounted player turn queue, arrow tab below, collapse upward/expand downward; HP beside creature-sheet/inspector header names only, not initiative entries. Updating standalone sheet header to match. Creature-sheet field inventory and HP validation remain outstanding.
- Header follow-through: standalone entity-sheet title now also shows HP, and mock valid HP commits update sheet/inspection/public-party headers while invalid drafts retain the previous value. Local checks pass; existing queue/dock/multiline/error checks remain green. General numeric syntax joined the pending creature-field/HP review; no additional approvals inferred.
- Visual baseline accepted: user approves current preview as a good baseline and likes its minimal color scheme. A05 remains Active for non-graphical editor/schema/validation and functional workflow review. Remaining functional scope is consolidated in UI_EDITOR_CONTRACT.md; no blanket field or HP/numeric approval inferred. Continue functional planning without requiring more aesthetic rounds.
- Scope extension authorized October 27: user requests finishing functional A05 and moving S01 outside MVP, likely first afterward. Additional exact documentation write paths: `CONTENT_DATA_PLAN.md`, `ARCHITECTURE.md`, `README.md`, `IMPLEMENTATION_STATUS.md` (scope note only; preserve A03 evidence). Audit downstream catalog/automation dependencies so S01 is not merely relabeled while still gating MVP. Source-specific dependent scope is being clarified; no acquisition or production edits authorized by this planning change.
- Scope clarification after dependency explanation: user permits acquisition/data-dependent work to remain in MVP because the planned product uses it. Retain S01/A02/S02/S03 and existing downstream dependencies; no post-MVP split was applied. Schedule S01 after independent foundation planning if desired, but before catalog-dependent milestones. Creature/input baseline approved. Shop denomination must be gold, not copper; revising valuation fields accordingly. No acquisition performed in this A05 task.
- Currency precision decision: user requires integer gold; explicitly priced item bundles may compensate for lower per-item values. Removed two-decimal gold proposal. Defined bundle count, units per priced bundle, physical quantity and whole-gold stock arithmetic; generator additions remain one priced unit/bundle with existing probability semantics. Source prices needing mapping retain provenance and must not be silently rounded or bundled. Final library/progression and broader functional-contract review questions remain open; A05 stays Active.
- Repository handoff authorized by user: preserve review source and portable local QA in `docs/design/a05-interface-review.html`, `docs/design/check-a05-preview.cjs`, and `docs/design/README.md`; these additional exact write paths are design evidence, not production app files. Commit planning decisions and review artifacts. A05 remains Active in this chat for the explicitly pending final workflow/contract reviews.
- Handoff verification: saved mock checks pass using `node docs/design/check-a05-preview.cjs` in headless Edge (sandboxed browser-profile launch failed; rerun outside the sandbox passed). Outputs stay in ignored `test-results/a05-review/`. Reconciled stale A01 status in implementation handoff/reporting, retained S01 MVP dependencies, and added the ready parallel-work table above. No production runtime change or new task claim.

**A01 — completed by Codex — A01 product-contract chat (this chat), October 27, 2026.**

- Exact write paths: `WORK_BOARD.md`, `ARCHITECTURE.md`, `PROJECT_PLAN.md`, `WORLDS_AND_SESSIONS.md`, `DATA_AND_RECOVERY.md`, `APP_NAVIGATION.md`, `GRAPHICAL_DESIGN.md`, `PROPOSED_DETAILS.md`, `PLANNING_INDEX.md`, `IMPLEMENTATION_PLAN.md`.
- Completed dependencies / authorization: no task prerequisites; planning gate open; user explicitly requested the next To Do task be claimed. A03 is Complete; no competing Active claim is recorded. Working tree was clean at claim time.
- Interface inputs and consumers: ARCHITECTURE.md section 14 and current product specifications; A04, A05, B01 and (with S01) A02 consume the resolved contract.
- Intended evidence: one explicit state/ownership/behavior contract, reconciled legacy notes, and clearly excluded unresolved items as required by A01's acceptance row.
- Current blocker / question: none within A01's approved state/ownership/behavior scope. Remaining task-specific criteria are explicitly excluded/assigned in the contract and ARCHITECTURE.md section 14. The dated review entries below record the decision sequence; their former pending questions are resolved by the final approval entry.
- Partial-work handoff (October 27, 2026): work begun. User approved In Progress / Complete, focus-only pause/switch, present-state Resume, and new shared-record reservation acquisition only at successful Start. Recorded state/action contract and acceptance cases in WORLDS_AND_SESSIONS.md; decision register in ARCHITECTURE.md section 14; corrected stale movement, world hierarchy, retention and implementation-authorization wording. No production code changed.
- Further decisions (October 27, 2026): shared-NPC timed effects follow the campaign of most recent interaction; locations hold shared facts, templates reusable layouts, encounters their own map/combat state, and NPC HP/inventory/effects stay canonical. Recorded approved boundaries and remaining questions in WORLDS_AND_SESSIONS.md and ARCHITECTURE.md; clock-interaction definition, rules input/grouping and preset arithmetic are awaiting user review.
- Subsequent approvals (October 27, 2026): clock handoff requires a committed gameplay interaction and preserves remaining duration; view/browse/drafts do not transfer. User approved labeled manual input/missing critical prompts, whole-action undo, separate overspend, storyteller trigger ordering, and preset calculation/rounding/clamps/damage/save-DC rules. Contract and acceptance cases recorded in WORLDS_AND_SESSIONS.md; proposal status and architecture register updated. Session creation membership, placement/cardinality, restore prefix and turn-relative handoff remain unresolved.
- Final approvals/integration (October 27, 2026): reserve party at creation; one current encounter placement per creature with explicit moves; multiple templates per location; exact historical prefix/state/status/reservation restoration in a separate world; freeze all completed-session fields; explicit storyteller turn-trigger handoff before transfer commit. Reviewed/reconciled current contract, architecture, recovery, navigation, project and proposal wording. Completion evidence and downstream exclusions are recorded below; no production code changed.
- Board verification: 50 unique task IDs, valid statuses/dependency references and no dependency cycles. Prerequisite-ready To Do IDs: S01, A04, A05, B01; S01's acquisition gate still applies. Documentation diff whitespace check passes.

**A03 — completed by Architecture implementation chat, October 27, 2026.** User explicitly instructed implementation in this chat. Paths: `apps/desktop/**`, `packages/{contracts,domain,engine,persistence,assets,map-view}/**`, `tests/**`, root npm/TypeScript/Vite/Forge/Playwright/Vitest configuration, `README.md`, `IMPLEMENTATION_STATUS.md`, and this A03 status/evidence entry. Existing scaffold belongs to this chat. No A01-dependent gameplay behavior was implemented. Typecheck, five architecture tests, Windows package and packaged two-window/native/WebGL/privacy/reopen smoke test pass. Details and limitations are recorded in `IMPLEMENTATION_STATUS.md`. Other task statuses remain unchanged.

Append additional entries using:

```text
Task:
Owner / coordinating chat:
Claimed date:
Exact write paths:
Completed dependencies / authorization:
Interface inputs and consumers:
Blocker / question (if any):
Partial-work handoff (if any):
```

### Completion evidence log

- **A02B and parent A02 | Codex — A02 chat (`codex/a02`) | November 9, 2026:** `docs/content/CONTENT_COVERAGE.md` and `SCOPE_REVIEW.md` record the completed planning contract. The consolidated `acceptance-cases.jsonl` has 870 cases linked to all 814 catalog entries, including 774 enabled and 40 fully deferred entries. Every spell, character feature, species trait, feat benefit, background grant and weapon property has concrete acceptance evidence. All 10 Metamagic and 28 invocation options have explicit cases; unavailable branches have disclosure/non-execution cases. Twelve class tables, covering 240 class-level rows, match the hash-pinned PDF. Printed reconciliation covers spells, creatures including embedded Giant Fly, item variants, glossary/toolbox, 232 class-feature headings and 99 equipment descriptions. Ten class-source diagnostics and eleven invalid magic-weapon variants carry S02 follow-up requirements, alongside S01's existing gaps. Scope review enables Clairvoyance consistently with Scrying, retains physical fire-state effects, propagates Arcane Eye unavailability to its invocation, and isolates familiar remote perception and Private Sanctum's sight property. A01 warning/overspend execution is explicit. Offline snapshot/catalog audits, malformed/stale/missing-coverage rejection checks, six snapshot tests and PDF reconciliation pass. These are specified acceptance requirements and source-audit evidence; runtime handlers and executed mechanics coverage remain F05. Both A02 children are complete on this branch. S02 still needs B07; F04 still needs D01/F02.

- **A02B main integration | Codex — A02 chat | November 9, 2026:** user requested Git integration and refreshed scheduling. A02B commit `b930a57` is combined with main through `e0f62f2`, preserving completed A04/B02/B03 evidence. Board/plan dependencies are reconciled. B04 and E02 are the ready implementation lanes; S02 still needs B07. Verification passes TypeScript and all 42 integration/geometry tests, plus offline source/catalog audits and the 52-task dependency check. The existing package-file deletions in the separate main checkout belong to prior local work and are preserved.

- **B03 | Codex — B03 chat | November 9, 2026.** Commit `20e99fd` on `codex/b03-assets` implements SHA-256 original publication before references, schema-3 immutable per-record-version asset sets and retained historical references. TypeScript, all 42 tests, Windows packaging and packaged smoke verification pass. [Consumer contract](docs/contracts/B03.md). Integrated into main at the user's request; B04/E02 are prerequisite-ready.

- **B02 | Codex — B02 implementation chat | November 6, 2026.** Commit `5257b25` on `codex/b02-world-storage` implements the SQLite catalog and world repositories, versioned folder manifest, transactional migrations, single-writer locking, foreign-key checks and storyteller-only local storage diagnostics. `npm run check` passed 16 tests covering two isolated worlds, migration rollback on process exit, upgrade and version rejection. Windows packaging and the packaged smoke test passed. The desktop uses a fixture scene. B03 is next after integration, and B04 owns durable command execution. [Storage contract](docs/contracts/B02.md)

- **A02A | Codex — A02 chat (`codex/a02`) | November 9, 2026:** user authorized splitting A02 into completed groundwork and remaining full coverage. Commits `387f035` and `35297f3` provide 6,743 SRD identities, an 814-entry coverage catalog, proposed lighting/sense exclusions and propagation, printed spell/creature/magic-item/glossary/toolbox heading reconciliation, and 202 concrete cases linked to 209 catalog entries. Every enabled spell through 3rd level, every weapon property and background grant has a case. Offline snapshot and catalog verification pass; the prior implementation checks include six passing snapshot tests and the hash-pinned PDF audit. See [coverage and child-task handoff](docs/content/CONTENT_COVERAGE.md). A02B owns the remaining full-catalog review, final scope interpretation and independent outcome vectors. S02/F04 now consume A02A, retaining every other prerequisite; F05 explicitly requires A02B; S03 retains its S02 dependency and baseline-completeness checks. Parent A02 stays To Do until both children and integration are complete.

- **A05 | Codex — A05 completion chat (`codex/a05`) | November 6, 2026:** direct approval of the final functional draft and zero-gold rule, following the accepted Home, manager, Play/inspector and invalid-input visual baseline. `UI_EDITOR_CONTRACT.md` records approved fields, save/validation/status behavior, and the separation of durable raw drafts from valid gameplay values. Headless Edge preview checks passed, including invalid HP, commit gestures, failure/retry and layout checks. B07 still requires B04 and S02 still requires A02/B07. Catalog coverage, runtime persistence, public projection enforcement and native accessibility/scaling belong to their implementation tasks.

- **B01 | Codex — B01 implementation chat | October 27, 2026:** strict versioned request/result unions, UUID/record/session/reservation/placement/formula schemas, role-specific preloads, registered top-frame host checks, serialized engine world binding and structured record-version conflict validation. Exact implementation/consumer contract in `docs/contracts/B01.md`. `npm run check` passes TypeScript and 12 tests; `npm run package` and the expanded packaged `npm run test:e2e` pass from the isolated worktree. Invalid schema/sender/role/world input is rejected, result correlation/binding checked, public privacy and window reopen retained. No dependency/lockfile changes. Session commands are defined but return `UNSUPPORTED_OPERATION` until B04–B06 install durable handlers; B02 storage, transactional idempotency, lifecycle/reservation policies, full content schemas and rules remain later tasks. B02 is prerequisite-ready upon integration; no dependent task claimed.

- **A01 | Codex — A01 product-contract chat (this chat) | October 27, 2026:** direct user approvals recorded in this chat; consolidated state/action table, ownership/timer/rules/preset contract and acceptance cases in `WORLDS_AND_SESSIONS.md`; exact recovery prefix/status/reservations in `DATA_AND_RECOVERY.md`; downstream exclusions and consumers in `ARCHITECTURE.md` section 14. Reconciled `PROJECT_PLAN.md`, `APP_NAVIGATION.md`, `PROPOSED_DETAILS.md`, `PLANNING_INDEX.md` and this board. Manual consistency review and `git diff --check` pass. No runtime tests needed for documentation-only changes; acceptance examples specify future behavioral tests, not executed production evidence. A04/A05/B01 become prerequisite-ready, A02 still needs S01. A04 numeric/hardware criteria, A05 fields/UI, B03/E02 format limits, C03/C04 recovery presentation/archive checks and actual catalog/mechanics coverage remain explicitly excluded and must be resolved/validated by their task owners.

- **A03 | Architecture implementation chat | October 27, 2026:** exact files and evidence in `IMPLEMENTATION_STATUS.md`; pinned Electron 45/Forge 8/Vite 8/React 19/Pixi 8/native SQLite and sharp workspace; `npm run check`, `npm run package`, `npm run test:e2e` pass. Packaged native backups/tiles, WebGL and isolated windows verified. No product-state/geometry/editor approval inferred. A04 and B01 still require A01 before they are eligible; no dependent task claimed.

- **P01:** ARCHITECTURE.md and IMPLEMENTATION_PLAN.md written as recommended technical baseline and acceptance-based build sequence; no package compatibility proof claimed.
- **P02:** CONTENT_DATA_PLAN.md records source selection and the offline ingestion plan. S01 records the acquired snapshot and audit.
- **S01 | Codex — S01 implementation chat | November 6, 2026:** integrated source commit `78a9ce0` with 77 verified upstream files, 6,743 SRD fixture rows, attribution, and the 5.2.1 gap audit. Offline verification and six audit tests passed. [Completion evidence](docs/content/S01_HANDOFF.md).
- **P03:** WORK_BOARD.md added; all implementation tasks assigned explicit dependencies, gate and initial status; no Active implementation claim or fabricated validation. Dependency consistency/cycle checks recorded by this planning update.

Future completion entry: `Task | Owner | Date | Commit/files | Behavioral/test evidence | Remaining limitations/new task IDs`.

### B04 completed claim — November 24, 2026 (claimed November 9)

Codex — B04 chat owns `codex/b04-commands`. B02/B03 are integrated. Exact write scope: `packages/contracts/src/commands.ts`, `packages/contracts/src/index.ts`, `packages/persistence/src/repositories.ts`, `packages/persistence/src/commands.ts`, `packages/engine/src/commands.ts`, `packages/engine/src/index.ts`, `tests/integration/commands.test.ts`, schema-version assertions in `tests/integration/persistence.test.ts` and `tests/integration/assets.test.ts`, `docs/contracts/B04.md`, `IMPLEMENTATION_STATUS.md` and this board. Evidence: atomic state/history/assets, durable retries/conflicts, process-exit rollback/lost acknowledgement, revision-tagged projections and post-commit publication. Lifecycle policies remain B05/B06; checkpoints remain B07. Existing main deletions are preserved.

Implementation and final review finished November 24, 2026 in commit `9c93d16`. TypeScript and all 52 tests pass, including ten B04 cases and pre/post-commit process exits. Windows packaging and the packaged two-window/native/privacy smoke test pass. [Consumer contract and limits](docs/contracts/B04.md). Status is **Complete** following the user's instruction to finish. Main integration remains pending; downstream tasks are not claimed. Dependency versions and packaging configuration are unchanged. Packaging verification used a fresh normal temporary directory: staging under the hidden worktree/cache directories prevents the existing native-unpack glob from matching.

### B05 completed claim — December 24, 2026

Owner: Codex — B05 session chat. Based on completed B04 commit d808a32; user requested B05. Isolated branch codex/b05-sessions preserves main checkout deletions. Exact write paths: packages/contracts/src/{lifecycle,index,envelopes,commands}.ts, packages/engine/src/{sessions,index}.ts, packages/persistence/src/{lifecycle,commands,repositories}.ts, tests/integration/sessions.test.ts, apps/desktop/main/ipc-boundary.ts (command-result correlation), docs/contracts/B05.md, WORK_BOARD.md, IMPLEMENTATION_STATUS.md. No competing claims in these paths on this branch. B06 history sealing, C02 backup orchestration, D02 placement commands and F02 full effect resolution remain downstream.

Completion evidence: strict canonical graph/schema and relationship validation; atomic party/membership reservations; read-only manager ownership and owning-session edits; present-state Resume/Continue; all completed-session fields frozen; independent explicit clocks and preserved shared-effect duration with recorded turn handoff choices. TypeScript and all 62 tests (ten B05 cases), Windows packaging and the packaged two-window/native/privacy smoke test pass. Final regression suite ran independently after a concurrent-packaging asset-test timeout. Packaging used a normal temporary directory for the existing native-unpack glob. See [B05 contract](docs/contracts/B05.md). Status: **Complete** on this branch after implementation and final review; main integration remains pending. B06/B07/E01 are prerequisite-ready on this branch; C02/C05/D02/F01 retain their other dependencies. No downstream task is claimed. Existing main deletions and dependency versions are unchanged.

### B07 completed claim - December 24, 2026

Codex - this B07 chat owns `codex/b07-document-revisions`, based on completed B04 (`d808a32`). A05 is Complete. Write scope: `packages/contracts/src/{domain,envelopes,documents,index}.ts`, `packages/engine/src/{documents,index}.ts`, `packages/domain/src/index.ts`, `packages/persistence/src/{checkpoints,repositories,index}.ts`, `tests/integration/{documents,assets,persistence}.test.ts`, `docs/contracts/B07.md`, `WORK_BOARD.md`, `IMPLEMENTATION_STATUS.md`. Main-checkout local deletions are preserved.

B07 is Complete on this branch. Strict editor/draft envelopes, atomic invalid-draft/valid application, trusted aggregate validation and ownership callbacks, completed-session freezing, retained link/image history, newest-first editor history, schema-5 immutable checkpoints and exact durable-revision reconstruction are implemented. TypeScript and all 64 tests pass, including twelve B07 cases and checkpoint-insertion process exit; Windows packaging and the packaged two-window/native/privacy smoke test pass. [Consumer contract](docs/contracts/B07.md). Product editors, production validators/reservation handlers, separate-world restore and public replay remain their listed downstream tasks. The desktop still uses its development fixture; no product editor is enabled prematurely. Main integration is pending.

### B07/B04 main integration and TODO refresh - December 24, 2026

The user requested finishing B07, updating GitHub and the TODO board. Integrated B07 implementation `192b8df` together with prerequisite B04 commits `9c93d16`/`d808a32` into main. B07 verification passes TypeScript, all 64 tests, Windows packaging and the packaged two-window/native/privacy smoke test; its final editor-history query also passes all twelve B07 cases. The 52-row board has valid statuses, satisfied completed-task prerequisites and no dependency cycles. The main checkout's existing eighteen tracked-file deletions are preserved locally and excluded from publication.

B05's existing claim was read from `C:/stuff/dnd/.cache/b05/WORK_BOARD.md`: owner Codex - B05 session chat, branch `codex/b05-sessions`, based on B04 `d808a32`. Its uncommitted implementation and claim remain untouched. B05 must integrate current main and reconcile B07's schema-5 checkpoint migration before final verification. S02 is now ready and unclaimed; B08 still needs B06 and C05 still needs B05. E02 integration remains separate. No additional task is claimed by this update.

### B05 main integration and TODO refresh - December 24, 2026

The user requested finishing B05, updating GitHub and the TODO board. Integrated B05 implementation ce71829 with current main, preserving B07 implementation 192b8df and schema-5 checkpoints. Reconciled both strict command unions, exports and editor dependency-reader capabilities. Added a combined checkpoint/reopen regression proving historical reservation/clock state does not overwrite present ownership. The 52-task board is refreshed: B05 is Complete; B06, S02, C05 and E01 are ready; E02's separate branch still requires its own integration. Main's eighteen pre-existing tracked-file deletions are preserved locally and excluded from GitHub. Final verification and publication are recorded below.

Final combined verification passes TypeScript, all 75 tests (eleven B05 cases plus twelve B07 cases), Windows packaging and the packaged two-window/native/privacy smoke test. The 52-task board has unique IDs, valid statuses/references, satisfied completed prerequisites and no dependency cycles. B05 is ready for the user-authorized main/GitHub publication; no new task is claimed.

### C05 completed claim — December 26, 2026

Owner: Codex — C05 workspace chat. User requested C05; B05/B07/A05 are complete. Isolated worktree `.cache/c05`, branch `codex/c05-workspace` preserves main deletions. Exact write scope: `packages/contracts/src/{workspace,index,projections}.ts`, `packages/persistence/src/{workspace,repositories}.ts`, `apps/desktop/main/{workspace,engine-process,index}.ts`, `apps/desktop/preload/storyteller.ts`, `apps/desktop/storyteller/{main.tsx,workspace.css}`, `tests/integration/workspace.test.ts`, `tests/e2e/desktop.spec.ts`, `docs/contracts/C05.md`, `WORK_BOARD.md`, `IMPLEMENTATION_STATUS.md`, `README.md`. Navigation does not create sessions, release reservations or advance clocks; C02/C06/C07/D01/E08 remain downstream.


C05 scope extension: `packages/contracts/src/lifecycle.ts`, `packages/engine/src/sessions.ts` for optional campaign description/cover and explicit SRD default; `packages/persistence/src/layout.ts` to allow the existing fail-closed fixed-drive probe 30 seconds under measured Windows process-start load. No bypass or permissive default is added.

The drive-probe scope also includes a five-second cache keyed by canonical root and mounted-volume device identity; failures are never cached, and a changed device during verification is rejected. This avoids repeated child-process launches during a single navigation burst.

C05 freeze integration also owns `apps/desktop/{preload/player.ts,player/main.tsx}`: a public-only freeze notification suppresses renderer selection without remounting the held map; the engine remains the independent rejection boundary. Production publication/unfreeze remains E08.

C05 packaging scope extension: `forge.config.ts` explicitly unpacks `.node` as well as `.dll` files. The fresh isolated install exposed Sharp failing to load when automatic native detection left its binary inside ASAR; the explicit pattern keeps it beside its already-unpacked runtime DLLs, with non-hidden TEMP/TMP staging (the glob skips hidden staging paths).

C05 completion evidence: `npm run check` passes TypeScript and all **83 tests** in 11 files (eight C05 cases). `npm run package` succeeds with a non-hidden temporary staging folder; verified Sharp and SQLite binaries outside ASAR. `npm run test:e2e` passes the packaged two-window test, including actual Home/tool controls, reload restoration, one Play tab, retained player canvas, frozen context/selection rejection and denied unregistered workspace access. The unauthorized-handler error in the test log is the expected negative case. Screenshot reviewed at 1280×800 logical window size; this is not the deferred G03 mixed-DPI/accessibility sign-off. `git diff --check` passes. Dependencies/lockfile versions are unchanged; an independent install and Node SQLite build isolate this checkout from changes to shared dependencies. No backup admission, editor, library, archive or production scene-publication handler is bypassed. Status: **Complete on this branch; main integration remains pending.** C07 is unlocked on this branch; C06 still requires C02/C04. No downstream task is claimed.

### C05 main/GitHub integration — December 26, 2026

User explicitly requested merging C05 into main and pushing to GitHub. Main and origin/main both started at 2f8da87; C05 implementation 2f18706 passes TypeScript, all 83 tests, Windows packaging and the extended packaged two-window/privacy smoke test. Integrate only C05 and this handoff. Preserve the eighteen existing tracked deletions and all unpublished S02 source/content/dependency/planning changes; do not publish or stage them. B06/E01/E02 remain separate integrations. No new task is claimed.

### S02 completed claim — December 26, 2026

User requested “do S02”. All listed prerequisites are Complete. Codex — S02 chat owns `packages/content/**`, `data/corrections/srd-5.2.1/**`, `tests/integration/content.test.ts`, `docs/contracts/S02.md`, S02 evidence under `docs/content/`, and integration updates to `WORK_BOARD.md`, `IMPLEMENTATION_PLAN.md`, `IMPLEMENTATION_STATUS.md`. Existing eighteen tracked deletions and unrelated work are preserved. No S03 packaging or F05 executable-mechanics completion is claimed.

### E01 completed isolated implementation — December 26, 2026

Codex — E01 chat completed implementation in commit `5acd0e6` on codex/e01-scenes in .worktrees/e01. B04/B05 are complete. Implementation writes are isolated to that checkout: contracts/projections, engine/scenes and barrel, desktop engine-process/IPC boundary, scene and packaged tests, E01 documentation/status, and one supporting fixed-drive probe timeout in persistence/layout.ts. TypeScript passes; all 81 cases verified across the full run and two isolated baseline-timeout reruns; Windows package and packaged two-window/native/privacy smoke pass. See .worktrees/e01/WORK_BOARD.md for exact paths and verification. Main-checkout deletions and concurrent S02 changes are preserved. E01 is now Complete and integrated on this board; its implementation must not be reclaimed. No E07/E08 or content implementation is claimed.


### B06 completed branch handoff — December 26, 2026

User requested B06. Codex — B06 history chat completed and committed d6678f1 on codex/b06-history in C:/stuff/dnd/.cache/b06, based on 2f8da87. The branch implements atomic/phased whole-action history, a durable journal-derived cursor, bounded conflict-aware undo/redo, redo invalidation, dependency/ABA/incoming-reference protection, recorded outcome/link/asset restoration and immutable completion seals. TypeScript and all 88 tests pass, including thirteen B06 cases. The full test run used Windows process/junction access and a local untracked preload extending the real drive-probe startup timeout from 5 to 30 seconds; no tests were skipped or storage checks mocked, and no production timeout/dependency changes were committed. World/catalog schemas stay 5/1. Contract: .cache/b06/docs/contracts/B06.md.

B06 is Complete on its isolated branch, while this main-board row remains To Do for integration. Main integration and GitHub publication were not performed because S02/E01 are active and main has concurrent content/dependency changes plus its eighteen original deletions. Preserve those changes and merge the board/status evidence when integrating. B08/F01 become prerequisite-ready only after B06 is integrated into their base. No downstream task is claimed. The B06 branch is clean and contains only the reviewed implementation, tests and documentation.

### S02 completion evidence — December 26, 2026

Codex — S02 chat completed the claimed adapter/correction/diagnostic scope in the local main checkout. `packages/content` maps all 46 source models and 6,887 original rows, plus 182 officially attributed additions, into 7,069 records with deterministic UUIDs, immutable generation/dependency revisions, original fixtures, source metadata and separate data/mechanics/test availability. The overlay has fourteen field corrections, three annotations and eleven retained invalid weapon variants; all 240 printed class-level rows reconcile. All typed/generic references resolve, with fifteen deliberately excluded image links. Forty-six fractional prices retain source strings and require explicit authored whole-gold valuations. No missing indexed printed heading, malformed row or invalid field mapping is hidden.

Verification passes TypeScript in the isolated review copy and **all 93 integration/geometry tests** (75 existing plus 18 S02). Tests ran sequentially with ordinary Windows junction access to avoid sandbox restrictions and drive-probe contention; no production timeout or unrelated implementation was changed. Offline snapshot/catalog audits, all six snapshot tests, overlay preimage checks, deterministic normalization verification and exact comparison of all 182 added excerpts against the hash-pinned official PDF pass. See [S02 contract](docs/contracts/S02.md), [normalization report](docs/content/normalization-report.json), and [overlay attribution/verification](data/corrections/srd-5.2.1/README.md).

S02 is **Complete** for its adapter/correction/diagnostic acceptance contract. The dataset remains explicitly **not baseline-complete**: full field/prose parity outside the reviewed bounded cases remains pending in `docs/content/baseline-review.json`. S03 must supply reviewed, hash-bound evidence and pass `assertBaselineComplete` before shipping a complete 5.2.1 bundle. S03 packaging, D01 installation and F05 executable mechanics are not claimed. Existing eighteen tracked deletions, E01's worktree/claim and unrelated local output remain untouched. No Git commit or publication is included in this task.

### S03 implementation claim and handoff — December 26, 2026

User requested “do S03”. S02 is Complete. Codex — S03 chat owns `packages/content/**` (bundle schemas, build/load/update tooling and generated artifacts), `tests/integration/content-bundle.test.ts`, S03 parity/packaging evidence under `docs/content/**`, `docs/contracts/S03.md`, and task-specific root script/status/board updates. Source corrections may be extended only with attributable exact preimages when parity work establishes a concrete defect. Preserve S02 work, eighteen original tracked deletions and independent B06/E01/E02 branches. Do not bypass the pending semantic-parity gate or mark an incomplete bundle baseline-complete.

### B06 implementation and main integration — December 26, 2026


Completion evidence: TypeScript and all 88 tests pass, including thirteen B06 cases covering linked multi-record reversal, durable phases/cursor, bounds, external/ABA/dependent-reference conflicts, redo invalidation, exact asset/link creation/deletion, campaign timers and completion seals/retries/checkpoint prefixes. Full verification used Windows process/junction access and an untracked preload extending only the real drive probe's startup timeout from 5 to 30 seconds, inherited by child processes; no skipped tests, mocked storage checks, shipped timeout changes or dependency changes. Schema versions remain 5/1. See `docs/contracts/B06.md` for consumer limits. B06 is Complete and integrated after implementation review; integration preserves S02/E01 work plus the original eighteen deletions. B08/F01 are unlocked only where B06 is integrated. The desktop fixture and all downstream tasks remain unchanged.

Owner: Codex — B06 history chat. User requested B06. Branch codex/b06-history, isolated worktree .cache/b06, based on 2f8da87. Write scope: packages/contracts/src/envelopes.ts; packages/engine/src/{session-history,index}.ts; packages/persistence/src/{session-history,commands,repositories,lifecycle,index}.ts; tests/integration/session-history.test.ts; docs/contracts/B06.md; WORK_BOARD.md; IMPLEMENTATION_STATUS.md; IMPLEMENTATION_PLAN.md. Existing main-checkout deletions remain untouched. No downstream task is claimed.


Integration authorization: the user explicitly requested merging B06 into main, updating GitHub and the TODO board, while preserving S02/E01. B06 is now integrated; its earlier branch-pending statements above are historical. Main checkout deletions, unpublished S02/S03 source, dependency/planning changes and independently owned E01/E02 work remain preserved. Only B06 and its integration reconciliation are published. B08 and F01 are now prerequisite-ready; no downstream task is claimed.

Combined integration verification: TypeScript and all 96 tests pass on B06 plus C05/main, using the actual C05 storage checks and ordinary Windows junction access. No temporary timeout preload was needed. The implementation merge preserves C05 workspace state/navigation and leaves E01's independently owned reconciliation untouched. Main must fast-forward only from the captured base; preserve unpublished S02/S03 overlays and original deletions.

### E01 completed claim — December 26, 2026

Codex — this chat owns E01 on codex/e01-scenes in .worktrees/e01. B04/B05 prerequisites are complete. Exact write scope: packages/contracts/src/projections.ts, packages/engine/src/index.ts and scenes.ts, apps/desktop/main/engine-process.ts and ipc-boundary.ts, tests/integration/scenes.test.ts and ipc-boundary.test.ts, tests/e2e/desktop.spec.ts, docs/contracts/E01.md, README.md, IMPLEMENTATION_STATUS.md, IMPLEMENTATION_PLAN.md and WORK_BOARD.md. Evidence: consistent canonical scene queries, separate allowlisted private/public DTOs, fail-closed disclosure, monotonic scene epochs and stale/world input rejection, unit/integration and packaged checks. Existing main-checkout deletions remain untouched. E07 geometry and E08 lifecycle stay out of scope. Supporting scope amendment: packages/persistence/src/layout.ts permits 15 seconds for the existing real Windows fixed-drive probe; repeated host PowerShell startup above five seconds blocked verification even with one worker. The fixed-drive validation and fail-closed result are unchanged.

Completion evidence: TypeScript passes; all 81 tests verified (79 in the full run, with two pre-existing 30-second storage timeouts passing isolated rerun), including six new E01 cases. Windows packaging and the packaged two-window/native/privacy smoke test pass. Packaging must use a plain temporary path outside hidden directories; the first hidden-temp build retained native files inside the archive, and the plain-path rebuild passed without dependency/build configuration changes. Failed projections retain the last good scene; visible unknown identities and party-only HP are filtered in both direct and IPC snapshots; stale world/epoch/revision/context and hidden IDs are rejected. World/catalog schemas remain 5/1. See [E01 contract](docs/contracts/E01.md) and [implementation evidence](IMPLEMENTATION_STATUS.md). E01 is Complete and integrated into main; no downstream task is claimed.

### E01 main integration — December 26, 2026

User requested merging E01 into main, pushing GitHub and updating this board while preserving existing changes. Implementation `5acd0e6` is reconciled with the concurrently published C05 integration `d29cf55`. Both implementations are retained. Workspace switches now freeze E01’s retained filtered scene through the same authority, advance its epoch and synchronize private/public identities; old live and current frozen selection are rejected. C05’s thirty-second fixed-drive verification and device-bound cache are retained. TypeScript and all **90 tests** pass on the combined checkout, including seven E01 cases and eight C05 cases. Existing local S02/S03 content work, planning edits and eighteen tracked deletions are preserved separately and excluded from publication. E04/E07/E08 retain their other prerequisites. No unrelated task is claimed.

Final combined verification: TypeScript and all 90 tests pass; Windows packaging and the extended packaged two-window/native/privacy test pass (5.8 seconds). The expected denied-workspace-sender message is the negative authorization case.

Final main reconciliation: E01 retains published B06 `4e30f66`/`d6678f1` and C05 `d29cf55`/`2f18706`. TypeScript and all **103 tests** in thirteen files pass on this combined base. B08, F01 and C07 remain prerequisite-ready; E01 is Complete. Existing S02/S03 overlays and eighteen tracked deletions are preserved outside publication.

Final package verification on the E01/B06/C05 base passes: Windows package and packaged two-window/native/privacy smoke (13.0 seconds).

### S03 bundling implemented; full parity outstanding — December 26, 2026

Codex — S03 chat implemented deterministic category-sharded generation, byte/hash manifests, original inventory/provenance, offline license/attribution/change notices, immutable directory publication and a strict offline decoder that reconstructs normalized data from retained sources. Version retention/import deduplication, frozen exact-revision lookup and read-only semantic/revision-only update diffs are implemented without world/editor mutations. Adapter revision `open5e/srd-2024@2` fixes JSON-object-order-dependent mixed-component output. Overlay `srd-5.2.1@2` adds 78 attributed spell material corrections (26 consumption flags and 52 single-price GP lower bounds), for 92 corrections total; raw snapshot bytes are unchanged.

Current review generation: `bf108d8487992834ebd596afe70eddebf032dc403b9e70f8c21c4f4d69ba89bc`. It contains 7,069 records in all 46 models, 57 files and 27,706,696 bytes, with one hashed regression sample per model. The actual seed build/check and default seed load/retention/access remain rejected. No `generated/release` artifact, desktop installation, live NPC creation or F05 mechanics is produced.

Verification: full TypeScript and **134 integration/geometry tests in 15 files pass** in an isolated copy of integrated main `e1361ee`, preserving the eighteen main-checkout deletions. This includes 18 S02 and 13 S03 cases plus the 103 integrated application/geometry cases. A final targeted content rerun checks the explicit numeric material-cost boundary. Independent snapshot/catalog audits, six snapshot tests, overlay preimage verification, all 182 official-PDF excerpt checks, deterministic generated-bundle inspection and a child-process load forbidding source reads/network calls pass. A fully bound synthetic approval is tested only in memory; it never changes the real pending review or creates a release artifact.

S03 is returned to **To Do**, not Complete: all 339 spell headers have 3,442 bounded comparisons with zero remaining compared-field failures, but four multi-component material cases remain unresolved (Astral Projection, Clone, Legend Lore and Secret Chest). Full spell-body/targeting/casting-option, creature/stat/variant, table-equipment, origin/creation and enclosing toolbox/magic-item/monster prose parity remains outstanding. These are substantive remaining acceptance tasks; no user approval or boolean can substitute for performing them. See [S03 contract](docs/contracts/S03.md), [bundle report](docs/content/s03-bundle-report.json), [spell audit](docs/content/s03-spell-parity.json), and [pending baseline review](docs/content/baseline-review.json). D01 remains gated on S03. No live S03 owner is left running after this handoff; original deletions and independent integrations are preserved, and no Git publication is included.

### S03 continuation claim — December 26, 2026

User renewed “do s03”. Codex — this S03 continuation chat resumes the existing `packages/content/**`, correction/provenance and parity-audit paths, S03 integration tests and task-specific status documents. Implement the four exact multi-component mappings, then continue definition/stat/prose comparisons and attributable corrections. Existing eighteen tracked deletions and all prior local work remain preserved. No relaxation of the source-parity release gate is authorized or implied.


### S03 continuation verification and remaining handoff — December 26, 2026

Codex — S03 continuation chat completed the reviewed continuation scope locally. Current immutable review generation is `60d8f25ee79fe5dae586165e8d8937c13fd42ccb08a2f22f2dcae7ccd27c044c`, normalization revision `384b0766a5a8455556e0e4c1e07ff24d5909290882f67d71e77d12adbbd175d6`: **7,075 records, 46 models, 65 files, 41,079,532 bytes**. The raw 6,887-row pin is unchanged. Record/adapter/overlay revisions are `dnd/content-record@2`, `open5e/srd-2024@3` and `srd-5.2.1@4`. The correction register contains **1,970 field overlays, 375 annotations and 188 additions**; overlays include omitted metadata and presentation canonicalization as well as factual errors.

Nine independent, revision-bound reports supply **32,058 passing comparisons**, zero failures and zero unresolved extraction cases within their declared scopes. The four material mappings are complete, with per-target/per-casting quantities and partial consumption. Spell descriptions/upgrades, four linked summoned stat blocks, 331 full creature descriptions, core stats/classifications/defenses/senses/skills/language display/size choices, 1,318 actions/traits and 390 attack projections are reconciled. Weapon/armor tables and properties, 99 indexed equipment definitions, complete backgrounds/species/feats and all their child descriptions/names, 232 class level-feature bodies/initial grants, twelve core-trait tables/base-class abilities/saves/hit dice, eight class spell lists and both Metamagic/Invocation sections are compared. Explicit physical table reconstruction prevents Elf/Tiefling tables and class sidebars from being attached to unrelated definitions.

Concrete fixes include missing creature physical resistances and vulnerabilities/condition immunities; conditional Archmage defenses; Panther Stealth; 61 size fields and 35 additional size-choice annotations; tool DCs/crafting lists, Antitoxin text and the visually inspected 1½-pint bottle; restricted Epic Boon ability choices; Fighter/Monk save proficiencies and all missing primary abilities; truncated Druid spell-list text; omitted Fighter feature clauses; Rogue's level-10 improvement; missing Bard Subclass/Deflect Attacks level-three grants; and Dragon Companion's level-18 grant. All changed fields retain exact original preimage hashes, page/PDF attribution and source values.

Final verification passes TypeScript and **all 138 integration/geometry tests in 15 files** on the isolated integrated-main `e1361ee` copy with these content overlays: 103 existing application/geometry cases, eighteen S02 cases and seventeen S03 cases. All six snapshot tests, independent source hash/identity verification, correction preimage checks and official-PDF excerpt comparisons pass. Deterministic review build/check, offline bundle inspection, all-category fixtures and the child-process source/network-independent load pass. The actual default seed check remains rejected, and no `generated/release` artifact exists. Intermediate generations were preserved in ignored `.cache/s03/intermediate-bundles`; only the current generation remains under generated/review.

**S03 is still not Complete and is returned to To Do with no live owner after this handoff.** Remaining acceptance work is explicit in [baseline-review.json](docs/content/baseline-review.json): inferred spell targeting/shape/casting-option metadata; creature language-ID/subtype/armor-detail/normal-sight/weight projections; other equipment tables; magic-item variant/property coverage; repeated class grants and 98 column placeholders; general class/character-creation and enclosing rules prose. These are substantive source checks, not a request for user approval or permission to flip a review boolean. Complete those reviews/corrections, regenerate all hash-bound evidence, pass the real baseline-complete seed path and only then close S03/unlock D01. Existing eighteen tracked deletions, S02 work and B06/C05/E01 integrations remain preserved. No commit, push, desktop seed installation, world/NPC creation or F05 mechanics is included.


### S03 spell-options continuation claim — December 26, 2026

User requested continuation. Codex — S03 spell-options continuation resumes the existing content/correction/audit/bundle/test/status scope. Compare inferred spell and casting-option projections against the independently extracted official definitions; retain explicit unresolved cases and the baseline gate. Preserve existing eighteen tracked deletions and all independent integrations.


### S03 spell/header and creature-projection continuation handoff — December 26, 2026

User requested continuation, interrupted and resumed the same work. Codex — S03 spell-options continuation completed the bounded checks/corrections below in the existing local content scope. The current immutable review generation is `df511428c228675b00895ed5ba6f5803c2114dce5e39be79c4f2bacb82450ea5`, normalization revision `01e1a58681391f94763fab57bcff8f1c3d052d2cabc2d432a5da42a53fc1de00`: **7,080 records across 46 models, 66 files, 42,910,897 bytes**. Original source rows remain 6,887. Adapter/overlay revisions are `open5e/srd-2024@4` / `srd-5.2.1@5`; record schema remains `dnd/content-record@2`. The register has **3,116 field overlays, 375 annotations and 193 additions**. Numerical changes include source-default/format corrections and explicit unknowns, not only distinct mechanics defects.

Ten revision-bound source reports now supply **37,621 passing comparisons** with no failures or unresolved extraction cases in their stated scopes. Spell headers cover all 339 complete casting-time choices/triggers, reaction conditions, maximum durations, textual/numeric ranges and mile conversion: 5,145 comparisons. The new option report supplies 1,546 checks for exact inventories across 124 upgrade sections, all 682 option-level bounds, every populated projection/summary and five base count projections. It corrects Bane/Bless base and higher-level counts, Disintegrate's missing +40, ambiguous Aid totals, Geas's precise level-nine ending condition, twenty casting-time fields and Freedom of Movement's nonnumeric range unit. Geas's 365-day tier is preserved; the already-correct 366-day Mass Suggestion/Planar Binding tiers are not changed. Primary damage, healing, projectile counts and creation-only branches are distinguished in the evidence; complete target semantics and missing/null overrides remain unreviewed.

The creature report now supplies 22,844 comparisons. It records all 91 printed subtype tags, maps unspecified weight/ordinary-sight numeric limit/armor-source labels to null for all 331 creatures, and verifies full named-language associations. Twelve associations are corrected; five missing explicitly listed language identities are attributed additions. Their unknown scripts, secrecy and exotic flags are absent, not invented. Full language prose preserves understood-only clauses, dialects, universal All and unspecified choices. Source defaults remain unchanged in the original fixtures. The adapter's closed field contracts explicitly admit these unknown values/subtypes; all other contracts remain strict. Creature action recharge/form/attack classification/target fields remain separate parity work.

The Python evidence writers now explicitly emit UTF-8 with LF, matching their scoped Git attributes. The correction register and field-contract bytes are LF, and Git clean-filter hashes equal raw-byte hashes for the current correction/contracts/source-evidence inputs. This prevents a Windows check-in from invalidating the byte-bound evidence. A regression asserts LF receipts as part of the existing determinism case.

Verification passes TypeScript and **all 140 integration/geometry tests in fifteen files** on isolated integrated main `e1361ee` with current content overlays: 103 application/geometry, eighteen S02 and nineteen S03 cases. All six snapshot tests, immutable raw hash/identity checks, 3,116 correction preimages, 193 attributed additions and all official-PDF excerpt checks pass. Deterministic review generation/check, offline decoder/all-category fixtures and the source/network-independent child-process load pass. The actual default seed check remains rejected and there is no release artifact. Only the current generation remains under generated/review; intermediate generations are preserved in ignored cache. The eighteen pre-existing tracked deletions and all independent integrations remain untouched. No commit/push, desktop seed installation or executable mechanics is included.

S03 returns to **To Do**, with no live owner after this handoff. The real baseline review remains pending. Next acceptance work: spell targeting/shape/base roll/save projections and null option-override completeness; creature action recharge/form/attack classification/target metadata; other equipment tables; magic-item variant/property coverage; repeated class grants and 98 column placeholders; general class/creation and enclosing rules prose. See [the current pending review](docs/content/baseline-review.json) and [S03 contract](docs/contracts/S03.md). A passing bounded report does not approve these remaining scopes; complete them before creating a baseline-complete seed and unlocking D01.


### S03 action-metadata continuation claim — December 26, 2026

User requested continuation. Codex — S03 action-metadata continuation resumes the existing content/correction/audit/bundle/test/status scope to reconcile remaining creature action metadata and continue remaining parity work. Preserve the pending baseline gate, existing eighteen tracked deletions and all independent integrations.

### S03 completion claim — continued user authorization

The user requested “keep going until S03 is complete” and renewed “continue”. Codex — S03 completion owns the existing content/correction/audit/bundle/test scope and its task-specific status documents, including source-evidence helpers and the final review receipts. All original eighteen tracked deletions, `.worktrees/`, and independent B06/C05/E01 integrations remain preserved. S03 remains Active until the real default seed build/load and final regression evidence pass; no downstream task is claimed.


### S03 final acceptance — December 26, 2026

S03 is **Complete locally** — December 26, 2026. The approved production seed is `1c1e9da59715c5dd4c9568b0652a3560719caa3236770eedacc1df58434597be`: **7,107 records, 46 models, 99 files and 105,449,086 bytes**. Adapter `open5e/srd-2024@9` / overlay `srd-5.2.1@12` retain 6,887 unchanged originals, 15,374 guarded overlays, 403 annotations and 220 attributed additions. Twenty hash-bound source reports pass **76,459 comparisons** and all **45 generic cross-reference anchors**; the real baseline attestation is reviewed. Independent PDF/preimage checks, default production build/load and idempotent byte verification pass.

TypeScript, all **147 integration/geometry tests in fifteen files** and six snapshot tests pass. The full run passed 144 cases; three stale assertions in the bundle file were corrected (original grant provenance, expanded comparison count and model-qualified identity), then all 26 cases in that file passed. The suite includes a standalone default seed load with source reads and networking forbidden. Verification uses `.cache/s03/verification` to preserve the eighteen original tracked deletions and independent B06/C05/E01 integrations. Earlier development generations remain in ignored `.cache/s03/intermediate-bundles`.

See [S03 acceptance contract](docs/contracts/S03.md), [source review](docs/content/S03_PARITY_REVIEW.md), [attestation](docs/content/baseline-review.json) and [production bundle report](docs/content/s03-bundle-report.json). This satisfies D01's S03 dependency; C07 and D01's other prerequisites remain. F05 executable mechanics, durable installation and editor integration retain their separate scope. No commit, push or deployment is included.

All earlier S03 To Do/pending/review-only handoffs above are historical and superseded by this final acceptance. Existing downstream ownership and publication boundaries remain in force.


### S02/S03 Git publication and next tasks

The user requested “update git and TODO and list what is next”. Publish the completed S02/S03 implementation, reviewed production seed, source/correction evidence, regression fixtures and current status documents on main. Preserve all eighteen original tracked deletions and `.worktrees/`; exclude Python caches and temporary verification output. The earlier no-publication statements describe the implementation scope before this new authorization.

Recommended next: **C07**, global library/campaign-copy/update workflows (B03/B07/C05 complete), then **D01**, editors and bundled-data integration, and **D02**, saved location/area templates. Independent ready work is **B08**, recovery of in-flight work, and **F01**, initiative/actions/resources. **E02** already has a separate completed branch; integrate and verify it before changing its main-board status. No downstream implementation is claimed by this publication.


### E02 integration coordination — December 28, 2026

User requested “integrate E02”. Codex — E02 integration owns `.cache/e02-integration` on `codex/e02-main-integration`, based on published main `dadaa74`. Merge `codex/e02-image-tiles` (`2aac527`) and validate combined TypeScript, all 158 tests, Windows packaging and packaged smoke. Main C07 changes and its Active claim appeared during validation; they must remain unpublished and intact. Shared `apps/desktop/main/index.ts` and task-status edits will be reconciled with those live changes at integration. Preserve all eighteen original tracked deletions. No C07 implementation is claimed by E02.
## E02 integration claim (completed below)

User requested integration of completed `codex/e02-image-tiles` (`2aac527`, implementation `8981a63`) into current main, retaining S02/S03 and B06/C05/E01. Codex owns this isolated integration checkout, E02 conflict resolution and combined verification/status updates. Preserve all eighteen original main-checkout deletions and existing worktrees. E02 remains pending main acceptance until combined TypeScript, source tests, Windows packaging and packaged smoke checks pass.


### E02 final integration acceptance — December 28, 2026

E02 is **Complete and integrated** from `codex/e02-image-tiles` (`2aac527`, implementation `8981a63`) with published S02/S03 main `dadaa74`. The host retains C05 workspace actions and E01 role/frozen-scene enforcement while adding the native pyramid worker, synthetic tile protocol and bounded viewport renderer. The merged packaged regression uses the tiled renderer through workspace switching and retains the held player canvas.

Combined validation passes TypeScript, **all 158 tests in sixteen files**, Windows packaging and the packaged two-window/native/tile/privacy/workspace smoke test (10.8 seconds; runner 12.7 seconds). The expected unauthorized-workspace-sender message is a negative test. The final package uses a plain temporary directory so sharp/libvips native libraries are unpacked; the initial hidden-temp build was replaced. No dependency, database-schema or production timeout changes are needed. G03 retains physical mixed-monitor/4K performance certification.

Main's eighteen original tracked deletions remain deleted. Concurrent C07 implementation and its Active claim remain unpublished and preserved, including shared host/board edits. C07 is separately owned; D01/D02 remain gated on C07, and E03 remains gated on D02. B08 and F01 remain prerequisite-ready. See [E02 contract](docs/contracts/E02.md).

### B08 completed branch handoff — December 28, 2026

B08 implementation is complete and reviewed on clean branch `codex/b08-recovery` at `0055280`, based on `dadaa74`, in `C:/stuff/dnd/.cache/b08`. Main's row remains To Do for integration; B08-dependent tasks are not unlocked on main yet. This handoff records no active implementation owner and does not claim downstream work.

World schema 6 adds append-only recovery phases/choices, fingerprint-checked pending-command reconciliation, journal-backed open-action discovery, resumable hash-verified original imports and explicit safe orphan-leaf cleanup. Catalog schema remains 1. Trusted synchronous maintenance shares command ordering. See [.cache/b08/docs/contracts/B08.md](.cache/b08/docs/contracts/B08.md) for the consumer contract and exact scope.

TypeScript passes. All 15 recovery cases pass, including four child-process exits at command/publication boundaries and Windows junction/hard-link protection. Full regression passed 161/162; the existing default seed load exceeded its 5-second test deadline, then passed the targeted retry with a 60-second CLI timeout (10.055 seconds). All 162 distinct cases are verified; no test/production defaults or dependencies changed. Branch diff checks pass and its worktree is clean. Main's eighteen original deletions and concurrent C07/E02 changes remain preserved. Integrate the world-schema migration with other persistence consumers before publication.

### C07 final local acceptance — December 28, 2026

C07 is **Complete locally**, validated with integrated E02 main `981e775`. The durable private Library provides six categories, immutable reusable versions, explicit campaign copies with transitive dependency/original previews, Update Available with nested three-way merge and individual Keep Local/Use Incoming conflicts, and previewed Publish Back. Source/campaign expectations and frozen retry commands prevent stale or duplicate writes. Built-in publication creates a custom identity; old versions/assets/provenance remain retained. Generated creatures, encounters, placements, clocks and historical states are untouched. World-owned snapshots/originals survive loss of the global library and independent full-world directory copying.

TypeScript, the combined **177 tests in seventeen files**, final **19 C07 cases**, Windows packaging and **both packaged two-window/native/tile/privacy/workspace/library smoke tests** pass (23.2 seconds; 11.6/7.3 seconds individually). Tests include process-exit rollback, dependency cycles/version pinning, local/incoming conflicts, missing/unsupported/corrupt sources/assets, concurrent publication, retry replay and immutable baseline/provenance enforcement. Packaged reload testing caught and fixed an unsaved-work guard incorrectly covering read-only library loading; only pending Apply operations now block unloading. The final Library screenshot was inspected. Serial full regression uses a 30-second CLI allowance and normal junction access after the parallel sandbox run encountered existing timeouts/junction restrictions; no default timeout or dependency changes were made.

See [C07 contract](docs/contracts/C07.md) and [implementation status](IMPLEMENTATION_STATUS.md). `.cache/c07/verification` reconstructs the current integrated base plus C07 while preserving all eighteen original tracked deletions and unrelated concurrent E02/B08 work. No commit, push, deployment, archive implementation or downstream task is included. D01/D02 are ready on this local working base; D01 owns typed authoring and reviewed S03 seed integration. Production libraries remain empty until that integration; fixtures are test-only. Earlier C07-next and D01/D02-gated notes are superseded by this local acceptance.


### C07 Git publication and next tasks — December 28, 2026

The user requested “update git and todo and tell me whats next”, authorizing publication of the completed C07 implementation and status documents to main/GitHub. Local main and origin/main both started at `981e775`. Publish only the sixteen C07 code/test/contract/status paths; preserve eighteen existing tracked deletions, `.worktrees/`, Python caches and all unrelated local work. Code/test content matches final acceptance, apart from EOF whitespace normalization. Existing acceptance remains TypeScript, 177 combined tests in seventeen files, nineteen final C07 cases, Windows packaging and two packaged smoke tests (23.2 seconds). No new implementation, dependency change or deployment is included. This publication supersedes the earlier local-only/no-publication C07 statements.

Recommended next: **D01**, typed images/items/entities/presets/variants/spells/options editors with reviewed S03 seed integration. **D02**, saved location/area templates, is also ready and unlocks D03/E03. Independently, integrate completed **B08** branch `0055280` with the current base to unlock **C01** backups; **F01** initiative/actions/resources is ready. B08 remains To Do on main until its separate integration and migration checks pass. No downstream task is claimed.

### B08 final main integration — December 28, 2026

User explicitly authorized merging B08 into main and updating GitHub and the TODO board. B08 `0055280` is integrated with E02 `981e775` and newly committed C07 `375630a`. World/catalog schemas are 6/1. The B08 code merges without conflicts; document reconciliation retains the completed E02/C07 histories. Earlier B08 branch-pending statements are historical and superseded. C01 is prerequisite-ready; F03 still requires F02. All eighteen original local deletions and unrelated worktrees/caches are preserved. No downstream task is claimed.

Combined integration validation passes TypeScript and all 173 regression tests in seventeen files on the B08/E02 base, plus all 19 C07 library cases against the exact combined code (192 distinct cases). Verification uses serial workers, normal Windows junction/child-process access, and a 60-second CLI test/hook allowance for the existing large content tests; production/test defaults and dependencies are unchanged. This source/storage integration does not repeat E02/C07 packaged acceptance or claim new UI/physical-monitor certification.

### F01 completed claim — December 28, 2026

Codex — this chat owns `codex/f01-rules` in `.worktrees/f01`, based on `dadaa74`. B01/B05/B06 are Complete. Write scope: `packages/contracts/src/{rules,lifecycle,envelopes,index}.ts`, `packages/domain/src/{rules,index}.ts`, `packages/engine/src/{rules,sessions,index}.ts`, `packages/persistence/src/lifecycle.ts`, `tests/integration/rules.test.ts`, `docs/contracts/F01.md`, WORK_BOARD.md, IMPLEMENTATION_PLAN.md and IMPLEMENTATION_STATUS.md. Preserve the main checkout's eighteen tracked deletions and independent E02 work. No downstream task, publication or merge is claimed.

Completion evidence: strict commands and canonical ledgers implement app/manual initiative, explicit ties/order, zero-HP skip/removal, editable queues with acted-turn preservation, reaction/turn allowance refresh, finite/unlimited canonical resources, warning-only overspending, fractional movement cost fixtures and explicit six-second rounds. Seconds follow only their campaign and tick inactive shared entities; turn triggers remain for F02. B06 groups restore linked spending/targets/timers and recorded rolls through undo/redo, restart and idempotent retries, with external-conflict protection. Encounter ownership, completed-state freezing and durable links are enforced transactionally.

TypeScript and all **168 integration/geometry tests in sixteen files** are verified: the full run passed 167, and the existing large seed-load test passed an isolated rerun with `--testTimeout=60000` after exceeding its default five-second deadline. All **21 F01 cases** also pass independently. Tests ran serially with Windows junction access; exact LF source/generated bytes were restored in this isolated worktree after the initial checkout's CRLF conversion caused hash failures. No source assertions, production timeouts, dependencies or schema versions changed. `git diff --check` passes. See [F01 contract](docs/contracts/F01.md). Status is **Complete locally**, reviewed on this branch; main integration/publication and production Play UI remain separate. Main's concurrent C07 work and original deletions remain untouched.

### F01 main integration — December 28, 2026

The user authorized merging F01 into main and pushing GitHub while preserving C07 and existing deletions. Source `e100f0b` is merged with E02 main `981e775`, published C07 `375630a` and concurrently published B08 main `26caf87`. All code merges cleanly; shared status documents retain each task's acceptance evidence. F01 is Complete and integrated; earlier local-only/pending statements are historical. F02 is prerequisite-ready. Existing C07 source and B08 world-schema-6 recovery are retained.

TypeScript and all **179 E02/F01 tests in seventeen files** pass with normal Windows access and a 30-second CLI allowance. The exact C07/E02/F01 merge passes TypeScript and **59 rules/library/tile/workspace cases**, including all 21 F01 and 19 C07 cases. The exact final B08/C07/E02/F01 tree passes TypeScript and all **108 rules/library/tiles/workspace/recovery/commands/sessions/history cases in eight files**, including all 21 F01, 19 C07 and 15 B08 cases, with a 60-second runner-only allowance. C07/B08 code remains identical to published main. No production defaults, dependencies or content change; F01 adds no migration and retains B08's schema 6. All eighteen original main-checkout deletions remain unstaged local deletions, excluded from publication. No deployment or downstream task is included.
