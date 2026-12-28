import { z } from 'zod';
import { idSchema, revisionSchema } from './domain';

const feet = z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER);
export const allowanceSchema = z.object({ limit: feet, spent: feet, excess: feet }).strict()
  .refine(v => v.spent <= v.limit && (v.excess === 0 || v.spent === v.limit), 'Invalid spending ledger');
export const resourceSchema = z.discriminatedUnion('mode', [
  z.object({ id: idSchema, name: z.string().trim().min(1).max(256), mode: z.literal('finite'),
    limit: revisionSchema, spent: revisionSchema, excess: revisionSchema }).strict()
    .refine(v => v.spent <= v.limit && (v.excess === 0 || v.spent === v.limit), 'Invalid resource ledger'),
  z.object({ id: idSchema, name: z.string().trim().min(1).max(256), mode: z.literal('unlimited') }).strict(),
]);
export const resourcesSchema = z.array(resourceSchema).max(256)
  .refine(rows => new Set(rows.map(r => r.id)).size === rows.length, 'Duplicate resource');
export const initiativeResultSchema = z.object({ total: z.number().int().safe(),
  natural: z.number().int().min(1).max(20).optional(), modifier: z.number().int().safe().optional(),
  source: z.enum(['manual', 'app']) }).strict().refine(v => v.source !== 'app' ||
    (v.natural !== undefined && v.modifier !== undefined && v.total === v.natural + v.modifier), 'Invalid recorded initiative');
export const initiativeInputSchema = z.union([
  initiativeResultSchema,
  z.object({ source: z.literal('roll'), modifier: z.number().int().safe() }).strict(),
]);
export const turnLimitsSchema = z.object({ action: revisionSchema, bonus: revisionSchema, reaction: revisionSchema,
  movementFeet: feet }).strict();
export const participantSchema = z.object({ entityId: idSchema, initiative: initiativeResultSchema,
  included: z.boolean(), skipped: z.boolean(), limits: turnLimitsSchema,
  action: allowanceSchema, bonus: allowanceSchema, reaction: allowanceSchema, movement: allowanceSchema }).strict().refine(p =>
    (['action', 'bonus', 'reaction'] as const).every(k => p[k].limit === p.limits[k] && Number.isSafeInteger(p[k].spent) && Number.isSafeInteger(p[k].excess)) &&
    p.movement.limit === p.limits.movementFeet, 'Allowance limits must match the participant');
export const combatSchema = z.object({ status: z.enum(['ready', 'running', 'ended']),
  round: revisionSchema, turn: revisionSchema, currentEntityId: idSchema.nullable(),
  acted: z.array(idSchema).max(512), participants: z.array(participantSchema).max(512),
  order: z.array(idSchema).max(100) }).strict().superRefine((v, ctx) => {
    const ids = v.participants.map(p => p.entityId);
    const included = v.participants.filter(p => p.included).map(p => p.entityId);
    const unique = (rows: string[]) => new Set(rows).size === rows.length;
    if (!unique(ids) || !unique(v.order) || !unique(v.acted) || v.order.length !== included.length ||
        included.some(id => !v.order.includes(id)) || v.acted.some(id => !ids.includes(id)) ||
        (v.currentEntityId !== null && !ids.includes(v.currentEntityId)) ||
        (v.status === 'running' ? v.currentEntityId === null || v.round < 1 || v.turn < 1 : v.currentEntityId !== null)) {
      ctx.addIssue({ code: 'custom', message: 'Invalid combat queue' });
    }
  });
export const combatConfigureSchema = z.object({ encounterId: idSchema,
  entries: z.array(z.object({ entityId: idSchema, initiative: initiativeInputSchema,
    skipped: z.boolean(), limits: turnLimitsSchema }).strict()).max(100),
  order: z.array(idSchema).max(100) }).strict();
export const rulesSpendSchema = z.object({ entityId: idSchema, encounterId: idSchema.optional(),
  action: revisionSchema.optional(), bonus: revisionSchema.optional(), reaction: revisionSchema.optional(),
  movement: z.object({ distanceFeet: feet, costFeet: feet,
    mode: z.enum(['around-cost', 'around-distance', 'over', 'through']),
    ruling: z.string().trim().min(1).max(2048).optional() }).strict().refine(v =>
      !['over', 'through'].includes(v.mode) || v.ruling !== undefined, 'Traversal ruling required').optional(),
  resources: z.array(z.object({ resourceId: idSchema, amount: revisionSchema.min(1) }).strict()).max(256),
}).strict().refine(v => !!(v.action || v.bonus || v.reaction || v.movement || v.resources.length), 'No spending supplied');
export type Allowance = z.infer<typeof allowanceSchema>;
export type Resource = z.infer<typeof resourceSchema>;
export type Combat = z.infer<typeof combatSchema>;
export type Participant = z.infer<typeof participantSchema>;
