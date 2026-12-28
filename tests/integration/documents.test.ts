import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { editorDocumentSchema, editorDraftSchema, worldCommandSchema, playerRequestSchema,
  type WorldCommand, type EditorCommit, type CommandHandler, type RecordReference } from '@dnd/contracts';
import { CommandAuthority, createEditorHandler, type EditorServices } from '@dnd/engine';
import { WorldRepository } from '@dnd/persistence';

let root: string;
let world: WorldRepository;
let handler: CommandHandler;
const target = { kind: 'definition', recordId: randomUUID() } as const;
const draft = { kind: 'draft', recordId: randomUUID() } as const;
const schemaId = 'fixture/creature@1';
const services = (): EditorServices => ({
  metadata: () => ({ timestamp: '2026-12-24T12:00:00.000Z', actor: 'storyteller', source: 'editor' }),
  authorize: () => {},
  schemas: { [schemaId]: raw => {
    const errors: Record<string, string> = {};
    if (!raw.name?.trim() || raw.name.trim().length > 120) errors.name = 'Name is required, up to 120 characters';
    if (!/^[+]?[0-9]+$/.test(raw.hp?.trim() ?? '') || !Number.isSafeInteger(Number(raw.hp))) errors.hp = 'Whole nonnegative HP required';
    return Object.keys(errors).length ? { ok: false, errors } : { ok: true, data: { name: raw.name!.trim(), hp: Number(raw.hp) } };
  } },
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-documents-'));
  world = WorldRepository.open(join(root, 'world'), randomUUID(), true);
  handler = createEditorHandler(services());
});
afterEach(() => { world.close(); rmSync(root, { recursive: true, force: true }); });
function command(raw: Record<string, string> = { name: 'Guard', hp: '12' }, overrides: Partial<EditorCommit> = {}): Extract<WorldCommand, { operation: 'editor.commit' }> {
  const payload = { draftId: draft.recordId, target, schemaId, raw, mode: 'apply' as const, assets: [], links: [], ...overrides };
  const refs: RecordReference[] = [payload.target, { kind: 'draft', recordId: payload.draftId }, ...payload.links,
    ...(payload.ownerSessionId ? [{ kind: 'session' as const, recordId: payload.ownerSessionId }] : [])];
  return { protocolVersion: 1, actorWindowRole: 'storyteller', worldInstanceId: world.worldInstanceId,
    requestId: randomUUID(), commandId: randomUUID(), operation: 'editor.commit', payload,
    expectedRecordVersions: refs.filter((ref, i) => refs.findIndex(other => other.kind === ref.kind && other.recordId === ref.recordId) === i)
      .map(ref => ({ ...ref, version: world.get(ref)?.version ?? null })) };
}
const saved = () => editorDocumentSchema.parse(JSON.parse(world.get(target)!.json));
const pending = () => editorDraftSchema.parse(JSON.parse(world.get(draft)!.json));
function reopen() {
  const { folder, worldInstanceId } = world;
  world.close(); world = WorldRepository.open(folder, worldInstanceId);
}

it('keeps incomplete aggregate drafts durable without changing valid values, including across restart', () => {
  expect(world.execute(command(), handler).response.ok).toBe(true);
  for (const hp of ['', '-', '1.', 'NaN', '1e3', '1,000', '12junk']) {
    const result = world.execute(command({ name: 'Changed', hp }), handler);
    expect(result.response.ok).toBe(true);
    expect(saved().data).toEqual({ name: 'Guard', hp: 12 });
    expect(world.get(target)?.version).toBe(0);
    expect(pending()).toMatchObject({ state: 'draft', raw: { name: 'Changed', hp }, errors: { hp: expect.any(String) } });
  }
  reopen();
  expect(pending().raw.hp).toBe('12junk'); expect(saved().data).toEqual({ name: 'Guard', hp: 12 });
  expect(world.editorHistory(target).map(row => row.state)).toEqual([...Array(7).fill('draft'), 'valid']);
  expect(world.editorHistory(target)[0]?.metadata.changedFields).toEqual(['hp']);
  expect(world.history(draft)).toHaveLength(8); expect(world.history(target)).toHaveLength(1);
});

