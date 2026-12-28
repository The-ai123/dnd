import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository } from '@dnd/persistence';
import { CommandAuthority, inspectCanonical, resumeSession, sessionHandlers } from '@dnd/engine';
import { worldCommandSchema, type RecordReference, type WorldCommand, type CommandHandler } from '@dnd/contracts';
import { handleIpcRequest } from '../../apps/desktop/main/ipc-boundary';

let root: string;
let world: WorldRepository;
let authority: CommandAuthority;
let backup = true;
const id = () => randomUUID();
const hero = id(), heroB = id(), npc = id(), campaignA = id(), campaignB = id(), location = id();
const sessionA = id(), sessionB = id(), effectId = id();
const itemDefinition = id();
const reference = (kind: RecordReference['kind'], recordId: string): RecordReference => ({ kind, recordId });
const entity = (name: string) => ({ schema: 'entity.v1', name, hp: 12, maxHp: 20, inventory: [], effects: [] });
const document = (kind: RecordReference['kind'], recordId: string): any => JSON.parse(world.get(reference(kind, recordId))!.json);
function seed(kind: RecordReference['kind'], recordId: string, value: unknown, links: RecordReference[] = []) {
  world.write({ kind, recordId, version: 0, documentVersion: 1, json: JSON.stringify(value) }, links);
}
function command(input: Record<string, unknown>, absent: RecordReference[] = []): WorldCommand {
  const existing = ['entity', 'campaign', 'session', 'location', 'encounter', 'area-template', 'placement', 'definition'].flatMap(kind =>
    world.list(kind as RecordReference['kind']).map(r => ({ kind: r.kind, recordId: r.recordId, version: r.version })));
  return worldCommandSchema.parse({ protocolVersion: 1, actorWindowRole: 'storyteller', requestId: id(), commandId: id(),
    worldInstanceId: world.worldInstanceId, expectedRecordVersions: [...existing, ...absent.map(r => ({ ...r, version: null }))], ...input });
}
const create = (sessionId: string, campaignId: string, continuationOf?: string) => command({ operation: 'session.create',
  payload: { sessionId, campaignId, ...(continuationOf ? { continuationOf } : {}) } }, [reference('session', sessionId)]);
async function start(sessionId = sessionA, campaignId = campaignA) { expect((await authority.execute(create(sessionId, campaignId))).ok).toBe(true); }
async function include(sessionId: string, recordId: string, kind: 'entity' | 'location' = 'entity') {
  return authority.execute(command({ operation: 'session.include', sessionId, payload: { members: [reference(kind, recordId)] } }));
}
/** B06 completion is deliberately simulated: these tests exercise B05 release/freeze, not an action-history seal. */
function finish(sessionId: string) {
  const reference = { kind: 'session' as const, recordId: sessionId };
  const next = { ...document('session', sessionId), status: 'complete', completedAt: '2026-12-24T00:00:00Z' };
  world.execute(command({ operation: 'session.complete', sessionId, payload: {} }), () => ({ changes: [
    { reference, value: { documentVersion: 1, json: JSON.stringify(next) }, links: world.linksFrom(reference) },
  ] }));
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-sessions-'));
  world = WorldRepository.open(join(root, 'world'), id(), true); backup = true;
  seed('entity', hero, entity('Hero')); seed('entity', heroB, entity('Other hero'));
  seed('campaign', campaignA, { schema: 'campaign.v1', name: 'A', party: [hero], elapsedSeconds: 0 }, [reference('entity', hero)]);
  seed('campaign', campaignB, { schema: 'campaign.v1', name: 'B', party: [heroB], elapsedSeconds: 900 }, [reference('entity', heroB)]);
  seed('definition', itemDefinition, { name: 'Torch' });
  seed('entity', npc, { ...entity('Shared NPC'), inventory: [{ definitionId: itemDefinition, quantity: 2 }],
    effects: [{ id: effectId, name: 'Timer', remainingSeconds: 60, clockCampaignId: campaignA }] }, [reference('campaign', campaignA), reference('definition', itemDefinition)]);
  seed('location', location, { schema: 'location.v1', name: 'Bridge', lore: 'Intact', tags: [] });
  authority = new CommandAuthority(world, sessionHandlers({ authorize: () => backup, now: () => '2026-12-23T00:00:00Z' }));
});
afterEach(() => { world.close(); rmSync(root, { recursive: true, force: true }); });

