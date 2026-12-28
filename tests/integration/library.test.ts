import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CatalogRepository, WorldRepository } from '@dnd/persistence';
import { sessionHandlers } from '@dnd/engine';
import { editorDocumentSchema } from '@dnd/contracts';
import { createEditorHandler } from '../../packages/engine/src/documents';
import { canonical, decisionKey, planLibraryChange } from '../../packages/engine/src/library';
import { campaignLibrarySchema, libraryActionSchema, libraryDefinitionSchema, type CampaignLibrary, type LibraryDefinition } from '../../packages/contracts/src/library';
import { LibraryHost } from '../../apps/desktop/main/library';
import { WorkspaceHost } from '../../apps/desktop/main/workspace';
import { LibraryStore } from '../../packages/persistence/src/library';

let root: string, catalog: CatalogRepository, workspace: WorkspaceHost, host: LibraryHost, worldId: string, campaignId: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-c07-')); catalog = CatalogRepository.open(join(root, 'app')); workspace = new WorkspaceHost(catalog);
  worldId = randomUUID(); campaignId = randomUUID();
  workspace.run({ operation: 'create-world', worldInstanceId: worldId, folder: join(root, 'world'), name: 'World' });
  workspace.run({ operation: 'create-campaign', worldInstanceId: worldId, campaignId, commandId: randomUUID(), name: 'Campaign' });
  host = new LibraryHost(catalog, () => workspace.active);
});
afterEach(() => { host.close(); workspace.close(); catalog.close(); rmSync(root, { recursive: true, force: true }); });
const definition = (id = 'test:preset', revision = '1', fields: LibraryDefinition['fields'] = { hp: 10, stats: { armor: 12, speed: 30 } }): LibraryDefinition => ({
  id, revision, category: 'Entity Presets', name: 'Test preset', schemaId: 'library.v1', fields, dependencies: [], assets: [], provenance: { source: 'Synthetic C07 fixture' }, builtin: false,
});
function withWorld<T>(fn: (w: WorldRepository) => T): T { const w = catalog.openWorld(worldId); try { return fn(w); } finally { w.close(); } }
function readState(): CampaignLibrary { return withWorld(w => campaignLibrarySchema.parse(editorDocumentSchema.parse(JSON.parse(w.get({ kind: 'definition', recordId: campaignId })!.json)).data)); }
function preview(d: LibraryDefinition, kind: 'copy' | 'update' | 'publish' = 'copy') { return host.run({ operation: 'preview', kind, source: { id: d.id, revision: d.revision } }).preview!; }
function apply(d: LibraryDefinition, kind: 'copy' | 'update' = 'copy', decisions: Record<string, 'local' | 'incoming'> = {}) {
  const p = preview(d, kind); return host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions });
}
function edit(change: (s: CampaignLibrary) => void) {
  withWorld(w => {
    const state = readStateUnsafe(w); change(state); const target = { kind: 'definition' as const, recordId: campaignId }, draftId = randomUUID();
    const result = w.execute({ protocolVersion: 1, requestId: randomUUID(), commandId: randomUUID(), actorWindowRole: 'storyteller', worldInstanceId: worldId,
      operation: 'editor.commit', expectedRecordVersions: [{ ...target, version: w.get(target)!.version }, { kind: 'draft', recordId: draftId, version: null }, { kind: 'campaign', recordId: campaignId, version: w.get({ kind: 'campaign', recordId: campaignId })!.version }],
      payload: { target, draftId, schemaId: 'campaign-library.v1', raw: { snapshot: canonical(state) }, mode: 'apply',
        links: [{ kind: 'campaign', recordId: campaignId }], assets: w.assetsFor(target) } }, createEditorHandler({
      schemas: { 'campaign-library.v1': raw => ({ ok: true, data: campaignLibrarySchema.parse(JSON.parse(raw.snapshot!)) }) },
      metadata: () => ({ timestamp: new Date().toISOString(), actor: 'test', source: 'editor' }), authorize: () => {},
    })); expect(result.response.ok).toBe(true);
  });
}
function readStateUnsafe(w: WorldRepository) { return campaignLibrarySchema.parse(editorDocumentSchema.parse(JSON.parse(w.get({ kind: 'definition', recordId: campaignId })!.json)).data); }