it('allocates new draft IDs before valid creation and keeps setup drafts isolated until explicit apply', () => {
  world.execute(command({ name: '', hp: '-' }), handler);
  expect(world.get(target)).toBeUndefined(); expect(pending().baseVersion).toBeNull();
  world.execute(command({ name: 'Staged', hp: '15' }, { mode: 'draft' }), handler);
  expect(world.get(target)).toBeUndefined(); expect(pending().state).toBe('draft');
  const revision = world.revision;
  world.execute(command({ name: 'Staged', hp: '15' }), handler);
  expect(saved().data).toEqual({ name: 'Staged', hp: 15 });
  expect(pending().state).toBe('applied'); expect(world.revision).toBe(revision + 1);
  expect(world.historicalState(revision).records.map(entry => entry.record.kind)).toEqual(['draft']);
});

it('restores old raw values as a new validated revision, with metadata and later history retained', () => {
  world.execute(command(), handler);
  const original = world.history(target)[0]!;
  const old = editorDocumentSchema.parse(JSON.parse(JSON.parse(original.afterState).record.json));
  world.execute(command({ name: 'Veteran', hp: '25' }), handler);
  world.execute(command(old.raw), handler);
  expect(saved().data).toEqual(old.data); expect(world.get(target)?.version).toBe(2);
  expect(world.history(target)).toHaveLength(3);
  expect(saved().metadata).toMatchObject({ actor: 'storyteller', source: 'editor', changedFields: ['hp', 'name'] });
  expect(JSON.parse(world.historicalState(2).records.find(entry => entry.record.kind === 'definition')!.record.json).data.hp).toBe(25);
});

it('retains linked documents and old image references through revision checkpoints and reopen', () => {
  const source = join(root, 'image'); writeFileSync(source, 'first image'); const first = world.importAsset(source);
  writeFileSync(source, 'second image'); const second = world.importAsset(source);
  const note = { kind: 'document', recordId: randomUUID() } as const;
  world.execute(command({ name: 'Lore', hp: '0' }, { target: note, draftId: randomUUID() }), handler);
  world.execute(command(undefined, { assets: [first.hash], links: [note] }), handler);
  const early = world.historicalState(2);
  expect(world.checkpoint()).toEqual(early); expect(world.checkpoint()).toEqual(early);
  world.execute(command({ name: 'New', hp: '30' }, { assets: [second.hash] }), handler);
  const late = world.historicalState(3);
  world.checkpoint(); reopen();
  expect(world.historicalState(2)).toEqual(early); expect(world.historicalState(3)).toEqual(late);
  expect(early.records.find(entry => entry.record.kind === 'definition')).toMatchObject({ assets: [first.hash], links: [note] });
  expect(world.referencedAssets().map(asset => asset.hash).sort()).toEqual([first.hash, second.hash].sort());
  expect(() => world.historicalState(4)).toThrow(/future/);
  expect(() => world.historicalState(-1)).toThrow();
});

it('preserves current state and both durable drafts on stale conflicts, and deduplicates uncertain retries', async () => {
  const authority = new CommandAuthority(world, { 'editor.commit': handler });
  const first = command();
  expect((await authority.execute(first)).ok).toBe(true);
  const stale = command({ name: 'Stale', hp: '2' });
  await authority.execute(command({ name: 'Current', hp: '20' }, { draftId: randomUUID() }));
  const before = world.historicalState(world.revision);
  expect(await authority.execute(stale)).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
  expect(world.historicalState(world.revision)).toEqual(before);
  expect(saved().data).toEqual({ name: 'Current', hp: 20 });
  expect(pending().raw.name).toBe('Guard');
  const revision = world.revision;
  reopen();
  const replay = world.execute({ ...first, requestId: randomUUID() }, () => { throw new Error('Cannot rerun'); });
  expect(replay.replayed).toBe(true); expect(world.revision).toBe(revision);
  expect(world.execute({ ...stale, requestId: randomUUID() }, handler).response).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
});

