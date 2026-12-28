import { randomUUID as id } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository } from '@dnd/persistence';
import { CommandAuthority, rulesHandlers, sessionHandlers, sessionHistoryHandlers, inspectRules, spendingWarnings } from '@dnd/engine';
import { combatSchema, entityDocumentSchema, playerRequestSchema, worldCommandSchema,
  type Combat, type RecordReference, type WorldCommand } from '@dnd/contracts';

let root: string, world: WorldRepository, authority: CommandAuthority, rolls: number;
const hero = id(), zero = id(), other = id(), timer = id(), campaign = id(), campaignB = id();
const session = id(), sessionB = id(), encounter = id(), encounter2 = id(), placement = id(), finite = id(), unlimited = id();
const ref = (kind: RecordReference['kind'], recordId: string): RecordReference => ({ kind, recordId });
const doc = (kind: RecordReference['kind'], recordId: string) => JSON.parse(world.get(ref(kind, recordId))!.json);
const combat = (): Combat => doc('encounter', encounter).combat;
const person = (entityId = hero) => combat().participants.find(p => p.entityId === entityId)!;
const limits = { action: 1, bonus: 1, reaction: 1, movementFeet: 30 };
const entry = (entityId: string, total = 15, skipped = false) => ({ entityId, initiative: { source: 'manual' as const, total }, skipped, limits });
function seed(kind: RecordReference['kind'], recordId: string, value: unknown, links: RecordReference[] = []) {
  world.write({ kind, recordId, version: 0, documentVersion: 1, json: JSON.stringify(value) }, links);
}
function command(operation: WorldCommand['operation'], payload: unknown,
  extra: Record<string, unknown> = {}): WorldCommand {
  const kinds = ['session', 'campaign', 'entity', 'encounter', 'placement'] as const;
  return worldCommandSchema.parse({ protocolVersion: 1, requestId: id(), commandId: id(), worldInstanceId: world.worldInstanceId,
    actorWindowRole: 'storyteller', operation, sessionId: session,
    expectedRecordVersions: kinds.flatMap(kind => world.list(kind).map(r => ({ kind, recordId: r.recordId, version: r.version }))),
    payload, ...extra });
}
const run = (operation: WorldCommand['operation'], payload: unknown, extra?: Record<string, unknown>) => authority.execute(command(operation, payload, extra));
const configure = (entries = [entry(hero), entry(zero)], order = entries.map(e => e.entityId)) => run('combat.configure', { encounterId: encounter, entries, order });
const next = () => run('combat.next', { encounterId: encounter });
const spend = (extra: Record<string, unknown> = {}) => run('rules.spend', { entityId: hero, resources: [], ...extra });
async function start() { expect(await configure()).toMatchObject({ ok: true }); expect(await run('combat.start', { encounterId: encounter })).toMatchObject({ ok: true }); }
function install() {
  authority = new CommandAuthority(world, { ...rulesHandlers(() => { rolls++; return 12; }),
    ...sessionHandlers({ authorize: () => true, now: () => '2026-12-28T00:00:00Z' }),
    ...sessionHistoryHandlers(() => '2026-12-28T01:00:00Z') });
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-rules-')); world = WorldRepository.open(join(root, 'world'), id(), true); rolls = 0;
  const entity = (name: string, hp = 20) => ({ schema: 'entity.v1', name, hp, maxHp: 20, inventory: [], effects: [],
    resources: [{ id: finite, name: 'Pool', mode: 'finite', limit: 1, spent: 0, excess: 0 }, { id: unlimited, name: 'At will', mode: 'unlimited' }] });
  seed('entity', hero, entity('Hero')); seed('entity', zero, entity('Zero', 0)); seed('entity', other, entity('Other'));
  seed('campaign', campaign, { schema: 'campaign.v1', name: 'A', party: [hero, zero], elapsedSeconds: 0 }, [ref('entity', hero), ref('entity', zero)]);
  seed('campaign', campaignB, { schema: 'campaign.v1', name: 'B', party: [other], elapsedSeconds: 900 }, [ref('entity', other)]);
  for (const [sessionId, campaignId, party] of [[session, campaign, [hero, zero]], [sessionB, campaignB, [other]]] as const) {
    seed('session', sessionId, { schema: 'session.v1', campaignId, status: 'in-progress', title: 'Session', startedAt: '2026-12-28T00:00:00Z',
      party, members: party.map(recordId => ref('entity', recordId)), summary: '', tags: [], linkedRecords: [] }, [ref('campaign', campaignId), ...party.map(recordId => ref('entity', recordId))]);
  }
  for (const encounterId of [encounter, encounter2]) seed('encounter', encounterId,
    { schema: 'encounter.v1', name: 'Area', sessionId: session }, [ref('session', session)]);
  seed('placement', placement, { schema: 'placement.v1', entityId: zero, encounterId: encounter,
    xFeet: 0.1, yFeet: 0, elevationFeet: 0, widthFeet: 5, heightFeet: 5 }, [ref('entity', zero), ref('encounter', encounter)]);
  seed('entity', timer, { ...entity('Shared timer'), effects: [
    { id: id(), name: 'Seconds', remainingSeconds: 7, clockCampaignId: campaign },
    { id: id(), name: 'Turn relative', remainingSeconds: 7, clockCampaignId: campaign,
      turnTrigger: { encounterId: encounter, entityId: hero, phase: 'end', ruling: 'Keep context' } },
  ] }, [ref('campaign', campaign), ref('encounter', encounter), ref('entity', hero)]);
  install();
});
afterEach(() => { world?.close(); if (root) rmSync(root, { recursive: true, force: true }); });

