# Bounded source adjudication

Baseline PDF SHA-256: `8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87`.

The Young White Dragon on printed page 340 visibly prints Intelligence score 6, modifier −2, and an unsigned **2** in the SAVE column. The continuation rendered and inspected that page. The normalized saving-throw value preserves the literal published value 2 rather than deriving −2 from the score. This records the actual 5.2.1 text, not a claim about intended errata. The original upstream value remains in `source`. The rendering remains in ignored `.cache/s03/young-white.png`; no image is bundled.

The independent creature audit now parses signed or unsigned save-column values explicitly. The other two core stat discrepancies were Mastiff Wisdom save (printed +3) and Swarm of Rats Dexterity save (printed +2). Exact printed clauses, field preimages, pages and replacement values are retained in the correction register and `s03-creature-parity.json`.

Bottle, Glass on printed page 96 visibly says **1½ pints**. The typeset mixed fraction extracts as `11/2`; the source transcription incorrectly says `1 0.5`. The complete definition is normalized to the unambiguous `1 1/2 pints` after rendering and inspecting the exact printed paragraph. This exact extraction adjudication is guarded in `audit-equipment-definitions.py`. The inspected rendering is ignored `.cache/s03/bottle-capacity.png`; no image is bundled.

PyMuPDF 1.26.7 is a development-only extractor under the ignored cache, used because pypdf's callbacks yielded zero coordinates for some small-cap table labels. Actual span coordinates and independent stat/name/section boundaries are used for this audit. The original snapshot, PDF hashes, application dependencies and renderer remain unchanged. All table/prose comparisons preserve word and numeric/operator order; layout-only table rearrangements are explicit in the audit code. These are bounded extraction adjudications; the complete data review is recorded separately in `S03_PARITY_REVIEW.md` and `s03-parity-review.json`.

The D20 Tests procedure on printed page 6 visibly labels its steps **4: Roll 1d20**, **5: Add Modifiers** and **6: Compare the Total to a Target Number**. The normalized full procedure retains those literal published labels and restores the omitted final step; it does not silently renumber the publication. The inspected rendering is ignored `.cache/s03/d20-test-steps.png`. This is a transcription adjudication, not a claim about intended numbering or later errata.
