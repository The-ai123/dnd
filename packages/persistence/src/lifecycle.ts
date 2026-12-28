import { DomainRejection, lifecycleSchemas, sessionDocumentSchema, type LifecycleDocument,
  type CommandReader, type RecordChange, type RecordReference, type WorldCommand } from '@dnd/contracts';

const key = (r: RecordReference) => `${r.kind}:${r.recordId}`;
function reject(message: string): never { throw new DomainRejection(message); }
const marked = (json: string) => typeof JSON.parse(json)?.schema === 'string';

/** Validate the final canonical graph inside the same transaction as history and outcomes. */
export function validateLifecycle(reader: CommandReader): void {
  const typed = new Map<string, LifecycleDocument>();
  for (const [kind, schema] of Object.entries(lifecycleSchemas)) {
    for (const record of reader.list(kind as RecordReference['kind'])) {
      if (!marked(record.json)) continue; // Pre-B05 fixtures remain legacy, never silently promoted.
      const parsed = schema.safeParse(JSON.parse(record.json));
      if (!parsed.success || record.documentVersion !== 1) reject(`Invalid canonical ${kind} document`);
      typed.set(key(record), parsed.data);
    }
  }
  const required = <K extends keyof typeof lifecycleSchemas>(kind: K, id: string): Extract<LifecycleDocument, { schema: `${K}.v1` }> => {
    const doc = typed.get(`${kind}:${id}`);
    if (!doc) reject(`Missing canonical ${kind}: ${id}`);
    return doc as Extract<LifecycleDocument, { schema: `${K}.v1` }>;
  };
  const reservations = new Map<string, string>();
  const placed = new Set<string>();
  const runningSessions = new Set<string>();
  for (const [identity, doc] of typed) {
    const [kind, id] = identity.split(':');
    const targets: RecordReference[] = [];
    const link = (targetKind: keyof typeof lifecycleSchemas, targetId: string) => {
      required(targetKind, targetId); targets.push({ kind: targetKind, recordId: targetId });
    };
    if (doc.schema === 'campaign.v1') {
      for (const entityId of doc.party) link('entity', entityId);
    } else if (doc.schema === 'session.v1') {
      link('campaign', doc.campaignId);
      const campaign = required('campaign', doc.campaignId);
      if (doc.status === 'in-progress' && JSON.stringify(doc.party) !== JSON.stringify(campaign.party)) reject('Active session party must match its campaign');
      for (const entityId of doc.party) {
        if (!doc.members.some((m: RecordReference) => m.kind === 'entity' && m.recordId === entityId)) reject('Session must include every party member');
      }
      for (const member of doc.members) {
        link(member.kind, member.recordId);
        if (doc.status === 'in-progress') {
          const owner = reservations.get(key(member));
          if (owner && owner !== id) reject(`Record reserved by session ${owner}`);
          reservations.set(key(member), id!);
        }
      }
      if (doc.continuationOf) {
        link('session', doc.continuationOf);
        const source = required('session', doc.continuationOf);
        if (source.status !== 'complete' || source.campaignId !== doc.campaignId) reject('Continuation requires a completed session in the same campaign');
      }
      for (const target of doc.linkedRecords) {
        if (!reader.get(target)) reject('Missing linked session record');
        targets.push(target);
      }
    } else if (doc.schema === 'entity.v1') {
      for (const item of doc.inventory) {
        if (!reader.get({ kind: 'definition', recordId: item.definitionId })) reject('Missing inventory definition');
        targets.push({ kind: 'definition', recordId: item.definitionId });
      }
      for (const effect of doc.effects) {
        link('campaign', effect.clockCampaignId);
        if (effect.turnTrigger) { link('encounter', effect.turnTrigger.encounterId); link('entity', effect.turnTrigger.entityId); }
      }
    } else if (doc.schema === 'area-template.v1') {
      if (doc.locationId) link('location', doc.locationId);
    } else if (doc.schema === 'encounter.v1') {
      link('session', doc.sessionId);
      if (doc.combat?.status === 'running') {
        if (runningSessions.has(doc.sessionId)) reject('Only one running combat per session');
        runningSessions.add(doc.sessionId);
      }
      for (const participant of doc.combat?.participants ?? []) {
        link('entity', participant.entityId);
        if (!required('session', doc.sessionId).members.some(m => m.kind === 'entity' && m.recordId === participant.entityId)) reject('Initiative requires session membership');
      }
      if (doc.locationId) {
        link('location', doc.locationId);
        if (!required('session', doc.sessionId).members.some(m => m.kind === 'location' && m.recordId === doc.locationId)) reject('Encounter location requires session membership');
      }
      if (doc.templateId) link('area-template', doc.templateId);
    } else if (doc.schema === 'placement.v1') {
      link('entity', doc.entityId); link('encounter', doc.encounterId);
      if (placed.has(doc.entityId)) reject('Canonical creature already has a current placement; explicit move required');
      placed.add(doc.entityId);
      const encounter = required('encounter', doc.encounterId);
      const session = required('session', encounter.sessionId);
      if (!session.members.some((m: RecordReference) => m.kind === 'entity' && m.recordId === doc.entityId)) reject('Placement requires session membership');
    }
    const links = new Set(reader.linksFrom({ kind: kind as RecordReference['kind'], recordId: id! }).map(key));
    if (targets.some(target => !links.has(key(target)))) reject('Canonical relationships require durable record links');
  }
  for (const [identity, sessionId] of reservations) {
    const doc = typed.get(identity);
    if (doc?.schema === 'entity.v1' && doc.effects.some(effect => effect.clockCampaignId !== required('session', sessionId).campaignId)) reject('Reserved entity effects must follow their owning session campaign');
  }
}

