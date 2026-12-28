import { createHash } from 'node:crypto';
import { z } from 'zod';
import contracts from './field-contracts.json' with { type: 'json' };
import relationContracts from './relations.json' with { type: 'json' };
import {
  contentRecordSchema, correctionSetSchema, fixtureSchema, baselineReviewSchema, classTableRowSchema,
  type ContentRecord, type CorrectionSet, type Diagnostic, type Fixture,
} from '../../schemas.ts';

export const OPEN5E_COMMIT = 'e69ac13b49dae6a9d84abf38fc674fe1db5b392b';
export const ADAPTER_REVISION = 'open5e/srd-2024@9';
export const SOURCE_PREFIX = 'data/v2/wizards-of-the-coast/srd-2024/';
export const REPOSITORY = 'https://github.com/open5e/open5e-api';
const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
type Json = z.infer<ReturnType<typeof z.json>>;
type FieldContract = { types: string[]; required: boolean; items?: string[] };
const fieldContracts: Record<string, Record<string, FieldContract>> = contracts;
const relations: Record<string, Record<string, { model: string; many: boolean }>> = relationContracts;
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
}
export const digest = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');
export const identity = (model: string, key: string | number): string => canonical([model, key]);
/** Stable UUID, independent of names, file order, corrections and generation revision. */
export function contentId(model: string, key: string | number): string {
  const h = digest(['dnd/open5e/identity@1', model, key]);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export interface SourceFile { path: string; sha256: string; records: unknown[] }
const coverageEntrySchema = z.object({
  id: z.string(), source: z.string(), scope: z.enum(['enabled', 'deferred']),
  concreteFixtureIds: z.array(z.string()), deferredReason: z.string().optional(),
}).passthrough();
const policySchema = z.object({ deferred: z.record(z.string(), z.record(z.string(), z.string())),
  deferredBranches: z.record(z.string(), z.record(z.string(), z.string())) }).strict();
export interface NormalizeInput {
  files: SourceFile[];
  corrections: unknown;
  correctionFileSha256: string;
  coverage: unknown[];
  policy: unknown;
  baselineReview?: unknown;
  /** Hash-verified A02 printed reconciliation; retained gaps explicitly block S03. */
  printedHeadings: { category: string; kind: string; heading?: string; page?: number; match?: string; candidateIds?: string[];
    class?: string; level?: number; entries?: string[]; values?: (string | number)[] }[];
}
export interface NormalizationResult {
  adapterRevision: string; revision: string; records: ContentRecord[];
  diagnostics: Diagnostic[]; rejected: { file: string; index: number; source: unknown }[];
  classTables: { class: string; level: number; page: number; columns: { entryId: string; value: string | number; sourceRecordId: string | null }[] }[];
  baselineComplete: boolean;
}
function typeOf(value: Json): string {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value;
}
/** Closed pinned field contracts plus semantic checks, never executing upstream Python. */
export function fieldErrors(record: Fixture, officialAddition = false): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  const spec = fieldContracts[record.model];
  if (!spec) return [{ field: '$model', message: 'Unsupported source model' }];
  for (const [field, contract] of Object.entries(spec)) {
    const value = record.fields[field];
    if (value === undefined) {
      if (contract.required && (!officialAddition || ['name', 'desc', 'document', 'category', 'rarity', 'requires_attunement'].includes(field))) errors.push({ field, message: 'Required source field missing' });
      continue;
    }
    const t = typeOf(value);
    if (!contract.types.includes(t) && !(t === 'integer' && contract.types.includes('number')))
      errors.push({ field, message: `Expected ${contract.types.join('|')}, received ${t}` });
    if (Array.isArray(value) && value.some(item => !contract.items?.includes(typeOf(item))))
      errors.push({ field, message: 'Invalid list member type' });
    if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))))
      errors.push({ field, message: 'Finite safe numeric value required' });
    if (field.startsWith('ability_score_') && typeof value === 'number' && (!Number.isInteger(value) || value < 1 || value > 30))
      errors.push({ field, message: 'Ability score must be an integer from 1 to 30' });
    if (record.model === 'api_v2.spell' && field === 'level' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 9))
      errors.push({ field, message: 'Spell level must be an integer from 0 to 9' });
    if (record.model === 'api_v2.classfeatureitem' && field === 'level' && (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 20))
      errors.push({ field, message: 'Class feature level must be an integer from 1 to 20' });
    if (/^(walk|fly|swim|burrow|climb|.*_range|range|shape_size|target_count|hit_points|armor_class|weight|cost|material_cost|distance|reach)$/.test(field) && value !== null && !(record.model === 'api_v2.spellcastingoption' && field === 'range' && typeof value === 'string' && /^\d+ feet$/.test(value))) {
      if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+(?:\.\d+)?$/.test(String(value)) || !Number.isFinite(Number(value)))
        errors.push({ field, message: 'Finite nonnegative source number required' });
    }
  }
  for (const field of Object.keys(record.fields)) if (!spec[field]) errors.push({ field, message: 'Unknown field for pinned schema revision' });
  return errors;
}

