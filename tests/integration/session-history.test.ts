import { randomUUID as id } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository, SESSION_UNDO_LIMIT } from '@dnd/persistence';
import { CommandAuthority, sessionHandlers, sessionHistoryHandlers } from '@dnd/engine';
import { worldCommandSchema, type RecordReference, type CommandHandler } from '@dnd/contracts';

let root: string, world: WorldRepository, authority: CommandAuthority;
const hero = id(), campaign = id(), session = id();
const ref = (kind: RecordReference['kind'], recordId: string): RecordReference => ({ kind, recordId });
const heroRef = ref('entity', hero), campaignRef = ref('campaign', campaign), sessionRef = ref('session', session);
const doc = (reference: RecordReference) => JSON.parse(world.get(reference)!.json);
function command(input: Record<string, unknown>, absent: RecordReference[] = []) {
  return worldCommandSchema.parse({ protocolVersion: 1, actorWindowRole: 'storyteller', requestId: id(), commandId: id(),
    worldInstanceId: world.worldInstanceId, expectedRecordVersions: [...['entity', 'campaign', 'session', 'definition', 'location'].flatMap(kind =>
      world.list(kind as RecordReference['kind']).map(r => ({ kind: r.kind, recordId: r.recordId, version: r.version }))),
    ...absent.map(r => ({ ...r, version: null }))], ...input });
}
const interact = (hp: number, action?: { groupId: string; final: boolean }) => command({ operation: 'entity.interact', sessionId: session,
  payload: { entityId: hero, hp, handoffs: [] }, ...(action ? { action } : {}) });
const reverse = (operation: 'session.undo' | 'session.redo', groupId: string) => authority.execute(command({ operation, sessionId: session, payload: { groupId } }));
const complete = () => authority.execute(command({ operation: 'session.complete', sessionId: session, payload: {} }));
function install() {
  authority = new CommandAuthority(world, { ...sessionHandlers({ authorize: () => true, now: () => '2026-12-26T00:00:00Z' }),
    ...sessionHistoryHandlers(() => '2026-12-26T01:00:00Z') });
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'dnd-history-')); world = WorldRepository.open(join(root, 'world'), id(), true);
  world.write({ ...heroRef, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'entity.v1', name: 'Hero', hp: 20, maxHp: 20, inventory: [], effects: [] }) });
  world.write({ ...campaignRef, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'campaign.v1', name: 'Campaign', party: [hero], elapsedSeconds: 0 }) }, [heroRef]);
  install(); expect((await authority.execute(command({ operation: 'session.create', payload: { sessionId: session, campaignId: campaign } }, [sessionRef]))).ok).toBe(true);
});
afterEach(() => { world?.close(); if (root) rmSync(root, { recursive: true, force: true }); });

it('reverses linked target and recorded-outcome changes and reapplies them with fresh versions', async () => {
  // A trusted rules handler models resource/target consequences in one atomic action.
  const cmd = interact(7);
  const handler: CommandHandler = reader => ({ changes: [heroRef, campaignRef].map(reference => ({ reference,
    value: { documentVersion: 1, json: JSON.stringify(reference.kind === 'entity' ? { ...doc(reference), hp: 7 } : { ...doc(reference), name: 'Recorded roll 17' }) },
    links: reader.linksFrom(reference), assets: reader.assetsFor(reference) })) });
  expect(world.execute(cmd, handler).response.ok).toBe(true);
  const revision = world.revision;
  expect((await reverse('session.undo', cmd.commandId)).ok).toBe(true);
  expect(doc(heroRef).hp).toBe(20); expect(doc(campaignRef).name).toBe('Campaign');
  expect((await reverse('session.redo', cmd.commandId)).ok).toBe(true);
  expect(doc(heroRef).hp).toBe(7); expect(doc(campaignRef).name).toBe('Recorded roll 17');
  expect(world.history(heroRef)).toHaveLength(4); expect(world.revision).toBe(revision + 2);
  expect(world.get(heroRef)!.version).toBe(3);
});

