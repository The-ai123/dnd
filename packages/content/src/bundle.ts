import { createHash } from 'node:crypto';
import { z } from 'zod';
import fieldContracts from './adapters/open5e/field-contracts.json' with { type: 'json' };
import { canonical, digest, contentId, identity, normalizeOpen5e, normalizedContentRecordSchema,
  assertBaselineComplete, OPEN5E_COMMIT, type NormalizeInput, type NormalizationResult } from './adapters/open5e/adapter.ts';
import { contentRevisionSchema, baselineReviewSchema, correctionSetSchema, type ContentRecord } from './schemas.ts';

export const BUNDLE_FORMAT = 'dnd/content-bundle@1';
export type BundlePurpose = 'seed' | 'review';
export const hashBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const encoded = (value: unknown): Buffer => Buffer.from(`${canonical(value)}\n`, 'utf8');
const sourceIdentitySchema = z.object({ model: z.string(), pk: z.union([z.string(), z.number().int().safe()]), file: z.string() }).strict();
const countSchema = z.record(z.string(), z.number().int().safe().nonnegative());
const fileSchema = z.object({
  path: z.string().regex(/^(?:records\/[a-z]+\.jsonl|review-evidence\/[0-9]+\.json|source-audits\/[a-z0-9-]+\.json|cc-by-4\.0\.txt|[a-z-]+\.(?:json|md|txt))$/),
  sha256: contentRevisionSchema, bytes: z.number().int().positive().max(64 * 1024 * 1024),
}).strict();
export const bundleManifestSchema = z.object({
  format: z.literal(BUNDLE_FORMAT), bundleId: contentRevisionSchema, sourceCommit: z.literal(OPEN5E_COMMIT),
  adapterRevision: z.string(), normalizationRevision: contentRevisionSchema,
  status: z.enum(['review-only', 'baseline-complete']), baselineComplete: z.boolean(),
  originalRows: z.number().int().positive(), normalizedRows: z.number().int().positive(),
  categories: countSchema, dataStatus: countSchema, scopes: countSchema,
  recordsSha256: contentRevisionSchema, classTablesSha256: contentRevisionSchema,
  files: z.array(fileSchema).min(1).max(512),
}).strict();
export type BundleManifest = z.infer<typeof bundleManifestSchema>;
export interface BundleMaterials {
  input: NormalizeInput;
  originalIndex: unknown;
  upstreamManifest: unknown;
  correctionBytes: Uint8Array;
  attribution: string;
  license: string;
  changes: string;
  parityFindings: unknown;
  sourceAudits: { path: string; bytes: Uint8Array }[];
  reviewEvidence: { path: string; bytes: Uint8Array }[];
}
export interface BuiltBundle { manifest: BundleManifest; files: ReadonlyMap<string, Uint8Array> }
const counts = (values: string[]) => Object.fromEntries([...new Set(values)].sort().map(key => [key, values.filter(v => v === key).length]));
const verifiedBundleToken = Symbol('verified-content-bundle');
function validateParityFindings(value: unknown, correctionBytes: Uint8Array, purpose: BundlePurpose): void {
  const report = z.object({ sourceCommit: z.literal(OPEN5E_COMMIT), correctionRevision: z.string(), correctionFileSha256: contentRevisionSchema,
    failures: z.array(z.unknown()), unresolved: z.array(z.unknown()) }).passthrough().parse(value);
  const correction = correctionSetSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(correctionBytes)));
  if (report.correctionRevision !== correction.revision || report.correctionFileSha256 !== hashBytes(correctionBytes)) throw new Error('Stale source parity findings');
  if (purpose === 'seed' && (report.failures.length || report.unresolved.length)) throw new Error('Source parity findings are unresolved');
}
function validateInventory(result: NormalizationResult, originalIndex: unknown): void {
  const index = z.array(sourceIdentitySchema).parse(originalIndex);
  const original = new Map(result.records.filter(r => r.provenance.sourceRole !== 'baseline-addition').map(r => [identity(r.source.model, r.source.pk), r]));
  if (original.size !== index.length || new Set(index.map(row => identity(row.model, row.pk))).size !== index.length) throw new Error('Original inventory count/identity mismatch');
  for (const source of index) {
    const record = original.get(identity(source.model, source.pk));
    if (!record || record.provenance.file !== source.file) throw new Error('Original source inventory differs from normalized definitions');
  }
  const categories = Object.keys(counts(result.records.map(r => r.category))).sort();
  const expected = Object.keys(fieldContracts).map(model => model.slice('api_v2.'.length)).sort();
  if (canonical(categories) !== canonical(expected)) throw new Error('Required source categories missing or unexpected');
}

