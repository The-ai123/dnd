import { z } from 'zod';
import { editorCommitSchema } from './documents';
import { combatConfigureSchema, rulesSpendSchema, resourcesSchema } from './rules';
import { expectedRecordVersionsSchema, idSchema, revisionSchema, versionConflictSchema } from './domain';
import { playerSelectionSchema, privateSnapshotSchema, publicSceneSchema } from './projections';
import { campaignDocumentSchema, entityDocumentSchema, locationDocumentSchema, memberSchema, clockHandoffSchema } from './lifecycle';

const header = { protocolVersion: z.literal(1), requestId: idSchema };
const worldBinding = { worldInstanceId: idSchema };
const commandHeader = {
  ...header, ...worldBinding, actorWindowRole: z.literal('storyteller'),
  commandId: idSchema, expectedRecordVersions: expectedRecordVersionsSchema,
  action: z.object({ groupId: idSchema, final: z.boolean() }).strict().optional(),
};

/** Only reviewed command shapes are admitted. New handlers must extend this union. */
export const worldCommandSchema = z.discriminatedUnion('operation', [
  z.object({ ...commandHeader, operation: z.literal('combat.configure'), sessionId: idSchema, payload: combatConfigureSchema }).strict(),
  z.object({ ...commandHeader, operation: z.literal('combat.start'), sessionId: idSchema,
    payload: z.object({ encounterId: idSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('combat.next'), sessionId: idSchema,
    payload: z.object({ encounterId: idSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('combat.stop'), sessionId: idSchema,
    payload: z.object({ encounterId: idSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('rules.spend'), sessionId: idSchema, payload: rulesSpendSchema }).strict(),
  z.object({ ...commandHeader, operation: z.literal('rules.resources'), sessionId: idSchema,
    payload: z.object({ entityId: idSchema, resources: resourcesSchema, ruling: z.string().trim().min(1).max(2048) }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.undo'), sessionId: idSchema, payload: z.object({ groupId: idSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.redo'), sessionId: idSchema, payload: z.object({ groupId: idSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('editor.commit'), payload: editorCommitSchema }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.create'), payload: z.object({
    sessionId: idSchema, campaignId: idSchema, continuationOf: idSchema.optional(), handoffs: z.array(clockHandoffSchema).max(256).optional(),
  }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.complete'), sessionId: idSchema, payload: z.object({}).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('campaign.create'), payload: z.object({ campaignId: idSchema, document: campaignDocumentSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('entity.create'), payload: z.object({ entityId: idSchema, document: entityDocumentSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('location.create'), payload: z.object({ locationId: idSchema, document: locationDocumentSchema }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.include'), sessionId: idSchema,
    payload: z.object({ members: z.array(memberSchema).min(1).max(256), handoffs: z.array(clockHandoffSchema).max(256).optional() }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('session.update'), sessionId: idSchema,
    payload: z.object({ title: z.string().trim().min(1).max(256), summary: z.string().max(1_000_000), tags: z.array(z.string().max(256)).max(256) }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('campaign.advance-clock'), sessionId: idSchema,
    payload: z.object({ seconds: revisionSchema.min(1) }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('entity.interact'), sessionId: idSchema,
    payload: z.object({ entityId: idSchema, hp: revisionSchema.optional(), handoffs: z.array(clockHandoffSchema.omit({ entityId: true })).max(256) }).strict() }).strict(),
  z.object({ ...commandHeader, operation: z.literal('canonical.update'), sessionId: idSchema.optional(), payload: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('entity'), recordId: idSchema, document: entityDocumentSchema }).strict(),
    z.object({ kind: z.literal('location'), recordId: idSchema, document: locationDocumentSchema }).strict(),
    z.object({ kind: z.literal('campaign'), recordId: idSchema, document: campaignDocumentSchema }).strict(),
  ]) }).strict(),
]).superRefine((command, context) => {
  if (command.action && (!('sessionId' in command) || !command.sessionId ||
      ['session.complete', 'session.undo', 'session.redo', 'session.include'].includes(command.operation))) {
    context.addIssue({ code: 'custom', message: 'Action phases require an undoable session command', path: ['action'] });
  }
  if (command.operation === 'editor.commit') {
    const refs = [{ kind: 'draft', recordId: command.payload.draftId }, command.payload.target];
    if (refs.some(ref => !command.expectedRecordVersions.some(e => e.kind === ref.kind && e.recordId === ref.recordId))) {
      context.addIssue({ code: 'custom', message: 'Draft and target expectations are required', path: ['expectedRecordVersions'] });
    }
    return;
  }
  if (command.operation !== 'session.create' && command.operation !== 'session.complete') return;
  const sessionId = command.operation === 'session.create' ? command.payload.sessionId : command.sessionId;
  const expectation = command.expectedRecordVersions.find(record => record.kind === 'session' && record.recordId === sessionId);
  if (!expectation || (command.operation === 'session.create' ? expectation.version !== null : expectation.version === null)) {
    context.addIssue({ code: 'custom', path: ['expectedRecordVersions'], message: 'Session creation requires absence; completion requires an existing version' });
  }
  if (command.operation === 'session.create' && !command.expectedRecordVersions.some(record =>
    record.kind === 'campaign' && record.recordId === command.payload.campaignId && record.version !== null)) {
    context.addIssue({ code: 'custom', path: ['expectedRecordVersions'], message: 'Campaign version is required' });
  }
});

export const storytellerRequestSchema = z.union([
  z.object({ ...header, actorWindowRole: z.literal('storyteller'), operation: z.literal('host.snapshot') }).strict(),
  z.object({ ...header, actorWindowRole: z.literal('storyteller'), operation: z.literal('host.open-player') }).strict(),
  z.object({ ...header, ...worldBinding, actorWindowRole: z.literal('storyteller'), operation: z.literal('world.snapshot') }).strict(),
  worldCommandSchema,
]);
export const playerRequestSchema = z.discriminatedUnion('operation', [
  z.object({ ...header, actorWindowRole: z.literal('player'), operation: z.literal('host.snapshot') }).strict(),
  z.object({ ...header, ...worldBinding, actorWindowRole: z.literal('player'), operation: z.literal('world.snapshot') }).strict(),
  z.object({ ...header, ...worldBinding, actorWindowRole: z.literal('player'), operation: z.literal('scene.select'), payload: playerSelectionSchema }).strict(),
]);
export const requestSchema = z.union([storytellerRequestSchema, playerRequestSchema]);

export const failureSchema = z.discriminatedUnion('code', [
  z.object({ code: z.enum(['INVALID_REQUEST', 'UNAUTHORIZED', 'WORLD_MISMATCH', 'UNSUPPORTED_OPERATION', 'INVALID_SELECTION', 'INTERNAL_ERROR', 'DOMAIN_REJECTED']), message: z.string().max(512) }).strict(),
  z.object({ code: z.literal('VERSION_CONFLICT'), message: z.string().max(512), conflicts: z.array(versionConflictSchema).min(1).max(1024) }).strict(),
]);
export const responseSchema = z.discriminatedUnion('ok', [
  z.object({ protocolVersion: z.literal(1), requestId: idSchema.nullable(), ok: z.literal(false), error: failureSchema }).strict(),
  z.object({ protocolVersion: z.literal(1), requestId: idSchema, ok: z.literal(true), result: z.discriminatedUnion('type', [
    z.object({ type: z.literal('private-snapshot'), snapshot: privateSnapshotSchema }).strict(),
    z.object({ type: z.literal('public-snapshot'), snapshot: publicSceneSchema }).strict(),
    z.object({ type: z.literal('acknowledged') }).strict(),
    z.object({ type: z.literal('committed'), commandId: idSchema, worldInstanceId: idSchema, revision: revisionSchema }).strict(),
  ]) }).strict(),
]);
export type IpcRequest = z.infer<typeof requestSchema>;
export type StorytellerRequest = z.infer<typeof storytellerRequestSchema>;
export type WorldCommand = z.infer<typeof worldCommandSchema>;
export type IpcResponse = z.infer<typeof responseSchema>;
export type IpcFailure = z.infer<typeof failureSchema>;
