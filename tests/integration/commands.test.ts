import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorldRepository } from '@dnd/persistence';
import { CommandAuthority } from '@dnd/engine';
import type { CommandPlan, WorldCommand } from '@dnd/contracts';

let root: string;
let world: WorldRepository;
const campaign = { kind: 'campaign', recordId: randomUUID() } as const;
const session = { kind: 'session', recordId: randomUUID() } as const;
const entity = { kind: 'entity', recordId: randomUUID() } as const;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dnd-commands-'));
  world = WorldRepository.open(join(root, 'world'), randomUUID(), true);
  world.write({ ...campaign, version: 0, documentVersion: 1, json: '{"name":"Before"}' });
});
afterEach(() => { world.close(); rmSync(root, { recursive: true, force: true }); });
function command(): WorldCommand {
  return { protocolVersion: 1, requestId: randomUUID(), commandId: randomUUID(), actorWindowRole: 'storyteller',
    worldInstanceId: world.worldInstanceId, operation: 'session.create', payload: { sessionId: session.recordId, campaignId: campaign.recordId },
    expectedRecordVersions: [{ ...campaign, version: 0 }, { ...session, version: null }, { ...entity, version: null }] };
}
function plan(assets: string[] = []): CommandPlan {
  return { changes: [
    { reference: campaign, value: { documentVersion: 1, json: '{"name":"After"}' }, links: [session] },
    { reference: session, value: { documentVersion: 1, json: '{"fixture":true}' }, links: [campaign] },
    { reference: entity, value: { documentVersion: 1, json: '{"hp":12}' }, assets },
  ] };
}
it('atomically commits linked creations, current records, immutable before/after history and original references', () => {
  const input = join(root, 'original'); writeFileSync(input, 'kept forever');
  const asset = world.importAsset(input);
  const cmd = command();
  const result = world.execute(cmd, () => plan([asset.hash]));
  expect(result.response).toMatchObject({ ok: true, result: { type: 'committed', revision: 1 } });
  expect(world.get(campaign)).toMatchObject({ version: 1, json: '{"name":"After"}' });
  expect(world.linksFrom(campaign)).toEqual([session]);
  expect(world.linksFrom(session)).toEqual([campaign]);
  expect(world.history(campaign)).toHaveLength(2);
  const history = world.history(campaign)[1]!;
  expect(JSON.parse(history.beforeState).record.json).toBe('{"name":"Before"}');
  expect(JSON.parse(history.afterState).links).toEqual([session]);
  expect(JSON.parse(world.history(entity)[0]!.afterState).assets).toEqual([asset.hash]);
  expect(world.project(reader => reader.get(entity))).toMatchObject({ worldInstanceId: world.worldInstanceId, revision: 1, value: { version: 0 } });
  expect(() => world.write({ ...campaign, version: 2, documentVersion: 1, json: '{}' })).toThrow(/command execution/);
  world.close(); world = WorldRepository.open(join(root, 'world'), cmd.worldInstanceId);
  const replay = world.execute({ ...cmd, requestId: randomUUID() }, () => { throw new Error('Never rerun'); });
  expect(replay.replayed).toBe(true);
  expect(replay.response).toMatchObject({ ok: true, result: { revision: 1 } });
  expect(world.referencedAssets()).toEqual([asset]);
});

it('rolls back all state/history/assets on bad links, corrupt assets, invalid payload or uncovered changes', () => {
  const cmd = command();
  const missing = { kind: 'entity', recordId: randomUUID() } as const;
  expect(() => world.execute(cmd, () => ({ changes: [...plan().changes, { reference: missing, value: { documentVersion: 1, json: '{}' } }] }))).toThrow(/expectation/);
  expect(() => world.execute(cmd, () => ({ changes: plan().changes.map((change, i) => i === 2 ? { ...change, links: [missing] } : change) }))).toThrow(/FOREIGN KEY/);
  expect(() => world.execute(cmd, () => ({ changes: plan().changes.map((change, i) => i === 2 ? { ...change, assets: ['a'.repeat(64)] } : change) }))).toThrow(/not registered/);
  expect(() => world.execute(cmd, () => ({ changes: plan().changes.map((change, i) => i === 2 ? { ...change, value: { documentVersion: 1, json: '{' } } : change) }))).toThrow(/json_valid/);
  expect(world.get(campaign)?.version).toBe(0);
  expect(world.get(session)).toBeUndefined(); expect(world.history(campaign)).toEqual([]);
  expect(world.revision).toBe(0); expect(world.referencedAssets()).toEqual([]);
  expect(world.execute(cmd, () => plan()).response.ok).toBe(true);
});

