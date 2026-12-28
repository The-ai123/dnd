import { randomUUID as id, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, linkSync, mkdirSync, unlinkSync, renameSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository } from '@dnd/persistence';
import { worldCommandSchema, type CommandHandler, type RecordReference } from '@dnd/contracts';
import { CommandAuthority, sessionHandlers } from '@dnd/engine';

let root: string, world: WorldRepository;
const hero = id(), campaign = id(), session = id();
const heroRef: RecordReference = { kind: 'entity', recordId: hero };
function reopen() { const worldId = world.worldInstanceId; world.close(); world = WorldRepository.open(join(root, 'world'), worldId); }
function command(hp: number, groupId?: string, final = true) {
  return worldCommandSchema.parse({ protocolVersion: 1, actorWindowRole: 'storyteller', requestId: id(), commandId: id(), worldInstanceId: world.worldInstanceId,
    expectedRecordVersions: ['entity', 'campaign', 'session'].flatMap(kind => world.list(kind as RecordReference['kind']).map(r => ({ kind, recordId: r.recordId, version: r.version }))),
    operation: 'entity.interact', sessionId: session, payload: { entityId: hero, hp, handoffs: [] }, ...(groupId ? { action: { groupId, final } } : {}) });
}
const handlers = sessionHandlers({ authorize: () => true, now: () => '2026-12-28T00:00:00Z' });
const handler = handlers['entity.interact']!;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-recovery-')); world = WorldRepository.open(join(root, 'world'), id(), true);
  world.write({ ...heroRef, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'entity.v1', name: 'Hero', hp: 20, maxHp: 20, inventory: [], effects: [] }) });
  world.write({ kind: 'campaign', recordId: campaign, version: 0, documentVersion: 1, json: JSON.stringify({ schema: 'campaign.v1', name: 'Campaign', party: [hero], elapsedSeconds: 0 }) }, [heroRef]);
  const { sessionId: _owner, ...base } = command(20) as ReturnType<typeof command> & { sessionId: string };
  const create = worldCommandSchema.parse({ ...base, operation: 'session.create', payload: { sessionId: session, campaignId: campaign },
    expectedRecordVersions: [...command(20).expectedRecordVersions, { kind: 'session', recordId: session, version: null }] });
  expect(world.execute(create, handlers['session.create']!).response.ok).toBe(true);
});
afterEach(() => { world?.close(); if (root) rmSync(root, { recursive: true, force: true }); });
function begin(kind: 'action' | 'job' | 'import' | 'filesystem' = 'action', groupId = id()) {
  return world.recovery.begin({ operationId: id(), kind, phase: 'prepared', data: { roll: 17, unusedRoll: 4 }, ...(kind === 'action' ? { sessionId: session, groupId } : {}) });
}

it('recovers an exact uncommitted command then settles a committed phase without reroll or duplicate spending', () => {
  const op = begin(); const pending = world.recovery.prepareCommand(op.operationId, 0, command(13, op.groupId!, false));
  reopen(); expect(world.recovery.report().operations[0]!.disposition).toBe('retry-command');
  expect(world.recovery.get(op.operationId)!.data).toEqual({ roll: 17, unusedRoll: 4 });
  expect(world.executeRecoveryCommand(op.operationId, pending.sequence, handler).response.ok).toBe(true);
  const revision = world.revision; reopen();
  expect(world.recovery.report().operations[0]!.disposition).toBe('settle-outcome');
  const neverRun: CommandHandler = () => { throw new Error('rerolled'); };
  expect(world.executeRecoveryCommand(op.operationId, pending.sequence, neverRun).replayed).toBe(true);
  expect(world.revision).toBe(revision); expect(JSON.parse(world.get(heroRef)!.json).hp).toBe(13);
  const settled = world.recovery.settleCommand(op.operationId, pending.sequence);
  expect(settled.outcome?.ok).toBe(true);
  const choice = world.recovery.advance(op.operationId, settled.sequence, { status: 'choice', phase: 'reaction', data: { roll: 17, options: ['accept', 'react'] } });
  reopen(); expect(world.recovery.report().operations[0]!.disposition).toBe('await-choice');
  expect(world.recovery.get(op.operationId)).toEqual(choice);
  expect(world.recovery.report().openActions[0]!.group.revisions).toEqual([revision]);
  expect(() => world.recovery.advance(op.operationId, choice.sequence, { status: 'cancelled', phase: 'cancelled', data: {} })).toThrow('open action');
  const ready = world.recovery.advance(op.operationId, choice.sequence, { status: 'ready', phase: 'chosen', data: { roll: 17, choice: 'accept' } });
  const final = world.recovery.prepareCommand(op.operationId, ready.sequence, command(10, op.groupId!, true));
  world.executeRecoveryCommand(op.operationId, final.sequence, handler);
  const done = world.recovery.settleCommand(op.operationId, final.sequence);
  world.recovery.advance(op.operationId, done.sequence, { status: 'complete', phase: 'done', data: { roll: 17 } });
  expect(world.sessionHistory(session).groups.at(-1)!.revisions).toHaveLength(2);
  expect(world.recovery.report().operations).toHaveLength(0); expect(world.recovery.report().openActions).toHaveLength(0);
});

