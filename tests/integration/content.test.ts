import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { auditPinnedContent, loadPinnedInput, normalizeOpen5e, contentId, canonical, digest,
  normalizedContentRecordSchema, correctionSetSchema, assertBaselineComplete,
  OPEN5E_COMMIT, type NormalizeInput, type NormalizationResult, type ContentRecord } from '../../packages/content/src/index.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
let input: NormalizeInput;
let result: NormalizationResult;
const record = (model: string, key: string | number): ContentRecord => result.records.find(r => r.source.model === `api_v2.${model}` && r.source.pk === key)!;
beforeAll(() => { input = loadPinnedInput(root); result = normalizeOpen5e(input); }, 60_000);
function mini(model = 'spell', key: string | number = 'srd-2024_acid-arrow'): NormalizeInput {
  const raw = record(model, key).source;
  return { files: [{ path: `data/v2/wizards-of-the-coast/srd-2024/Test.json`, sha256: 'a'.repeat(64), records: [structuredClone(raw)] }],
    corrections: { schemaVersion: 1, sourceCommit: OPEN5E_COMMIT, revision: 'test@1', corrections: [], additions: [], excludedVariants: [], annotations: [] },
    correctionFileSha256: 'c'.repeat(64), coverage: [], policy: { deferred: {}, deferredBranches: {} }, printedHeadings: [] };
}

it('accounts for every pinned row and every official addition without mutating inputs', () => {
  const additions = correctionSetSchema.parse(input.corrections).additions;
  expect(result.records).toHaveLength(input.files.reduce((n, file) => n + file.records.length, 0) + additions.length);
  expect(result.rejected).toEqual([]);
  expect(new Set(result.records.map(r => r.id)).size).toBe(result.records.length);
  const sources = new Map(result.records.map(r => [r.id, r.source]));
  for (const file of input.files) for (const raw of file.records) {
    const source = raw as { model: string; pk: string | number };
    expect(sources.get(contentId(source.model, source.pk))).toEqual(raw);
  }
});

it('is deterministic across file and fixture order and matches committed normalization evidence', () => {
  const shuffled = structuredClone(input); shuffled.files.reverse(); shuffled.files.forEach(f => f.records.reverse());
  expect(digest(normalizeOpen5e(shuffled))).toBe(digest(result));
  const report = JSON.parse(readFileSync(resolve(root, 'docs/content/normalization-report.json'), 'utf8'));
  expect(report.normalizedSha256).toBe(digest(result.records));
  expect(report.revision).toBe(result.revision);
}, 30_000);

it('maps all 46 upstream categories and resolves typed, generic and addition references', () => {
  expect(new Set(result.records.map(r => r.category)).size).toBe(46);
  expect(result.diagnostics.filter(d => ['MISSING_REFERENCE', 'INVALID_GENERIC_REFERENCE', 'INVALID_FIELD', 'AMBIGUOUS_TABLE_LEVEL'].includes(d.code))).toEqual([]);
  expect(result.records.flatMap(r => r.dependencies).filter(d => d.status === 'excluded-image')).toHaveLength(15);
  const revisions = new Map(result.records.map(r => [r.id, r.revision]));
  for (const dependency of result.records.flatMap(r => r.dependencies).filter(d => d.status === 'resolved')) {
    expect(revisions.get(dependency.targetId)).toBe(dependency.revision);
  }
});