it('records app/manual initiative and explicit tie order, without changing zero-HP tokens', async () => {
  const cmd = command('combat.configure', { encounterId: encounter, entries: [
    { ...entry(hero), initiative: { source: 'roll', modifier: 3 } }, entry(zero, 15),
  ], order: [zero, hero] });
  expect((await authority.execute(cmd)).ok).toBe(true);
  expect(person().initiative).toEqual({ source: 'app', natural: 12, modifier: 3, total: 15 });
  expect((await run('combat.start', { encounterId: encounter })).ok).toBe(true);
  expect(combat()).toMatchObject({ round: 1, turn: 1, currentEntityId: zero });
  expect(doc('entity', zero).hp).toBe(0); expect(world.get(ref('placement', placement))).toBeDefined();
  expect((await authority.execute({ ...cmd, requestId: id() })).ok).toBe(true); expect(rolls).toBe(1);
});

it('rejects duplicate creatures, ambiguous or incomplete orders and nonmembers atomically', async () => {
  const revision = world.revision;
  for (const [entries, order] of [
    [[entry(hero), entry(hero)], [hero, hero]], [[entry(hero), entry(zero)], [hero]],
    [[entry(hero)], [zero]], [[entry(other)], [other]],
  ] as const) expect((await run('combat.configure', { encounterId: encounter, entries, order })).ok).toBe(false);
  expect(world.revision).toBe(revision); expect(doc('encounter', encounter).combat).toBeUndefined();
});

it('advances time only on an explicit round boundary and ticks only this campaign’s seconds', async () => {
  await start();
  expect((await next()).ok).toBe(true);
  expect(combat()).toMatchObject({ round: 1, turn: 2, currentEntityId: zero });
  expect(doc('campaign', campaign).elapsedSeconds).toBe(0);
  expect((await next()).ok).toBe(true);
  expect(combat()).toMatchObject({ round: 2, turn: 3, currentEntityId: hero });
  expect(doc('campaign', campaign).elapsedSeconds).toBe(6); expect(doc('campaign', campaignB).elapsedSeconds).toBe(900);
  expect(doc('entity', timer).effects.map((e: { remainingSeconds: number }) => e.remainingSeconds)).toEqual([1, 7]);
  await next(); await next(); expect(doc('entity', timer).effects[0].remainingSeconds).toBe(0);
});

it('retains acted turns through reordering and removes/skips entries only by storyteller choice', async () => {
  await start(); await next();
  expect((await configure([entry(zero), entry(hero)], [zero, hero])).ok).toBe(true);
  await next(); expect(combat()).toMatchObject({ round: 2, currentEntityId: zero });
  expect((await configure([entry(hero, 99)])).ok).toBe(true);
  expect(combat().currentEntityId).toBe(zero); // Current turn is ended only by Next.
  await next(); expect(combat().currentEntityId).toBe(hero);
  expect(person(zero).included).toBe(false); expect(doc('entity', zero).hp).toBe(0);
  expect(world.get(ref('placement', placement))).toBeDefined();
});