it('persists immutable global versions, expected heads and idempotent publication across restart', () => {
  const d = definition(); host.store.publish(d, null); host.store.publish(d, null);
  expect(() => host.store.publish({ ...d, name: 'Collision' }, '1')).toThrow(/collision/);
  host.store.publish({ ...d, revision: '2' }, '1');
  expect(() => host.store.publish(d, '2')).toThrow(/retained revision/);
  expect(() => host.store.publish({ ...d, revision: '3' }, '1')).toThrow(/changed/);
  host.close(); host = new LibraryHost(catalog, () => workspace.active);
  expect(host.store.get(d)).toEqual(d); expect(host.store.head(d.id)?.revision).toBe('2');
});
it('previews transitive dependencies/assets and copies them atomically into world ownership', () => {
  const file = join(root, 'asset.bin'); writeFileSync(file, 'immutable original'); const hash = host.store.assets.ingest(file).hash;
  const dep = { ...definition('test:image'), category: 'Images' as const, assets: [hash] };
  const d = { ...definition(), dependencies: [{ id: dep.id, revision: dep.revision }] };
  host.store.retain([d, dep], new Map([[d.id, null], [dep.id, null]]));
  const before = withWorld(w => w.revision), p = preview(d);
  expect(p.dependencies).toHaveLength(2); expect(p.assets).toEqual([hash]); expect(withWorld(w => w.revision)).toBe(before);
  const action = { operation: 'apply' as const, token: p.token, commandId: randomUUID(), decisions: {} };
  host.run(action); host.run(action);
  host.store.publish({ ...d, revision: '2' }, '1'); host.run(action);
  expect(withWorld(w => w.revision)).toBe(before + 1); expect(readState().retained).toHaveLength(2);
  withWorld(w => { expect(w.referencedAssets().map(a => a.hash)).toEqual([hash]); expect(w.list('entity')).toEqual([]); expect(w.list('session')).toEqual([]); });
});
it('keeps copied content and original bytes usable after restart and loss of the entire global library', () => {
  const file = join(root, 'asset'); writeFileSync(file, 'world-owned image'); const hash = host.store.assets.ingest(file).hash;
  const d = { ...definition(), assets: [hash] }; host.store.publish(d, null); apply(d);
  const folder = host.store.folder; host.close(); renameSync(folder, folder + '-unavailable');
  host = new LibraryHost(catalog, () => workspace.active);
  expect(host.run({ operation: 'list' }).entries[0]).toMatchObject({ copied: true, sourceAvailable: false });
  expect(readState().copies[d.id]?.current).toEqual(d);
  // A plain full-world copy proves independence without claiming C03 archive implementation.
  const portable = join(root, 'portable'); cpSync(join(root, 'world'), portable, { recursive: true });
  const independent = WorldRepository.open(portable, worldId);
  try { expect(independent.referencedAssets().map(a => a.hash)).toEqual([hash]); expect(existsSync(join(portable, 'assets', 'sha256', hash))).toBe(true); expect(readStateUnsafe(independent).retained).toEqual([d]); } finally { independent.close(); }
});
it('merges disjoint nested edits, flags each conflict, and retains previous history/source versions', () => {
  const d = definition(); host.store.publish(d, null); apply(d);
  edit(s => { s.copies[d.id]!.current.fields.hp = 14; s.copies[d.id]!.current.name = 'Local name'; });
  const next = { ...d, revision: '2', fields: { hp: 20, stats: { armor: 16, speed: 30 } } }; host.store.publish(next, '1');
  expect(host.run({ operation: 'list' }).entries[0]?.updateAvailable).toBe(true);
  const p = preview(next, 'update'), before = withWorld(w => w.revision);
  expect(p.changes.filter(c => c.conflict).map(c => c.field)).toEqual(['/fields/hp']);
  expect(p.changes.some(c => c.localOnly && c.field === '/name')).toBe(true);
  expect(() => host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} })).toThrow(/Resolve conflict/);
  // A new preview permits corrected decisions; retrying a submitted command cannot change its choices.
  const fresh = preview(next, 'update');
  host.run({ operation: 'apply', token: fresh.token, commandId: randomUUID(), decisions: { [decisionKey(d.id, '/fields/hp')]: 'local' } });
  expect(readState().copies[d.id]!.current).toMatchObject({ name: 'Local name', fields: { hp: 14, stats: { armor: 16 } } });
  expect(readState().retained.map(v => v.revision)).toEqual(['1', '2']);
  withWorld(w => { expect(w.revision).toBe(before + 1); expect(w.history({ kind: 'definition', recordId: campaignId })).toHaveLength(3);
    const historical = w.historicalState(before); expect(JSON.stringify(historical)).toContain('Local name'); });
});
it('can select incoming values and treats removed fields and arrays as explicit conflicts', () => {
  const d = definition('test:a', '1', { nested: { a: 1, b: 2 }, list: [1, 2] });
  const local = structuredClone(d); local.fields.nested = { a: 3, b: 2 }; local.fields.list = [1, 3];
  const incoming = definition('test:a', '2', { nested: { b: 2 }, list: [1, 4] });
  const state: CampaignLibrary = { schema: 'campaign-library.v1', campaignId, copies: { [d.id]: { base: d, current: local } }, retained: [d] };
  const plan = planLibraryChange(state, incoming, 'update', () => incoming, () => true);
  const decisions = Object.fromEntries(plan.preview.changes.filter(c => c.conflict).map(c => [decisionKey(c.id,c.field), 'incoming' as const]));
  expect(plan.next(decisions).copies[d.id]!.current.fields).toEqual(incoming.fields);
  expect(() => plan.next({ nonsense: 'local' })).toThrow(/Unexpected/);
});
it('keeps the current copy without writing when an update is only previewed or dismissed', () => {
  const d = definition(); host.store.publish(d, null); apply(d); const before = withWorld(w => w.revision);
  const next = { ...d, revision: '2' }; host.store.publish(next, '1'); preview(next, 'update'); host.run({ operation: 'list' });
  expect(readState().copies[d.id]!.base.revision).toBe('1'); expect(withWorld(w => w.revision)).toBe(before);
});
it('rejects stale source and campaign previews without partial changes', () => {
  const d = definition(); host.store.publish(d, null); const p = preview(d); host.store.publish({ ...d, revision: '2' }, '1');
  expect(() => host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} })).toThrow(/source changed/);
  const next = host.store.head(d.id)!; apply(next);
  host.store.publish({ ...d, revision: '3' }, '2'); const update = preview(host.store.head(d.id)!, 'update');
  edit(s => { s.copies[d.id]!.current.name = 'New edit'; });
  expect(() => host.run({ operation: 'apply', token: update.token, commandId: randomUUID(), decisions: {} })).toThrow(/changed/);
  expect(readState().copies[d.id]!.base.revision).toBe('2');
});
it('pins exact dependency revisions even when their global heads are newer', () => {
  const dep = definition('test:dep'), d = { ...definition(), dependencies: [{ id: dep.id, revision: '1' }] };
  host.store.retain([d, dep], new Map([[d.id,null],[dep.id,null]])); host.store.publish({ ...dep, revision: '2' }, '1');
  apply(d); expect(readState().copies[dep.id]!.base.revision).toBe('1');
});
it('blocks unsupported dependencies and corrupt/missing assets before campaign commit', () => {
  const dep = { ...definition('test:dep'), schemaId: 'future.unsupported' }, d = { ...definition(), dependencies: [{ id: dep.id, revision: '1' }] };
  host.store.retain([d, dep], new Map([[d.id,null],[dep.id,null]])); const p = preview(d);
  expect(p.blockers.join()).toMatch(/Unsupported/); expect(() => host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} })).toThrow(/Unsupported/);
  const f = join(root,'asset'); writeFileSync(f, 'original'); const hash = host.store.assets.ingest(f).hash;
  const image = { ...definition('test:image'), assets: [hash] }; host.store.publish(image, null); writeFileSync(host.store.assets.path(hash), 'corrupted');
  expect(preview(image).blockers.join()).toMatch(/Unavailable original/);
  expect(withWorld(w => w.get({ kind: 'definition', recordId: campaignId }))).toBeUndefined();
});
it('handles dependency cycles, rejects incompatible closure versions, and validates exact source identity', () => {
  const a = { ...definition('test:a'), dependencies: [{ id: 'test:b', revision: '1' }] }, b = { ...definition('test:b'), dependencies: [{ id: 'test:a', revision: '1' }] };
  const state: CampaignLibrary = { schema: 'campaign-library.v1', campaignId, copies: {}, retained: [] };
  const plan = planLibraryChange(state, a, 'copy', ref => ref.id === a.id ? a : b, () => true);
  expect(plan.incoming).toHaveLength(2); expect(campaignLibrarySchema.safeParse(plan.next({})).success).toBe(true);
  const independent = plan.next({}); independent.copies[a.id]!.current.name = 'Independent local name';
  expect(independent.copies[a.id]!.base.name).toBe(a.name);
  expect(() => planLibraryChange(state, a, 'copy', () => b, () => true)).toThrow(/identity/);
  const bad = { ...a, dependencies: [{ id: 'missing', revision: '1' }] };
  expect(planLibraryChange(state, bad, 'copy', ref => ref.id === a.id ? bad : undefined, () => true).preview.blockers.join()).toMatch(/Missing/);
  const fork = { ...a, dependencies: [{ id: b.id, revision: '1' }, { id: b.id, revision: '2' }] };
  const incompatible = planLibraryChange(state, fork, 'copy', ref => ref.id === a.id ? fork : { ...b, revision: ref.revision }, () => true);
  expect(incompatible.preview.blockers.join()).toMatch(/incompatible versions/);
});
it('publishes custom changes as a new immutable global version after preview and rejects concurrent source edits', () => {
  const d = definition(); host.store.publish(d, null); apply(d); edit(s => { s.copies[d.id]!.current.name = 'Published name'; });
  const p = preview(d, 'publish'); expect(host.store.head(d.id)?.revision).toBe('1');
  const action = { operation: 'apply' as const, token: p.token, commandId: randomUUID(), decisions: {} }; host.run(action); host.run(action);
  expect(host.store.head(d.id)?.name).toBe('Published name'); expect(host.store.get(d)).toEqual(d);
  expect(readState().copies[d.id]!.base.revision).toBe('1');
  expect(preview(d, 'publish').blockers.join()).toMatch(/Global source changed/);
});
it('forks built-ins to a custom global identity and never changes built-in originals', () => {
  const d = { ...definition(), builtin: true }; host.store.publish(d, null); apply(d);
  edit(s => { s.copies[d.id]!.current.name = 'My preset'; }); const p = preview(d, 'publish');
  host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} });
  expect(host.store.head(d.id)).toEqual(d); expect(host.store.list().find(v => !v.builtin)?.name).toBe('My preset');
  expect(() => host.store.publish({ ...d, builtin: false, revision: '2' }, '1')).toThrow(/immutable/);
  expect(() => host.store.hide(d.id)).toThrow(/immutable/);
});
it('retains removed source definitions and reports usages instead of deleting required versions', () => {
  const dep = definition('test:dep'), d = { ...definition(), dependencies: [{ id: dep.id, revision: '1' }] };
  host.store.retain([dep,d], new Map([[dep.id,null],[d.id,null]]));
  expect(host.store.hide(dep.id).usages).toEqual([{ id: d.id, revision: '1' }]);
  expect(host.store.hide(d.id).usages).toEqual([]); expect(host.store.list().some(v => v.id === d.id)).toBe(false); expect(host.store.get(d)).toEqual(d);
});
it('expires preview tokens on context switch/restart and strictly rejects forged actions', () => {
  const d = definition(); host.store.publish(d,null); const p = preview(d);
  workspace.run({ operation: 'choose' }); expect(() => host.run({ operation: 'list' })).toThrow(/Choose a campaign/);
  host.close(); host = new LibraryHost(catalog, () => workspace.active);
  workspace.run({ operation: 'open-campaign', worldInstanceId: worldId, campaignId });
  expect(() => host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} })).toThrow(/expired/);
  expect(libraryActionSchema.safeParse({ operation: 'list', worldInstanceId: worldId }).success).toBe(false);
  expect(libraryDefinitionSchema.safeParse({ ...d, id: '__proto__' }).success).toBe(false);
});
it('rolls back multi-definition installation when one definition has invalid dependencies', () => {
  const good = definition('good'), bad = { ...definition('bad'), dependencies: [{ id: 'missing', revision: '1' }] };
  expect(() => host.store.retain([good, bad], new Map([[good.id,null],[bad.id,null]]))).toThrow(/Missing/);
  expect(host.store.get(good)).toBeUndefined(); expect(host.store.list()).toEqual([]);
});
it('rejects a publish race without changing the campaign or overwriting a concurrent global version', () => {
  const d = definition(); host.store.publish(d, null); apply(d); const p = preview(d, 'publish');
  const before = withWorld(w => w.revision); const concurrent = { ...d, revision: 'concurrent', name: 'Other global edit' };
  host.store.publish(concurrent, '1');
  expect(() => host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} })).toThrow(/changed/);
  expect(host.store.head(d.id)).toEqual(concurrent); expect(withWorld(w => w.revision)).toBe(before);
});
it('rejects tampered copy identity, source baselines and provenance', () => {
  const d = definition(); host.store.publish(d, null); apply(d);
  const state = readState(); state.copies[d.id]!.base.name = 'Tampered';
  expect(campaignLibrarySchema.safeParse(state).success).toBe(false);
  const other = readState(); other.copies[d.id]!.current.provenance = { source: 'Changed' };
  expect(campaignLibrarySchema.safeParse(other).success).toBe(false);
});
it('recovers the original head and versions after a process exits inside an uncommitted library transaction', () => {
  const d = definition(); host.store.publish(d, null); const folder = host.store.folder; host.close();
  try {
    const child = spawnSync(process.execPath, ['-e', `const Database = require('better-sqlite3');
      const db = new Database(process.argv[1]); db.pragma('synchronous=FULL');
      db.exec('BEGIN IMMEDIATE'); const d = JSON.parse(process.argv[2]);
      db.prepare('INSERT INTO versions VALUES (?,?,?)').run(d.id,d.revision,JSON.stringify(d));
      db.prepare('UPDATE heads SET revision=? WHERE id=?').run(d.revision,d.id); process.exit(0);`,
      join(folder, 'library.sqlite'), JSON.stringify({ ...d, revision: 'interrupted' })], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    expect(child.status, child.stderr).toBe(0);
  } finally { host = new LibraryHost(catalog, () => workspace.active); }
  expect(host.store.head(d.id)).toEqual(d); expect(host.store.get({ id: d.id, revision: 'interrupted' })).toBeUndefined();
});
it('uses a separate durable store and leaves world/campaign clocks and generated snapshots unchanged', () => {
  const d = definition(); const entityId = randomUUID();
  withWorld(w => {
    const handler = sessionHandlers({ authorize: () => false, now: () => new Date().toISOString() })['entity.create']!;
    const result = w.execute({ protocolVersion: 1, requestId: randomUUID(), commandId: randomUUID(), actorWindowRole: 'storyteller', worldInstanceId: worldId,
      expectedRecordVersions: [{ kind: 'entity', recordId: entityId, version: null }], operation: 'entity.create',
      payload: { entityId, document: { schema: 'entity.v1', name: 'Previously generated creature', hp: 10, maxHp: 10, inventory: [], effects: [] } } }, handler);
    expect(result.response.ok).toBe(true);
  });
  const before = withWorld(w => w.get({ kind: 'campaign', recordId: campaignId }));
  const generated = withWorld(w => w.get({ kind: 'entity', recordId: entityId }));
  host.store.publish(d, null); apply(d); const next = { ...d, revision: '2', fields: { hp: 100 } }; host.store.publish(next, '1'); apply(next, 'update');
  expect(withWorld(w => w.get({ kind: 'campaign', recordId: campaignId }))).toEqual(before);
  withWorld(w => { expect(w.get({ kind: 'entity', recordId: entityId })).toEqual(generated); expect(w.list('encounter')).toEqual([]); expect(w.list('placement')).toEqual([]); });
  const extra = new LibraryStore(join(root, 'other-library')); try { expect(extra.list()).toEqual([]); } finally { extra.close(); }
});
