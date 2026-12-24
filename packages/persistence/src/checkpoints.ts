import type Database from 'better-sqlite3';
import { revisionSchema, type CommandRecord, type RecordReference } from '@dnd/contracts';
import { currentRevision } from './commands';

export interface HistoricalRecord { record: CommandRecord; links: RecordReference[]; assets: string[] }
export interface WorldCheckpoint { formatVersion: 1; worldInstanceId: string; revision: number; records: HistoricalRecord[] }
export const checkpointMigration = (db: Database.Database): void => {
  db.exec(`
    CREATE TABLE world_checkpoints (
      revision INTEGER PRIMARY KEY CHECK(revision >= 0),
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
    ) STRICT;
    CREATE TRIGGER immutable_checkpoints_update BEFORE UPDATE ON world_checkpoints BEGIN SELECT RAISE(ABORT, 'Immutable checkpoint'); END;
    CREATE TRIGGER immutable_checkpoints_delete BEFORE DELETE ON world_checkpoints BEGIN SELECT RAISE(ABORT, 'Immutable checkpoint'); END;
  `);
};
const key = (record: RecordReference) => record.kind + ':' + record.recordId;

/** Caller holds a consistent transaction. Only acknowledged revisions are addressable. */
export function reconstruct(db: Database.Database, worldInstanceId: string, revision: number): WorldCheckpoint {
  revisionSchema.parse(revision);
  if (revision > currentRevision(db)) throw new Error('Historical revision is in the future');
  // Legacy/bootstrap values are mutable until B04 captures their revision-zero baseline.
  if (!db.prepare('SELECT 1 FROM command_outcomes LIMIT 1').get()) throw new Error('History has not adopted a durable baseline');
  const checkpoint = db.prepare('SELECT revision, snapshot FROM world_checkpoints WHERE revision <= ? ORDER BY revision DESC LIMIT 1')
    .get(revision) as { revision: number; snapshot: string } | undefined;
  const records = new Map<string, HistoricalRecord>();
  if (checkpoint) {
    const saved = JSON.parse(checkpoint.snapshot) as WorldCheckpoint;
    if (saved.formatVersion !== 1 || saved.worldInstanceId !== worldInstanceId || saved.revision !== checkpoint.revision) throw new Error('Invalid checkpoint identity');
    for (const entry of saved.records) records.set(key(entry.record), entry);
  }
  const rows = db.prepare(`SELECT kind, recordId, afterState FROM record_revisions
    WHERE revision > ? AND revision <= ? ORDER BY revision, kind, recordId, version`)
    .all(checkpoint?.revision ?? -1, revision) as { kind: RecordReference['kind']; recordId: string; afterState: string }[];
  for (const row of rows) {
    const after = JSON.parse(row.afterState) as HistoricalRecord | null;
    if (after === null) records.delete(key(row)); else records.set(key(row), after);
  }
  return { formatVersion: 1, worldInstanceId, revision,
    records: [...records.values()].sort((a, b) => key(a.record).localeCompare(key(b.record))) };
}

export function saveCheckpoint(db: Database.Database, worldInstanceId: string): WorldCheckpoint {
  const snapshot = reconstruct(db, worldInstanceId, currentRevision(db));
  db.prepare('INSERT OR IGNORE INTO world_checkpoints VALUES (?, ?)').run(snapshot.revision, JSON.stringify(snapshot));
  return snapshot;
}