it('requires backup admission, reserves the canonical party immediately and serializes competing starts', async () => {
  backup = false;
  expect(await authority.execute(create(sessionA, campaignA))).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(0); expect(world.get(reference('session', sessionA))).toBeUndefined();
  backup = true;
  const results = await Promise.all([authority.execute(create(sessionA, campaignA)), authority.execute(create(sessionB, campaignA))]);
  expect(results.map(r => r.ok)).toEqual([true, false]);
  expect(world.list('session')).toHaveLength(1); expect(world.revision).toBe(1);
  expect(await authority.query(r => inspectCanonical(r, reference('entity', hero)))).toMatchObject({ value: { readOnly: true, owningSessionId: sessionA } });
  await start(sessionB, campaignB); // Disjoint campaign party is permitted.
});

it('keeps reservations across restart and Resume reads present canonical values without advancing time', async () => {
  await start();
  const cmd = command({ operation: 'entity.interact', sessionId: sessionA, payload: { entityId: hero, hp: 3, handoffs: [] } });
  expect((await authority.execute(cmd)).ok).toBe(true);
  const revision = world.revision, worldId = world.worldInstanceId;
  world.close(); world = WorldRepository.open(join(root, 'world'), worldId);
  const resumed = world.project(r => resumeSession(r, sessionA));
  expect(JSON.parse(resumed.value.members[0]!.record!.json).hp).toBe(3);
  expect(resumed.value.members[0]!.owningSessionId).toBe(sessionA);
  expect(world.revision).toBe(revision); expect(document('campaign', campaignA).elapsedSeconds).toBe(0);
  expect(world.execute({ ...cmd, requestId: id() }, () => { throw new Error('Must replay'); }).replayed).toBe(true);
});

it('acquires shared records only at committed inclusion and leaves conflicts atomic', async () => {
  await start(); await start(sessionB, campaignB);
  const revision = world.revision;
  // Two private drafts can inspect the same unreserved canonical identity.
  expect(world.project(r => inspectCanonical(r, reference('entity', npc))).value.readOnly).toBe(false);
  expect(world.project(r => inspectCanonical(r, reference('entity', npc))).value.readOnly).toBe(false);
  expect(world.revision).toBe(revision);
  expect((await include(sessionA, npc)).ok).toBe(true);
  const before = world.revision;
  expect(await authority.execute(command({ operation: 'session.include', sessionId: sessionB,
    payload: { members: [reference('location', location), reference('entity', npc)] } }))).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(before);
  expect(document('session', sessionB).members).toEqual([reference('entity', heroB)]);
  expect(world.project(r => inspectCanonical(r, reference('location', location))).value.readOnly).toBe(false);
  finish(sessionA);
  expect((await include(sessionB, npc)).ok).toBe(true);
});

it('blocks manager writes to reserved canonical records and preserves HP/inventory across continuation', async () => {
  await start(); expect((await include(sessionA, npc)).ok).toBe(true);
  const edit = () => command({ operation: 'canonical.update', payload: { kind: 'entity', recordId: npc,
    document: { ...document('entity', npc), hp: 7 } } });
  expect(await authority.execute(edit())).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect((await authority.execute({ ...edit(), sessionId: sessionA })).ok).toBe(true);
  finish(sessionA); const frozen = world.get(reference('session', sessionA));
  expect((await authority.execute(edit())).ok).toBe(true);
  expect((await authority.execute(create(sessionB, campaignA, sessionA))).ok).toBe(true);
  expect((await include(sessionB, npc)).ok).toBe(true);
  expect(document('entity', npc).hp).toBe(7);
  expect(document('entity', npc).inventory).toEqual([{ definitionId: itemDefinition, quantity: 2 }]);
  expect(world.get(reference('session', sessionA))).toEqual(frozen);
  expect(document('session', sessionB).continuationOf).toBe(sessionA);
  expect(document('session', sessionB).members).toContainEqual(reference('entity', npc));
});