it('retains import and filesystem phases, rejects stale continuations and never treats intent as successful I/O', () => {
  for (const kind of ['import', 'filesystem', 'job'] as const) {
    const op = begin(kind);
    world.recovery.advance(op.operationId, 0, { status: 'ready', phase: 'copying', data: { verified: false, stagingKey: id() } });
    expect(() => world.recovery.advance(op.operationId, 0, { status: 'complete', phase: 'done', data: {} })).toThrow('version conflict');
  }
  const revision = world.revision; const checkpoint = world.checkpoint(); reopen();
  expect(world.recovery.report().operations.map(o => o.state.phase)).toEqual(['copying', 'copying', 'copying']);
  expect(world.recovery.report().operations.every(o => o.disposition === 'resume-phase')).toBe(true);
  expect(world.revision).toBe(revision); expect(world.historicalState(revision)).toEqual(checkpoint);
});

it('persists terminal version conflicts and requires new expectations and a new command ID', () => {
  const op = begin(); const cmd = command(9, op.groupId!, true);
  world.execute(command(18), handler);
  const pending = world.recovery.prepareCommand(op.operationId, 0, cmd);
  expect(world.executeRecoveryCommand(op.operationId, pending.sequence, handler).response).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
  reopen(); const settled = world.recovery.settleCommand(op.operationId, pending.sequence);
  expect(settled.outcome).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
  expect(() => world.recovery.prepareCommand(op.operationId, settled.sequence, cmd)).toThrow('already used');
  const next = world.recovery.prepareCommand(op.operationId, settled.sequence, command(9, op.groupId!, true));
  expect(world.executeRecoveryCommand(op.operationId, next.sequence, handler).response.ok).toBe(true);
});

it('finds untracked open groups and leaves their recorded effects and cursor untouched', () => {
  const groupId = id(); world.execute(command(11, groupId, false), handler); reopen();
  expect(world.recovery.report().openActions[0]).toMatchObject({ sessionId: session, group: { groupId, final: false } });
  expect(world.recovery.report().operations).toEqual([]); expect(JSON.parse(world.get(heroRef)!.json).hp).toBe(11);
});

it('rejects invalid identity, non-JSON data, nested writes, duplicate owners and mutation after completion', () => {
  const op = begin(); expect(() => begin()).toThrow('already has');
  expect(() => world.recovery.prepareCommand(op.operationId, 0, { ...command(10, op.groupId!), worldInstanceId: id() })).toThrow('world mismatch');
  expect(() => world.recovery.prepareCommand(op.operationId, 0, command(10, id()))).toThrow('identity mismatch');
  expect(() => world.recovery.advance(op.operationId, 0, { phase: 'bad', status: 'ready', data: { missing: undefined } })).toThrow('JSON');
  expect(() => world.project(() => world.recovery.advance(op.operationId, 0, { phase: 'bad', status: 'ready', data: {} }))).toThrow('Nested');
  const done = world.recovery.advance(op.operationId, 0, { phase: 'done', status: 'cancelled', data: {} });
  expect(() => world.recovery.advance(op.operationId, done.sequence, { phase: 'again', status: 'ready', data: {} })).toThrow('terminal');
  expect(world.recovery.history(op.operationId)).toHaveLength(2);
});

it('scans only recognized orphan leaves, preserves originals/unrecognized files and rejects hard links and directories', () => {
  const assets = join(world.folder, 'assets', 'sha256'), manifests = join(world.folder, 'manifests');
  const name = `.ingest-${id()}.tmp`, manifest = `.world-${id()}.tmp`, hard = `.ingest-${id()}.tmp`, dir = `.ingest-${id()}.tmp`;
  writeFileSync(join(assets, name), 'partial'); writeFileSync(join(manifests, manifest), 'partial');
  const source = join(root, 'source'); writeFileSync(source, 'original'); const original = world.importAsset(source);
  writeFileSync(join(assets, 'unrecognized.tmp'), 'keep'); linkSync(source, join(assets, hard)); mkdirSync(join(assets, dir));
  reopen(); const files = world.recovery.report().temporaryFiles;
  expect(files.find(f => f.name === name)?.safe).toBe(true); expect(files.find(f => f.name === hard)?.safe).toBe(false); expect(files.find(f => f.name === dir)?.safe).toBe(false);
  expect(() => world.recovery.removeTemporary('assets', '../source')).toThrow();
  expect(() => world.recovery.removeTemporary('assets', hard)).toThrow();
  expect(() => world.recovery.removeTemporary('assets', original.hash)).toThrow();
  world.recovery.removeTemporary('assets', name); world.recovery.removeTemporary('manifests', manifest);
  expect(readFileSync(join(assets, original.hash), 'utf8')).toBe('original'); expect(readFileSync(join(assets, 'unrecognized.tmp'), 'utf8')).toBe('keep');
});

