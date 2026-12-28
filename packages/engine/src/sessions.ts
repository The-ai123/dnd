import { DomainRejection, campaignDocumentSchema, entityDocumentSchema, sessionDocumentSchema,
  type CommandHandler, type CommandReader, type CommandRecord, type RecordChange, type RecordReference,
  type EntityDocument, type SessionDocument, type LifecycleDocument, type WorldCommand } from '@dnd/contracts';

const ref = (kind: RecordReference['kind'], recordId: string): RecordReference => ({ kind, recordId });
const key = (r: RecordReference) => `${r.kind}:${r.recordId}`;
function reject(message: string): never { throw new DomainRejection(message); }
function read(reader: CommandReader, command: WorldCommand, reference: RecordReference): CommandRecord {
  reference = ref(reference.kind, reference.recordId);
  const record = reader.get(reference);
  if (!record) reject(`Missing ${reference.kind}: ${reference.recordId}`);
  if (!command.expectedRecordVersions.some(e => key(e) === key(reference) && e.version === record.version)) reject('Every dependency requires its current version');
  return record;
}
function absent(reader: CommandReader, command: WorldCommand, reference: RecordReference): void {
  if (reader.get(reference) || !command.expectedRecordVersions.some(e => key(e) === key(reference) && e.version === null)) reject('Creation requires an absent identity expectation');
}
function parseSession(reader: CommandReader, command: WorldCommand, id: string): SessionDocument {
  const session = sessionDocumentSchema.parse(JSON.parse(read(reader, command, ref('session', id)).json));
  if (session.status !== 'in-progress') reject('Completed sessions are read-only');
  return session;
}

/** Complete replacement links for B05 foundation documents. Assets are retained separately. */
function links(document: LifecycleDocument): RecordReference[] {
  let refs: RecordReference[] = [];
  if (document.schema === 'campaign.v1') refs = document.party.map((id: string) => ref('entity', id));
  if (document.schema === 'session.v1') refs = [ref('campaign', document.campaignId), ...document.members,
    ...(document.continuationOf ? [ref('session', document.continuationOf)] : []), ...document.linkedRecords];
  if (document.schema === 'entity.v1') refs = [...document.inventory.map(i => ref('definition', i.definitionId)),
    ...document.effects.flatMap(e => [ref('campaign', e.clockCampaignId),
      ...(e.turnTrigger ? [ref('encounter', e.turnTrigger.encounterId), ref('entity', e.turnTrigger.entityId)] : [])])];
  return [...new Map(refs.map(r => [key(r), r])).values()];
}
function replace(reader: CommandReader, reference: RecordReference, document: LifecycleDocument): RecordChange {
  reference = ref(reference.kind, reference.recordId);
  return { reference, value: { documentVersion: 1, json: JSON.stringify(document) }, links: links(document), assets: document.schema === 'campaign.v1' && document.image ? [document.image] : reader.assetsFor(reference) };
}
function dependOnLinks(reader: CommandReader, command: WorldCommand, document: LifecycleDocument): void {
  for (const target of links(document)) read(reader, command, target);
}

type HandoffChoice = { trigger: NonNullable<EntityDocument['effects'][number]['turnTrigger']>; retainContext?: true | undefined };
function transfer(reader: CommandReader, command: WorldCommand, session: SessionDocument, entity: EntityDocument,
  choices: Map<string, HandoffChoice>): void {
  for (const effect of entity.effects) {
    const choice = choices.get(effect.id);
    if (effect.turnTrigger && effect.clockCampaignId !== session.campaignId && !choice) reject('Explicit turn-trigger handoff ruling required');
    if (choice) {
      if (!effect.turnTrigger) reject('Handoff ruling requires a turn-relative effect');
      const trigger = choice.trigger;
      const encounter = JSON.parse(read(reader, command, ref('encounter', trigger.encounterId)).json);
      const sessionId = command.operation === 'session.create' ? command.payload.sessionId : 'sessionId' in command ? command.sessionId : undefined;
      if (encounter.schema !== 'encounter.v1') reject('Handoff requires a canonical encounter');
      read(reader, command, ref('entity', trigger.entityId));
      if (choice.retainContext) {
        if (trigger.encounterId !== effect.turnTrigger.encounterId || trigger.entityId !== effect.turnTrigger.entityId || trigger.phase !== effect.turnTrigger.phase) reject('Retained trigger must preserve its original context');
      } else {
        if (encounter.sessionId !== sessionId) reject('Handoff trigger must belong to this session');
        if (!session.members.some(m => m.kind === 'entity' && m.recordId === trigger.entityId)) reject('Trigger entity requires membership');
      }
      effect.turnTrigger = trigger; choices.delete(effect.id);
    }
    effect.clockCampaignId = session.campaignId;
  }
  if (choices.size) reject('Unknown handoff effect');
  dependOnLinks(reader, command, entity);
}

