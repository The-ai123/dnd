import { lstatSync, existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve, relative, sep, parse, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadPinnedInput } from './load.ts';
import { OPEN5E_COMMIT, normalizeOpen5e } from './adapters/open5e/adapter.ts';
import { baselineReviewSchema } from './schemas.ts';
import { createContentBundle, decodeContentBundle, hashBytes, type BuiltBundle, type BundleMaterials, type BundlePurpose, type ContentBundle } from './bundle.ts';

function plainPath(path: string): string {
  const absolute = resolve(path), root = parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error('Symlinks are not allowed in content paths');
  }
  return absolute;
}
const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
export function loadBundleMaterials(root: string): BundleMaterials {
  const input = loadPinnedInput(root);
  const correctionBytes = readFileSync(resolve(root, 'data/corrections/srd-5.2.1/corrections.json'));
  if (hashBytes(correctionBytes) !== input.correctionFileSha256) throw new Error('Correction file changed during input acquisition');
  const originalIndex = json(resolve(root, 'docs/content/record-index.json'));
  const upstreamManifest = json(resolve(root, `data/upstream/open5e/${OPEN5E_COMMIT}/manifest.json`));
  const licenseRows = json(resolve(root, `data/upstream/open5e/${OPEN5E_COMMIT}/data/v2/License.json`)) as { pk: string; fields: { desc?: string; name?: string } }[];
  const license = licenseRows.find(r => r.pk === 'cc-by-40')?.fields.desc;
  if (!license?.includes('Creative Commons')) throw new Error('Missing full CC BY 4.0 license text');
  const review = baselineReviewSchema.parse(input.baselineReview);
  const reviewEvidence = review.status === 'reviewed' ? review.evidence.map(receipt => {
    if (!/\.(?:json|jsonl|md|txt)$/.test(receipt.path)) throw new Error('Only textual review evidence is selected for the content bundle');
    const file = plainPath(resolve(root, receipt.path)), rel = relative(resolve(root), file);
    if (rel === '..' || rel.startsWith(`..${sep}`) || parse(rel).root) throw new Error('Review evidence escapes the project');
    const bytes = readFileSync(file);
    if (hashBytes(bytes) !== receipt.sha256) throw new Error('Review evidence changed during acquisition');
    return { path: receipt.path, bytes };
  }) : [];
  const attribution = `# Bundled content attribution\n\nThis work includes material from the System Reference Document 5.2 ("SRD 5.2") and System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRDs are licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.\n\nThis work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.\n\nJSON transcription/structure: Open5e, https://github.com/open5e/open5e-api/tree/${OPEN5E_COMMIT}/data/v2/wizards-of-the-coast/srd-2024 . Original authors, publishers, document metadata, source URLs, and license fixtures are retained with the records. Shared 2014 lookup identities do not override 2024 descriptions. This selection elects CC BY 4.0; retained unused license metadata does not elect the OGL or import another catalog.\n\nSee cc-by-4.0.txt for the full retained license; changes.md and corrections.json identify changes, original preimages and printed sources. The application's MIT software license does not relicense these rules. No artwork, image metadata or image binaries are selected. No endorsement by Wizards of the Coast or Open5e is implied. The license contains warranty and liability disclaimers.\n\n${review.status === 'reviewed' ? 'The baseline review is recorded in baseline-review.json.' : 'REVIEW ONLY: full semantic baseline parity remains pending. This artifact cannot seed a baseline-complete library.'}\n`;
  const changes = `# Normalization changes\n\nSource commit: ${OPEN5E_COMMIT}. Adapter: ${input.files.length} pinned JSON fixture files; exact transformation revision is in manifest.json.\n\nOriginal fixture payloads remain with each normalized record. Added UUIDs, immutable generation/dependency revisions, normalized fields, aliases, source/availability/coverage metadata and explicit valuation boundaries are application transformations. No executable mechanics are inferred from descriptions. Source/correction/printed-heading evidence and diagnostics remain offline.\n\nThe complete reviewed correction register follows in corrections.json, including field preimages, replacement values, additions, annotations and invalid-variant exclusions, official PDF URLs/hashes, printed pages and change reasons. Fractional source prices remain unchanged; no authored stock valuations are invented. Invalid variants and excluded-image placeholders remain labeled and inspectable.\n\nThis generation ${review.status === 'reviewed' ? 'has a recorded parity review' : 'is review-only and does not claim full SRD 5.2.1 parity'}. Updates require explicit pinning, source/correction review, regeneration and comparison; current campaigns and historical definitions are never silently rewritten.\n`;
  const parityFindings = json(resolve(root, 'docs/content/s03-spell-parity.json'));
  const sourceAudits=['s03-spell-definitions','s03-creature-parity','s03-creature-definitions','s03-creature-attacks','s03-creature-action-metadata','s03-weapon-parity','s03-equipment-definitions','s03-origin-definitions','s03-class-definitions','s03-spell-options','s03-general-definitions','s03-magic-definitions','s03-magic-metadata','s03-class-progression','s03-equipment-catalogue','s03-enclosing-rules','s03-shared-lookups','s03-spell-projections','s03-spell-override-completeness'].map(name=>({path:`source-audits/${name}.json`,bytes:readFileSync(resolve(root,`docs/content/${name}.json`))}));
  return { input, originalIndex, upstreamManifest, correctionBytes, attribution, license, changes, reviewEvidence, parityFindings, sourceAudits };
}
export function buildPinnedBundle(root: string, purpose: BundlePurpose = 'seed'): BuiltBundle {
  const materials = loadBundleMaterials(root);
  return createContentBundle(normalizeOpen5e(materials.input), materials, purpose);
}
export function readBundleDirectory(directory: string): Map<string, Uint8Array> {
  const root = plainPath(directory), files = new Map<string, Uint8Array>();
  let total = 0;
  function visit(folder: string): void {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = resolve(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not allowed in bundles');
      if (entry.isDirectory()) visit(file);
      else {
        const size = lstatSync(file).size;
        if (size > 64 * 1024 * 1024 || (total += size) > 256 * 1024 * 1024 || files.size >= 512) throw new Error('Bundle resource limit exceeded');
        files.set(relative(root, file).split(sep).join('/'), readFileSync(file));
      }
    }
  }
  visit(root); return files;
}
export const loadOfflineBundle = (directory: string, expectedBundleId: string, purpose: BundlePurpose = 'seed'): ContentBundle =>
  decodeContentBundle(readBundleDirectory(directory), expectedBundleId, purpose);