/** Runtime boundary for consumers/B07 validators; invalid retained rows are inspectable only. */
export const normalizedContentRecordSchema = contentRecordSchema.superRefine((record, context) => {
  if (record.coverage.data !== 'mapped') return;
  for (const issue of fieldErrors({ model: record.source.model, pk: record.source.pk, fields: record.fields }, record.provenance.provider === 'official-srd'))
    context.addIssue({ code: 'custom', path: ['fields', issue.field], message: issue.message });
  if (record.dependencies.some(d => d.status === 'missing')) context.addIssue({ code: 'custom', path: ['dependencies'], message: 'Mapped records cannot have missing references' });
  if (typeof record.fields.name === 'string' && record.name !== record.fields.name) context.addIssue({ code: 'custom', path: ['name'], message: 'Name differs from validated fields' });
});

export function normalizeOpen5e(input: NormalizeInput): NormalizationResult {
  const corrections: CorrectionSet = correctionSetSchema.parse(input.corrections);
  if (corrections.sourceCommit !== OPEN5E_COMMIT) throw new Error('Correction source commit mismatch');
  const policy = policySchema.parse(input.policy);
  const coverageEntries = input.coverage.map(row => coverageEntrySchema.parse(row));
  const correctionRevision = digest(corrections);
  // A generation-wide revision pins the entire dependency closure, including cycles.
  const revision = digest({ adapter: ADAPTER_REVISION, contracts, relationContracts, corrections, correctionFileSha256: input.correctionFileSha256,
    files: input.files.map(f => ({ path: f.path, sha256: f.sha256, recordsSha256: digest(f.records.map(digest).sort()) })).sort((a, b) => compare(a.path, b.path)),
    coverage: [...coverageEntries].sort((a, b) => compare(a.id, b.id)), policy, printedHeadings: input.printedHeadings });
  const diagnostics: Diagnostic[] = [];
  const rejected: NormalizationResult['rejected'] = [];
  const report = (code: string, record: string, field: string, message: string, blocksBaseline = true, severity: Diagnostic['severity'] = blocksBaseline ? 'error' : 'warning') =>
    diagnostics.push({ code, record, field, message, blocksBaseline, severity });
  const rows = new Map<string, { source: Fixture; fields: Fixture['fields']; file: SourceFile; correctionIds: string[]; addition?: CorrectionSet['additions'][number] }>();
  for (const file of [...input.files].sort((a, b) => compare(a.path, b.path))) {
    for (const [index, raw] of file.records.entries()) {
      const parsed = fixtureSchema.safeParse(raw);
      if (!parsed.success) { rejected.push({ file: file.path, index, source: raw }); report('MALFORMED_FIXTURE', file.path, String(index), parsed.error.message); continue; }
      const source = parsed.data, key = identity(source.model, source.pk);
      if (rows.has(key)) { rejected.push({ file: file.path, index, source }); report('DUPLICATE_ID', key, '$id', 'Duplicate model/key identity; no last-writer replacement'); continue; }
      rows.set(key, { source, fields: structuredClone(source.fields), file, correctionIds: [] });
    }
  }
  const correctionIds = new Set<string>();
  for (const correction of corrections.corrections) {
    if (correctionIds.has(correction.id)) throw new Error(`Duplicate correction ID: ${correction.id}`);
    correctionIds.add(correction.id);
    const key = identity(correction.model, correction.key), row = rows.get(key);
    if (!row || !(correction.field in row.fields) || digest(row.fields[correction.field]) !== correction.beforeSha256)
      throw new Error(`Stale or missing correction preimage: ${correction.id}`);
    row.fields[correction.field] = structuredClone(correction.value);
    row.correctionIds.push(correction.id);
  }
  for (const addition of corrections.additions) {
    if (correctionIds.has(addition.id)) throw new Error(`Duplicate correction ID: ${addition.id}`);
    correctionIds.add(addition.id);
    const key = identity(addition.record.model, addition.record.pk);
    if (rows.has(key)) throw new Error(`Addition identity collision: ${addition.id}`);
    rows.set(key, { source: addition.record, fields: structuredClone(addition.record.fields),
      file: { path: 'data/corrections/srd-5.2.1/corrections.json', sha256: input.correctionFileSha256, records: [] }, correctionIds: [addition.id], addition });
  }
  const byCoverage = new Map<string, z.infer<typeof coverageEntrySchema>>();
  for (const entry of coverageEntries) {
    const key = identity(`api_v2.${entry.source.replace('.json', '').toLowerCase()}`, entry.id);
    if (byCoverage.has(key)) throw new Error(`Duplicate coverage identity: ${key}`);
    byCoverage.set(key, entry);
    if (!rows.has(key)) report('MISSING_COVERAGE_RECORD', key, '$coverage', 'A02 coverage identity absent');
  }
  const excluded = new Map(corrections.excludedVariants.map(row => [identity(row.model, row.key), row]));
  for (const exclusion of corrections.excludedVariants) {
    const row = rows.get(identity(exclusion.model, exclusion.key));
    if (!row || digest(row.source) !== exclusion.beforeSha256) throw new Error(`Stale exclusion preimage: ${exclusion.id}`);
    if (correctionIds.has(exclusion.id)) throw new Error(`Duplicate correction ID: ${exclusion.id}`);
    correctionIds.add(exclusion.id); row.correctionIds.push(exclusion.id);
  }
  const annotations = new Map<string, CorrectionSet['annotations'][number]>();
  for (const annotation of corrections.annotations) {
    const key = identity(annotation.model, annotation.key), row = rows.get(key);
    if (!row || digest(row.source) !== annotation.beforeSha256) throw new Error(`Stale annotation preimage: ${annotation.id}`);
    if (annotations.has(key) || correctionIds.has(annotation.id)) throw new Error(`Duplicate annotation: ${annotation.id}`);
    if (annotation.aliasOfKey !== undefined) {
      const target = rows.get(identity(annotation.model, annotation.aliasOfKey));
      if (!target || annotation.aliasOfKey === annotation.key || canonical(target.fields) !== canonical(row.fields)) throw new Error(`Invalid alias: ${annotation.id}`);
      if (corrections.annotations.some(a => a.model === annotation.model && a.key === annotation.aliasOfKey && a.aliasOfKey !== undefined)) throw new Error(`Alias chains are not permitted: ${annotation.id}`);
    }
    correctionIds.add(annotation.id); row.correctionIds.push(annotation.id); annotations.set(key, annotation);
  }
  const invalid = new Set<string>();
  const records: ContentRecord[] = [];
  for (const [key, row] of [...rows].sort(([a], [b]) => compare(a, b))) {
    const { source, fields, file } = row;
    const issues = fieldErrors({ ...source, fields }, !!row.addition);
    for (const issue of issues) report('INVALID_FIELD', key, issue.field, issue.message);
    if (issues.length) invalid.add(key);
    if (excluded.has(key)) {
      invalid.add(key);
      report('INVALID_PRINTED_VARIANT', key, '$variant', excluded.get(key)!.reason, false);
    }
    const dependencies: ContentRecord['dependencies'] = [];
    const appendDependency = (field: string, targetModel: string, targetKey: unknown) => {
      if (targetKey === null || targetKey === undefined) return;
      if (typeof targetKey !== 'string' && typeof targetKey !== 'number') { report('INVALID_REFERENCE', key, field, 'Reference key must be scalar'); invalid.add(key); return; }
      const target = identity(targetModel, targetKey);
      const status = rows.has(target) ? 'resolved' : targetModel === 'api_v2.image' ? 'excluded-image' : 'missing';
      dependencies.push({ field, targetModel, targetKey, targetId: contentId(targetModel, targetKey), revision, status });
      if (status !== 'resolved') {
        report(status === 'missing' ? 'MISSING_REFERENCE' : 'EXCLUDED_IMAGE', key, field, `${targetModel}:${targetKey}`, status === 'missing');
        if (status === 'missing') invalid.add(key);
      }
    };
    for (const [field, relation] of Object.entries(relations[source.model] ?? {})) {
      if (relation.model === 'api_v2.contenttype') continue; // Django natural keys resolved below, never treated as a fixture PK.
      if (row.addition && fields[field] === undefined) continue;
      if (fields[field] === null && fieldContracts[source.model]?.[field]?.types.includes('null')) continue;
      const values = relation.many ? fields[field] : [fields[field]];
      if (!Array.isArray(values)) { report('INVALID_REFERENCE', key, field, 'Expected relation list'); invalid.add(key); continue; }
      for (const value of values) appendDependency(field, relation.model, value);
    }
    if (source.model === 'api_v2.crossreference') for (const prefix of ['source', 'reference']) {
      const type = fields[`${prefix}_content_type`];
      if (!Array.isArray(type) || type.length !== 2 || type.some(v => typeof v !== 'string')) {
        report('INVALID_GENERIC_REFERENCE', key, prefix, 'Expected two-string ContentType natural key'); invalid.add(key);
      } else appendDependency(`${prefix}_object_key`, type.join('.'), fields[`${prefix}_object_key`]);
    }
    const annotation = annotations.get(key);
    for (const supplement of annotation?.supplements ?? []) appendDependency(`$supplement:${supplement.kind}`, supplement.model, supplement.key);
    for (const choice of annotation?.choices ?? []) if (choice.kind === 'base-weapon')
      for (const value of choice.values) appendDependency('$baseWeaponChoice', 'api_v2.weapon', value);
    if (annotation?.aliasOfKey !== undefined) appendDependency('$alias', source.model, annotation.aliasOfKey);
    const entry = byCoverage.get(key);
    const components: ContentRecord['coverage']['components'] = structuredClone(annotation?.components ?? []);
    if (entry?.scope === 'deferred') {
      const kind = entry.source.replace('.json', '');
      const reason = Object.entries(policy.deferred).find(([, types]) => types[kind]?.split(' ').some(suffix => `srd-2024_${suffix}` === source.pk))?.[0] ?? entry.deferredReason ?? 'Reviewed A02 scope exclusion';
      components.push({ component: '$record', status: 'unavailable', reason });
      report('DEFERRED_BEHAVIOR', key, '$coverage', reason, false);
    }
    for (const [component, reason] of Object.entries(policy.deferredBranches[String(source.pk)] ?? {}).sort(([a], [b]) => compare(a, b))) components.push({ component, status: 'unavailable', reason });
    for (const field of ['blindsight_range', 'darkvision_range', 'tremorsense_range', 'truesight_range']) {
      if (typeof fields[field] === 'number' && fields[field] > 0) components.push({ component: field, status: 'unavailable', reason: 'special-sense' });
    }
    for (const c of components.filter(c => c.component !== '$record')) report('DEFERRED_COMPONENT', key, c.component, c.reason, false);
    const amount = fields.cost;
    const sourcePrice = typeof amount === 'string' ? { amount, currency: 'gp' as const, unit: 'source-unit' as const } : null;
    if (sourcePrice && /\.\d*[1-9]\d*$/.test(sourcePrice.amount)) report('FRACTIONAL_GOLD_REQUIRES_VALUATION', key, 'cost', 'Source price retained; explicit whole-gold single/bundle valuation required before generation', false);
    const documentOf = (current: typeof row, visited = new Set<string>()): string => {
      if (typeof current.fields.document === 'string') return current.fields.document;
      const parentRelation = relations[current.source.model]?.parent;
      const parentKey = current.fields.parent;
      if (parentRelation && (typeof parentKey === 'string' || typeof parentKey === 'number')) {
        const parentIdentity = identity(parentRelation.model, parentKey);
        const parent = rows.get(parentIdentity);
        if (parent && !visited.has(parentIdentity)) { visited.add(parentIdentity); return documentOf(parent, visited); }
      }
      return file.path.startsWith(SOURCE_PREFIX) ? 'srd-2024' : 'shared-metadata';
    };
    const document = documentOf(row);
    const documentRow = rows.get(identity('api_v2.document', document));
    const description = typeof fields.desc === 'string' ? fields.desc : typeof fields.description === 'string' ? fields.description : '';
    if (/\[[^\]]+\]\([^)]+\)/.test(description)) report('PROSE_LINK_REQUIRES_REVIEW', key, 'desc', 'Markdown links retained as text; not executable dependencies or fetched resources', file.path.startsWith(SOURCE_PREFIX));
    const scope = entry?.scope ?? (file.path.startsWith(SOURCE_PREFIX) || row.addition ? 'enabled' : 'support');
    records.push(contentRecordSchema.parse({
      schemaId: 'dnd/content-record@2', id: contentId(source.model, source.pk), revision,
      category: source.model.slice('api_v2.'.length), name: typeof fields.name === 'string' ? fields.name : String(source.pk),
      description: annotation?.description ?? { format: 'markdown', text: description }, fields, source,
      provenance: { provider: row.addition ? 'official-srd' : 'open5e', repository: REPOSITORY, commit: OPEN5E_COMMIT,
        model: source.model, key: source.pk, file: file.path, fileSha256: file.sha256,
        sourceUrl: row.addition?.sourceUrl ?? `https://raw.githubusercontent.com/open5e/open5e-api/${OPEN5E_COMMIT}/${file.path}`,
        document, declaredVersion: row.addition ? '5.2.1' : document === 'srd-2024' ? '5.2' : typeof documentRow?.fields.gamesystem === 'string' ? documentRow.fields.gamesystem : 'upstream-metadata', baseline: '5.2.1',
        sourceRole: row.addition ? 'baseline-addition' : file.path.startsWith(SOURCE_PREFIX) ? 'srd-2024' : 'shared-dependency',
        adapterRevision: ADAPTER_REVISION, correctionRevision, correctionIds: row.correctionIds, license: 'CC-BY-4.0' },
      dependencies, choices: annotation?.choices ?? [], aliasOf: annotation?.aliasOfKey !== undefined ? contentId(source.model, annotation.aliasOfKey) : null,
      materialRequirements: annotation?.materialRequirements ?? [],
      coverage: { data: invalid.has(key) ? 'invalid' : 'mapped', mechanics: 'not-implemented', tests: 'not-executed', scope,
        components, acceptanceCaseIds: entry?.concreteFixtureIds ?? [] }, sourcePrice, authoredValuation: null,
    }));
  }
  // Owning aggregates retain their child dependency versions as well as child-to-parent links.
  const byId = new Map(records.map(record => [record.id, record]));
  for (const child of records) for (const dependency of [...child.dependencies]) {
    if (dependency.field !== 'parent' || dependency.status !== 'resolved') continue;
    const parent = byId.get(dependency.targetId)!;
    parent.dependencies.push({ field: `$children:${child.category}`, targetModel: child.source.model,
      targetKey: child.source.pk, targetId: child.id, revision, status: 'resolved' });
  }
  // Diagnose contradictory class table rows without deleting either upstream identity.
  const levels = new Map<string, ContentRecord[]>();
  for (const record of records.filter(r => r.category === 'classfeatureitem' && r.aliasOf === null && r.fields.column_value !== null)) {
    const group = canonical([record.fields.parent, record.fields.level]);
    levels.set(group, [...(levels.get(group) ?? []), record]);
  }
  for (const group of levels.values()) if (group.length > 1) for (const record of group) {
    report('AMBIGUOUS_TABLE_LEVEL', identity(record.source.model, record.source.pk), 'level', 'Multiple table children share parent and level; explicit resolution required');
    invalid.add(identity(record.source.model, record.source.pk));
  }
  const classTables: NormalizationResult['classTables'] = [];
  for (const table of input.printedHeadings.filter(h => h.category === 'class-table' && h.kind === 'level')) {
    if (!table.class || !table.level || !table.page || !table.entries || !table.values || table.entries.length !== table.values.length) throw new Error('Malformed printed class-table evidence');
    const columns: NormalizationResult['classTables'][number]['columns'] = [];
    for (const [index, entryId] of table.entries.entries()) {
      const expected = table.values[index]!;
      const sourceRows = levels.get(canonical([entryId, table.level])) ?? [];
      const source = sourceRows.length === 1 ? sourceRows[0] : undefined;
      const raw = source?.fields.column_value;
      let observed: string | number | undefined;
      if (typeof raw === 'string') {
        if (/^[+-]?\d+(?:(?:st|nd|rd|th)| ft\.)?$/.test(raw)) observed = parseInt(raw, 10);
        else if (/^\d*d\d+$/i.test(raw)) observed = raw.toLowerCase();
        else if (/^[—–-]$/.test(raw)) observed = 0;
      }
      // Sparse zero cells are explicit printed evidence, never a guessed grant.
      if (!sourceRows.length && expected === 0) observed = 0;
      if (observed !== expected) {
        report('CLASS_TABLE_MISMATCH', entryId, String(table.level), `Printed ${String(expected)}; source ${String(raw)}`);
        if (source) invalid.add(identity(source.source.model, source.source.pk));
      }
      columns.push({ entryId, value: expected, sourceRecordId: source?.id ?? null });
    }
    classTables.push(classTableRowSchema.parse({ class: table.class, level: table.level, page: table.page, columns }));
  }
  // Invalid dependencies remain visible and prevent publication of dependent records.
  let changed = true;
  while (changed) {
    changed = false;
    for (const record of records) {
      const key = identity(record.source.model, record.source.pk);
      if (invalid.has(key)) continue;
      const bad = record.dependencies.find(d => invalid.has(identity(d.targetModel, d.targetKey)));
      if (bad) { invalid.add(key); changed = true; report('INVALID_DEPENDENCY', key, bad.field, 'Referenced normalized record is invalid'); }
    }
  }
  for (const record of records) {
    if (invalid.has(identity(record.source.model, record.source.pk))) record.coverage.data = 'invalid';
    normalizedContentRecordSchema.parse(record);
  }
  const additionNames = new Set(corrections.additions.map(a => a.record.fields.name));
  const correctedFeatureNames = new Set(records.filter(r => r.category === 'classfeature' && r.provenance.correctionIds.length).map(r => r.name));
  for (const heading of input.printedHeadings) if (heading.kind === 'heading' && heading.match === 'unmatched-heading' && !additionNames.has(heading.heading)
    && !(heading.category === 'class-feature' && correctedFeatureNames.has((heading.heading ?? '').replace(/^Level \d+: /, ''))))
    report('MISSING_BASELINE_DEFINITION', heading.heading ?? '', '$baseline', `${heading.category}, printed page ${heading.page}: no approved source definition`);
  // Review is separate from immutable data revisions and cannot be a renderer-supplied boolean.
  const review = baselineReviewSchema.parse(input.baselineReview ?? { status: 'pending', reason: 'Full source-field/prose parity review pending' });
  if (review.status === 'pending') report('SEMANTIC_PARITY_REVIEW_REQUIRED', '$baseline', '$parity', review.reason);
  else if (review.sourceCommit !== OPEN5E_COMMIT || review.adapterRevision !== ADAPTER_REVISION || review.correctionRevision !== correctionRevision
    || review.recordsSha256 !== digest(records) || review.headingsSha256 !== digest(input.printedHeadings) || review.classTablesSha256 !== digest(classTables))
    report('STALE_PARITY_REVIEW', '$baseline', '$parity', 'Reviewed evidence does not match the exact normalized data, corrections, class tables and heading reconciliation');
  diagnostics.sort((a, b) => compare(canonical(a), canonical(b)));
  return { adapterRevision: ADAPTER_REVISION, revision, records, diagnostics, rejected, classTables,
    baselineComplete: !diagnostics.some(d => d.blocksBaseline) };
}

/** S03 must call this gate before describing or publishing a baseline-complete bundle. */
export function assertBaselineComplete(result: NormalizationResult): void {
  if (!result.baselineComplete || result.rejected.length || result.diagnostics.some(d => d.blocksBaseline))
    throw new Error('SRD 5.2.1 baseline incomplete; inspect normalization diagnostics');
}