function transferMembers(reader: CommandReader, command: WorldCommand, session: SessionDocument,
  members: RecordReference[], handoffs: (HandoffChoice & { entityId: string; effectId: string })[]): RecordChange[] {
  const changes: RecordChange[] = [];
  if (new Set(handoffs.map(h => `${h.entityId}:${h.effectId}`)).size !== handoffs.length) reject('Duplicate handoff ruling');
  for (const member of members) {
    if (member.kind !== 'entity') continue;
    const entity = entityDocumentSchema.parse(JSON.parse(read(reader, command, member).json));
    const choices = new Map(handoffs.filter(h => h.entityId === member.recordId).map(h => [h.effectId, h]));
    const before = JSON.stringify(entity);
    transfer(reader, command, session, entity, choices);
    if (JSON.stringify(entity) !== before) changes.push(replace(reader, member, entity));
  }
  if (handoffs.some(h => !members.some(m => m.kind === 'entity' && m.recordId === h.entityId))) reject('Handoff entity requires membership');
  return changes;
}

export interface SessionStartAdmission {
  /** C02 supplies successful backup authorization scoped to this command and world. No permissive default. */
  authorize(reader: CommandReader, command: Extract<WorldCommand, { operation: 'session.create' }>): boolean;
  now(): string;
}

/** Shared explicit clock plan for out-of-combat advances and completed combat rounds. */
export function advanceCampaignClock(reader: CommandReader, command: WorldCommand, session: SessionDocument, seconds: number): RecordChange[] {
  const reference = ref('campaign', session.campaignId);
  const campaign = campaignDocumentSchema.parse(JSON.parse(read(reader, command, reference).json));
  campaign.elapsedSeconds += seconds;
  if (!campaignDocumentSchema.safeParse(campaign).success) reject('Campaign clock exceeds supported range');
  const changes = [replace(reader, reference, campaign)];
  for (const record of reader.list('entity')) {
    const parsed = entityDocumentSchema.safeParse(JSON.parse(record.json));
    if (!parsed.success) continue;
    const entity = parsed.data;
    if (!entity.effects.some(e => e.clockCampaignId === session.campaignId && !e.turnTrigger && e.remainingSeconds > 0)) continue;
    read(reader, command, record);
    for (const effect of entity.effects) {
      if (effect.clockCampaignId === session.campaignId && !effect.turnTrigger) effect.remainingSeconds = Math.max(0, effect.remainingSeconds - seconds);
    }
    changes.push(replace(reader, record, entity));
  }
  return changes;
}