it('groups acknowledged phases, rejects interleaving and seals only after final phase', async () => {
  const groupId = id();
  expect((await authority.execute(interact(15, { groupId, final: false }))).ok).toBe(true);
  expect(await complete()).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED' } });
  expect((await authority.execute(interact(11))).ok).toBe(false);
  expect((await reverse('session.undo', groupId)).ok).toBe(false);
  expect((await authority.execute(interact(9, { groupId, final: true }))).ok).toBe(true);
  expect(world.sessionHistory(session).groups[0]!.revisions).toHaveLength(2);
  expect((await reverse('session.undo', groupId)).ok).toBe(true); expect(doc(heroRef).hp).toBe(20);
  expect((await reverse('session.redo', groupId)).ok).toBe(true); expect(doc(heroRef).hp).toBe(9);
  expect((await authority.execute(interact(1, { groupId, final: true }))).ok).toBe(false);
});

it('maintains a durable cursor across multiple undos/redos and invalidates abandoned futures', async () => {
  const first = interact(15), second = interact(10);
  expect((await authority.execute(first)).ok).toBe(true);
  // Refresh expectations after the first commit.
  const next = { ...interact(10), commandId: second.commandId };
  expect((await authority.execute(next)).ok).toBe(true);
  expect((await reverse('session.undo', first.commandId)).ok).toBe(false);
  expect((await reverse('session.undo', next.commandId)).ok).toBe(true);
  expect((await reverse('session.undo', first.commandId)).ok).toBe(true);
  const worldId = world.worldInstanceId; world.checkpoint(); world.close(); world = WorldRepository.open(join(root, 'world'), worldId); install();
  expect(world.sessionHistory(session).redoGroupId).toBe(first.commandId);
  expect((await reverse('session.redo', first.commandId)).ok).toBe(true);
  expect((await authority.execute(interact(13))).ok).toBe(true);
  expect((await reverse('session.redo', next.commandId)).ok).toBe(false);
  expect(world.sessionHistory(session).groups.find(g => g.groupId === next.commandId)!.state).toBe('invalidated');
});

it('blocks undo and redo after external dependency changes, including identical-value ABA writes', async () => {
  const action = interact(3); expect((await authority.execute(action)).ok).toBe(true);
  expect((await reverse('session.undo', action.commandId)).ok).toBe(true);
  // Campaign dependency can change from World Manager while this session remains open.
  const before = doc(campaignRef);
  expect((await authority.execute(command({ operation: 'canonical.update', payload: { kind: 'campaign', recordId: campaign, document: before } }))).ok).toBe(true);
  const revision = world.revision;
  expect(await reverse('session.redo', action.commandId)).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED', message: expect.stringContaining('corrective action') } });
  expect(world.revision).toBe(revision); expect(doc(heroRef).hp).toBe(20);
  const next = interact(4); expect((await authority.execute(next)).ok).toBe(true);
  expect((await authority.execute(command({ operation: 'canonical.update', payload: { kind: 'campaign', recordId: campaign, document: before } }))).ok).toBe(true);
  expect((await reverse('session.undo', next.commandId)).ok).toBe(false);
});

it('completion seals history and every field, releases reservations, retries durably and preserves checkpoint prefixes', async () => {
  const action = interact(6); expect((await authority.execute(action)).ok).toBe(true);
  const before = world.revision; world.checkpoint();
  const cmd = command({ operation: 'session.complete', sessionId: session, payload: {} });
  expect((await authority.execute(cmd)).ok).toBe(true);
  const frozen = world.get(sessionRef), revision = world.revision;
  expect(world.sessionHistory(session)).toMatchObject({ sealedAt: revision, undoGroupId: null, redoGroupId: null });
  expect((await reverse('session.undo', action.commandId)).ok).toBe(false);
  expect((await complete()).ok).toBe(false);
  expect((await authority.execute(interact(0))).ok).toBe(false);
  expect(world.historicalState(before).records.find(r => r.record.kind === 'session')!.record.json).toContain('in-progress');
  expect(world.historicalState(revision).records.find(r => r.record.kind === 'session')!.record.json).toContain('complete');
  const worldId = world.worldInstanceId; world.close(); world = WorldRepository.open(join(root, 'world'), worldId); install();
  expect((await authority.execute({ ...cmd, requestId: id() })).ok).toBe(true);
  expect(world.revision).toBe(revision); expect(world.get(sessionRef)).toEqual(frozen); expect(doc(heroRef).hp).toBe(6);
  expect((await authority.execute(command({ operation: 'canonical.update', payload: { kind: 'entity', recordId: hero, document: { ...doc(heroRef), hp: 8 } } }))).ok).toBe(true);
  expect(world.get(sessionRef)).toEqual(frozen);
});

