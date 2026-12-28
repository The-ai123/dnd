# Built-in D&D dataset plan

Status: S01/S02 acquisition and normalization are implemented. S03 source review and the production offline seed pass; final regression evidence is recorded in [S03 acceptance](docs/contracts/S03.md). This is build-time bundled content work; C07/D01 own durable installation and editor integration. The application has no runtime source API dependency.

Scheduling clarification, October 27: the user considered moving S01 after MVP, then allowed acquisition/data-dependent work to remain in MVP after its catalog/editor/progression/automation dependencies were explained. Retain S01 → A02/S02 → S03 and the existing downstream gates; no source-independent MVP split was applied. S01 may follow independent foundation planning, but must finish before the source-dependent catalog milestones. This note does not authorize downloading data during A05 functional planning.

## Current S03 acceptance

S03 is **Complete locally** — December 26, 2026. The approved production seed is `1c1e9da59715c5dd4c9568b0652a3560719caa3236770eedacc1df58434597be`: **7,107 records, 46 models, 99 files and 105,449,086 bytes**. Adapter `open5e/srd-2024@9` / overlay `srd-5.2.1@12` retain 6,887 unchanged originals, 15,374 guarded overlays, 403 annotations and 220 attributed additions. Twenty hash-bound source reports pass **76,459 comparisons** and all **45 generic cross-reference anchors**; the real baseline attestation is reviewed. Independent PDF/preimage checks, default production build/load and idempotent byte verification pass.

TypeScript, all **147 integration/geometry tests in fifteen files** and six snapshot tests pass. The full run passed 144 cases; three stale assertions in the bundle file were corrected (original grant provenance, expanded comparison count and model-qualified identity), then all 26 cases in that file passed. The suite includes a standalone default seed load with source reads and networking forbidden. Verification uses `.cache/s03/verification` to preserve the eighteen original tracked deletions and independent B06/C05/E01 integrations. Earlier development generations remain in ignored `.cache/s03/intermediate-bundles`.

See [S03 acceptance contract](docs/contracts/S03.md), [source review](docs/content/S03_PARITY_REVIEW.md), [attestation](docs/content/baseline-review.json) and [production bundle report](docs/content/s03-bundle-report.json). This satisfies D01's S03 dependency; C07 and D01's other prerequisites remain. F05 executable mechanics, durable installation and editor integration retain their separate scope. No commit, push or deployment is included.

## Source and boundaries

