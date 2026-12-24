import { z } from 'zod';
import { idSchema, recordReferenceSchema } from './domain';

export const editorTargetSchema = recordReferenceSchema.extend({
  kind: z.enum(['document', 'definition', 'area-template', 'shop']),
}).strict();
export const editorCommitSchema = z.object({
  draftId: idSchema, target: editorTargetSchema, schemaId: z.string().min(1).max(120),
  raw: z.record(z.string(), z.string()), mode: z.enum(['draft', 'apply']),
  assets: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
  links: z.array(recordReferenceSchema), ownerSessionId: idSchema.optional(),
}).strict();
export type EditorCommit = z.infer<typeof editorCommitSchema>;
export const editorMetadataSchema = z.object({
  timestamp: z.iso.datetime(), actor: z.string().min(1), source: z.string().min(1),
  changedFields: z.array(z.string()), ownerSessionId: idSchema.optional(),
}).strict();
export const editorDocumentSchema = z.object({
  formatVersion: z.literal(1), schemaId: z.string().min(1).max(120), state: z.literal('valid'),
  raw: z.record(z.string(), z.string()), data: z.json(), metadata: editorMetadataSchema,
}).strict();
export const editorDraftSchema = z.object({
  formatVersion: z.literal(1), schemaId: z.string().min(1).max(120), state: z.enum(['draft', 'applied']),
  target: editorTargetSchema, links: z.array(recordReferenceSchema), baseVersion: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  raw: z.record(z.string(), z.string()), errors: z.record(z.string(), z.string()), metadata: editorMetadataSchema,
}).strict();
export type EditorMetadata = z.infer<typeof editorMetadataSchema>;
export type EditorDocument = z.infer<typeof editorDocumentSchema>;
export type EditorDraft = z.infer<typeof editorDraftSchema>;