/** Immutable generation directories. Existing generations are verified, never overwritten. */
export function writeBundleGeneration(parent: string, bundle: BuiltBundle): { directory: string; written: boolean } {
  const base = plainPath(parent); mkdirSync(base, { recursive: true });
  const directory = resolve(base, bundle.manifest.bundleId);
  if (existsSync(directory)) {
    const existing = readBundleDirectory(directory);
    if (existing.size !== bundle.files.size || [...bundle.files].some(([path, bytes]) => !existing.has(path) || hashBytes(existing.get(path)!) !== hashBytes(bytes))) throw new Error('Existing immutable generation differs');
    loadOfflineBundle(directory, bundle.manifest.bundleId, bundle.manifest.status === 'review-only' ? 'review' : 'seed');
    return { directory, written: false };
  }
  const staging = resolve(base, `.staging-${randomUUID()}`); mkdirSync(staging);
  try {
    for (const [path, bytes] of bundle.files) {
      const target = resolve(staging, path);
      if (!target.startsWith(staging + sep)) throw new Error('Bundle output escapes staging');
      mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes, { flag: 'wx' });
    }
    loadOfflineBundle(staging, bundle.manifest.bundleId, bundle.manifest.status === 'review-only' ? 'review' : 'seed');
    renameSync(staging, directory);
    return { directory, written: true };
  } finally {
    if (existsSync(staging) && staging.startsWith(base + sep + '.staging-')) rmSync(staging, { recursive: true, force: true });
  }
}