export function guardLifecycleChanges(reader: CommandReader, command: WorldCommand, changes: readonly RecordChange[]): void {
  const sessions = reader.list('session').flatMap(record => {
    const parsed = sessionDocumentSchema.safeParse(JSON.parse(record.json));
    return parsed.success ? [{ id: record.recordId, ...parsed.data }] : [];
  });
  const reversing = command.operation === 'session.undo' || command.operation === 'session.redo';
  if ('sessionId' in command && command.sessionId && sessions.find(s => s.id === command.sessionId)?.status === 'complete') reject('Every completed-session field is frozen');
  for (const change of changes) {
    const old = reader.get(change.reference);
    if (!old || !marked(old.json)) continue;
    if (!(change.reference.kind in lifecycleSchemas)) continue;
    const doc = JSON.parse(old.json);
    if (doc.schema === 'encounter.v1') {
      const owningSession = sessions.find(s => s.id === doc.sessionId);
      if (owningSession?.status === 'complete') reject('Completed encounter state is frozen');
      if (!('sessionId' in command) || command.sessionId !== doc.sessionId) reject('Encounter changes require owning session');
      if (change.value && JSON.parse(change.value.json).sessionId !== doc.sessionId) reject('Encounter session identity is immutable');
    }
    if (doc.schema === 'session.v1' && doc.status === 'complete') reject('Every completed-session field is frozen');
    if (doc.schema === 'placement.v1') {
      const entityOwner = sessions.find(s => s.status === 'in-progress' && s.members.some(m => m.kind === 'entity' && m.recordId === doc.entityId));
      if (!entityOwner || !('sessionId' in command) || command.sessionId !== entityOwner.id) reject('Placement changes require owning session');
      if (change.value === null) continue;
      if (JSON.parse(change.value.json).entityId !== doc.entityId) reject('Placement creature identity is immutable');
    }
    if (reversing && change.value === null) {
      const owner = sessions.find(s => s.status === 'in-progress' && s.members.some(m => key(m) === key(change.reference)));
      if (owner && (!('sessionId' in command) || command.sessionId !== owner.id)) reject(`Record reserved by session ${owner.id}`);
      // Storage supplies only exact recorded snapshots. Final graph validation still protects memberships and references.
      continue;
    }
    if (!change.value || !marked(change.value.json)) reject('Canonical identities cannot be deleted or downgraded');
    if (JSON.parse(change.value.json).schema !== doc.schema) reject('Canonical record type cannot change');
    const owner = sessions.find(s => s.status === 'in-progress' && s.members.some(m => key(m) === key(change.reference)));
    if (owner && (!('sessionId' in command) || command.sessionId !== owner.id)) reject(`Record reserved by session ${owner.id}`);
    if (doc.schema === 'session.v1') {
      const next = JSON.parse(change.value.json);
      if (next.status !== doc.status && command.operation !== 'session.complete') reject('Completion requires session completion authority');
      if (next.campaignId !== doc.campaignId || next.startedAt !== doc.startedAt || next.continuationOf !== doc.continuationOf ||
          JSON.stringify(next.party) !== JSON.stringify(doc.party)) reject('Session identity and starting metadata are immutable');
      if (doc.members.some((m: RecordReference) => !next.members.some((n: RecordReference) => key(m) === key(n)))) reject('Membership remains reserved until completion');
    }
    if (doc.schema === 'campaign.v1') {
      const next = JSON.parse(change.value.json);
      if (next.elapsedSeconds !== doc.elapsedSeconds && !['campaign.advance-clock', 'combat.next'].includes(command.operation) && !reversing) reject('Clock changes require explicit clock advancement');
    }
    if (doc.schema === 'entity.v1') {
      const next = JSON.parse(change.value.json);
      for (const effect of doc.effects) {
        const updated = next.effects.find((e: { id: string }) => e.id === effect.id);
        if (updated && updated.clockCampaignId !== effect.clockCampaignId && !reversing && !['entity.interact', 'session.include', 'session.create'].includes(command.operation)) reject('Clock handoff requires committed gameplay interaction');
        if (updated && JSON.stringify(updated.turnTrigger) !== JSON.stringify(effect.turnTrigger) && !reversing && !['entity.interact', 'session.include', 'session.create'].includes(command.operation)) reject('Turn-trigger changes require explicit gameplay handoff');
      }
    }
  }
}
