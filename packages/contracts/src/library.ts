import { z } from 'zod';
import { idSchema } from './domain';

export const libraryCategories = ['Images', 'Entity Presets', 'Variant Profiles', 'Items', 'Spells', 'Character Options'] as const;
const identity = z.string().min(1).max(400).refine(s => !['__proto__', 'constructor', 'prototype'].includes(s), 'Reserved identity');
export const sourceVersionSchema = z.object({ id: identity, revision: identity }).strict();
export const libraryDefinitionSchema = z.object({
  id: identity, revision: identity, category: z.enum(libraryCategories), name: z.string().trim().min(1).max(120),
  schemaId: z.string().min(1).max(120), fields: z.record(z.string(), z.json()),
  dependencies: z.array(sourceVersionSchema).max(10000), assets: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(10000),
  provenance: z.record(z.string(), z.json()), builtin: z.boolean(),
}).strict();
export type LibraryDefinition = z.infer<typeof libraryDefinitionSchema>;
export type SourceVersion = z.infer<typeof sourceVersionSchema>;
export const campaignCopySchema = z.object({ base: libraryDefinitionSchema, current: libraryDefinitionSchema }).strict();
export const campaignLibrarySchema = z.object({ schema: z.literal('campaign-library.v1'), campaignId: idSchema,
  copies: z.record(identity, campaignCopySchema), retained: z.array(libraryDefinitionSchema) }).strict().superRefine((state, ctx) => {
    const versions = new Map(state.retained.map(d => [JSON.stringify([d.id, d.revision]), d]));
    if (versions.size !== state.retained.length) ctx.addIssue({ code: 'custom', message: 'Repeated retained version' });
    for (const [id, copy] of Object.entries(state.copies)) {
      if (id !== copy.base.id || copy.current.id !== id || copy.current.revision !== copy.base.revision || copy.current.category !== copy.base.category || copy.current.builtin !== copy.base.builtin)
        ctx.addIssue({ code: 'custom', message: 'Campaign copy identity cannot change' });
      if (!versions.has(JSON.stringify([id, copy.base.revision]))) ctx.addIssue({ code: 'custom', message: 'Missing retained source version' });
      else if (canonical(versions.get(JSON.stringify([id, copy.base.revision]))) !== canonical(copy.base)) ctx.addIssue({ code: 'custom', message: 'Source baseline differs from retained version' });
      if (canonical(copy.current.provenance) !== canonical(copy.base.provenance)) ctx.addIssue({ code: 'custom', message: 'Source provenance is immutable' });
    }
    for (const d of [...state.retained, ...Object.values(state.copies).map(c => c.current)]) for (const dep of d.dependencies)
      if (!versions.has(JSON.stringify([dep.id, dep.revision]))) ctx.addIssue({ code: 'custom', message: 'Missing retained dependency' });
  });
export type CampaignLibrary = z.infer<typeof campaignLibrarySchema>;
export const libraryPreviewSchema = z.object({
  token: z.string(), kind: z.enum(['copy', 'update', 'publish']), name: z.string(),
  changes: z.array(z.object({ id: identity, field: z.string(), before: z.json().nullable(), incoming: z.json().nullable(), local: z.json().nullable(), conflict: z.boolean(), localOnly: z.boolean() }).strict()),
  dependencies: z.array(sourceVersionSchema), assets: z.array(z.string()), blockers: z.array(z.string()),
}).strict();
export type LibraryPreview = z.infer<typeof libraryPreviewSchema>;
export const libraryActionSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('list') }).strict(),
  z.object({ operation: z.literal('preview'), kind: z.enum(['copy', 'update', 'publish']), source: sourceVersionSchema }).strict(),
  z.object({ operation: z.literal('apply'), token: z.string().min(1), commandId: idSchema,
    decisions: z.record(z.string(), z.enum(['local', 'incoming'])) }).strict(),
]);
export type LibraryAction = z.infer<typeof libraryActionSchema>;
export const libraryViewSchema = z.object({
  entries: z.array(z.object({ id: identity, revision: identity, name: z.string(), category: z.enum(libraryCategories), builtin: z.boolean(),
    copied: z.boolean(), campaignRevision: identity.nullable(), updateAvailable: z.boolean(), sourceAvailable: z.boolean() }).strict()),
  preview: libraryPreviewSchema.nullable(), saved: z.boolean(),
}).strict();
export type LibraryView = z.infer<typeof libraryViewSchema>;
export interface LibraryBridge { library(action: LibraryAction): Promise<LibraryView> }
export const versionKey = (ref: SourceVersion) => JSON.stringify([ref.id, ref.revision]);
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(value) ?? 'undefined';
}