/** Deterministic bytes only. Seed generation fails before producing artifacts when parity is pending. */
export function createContentBundle(result: NormalizationResult, materials: BundleMaterials, purpose: BundlePurpose = 'seed'): BuiltBundle {
  if (purpose === 'seed') assertBaselineComplete(result);
  if (result.rejected.length) throw new Error('Cannot bundle rejected source rows');
  validateParityFindings(materials.parityFindings, materials.correctionBytes, purpose);
  validateInventory(result, materials.originalIndex);
  const files = new Map<string, Uint8Array>();
  const add = (path: string, bytes: Uint8Array) => { if (files.has(path)) throw new Error('Repeated output path'); files.set(path, Buffer.from(bytes)); };
  const categories = counts(result.records.map(r => r.category));
  for (const category of Object.keys(categories)) {
    const records = result.records.filter(record => record.category === category);
    add(`records/${category}.jsonl`, Buffer.from(records.map(record => canonical(record)).join('\n') + '\n'));
  }
  add('index.json', encoded({ originalIdentities: materials.originalIndex,
    records: result.records.map(r => ({ id: r.id, revision: r.revision, model: r.source.model, key: r.source.pk, category: r.category,
      file: `records/${r.category}.jsonl`, data: r.coverage.data, scope: r.coverage.scope, aliasOf: r.aliasOf })) }));
  add('provenance.json', encoded({ upstreamManifest: materials.upstreamManifest, files: materials.input.files.map(f => ({ path: f.path, sha256: f.sha256, rowCount: f.records.length })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    coverage: materials.input.coverage, policy: materials.input.policy, printedHeadings: materials.input.printedHeadings,
    reviewEvidence: materials.reviewEvidence.map((e, i) => ({ path: e.path, bundlePath: `review-evidence/${i}.json`, sha256: hashBytes(e.bytes) })),
    sourceAudits: materials.sourceAudits.map(a=>({path:a.path,sha256:hashBytes(a.bytes)})) }));
  add('corrections.json', materials.correctionBytes);
  add('baseline-review.json', encoded(materials.input.baselineReview ?? { status: 'pending', reason: 'No parity review supplied' }));
  add('class-tables.json', encoded(result.classTables));
  add('diagnostics.json', encoded(result.diagnostics));
  add('parity-findings.json', encoded(materials.parityFindings));
  for (const audit of materials.sourceAudits) add(audit.path,audit.bytes);
  add('attribution.md', Buffer.from(materials.attribution, 'utf8'));
  add('cc-by-4.0.txt', Buffer.from(materials.license, 'utf8'));
  add('changes.md', Buffer.from(materials.changes, 'utf8'));
  materials.reviewEvidence.forEach((e, i) => add(`review-evidence/${i}.json`, e.bytes));
  const body = { format: BUNDLE_FORMAT, sourceCommit: OPEN5E_COMMIT, adapterRevision: result.adapterRevision,
    normalizationRevision: result.revision, status: purpose === 'seed' ? 'baseline-complete' as const : 'review-only' as const,
    baselineComplete: result.baselineComplete, originalRows: z.array(sourceIdentitySchema).parse(materials.originalIndex).length,
    normalizedRows: result.records.length, categories, dataStatus: counts(result.records.map(r => r.coverage.data)), scopes: counts(result.records.map(r => r.coverage.scope)),
    recordsSha256: digest(result.records), classTablesSha256: digest(result.classTables),
    files: [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, bytes]) => ({ path, bytes: bytes.byteLength, sha256: hashBytes(bytes) })) };
  const manifest = bundleManifestSchema.parse({ ...body, bundleId: digest(body) });
  add('manifest.json', encoded(manifest));
  // Exercise the independent reader and reconstruct all normalized data from retained sources.
  decodeContentBundle(files, manifest.bundleId, purpose);
  return { manifest, files };
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}
export class ContentBundle {
  readonly manifest: Readonly<BundleManifest>;
  readonly records: readonly ContentRecord[];
  #records: Map<string, ContentRecord>;
  constructor(manifest: BundleManifest, records: ContentRecord[], token: symbol) {
    if (token !== verifiedBundleToken) throw new Error('Use the verified bundle decoder');
    this.manifest = freeze(structuredClone(manifest)); this.records = freeze(records); this.#records = new Map(records.map(r => [r.id, r]));
    Object.freeze(this);
  }
  get(id: string, revision: string): ContentRecord | undefined {
    const record = this.#records.get(id); return record?.revision === revision ? record : undefined;
  }
  usableDefinitions(purpose: BundlePurpose = 'seed'): readonly ContentRecord[] {
    if (purpose === 'seed' && this.manifest.status !== 'baseline-complete') throw new Error('Review-only bundle cannot provide seed definitions');
    return this.records.filter(r => r.coverage.data === 'mapped' && r.coverage.scope === 'enabled' && r.aliasOf === null);
  }
}