- Acquire published machine-readable JSON from the [Open5e repository's 2024 SRD directory](https://github.com/open5e/open5e-api/tree/staging/data/v2/wizards-of-the-coast/srd-2024). Use Git or a published repository archive; do not scrape reference webpages or parse site HTML to acquire records.
- The source has creature/actions/traits, spells, classes/features, species/traits, backgrounds, feats, conditions/rules, equipment and other structured files. Enumerate actual files/records after pinning; do not invent counts or claim completeness from filenames.
- [Open5e API documentation](https://open5e.com/api-docs) supports `srd-2024` source filtering, but normal app operation/builds from a checked-in snapshot must not depend on a live API.
- Exact source location today is on a mutable `staging` branch. Select and record a full immutable commit SHA before ingestion. Record retrieval date, file hashes, document keys, content version and all transformation revisions.
- [Source document metadata](https://raw.githubusercontent.com/open5e/open5e-api/staging/data/v2/wizards-of-the-coast/srd-2024/Document.json) identifies SRD **5.2**, `srd-2024`, `5e-2024`, and `cc-by-40`. This does not establish exact **5.2.1** parity. Audit against the [official SRD 5.2.1](https://www.dndbeyond.com/srd) and record corrections/missing entries explicitly.
- Keep required attribution/license material with the dataset and generated bundle. Distinguish Open5e software licensing from the selected SRD content's license. Do not import all Open5e third-party content just because it is in the same repository.
- This supplies the approved SRD subset, not every rulebook, official artwork, or adventure content. Images/portraits are not assumed to be licensed by a rules-data license.

## Ingestion pipeline

1. **S01 — pin and audit raw snapshot:** select commit; acquire only intended source/dependencies/licenses; preserve raw JSON unchanged; inventory IDs/counts; verify source provenance and 5.2.1 differences. Complete source audit before claiming patched-version coverage.
2. **A02 — coverage catalog, split November 9:** A02A is the completed working inventory, proposed availability policy, printed-heading comparison and seeded acceptance cases in `docs/content/CONTENT_COVERAGE.md`. S02 and F04 consume this groundwork once their other prerequisites are complete. A02B now supplies category/variant reconciliation, mixed-effect scope review and full-definition/per-entry acceptance requirements, with 870 concrete cases across all 814 entries and explicit Metamagic/invocation cases. F05 requires A02B. S03 retains its S02 dependency and baseline-completeness checks. Parent A02 completes after both children and integration.
3. **S02 — normalize through a versioned adapter:** map upstream fixture-shaped JSON into our validated content schemas. Resolve cross-file references; preserve original IDs/source links/versions and rich text. Emit structured diagnostics for missing references, invalid values, duplicate IDs, ambiguous mechanics and unsupported behavior.
4. **S03 — validate and package:** reproducibly generate an offline bundle plus manifest and attribution. Test counts/references against the pinned inventory, idempotence, representative samples in every category and explicit 5.2.1 corrections. Do not quietly discard upstream fields or unresolved records.
5. **C07 / D01 — install into libraries/editors:** seed immutable built-in definitions and creature/item presets, not canonical live world NPCs. Existing canonical entities are created/referenced explicitly by the user. Custom definitions remain editable/versioned; source updates use the approved explicit update workflow.
6. **F05 — mechanics implementation:** map enabled records to trusted handlers/DSL and acceptance fixtures. Imported spell descriptions are not executable automation. `data mapped`, `mechanics implemented`, `tests passed` and `deferred with reason` must remain separately inspectable coverage fields.

## Implemented content artifacts

```text
data/upstream/open5e/<commit>/...       # selected raw JSON, license and source manifest
data/corrections/srd-5.2.1/...          # attributable, reviewed patch-parity corrections
packages/content/src/adapters/open5e/ # pure, versioned normalization adapter
packages/content/generated/...         # deterministic validated bundled definitions
docs/content/CONTENT_INVENTORY.md       # actual pinned inventory, category/count/reference audit
docs/content/CONTENT_COVERAGE.md        # per-entry data/mechanics/acceptance/exclusion status
```

Exact schema fields and output filenames follow A01/A05/B01; these paths establish ownership boundaries rather than prematurely defining data models. Add content dependency/correction provenance to the archive/replay format so future updates cannot rewrite historical behavior.

A05 valuation boundary: product item/shop valuations use nonnegative integer gold and may explicitly price bundles. Preserve upstream price/unit metadata and provenance unchanged in raw data. A normalized source value that needs fractional gold cannot silently round or create an inferred bundle; record a diagnostic and obtain an explicit whole-gold single/bundle valuation for generator use. Keep source price metadata distinct from the authored stock valuation and per-campaign override. Source audit remains MVP work; this is a mapping requirement, not acquisition evidence.

## Completion evidence

- A02A: reproducible working catalog and seeded acceptance plan, with exact counts and checks in `docs/content/CONTENT_COVERAGE.md`.
- A02B: full printed category/variant reconciliation, reviewed scope/dependency propagation and independent expected outcomes for every enabled feature/spell and branch.

- S01: exact SHA/hash manifest and 5.2-versus-5.2.1 audit, attribution, category inventory; acquisition uses published files with no scraping.
- S02: repeatable adapter with runtime schemas, full reference resolution or explicit diagnosed failures, retained provenance and reviewed correction layer.
- S03: clean offline build/load from pinned data, bundle hash consistency, import deduplication/version tests, no startup API call.
- F05: separate automation coverage matrix fully passes for every enabled entry. Dataset availability alone never completes F05.

Source updates are an explicit maintenance task: pin newer SHA, rerun audits/diff, review definition changes and regenerate bundle. No unreviewed auto-sync in builds or at app launch.

## Historical S02 implementation handoff — December 26, 2026

The [S02 contract](docs/contracts/S02.md) and [normalization report](docs/content/normalization-report.json) now implement the adapter and correction-layer artifacts above. All 6,887 original rows and 182 official additions are accounted for. Source hashes, model/PK identities, corrected fields, dependency revisions, rich text, deferrals and authored-valuation boundaries remain independently inspectable. The generated application bundle is still S03 work. Full semantic baseline parity remains pending in `docs/content/baseline-review.json`; S03 must attach reviewed evidence bound to the exact normalized records, corrections, headings and class tables before its completeness gate passes.

## Historical S03 implementation handoff (superseded by current acceptance) — December 26, 2026

The versioned review bundle now has 57 deterministic files with all 7,069 records, original/source/correction/coverage/printed evidence, full attribution/license and status diagnostics. The standalone loader verifies the exact file set, byte hashes, immutable identities and dependency closure, then reproduces normalization offline. Generation retention, import deduplication and read-only update diffs are tested. Adapter revision 2 fixes object-order output; correction revision 2 adds 26 consumed-material fixes and 52 explicit single-price GP lower bounds. The 3,442 bounded spell-header comparisons match after these corrections. Four multi-component cases and full remaining semantic review are unfinished; the artifact is explicitly review-only and cannot seed a complete library. S03 remains To Do pending that acceptance work. See [S03 contract](docs/contracts/S03.md), [current bundle evidence](docs/content/s03-bundle-report.json) and [remaining parity review](docs/content/baseline-review.json).


S03 continuation, December 26, 2026: ten revision-bound reports now compare 37,621 values in reviewed spell/option/creature/equipment/origin/class scopes. Generation `df511428c228675b00895ed5ba6f5803c2114dce5e39be79c4f2bacb82450ea5` contains 7,080 records, 66 files and retained license/provenance evidence. Adapter `open5e/srd-2024@4` supports explicit unknown creature attributes and printed subtypes; overlay `srd-5.2.1@5` has 3,116 field overlays, 375 annotations and 193 additions. Evidence output uses explicit UTF-8/LF, and Git clean-filter byte preservation is checked. TypeScript, all 140 tests, six snapshot tests and source/bundle checks pass. This supersedes older numerical handoffs without approving the unreviewed scopes in [baseline-review.json](docs/content/baseline-review.json). S03 is not Complete; no release artifact, desktop seed installation or F05 mechanics is claimed.
