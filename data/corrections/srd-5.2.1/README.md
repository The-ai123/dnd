# Reviewed SRD 5.2.1 correction layer

Current revision: `srd-5.2.1@12`, consumed by `open5e/srd-2024@9` / `dnd/content-record@2`. It supplies **15,374 guarded field overlays, 403 annotations and 220 attributed additions**. All original 6,887 rows remain unchanged. Counts include canonicalization, omitted metadata and unsupported defaults as well as factual corrections.

The [completed source review](../../../docs/content/S03_PARITY_REVIEW.md) records twenty independent reports with **76,459 passing comparisons**, all 45 generic cross-reference anchors and no unresolved mappings. Full definitions, spell projections/variants, creature actions, equipment and magic-item metadata, class progression and enclosing rules are reconciled against the hash-pinned official PDF. All correction preimages, annotations and additions pass independent PDF verification. Eleven invalid weapon variants remain retained and unavailable; unknown publication values stay explicit. The [baseline attestation](../../../docs/content/baseline-review.json) is reviewed and the real default offline seed gate passes.

Review helpers use development-only PyMuPDF 1.26.7 and pypdf 6.10.0; neither is a runtime dependency. Evidence is written as UTF-8/LF. Full source/build acceptance is distinct from F05 executable mechanics. See [S03 acceptance](../../../docs/contracts/S03.md) for the production artifact and final regression evidence.

## Attribution

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The source PDF is `SRD_CC_v5.2.1.pdf`, SHA-256 `8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87`, already recorded in [the source receipt](../../../docs/content/audit-sources.json). No artwork or image metadata is included. The raw Open5e snapshot remains unchanged. Open5e software's MIT license does not relicense this content.

## Historical overlay revisions (superseded by revision 12)

`corrections.json` revision `srd-5.2.1@2` is an explicit build-time overlay against Open5e commit `e69ac13b49dae6a9d84abf38fc674fe1db5b392b`. Each changed field has an exact preimage hash, official URL/PDF hash, printed page, ID and reason. The initial S02 revision had six label changes, two Druid descriptions, the Subtle Spell heading, four stat-block fields and the Knight immunity display: fourteen changes. S03 adds 26 material-consumption corrections and 52 explicit single-price decimal GP lower bounds, for 92 field corrections in total. The Ward and Sanctuary descriptions are complete rules, rather than abbreviated A02 summaries.

The [bounded spell-header audit](../../../docs/content/s03-spell-parity.json) records 3,442 comparisons across 339 spell headers after these changes. The [earlier captured audit](../../../docs/content/s03-spell-parity-before.json) records the original discrepancies; its earlier parser left twelve singular `Component:` headers unresolved, which the current audit handles. Four multi-priced-component cases remain explicitly unresolved. No scalar cost, bundle size or partial-consumption rule is invented for them. None of this certifies full baseline parity; see [the S03 handoff](../../../docs/contracts/S03.md).

Three hash-guarded annotations preserve Knight's Medium-or-Small choice, Energy Bow's Longbow-or-Shortbow choice, and the exact duplicate Fighter weapon-mastery child as an alias. The Monk's null-valued level-two grant and its numeric progression cell remain distinct. Eleven ineligible magic-weapon variants are retained with hash-guarded exclusion evidence; they cannot become valid gameplay definitions.

The 182 additions are fifteen patch magic items, 130 missing glossary entries, 34 toolbox examples and three crafting rules. They are excerpts of the pinned licensed PDF, with printed-page provenance and layout line-break hyphenation joined. Fragment order, tables, continuation pages, category/attunement text and priced poison headings are retained. Missing source price/weight fields are absent; no zero price is invented. Energy Bow retains both permitted base weapons. Added text supplies definitions, not executable mechanics or full semantic parity certification.

Verify preimages and identity/exclusion integrity offline:

```powershell
python data/corrections/srd-5.2.1/verify.py
```

With the already pinned PDF and development-only `pypdf==6.10.0` available, verify every excerpt against the source:

```powershell
python data/corrections/srd-5.2.1/verify.py --pdf .cache/s01/SRD_CC_v5.2.1.pdf
```

Neither command downloads data. Normal adapter builds use only JSON and need neither Python nor the PDF. Hashes use canonical sorted JSON, UTF-8, with integral numeric values represented as integers, matching the TypeScript adapter. Source bytes and their independent SHA-256/Git blob receipts remain authoritative.

Changes require explicit review, new preimages where applicable, a new overlay revision, excerpt/preimage verification and regeneration of normalization evidence. Old definition snapshots and dependency revisions must remain retained by B07/C07; updating the correction file cannot rewrite them. S03 must carry attribution, license text and these change descriptions into its eventual bundle.