it('keeps spent allowances through exclusion and reinclusion and never silently refreshes an edit', async () => {
  await start(); expect((await spend({ encounterId: encounter, action: 1 })).ok).toBe(true);
  await configure([entry(zero)]); await configure();
  expect(person().action.spent).toBe(1);
  const revised = { ...entry(hero), limits: { ...limits, action: 2 } };
  expect((await run('combat.configure', { encounterId: encounter, entries: [revised, entry(zero)], order: [hero, zero] })).ok).toBe(false);
  expect(person().action).toEqual({ limit: 1, spent: 1, excess: 0 });
});

it('warns and permits action/resource/movement overspend with separate excess and exact fractional cost', async () => {
  await start();
  const payload = { entityId: hero, encounterId: encounter, action: 3, bonus: 2, reaction: 2,
    movement: { distanceFeet: 0.1, costFeet: 30.1, mode: 'around-cost' as const }, resources: [{ resourceId: finite, amount: 3 }, { resourceId: unlimited, amount: 999 }] };
  expect(spendingWarnings(doc('entity', hero), person(), hero, payload)).toHaveLength(5);
  expect((await run('rules.spend', payload)).ok).toBe(true);
  expect(person().action).toEqual({ limit: 1, spent: 1, excess: 2 });
  expect(person().movement.spent).toBe(30); expect(person().movement.excess).toBeCloseTo(0.1);
  expect(doc('entity', hero).resources[0]).toMatchObject({ limit: 1, spent: 1, excess: 2 });
  expect(doc('entity', hero).resources[1]).toEqual({ id: unlimited, name: 'At will', mode: 'unlimited' });
  expect(doc('placement', placement).xFeet).toBe(0.1); // Budget fixtures never invent a path.
});

it('resets the entering creature’s turn allowances and reaction, preserving finite resources', async () => {
  await start(); await spend({ encounterId: encounter, action: 2, reaction: 2, resources: [{ resourceId: finite, amount: 3 }] });
  await next();
  expect(person().action.excess).toBe(1); expect(person().reaction.excess).toBe(1);
  const payload = { entityId: hero, encounterId: encounter, action: 1, resources: [] };
  expect(spendingWarnings(doc('entity', hero), person(), zero, payload)).toContain('action used outside own turn');
  expect((await run('rules.spend', payload)).ok).toBe(true);
  await next(); expect(person().action.spent).toBe(0); expect(person().reaction.excess).toBe(0);
  expect(doc('entity', hero).resources[0].excess).toBe(2);
});

it('requires explicit stopping or an eligible participant when every entry is skipped', async () => {
  expect((await configure([entry(hero, 1, true), entry(zero, 1, true)])).ok).toBe(true);
  expect((await run('combat.start', { encounterId: encounter })).ok).toBe(false);
  await configure(); await run('combat.start', { encounterId: encounter });
  await configure([entry(hero, 1, true), entry(zero, 1, true)]);
  const revision = world.revision; expect((await next()).ok).toBe(false); expect(world.revision).toBe(revision);
  expect((await run('combat.stop', { encounterId: encounter })).ok).toBe(true);
  expect(doc('campaign', campaign).elapsedSeconds).toBe(0);
});

it('prevents a second running area, blocks manual time during combat and preserves ended state', async () => {
  await start();
  expect((await run('combat.configure', { encounterId: encounter2, entries: [entry(hero)], order: [hero] })).ok).toBe(true);
  expect((await run('combat.start', { encounterId: encounter2 })).ok).toBe(false);
  expect((await run('campaign.advance-clock', { seconds: 60 })).ok).toBe(false);
  expect((await run('combat.stop', { encounterId: encounter })).ok).toBe(true);
  expect((await run('campaign.advance-clock', { seconds: 60 })).ok).toBe(true);
  expect((await run('combat.start', { encounterId: encounter })).ok).toBe(false);
  expect((await configure()).ok).toBe(false);
  expect((await run('combat.start', { encounterId: encounter2 })).ok).toBe(true);
});