it('creates distinct canonical identities and checks command responses through the host IPC boundary', async () => {
  const first = id(), second = id();
  for (const entityId of [first, second]) {
    const cmd = command({ operation: 'entity.create', payload: { entityId, document: entity('Same preset') } }, [reference('entity', entityId)]);
    expect(await handleIpcRequest({ registeredRole: 'storyteller', isMainFrame: true }, 'storyteller', cmd,
      request => authority.execute(request))).toMatchObject({ ok: true, result: { type: 'committed' } });
  }
  expect(document('entity', first)).toEqual(document('entity', second));
  expect(world.get(reference('entity', first))!.recordId).not.toBe(world.get(reference('entity', second))!.recordId);
  await start();
  expect((await authority.execute(command({ operation: 'session.update', sessionId: sessionA,
    payload: { title: 'New title', summary: '<p>Summary</p>', tags: ['tag'] } }))).ok).toBe(true);
  expect(document('session', sessionA)).toMatchObject({ title: 'New title', summary: '<p>Summary</p>', tags: ['tag'] });
  const invalid = command({ operation: 'campaign.create', payload: { campaignId: id(), document: { schema: 'campaign.v1', name: 'Valid', party: [], elapsedSeconds: 0 } } });
  expect(worldCommandSchema.safeParse({ ...invalid, payload: { ...invalid.payload, document: { schema: 'campaign.v1', name: 'Invalid', party: [hero, hero], elapsedSeconds: 0 } } }).success).toBe(false);
});

it('freezes every completed-session field, links and deletion even through trusted alternate plans', async () => {
  await start(); finish(sessionA);
  const reference = { kind: 'session' as const, recordId: sessionA }, before = world.get(reference)!;
  const cmd = () => command({ operation: 'session.complete', sessionId: sessionA, payload: {} });
  for (const update of [{ title: 'Changed' }, { summary: 'Changed' }, { tags: ['x'] }, { status: 'in-progress', completedAt: undefined }, { members: [] }]) {
    expect(() => world.execute(cmd(), () => ({ changes: [{ reference,
      value: { documentVersion: 1, json: JSON.stringify({ ...JSON.parse(before.json), ...update }) }, links: world.linksFrom(reference) }] }))).toThrow(/frozen/);
  }
  expect(() => world.execute(cmd(), () => ({ changes: [{ reference, value: null }] }))).toThrow(/frozen/);
  expect(() => world.execute(cmd(), () => ({ changes: [{ reference, value: { documentVersion: 1, json: before.json }, links: [] }] }))).toThrow(/frozen/);
  expect(world.get(reference)).toEqual(before);
  expect(() => world.project(r => resumeSession(r, sessionA))).toThrow(/cannot resume/);
  expect(await authority.execute(cmd())).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_OPERATION' } });
});

it('advances independent clocks explicitly and preserves remaining duration on committed handoff', async () => {
  await start(); await start(sessionB, campaignB);
  expect((await include(sessionA, npc)).ok).toBe(true);
  expect((await authority.execute(command({ operation: 'campaign.advance-clock', sessionId: sessionA, payload: { seconds: 10 } }))).ok).toBe(true);
  expect(document('entity', npc).effects[0].remainingSeconds).toBe(50);
  expect(document('campaign', campaignB).elapsedSeconds).toBe(900);
  finish(sessionA);
  // Browsing from B cannot hand off its clock.
  world.project(r => inspectCanonical(r, reference('entity', npc)));
  expect(document('entity', npc).effects[0].clockCampaignId).toBe(campaignA);
  expect((await include(sessionB, npc)).ok).toBe(true);
  expect(document('entity', npc).effects[0]).toMatchObject({ clockCampaignId: campaignB, remainingSeconds: 50 });
  expect((await authority.execute(command({ operation: 'campaign.advance-clock', sessionId: sessionB, payload: { seconds: 7 } }))).ok).toBe(true);
  expect(document('entity', npc).effects[0].remainingSeconds).toBe(43);
  expect(document('campaign', campaignA).elapsedSeconds).toBe(10);
  expect(document('campaign', campaignB).elapsedSeconds).toBe(907);
});

