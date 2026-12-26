import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { sessionHandlers } from '@dnd/engine';
import { CatalogRepository, WorldRepository } from '@dnd/persistence';
import { workspaceActionSchema, tabStateSchema } from '@dnd/contracts';
import { WorkspaceHost } from '../../apps/desktop/main/workspace';
let root: string, catalog: CatalogRepository, host: WorkspaceHost;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'dnd-c05-')); catalog = CatalogRepository.open(join(root, 'app')); host = new WorkspaceHost(catalog); });
afterEach(() => { host.close(); catalog.close(); rmSync(root, { recursive: true, force: true }); });
function create() {
  const view = host.run({ operation: 'create-world', worldInstanceId: randomUUID(), folder: join(root, randomUUID()), name: 'World' });
  return view.active!.worldInstanceId;
}
function campaign(worldInstanceId: string) {
  const campaignId = randomUUID(), commandId = randomUUID();
  const action = { operation: 'create-campaign' as const, worldInstanceId, campaignId, commandId, name: 'Campaign', description: 'Description' };
  host.run(action); return { worldInstanceId, campaignId, action };
}
it('creates an empty campaign through the journal with SRD defaults and idempotent retry', () => {
  const { worldInstanceId, campaignId, action } = campaign(create());
  host.run(action);
  const world = catalog.openWorld(worldInstanceId);
  try { expect(world.revision).toBe(1); expect(JSON.parse(world.get({ kind: 'campaign', recordId: campaignId })!.json)).toMatchObject({ party: [], elapsedSeconds: 0, ruleset: 'SRD 5.2.1', description: 'Description' }); expect(world.list('session')).toHaveLength(0); } finally { world.close(); }
});
it('keeps per-world and per-campaign tabs separate and retains unavailable shortcuts', () => {
  const a = campaign(create()); const b = campaign(a.worldInstanceId);
  host.run({ operation: 'open-campaign', worldInstanceId: a.worldInstanceId, campaignId: a.campaignId });
  for (let i=0;i<2;i++) host.run({ operation: 'open-tab', worldInstanceId: a.worldInstanceId, campaignId: a.campaignId, tab: { type: 'tool', tool: 'Play' } });
  const reference = { kind: 'entity' as const, recordId: randomUUID() };
  for (let i=0;i<2;i++) host.run({ operation: 'open-tab', worldInstanceId: a.worldInstanceId, campaignId: a.campaignId, tab: { type: 'record', reference } });
  let view = host.run({ operation: 'load' });
  expect(view.layout.tabs).toHaveLength(3); expect(view.records[0]).toMatchObject({ available: false });
  host.run({ operation: 'open-campaign', worldInstanceId: b.worldInstanceId, campaignId: b.campaignId });
  expect(host.run({ operation: 'load' }).layout.tabs).toHaveLength(1);
  host.run({ operation: 'open-campaign', worldInstanceId: a.worldInstanceId, campaignId: a.campaignId });
  host.close(); host = new WorkspaceHost(catalog);
  view = host.run({ operation: 'load' }); expect(view.layout.focus).toBe(`entity:${reference.recordId}`);
  view = host.run({ operation: 'close-tab', worldInstanceId: a.worldInstanceId, campaignId: a.campaignId, key: view.layout.focus });
  expect(view.layout.focus).toBe('Play');
  const world = catalog.openWorld(a.worldInstanceId); try { expect(world.revision).toBe(2); expect(world.list('session')).toHaveLength(0); } finally { world.close(); }
});
it('falls back on missing paths, validates Locate identity, and removes recents without deleting files', () => {
  const worldInstanceId = create(); const entry = catalog.listWorlds()[0]!;
  const moved = join(root, 'moved'); renameSync(entry.folder, moved);
  expect(host.run({ operation: 'load' })).toMatchObject({ active: null, worlds: [{ available: false }] });
  const otherId = create(); const other = catalog.listWorlds().find(w => w.worldInstanceId === otherId)!;
  expect(() => host.run({ operation: 'locate', worldInstanceId, folder: other.folder })).toThrow(/another world/);
  expect(host.run({ operation: 'locate', worldInstanceId, folder: moved }).active?.worldInstanceId).toBe(worldInstanceId);
  host.run({ operation: 'remove-recent', worldInstanceId }); expect(existsSync(join(moved, 'world.sqlite'))).toBe(true);
  expect(host.run({ operation: 'open-folder', folder: moved }).active?.worldInstanceId).toBe(worldInstanceId);
});
it('rejects nonempty destinations and stale campaign tab requests without losing current focus', () => {
  const a = campaign(create());
  const entry = catalog.listWorlds()[0]!;
  expect(() => host.run({ operation: 'create-world', worldInstanceId: randomUUID(), name: 'Overwrite', folder: entry.folder })).toThrow(/empty folder/);
  expect(() => host.run({ operation: 'open-tab', worldInstanceId: a.worldInstanceId, campaignId: randomUUID(), tab: { type: 'home' } })).toThrow(/another campaign/);
  expect(host.run({ operation: 'load' }).active?.campaignId).toBe(a.campaignId);
});
it('strictly rejects forged actions, duplicate tabs, and invalid focus', () => {
  expect(workspaceActionSchema.safeParse({ operation: 'load', extra: true }).success).toBe(false);
  expect(tabStateSchema.safeParse({ tabs: [{ type: 'home' }, { type: 'home' }], focus: 'home' }).success).toBe(false);
  expect(tabStateSchema.safeParse({ tabs: [{ type: 'home' }], focus: 'Play' }).success).toBe(false);
});

