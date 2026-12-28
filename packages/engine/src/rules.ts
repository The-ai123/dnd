import { DomainRejection, campaignDocumentSchema, entityDocumentSchema, encounterIdentitySchema,
  sessionDocumentSchema, combatSchema, combatConfigureSchema, allowanceSchema,
  type CommandHandler, type CommandReader, type RecordChange, type RecordReference, type WorldCommand,
  type Combat, type Participant, type EntityDocument, type SessionDocument, type Allowance } from '@dnd/contracts';
import { freshAllowance, spendAllowance } from '@dnd/domain';
import { advanceCampaignClock } from './sessions';

const ref = (kind: RecordReference['kind'], recordId: string): RecordReference => ({ kind, recordId });
function reject(message: string): never { throw new DomainRejection(message); }
function read(reader: CommandReader, command: WorldCommand, reference: RecordReference) {
  reference = ref(reference.kind, reference.recordId);
  const record = reader.get(reference);
  if (!record || !command.expectedRecordVersions.some(e => e.kind === reference.kind && e.recordId === reference.recordId && e.version === record.version)) {
    reject('Every rules dependency requires its current version');
  }
  return record;
}
function change(reader: CommandReader, reference: RecordReference, document: unknown, links = reader.linksFrom(reference)): RecordChange {
  return { reference, value: { documentVersion: 1, json: JSON.stringify(document) }, links, assets: reader.assetsFor(reference) };
}
function member(session: SessionDocument, entityId: string) {
  if (!session.members.some(m => m.kind === 'entity' && m.recordId === entityId)) reject('Rules require committed session membership');
}
function resetTurn(p: Participant) {
  p.action = freshAllowance(p.limits.action); p.bonus = freshAllowance(p.limits.bonus);
  p.reaction = freshAllowance(p.limits.reaction); p.movement = freshAllowance(p.limits.movementFeet);
}
const eligible = (combat: Combat) => combat.order.filter(id => {
  const p = combat.participants.find(p => p.entityId === id)!;
  return p.included && !p.skipped;
});
function addSpending(value: Allowance, amount: number) {
  const next = spendAllowance(value, amount);
  if (!allowanceSchema.safeParse(next).success) reject('Spending exceeds supported numeric range');
  return next;
}

type Spend = Extract<WorldCommand, { operation: 'rules.spend' }>['payload'];
/** Private preview for a future inspector. Warnings permit execution; missing context still rejects. */
export function spendingWarnings(entity: EntityDocument, participant: Participant | undefined,
  currentEntityId: string | null, payload: Spend): string[] {
  const warnings: string[] = [];
  for (const key of ['action', 'bonus', 'reaction'] as const) {
    const amount = payload[key] ?? 0;
    if (amount && participant && amount > participant[key].limit - participant[key].spent) warnings.push(`Insufficient ${key} allowance`);
    if (amount && key !== 'reaction' && currentEntityId !== payload.entityId) warnings.push(`${key} used outside own turn`);
  }
  if (payload.movement && participant) {
    if (payload.movement.costFeet > participant.movement.limit - participant.movement.spent) warnings.push('Insufficient movement allowance');
    if (currentEntityId !== payload.entityId) warnings.push('Movement used outside own turn');
  }
  for (const cost of payload.resources) {
    const resource = entity.resources?.find(r => r.id === cost.resourceId);
    if (resource?.mode === 'finite' && cost.amount > resource.limit - resource.spent) warnings.push(`Insufficient resource: ${resource.name}`);
  }
  return warnings;
}

