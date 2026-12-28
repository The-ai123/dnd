import { z } from 'zod';

export const contentRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const sourceKeySchema = z.union([z.string().min(1), z.number().int().safe()]);
export const fixtureSchema = z.object({
  model: z.string().regex(/^api_v2\.[a-z]+$/), pk: sourceKeySchema,
  fields: z.record(z.string(), z.json()),
}).strict();
export type Fixture = z.infer<typeof fixtureSchema>;
export const diagnosticSchema = z.object({
  code: z.string().min(1), severity: z.enum(['info', 'warning', 'error']),
  record: z.string(), field: z.string(), message: z.string(), blocksBaseline: z.boolean(),
}).strict();
export type Diagnostic = z.infer<typeof diagnosticSchema>;
export const dependencySchema = z.object({
  field: z.string(), targetModel: z.string(), targetKey: sourceKeySchema,
  targetId: z.uuid(), revision: contentRevisionSchema,
  status: z.enum(['resolved', 'missing', 'excluded-image']),
}).strict();
export const componentAvailabilitySchema = z.object({
  component: z.string(), status: z.enum(['enabled', 'unavailable']), reason: z.string(),
}).strict();
export const coverageSchema = z.object({
  data: z.enum(['mapped', 'invalid']), mechanics: z.literal('not-implemented'),
  tests: z.literal('not-executed'), scope: z.enum(['enabled', 'deferred', 'support']),
  components: z.array(componentAvailabilitySchema), acceptanceCaseIds: z.array(z.string()),
}).strict();
export const contentChoiceSchema = z.object({ kind: z.enum(['size', 'base-weapon']), values: z.array(z.string()).min(1) }).strict();
export const materialRequirementSchema = z.object({
  name: z.string().min(1), count: z.number().int().safe().positive(), basis: z.enum(['per-casting', 'per-target']),
  minimumGoldPerUnit: z.string().regex(/^\d+(?:\.\d+)?$/), consumed: z.boolean(), detail: z.string(),
}).strict();
export const provenanceSchema = z.object({
  provider: z.enum(['open5e', 'official-srd']), repository: z.url(), commit: z.string(),
  model: z.string(), key: sourceKeySchema, file: z.string(), fileSha256: contentRevisionSchema,
  sourceUrl: z.url(), document: z.string(), declaredVersion: z.string(), baseline: z.literal('5.2.1'),
  sourceRole: z.enum(['srd-2024', 'shared-dependency', 'baseline-addition']),
  adapterRevision: z.string(), correctionRevision: contentRevisionSchema,
  correctionIds: z.array(z.string()), license: z.literal('CC-BY-4.0'),
}).strict();
export const contentRecordSchema = z.object({
  schemaId: z.literal('dnd/content-record@2'), id: z.uuid(), revision: contentRevisionSchema,
  category: z.string().min(1), name: z.string(),
  description: z.object({ format: z.literal('markdown'), text: z.string() }).strict(),
  fields: z.record(z.string(), z.json()),
  source: fixtureSchema, provenance: provenanceSchema,
  dependencies: z.array(dependencySchema), coverage: coverageSchema,
  choices: z.array(contentChoiceSchema), aliasOf: z.uuid().nullable(),
  materialRequirements: z.array(materialRequirementSchema),
  sourcePrice: z.object({ amount: z.string(), currency: z.literal('gp'), unit: z.literal('source-unit') }).strict().nullable(),
  authoredValuation: z.object({ gold: z.number().int().safe().nonnegative(), itemsPerPricedUnit: z.number().int().safe().positive() }).strict().nullable(),
}).strict();
export type ContentRecord = z.infer<typeof contentRecordSchema>;
export const correctionSchema = z.object({
  id: z.string().min(1), model: z.string(), key: sourceKeySchema, field: z.string(),
  beforeSha256: contentRevisionSchema, value: z.json(), reason: z.string().min(1),
  page: z.number().int().positive(), sourceUrl: z.url(), sourceSha256: contentRevisionSchema,
}).strict();
export const additionSchema = z.object({
  id: z.string(), record: fixtureSchema, page: z.number().int().positive(),
  sourceUrl: z.url(), sourceSha256: contentRevisionSchema, reason: z.string(),
}).strict();
export const correctionSetSchema = z.object({
  schemaVersion: z.literal(1), sourceCommit: z.string(), revision: z.string().min(1),
  corrections: z.array(correctionSchema), additions: z.array(additionSchema),
  excludedVariants: z.array(z.object({ id: z.string(), model: z.string(), key: sourceKeySchema, reason: z.string(), page: z.number().int().positive(),
    beforeSha256: contentRevisionSchema, sourceUrl: z.url(), sourceSha256: contentRevisionSchema }).strict()),
  annotations: z.array(z.object({ id: z.string(), model: z.string(), key: sourceKeySchema,
    beforeSha256: contentRevisionSchema, reason: z.string(), page: z.number().int().positive(),
    sourceUrl: z.url(), sourceSha256: contentRevisionSchema, choices: z.array(contentChoiceSchema),
    aliasOfKey: sourceKeySchema.optional(),
    materialRequirements: z.array(materialRequirementSchema).optional(),
    supplements: z.array(z.object({ kind: z.enum(['stat-block','rules-section']), model: z.string(), key: sourceKeySchema }).strict()).optional(),
    description: z.object({ format:z.literal('markdown'),text:z.string() }).strict().optional(),
    components: z.array(componentAvailabilitySchema).optional(),
  }).strict()),
}).strict();
export type CorrectionSet = z.infer<typeof correctionSetSchema>;
export const baselineReviewSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending'), reason: z.string().min(1) }).strict(),
  z.object({ status: z.literal('reviewed'), sourceCommit: z.string(), adapterRevision: z.string(),
    correctionRevision: contentRevisionSchema, recordsSha256: contentRevisionSchema,
    headingsSha256: contentRevisionSchema, classTablesSha256: contentRevisionSchema,
    reviewedBy: z.string().min(1), evidence: z.array(z.object({ path: z.string().min(1), sha256: contentRevisionSchema }).strict()).min(1),
  }).strict(),
]);
export const classTableRowSchema = z.object({
  class: z.string().min(1), level: z.number().int().min(1).max(20), page: z.number().int().positive(),
  columns: z.array(z.object({ entryId: z.string().min(1),
    value: z.union([z.number().int().safe().nonnegative(), z.string().regex(/^\d*d\d+$/)]), sourceRecordId: z.uuid().nullable(),
  }).strict()).min(1),
}).strict();