it('retains immutable recovery events through a schema-5 upgrade', () => {
  const worldId = world.worldInstanceId, folder = world.folder; const checkpoint = world.checkpoint(); world.close();
  const db = new Database(join(folder, 'world.sqlite')); db.exec('DROP TRIGGER immutable_recovery_update; DROP TRIGGER immutable_recovery_delete; DROP TABLE recovery_events; PRAGMA user_version = 5'); db.close();
  world = WorldRepository.open(folder, worldId); expect(world.schemaVersion).toBe(6); expect(world.historicalState(world.revision)).toEqual(checkpoint);
  const op = begin('job'); world.close(); const inspect = new Database(join(folder, 'world.sqlite'));
  try { expect(() => inspect.exec('UPDATE recovery_events SET sequence = 7')).toThrow('Immutable'); expect(() => inspect.exec('DELETE FROM recovery_events')).toThrow('Immutable'); }
  finally { inspect.close(); world = WorldRepository.open(folder, worldId); }
  expect(world.recovery.get(op.operationId)).toEqual(op);
});



it('retries verified asset imports and can register published bytes after the source disappears', () => {
  const source = join(root, 'import'); writeFileSync(source, 'saved import');
  const expected = { hash: createHash('sha256').update('saved import').digest('hex'), byteLength: 12 };
  const op = world.beginAssetImport(id(), source, expected); reopen();
  expect(world.recovery.report().operations[0]!.state.phase).toBe('copy-original');
  expect(world.resumeAssetImport(op.operationId, 0)).toEqual(expected);
  expect(world.originalAsset(expected.hash)).toEqual(expected);
  const second = world.beginAssetImport(id(), source, expected); unlinkSync(source); reopen();
  expect(world.resumeAssetImport(second.operationId, 0)).toEqual(expected);
  expect(world.recovery.get(second.operationId)!.status).toBe('complete');
  const changed = join(root, 'changed'); writeFileSync(changed, 'changed');
  const badExpected = { hash: createHash('sha256').update('expected').digest('hex'), byteLength: 8 };
  const bad = world.beginAssetImport(id(), changed, badExpected);
  expect(() => world.resumeAssetImport(bad.operationId, 0)).toThrow('source changed');
  expect(world.recovery.get(bad.operationId)!.status).toBe('ready'); expect(world.originalAsset(badExpected.hash)).toBeUndefined();
});

it('rejects cleanup through redirected internal directories and preserves outside files', () => {
  const assets = join(world.folder, 'assets', 'sha256'), parked = join(world.folder, 'assets', 'parked');
  const outside = join(root, 'outside'); mkdirSync(outside); const name = `.ingest-${id()}.tmp`; writeFileSync(join(outside, name), 'keep');
  renameSync(assets, parked); symlinkSync(outside, assets, process.platform === 'win32' ? 'junction' : 'dir');
  try { expect(() => world.recovery.report()).toThrow('Unsafe'); expect(() => world.recovery.removeTemporary('assets', name)).toThrow('Unsafe'); expect(readFileSync(join(outside, name), 'utf8')).toBe('keep'); }
  finally { rmSync(assets); renameSync(parked, assets); }
});

it('allows explicit discard after an unacknowledged rejection but never discards a committed command', () => {
  const op = begin(); const pending = world.recovery.prepareCommand(op.operationId, 0, command(10, op.groupId!));
  expect(() => world.executeRecoveryCommand(op.operationId, pending.sequence, () => { throw new Error('policy rejected'); })).toThrow('policy rejected');
  const ready = world.recovery.discardUncommittedCommand(op.operationId, pending.sequence);
  const next = world.recovery.prepareCommand(op.operationId, ready.sequence, command(10, op.groupId!));
  world.executeRecoveryCommand(op.operationId, next.sequence, handler);
  expect(() => world.recovery.discardUncommittedCommand(op.operationId, next.sequence)).toThrow('uncommitted');
});

