import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository } from '@dnd/persistence';
import { ScenePublisher, projectCanonicalScene, sessionHandlers, type SceneScope, type EngineEntity } from '@dnd/engine';
import { type RecordReference, type WorldCommand, type IpcResponse, publicSceneSchema } from '@dnd/contracts';
import { handleIpcRequest } from '../../apps/desktop/main/ipc-boundary';

const hero = randomUUID(), enemy = randomUUID(), hidden = randomUUID(), campaign = randomUUID();
const session = randomUUID(), encounter = randomUUID();
const scope: SceneScope = { sessionId: session, encounterId: encounter, context: 'live' };
const disclosure = () => new Map([
  [hero, { visible: true, publicName: 'Adventurer' }],
  [enemy, { visible: true, publicName: null }],
]);
let root: string, world: WorldRepository, publisher: ScenePublisher;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-scenes-'));
  world = WorldRepository.open(join(root, 'world'), randomUUID(), true);
  publisher = new ScenePublisher();
  const seed = (kind: RecordReference['kind'], recordId: string, value: unknown, links: RecordReference[] = []) =>
    world.write({ kind, recordId, version: 0, documentVersion: 1, json: JSON.stringify(value) }, links);
  for (const id of [hero, enemy, hidden]) seed('entity', id, { schema: 'entity.v1', name: `Secret name ${id}`,
    hp: 17, maxHp: 23, inventory: [], effects: [] });
  seed('campaign', campaign, { schema: 'campaign.v1', name: 'Private campaign', party: [hero], elapsedSeconds: 0 }, [{ kind: 'entity', recordId: hero }]);
  seed('session', session, { schema: 'session.v1', campaignId: campaign, status: 'in-progress', title: 'Private session',
    startedAt: '2026-12-26T00:00:00Z', party: [hero], members: [hero, enemy, hidden].map(recordId => ({ kind: 'entity', recordId })),
    summary: 'Private summary', tags: [], linkedRecords: [] }, [{ kind: 'campaign', recordId: campaign },
      ...[hero, enemy, hidden].map(recordId => ({ kind: 'entity' as const, recordId }))]);
  seed('encounter', encounter, { schema: 'encounter.v1', name: 'Secret encounter', sessionId: session }, [{ kind: 'session', recordId: session }]);
  for (const id of [hero, enemy, hidden]) seed('placement', randomUUID(), { schema: 'placement.v1', entityId: id,
    encounterId: encounter, xFeet: 10.5, yFeet: -2.1, elevationFeet: 0, widthFeet: 5, heightFeet: 5 },
    [{ kind: 'entity', recordId: id }, { kind: 'encounter', recordId: encounter }]);
});
afterEach(() => { world.close(); rmSync(root, { recursive: true, force: true }); });

it('projects canonical private/public scenes from one revision with fail-closed visibility and alias disclosure', () => {
  const pair = projectCanonicalScene(world, publisher, scope, disclosure());
  expect(pair.privateScene.identity).toEqual(pair.publicScene.identity);
  expect(pair.privateScene.tokens).toHaveLength(3);
  expect(pair.privateScene.title).toBe('Secret encounter');
  expect(pair.publicScene.tokens).toHaveLength(2);
  expect(pair.publicScene.tokens).toEqual(expect.arrayContaining([
    { id: hero, name: 'Adventurer', x: 10.5, y: -2.1, partyHp: { current: 17, max: 23 } },
    { id: enemy, name: 'unknown', x: 10.5, y: -2.1 },
  ]));
  expect(JSON.stringify(pair.publicScene)).not.toMatch(new RegExp(`${hidden}|Secret|Private|inventory|effects|privateNotes|maxHp|"hp"`));
  expect(projectCanonicalScene(world, publisher, scope, new Map()).publicScene.tokens).toEqual([]);
  expect(world.revision).toBe(0);
});

it('reads current canonical HP after a B05 commit and rejects input from the prior publication', () => {
  const before = projectCanonicalScene(world, publisher, scope, disclosure()).publicScene;
  const command: WorldCommand = { protocolVersion: 1, requestId: randomUUID(), commandId: randomUUID(),
    actorWindowRole: 'storyteller', worldInstanceId: world.worldInstanceId, operation: 'entity.interact', sessionId: session,
    expectedRecordVersions: [{ kind: 'entity', recordId: hero, version: 0 }, { kind: 'session', recordId: session, version: 0 }],
    payload: { entityId: hero, hp: 4, handoffs: [] } };
  const handler = sessionHandlers({ authorize: () => true, now: () => '2026-12-26T00:00:00Z' })['entity.interact']!;
  expect(world.execute(command, handler).response.ok).toBe(true);
  const after = projectCanonicalScene(world, publisher, scope, disclosure());
  expect(after.publicScene.identity.revision).toBe(1);
  expect(after.publicScene.tokens.find(t => t.id === hero)?.partyHp?.current).toBe(4);
  expect(after.privateScene.tokens.find(t => t.id === hero)?.hp).toBe(4);
  expect(() => publisher.validateSelection({ identity: before.identity, tokenId: hero })).toThrow();
  expect(() => publisher.validateSelection({ identity: after.publicScene.identity, tokenId: hero })).not.toThrow();
});