it('persists budgets and exact recorded rolls across restart, idempotency, undo and redo', async () => {
  await start();
  const cmd = command('rules.spend', { entityId: hero, encounterId: encounter, action: 3, resources: [{ resourceId: finite, amount: 3 }] });
  expect((await authority.execute(cmd)).ok).toBe(true);
  const worldId = world.worldInstanceId; world.checkpoint(); const revision = world.revision;
  world.close(); world = WorldRepository.open(join(root, 'world'), worldId); install();
  expect((await authority.execute({ ...cmd, requestId: id() })).ok).toBe(true); expect(world.revision).toBe(revision);
  expect(person().action.excess).toBe(2);
  expect((await run('session.undo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(person().action.spent).toBe(0); expect(doc('entity', hero).resources[0].spent).toBe(0);
  expect((await run('session.redo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(person().action.excess).toBe(2); expect(doc('entity', hero).resources[0].excess).toBe(2);
});

it('undoes/ redoes a round and linked timer changes as one action without extra time', async () => {
  await start(); await next();
  const cmd = command('combat.next', { encounterId: encounter }); expect((await authority.execute(cmd)).ok).toBe(true);
  expect((await run('session.undo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(combat().round).toBe(1); expect(doc('campaign', campaign).elapsedSeconds).toBe(0);
  expect(doc('entity', timer).effects[0].remainingSeconds).toBe(7);
  expect((await run('session.redo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(combat().round).toBe(2); expect(doc('campaign', campaign).elapsedSeconds).toBe(6);
});

it('groups resource spending with linked target consequences in durable B06 phases', async () => {
  await start(); const groupId = id();
  expect((await run('rules.spend', { entityId: hero, encounterId: encounter, action: 1, resources: [{ resourceId: finite, amount: 1 }] },
    { action: { groupId, final: false } })).ok).toBe(true);
  expect((await next()).ok).toBe(false);
  expect((await run('entity.interact', { entityId: zero, hp: 5, handoffs: [] }, { action: { groupId, final: true } })).ok).toBe(true);
  expect((await run('session.undo', { groupId })).ok).toBe(true);
  expect(person().action.spent).toBe(0); expect(doc('entity', hero).resources[0].spent).toBe(0); expect(doc('entity', zero).hp).toBe(0);
  expect((await run('session.redo', { groupId })).ok).toBe(true); expect(doc('entity', zero).hp).toBe(5);
});

it('rejects missing/stale dependencies, foreign contexts and unknown resources without partial spending', async () => {
  await start();
  const cmd = command('rules.spend', { entityId: hero, encounterId: encounter, action: 1, resources: [{ resourceId: finite, amount: 1 }] });
  expect((await authority.execute({ ...cmd, expectedRecordVersions: cmd.expectedRecordVersions.filter(r => r.kind !== 'entity') })).ok).toBe(false);
  expect((await spend({ resources: [{ resourceId: id(), amount: 1 }], encounterId: encounter, action: 1 })).ok).toBe(false);
  expect((await spend({ resources: [{ resourceId: finite, amount: 1 }, { resourceId: finite, amount: 1 }] })).ok).toBe(false);
  expect((await run('combat.next', { encounterId: encounter }, { sessionId: sessionB })).ok).toBe(false);
  expect((await spend({ entityId: other, encounterId: encounter, action: 1 })).ok).toBe(false);
  await spend({ encounterId: encounter, bonus: 1 });
  expect(await authority.execute(cmd)).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
  expect(person().action.spent).toBe(0); expect(doc('entity', hero).resources[0].spent).toBe(0);
});

it('requires dependencies for every timed entity at a round boundary', async () => {
  await start(); await next(); const cmd = command('combat.next', { encounterId: encounter });
  const revision = world.revision;
  expect((await authority.execute({ ...cmd, expectedRecordVersions: cmd.expectedRecordVersions.filter(r => r.recordId !== timer) })).ok).toBe(false);
  expect(world.revision).toBe(revision); expect(combat().round).toBe(1);
});

it('allows explicit resource correction outside combat, preserved across encounters, with a recorded ruling', async () => {
  expect((await spend({ resources: [{ resourceId: finite, amount: 3 }] })).ok).toBe(true);
  expect((await run('rules.resources', { entityId: hero, resources: [{ id: finite, name: 'Pool', mode: 'finite', limit: 4, spent: 0, excess: 0 }], ruling: 'Storyteller restores the pool' })).ok).toBe(true);
  await start(); expect(doc('entity', hero).resources[0].limit).toBe(4);
  await run('combat.stop', { encounterId: encounter });
  await run('combat.configure', { encounterId: encounter2, entries: [entry(hero)], order: [hero] });
  expect(doc('entity', hero).resources[0].limit).toBe(4);
  const projection = await authority.query(reader => inspectRules(reader, session, encounter2));
  expect(projection.value.entities.find(e => e.entityId === hero)?.resources?.[0]).toMatchObject({ limit: 4 });
  expect(projection.value.elapsedSeconds).toBe(0);
});

it('freezes completed encounter state and rejects player/foreign-world mutation', async () => {
  await start(); const cmd = command('combat.next', { encounterId: encounter });
  expect(playerRequestSchema.safeParse(cmd).success).toBe(false);
  expect(await authority.execute({ ...cmd, worldInstanceId: id() })).toMatchObject({ ok: false, error: { code: 'WORLD_MISMATCH' } });
  expect((await run('session.complete', {})).ok).toBe(true);
  expect((await next()).ok).toBe(false); expect((await spend({ resources: [{ resourceId: finite, amount: 1 }] })).ok).toBe(false);
});

it('rejects malformed numeric counters, invalid roll provenance and traversal without a ruling', async () => {
  const cmd = command('rules.spend', { entityId: hero, encounterId: encounter, action: 1, resources: [] });
  for (const action of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(worldCommandSchema.safeParse({ ...cmd, payload: { ...cmd.payload, action } }).success).toBe(false);
  expect(worldCommandSchema.safeParse({ ...cmd, payload: { entityId: hero, encounterId: encounter, resources: [], movement: { distanceFeet: 1, costFeet: 1, mode: 'through' } } }).success).toBe(false);
  await start();
  const malformed = structuredClone(combat()); malformed.participants[0]!.action.spent = 2;
  expect(combatSchema.safeParse(malformed).success).toBe(false);
  expect(entityDocumentSchema.safeParse({ ...doc('entity', hero), resources: [{ id: finite, name: 'Pool', mode: 'finite', limit: 1, spent: 0, excess: 1 }] }).success).toBe(false);
});

it('replays recorded initiative through undo/redo without invoking the dice source again', async () => {
  const cmd = command('combat.configure', { encounterId: encounter,
    entries: [{ ...entry(hero), initiative: { source: 'roll', modifier: -2 } }], order: [hero] });
  expect((await authority.execute(cmd)).ok).toBe(true); expect(rolls).toBe(1);
  expect((await run('session.undo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(doc('encounter', encounter).combat).toBeUndefined();
  expect((await run('session.redo', { groupId: cmd.commandId })).ok).toBe(true);
  expect(person().initiative).toEqual({ source: 'app', natural: 12, modifier: -2, total: 10 }); expect(rolls).toBe(1);
});

it('admits a new mid-round member in explicit order without giving an already-acted creature another turn', async () => {
  await start();
  expect((await run('session.include', { members: [ref('entity', timer)] })).ok).toBe(true);
  expect((await configure([entry(timer), entry(hero), entry(zero)])).ok).toBe(true);
  await next(); expect(combat().currentEntityId).toBe(timer);
  await next(); expect(combat()).toMatchObject({ currentEntityId: zero, round: 1 });
  await next(); expect(combat()).toMatchObject({ currentEntityId: timer, round: 2 });
});

it('rejects invalid dice and arithmetic overflow as domain errors with no committed mutation', async () => {
  const badDice = new CommandAuthority(world, rulesHandlers(() => 21));
  expect(await badDice.execute(command('combat.configure', { encounterId: encounter,
    entries: [{ ...entry(hero), initiative: { source: 'roll', modifier: 0 } }], order: [hero] }))).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(0);
  const max = Number.MAX_SAFE_INTEGER;
  expect((await run('rules.resources', { entityId: hero, resources: [{ id: finite, name: 'Pool', mode: 'finite', limit: 1, spent: 1, excess: max }], ruling: 'Extreme correction fixture' })).ok).toBe(true);
  const revision = world.revision;
  expect(await spend({ resources: [{ resourceId: finite, amount: 1 }] })).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(revision); expect(doc('entity', hero).resources[0].excess).toBe(max);
});

it('blocks round undo after a newer external timer edit instead of overwriting shared state', async () => {
  await start(); await next(); const cmd = command('combat.next', { encounterId: encounter });
  expect((await authority.execute(cmd)).ok).toBe(true);
  const updated = { ...doc('entity', timer), name: 'New world-manager edit' };
  expect((await run('canonical.update', { kind: 'entity', recordId: timer, document: updated }, { sessionId: undefined })).ok).toBe(true);
  const revision = world.revision;
  expect(await run('session.undo', { groupId: cmd.commandId })).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect(world.revision).toBe(revision); expect(combat().round).toBe(2);
  expect(doc('entity', timer).name).toBe('New world-manager edit'); expect(doc('campaign', campaign).elapsedSeconds).toBe(6);
});
