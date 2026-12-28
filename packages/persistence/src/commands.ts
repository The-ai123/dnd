import type Database from 'better-sqlite3';
import { guardLifecycleChanges, validateLifecycle } from './lifecycle';
import { guardActionSize, historyPlan } from './session-history';
import { idSchema, revisionSchema, worldCommandSchema, type CommandExecution, type CommandHandler,
  type CommandReader, type IpcResponse, type RecordReference, type WorldCommand } from '@dnd/contracts';

export const commandMigration = (db: Database.Database): void => {
  db.exec(`
    CREATE TABLE world_revision (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), revision INTEGER NOT NULL) STRICT;
    INSERT INTO world_revision VALUES (1, 0);
    CREATE TABLE command_outcomes (
      commandId TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL CHECK(json_valid(response))
    ) STRICT;
    CREATE TABLE command_journal (
      revision INTEGER PRIMARY KEY, commandId TEXT NOT NULL UNIQUE REFERENCES command_outcomes,
      command TEXT NOT NULL CHECK(json_valid(command)), formatVersion INTEGER NOT NULL CHECK(formatVersion = 1)
    ) STRICT;
    CREATE TABLE record_revisions (
      kind TEXT NOT NULL, recordId TEXT NOT NULL, version INTEGER NOT NULL,
      revision INTEGER NOT NULL, beforeState TEXT NOT NULL CHECK(json_valid(beforeState)),
      afterState TEXT NOT NULL CHECK(json_valid(afterState)),
      PRIMARY KEY(kind, recordId, version)
    ) STRICT;
    CREATE INDEX record_revisions_world ON record_revisions(revision);
    CREATE TRIGGER immutable_revisions_update BEFORE UPDATE ON record_revisions BEGIN SELECT RAISE(ABORT, 'Immutable history'); END;
    CREATE TRIGGER immutable_revisions_delete BEFORE DELETE ON record_revisions BEGIN SELECT RAISE(ABORT, 'Immutable history'); END;
    CREATE TRIGGER immutable_journal_update BEFORE UPDATE ON command_journal BEGIN SELECT RAISE(ABORT, 'Immutable history'); END;
    CREATE TRIGGER immutable_journal_delete BEFORE DELETE ON command_journal BEGIN SELECT RAISE(ABORT, 'Immutable history'); END;
    CREATE TRIGGER immutable_outcomes_update BEFORE UPDATE ON command_outcomes BEGIN SELECT RAISE(ABORT, 'Immutable outcome'); END;
    CREATE TRIGGER immutable_outcomes_delete BEFORE DELETE ON command_outcomes BEGIN SELECT RAISE(ABORT, 'Immutable outcome'); END;
  `);
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') return '{' + Object.entries(value)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
  return JSON.stringify(value);
}
export function commandFingerprint(command: WorldCommand): string {
  const { requestId: _requestId, ...identity } = command;
  return canonical(identity);
}
const key = (ref: RecordReference): string => `${ref.kind}:${ref.recordId}`;
export function currentRevision(db: Database.Database): number {
  return db.prepare('SELECT revision FROM world_revision WHERE singleton = 1').pluck().get() as number;
}
export function readerView(reader: CommandReader): CommandReader {
  return Object.freeze({ list: reader.list.bind(reader), get: reader.get.bind(reader), linksFrom: reader.linksFrom.bind(reader), assetsFor: reader.assetsFor.bind(reader) });
}
function snapshot(reader: CommandReader, ref: RecordReference): unknown {
  const record = reader.get(ref);
  return record ? { record, links: reader.linksFrom(ref), assets: reader.assetsFor(ref) } : null;
}

export function executeCommand(db: Database.Database, reader: CommandReader, worldInstanceId: string,
  input: WorldCommand, handler: CommandHandler,
  write: (record: NonNullable<ReturnType<CommandReader['get']>>, links: readonly RecordReference[], assets: readonly string[]) => void,
): CommandExecution {
  const command = worldCommandSchema.parse(input);
  if (command.worldInstanceId !== worldInstanceId) throw new Error('World mismatch');
  const { requestId: _requestId, ...identity } = command;
  const fingerprint = commandFingerprint(command);
  return db.transaction(() => {
    const existing = db.prepare('SELECT fingerprint, response FROM command_outcomes WHERE commandId = ?')
      .get(command.commandId) as { fingerprint: string; response: string } | undefined;
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new Error('Command ID reused for different input');
      return { response: { ...JSON.parse(existing.response) as IpcResponse, requestId: command.requestId }, replayed: true };
    }
    if (!db.prepare('SELECT 1 FROM command_outcomes LIMIT 1').get()) db.exec(`INSERT OR IGNORE INTO record_revisions SELECT kind, recordId, version, 0, 'null',
      json_object('record', json_object('kind', kind, 'recordId', recordId, 'version', version,
        'documentVersion', documentVersion, 'json', json),
        'links', json((SELECT json_group_array(json_object('kind', targetKind, 'recordId', targetId)) FROM record_links WHERE sourceKind = records.kind AND sourceId = records.recordId)),
        'assets', json((SELECT json_group_array(hash) FROM record_asset_references WHERE kind = records.kind AND recordId = records.recordId AND version = records.version))) FROM records`);
    const conflicts = command.expectedRecordVersions.flatMap(ref => {
      const actualVersion = reader.get({ kind: ref.kind, recordId: ref.recordId })?.version ?? null;
      return actualVersion === ref.version ? [] : [{ kind: ref.kind, recordId: ref.recordId, expectedVersion: ref.version, actualVersion }];
    });
    const remember = (response: IpcResponse): CommandExecution => {
      db.prepare('INSERT INTO command_outcomes VALUES (?, ?, ?)').run(command.commandId, fingerprint, JSON.stringify(response));
      return { response, replayed: false };
    };
    if (conflicts.length) return remember({ protocolVersion: 1, requestId: command.requestId, ok: false,
      error: { code: 'VERSION_CONFLICT', message: 'Records changed; reload before retrying', conflicts } });
    // Handlers are synchronous and receive read capabilities only. No promises cross the transaction.
    const reversal = historyPlan(db, reader, command);
    const plan = reversal ? { changes: reversal } : handler(readerView(reader), structuredClone(command));
    if (!plan || !Array.isArray(plan.changes) || plan.changes.length > 1024) throw new Error('Invalid synchronous command plan');
    const changes = structuredClone(plan.changes);
    guardActionSize(db, command, changes);
    guardLifecycleChanges(reader, command, changes);
    const touched = new Set<string>();
    for (const change of changes) {
      const ref = change.reference;
      idSchema.parse(ref.recordId);
      if (touched.has(key(ref)) || !command.expectedRecordVersions.some(expected => key(expected) === key(ref))) {
        throw new Error('Each changed record requires one version expectation and one mutation');
      }
      if (change.value === null && (!reader.get(ref) || change.links?.length || change.assets?.length)) throw new Error('Invalid deletion');
      touched.add(key(ref));
    }
    const revision = revisionSchema.parse(currentRevision(db) + 1);
    const before = changes.map(change => snapshot(reader, change.reference));
    const versions = changes.map(change => revisionSchema.parse(((db.prepare(
      `SELECT MAX(version) FROM (
        SELECT version FROM record_revisions WHERE kind = ? AND recordId = ?
        UNION ALL SELECT version FROM record_asset_versions WHERE kind = ? AND recordId = ?
      )`).pluck()
      .get(change.reference.kind, change.reference.recordId, change.reference.kind, change.reference.recordId) as number | null) ?? -1) + 1));
    // Deferred checks permit links between records created/deleted together; COMMIT checks the final graph.
    db.pragma('defer_foreign_keys = ON');
    changes.forEach((change, i) => {
      const ref = change.reference;
      if (change.value === null) db.prepare('DELETE FROM records WHERE kind = ? AND recordId = ?').run(ref.kind, ref.recordId);
      else write({ kind: ref.kind, recordId: ref.recordId, documentVersion: change.value.documentVersion,
        json: change.value.json, version: versions[i]! }, [], change.assets ?? []);
    });
    changes.forEach(change => {
      if (change.value !== null) {
        const insert = db.prepare('INSERT INTO record_links VALUES (?, ?, ?, ?)');
        for (const target of change.links ?? []) insert.run(change.reference.kind, change.reference.recordId, target.kind, target.recordId);
      }
    });
    validateLifecycle(reader);
    changes.forEach((change, i) => db.prepare('INSERT INTO record_revisions VALUES (?, ?, ?, ?, ?, ?)')
      .run(change.reference.kind, change.reference.recordId, versions[i], revision, JSON.stringify(before[i]), JSON.stringify(snapshot(reader, change.reference))));
    db.prepare('UPDATE world_revision SET revision = ? WHERE singleton = 1').run(revision);
    const result = remember({ protocolVersion: 1, requestId: command.requestId, ok: true,
      result: { type: 'committed', commandId: command.commandId, worldInstanceId, revision } });
    db.prepare('INSERT INTO command_journal VALUES (?, ?, ?, 1)').run(revision, command.commandId, JSON.stringify(identity));
    return result;
  })();
}