/** Input is local bytes plus a caller-pinned bundle ID, never a URL or renderer approval flag. */
export function decodeContentBundle(files: ReadonlyMap<string, Uint8Array>, expectedBundleId: string, purpose: BundlePurpose = 'seed'): ContentBundle {
  const read = (path: string): Uint8Array => { const bytes = files.get(path); if (!bytes) throw new Error(`Missing bundle file: ${path}`); return bytes; };
  const json = (path: string): unknown => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read(path)));
  const manifest = bundleManifestSchema.parse(json('manifest.json'));
  const { bundleId, ...body } = manifest;
  if (bundleId !== expectedBundleId || digest(body) !== bundleId) throw new Error('Bundle identity mismatch');
  if (purpose === 'seed' && (manifest.status !== 'baseline-complete' || !manifest.baselineComplete)) throw new Error('Review-only bundle cannot seed a baseline-complete library');
  const paths = manifest.files.map(f => f.path);
  if (new Set(paths).size !== paths.length || paths.includes('manifest.json')) throw new Error('Duplicate or recursive file receipt');
  if (canonical([...files.keys()].sort()) !== canonical(['manifest.json', ...paths].sort())) throw new Error('Bundle file set mismatch');
  for (const receipt of manifest.files) {
    const bytes = read(receipt.path);
    if (bytes.byteLength !== receipt.bytes || hashBytes(bytes) !== receipt.sha256) throw new Error(`Bundle file hash mismatch: ${receipt.path}`);
  }
  const records: ContentRecord[] = [];
  for (const category of Object.keys(manifest.categories).sort()) {
    const lines = new TextDecoder('utf-8', { fatal: true }).decode(read(`records/${category}.jsonl`)).trimEnd().split('\n');
    for (const line of lines) {
      const record = normalizedContentRecordSchema.parse(JSON.parse(line));
      if (record.category !== category || record.revision !== manifest.normalizationRevision || record.id !== contentId(record.source.model, record.source.pk)) throw new Error('Definition identity/category/revision mismatch');
      records.push(record);
    }
  }
  // Restore the adapter's source-identity ordering before comparing its canonical digest.
  records.sort((a, b) => { const x = identity(a.source.model, a.source.pk), y = identity(b.source.model, b.source.pk); return x < y ? -1 : x > y ? 1 : 0; });
  if (new Set(records.map(r => r.id)).size !== records.length || records.length !== manifest.normalizedRows || digest(records) !== manifest.recordsSha256) throw new Error('Definition inventory/digest mismatch');
  if (canonical(counts(records.map(r => r.category))) !== canonical(manifest.categories)
    || canonical(counts(records.map(r => r.coverage.data))) !== canonical(manifest.dataStatus)
    || canonical(counts(records.map(r => r.coverage.scope))) !== canonical(manifest.scopes)) throw new Error('Definition status/category counts mismatch');
  const revisions = new Map(records.map(r => [r.id, r.revision]));
  for (const record of records) for (const dependency of record.dependencies) {
    if (dependency.status === 'resolved' && revisions.get(dependency.targetId) !== dependency.revision) throw new Error('Broken dependency closure');
    if (dependency.status === 'missing') throw new Error('Missing dependency retained in bundle');
  }
  const provenance = z.object({
    upstreamManifest: z.object({ commit: z.literal(OPEN5E_COMMIT), files: z.array(z.object({ path: z.string(), sha256: contentRevisionSchema }).passthrough()) }).passthrough(),
    files: z.array(z.object({ path: z.string(), sha256: contentRevisionSchema, rowCount: z.number().int().nonnegative() }).strict()),
    coverage: z.array(z.unknown()), policy: z.unknown(), printedHeadings: z.array(z.unknown()),
    reviewEvidence: z.array(z.object({ path: z.string(), bundlePath: z.string(), sha256: contentRevisionSchema }).strict()),
    sourceAudits: z.array(z.object({ path: z.string(), sha256: contentRevisionSchema }).strict()),
  }).strict().parse(json('provenance.json'));
  const index = z.object({ originalIdentities: z.array(sourceIdentitySchema), records: z.array(z.unknown()) }).strict().parse(json('index.json'));
  const expectedPaths = [...Object.keys(manifest.categories).map(c => `records/${c}.jsonl`), 'index.json', 'provenance.json', 'corrections.json',
    'baseline-review.json', 'class-tables.json', 'diagnostics.json', 'parity-findings.json', 'attribution.md', 'cc-by-4.0.txt', 'changes.md',
    ...provenance.reviewEvidence.map(e => e.bundlePath),...provenance.sourceAudits.map(e=>e.path)].sort();
  if (new Set(expectedPaths).size !== expectedPaths.length || canonical(paths.slice().sort()) !== canonical(expectedPaths)) throw new Error('Unexpected or repeated bundle payload');
  validateParityFindings(json('parity-findings.json'), read('corrections.json'), purpose);
  for (const audit of provenance.sourceAudits) {
    if(hashBytes(read(audit.path))!==audit.sha256) throw new Error('Source audit evidence hash mismatch');
    const report=z.object({sourceCommit:z.literal(OPEN5E_COMMIT),correctionFileSha256:contentRevisionSchema,failures:z.array(z.unknown()),unresolved:z.array(z.unknown())}).passthrough().parse(json(audit.path));
    if(report.correctionFileSha256!==hashBytes(read('corrections.json'))) throw new Error('Stale category audit');
    if(purpose==='seed'&&(report.failures.length||report.unresolved.length))throw new Error('Category source parity unresolved');
  }
  if (manifest.originalRows !== index.originalIdentities.length) throw new Error('Original row count mismatch');
  const inputFiles = provenance.files.map(file => {
    if (!provenance.upstreamManifest.files.some(f => f.path === file.path && f.sha256 === file.sha256)) throw new Error('Provenance does not match upstream manifest');
    const rows = records.filter(r => r.provenance.sourceRole !== 'baseline-addition' && r.provenance.file === file.path).map(r => r.source);
    if (rows.length !== file.rowCount) throw new Error('Source file row count mismatch');
    return { path: file.path, sha256: file.sha256, records: rows };
  });
  if (new Set(inputFiles.map(f => f.path)).size !== inputFiles.length || inputFiles.reduce((n, f) => n + f.records.length, 0) !== manifest.originalRows) throw new Error('Repeated or missing source files');
  const review = baselineReviewSchema.parse(json('baseline-review.json'));
  if (review.status === 'reviewed') {
    if (review.evidence.length !== provenance.reviewEvidence.length) throw new Error('Review evidence inventory mismatch');
    for (const receipt of review.evidence) {
      const evidence = provenance.reviewEvidence.find(e => e.path === receipt.path && e.sha256 === receipt.sha256);
      if (!evidence || hashBytes(read(evidence.bundlePath)) !== receipt.sha256) throw new Error('Review evidence hash mismatch');
    }
  } else if (provenance.reviewEvidence.length) throw new Error('Pending review cannot contain approval evidence');
  const input: NormalizeInput = { files: inputFiles, corrections: json('corrections.json'), correctionFileSha256: hashBytes(read('corrections.json')),
    coverage: provenance.coverage, policy: provenance.policy, printedHeadings: provenance.printedHeadings as NormalizeInput['printedHeadings'], baselineReview: review };
  const reconstructed = normalizeOpen5e(input);
  validateInventory(reconstructed, index.originalIdentities);
  const mismatches = {
    revision: reconstructed.revision !== manifest.normalizationRevision, adapter: reconstructed.adapterRevision !== manifest.adapterRevision,
    records: digest(reconstructed.records) !== manifest.recordsSha256, classTables: digest(reconstructed.classTables) !== manifest.classTablesSha256,
    classTableFile: digest(json('class-tables.json')) !== manifest.classTablesSha256, diagnostics: digest(json('diagnostics.json')) !== digest(reconstructed.diagnostics),
    baseline: reconstructed.baselineComplete !== manifest.baselineComplete, rejected: reconstructed.rejected.length !== 0,
  };
  if (Object.values(mismatches).some(Boolean)) throw new Error(`Bundle differs from reproducible normalization: ${Object.keys(mismatches).filter(k => mismatches[k as keyof typeof mismatches]).join(', ')}`);
  const expectedIndex = reconstructed.records.map(r => ({ id: r.id, revision: r.revision, model: r.source.model, key: r.source.pk, category: r.category,
    file: `records/${r.category}.jsonl`, data: r.coverage.data, scope: r.coverage.scope, aliasOf: r.aliasOf }));
  if (canonical(index.records) !== canonical(expectedIndex)) throw new Error('Definition index mismatch');
  if (purpose === 'seed') assertBaselineComplete(reconstructed);
  return new ContentBundle(manifest, records, verifiedBundleToken);
}