/** Inject the app's dice source. It is called inside the transaction only for new roll requests. */
export function rulesHandlers(rollD20: () => number): Partial<Record<WorldCommand['operation'], CommandHandler>> {
  const handler: CommandHandler = (reader, command) => {
    if (!('sessionId' in command) || !command.sessionId) reject('Rules require a session');
    const session = sessionDocumentSchema.parse(JSON.parse(read(reader, command, ref('session', command.sessionId)).json));
    if (session.status !== 'in-progress') reject('Completed sessions are read-only');
    if (command.operation === 'rules.resources') {
      member(session, command.payload.entityId);
      const reference = ref('entity', command.payload.entityId);
      const entity = entityDocumentSchema.parse(JSON.parse(read(reader, command, reference).json));
      entity.resources = command.payload.resources;
      return { changes: [change(reader, reference, entityDocumentSchema.parse(entity))] };
    }
    if (command.operation === 'rules.spend') {
      const payload = command.payload;
      member(session, payload.entityId);
      const entityRef = ref('entity', payload.entityId);
      const entity = entityDocumentSchema.parse(JSON.parse(read(reader, command, entityRef).json));
      const changes: RecordChange[] = [];
      if (new Set(payload.resources.map(r => r.resourceId)).size !== payload.resources.length) reject('Duplicate resource cost');
      for (const cost of payload.resources) {
        const resource = entity.resources?.find(r => r.id === cost.resourceId);
        if (!resource) reject('Unknown resource');
        if (resource.mode === 'finite') Object.assign(resource, addSpending(resource, cost.amount));
      }
      if (payload.resources.length) changes.push(change(reader, entityRef, entityDocumentSchema.parse(entity)));
      if (payload.action || payload.bonus || payload.reaction || payload.movement) {
        if (!payload.encounterId) reject('Turn spending requires an encounter');
        const encounterRef = ref('encounter', payload.encounterId);
        const encounter = encounterIdentitySchema.parse(JSON.parse(read(reader, command, encounterRef).json));
        if (encounter.sessionId !== command.sessionId || encounter.combat?.status !== 'running') reject('Turn spending requires this session’s running combat');
        const p = encounter.combat.participants.find(p => p.entityId === payload.entityId);
        if (!p) reject('Missing participant allowance');
        for (const key of ['action', 'bonus', 'reaction'] as const) p[key] = addSpending(p[key], payload[key] ?? 0);
        if (payload.movement) p.movement = addSpending(p.movement, payload.movement.costFeet);
        changes.push(change(reader, encounterRef, encounterIdentitySchema.parse(encounter)));
      }
      return { changes };
    }
    if (!['combat.configure', 'combat.start', 'combat.next', 'combat.stop'].includes(command.operation) || !('encounterId' in command.payload)) reject('Unsupported rules operation');
    const encounterRef = ref('encounter', command.payload.encounterId);
    const encounter = encounterIdentitySchema.parse(JSON.parse(read(reader, command, encounterRef).json));
    if (encounter.sessionId !== command.sessionId) reject('Encounter belongs to another session');
    let combat = encounter.combat;
    const changes: RecordChange[] = [];
    if (command.operation === 'combat.configure') {
      const payload = combatConfigureSchema.parse(command.payload);
      const ids = payload.entries.map(e => e.entityId);
      if (new Set(ids).size !== ids.length || new Set(payload.order).size !== payload.order.length ||
          payload.order.length !== ids.length || ids.some(id => !payload.order.includes(id))) reject('Order must contain each creature exactly once; storyteller resolves ties');
      combat ??= { status: 'ready', round: 0, turn: 0, currentEntityId: null, acted: [], participants: [], order: [] };
      if (combat.status === 'ended') reject('Ended combat is retained; create a fresh encounter or undo Stop');
      for (const p of combat.participants) p.included = ids.includes(p.entityId);
      for (const entry of payload.entries) {
        member(session, entry.entityId);
        entityDocumentSchema.parse(JSON.parse(read(reader, command, ref('entity', entry.entityId)).json));
        let initiative;
        if (entry.initiative.source === 'roll') {
          const natural = rollD20();
          if (!Number.isInteger(natural) || natural < 1 || natural > 20) reject('Dice source returned an invalid d20');
          if (!Number.isSafeInteger(natural + entry.initiative.modifier)) reject('Initiative total exceeds supported range');
          initiative = { source: 'app' as const, natural, modifier: entry.initiative.modifier, total: natural + entry.initiative.modifier };
        } else initiative = entry.initiative;
        const existing = combat.participants.find(p => p.entityId === entry.entityId);
        if (existing) {
          if (JSON.stringify(existing.limits) !== JSON.stringify(entry.limits) && combat.status === 'running') reject('Running allowances cannot silently reset; change them before Start');
          Object.assign(existing, { initiative, skipped: entry.skipped, included: true, limits: entry.limits });
          if (combat.status === 'ready') resetTurn(existing);
        } else {
          const p: Participant = { ...entry, initiative, included: true, action: freshAllowance(entry.limits.action),
            bonus: freshAllowance(entry.limits.bonus), reaction: freshAllowance(entry.limits.reaction), movement: freshAllowance(entry.limits.movementFeet) };
          combat.participants.push(p);
        }
      }
      combat.order = payload.order;
    } else {
      if (!combat) reject('Configure initiative first');
      if (command.operation === 'combat.start') {
        if (combat.status !== 'ready') reject('Combat already started or ended');
        // An area switch does not implicitly start a second clock or pause the first combat.
        for (const record of reader.list('encounter')) {
          if (record.recordId === encounterRef.recordId) continue;
          const parsed = encounterIdentitySchema.safeParse(JSON.parse(record.json));
          if (parsed.success && parsed.data.sessionId === command.sessionId) {
            read(reader, command, record);
            if (parsed.data.combat?.status === 'running') reject('Stop the session’s other running combat first');
          }
        }
        const first = eligible(combat)[0];
        if (!first) reject('Choose at least one non-skipped initiative entry');
        combat.status = 'running'; combat.round = 1; combat.turn = 1; combat.currentEntityId = first; combat.acted = [];
        for (const p of combat.participants) resetTurn(p);
      } else {
        if (combat.status !== 'running') reject('Combat is not running');
        if (command.operation === 'combat.stop') { combat.status = 'ended'; combat.currentEntityId = null; }
        else if (command.operation === 'combat.next') {
          const candidates = eligible(combat);
          if (!candidates.length) reject('No eligible next turn; include a creature or explicitly Stop combat');
          if (combat.currentEntityId && !combat.acted.includes(combat.currentEntityId)) combat.acted.push(combat.currentEntityId);
          const acted = combat.acted;
          let next = candidates.find(id => !acted.includes(id));
          if (!next) {
            combat.round++; combat.acted = []; next = candidates[0]!;
            changes.push(...advanceCampaignClock(reader, command, session, 6));
          }
          combat.turn++; combat.currentEntityId = next;
          resetTurn(combat.participants.find(p => p.entityId === next)!);
        }
      }
    }
    const checked = combatSchema.safeParse(combat);
    if (!checked.success) reject('Combat state exceeds supported limits');
    encounter.combat = checked.data;
    const links = [...reader.linksFrom(encounterRef)];
    for (const p of encounter.combat.participants) if (!links.some(r => r.kind === 'entity' && r.recordId === p.entityId)) links.push(ref('entity', p.entityId));
    changes.push(change(reader, encounterRef, encounterIdentitySchema.parse(encounter), links));
    return { changes };
  };
  return Object.fromEntries(['combat.configure', 'combat.start', 'combat.next', 'combat.stop', 'rules.spend', 'rules.resources'].map(op => [op, handler]));
}

/** Authority-only query. Do not forward canonical IDs/resources to the player window. */
export function inspectRules(reader: CommandReader, sessionId: string, encounterId: string) {
  const sessionRecord = reader.get(ref('session', sessionId));
  const encounterRecord = reader.get(ref('encounter', encounterId));
  if (!sessionRecord || !encounterRecord) reject('Missing rules context');
  const session = sessionDocumentSchema.parse(JSON.parse(sessionRecord.json));
  const encounter = encounterIdentitySchema.parse(JSON.parse(encounterRecord.json));
  if (encounter.sessionId !== sessionId) reject('Encounter belongs to another session');
  const campaign = reader.get(ref('campaign', session.campaignId));
  return { combat: encounter.combat ?? null,
    elapsedSeconds: campaign ? campaignDocumentSchema.parse(JSON.parse(campaign.json)).elapsedSeconds : 0,
    entities: session.members.filter(m => m.kind === 'entity').map(m => {
      const record = reader.get(m);
      if (!record) reject('Missing rules entity');
      return { entityId: m.recordId, ...entityDocumentSchema.parse(JSON.parse(record.json)) };
    }) };
}