it('requires explicit turn-relative handoff and records the ruling without ticking turn effects as seconds', async () => {
  await start(); await start(sessionB, campaignB);
  const encounterA = id(), encounterB = id();
  const cmd = command({ operation: 'session.include', sessionId: sessionA, payload: { members: [reference('entity', npc)] } },
    [reference('encounter', encounterA), reference('encounter', encounterB)]);
  const handler: CommandHandler = () => ({ changes: [
    ...[[encounterA, sessionA], [encounterB, sessionB]].map(([recordId, sessionId]) => ({ reference: reference('encounter', recordId!),
      value: { documentVersion: 1, json: JSON.stringify({ schema: 'encounter.v1', name: 'Encounter', sessionId }) }, links: [reference('session', sessionId!)] })),
    { reference: reference('entity', npc), value: { documentVersion: 1, json: JSON.stringify({ ...document('entity', npc), effects: [
      { id: effectId, name: 'Turn timer', clockCampaignId: campaignA, remainingSeconds: 60,
        turnTrigger: { encounterId: encounterA, entityId: hero, phase: 'end', ruling: 'Original trigger' } },
    ] }) }, links: [reference('campaign', campaignA), reference('encounter', encounterA), reference('entity', hero), reference('definition', itemDefinition)] },
  ] });
  world.execute(cmd, handler);
  expect((await include(sessionA, npc)).ok).toBe(true); finish(sessionA);
  const before = world.revision;
  expect(await include(sessionB, npc)).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(before); expect(document('entity', npc).effects[0].clockCampaignId).toBe(campaignA);
  const trigger = { encounterId: encounterB, entityId: heroB, phase: 'start', ruling: 'Next start of the new party member turn' };
  expect((await authority.execute(command({ operation: 'session.include', sessionId: sessionB,
    payload: { members: [reference('entity', npc)], handoffs: [{ entityId: npc, effectId, trigger }] } }))).ok).toBe(true);
  expect((await authority.execute(command({ operation: 'campaign.advance-clock', sessionId: sessionB, payload: { seconds: 30 } }))).ok).toBe(true);
  expect(document('entity', npc).effects[0]).toMatchObject({ clockCampaignId: campaignB, remainingSeconds: 60, turnTrigger: trigger });
  expect(world.history(reference('entity', npc)).at(-1)!.afterState).toContain(trigger.ruling);
  finish(sessionB);
  expect((await authority.execute(command({ operation: 'canonical.update', payload: { kind: 'campaign', recordId: campaignA,
    document: { ...document('campaign', campaignA), party: [npc] } } }))).ok).toBe(true);
  const newSession = id();
  const startNew = create(newSession, campaignA);
  expect(startNew.operation).toBe('session.create');
  expect((await authority.execute({ ...startNew, payload: { ...(startNew as Extract<WorldCommand, { operation: 'session.create' }>).payload,
    handoffs: [{ entityId: npc, effectId, retainContext: true, trigger: { ...trigger, ruling: 'Keep the original trigger until explicitly resolved' } }] } })).ok).toBe(true);
  expect(document('entity', npc).effects[0]).toMatchObject({ remainingSeconds: 60, clockCampaignId: campaignA,
    turnTrigger: { encounterId: encounterB, entityId: heroB } });
});

it('keeps location facts canonical while allowing multiple templates for the same location', async () => {
  await start(); expect((await include(sessionA, location, 'location')).ok).toBe(true);
  const templates = [id(), id()];
  const cmd = command({ operation: 'session.include', sessionId: sessionA, payload: { members: [reference('location', location)] } },
    templates.map(recordId => reference('area-template', recordId)));
  world.execute(cmd, () => ({ changes: templates.map(recordId => ({ reference: reference('area-template', recordId),
    value: { documentVersion: 1, json: JSON.stringify({ schema: 'area-template.v1', name: 'Layout', locationId: location }) }, links: [reference('location', location)] })) }));
  const layouts = templates.map(recordId => world.get(reference('area-template', recordId)));
  const payload = { kind: 'location', recordId: location, document: { ...document('location', location), lore: 'Destroyed' } };
  expect(await authority.execute(command({ operation: 'canonical.update', payload }))).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect((await authority.execute(command({ operation: 'canonical.update', sessionId: sessionA, payload }))).ok).toBe(true);
  expect(world.project(r => inspectCanonical(r, reference('location', location))).value.record!.json).toContain('Destroyed');
  expect(templates.map(recordId => world.get(reference('area-template', recordId)))).toEqual(layouts);
});