it('durably returns the original conflict and refuses altered input or another world', () => {
  const cmd = command();
  const stale = { ...cmd, expectedRecordVersions: cmd.expectedRecordVersions.map(ref => ref.kind === 'campaign' ? { ...ref, version: 9 } : ref) };
  const result = world.execute(stale, () => { throw new Error('Not called'); });
  expect(result.response).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT', conflicts: [{ expectedVersion: 9, actualVersion: 0 }] } });
  expect(() => world.execute(cmd, () => plan())).toThrow(/reused/);
  world.execute({ ...cmd, commandId: randomUUID() }, () => plan());
  expect(world.execute({ ...stale, requestId: randomUUID() }, () => { throw new Error('Not called'); }).response).toMatchObject({ ok: false, error: { conflicts: [{ actualVersion: 0 }] } });
  expect(world.revision).toBe(1);
  expect(() => world.execute({ ...cmd, worldInstanceId: randomUUID() }, () => plan())).toThrow(/World mismatch/);
});

it('serializes duplicate commands and publishes only committed outcomes, recovering publication failures by query', async () => {
  const cmd = command(); let calls = 0; const revisions: number[] = [];
  const authority = new CommandAuthority(world, { 'session.create': () => { calls++; return plan(); } }, revision => {
    expect(world.get(campaign)?.version).toBe(1); revisions.push(revision); throw new Error('Disconnected subscriber');
  });
  const responses = await Promise.all(Array.from({ length: 8 }, () => authority.execute({ ...cmd, requestId: randomUUID() })));
  expect(responses.every(response => response.ok)).toBe(true); expect(calls).toBe(1); expect(revisions).toEqual([1]);
  expect(await authority.query(reader => reader.get(campaign)?.version)).toMatchObject({ revision: 1, value: 1 });
  expect(await authority.execute({ ...cmd, commandId: randomUUID() })).toMatchObject({ ok: false, error: { code: 'VERSION_CONFLICT' } });
  expect(revisions).toEqual([1]);
  expect(await authority.execute({ ...cmd, actorWindowRole: 'player' })).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
  expect(await new CommandAuthority(world, {}).execute(cmd)).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_OPERATION' } });
});

it('retains deletion history and assets, rejects dangling links and never reuses versions on recreation', () => {
  const cmd = command(); world.execute(cmd, () => plan());
  const complete = { ...cmd, commandId: randomUUID(), operation: 'session.complete' as const, sessionId: session.recordId, payload: {},
    expectedRecordVersions: [{ ...session, version: 0 }, { ...entity, version: 0 }, { ...campaign, version: 1 }] };
  expect(() => world.execute(complete, () => ({ changes: [{ reference: session, value: null }] }))).toThrow(/FOREIGN KEY/);
  world.execute(complete, () => ({ changes: [{ reference: session, value: null }, { reference: campaign, value: { documentVersion: 1, json: '{}' } }] }));
  expect(world.get(session)).toBeUndefined(); expect(JSON.parse(world.history(session)[1]!.afterState)).toBeNull();
  world.execute({ ...cmd, commandId: randomUUID(), expectedRecordVersions: [{ ...session, version: null }, { ...campaign, version: 2 }] },
    () => ({ changes: [{ reference: session, value: { documentVersion: 1, json: '{}' } }] }));
  expect(world.get(session)?.version).toBe(2); expect(world.history(session).map(row => row.version)).toEqual([0, 1, 2]);
});