it('keeps committed state and history atomic on failure and deduplicates reversal retries', async () => {
  const action = interact(5); expect((await authority.execute(action)).ok).toBe(true);
  const cmd = command({ operation: 'session.undo', sessionId: session, payload: { groupId: action.commandId } });
  const missing = { ...cmd, expectedRecordVersions: cmd.expectedRecordVersions.filter(e => e.kind !== 'entity') };
  const revision = world.revision;
  expect((await authority.execute(missing)).ok).toBe(false); expect(world.revision).toBe(revision);
  expect(world.sessionHistory(session).undoGroupId).toBe(action.commandId);
  expect((await authority.execute(cmd)).ok).toBe(true);
  expect((await authority.execute({ ...cmd, requestId: id() })).ok).toBe(true);
  expect(world.revision).toBe(revision + 1); expect(doc(heroRef).hp).toBe(20);
});

it('bounds reversal eligibility while retaining older immutable history', async () => {
  for (let i = 0; i <= SESSION_UNDO_LIMIT; i++) expect((await authority.execute(interact(i % 20))).ok).toBe(true);
  const history = world.sessionHistory(session);
  for (let i = history.groups.length - 1; i > 0; i--) expect((await reverse('session.undo', history.groups[i]!.groupId)).ok).toBe(true);
  expect(world.sessionHistory(session).undoGroupId).toBeNull();
  expect((await reverse('session.undo', history.groups[0]!.groupId)).ok).toBe(false);
  expect(world.sessionHistory(session).groups).toHaveLength(SESSION_UNDO_LIMIT + 1);
});

it('restores original asset references, links, and record creation/deletion through history', async () => {
  const definition = ref('definition', id()), source = join(root, 'asset'); writeFileSync(source, 'immutable original');
  const asset = world.importAsset(source), action = command({ operation: 'entity.interact', sessionId: session,
    payload: { entityId: hero, handoffs: [] } }, [definition]);
  world.execute(action, () => ({ changes: [{ reference: definition, value: { documentVersion: 1, json: '{"roll":17}' }, links: [heroRef], assets: [asset.hash] }] }));
  expect((await reverse('session.undo', action.commandId)).ok).toBe(true); expect(world.get(definition)).toBeUndefined();
  // Absent records must be included in expectations for recreation.
  const redo = command({ operation: 'session.redo', sessionId: session, payload: { groupId: action.commandId } }, [definition]);
  expect((await authority.execute(redo)).ok).toBe(true);
  expect(world.assetsFor(definition)).toEqual([asset.hash]); expect(world.linksFrom(definition)).toEqual([heroRef]);
  expect(world.referencedAssets()).toContainEqual(asset);
  const deletion = command({ operation: 'entity.interact', sessionId: session, payload: { entityId: hero, handoffs: [] } });
  expect(world.execute(deletion, () => ({ changes: [{ reference: definition, value: null }] })).response.ok).toBe(true);
  expect((await authority.execute(command({ operation: 'session.undo', sessionId: session, payload: { groupId: deletion.commandId } }, [definition]))).ok).toBe(true);
  expect(world.assetsFor(definition)).toEqual([asset.hash]);
  expect((await reverse('session.redo', deletion.commandId)).ok).toBe(true); expect(world.get(definition)).toBeUndefined();
});

it('reverses explicit campaign time and every linked timer without implicit clock advances', async () => {
  expect((await authority.execute(command({ operation: 'canonical.update', sessionId: session, payload: { kind: 'entity', recordId: hero,
    document: { ...doc(heroRef), effects: [{ id: id(), name: 'Timed effect', remainingSeconds: 60, clockCampaignId: campaign }] } } }))).ok).toBe(true);
  const advance = command({ operation: 'campaign.advance-clock', sessionId: session, payload: { seconds: 25 } });
  expect((await authority.execute(advance)).ok).toBe(true);
  expect(doc(campaignRef).elapsedSeconds).toBe(25); expect(doc(heroRef).effects[0].remainingSeconds).toBe(35);
  expect((await reverse('session.undo', advance.commandId)).ok).toBe(true);
  expect(doc(campaignRef).elapsedSeconds).toBe(0); expect(doc(heroRef).effects[0].remainingSeconds).toBe(60);
  expect((await reverse('session.redo', advance.commandId)).ok).toBe(true);
  expect(doc(campaignRef).elapsedSeconds).toBe(25); expect(doc(heroRef).effects[0].remainingSeconds).toBe(35);
});