it('applies reviewed stat blocks, field labels, complete druid text and Subtle Spell heading', () => {
  const octopus = record('creature', 'srd-2024_octopus');
  expect(octopus.source.fields.ability_score_constitution).toBe(0);
  expect(octopus.fields.ability_score_constitution).toBe(11);
  expect(octopus.fields.ability_score_charisma).toBe(4);
  expect(octopus.fields.saving_throw_constitution).toBe(0);
  const knight = record('creature', 'srd-2024_knight');
  expect(knight.fields.condition_immunities).toEqual(['frightened']);
  expect(knight.choices).toEqual([{ kind: 'size', values: ['medium', 'small'] }]);
  expect(record('classfeature', 'srd-2024_druid_circle-of-the-land_natures-ward').description.text).toContain('| Temperate | Lightning |');
  expect(record('classfeature', 'srd-2024_druid_circle-of-the-land_natures-sanctuary').description.text).toContain('60 feet');
  expect(record('classfeature', 'srd-2024_sorcerer_metamagic-options').description.text.match(/^### /gm)).toHaveLength(10);
  expect(record('classfeature', 'srd-2024_cleric_core-traits').name).toBe('Core Cleric Traits');
});

it('preserves the duplicate fighter row as an attributable alias and keeps monk grant/table rows distinct', () => {
  const alias = record('classfeatureitem', 'srd-2024_fighter_weapon-mastery_count-1');
  expect(alias.aliasOf).toBe(record('classfeatureitem', 'srd-2024_fighter_weapon-mastery-count_1').id);
  expect(alias.provenance.correctionIds).toContain('fighter-mastery-duplicate-alias');
  expect(record('classfeatureitem', 'srd-2024_monk_unarmored-movement').fields.column_value).toBeNull();
  expect(record('classfeatureitem', 'srd-2024_monk_unarmored-movement_2').fields.column_value).toBe('+10 ft.');
});

it('adds all fifteen patch items with complete continuation text and no invented source prices', () => {
  const parity = JSON.parse(readFileSync(resolve(root, 'docs/content/parity-audit.json'), 'utf8'));
  for (const item of parity.added_magic_items as { name: string }[]) {
    const added = result.records.find(r => r.name === item.name && r.provenance.provider === 'official-srd')!;
    expect(added).toBeDefined(); expect(added.provenance.declaredVersion).toBe('5.2.1');
    expect(added.sourcePrice).toBeNull(); expect(added.authoredValuation).toBeNull();
  }
  expect(record('magicitem', 'srd-2024_cloak-of-invisibility').description.text).toContain('wearing the cloak');
  expect(record('magicitem', 'srd-2024_hat-of-many-spells').description.text).toContain('96–00');
  expect(record('magicitem', 'srd-2024_energy-bow').choices[0]?.values).toEqual(['srd-2024_longbow', 'srd-2024_shortbow']);
});

it('keeps eleven invalid weapon variants inspectable and unavailable for publication', () => {
  const invalid = result.records.filter(r => r.coverage.data === 'invalid');
  expect(invalid).toHaveLength(11);
  expect(invalid.every(r => r.category === 'magicitem')).toBe(true);
  expect(record('magicitem', 'srd-2024_defender-shortbow').coverage.data).toBe('invalid');
});

it('reconciles every printed class progression row including explicit sparse zero cells', () => {
  expect(result.classTables).toHaveLength(240);
  expect(result.diagnostics.filter(d => d.code === 'CLASS_TABLE_MISMATCH')).toEqual([]);
  const monk = result.classTables.find(row => row.class === 'monk' && row.level === 1)!;
  expect(monk.columns.find(c => c.entryId.endsWith('unarmored-movement'))).toMatchObject({ value: 0, sourceRecordId: null });
});

it('retains 50 fractional source costs with no rounded or inferred authored valuations', () => {
  expect(result.diagnostics.filter(d => d.code === 'FRACTIONAL_GOLD_REQUIRES_VALUATION')).toHaveLength(50);
  for (const row of result.records.filter(r => r.sourcePrice)) {
    expect(row.sourcePrice?.amount).toBe(row.source.fields.cost);
    expect(row.authoredValuation).toBeNull();
  }
});

it('keeps shared 2014 lookup identity separate from authoritative 2024 descriptions', () => {
  const ability = result.records.find(r => r.category === 'ability')!;
  expect(ability.provenance.sourceRole).toBe('shared-dependency');
  expect(result.records.filter(r => r.category === 'abilitydescription').every(r => r.provenance.sourceRole === 'srd-2024')).toBe(true);
  expect(record('spell', 'srd-2024_acid-arrow').provenance.declaredVersion).toBe('5.2');
});

it('propagates reviewed whole-entry, mixed-branch and creature-sense unavailability', () => {
  expect(result.records.filter(r => r.coverage.scope === 'deferred')).toHaveLength(40);
  expect(record('spell', 'srd-2024_arcane-eye').coverage.components[0]?.status).toBe('unavailable');
  expect(record('spell', 'srd-2024_find-familiar').coverage.components).toContainEqual({ component: 'Telepathic Connection remote perception', status: 'unavailable', reason: 'special-sense' });
  expect(record('creature', 'srd-2024_aboleth').coverage.components).toContainEqual({ component: 'darkvision_range', status: 'unavailable', reason: 'special-sense' });
  expect(result.records.every(r => r.coverage.mechanics === 'not-implemented' && r.coverage.tests === 'not-executed')).toBe(true);
  expect(result.records.reduce((n, r) => n + r.coverage.acceptanceCaseIds.length, 0)).toBeGreaterThanOrEqual(814);
});

it('rejects stale patches, duplicate correction IDs and addition collisions', () => {
  const bad = structuredClone(input); const patch = correctionSetSchema.parse(bad.corrections);
  patch.corrections[0]!.beforeSha256 = '0'.repeat(64); bad.corrections = patch;
  expect(() => normalizeOpen5e(bad)).toThrow('preimage');
  const dup = structuredClone(input); const set = correctionSetSchema.parse(dup.corrections);
  set.corrections.push(set.corrections[0]!); dup.corrections = set;
  expect(() => normalizeOpen5e(dup)).toThrow('Duplicate correction');
  const collision = mini(); const c = correctionSetSchema.parse(collision.corrections);
  c.additions.push({ ...correctionSetSchema.parse(input.corrections).additions[0]!, record: record('spell', 'srd-2024_acid-arrow').source }); collision.corrections = c;
  expect(() => normalizeOpen5e(collision)).toThrow('collision');
});

it('diagnoses duplicate IDs, malformed rows, missing references and out-of-range values without dropping source evidence', () => {
  const bad = mini(); bad.files[0]!.records.push(structuredClone(bad.files[0]!.records[0]), { model: 'invalid' });
  const raw = bad.files[0]!.records[0] as { fields: Record<string, unknown> }; raw.fields.level = 99;
  const output = normalizeOpen5e(bad);
  expect(output.rejected).toHaveLength(2);
  expect(output.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining(['DUPLICATE_ID', 'MALFORMED_FIXTURE', 'MISSING_REFERENCE', 'INVALID_FIELD']));
  expect(output.records[0]?.coverage.data).toBe('invalid');
  expect(output.records[0]?.source.fields.level).toBe(99);
});

it('enforces runtime mapped-record numeric schemas and authored whole-gold boundaries', () => {
  const bad = structuredClone(record('creature', 'srd-2024_octopus')); bad.fields.ability_score_charisma = -3;
  expect(normalizedContentRecordSchema.safeParse(bad).success).toBe(false);
  const fractional = structuredClone(record('item', 'srd-2024_acid')); fractional.authoredValuation = { gold: 0.5, itemsPerPricedUnit: 1 };
  expect(normalizedContentRecordSchema.safeParse(fractional).success).toBe(false);
});

it('pins complete source/correction dependencies without rewriting historical revisions', () => {
  const test = mini(); const before = normalizeOpen5e(test); const saved = canonical(before);
  (test.files[0]!.records[0] as { fields: Record<string, unknown> }).fields.name = 'Changed';
  test.files[0]!.sha256 = 'b'.repeat(64);
  const after = normalizeOpen5e(test);
  expect(after.records[0]?.id).toBe(before.records[0]?.id);
  expect(after.revision).not.toBe(before.revision);
  expect(canonical(before)).toBe(saved);
  expect(contentId('api_v2.spell', 'same')).not.toBe(contentId('api_v2.item', 'same'));
});

it('fails the S03 completeness gate while semantic parity is unreviewed', () => {
  const pending = structuredClone(input); pending.baselineReview = { status: 'pending', reason: 'Deliberately unreviewed test fixture' };
  const unreviewed = normalizeOpen5e(pending);
  expect(unreviewed.baselineComplete).toBe(false);
  expect(() => assertBaselineComplete(unreviewed)).toThrow('baseline incomplete');
  expect(unreviewed.diagnostics.some(d => d.code === 'SEMANTIC_PARITY_REVIEW_REQUIRED' && d.blocksBaseline)).toBe(true);
});

it('binds parity attestations to exact source, correction and normalized evidence hashes', () => {
  const support = result.records.find(r => r.provenance.sourceRole === 'shared-dependency' && !r.dependencies.length && !/\[[^\]]+\]\([^)]+\)/.test(r.description.text))!;
  const test = mini(support.category, support.source.pk); const output = normalizeOpen5e(test);
  test.baselineReview = { status: 'reviewed', sourceCommit: OPEN5E_COMMIT, adapterRevision: output.adapterRevision,
    correctionRevision: digest(correctionSetSchema.parse(test.corrections)), recordsSha256: digest(output.records),
    headingsSha256: digest(test.printedHeadings), classTablesSha256: digest(output.classTables),
    reviewedBy: 'synthetic-test-only', evidence: [{ path: 'synthetic-evidence', sha256: 'a'.repeat(64) }] };
  expect(normalizeOpen5e(test).baselineComplete).toBe(true);
  expect(() => assertBaselineComplete(normalizeOpen5e(test))).not.toThrow();
  (test.files[0]!.records[0] as { fields: Record<string, unknown> }).fields.name = 'Changed since review';
  expect(normalizeOpen5e(test).diagnostics.some(d => d.code === 'STALE_PARITY_REVIEW')).toBe(true);
});

it('rejects corrupted fixture bytes before normalization in the local-only loader', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'dnd-content-'));
  try {
    const base = join(temporary, 'data/upstream/open5e', OPEN5E_COMMIT); mkdirSync(base, { recursive: true });
    mkdirSync(join(temporary, 'docs/content'), { recursive: true });
    const bytes = Buffer.from('[]'), sha = createHash('sha256').update(bytes).digest('hex');
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    writeFileSync(join(base, 'Fixture.json'), '[{}]');
    writeFileSync(join(base, 'manifest.json'), JSON.stringify({ commit: OPEN5E_COMMIT, files: [{ path: 'Fixture.json', sha256: sha, git_blob_sha1: blob }] }));
    writeFileSync(join(temporary, 'docs/content/origin-blobs.json'), JSON.stringify({ commit: OPEN5E_COMMIT, blobs: { 'Fixture.json': blob } }));
    expect(() => auditPinnedContent(temporary)).toThrow('hash mismatch');
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