it('rolls back draft and valid changes together on unavailable references/assets or denied policy', () => {
  world.execute(command(), handler);
  const missing = { kind: 'document', recordId: randomUUID() } as const;
  expect(world.execute(command(undefined, { links: [missing] }), handler).response.ok).toBe(true);
  expect(pending()).toMatchObject({ state: 'draft', links: [missing], errors: { '$links': 'Unavailable document reference' } });
  expect(saved().data).toEqual({ name: 'Guard', hp: 12 });
  const before = world.historicalState(2);
  expect(() => world.execute(command(undefined, { assets: ['a'.repeat(64)] }), handler)).toThrow(/not registered/);
  const denied = createEditorHandler({ ...services(), authorize: () => { throw new Error('Reserved or built-in'); } });
  expect(() => world.execute(command(), denied)).toThrow(/Reserved/);
  expect(world.historicalState(2)).toEqual(before); expect(world.revision).toBe(2);
});

it('freezes session-owned documents and drafts when completed and tracks session/read dependencies', () => {
  const session = { kind: 'session', recordId: randomUUID() } as const;
  world.write({ ...session, version: 0, documentVersion: 1, json: '{"status":"in-progress"}' });
  world.execute(command(undefined, { ownerSessionId: session.recordId }), handler);
  expect(saved().metadata.ownerSessionId).toBe(session.recordId);
  const noExpectation = command(undefined, { ownerSessionId: session.recordId });
  noExpectation.expectedRecordVersions = noExpectation.expectedRecordVersions.filter(ref => ref.kind !== 'session');
  expect(() => world.execute(noExpectation, handler)).toThrow(/dependency/);
  world.execute({ protocolVersion: 1, actorWindowRole: 'storyteller', operation: 'session.complete', payload: {},
    sessionId: session.recordId, requestId: randomUUID(), commandId: randomUUID(), worldInstanceId: world.worldInstanceId,
    expectedRecordVersions: [{ ...session, version: 0 }] }, () => ({ changes: [{ reference: session,
      value: { documentVersion: 1, json: '{"status":"complete"}' } }] }));
  for (const mode of ['draft', 'apply'] as const) expect(() => world.execute(command(undefined, { ownerSessionId: session.recordId, mode }), handler)).toThrow(/complete/);
  expect(() => world.execute(command(), handler)).toThrow(/rebound|owned/);
  expect(world.historicalState(1).records.find(entry => entry.record.kind === 'session')!.record.json).toContain('in-progress');
});

it('rejects schema/role injection, prototype schema names, draft rebinding and untracked validator reads', () => {
  const input = command();
  expect(playerRequestSchema.safeParse(input).success).toBe(false);
  for (const changed of [{ ...input, actorWindowRole: 'player' }, { ...input, expectedRecordVersions: [] },
    { ...input, payload: { ...input.payload, valid: true } }]) expect(worldCommandSchema.safeParse(changed).success).toBe(false);
  expect(() => world.execute(command(undefined, { schemaId: 'toString' }), handler)).toThrow(/not installed/);
  world.execute(input, handler);
  expect(() => world.execute(command(undefined, { target: { kind: 'document', recordId: randomUUID() } }), handler)).toThrow(/rebound/);
  const dependent = createEditorHandler({ ...services(), schemas: { [schemaId]: (_, reader) => {
    reader.get({ kind: 'entity', recordId: randomUUID() }); return { ok: true, data: {} };
  } } });
  expect(() => world.execute(command(), dependent)).toThrow(/dependency/);
});

it('does not checkpoint mutable bootstrap state and preserves exact prefix across deletion and recreation', () => {
  expect(() => world.checkpoint()).toThrow(/baseline/);
  expect(() => world.historicalState(0)).toThrow(/baseline/);
  world.execute(command(), handler);
  const first = world.checkpoint();
  const input = command();
  world.execute(input, () => ({ changes: [{ reference: target, value: null }] }));
  expect(world.historicalState(2).records.some(entry => entry.record.kind === 'definition')).toBe(false);
  world.checkpoint();
  world.execute(command({ name: 'Recreated', hp: '5' }), handler);
  expect(world.get(target)?.version).toBe(2);
  expect(world.historicalState(1)).toEqual(first);
  expect(world.historicalState(3).records.find(entry => entry.record.kind === 'definition')!.record.version).toBe(2);
  reopen(); expect(world.historicalState(1)).toEqual(first);
});

