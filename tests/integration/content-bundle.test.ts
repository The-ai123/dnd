import { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs, { mkdtempSync, readFileSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { normalizeOpen5e, normalizedContentRecordSchema, canonical, digest, correctionSetSchema, type NormalizationResult } from '../../packages/content/src/index.ts';
import { createContentBundle, decodeContentBundle, BuiltinGenerations, diffContentBundles, hashBytes, type BuiltBundle, type BundleMaterials, type ContentBundle } from '../../packages/content/src/bundle.ts';
import { loadBundleMaterials, loadOfflineBundle, writeBundleGeneration } from '../../packages/content/src/bundle-files.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
let materials: BundleMaterials;
let normalized: NormalizationResult;
let built: BuiltBundle;
let loaded: ContentBundle;
beforeAll(() => {
  materials = loadBundleMaterials(root); normalized = normalizeOpen5e(materials.input);
  built = createContentBundle(normalized, materials, 'review'); loaded = decodeContentBundle(built.files, built.manifest.bundleId, 'review');
}, 60_000);
const bytes = (value: unknown) => Buffer.from(`${canonical(value)}\n`);
function reseal(files: Map<string, Uint8Array>): string {
  const manifest = JSON.parse(Buffer.from(files.get('manifest.json')!).toString());
  manifest.files = [...files].filter(([path]) => path !== 'manifest.json').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([path, value]) => ({ path, bytes: value.byteLength, sha256: hashBytes(value) }));
  delete manifest.bundleId; const id = digest(manifest); manifest.bundleId = id; files.set('manifest.json', bytes(manifest)); return id;
}
function changedMaterials(): BundleMaterials {
  const changed = structuredClone(materials);
  const set = correctionSetSchema.parse(changed.input.corrections);
  const original = normalized.records.find(r => r.source.pk === 'srd-2024_identify')!;
  set.revision += '-synthetic-update';
  set.corrections.push({ id: 'synthetic-test-name', model: original.source.model, key: original.source.pk, field: 'name',
    beforeSha256: digest(original.source.fields.name), value: 'Identify synthetic update', reason: 'Synthetic update fixture only; never published',
    page: 142, sourceUrl: 'https://example.com/synthetic', sourceSha256: 'a'.repeat(64) });
  changed.input.corrections = set; changed.correctionBytes = bytes(set); changed.input.correctionFileSha256 = hashBytes(changed.correctionBytes);
  const report = changed.parityFindings as Record<string, unknown>;
  report.correctionRevision = set.revision; report.correctionFileSha256 = changed.input.correctionFileSha256;
  changed.sourceAudits = changed.sourceAudits.map(a => { const report = JSON.parse(Buffer.from(a.bytes).toString()); report.correctionFileSha256 = changed.input.correctionFileSha256; return { path: a.path, bytes: bytes(report) }; });
  return changed;
}

it('accounts for the pinned inventory, all 46 categories and committed representative fixtures', () => {
  expect(built.manifest.originalRows).toBe(6887); expect(loaded.records).toHaveLength(7107);
  expect(built.manifest.files).toHaveLength(75 + materials.reviewEvidence.length);
  const report = JSON.parse(readFileSync(resolve(root, 'docs/content/s03-bundle-report.json'), 'utf8'));
  expect(report.normalizationRevision).toBe(built.manifest.normalizationRevision);
  if (!normalized.baselineComplete) expect(report.bundleId).toBe(built.manifest.bundleId);
  expect(report.categoryFixtures).toHaveLength(46);
  for (const fixture of report.categoryFixtures as { category: string; id: string; sha256: string }[]) {
    const record = loaded.get(fixture.id, built.manifest.normalizationRevision)!;
    expect(record.category).toBe(fixture.category); expect(digest(record)).toBe(fixture.sha256);
  }
  expect(loaded.usableDefinitions('review').some(r => r.coverage.data === 'invalid' || r.coverage.scope !== 'enabled' || r.aliasOf !== null)).toBe(false);
  expect(loaded.records.filter(r => r.coverage.data === 'invalid')).toHaveLength(11);
});

it('is byte-for-byte deterministic after JSON object/file ordering changes', () => {
  expect(Buffer.from(materials.correctionBytes).includes('\r')).toBe(false);
  for(const audit of materials.sourceAudits) expect(Buffer.from(audit.bytes).includes('\r'),audit.path).toBe(false);
  const reordered = structuredClone(materials); reordered.input.files.reverse(); reordered.input.files.forEach(f => f.records.reverse());
  reordered.input.policy = JSON.parse(canonical(reordered.input.policy));
  const again = createContentBundle(normalizeOpen5e(reordered.input), reordered, 'review');
  expect(again.manifest.bundleId).toBe(built.manifest.bundleId);
  for (const [path, value] of again.files) expect(hashBytes(value)).toBe(hashBytes(built.files.get(path)!));
}, 60_000);

it('retains full license, provenance, original payloads and correction data offline', () => {
  expect(Buffer.from(built.files.get('attribution.md')!).toString()).toContain('Wizards of the Coast LLC');
  expect(Buffer.from(built.files.get('cc-by-4.0.txt')!).toString()).toContain('Creative Commons');
  expect(Buffer.from(built.files.get('changes.md')!).toString()).toContain('No executable mechanics');
  const correction = correctionSetSchema.parse(JSON.parse(Buffer.from(built.files.get('corrections.json')!).toString()));
  expect(correction.corrections).toHaveLength(15374);
  const identify = loaded.records.find(r => r.source.pk === 'srd-2024_identify')!;
  expect(identify.source.fields.material_consumed).toBe(true);
  expect(identify.fields.material_consumed).toBe(false);
  expect(identify.fields.material_cost).toBe('100');
  expect(identify.authoredValuation).toBeNull();
  const invalidCost = structuredClone(identify); invalidCost.fields.material_cost = 'NaN';
  expect(normalizedContentRecordSchema.safeParse(invalidCost).success).toBe(false);
  expect(loaded.records.every(r => r.coverage.mechanics === 'not-implemented')).toBe(true);
});

it('fails all default seed paths while review remains pending', () => {
  const pending = structuredClone(materials);
  pending.input.baselineReview = { status: 'pending', reason: 'Deliberately unreviewed test fixture' }; pending.reviewEvidence = [];
  expect(() => createContentBundle(normalizeOpen5e(pending.input), pending)).toThrow('baseline incomplete');
  expect(() => decodeContentBundle(built.files, built.manifest.bundleId)).toThrow('Review-only');
  expect(() => loaded.usableDefinitions()).toThrow('Review-only');
  expect(() => new BuiltinGenerations().retain(loaded)).toThrow('Review-only');
});

it('retains complete magic-item rules, corrected variant rarity and publication-backed object statistics', () => {
  const get = (key: string) => loaded.records.find(r => r.source.pk === key)!;
  const plate = get('srd-2024_plate-armor-plus-1');
  expect(plate.fields.rarity).toBe('rare'); expect(plate.source.fields.rarity).toBe('uncommon');
  expect(Number(plate.fields.weight)).toBe(65); expect(plate.fields.armor_class).toBeNull();
  expect(plate.fields.damage_immunities).toBeNull();
  expect(plate.dependencies.some(d => d.field === 'damage_immunities')).toBe(false);
  expect(normalizedContentRecordSchema.safeParse(plate).success).toBe(true);
  expect(get('srd-2024_energy-bow').fields.requires_attunement).toBe(true);
  const defender=get('srd-2024_defender').choices.find(c => c.kind==='base-weapon')!;
  expect(defender.values).toHaveLength(28); expect(defender.values).not.toContain('srd-2024_shortbow');
  expect(get('srd-2024_dragon-slayer').choices[0]?.values).toHaveLength(38);
  expect(get('srd-2024_horn-of-valhalla').fields.rarity).toBeNull();
  expect(get('srd-2024_apparatus-of-the-crab').fields).toMatchObject({ armor_class: 20, hit_points: 200, weight: '500', size: 'large' });
  expect(get('srd-2024_mirror-of-life-trapping').fields).toMatchObject({ armor_class: 11, hit_points: 10, weight: '50', damage_vulnerabilities: ['bludgeoning'] });
  const scroll = get('srd-5.2.1_magic_spell-scroll');
  expect(scroll.fields.desc).toContain('| 9 | Legendary | 19 | +11 |');
  for (const path of ['source-audits/s03-magic-definitions.json','source-audits/s03-magic-metadata.json']) {
    const report = JSON.parse(Buffer.from(built.files.get(path)!).toString());
    expect(report.failures).toEqual([]); expect(report.unresolved).toEqual([]);
  }
});

it('preserves multi-component quantities, per-target costs and partial consumption', () => {
  const spell = (name: string) => loaded.records.find(r => r.source.pk === `srd-2024_${name}`)!;
  expect(spell('astral-projection').materialRequirements.map(r => [r.count,r.basis,r.minimumGoldPerUnit,r.consumed])).toEqual([[1,'per-target','1000',true],[1,'per-target','100',true]]);
  expect(spell('clone').materialRequirements.map(r=>r.consumed)).toEqual([true,false]);
  expect(spell('legend-lore').materialRequirements[1]).toMatchObject({count:4,minimumGoldPerUnit:'50',consumed:false});
  expect(spell('secret-chest').materialRequirements.every(r=>!r.consumed)).toBe(true);
  for(const name of ['astral-projection','clone','legend-lore','secret-chest']) expect(spell(name).fields.material_cost).toBeNull();
  const invalid=structuredClone(spell('clone'));invalid.materialRequirements[0]!.count=0;
  expect(normalizedContentRecordSchema.safeParse(invalid).success).toBe(false);
});

it('retains all summoned stat blocks, exact creature prose and corrected attack projections', () => {
  const supplements=loaded.records.filter(r=>String(r.source.pk).startsWith('srd-5.2.1_spell-stat-block_'));
  expect(supplements).toHaveLength(4);
  expect(supplements.every(r=>r.category==='rule'&&r.description.text.length>500)).toBe(true);
  expect(supplements.some(r=>r.coverage.components.some(c=>c.reason==='special-sense'))).toBe(true);
  for(const pk of ['animate-objects','find-steed','giant-insect','summon-dragon']) {
    const spell=loaded.records.find(r=>r.source.pk===`srd-2024_${pk}`)!;
    expect(spell.dependencies.some(d=>d.field==='$supplement:stat-block'&&d.status==='resolved')).toBe(true);
  }
  const mastiff=loaded.records.find(r=>r.source.model==='api_v2.creature'&&r.source.pk==='srd-2024_mastiff')!;
  expect(mastiff.fields.saving_throw_wisdom).toBe(3);expect(mastiff.description.text).toContain('Mastiff');
  const attack=loaded.records.find(r=>r.source.pk==='srd-2024_assassin_light-crossbow_light-crossbow-attack')!;
  expect(attack.source.fields.extra_damage_die_count).toBeNull();expect(attack.fields.extra_damage_die_count).toBe(6);
});

it('retains printed defenses, conditional qualifiers, size alternatives and equipment corrections', () => {
  const creature = (name: string) => loaded.records.find(r=>r.category==='creature'&&r.source.pk===`srd-2024_${name}`)!;
  expect(creature('air-elemental').fields.damage_resistances).toEqual(['bludgeoning','lightning','piercing','slashing']);
  expect(creature('skeleton').fields.damage_vulnerabilities).toEqual(['bludgeoning']);
  expect(creature('archmage').fields.damage_immunities).toEqual([]);
  expect(creature('archmage').fields.condition_immunities).toEqual([]);
  expect(creature('archmage').fields.damage_immunities_display).toContain('with Mind Blank');
  expect(creature('archmage').fields.condition_immunities_display).toContain('with Mind Blank');
  expect(creature('assassin').choices).toEqual([{kind:'size',values:['medium','small']}]);
  expect(creature('panther').fields.skill_bonus_stealth).toBe(7);
  expect(creature('aboleth').fields.proficiency_bonus).toBe(4);
  expect(creature('aboleth').fields.experience_points_integer).toBe(5900);
  const item=(name:string)=>loaded.records.find(r=>r.category==='item'&&r.source.pk===`srd-2024_${name}`)!;
  expect(item('herbalism-kit').description.text).toContain('Identify a plant (DC 10)');
  expect(item('bottle-glass').description.text).toContain('1 1/2 pints');
  expect(item('antitoxin').description.text).not.toContain('abo');
  for(const path of ['source-audits/s03-weapon-parity.json','source-audits/s03-equipment-definitions.json']) {
    const evidence=JSON.parse(Buffer.from(built.files.get(path)!).toString());
    expect(evidence.failures).toEqual([]);expect(evidence.unresolved).toEqual([]);
    expect(evidence.correctionFileSha256).toBe(hashBytes(materials.correctionBytes));
  }
});

it('preserves full origins/feats, attaches lineage tables correctly and repairs class grants', () => {
  const get=(category:string,pk:string)=>loaded.records.find(r=>r.category===category&&r.source.pk===pk)!;
  expect(get('species','srd-2024_elf').description.text).toContain('| Drow |');
  expect(get('species','srd-2024_tiefling').description.text).toContain('| Chthonic |');
  expect(get('species','srd-2024_human').description.text).not.toContain('Fiendish Legacies');
  expect(get('featbenefit','srd-2024_boon-of-irresistible-offense_1').description.text).toContain('Strength or');
  expect(get('featbenefit','srd-2024_boon-of-spell-recall_1').description.text).toContain('Intelligence');
  expect(get('characterclass','srd-2024_fighter').fields.saving_throws).toEqual(['str','con']);
  expect(get('characterclass','srd-2024_monk').fields.saving_throws).toEqual(['str','dex']);
  expect(get('characterclass','srd-2024_wizard').fields.primary_abilities).toEqual(['int']);
  expect(get('classfeature','srd-2024_druid_druid-spell-list').description.text).toContain('Level 9 Druid Spells');
  expect(get('classfeature','srd-2024_fighter_indomitable').description.text).toContain('twice before a Long Rest');
  expect(get('classfeature','srd-2024_fighter_champion_remarkable-athlete').description.text).toContain('Critical');
  expect(get('classfeatureitem','srd-2024_sorcerer_draconic-sorcery_dragon-dragon-companion').fields.level).toBe(18);
  for(const parent of ['srd-2024_bard_bard-subclass','srd-2024_monk_deflect-attacks']) {
    const grant=loaded.records.find(r=>r.category==='classfeatureitem'&&r.fields.parent===parent&&r.fields.level===3)!;
    expect(grant.provenance.provider).toBe(parent === 'srd-2024_bard_bard-subclass' ? 'official-srd' : 'open5e');
    expect(grant.dependencies.some(d=>d.targetKey===parent&&d.status==='resolved')).toBe(true);
  }
});

it('preserves casting-time choices/triggers and independently checked higher-level spell values', () => {
  const spell=(name:string)=>loaded.records.find(r=>r.category==='spell'&&r.source.pk===`srd-2024_${name}`)!;
  const option=(name:string,tier:number)=>loaded.records.find(r=>r.category==='spellcastingoption'&&r.fields.parent===`srd-2024_${name}`&&r.fields.type===`slot_level_${tier}`)!;
  expect(spell('awaken').fields.casting_time).toBe('8 hours');
  expect(spell('clairvoyance').fields.casting_time).toBe('10 minutes');
  expect(spell('plant-growth').fields.casting_time).toContain('8 hours (Enrichment)');
  expect(spell('divine-smite').fields.casting_time).toContain('immediately after hitting');
  expect(spell('freedom-of-movement').fields.range_unit).toBeNull();
  expect(spell('bane').fields.target_count).toBe(3);
  expect(option('bane',2).fields.target_count).toBe(4);
  expect(option('bless',2).fields.target_count).toBe(4);
  expect(option('disintegrate',7).fields.damage_roll).toBe('13d6 + 40');
  expect(option('aid',3).description.text).toContain('total increase of 10');
  expect(option('geas',7).fields.duration).toBe('365 days');
  expect(option('geas',9).fields.duration).toBe('until ended by Remove Curse, Greater Restoration, or Wish');
  expect(option('conjure-celestial',8).fields.damage_roll).toBe('7d12');
  const report=JSON.parse(Buffer.from(built.files.get('source-audits/s03-spell-options.json')!).toString());
  expect(report.checkCount).toBe(1569);expect(report.failures).toEqual([]);expect(report.unresolved).toEqual([]);
});

it('preserves unknown creature attributes, printed subtypes and complete named-language links', () => {
  const creature=(name:string)=>loaded.records.find(r=>r.category==='creature'&&r.source.pk===`srd-2024_${name}`)!;
  const aboleth=creature('aboleth');
  expect(aboleth.fields.weight).toBeNull();expect(aboleth.fields.normal_sight_range).toBeNull();expect(aboleth.fields.armor_detail).toBeNull();
  expect(aboleth.source.fields.weight).toBe('0.000');expect(aboleth.source.fields.normal_sight_range).toBe(10560);
  expect(creature('tyrannosaurus-rex').fields.subcategory).toBe('Dinosaur');
  expect(creature('assassin').fields.languages).toContain('thieves-cant');
  expect(creature('cloaker').fields.languages).not.toContain('common');
  expect(creature('blink-dog').fields.languages).toContain('srd-5.2.1_language_blink-dog');
  for(const slug of ['blink-dog','gnoll','otyugh','sahuagin','worg']) {
    const language=loaded.records.find(r=>r.category==='language'&&r.source.pk===`srd-5.2.1_language_${slug}`)!;
    expect(language.provenance.provider).toBe('official-srd');expect(language.description.text).toContain('Languages:');
    expect(language.fields.is_secret).toBeUndefined();expect(language.fields.script_language).toBeUndefined();
  }
  const invalid=structuredClone(aboleth);invalid.fields.normal_sight_range=-1;
  expect(normalizedContentRecordSchema.safeParse(invalid).success).toBe(false);
});

it('preserves complete action qualifiers, canonical recharge/form metadata and unprinted attack classification', () => {
  const action=(pk:string)=>loaded.records.find(r=>r.category==='creatureaction'&&r.source.pk===pk)!;
  expect(action('srd-2024_cloaker_phantasms-recharge-after-a-short-or-long-rest').fields.uses_type).toBe('RECHARGE_AFTER_REST');
  expect(action('srd-2024_basilisk_petrifying-gaze-recharge-4-6').fields).toMatchObject({uses_type:'RECHARGE_ON_ROLL',uses_param:4});
  const haunt=action('srd-2024_night-hag_nightmare-haunting');
  expect(haunt.name).toContain('Requires Soul Bag');expect(haunt.fields.limited_to_form).toBeNull();
  expect(action('srd-2024_weretiger_prowl-tiger-or-hybrid-form-only').fields.limited_to_form).toBe('Tiger or Hybrid Form Only');
  const attack=loaded.records.find(r=>r.category==='creatureactionattack')!;
  expect(attack.fields.attack_type).toBeNull();expect(attack.source.fields.attack_type).toBe('WEAPON');
});

it('retains complete general rules, point-buy/trinket tables and missing enclosing sections', () => {
  const get=(pk:string)=>loaded.records.find(r=>r.source.pk===pk)!;
  expect(get('srd-2024_d20-tests').description.text).toContain('6: Compare the Total');
  expect(get('srd-2024_create-your-character_ability-scores').description.text).toContain('| 9 | 1 |');
  expect(get('srd-2024_trinkets').description.text).toContain('| 00 |');
  expect(get('srd-5.2.1_general_actions').description.text).toContain('Bonus Actions');
  expect(get('srd-5.2.1_general_level-advancement').description.text).toContain('355,000');
  expect(get('srd-5.2.1_general_multiclass-proficiency-bonus').description.text).toContain('total character level');
  expect(get('srd-5.2.1_language_common-sign-language').name).toBe('Common Sign Language');
});

it('reconciles repeated class grants, aliases and distinct focus/catalogue prices', () => {
  const get = (key: string) => loaded.records.find(r => r.source.pk === key)!;
  expect(get('srd-5.2.1_bard_expertise_9').fields.level).toBe(9);
  expect(get('srd-5.2.1_sorcerer_metamagic_17').fields.level).toBe(17);
  const deflect = loaded.records.find(r => r.category === 'classfeatureitem' && r.source.pk === 'srd-2024_monk_deflect-attacks')!;
  expect(deflect.fields.parent).toBe('srd-2024_monk_deflect-attacks');
  expect(deflect.source.fields.parent).toBe('srd-2024_monk_stunning-strike');
  expect(get('srd-5.2.1_monk_deflect-attacks_3').aliasOf).toBe(deflect.id);
  expect(get('srd-2024_bard_cantrips').description.text).toContain('| 20 |');
  expect(get('srd-2024_paladin').description.text).toContain('Oath');
  expect(get('srd-2024_airship').fields).toMatchObject({ armor_class: 13, hit_points: 300, category: 'airborne-vehicle', weight: null });
  expect(get('srd-2024_airship').description.text).toContain('| Airship | 8 mph | 10 | 20 | 1 | 13 | 300 |');
  expect(Number(get('srd-2024_quarterstaff').fields.cost)).toBe(0.2);
  const focus = get('srd-5.2.1_arcane-focus-staff');
  expect(Number(focus.fields.cost)).toBe(5); expect(focus.fields.weapon).toBe('srd-2024_quarterstaff');
  expect(get('srd-2024_spell-scroll').fields.cost).toBeNull();
  expect(Number(get('srd-5.2.1_spell-scroll-level-1').fields.cost)).toBe(50);
});

it('distinguishes actual spell rolls and dealt damage from selection dice, bonuses and defenses', () => {
  const get = (key: string) => loaded.records.find(r => r.source.pk === key)!;
  expect(get('srd-2024_bless').fields).toMatchObject({ target_count: 3, attack_roll: false, damage_roll: '' });
  expect(get('srd-2024_resistance').fields.damage_roll).toBe('');
  expect(get('srd-2024_freedom-of-movement').source.fields.damage_roll).toBe('10d6');
  expect(get('srd-2024_freedom-of-movement').fields).toMatchObject({ damage_roll: '', damage_types: [], saving_throw_ability: '', shape_type: null });
  expect(get('srd-2024_cure-wounds').fields.damage_roll).toBe('2d8 + your spellcasting ability modifier');
  expect(get('srd-2024_sorcerous-burst').fields.damage_types).toEqual(['acid','cold','fire','lightning','poison','psychic','thunder']);
  expect(get('srd-2024_spirit-guardians').fields).toMatchObject({ shape_type: 'emanation', shape_size: 15, shape_size_unit: 'feet' });
  expect(get('srd-2024_teleportation-circle').fields).toMatchObject({ shape_type: 'circle', shape_size: 5 });
  expect(get('srd-2024_prismatic-wall').fields.saving_throw_ability).toBeNull();
  expect(get('srd-2024_wind-walk').fields.target_count).toBe(11);
});

it('fills missing casting overrides and retains the full conditional upgrade paragraph in every variant', () => {
  const get = (parent: string, type: string) => loaded.records.find(r => r.category === 'spellcastingoption' && r.fields.parent === `srd-2024_${parent}` && r.fields.type === type)!;
  expect(get('cure-wounds','slot_level_2').fields.damage_roll).toBe('4d8 + your spellcasting ability modifier');
  expect(get('false-life','slot_level_2').fields.damage_roll).toBe('2d4 + 9');
  expect(get('arcane-hand','slot_level_6').fields.damage_roll).toBe('7d8');
  expect(get('chromatic-orb','slot_level_2').fields.target_count).toBe(3);
  expect(get('create-undead','slot_level_9').fields.target_count).toBe(6);
  expect(get('create-undead','slot_level_9').description.text).toContain('two Mummies');
  const variants=loaded.records.filter(r => r.category==='spellcastingoption');
  expect(variants).toHaveLength(682);
  for (const variant of variants) expect(variant.description.text).toContain('Printed upgrade rule:');
  const completeness=JSON.parse(Buffer.from(built.files.get('source-audits/s03-spell-override-completeness.json')!).toString());
  expect(completeness.checkCount).toBe(4774); expect(completeness.failures).toEqual([]); expect(completeness.unresolved).toEqual([]);
});

it('loads the actual approved release through the default seed path', () => {
  expect(normalized.baselineComplete).toBe(true);
  const report=JSON.parse(readFileSync(resolve(root,'docs/content/s03-bundle-report.json'),'utf8'));
  const seed=loadOfflineBundle(resolve(root,'packages/content/generated/release',report.bundleId),report.bundleId);
  expect(seed.manifest.status).toBe('baseline-complete'); expect(seed.records).toHaveLength(7107);
  expect(seed.usableDefinitions().length).toBeGreaterThan(0);
  expect(new BuiltinGenerations().retain(seed).addedVersions).toBe(7107);
});

it('accepts a fully bound synthetic reviewed fixture and detects changed review evidence', () => {
  const synthetic = structuredClone(materials), proof = Buffer.from('{"syntheticTestOnly":true}\n');
  synthetic.input.baselineReview = { status: 'reviewed', sourceCommit: built.manifest.sourceCommit, adapterRevision: normalized.adapterRevision,
    correctionRevision: digest(correctionSetSchema.parse(synthetic.input.corrections)), recordsSha256: digest(normalized.records),
    headingsSha256: digest(synthetic.input.printedHeadings), classTablesSha256: digest(normalized.classTables), reviewedBy: 'synthetic-fixture-only',
    evidence: [{ path: 'fixtures/synthetic-review.json', sha256: hashBytes(proof) }] };
  synthetic.reviewEvidence = [{ path: 'fixtures/synthetic-review.json', bytes: proof }];
  // This synthetic in-memory disposition never changes the actual review or writes a release artifact.
  (synthetic.parityFindings as { unresolved: unknown[] }).unresolved = [];
  const approved = createContentBundle(normalizeOpen5e(synthetic.input), synthetic);
  const decoded = decodeContentBundle(approved.files, approved.manifest.bundleId);
  expect(decoded.manifest.status).toBe('baseline-complete');
  expect(decoded.usableDefinitions().length).toBeGreaterThan(0);
  expect(new BuiltinGenerations().retain(decoded).addedVersions).toBe(7107);
  const altered = new Map(approved.files); altered.set('review-evidence/0.json', Buffer.from('changed proof'));
  expect(() => decodeContentBundle(altered, reseal(altered))).toThrow('Review evidence hash mismatch');
  expect(normalized.baselineComplete).toBe((materials.input.baselineReview as { status: string }).status === 'reviewed');
}, 60_000);

it('rejects missing/extra files, modified bytes and an unpinned identity', () => {
  const missing = new Map(built.files); missing.delete('corrections.json');
  expect(() => decodeContentBundle(missing, built.manifest.bundleId, 'review')).toThrow('file set');
  const extra = new Map(built.files); extra.set('unexpected.txt', Buffer.from('extra'));
  expect(() => decodeContentBundle(extra, built.manifest.bundleId, 'review')).toThrow('file set');
  const corrupt = new Map(built.files); corrupt.set('changes.md', Buffer.from('edited'));
  expect(() => decodeContentBundle(corrupt, built.manifest.bundleId, 'review')).toThrow('hash mismatch');
  expect(() => decodeContentBundle(built.files, '0'.repeat(64), 'review')).toThrow('identity mismatch');
});

it('rejects traversal and duplicate receipts before touching payloads', () => {
  const bad = new Map(built.files), manifest = structuredClone(built.manifest);
  manifest.files[0]!.path = '../escape.json'; bad.set('manifest.json', bytes(manifest));
  expect(() => decodeContentBundle(bad, built.manifest.bundleId, 'review')).toThrow();
  manifest.files[0]!.path = manifest.files[1]!.path;
  const { bundleId: _ignored, ...body } = manifest; manifest.bundleId = digest(body); bad.set('manifest.json', bytes(manifest));
  expect(() => decodeContentBundle(bad, manifest.bundleId, 'review')).toThrow('Duplicate');
});

it('rejects resealed index, category, dependency and source-parity inconsistencies', () => {
  const index = new Map(built.files); const content = JSON.parse(Buffer.from(index.get('index.json')!).toString());
  content.records[0].scope = 'different'; index.set('index.json', bytes(content));
  expect(() => decodeContentBundle(index, reseal(index), 'review')).toThrow('index mismatch');
  const report = new Map(built.files); const evidence = JSON.parse(Buffer.from(report.get('parity-findings.json')!).toString());
  evidence.correctionFileSha256 = '0'.repeat(64); report.set('parity-findings.json', bytes(evidence));
  expect(() => decodeContentBundle(report, reseal(report), 'review')).toThrow('Stale source parity');
  const category = new Map(built.files), categoryPath = 'source-audits/s03-creature-attacks.json';
  const categoryEvidence = JSON.parse(Buffer.from(category.get(categoryPath)!).toString());
  categoryEvidence.correctionFileSha256 = '0'.repeat(64);category.set(categoryPath,bytes(categoryEvidence));
  expect(()=>decodeContentBundle(category,reseal(category),'review')).toThrow('Source audit evidence hash mismatch');
  const categoryProvenance = JSON.parse(Buffer.from(category.get('provenance.json')!).toString());
  categoryProvenance.sourceAudits.find((a: {path:string})=>a.path===categoryPath).sha256=hashBytes(category.get(categoryPath)!);
  category.set('provenance.json',bytes(categoryProvenance));
  expect(()=>decodeContentBundle(category,reseal(category),'review')).toThrow('Stale category audit');
  const duplicate = new Map(built.files); const path = 'records/spell.jsonl', lines = Buffer.from(duplicate.get(path)!).toString().trimEnd().split('\n');
  lines.push(lines[0]!); duplicate.set(path, Buffer.from(lines.join('\n') + '\n'));
  expect(() => decodeContentBundle(duplicate, reseal(duplicate), 'review')).toThrow('inventory/digest');
}, 60_000);

it('writes immutable generations idempotently and rejects edits without replacing them', () => {
  const parent = mkdtempSync(join(tmpdir(), 'dnd-bundle-'));
  try {
    const first = writeBundleGeneration(parent, built); expect(first.written).toBe(true);
    expect(writeBundleGeneration(parent, built).written).toBe(false);
    const file = join(first.directory, 'changes.md'); writeFileSync(file, 'unacknowledged edit');
    expect(() => writeBundleGeneration(parent, built)).toThrow('immutable generation differs');
    expect(readFileSync(file, 'utf8')).toBe('unacknowledged edit');
  } finally { rmSync(parent, { recursive: true, force: true }); }
}, 60_000);

it('cleans only its staging directory after a failed file write', () => {
  const parent = mkdtempSync(join(tmpdir(), 'dnd-bundle-stage-')), originalWrite = fs.writeFileSync;
  try {
    fs.writeFileSync = ((...args: Parameters<typeof fs.writeFileSync>) => { if (String(args[0]).endsWith('index.json')) throw new Error('injected write failure'); return originalWrite(...args); }) as typeof fs.writeFileSync;
    syncBuiltinESMExports();
    expect(() => writeBundleGeneration(parent, built)).toThrow('injected write failure');
    expect(readdirSync(parent)).toEqual([]);
  } finally { fs.writeFileSync = originalWrite; syncBuiltinESMExports(); rmSync(parent, { recursive: true, force: true }); }
});

it('retains both generations, deduplicates imports, and previews semantic versus revision-only updates', () => {
  const changed = changedMaterials(), incomingBytes = createContentBundle(normalizeOpen5e(changed.input), changed, 'review');
  const incoming = decodeContentBundle(incomingBytes.files, incomingBytes.manifest.bundleId, 'review');
  const retained = new BuiltinGenerations();
  expect(retained.retain(loaded, 'review').addedVersions).toBe(7107);
  expect(retained.retain(loaded, 'review')).toEqual({ addedVersions: 0, alreadyPresent: true });
  expect(retained.retain(incoming, 'review').addedVersions).toBe(7107);
  const before = loaded.records.find(r => r.source.pk === 'srd-2024_identify')!;
  const after = incoming.get(before.id, incoming.manifest.normalizationRevision)!;
  expect(retained.get(before.id, before.revision)?.name).toBe('Identify');
  expect(retained.get(after.id, after.revision)?.name).toBe('Identify synthetic update');
  const changes = diffContentBundles(loaded, incoming);
  expect(changes.filter(c => c.kind === 'changed')).toHaveLength(1);
  expect(changes.find(c => c.kind === 'changed')?.fields).toEqual(expect.arrayContaining(['/name', '/fields/name']));
  expect(changes.filter(c => c.kind === 'revision-only')).toHaveLength(7106);
  expect(diffContentBundles(loaded, loaded)).toEqual([]);
}, 60_000);

it('freezes retained payloads and enforces exact historical revision lookup', () => {
  const first = loaded.records[0]!;
  expect(() => { first.name = 'mutated'; }).toThrow();
  expect(() => { first.fields.changed = true; }).toThrow();
  expect(loaded.get(first.id, '0'.repeat(64))).toBeUndefined();
});

it('loads from a standalone artifact without source reads or network calls', () => {
  const parent = mkdtempSync(join(tmpdir(), 'dnd-bundle-offline-'));
  try {
    const standalone = normalized.baselineComplete ? createContentBundle(normalized, materials) : built;
    const { directory } = writeBundleGeneration(parent, standalone);
    const script = `
      import fs from 'node:fs'; import net from 'node:net'; import http from 'node:http'; import https from 'node:https';
      import { syncBuiltinESMExports } from 'node:module'; import { resolve, sep } from 'node:path';
      const api = await import(process.argv[1]); const root = resolve(process.argv[2]);
      const read = fs.readFileSync; fs.readFileSync = (path, ...args) => {
        if (!resolve(String(path)).startsWith(root + sep)) throw new Error('Read outside standalone bundle'); return read(path, ...args);
      };
      const forbidden = () => { throw new Error('Unexpected network access'); };
      globalThis.fetch = forbidden; net.connect = forbidden; net.createConnection = forbidden; http.request = forbidden; https.request = forbidden;
      syncBuiltinESMExports();
      const loaded = process.argv[4] === 'seed' ? api.loadOfflineBundle(root, process.argv[3]) : api.loadOfflineBundle(root, process.argv[3], 'review'); console.log(loaded.records.length);
    `;
    const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script,
      pathToFileURL(resolve(root, 'packages/content/src/bundle-files.ts')).href, directory, standalone.manifest.bundleId, normalized.baselineComplete ? 'seed' : 'review'], { cwd: parent, encoding: 'utf8', timeout: 60_000 });
    expect(child.status, child.stderr).toBe(0); expect(child.stdout.trim()).toBe('7107');
  } finally { rmSync(parent, { recursive: true, force: true }); }
}, 60_000);