const childBootstrap = `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith('./') || specifier.startsWith('../')) return next(specifier + '.ts', context);
      throw error;
    }
  }});
  const { WorldRepository } = await import(${JSON.stringify(new URL('../../packages/persistence/src/repositories.ts', import.meta.url).href)});
  const { default: Database } = await import('better-sqlite3');
`;
it.each(['before-commit', 'after-commit'])('recovers an abrupt process exit %s without rerunning acknowledged effects', mode => {
  const op = begin(); const pending = world.recovery.prepareCommand(op.operationId, 0, command(12, op.groupId!, false));
  const folder = world.folder, worldId = world.worldInstanceId, revision = world.revision; world.close();
  const child = spawnSync(process.execPath, ['--experimental-transform-types', '--input-type=module', '-e', childBootstrap + `
    const mode = process.argv[3];
    const world = WorldRepository.open(process.argv[1], process.argv[2]);
    const original = Database.prototype.prepare;
    Database.prototype.prepare = function(sql) {
      if (mode === 'before-commit' && sql.startsWith('INSERT INTO command_journal')) process.exit(42);
      return original.call(this, sql);
    };
    world.executeRecoveryCommand(process.argv[4], 1, (reader, command) => {
      const reference = { kind: 'entity', recordId: command.payload.entityId };
      return { changes: [{ reference, value: { documentVersion: 1, json: JSON.stringify({ ...JSON.parse(reader.get(reference).json), hp: command.payload.hp }) },
        links: reader.linksFrom(reference), assets: reader.assetsFor(reference) }] };
    });
    process.exit(43);
  `, folder, worldId, mode, op.operationId], { encoding: 'utf8', timeout: 40_000 });
  world = WorldRepository.open(folder, worldId);
  expect(child.status, child.stderr).toBe(mode === 'before-commit' ? 42 : 43);
  expect(world.recovery.report().operations[0]!.disposition).toBe(mode === 'before-commit' ? 'retry-command' : 'settle-outcome');
  expect(world.revision).toBe(revision + (mode === 'after-commit' ? 1 : 0));
  let calls = 0; world.executeRecoveryCommand(op.operationId, pending.sequence, (reader, cmd) => { calls++; return handler(reader, cmd); });
  expect(calls).toBe(mode === 'before-commit' ? 1 : 0); expect(world.revision).toBe(revision + 1);
  expect(JSON.parse(world.get(heroRef)!.json).hp).toBe(12);
}, 60_000);

it.each(['before-publication', 'after-publication'])('resumes an interrupted original import %s', mode => {
  const source = join(root, 'import'); writeFileSync(source, 'recovered bytes');
  const expected = { hash: createHash('sha256').update('recovered bytes').digest('hex'), byteLength: 15 };
  const op = world.beginAssetImport(id(), source, expected), folder = world.folder, worldId = world.worldInstanceId; world.close();
  const child = spawnSync(process.execPath, ['--experimental-transform-types', '--input-type=module', '-e', childBootstrap + `
    const fs = await import('node:fs'); const { syncBuiltinESMExports } = await import('node:module');
    const world = WorldRepository.open(process.argv[1], process.argv[2]);
    if (process.argv[3] === 'before-publication') { fs.default.renameSync = () => process.exit(42); syncBuiltinESMExports(); }
    const original = Database.prototype.prepare;
    Database.prototype.prepare = function(sql) {
      if (process.argv[3] === 'after-publication' && sql.startsWith('INSERT INTO original_assets')) process.exit(43);
      return original.call(this, sql);
    };
    world.resumeAssetImport(process.argv[4], 0);
  `, folder, worldId, mode, op.operationId], { encoding: 'utf8', timeout: 40_000 });
  world = WorldRepository.open(folder, worldId);
  expect(child.status, child.stderr).toBe(mode === 'before-publication' ? 42 : 43);
  expect(world.originalAsset(expected.hash)).toBeUndefined(); expect(world.recovery.get(op.operationId)!.status).toBe('ready');
  if (mode === 'after-publication') unlinkSync(source);
  else expect(world.recovery.report().temporaryFiles).toHaveLength(1);
  expect(world.resumeAssetImport(op.operationId, 0)).toEqual(expected); expect(world.recovery.get(op.operationId)!.status).toBe('complete');
}, 60_000);


it('orders trusted recovery maintenance with commands and preserves committed publication and replay', async () => {
  const published: number[] = []; const authority = new CommandAuthority(world, handlers, revision => published.push(revision));
  const op = begin(), cmd = command(10, op.groupId!, false);
  const prepared = authority.maintenance(() => world.recovery.prepareCommand(op.operationId, 0, cmd));
  const committed = authority.execute(cmd);
  const settled = authority.maintenance(() => world.recovery.settleCommand(op.operationId, 1));
  expect((await prepared).status).toBe('command'); expect((await committed).ok).toBe(true); expect((await settled).outcome?.ok).toBe(true);
  expect((await authority.execute(cmd)).ok).toBe(true); expect(published).toEqual([world.revision]);
  await expect(authority.maintenance(() => Promise.resolve('invalid'))).rejects.toThrow('synchronous');
  expect((await authority.maintenance(() => world.recovery.report())).openActions).toHaveLength(1);
});