it('navigation preserves a reserved party, independent clocks, session fields and checkpoints exactly', () => {
  const folder = join(root, 'seeded'), worldInstanceId = randomUUID(), campaignId = randomUUID(), entityId = randomUUID(), sessionId = randomUUID();
  const world = WorldRepository.open(folder, worldInstanceId, true);
  world.write({ kind: 'entity', recordId: entityId, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'entity.v1', name: 'Hero', hp: 12, maxHp: 20, inventory: [], effects: [] }) });
  world.write({ kind: 'campaign', recordId: campaignId, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'campaign.v1', name: 'Seeded', party: [entityId], elapsedSeconds: 123 }) }, [{ kind: 'entity', recordId: entityId }]);
  const handler = sessionHandlers({ authorize: () => true, now: () => '2026-12-26T12:00:00Z' })['session.create']!;
  const result = world.execute({ protocolVersion: 1, actorWindowRole: 'storyteller', requestId: randomUUID(), commandId: randomUUID(), worldInstanceId, operation: 'session.create', expectedRecordVersions: [{ kind: 'campaign', recordId: campaignId, version: 0 }, { kind: 'entity', recordId: entityId, version: 0 }, { kind: 'session', recordId: sessionId, version: null }], payload: { campaignId, sessionId } }, handler);
  expect(result.response.ok).toBe(true);
  const before = world.historicalState(world.revision); catalog.registerWorld(world, 'Seeded'); world.close();
  host.run({ operation: 'open-campaign', worldInstanceId, campaignId });
  host.run({ operation: 'open-tab', worldInstanceId, campaignId, tab: { type: 'record', reference: { kind: 'entity', recordId: entityId } } });
  expect(host.run({ operation: 'load' }).records[0]?.ownerSessionId).toBe(sessionId);
  host.run({ operation: 'choose' }); campaign(create());
  host.run({ operation: 'open-campaign', worldInstanceId, campaignId });
  const reopened = catalog.openWorld(worldInstanceId);
  try { expect(reopened.historicalState(reopened.revision)).toEqual(before); } finally { reopened.close(); }
});

it('world creation retries the same owned destination without creating duplicates', () => {
  const action = { operation: 'create-world' as const, worldInstanceId: randomUUID(), folder: join(root, 'retry'), name: 'Retry world' };
  host.run(action); host.run(action);
  expect(() => host.run({ ...action, name: 'Changed retry' })).toThrow(/differs from the saved world/);
  expect(catalog.listWorlds()).toHaveLength(1);
});

it('preserves optional covers as immutable retained originals and references the campaign cover', () => {
  const imagePath = join(root, 'cover.png');
  writeFileSync(imagePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=', 'base64'));
  const worldInstanceId = randomUUID();
  host.run({ operation: 'create-world', worldInstanceId, folder: join(root, 'covered'), name: 'Covered', imagePath });
  const campaignId = randomUUID();
  const action = { operation: 'create-campaign' as const, worldInstanceId, campaignId, commandId: randomUUID(), name: 'Covered campaign', imagePath };
  host.run(action); host.run(action);
  const world = catalog.openWorld(worldInstanceId);
  try {
    const document = JSON.parse(world.get({ kind: 'campaign', recordId: campaignId })!.json);
    expect(world.assetsFor({ kind: 'campaign', recordId: campaignId })).toEqual([document.image]);
    expect(world.referencedAssets()).toHaveLength(1);
    expect(world.revision).toBe(1);
  } finally { world.close(); }
});
