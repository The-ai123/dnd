import { z } from 'zod';
import { idSchema, recordReferenceSchema, revisionSchema } from './domain';
import { combatSchema, resourcesSchema } from './rules';

const name = z.string().trim().min(1).max(256);
const uniqueIds = z.array(idSchema).max(256).refine(ids => new Set(ids).size === ids.length, 'Duplicate identity');
export const memberSchema = z.object({ kind: z.enum(['entity', 'location']), recordId: idSchema }).strict();
const members = z.array(memberSchema).max(512).refine(refs => new Set(refs.map(r => `${r.kind}:${r.recordId}`)).size === refs.length, 'Duplicate membership');
export const turnTriggerSchema = z.object({ encounterId: idSchema, entityId: idSchema,
  phase: z.enum(['start', 'end']), ruling: z.string().trim().min(1).max(2048) }).strict();
export const clockHandoffSchema = z.object({ entityId: idSchema, effectId: idSchema, trigger: turnTriggerSchema,
  retainContext: z.literal(true).optional() }).strict();
export const sharedEffectSchema = z.object({ id: idSchema, name,
  remainingSeconds: revisionSchema, clockCampaignId: idSchema, turnTrigger: turnTriggerSchema.optional() }).strict();
export const campaignDocumentSchema = z.object({ schema: z.literal('campaign.v1'), name,
  image: z.string().regex(/^[a-f0-9]{64}$/).optional(), description: z.string().max(100000).optional(), ruleset: z.literal('SRD 5.2.1').optional(),
  party: uniqueIds, elapsedSeconds: revisionSchema }).strict();
export const entityDocumentSchema = z.object({ schema: z.literal('entity.v1'), name,
  resources: resourcesSchema.optional(),
  hp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), maxHp: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  inventory: z.array(z.object({ definitionId: idSchema, quantity: revisionSchema }).strict()).max(1024),
  effects: z.array(sharedEffectSchema).max(256).refine(e => new Set(e.map(v => v.id)).size === e.length, 'Duplicate effect') }).strict();
export const locationDocumentSchema = z.object({ schema: z.literal('location.v1'), name,
  lore: z.string().max(1_000_000), tags: z.array(z.string().max(256)).max(256) }).strict();
export const sessionDocumentSchema = z.object({ schema: z.literal('session.v1'), campaignId: idSchema,
  status: z.enum(['in-progress', 'complete']), title: name, startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().optional(), continuationOf: idSchema.optional(), party: uniqueIds, members,
  summary: z.string().max(1_000_000), tags: z.array(z.string().max(256)).max(256),
  linkedRecords: z.array(recordReferenceSchema).max(256),
}).strict().refine(s => (s.status === 'complete') === (s.completedAt !== undefined), 'Completion timestamp must match status');
export const templateIdentitySchema = z.object({ schema: z.literal('area-template.v1'), name, locationId: idSchema.optional() }).strict();
export const encounterIdentitySchema = z.object({ schema: z.literal('encounter.v1'), name, sessionId: idSchema,
  combat: combatSchema.optional(),
  locationId: idSchema.optional(), templateId: idSchema.optional() }).strict();
export const placementDocumentSchema = z.object({ schema: z.literal('placement.v1'), entityId: idSchema, encounterId: idSchema,
  xFeet: z.number().finite(), yFeet: z.number().finite(), elevationFeet: z.number().finite(),
  widthFeet: z.number().finite().positive(), heightFeet: z.number().finite().positive() }).strict();
export const lifecycleSchemas = { campaign: campaignDocumentSchema, entity: entityDocumentSchema,
  location: locationDocumentSchema, session: sessionDocumentSchema, 'area-template': templateIdentitySchema,
  encounter: encounterIdentitySchema, placement: placementDocumentSchema } as const;
export type CampaignDocument = z.infer<typeof campaignDocumentSchema>;
export type EntityDocument = z.infer<typeof entityDocumentSchema>;
export type SessionDocument = z.infer<typeof sessionDocumentSchema>;
export type LifecycleDocument = z.infer<(typeof lifecycleSchemas)[keyof typeof lifecycleSchemas]>;