it('keeps inclusion reservations as an undo boundary and allows later gameplay reversal', async () => {
  const location = ref('location', id());
  expect((await authority.execute(command({ operation: 'location.create', payload: { locationId: location.recordId,
    document: { schema: 'location.v1', name: 'Room', lore: '', tags: [] } } }, [location]))).ok).toBe(true);
  const inclusion = command({ operation: 'session.include', sessionId: session, payload: { members: [location] } });
  expect((await authority.execute(inclusion)).ok).toBe(true);
  expect(world.sessionHistory(session).undoGroupId).toBeNull();
  expect((await reverse('session.undo', inclusion.commandId)).ok).toBe(false);
  const action = interact(6); expect((await authority.execute(action)).ok).toBe(true);
  expect((await reverse('session.undo', action.commandId)).ok).toBe(true);
  expect(doc(sessionRef).members).toContainEqual(location);
});

it('rejects cross-session targets, closed group identity reuse and malformed phase requests', async () => {
  const groupId = id();
  expect((await authority.execute(interact(5, { groupId, final: true }))).ok).toBe(true);
  expect((await authority.execute({ ...interact(1), commandId: groupId })).ok).toBe(false);
  expect(worldCommandSchema.safeParse({ ...interact(1), operation: 'session.complete', payload: {}, action: { groupId: id(), final: true } }).success).toBe(false);
  expect((await authority.execute(command({ operation: 'session.undo', sessionId: id(), payload: { groupId } }))).ok).toBe(false);
  expect(doc(heroRef).hp).toBe(5);
});

it('refuses an overwrite of a later action from another session in the same campaign', async () => {
  const sharedCampaign = ref('campaign', id()), firstSession = id(), secondSession = id();
  expect((await authority.execute(command({ operation: 'campaign.create', payload: { campaignId: sharedCampaign.recordId,
    document: { schema: 'campaign.v1', name: 'Shared', party: [], elapsedSeconds: 0 } } }, [sharedCampaign]))).ok).toBe(true);
  for (const sessionId of [firstSession, secondSession]) expect((await authority.execute(command({ operation: 'session.create',
    payload: { sessionId, campaignId: sharedCampaign.recordId } }, [ref('session', sessionId)]))).ok).toBe(true);
  const first = command({ operation: 'canonical.update', sessionId: firstSession,
    payload: { kind: 'campaign', recordId: sharedCampaign.recordId, document: { ...doc(sharedCampaign), name: 'First session action' } } });
  expect((await authority.execute(first)).ok).toBe(true);
  expect((await authority.execute(command({ operation: 'canonical.update', sessionId: secondSession,
    payload: { kind: 'campaign', recordId: sharedCampaign.recordId, document: { ...doc(sharedCampaign), name: 'Newer external action' } } }))).ok).toBe(true);
  const revision = world.revision;
  expect(await authority.execute(command({ operation: 'session.undo', sessionId: firstSession, payload: { groupId: first.commandId } })))
    .toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED', message: expect.stringContaining('external change') } });
  expect(world.revision).toBe(revision); expect(doc(sharedCampaign).name).toBe('Newer external action');
  expect(world.sessionHistory(firstSession).undoGroupId).toBe(first.commandId);
});

it('blocks reversal when newer external records reference a record it would delete', async () => {
  const created = ref('definition', id()), dependent = ref('definition', id());
  const action = command({ operation: 'entity.interact', sessionId: session, payload: { entityId: hero, handoffs: [] } }, [created]);
  expect(world.execute(action, () => ({ changes: [{ reference: created, value: { documentVersion: 1, json: '{}' } }] })).response.ok).toBe(true);
  const external = command({ operation: 'canonical.update', payload: { kind: 'campaign', recordId: campaign, document: doc(campaignRef) } }, [dependent]);
  expect(world.execute(external, () => ({ changes: [{ reference: dependent, value: { documentVersion: 1, json: '{}' }, links: [created] }] })).response.ok).toBe(true);
  const revision = world.revision;
  expect(await reverse('session.undo', action.commandId)).toMatchObject({ ok: false, error: { code: 'DOMAIN_REJECTED', message: expect.stringContaining('dependent reference') } });
  expect(world.revision).toBe(revision); expect(world.get(created)).toBeDefined(); expect(world.linksFrom(dependent)).toEqual([created]);
});