it('upgrades schema four without losing history and makes retained checkpoint rows immutable', () => {
  world.execute(command(), handler);
  const before = world.historicalState(1);
  const folder = world.folder; const id = world.worldInstanceId;
  world.close();
  const db = new Database(join(folder, 'world.sqlite'));
  db.exec('DROP TRIGGER immutable_recovery_update; DROP TRIGGER immutable_recovery_delete; DROP TABLE recovery_events; DROP TRIGGER immutable_checkpoints_update; DROP TRIGGER immutable_checkpoints_delete; DROP TABLE world_checkpoints; PRAGMA user_version = 4;'); db.close();
  world = WorldRepository.open(folder, id);
  expect(world.schemaVersion).toBe(6); expect(world.historicalState(1)).toEqual(before);
  world.checkpoint(); world.close();
  const inspection = new Database(join(folder, 'world.sqlite'));
  try {
    expect(() => inspection.exec('DELETE FROM world_checkpoints')).toThrow(/Immutable/);
    expect(() => inspection.exec("UPDATE world_checkpoints SET snapshot = '{}' ")).toThrow(/Immutable/);
    expect(inspection.pragma('foreign_key_check')).toEqual([]);
  } finally { inspection.close(); world = WorldRepository.open(folder, id); }
});

it('recovers a process exit after checkpoint insertion before commit without changing acknowledged documents', () => {
  world.execute(command(), handler);
  const before = world.historicalState(1);
  const { folder, worldInstanceId } = world;
  world.close();
  const child = spawnSync(process.execPath, ['--experimental-transform-types', '--input-type=module', '-e', `
    import { registerHooks } from 'node:module';
    registerHooks({ resolve(specifier, context, next) {
      try { return next(specifier, context); } catch (error) {
        if (specifier.startsWith('./') || specifier.startsWith('../')) return next(specifier + '.ts', context);
        throw error;
      }
    }});
    const { WorldRepository } = await import(${JSON.stringify(new URL('../../packages/persistence/src/repositories.ts', import.meta.url).href)});
    const { default: Database } = await import('better-sqlite3');
    const prepare = Database.prototype.prepare;
    Database.prototype.prepare = function(sql) {
      const statement = prepare.call(this, sql);
      if (sql.startsWith('INSERT OR IGNORE INTO world_checkpoints')) {
        const run = statement.run;
        statement.run = function(...args) { run.apply(this, args); process.exit(42); };
      }
      return statement;
    };
    const world = WorldRepository.open(process.argv[1], process.argv[2]);
    world.checkpoint();
    process.exit(43);
  `, folder, worldInstanceId], { encoding: 'utf8', timeout: 30_000 });
  world = WorldRepository.open(folder, worldInstanceId);
  expect(child.status, child.stderr).toBe(42);
  expect(world.historicalState(1)).toEqual(before);
  expect(world.checkpoint()).toEqual(before);
  expect(world.checkpoint()).toEqual(before);
  expect(world.revision).toBe(1); expect(world.history(target)).toHaveLength(1);
}, 40_000);

it('rejects asynchronous policies/validators and non-JSON validated values before any durable acknowledgement', () => {
  const asynchronousPolicy = createEditorHandler({ ...services(), authorize: async () => {} });
  expect(() => world.execute(command(), asynchronousPolicy)).toThrow(/synchronous/);
  const asynchronousValidator = createEditorHandler({ ...services(), schemas: { [schemaId]:
    (() => Promise.resolve({ ok: true, data: {} })) as unknown as EditorServices['schemas'][string] } });
  expect(() => world.execute(command(), asynchronousValidator)).toThrow(/synchronous/);
  for (const data of [undefined, { hp: Infinity }, { missing: undefined }, { fn: () => 1 }]) {
    const invalid = createEditorHandler({ ...services(), schemas: { [schemaId]: () => ({ ok: true, data }) } });
    expect(() => world.execute(command(), invalid)).toThrow();
  }
  expect(world.revision).toBe(0); expect(world.get(target)).toBeUndefined(); expect(world.get(draft)).toBeUndefined();
});