it.each(['before-commit', 'after-commit'])('recovers a process exit %s with exactly one durable command outcome', mode => {
  const cmd = command(); const proposed = plan(); const folder = world.folder;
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
    const original = Database.prototype.prepare;
    Database.prototype.prepare = function(sql) {
      if (process.argv[2] === 'before-commit' && sql.startsWith('INSERT INTO command_journal')) process.exit(42);
      return original.call(this, sql);
    };
    const command = JSON.parse(process.argv[3]);
    const world = WorldRepository.open(process.argv[1], command.worldInstanceId);
    world.execute(command, () => JSON.parse(process.argv[4]));
    process.exit(43);
  `, folder, mode, JSON.stringify(cmd), JSON.stringify(proposed)], { encoding: 'utf8', timeout: 30_000 });
  world = WorldRepository.open(folder, cmd.worldInstanceId);
  expect(child.status, child.stderr).toBe(mode === 'before-commit' ? 42 : 43);
  expect(world.revision).toBe(mode === 'before-commit' ? 0 : 1);
  if (mode === 'before-commit') { expect(world.get(session)).toBeUndefined(); expect(world.history(campaign)).toEqual([]); }
  let calls = 0;
  const result = world.execute({ ...cmd, requestId: randomUUID() }, () => { calls++; return proposed; });
  expect(result.response).toMatchObject({ ok: true, result: { revision: 1 } });
  expect(calls).toBe(mode === 'before-commit' ? 1 : 0); expect(world.revision).toBe(1);
  expect(world.history(campaign)).toHaveLength(2);
  world.close();
  const db = new Database(join(folder, 'world.sqlite'));
  try {
    expect(db.prepare('SELECT COUNT(*) FROM command_outcomes').pluck().get()).toBe(1);
    expect(db.prepare('SELECT COUNT(*) FROM command_journal').pluck().get()).toBe(1);
    expect(() => db.prepare('DELETE FROM record_revisions').run()).toThrow(/Immutable/);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  } finally { db.close(); world = WorldRepository.open(folder, cmd.worldInstanceId); }
}, 40_000);

it('adopts legacy payloads, links and assets once and preserves historical originals after replacement and deletion', () => {
  const input = join(root, 'original'); writeFileSync(input, 'original');
  const asset = world.importAsset(input);
  world.write({ ...entity, version: 5, documentVersion: 2, json: '{"legacy":true}' }, [campaign], [asset.hash]);
  const cmd = command();
  cmd.expectedRecordVersions = cmd.expectedRecordVersions.map(ref => ref.kind === 'entity' ? { ...ref, version: 5 } : ref);
  world.execute(cmd, () => plan());
  expect(world.history(entity).map(row => row.version)).toEqual([5, 6]);
  const baseline = JSON.parse(world.history(entity)[0]!.afterState);
  expect(baseline).toMatchObject({ record: { documentVersion: 2, json: '{"legacy":true}' }, links: [campaign], assets: [asset.hash] });
  expect(world.assetsFor(entity, 5)).toEqual([asset.hash]); expect(world.assetsFor(entity)).toEqual([]);
  world.execute({ ...cmd, commandId: randomUUID(), operation: 'session.complete', sessionId: session.recordId, payload: {},
    expectedRecordVersions: [{ ...session, version: 0 }, { ...entity, version: 6 }] }, () => ({ changes: [{ reference: entity, value: null }] }));
  expect(world.get(entity)).toBeUndefined(); expect(world.referencedAssets()).toEqual([asset]);
  expect(JSON.parse(world.history(entity)[2]!.beforeState).record.version).toBe(6);
});

it('rejects corrupt published assets and asynchronous plans without acknowledging or publishing changes', async () => {
  const input = join(root, 'original'); writeFileSync(input, 'correct');
  const asset = world.importAsset(input);
  const path = join(world.folder, 'assets', 'sha256', asset.hash); writeFileSync(path, 'corrupt');
  const cmd = command();
  expect(() => world.execute(cmd, () => plan([asset.hash]))).toThrow(/hash mismatch/);
  expect(world.revision).toBe(0); expect(world.history(campaign)).toEqual([]);
  expect(() => world.execute(cmd, () => Promise.resolve(plan()) as unknown as CommandPlan)).toThrow(/synchronous/);
  expect(() => world.project(async reader => reader.get(campaign))).toThrow(/synchronous/);
  const notifications: number[] = [];
  const authority = new CommandAuthority(world, { 'session.create': () => plan([asset.hash]) }, revision => notifications.push(revision));
  expect(await authority.execute(cmd)).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  expect(notifications).toEqual([]); expect(world.get(campaign)?.version).toBe(0);
  writeFileSync(path, 'correct');
  expect(await authority.execute(cmd)).toMatchObject({ ok: true, result: { revision: 1 } });
  expect(notifications).toEqual([1]);
});

it('assigns versions above all retained legacy asset versions and cannot override a change reference with value fields', () => {
  const input = join(root, 'original'); writeFileSync(input, 'historical');
  const asset = world.importAsset(input);
  world.write({ ...entity, version: 8, documentVersion: 1, json: '{}' }, [], [asset.hash]);
  world.write({ ...entity, version: 5, documentVersion: 1, json: '{}' });
  const cmd = command();
  cmd.expectedRecordVersions = cmd.expectedRecordVersions.map(ref => ref.kind === 'entity' ? { ...ref, version: 5 } : ref);
  const otherId = randomUUID();
  world.execute(cmd, () => ({ changes: plan().changes.map(change => change.reference.kind === 'entity'
    ? { ...change, value: { documentVersion: 1, json: '{}', recordId: otherId, version: 123 } } : change) }));
  expect(world.get(entity)?.version).toBe(9);
  expect(world.get({ kind: 'entity', recordId: otherId })).toBeUndefined();
  expect(world.assetsFor(entity, 8)).toEqual([asset.hash]);
});
