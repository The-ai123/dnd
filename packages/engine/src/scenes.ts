import {
  publicSceneSchema, privateSceneSchema, playerSelectionSchema, sceneIdentitySchema,
  sessionDocumentSchema, campaignDocumentSchema, encounterIdentitySchema, placementDocumentSchema, entityDocumentSchema,
  type CommandReader, type CommandStore, type PublicScene, type PrivateScene,
} from '@dnd/contracts';

/** Authority input only. Missing disclosure never implies visibility or a canonical-name fallback. */
export interface EngineEntity {
  readonly id: string;
  readonly name?: string;
  readonly publicName: string | null;
  readonly visible: boolean;
  readonly party: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly x: number;
  readonly y: number;
  readonly privateNotes: string;
}

export function buildPublicScene(identity: PublicScene['identity'], entities: readonly EngineEntity[], title = 'Architecture test scene'): PublicScene {
  return publicSceneSchema.parse({
    identity: sceneIdentitySchema.parse(identity), title,
    tokens: entities.filter(e => e.visible === true).map(e => ({
      id: e.id, name: e.publicName ?? 'unknown', x: e.x, y: e.y,
      ...(e.party === true ? { partyHp: { current: e.hp, max: e.maxHp } } : {}),
    })),
  });
}

export function buildPrivateScene(identity: PublicScene['identity'], entities: readonly EngineEntity[], title: string): PrivateScene {
  return privateSceneSchema.parse({ identity, title, tokens: entities.map(e => ({
    id: e.id, name: e.name ?? e.publicName ?? 'unknown', publicName: e.publicName,
    visible: e.visible, party: e.party, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, privateNotes: e.privateNotes,
  })) });
}

export function validatePlayerSelection(scene: PublicScene, input: unknown): void {
  const sent = playerSelectionSchema.parse(input);
  const current = scene.identity;
  if (current.context !== 'live' || sent.identity.context !== 'live' ||
      current.worldInstanceId !== sent.identity.worldInstanceId || current.sceneEpoch !== sent.identity.sceneEpoch ||
      current.revision !== sent.identity.revision || !scene.tokens.some(t => t.id === sent.tokenId)) {
    throw new Error('Selection does not belong to the current public scene');
  }
}

export interface SceneScope {
  readonly sessionId: string;
  readonly encounterId: string;
  readonly context: PublicScene['identity']['context'];
}
/** Supplied by trusted E07 visibility/disclosure code, never by IPC or record spread. */
export interface SceneDisclosure { readonly visible: boolean; readonly publicName: string | null }

function readCanonicalScene(reader: CommandReader, scope: SceneScope, disclosure: ReadonlyMap<string, SceneDisclosure>) {
  // Never label present canonical values as historical or publish a private setup draft.
  // Frozen/replay consumers must use retained, already-filtered snapshots (E08/G01).
  if (scope.context !== 'live') throw new Error('Canonical scenes require live context');
  const read = (kind: Parameters<CommandReader['get']>[0]['kind'], recordId: string): unknown => {
    const record = reader.get({ kind, recordId });
    if (!record || record.documentVersion !== 1) throw new Error('Scene record is unavailable');
    return JSON.parse(record.json);
  };
  const session = sessionDocumentSchema.parse(read('session', scope.sessionId));
  const campaign = campaignDocumentSchema.parse(read('campaign', session.campaignId));
  const encounter = encounterIdentitySchema.parse(read('encounter', scope.encounterId));
  if (encounter.sessionId !== scope.sessionId || session.status !== 'in-progress') {
    throw new Error('Scene does not belong to the active session');
  }
  const party = new Set(session.party.filter(id => campaign.party.includes(id)));
  const members = new Set(session.members.filter(m => m.kind === 'entity').map(m => m.recordId));
  const seen = new Set<string>();
  const entities: EngineEntity[] = [];
  for (const record of reader.list('placement')) {
    const placement = placementDocumentSchema.parse(JSON.parse(record.json));
    if (placement.encounterId !== scope.encounterId) continue;
    if (record.documentVersion !== 1 || !members.has(placement.entityId) || seen.has(placement.entityId)) {
      throw new Error('Invalid scene membership or duplicate placement');
    }
    seen.add(placement.entityId);
    const entity = entityDocumentSchema.parse(read('entity', placement.entityId));
    const policy = disclosure.get(placement.entityId);
    entities.push({ id: placement.entityId, name: entity.name, publicName: policy?.publicName ?? null,
      visible: policy?.visible === true, party: party.has(placement.entityId), hp: entity.hp, maxHp: entity.maxHp,
      x: placement.xFeet, y: placement.yFeet, privateNotes: '' });
  }
  return { entities, privateTitle: encounter.name };
}

/** One publisher per host authority lifetime. Owns epoch allocation and the accepted public input set. */
export class ScenePublisher {
  private epoch: number;
  private binding: string | undefined;
  private current: PublicScene | undefined;
  constructor(epochFloor = 0) { this.epoch = sceneIdentitySchema.shape.sceneEpoch.parse(epochFloor); }

  publish(worldInstanceId: string, revision: number, scope: SceneScope, entities: readonly EngineEntity[],
    privateTitle: string, publicTitle = 'Encounter') {
    const binding = JSON.stringify([worldInstanceId, scope.sessionId, scope.encounterId, scope.context]);
    if (this.current && binding === this.binding && revision < this.current.identity.revision) {
      throw new Error('Scene revision moved backwards');
    }
    // Each replacement invalidates pending input, including same-revision disclosure changes/resyncs.
    const identity = sceneIdentitySchema.parse({ worldInstanceId, revision, context: scope.context, sceneEpoch: this.epoch + 1 });
    const publicScene = buildPublicScene(identity, entities, publicTitle);
    const privateScene = buildPrivateScene(identity, entities, privateTitle);
    this.epoch = identity.sceneEpoch;
    this.binding = binding;
    this.current = structuredClone(publicScene);
    return { publicScene, privateScene };
  }

  snapshot(): PublicScene {
    if (!this.current) throw new Error('No published scene');
    return structuredClone(this.current);
  }

  /** Retain the filtered scene while invalidating all live input after a workspace switch. */
  freeze(): PublicScene {
    const current = this.snapshot();
    if (current.identity.context === 'frozen') return current;
    const identity = sceneIdentitySchema.parse({ ...current.identity, context: 'frozen', sceneEpoch: this.epoch + 1 });
    this.epoch = identity.sceneEpoch;
    this.binding = undefined;
    this.current = { ...current, identity };
    return this.snapshot();
  }

  validateSelection(input: unknown): void { validatePlayerSelection(this.snapshot(), input); }
}

/** B04's transaction supplies canonical values and revision together. No durable mutation. */
export function projectCanonicalScene(store: CommandStore, publisher: ScenePublisher, scope: SceneScope,
  disclosure: ReadonlyMap<string, SceneDisclosure>) {
  const result = store.project(reader => readCanonicalScene(reader, scope, disclosure));
  return publisher.publish(result.worldInstanceId, result.revision, scope, result.value.entities, result.value.privateTitle);
}
