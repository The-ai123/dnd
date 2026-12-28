# Content attribution and license boundaries

## Selected SRD 5.2 snapshot

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Source: official SRD 5.2, Legal Information, page 1. JSON transcription/structure is from [Open5e](https://github.com/open5e/open5e-api/tree/e69ac13b49dae6a9d84abf38fc674fe1db5b392b/data/v2/wizards-of-the-coast/srd-2024). This acquisition preserves the selected upstream files unchanged. Open5e's transcription is not represented as an exact copy of the PDF. S02 applies corrections only through the separately attributed [normalization overlay](../../data/corrections/srd-5.2.1/README.md); the raw snapshot is never patched.

## SRD 5.2.1 audit material

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The 5.2.1 material includes 15,374 guarded field overlays, 403 annotations and 220 attributed additions, with original PDF hashes, printed pages and change descriptions. These include complete definitions, corrected metadata, progression tables and enclosing rules. See [the correction register and verification instructions](../../data/corrections/srd-5.2.1/README.md) and [the completed source review](S03_PARITY_REVIEW.md). The raw snapshot remains unchanged. The [review attestation](baseline-review.json) binds the approved normalized records and evidence used by the production offline seed; executable mechanics remain separately tracked.

## Shared lookup dependency

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

This notice follows [SRD 5.1 Legal Information, page 1](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf), for the historical shared lookup dependency.

Open5e's `core` document declares both `cc-by-40` and `ogl-10a`, identifies itself as 2014 material, and retains its author list. This acquisition uses the Creative Commons option; it does not elect the OGL or import a second rules catalog. Retain the raw document's authors/provenance. S02 must keep 2024 descriptions authoritative over generic core lookup labels/descriptions.

## License material retained offline

- `data/upstream/open5e/<commit>/data/v2/License.json` retains the full upstream license fixtures, including `cc-by-40`'s license text and URL. Unused license records are retained only because the published file is preserved whole.
- `LICENSE.md` at the snapshot root is Open5e's modified MIT **software** license. It explicitly excludes third-party SRD content and artwork. It applies to the retained model-source audit evidence, and does not replace the SRD's CC BY 4.0 terms.
- Original publisher/document/license fixtures and the README are retained with their upstream notices. The repository's own root MIT license does not relicense these data files.
- No image binaries, icon metadata, or icon document are selected. Fifteen image references in shared lookup records are diagnosed as excluded; S02 must not fetch them or infer permission from the rules license.

S03 carries the relevant notices, source URLs, license text and change descriptions into the offline bundle. No Wizards endorsement is implied. The [CC BY 4.0 legal code](https://creativecommons.org/licenses/by/4.0/legalcode.en) includes its warranty disclaimer and liability limitations.