it('reconstructs B05 reservation and clock state through B07 checkpoints without changing live ownership', async () => {
  await start(); expect((await include(sessionA, npc)).ok).toBe(true);
  const active = world.checkpoint();
  expect(world.schemaVersion).toBe(6);
  expect((await authority.execute(command({ operation: 'campaign.advance-clock', sessionId: sessionA, payload: { seconds: 11 } }))).ok).toBe(true);
  finish(sessionA);
  const historical = world.historicalState(active.revision);
  expect(historical).toEqual(active);
  const savedSession = historical.records.find(r => r.record.kind === 'session' && r.record.recordId === sessionA)!;
  const savedEntity = historical.records.find(r => r.record.kind === 'entity' && r.record.recordId === npc)!;
  expect(JSON.parse(savedSession.record.json)).toMatchObject({ status: 'in-progress', members: expect.arrayContaining([reference('entity', npc)]) });
  expect(JSON.parse(savedEntity.record.json).effects[0].remainingSeconds).toBe(60);
  expect(document('entity', npc).effects[0].remainingSeconds).toBe(49);
  expect(world.project(r => inspectCanonical(r, reference('entity', npc))).value.readOnly).toBe(false);
  const worldId = world.worldInstanceId;
  world.close(); world = WorldRepository.open(join(root, 'world'), worldId);
  expect(world.historicalState(active.revision)).toEqual(active);
  expect(document('session', sessionA).status).toBe('complete');
});

it('rejects missing relationships, duplicate party IDs, invalid clocks and conflicting current placements', async () => {
  const missing = id();
  expect(await authority.execute(command({ operation: 'campaign.create', payload: { campaignId: missing,
    document: { schema: 'campaign.v1', name: 'Broken', party: [id()], elapsedSeconds: 0 } } }, [reference('campaign', missing)]))).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  await start(); expect((await include(sessionA, npc)).ok).toBe(true);
  const encounter = id(), placementA = id(), placementB = id();
  const cmd = command({ operation: 'session.include', sessionId: sessionA, payload: { members: [reference('entity', npc)] } },
    [reference('encounter', encounter), reference('placement', placementA), reference('placement', placementB)]);
  const encounterChange = { reference: reference('encounter', encounter), value: { documentVersion: 1,
    json: JSON.stringify({ schema: 'encounter.v1', name: 'Map', sessionId: sessionA }) }, links: [reference('session', sessionA)] };
  const placement = (recordId: string) => ({ reference: reference('placement', recordId), value: { documentVersion: 1,
    json: JSON.stringify({ schema: 'placement.v1', entityId: npc, encounterId: encounter, xFeet: 0, yFeet: 0, elevationFeet: 0, widthFeet: 5, heightFeet: 5 }) },
    links: [reference('entity', npc), reference('encounter', encounter)] });
  expect(() => world.execute(cmd, () => ({ changes: [encounterChange, placement(placementA), placement(placementB)] }))).toThrow(/current placement/);
  expect(world.get(reference('encounter', encounter))).toBeUndefined();
  world.execute(cmd, () => ({ changes: [encounterChange, placement(placementA)] }));
  expect(document('placement', placementA)).not.toHaveProperty('hp');
  const malformed = command({ operation: 'campaign.advance-clock', sessionId: sessionA, payload: { seconds: 1 } });
  expect(await authority.execute({ ...malformed, payload: { seconds: -1 } })).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
  expect(await authority.execute({ ...malformed, worldInstanceId: id() })).toMatchObject({ ok: false, error: { code: 'WORLD_MISMATCH' } });
});