/** Retained generations only; C07 owns explicit campaign copies/apply and durable persistence. */
export class BuiltinGenerations {
  #versions = new Map<string, ContentRecord>();
  #bundles = new Set<string>();
  retain(bundle: ContentBundle, purpose: BundlePurpose = 'seed'): { addedVersions: number; alreadyPresent: boolean } {
    if (purpose === 'seed' && bundle.manifest.status !== 'baseline-complete') throw new Error('Review-only bundle cannot be retained as a seed');
    if (this.#bundles.has(bundle.manifest.bundleId)) return { addedVersions: 0, alreadyPresent: true };
    const pending: [string, ContentRecord][] = [];
    for (const record of bundle.records) {
      const key = canonical([record.id, record.revision]), previous = this.#versions.get(key);
      if (previous && digest(previous) !== digest(record)) throw new Error('Immutable definition version collision');
      if (!previous) pending.push([key, record]);
    }
    for (const [key, record] of pending) this.#versions.set(key, record);
    this.#bundles.add(bundle.manifest.bundleId);
    return { addedVersions: pending.length, alreadyPresent: false };
  }
  get(id: string, revision: string): ContentRecord | undefined { return this.#versions.get(canonical([id, revision])); }
}

export interface BundleChange { id: string; kind: 'added' | 'removed' | 'changed' | 'revision-only'; fields: string[] }
function differences(before: unknown, after: unknown, prefix = ''): string[] {
  if (canonical(before) === canonical(after)) return [];
  if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    const a = before as Record<string, unknown>, b = after as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().flatMap(k => differences(a[k], b[k], `${prefix}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`));
  }
  return [prefix || '/'];
}
/** Read-only preview; content revision changes do not silently overwrite campaign/history records. */
export function diffContentBundles(before: ContentBundle, after: ContentBundle): BundleChange[] {
  const previous = new Map(before.records.map(r => [r.id, r])), incoming = new Map(after.records.map(r => [r.id, r]));
  const semantic = (r: ContentRecord) => ({ category: r.category, name: r.name, description: r.description, fields: r.fields,
    choices: r.choices, aliasOf: r.aliasOf, materialRequirements: r.materialRequirements, coverage: r.coverage, sourcePrice: r.sourcePrice, authoredValuation: r.authoredValuation,
    dependencies: r.dependencies.map(({ revision: _revision, ...d }) => d) });
  return [...new Set([...previous.keys(), ...incoming.keys()])].sort().flatMap<BundleChange>(id => {
    const a = previous.get(id), b = incoming.get(id);
    if (!a) return [{ id, kind: 'added' as const, fields: ['/'] }];
    if (!b) return [{ id, kind: 'removed' as const, fields: ['/'] }];
    const fields = differences(semantic(a), semantic(b));
    return fields.length ? [{ id, kind: 'changed' as const, fields }] : a.revision !== b.revision ? [{ id, kind: 'revision-only' as const, fields: [] }] : [];
  });
}