/** Installed by the trusted world host, after its backup coordinator is available. */
export function sessionHandlers(admission: SessionStartAdmission): Partial<Record<WorldCommand['operation'], CommandHandler>> {
  const handler: CommandHandler = (reader, command) => {
    const changes: RecordChange[] = [];
    if (command.operation === 'entity.create' || command.operation === 'location.create' || command.operation === 'campaign.create') {
      const kind = command.operation === 'entity.create' ? 'entity' : command.operation === 'location.create' ? 'location' : 'campaign';
      const id = command.operation === 'entity.create' ? command.payload.entityId : command.operation === 'location.create' ? command.payload.locationId : command.payload.campaignId;
      const reference = ref(kind, id);
      absent(reader, command, reference); dependOnLinks(reader, command, command.payload.document);
      changes.push(replace(reader, reference, command.payload.document));
    } else if (command.operation === 'session.create') {
      const reference = ref('session', command.payload.sessionId);
      absent(reader, command, reference);
      const campaign = campaignDocumentSchema.parse(JSON.parse(read(reader, command, ref('campaign', command.payload.campaignId)).json));
      if (command.payload.continuationOf) {
        const source = sessionDocumentSchema.parse(JSON.parse(read(reader, command, ref('session', command.payload.continuationOf)).json));
        if (source.status !== 'complete' || source.campaignId !== command.payload.campaignId) reject('Continue requires a completed session in this campaign');
      }
      const document = sessionDocumentSchema.parse({ schema: 'session.v1', campaignId: command.payload.campaignId,
        status: 'in-progress', title: 'Session', startedAt: admission.now(), party: campaign.party,
        members: campaign.party.map(id => ref('entity', id)), summary: '', tags: [], linkedRecords: [],
        ...(command.payload.continuationOf ? { continuationOf: command.payload.continuationOf } : {}) });
      dependOnLinks(reader, command, document);
      if (admission.authorize(reader, command) !== true) reject('A successful session-start backup is required');
      changes.push(replace(reader, reference, document));
      changes.push(...transferMembers(reader, command, document, document.members, command.payload.handoffs ?? []));
    } else if (command.operation === 'session.include' || command.operation === 'session.update') {
      const session = parseSession(reader, command, command.sessionId);
      if (command.operation === 'session.include') {
        for (const member of command.payload.members) read(reader, command, member);
        session.members = [...new Map([...session.members, ...command.payload.members].map(m => [key(m), m])).values()];
        changes.push(...transferMembers(reader, command, session, [...new Map(command.payload.members.map(m => [key(m), m])).values()], command.payload.handoffs ?? []));
      } else Object.assign(session, command.payload);
      changes.push(replace(reader, ref('session', command.sessionId), sessionDocumentSchema.parse(session)));
    } else if (command.operation === 'canonical.update') {
      const reference = ref(command.payload.kind, command.payload.recordId);
      if (command.sessionId) {
        const session = parseSession(reader, command, command.sessionId);
        if (!(reference.kind === 'campaign' && reference.recordId === session.campaignId) && !session.members.some(m => key(m) === key(reference))) reject('Session edits require membership');
      }
      read(reader, command, reference); dependOnLinks(reader, command, command.payload.document);
      changes.push(replace(reader, reference, command.payload.document));
    } else if (command.operation === 'entity.interact') {
      const session = parseSession(reader, command, command.sessionId);
      const reference = ref('entity', command.payload.entityId);
      if (!session.members.some(m => key(m) === key(reference))) reject('Gameplay requires committed session membership');
      const entity = entityDocumentSchema.parse(JSON.parse(read(reader, command, reference).json));
      const choices = new Map(command.payload.handoffs.map(h => [h.effectId, h]));
      if (choices.size !== command.payload.handoffs.length) reject('Duplicate handoff ruling');
      transfer(reader, command, session, entity, choices);
      if (command.payload.hp !== undefined) entity.hp = command.payload.hp;
      dependOnLinks(reader, command, entity);
      changes.push(replace(reader, reference, entity));
    } else if (command.operation === 'campaign.advance-clock') {
      const session = parseSession(reader, command, command.sessionId);
      for (const record of reader.list('encounter')) {
        const encounter = JSON.parse(record.json);
        if (encounter.schema === 'encounter.v1' && encounter.sessionId === command.sessionId) {
          read(reader, command, record);
          if (encounter.combat?.status === 'running') reject('Advance combat through Next Turn; Stop combat before explicit time advancement');
        }
      }
      changes.push(...advanceCampaignClock(reader, command, session, command.payload.seconds));
    } else reject('Lifecycle operation is not installed');
    return { changes };
  };
  return Object.fromEntries(['entity.create', 'location.create', 'campaign.create', 'session.create', 'session.include',
    'session.update', 'canonical.update', 'entity.interact', 'campaign.advance-clock'].map(operation => [operation, handler]));
}

/** Present-state inspection only: Resume, manager browsing and focus never mutate clocks or ownership. */
export function inspectCanonical(reader: CommandReader, reference: RecordReference) {
  const owner = reader.list('session').find(record => {
    const parsed = sessionDocumentSchema.safeParse(JSON.parse(record.json));
    return parsed.success && parsed.data.status === 'in-progress' && parsed.data.members.some(m => key(m) === key(reference));
  });
  return { record: reader.get(reference), readOnly: !!owner, owningSessionId: owner?.recordId ?? null };
}
export function resumeSession(reader: CommandReader, id: string) {
  const record = reader.get(ref('session', id));
  if (!record) reject('Session does not exist');
  const session = sessionDocumentSchema.parse(JSON.parse(record.json));
  if (session.status !== 'in-progress') reject('Completed sessions cannot resume');
  return { record, campaign: reader.get(ref('campaign', session.campaignId)),
    members: session.members.map(reference => inspectCanonical(reader, reference)) };
}