it('rejects mismatched session/encounter queries without replacing the accepted public scene', () => {
  const original = projectCanonicalScene(world, publisher, scope, disclosure()).publicScene;
  expect(() => projectCanonicalScene(world, publisher, { ...scope, sessionId: randomUUID() }, disclosure())).toThrow();
  for (const context of ['staging', 'frozen', 'replay'] as const) {
    expect(() => projectCanonicalScene(world, publisher, { ...scope, context }, disclosure())).toThrow();
  }
  expect(publisher.snapshot()).toEqual(original);
});

it('allocates new epochs on same-revision disclosure, scene/context/world changes and return to a former world', () => {
  const pair = projectCanonicalScene(world, publisher, scope, disclosure());
  const token: EngineEntity = { id: hero, publicName: 'Hero', visible: true, party: true, hp: 4, maxHp: 20,
    x: 1, y: 2, privateNotes: 'Secret' };
  const old = pair.publicScene;
  const bindings = [scope, { ...scope, encounterId: randomUUID() }, { ...scope, sessionId: randomUUID() },
    ...(['staging', 'replay', 'frozen', 'live'] as const).map(context => ({ ...scope, context }))];
  let epoch = old.identity.sceneEpoch;
  for (const next of bindings) {
    const current = publisher.publish(world.worldInstanceId, 0, next, [token], 'Private').publicScene;
    expect(current.identity.sceneEpoch).toBeGreaterThan(epoch); epoch = current.identity.sceneEpoch;
    expect(() => publisher.validateSelection({ identity: old.identity, tokenId: hero })).toThrow();
    if (next.context !== 'live') expect(() => publisher.validateSelection({ identity: current.identity, tokenId: hero })).toThrow();
  }
  publisher.publish(randomUUID(), 0, scope, [token], 'Private');
  const returned = publisher.publish(world.worldInstanceId, 0, scope, [token], 'Private').publicScene;
  expect(returned.identity.sceneEpoch).toBeGreaterThan(epoch);
  expect(() => publisher.validateSelection({ identity: old.identity, tokenId: hero })).toThrow();
  expect(() => publisher.validateSelection({ identity: returned.identity, tokenId: hidden })).toThrow();
});

it('holds the last good scene on invalid replacement and owns detached snapshots and identities', () => {
  const pair = projectCanonicalScene(world, publisher, scope, disclosure());
  pair.publicScene.tokens.length = 0;
  pair.publicScene.identity.sceneEpoch = 500;
  expect(publisher.snapshot().tokens).toHaveLength(2);
  const detached = publisher.snapshot(); detached.tokens.length = 0;
  expect(publisher.snapshot().tokens).toHaveLength(2);
  const good = publisher.snapshot();
  expect(() => publisher.publish(world.worldInstanceId, 0, scope, [{ id: 'invalid' } as EngineEntity], 'Private')).toThrow();
  expect(publisher.snapshot()).toEqual(good);
  expect(() => publisher.validateSelection({ identity: good.identity, tokenId: hero, privateNotes: 'inject' })).toThrow();
  expect(publicSceneSchema.safeParse({ ...good, privateScene: pair.privateScene }).success).toBe(false);
});

it('freezes the retained public scene with a new epoch and rejects both prior and current selection', () => {
  const live = projectCanonicalScene(world, publisher, scope, disclosure()).publicScene;
  const frozen = publisher.freeze();
  expect(frozen.tokens).toEqual(live.tokens);
  expect(frozen.identity).toEqual({ ...live.identity, context: 'frozen', sceneEpoch: live.identity.sceneEpoch + 1 });
  expect(publisher.snapshot()).toEqual(frozen);
  expect(publisher.freeze()).toEqual(frozen);
  expect(() => publisher.validateSelection({ identity: live.identity, tokenId: hero })).toThrow();
  expect(() => publisher.validateSelection({ identity: frozen.identity, tokenId: hero })).toThrow();
});

it('delivers filtered full snapshots over player IPC and rejects private snapshots and private error details', async () => {
  const pair = projectCanonicalScene(world, publisher, scope, disclosure());
  const query = { protocolVersion: 1, requestId: randomUUID(), actorWindowRole: 'player', operation: 'world.snapshot', worldInstanceId: world.worldInstanceId };
  const sender = { registeredRole: 'player' as const, isMainFrame: true };
  const response = (result: unknown) => ({ protocolVersion: 1, requestId: query.requestId, ok: true, result }) as IpcResponse;
  const publicResult = await handleIpcRequest(sender, 'player', query, async () => response({ type: 'public-snapshot', snapshot: publisher.snapshot() }));
  expect(publicResult.ok).toBe(true);
  expect(JSON.stringify(publicResult)).not.toContain(hidden);
  expect(await handleIpcRequest(sender, 'player', query, async () => response({ type: 'public-snapshot', snapshot: { ...pair.publicScene, secret: hidden } })))
    .toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  expect(await handleIpcRequest(sender, 'player', query, async () => response({ type: 'private-snapshot', snapshot: {
    ...pair, privateNotes: 'Private notes', diagnostics: { engine: 'ready', sqlite: 'Private path',
      backupVerified: true, imageTilesVerified: true, catalogSchemaVersion: 1 },
  } }))).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  const error: IpcResponse = { protocolVersion: 1, requestId: query.requestId, ok: false,
    error: { code: 'VERSION_CONFLICT', message: `Secret ${hidden}`, conflicts: [{ kind: 'entity', recordId: hidden, expectedVersion: 0, actualVersion: 1 }] } };
  const safeError = await handleIpcRequest(sender, 'player', query, async () => error);
  expect(JSON.stringify(safeError)).not.toMatch(new RegExp(`${hidden}|Secret|conflicts`));
});
