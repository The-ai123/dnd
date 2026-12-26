import type Database from 'better-sqlite3';
import { DomainRejection, sessionDocumentSchema, type CommandReader, type RecordChange,
  type RecordReference, type WorldCommand } from '@dnd/contracts';
import type { HistoricalRecord } from './checkpoints';

export const SESSION_UNDO_LIMIT = 100;
const key = (r: RecordReference) => `${r.kind}:${r.recordId}`;
function reject(message: string): never { throw new DomainRejection(message); }
interface Entry { revision: number; command: WorldCommand }
export interface SessionActionGroup {
  groupId: string; revisions: number[]; final: boolean; state: 'applied' | 'undone' | 'invalidated';
  reversible: boolean;
}
export interface SessionHistory {
  groups: SessionActionGroup[]; undoGroupId: string | null; redoGroupId: string | null; sealedAt: number | null;
}
function entries(db: Database.Database): Entry[] {
  return (db.prepare('SELECT revision, command FROM command_journal ORDER BY revision').all() as
    { revision: number; command: string }[]).map(e => ({ revision: e.revision, command: JSON.parse(e.command) }));
}
function belongs(command: WorldCommand, sessionId: string): boolean {
  return 'sessionId' in command && command.sessionId === sessionId;
}
/** Derived exclusively from immutable acknowledged events; no separate cursor can drift on restart. */
export function sessionHistory(db: Database.Database, sessionId: string): SessionHistory {
  const groups: SessionActionGroup[] = [], applied: SessionActionGroup[] = [], redo: SessionActionGroup[] = [];
  let sealedAt: number | null = null;
  for (const { revision, command } of entries(db)) {
    if (!belongs(command, sessionId)) continue;
    if (command.operation === 'session.complete') { sealedAt = revision; continue; }
    if (command.operation === 'session.undo') {
      const group = applied.pop(); if (group) { group.state = 'undone'; redo.push(group); } continue;
    }
    if (command.operation === 'session.redo') {
      const group = redo.pop(); if (group) { group.state = 'applied'; applied.push(group); } continue;
    }
    const groupId = command.action?.groupId ?? command.commandId;
    let group = groups.find(g => g.groupId === groupId);
    if (!group) {
      for (const future of redo) future.state = 'invalidated';
      redo.length = 0;
      group = { groupId, revisions: [], final: true, state: 'applied', reversible: command.operation !== 'session.include' };
      groups.push(group); applied.push(group);
    }
    group.revisions.push(revision); group.final = command.action?.final ?? true;
  }
  const eligible = new Set(groups.slice(-SESSION_UNDO_LIMIT));
  const undo = applied.at(-1), next = redo.at(-1);
  return { groups, sealedAt,
    undoGroupId: sealedAt === null && undo?.final && undo.reversible && eligible.has(undo) ? undo.groupId : null,
    redoGroupId: sealedAt === null && next && eligible.has(next) ? next.groupId : null };
}

/** Runs within executeCommand's transaction before any write, including trusted-handler writes. */
export function historyPlan(db: Database.Database, reader: CommandReader, command: WorldCommand): readonly RecordChange[] | undefined {
  if (!('sessionId' in command) || !command.sessionId) return;
  const session = reader.get({ kind: 'session', recordId: command.sessionId });
  if (!session) reject('Session does not exist');
  const parsed = sessionDocumentSchema.safeParse(JSON.parse(session.json));
  if (!parsed.success) return; // Legacy B04 synthetic handlers have no gameplay history policy.
  if (parsed.data.status !== 'in-progress') reject('Every completed-session field is frozen');
  if (!command.expectedRecordVersions.some(e => e.kind === 'session' && e.recordId === command.sessionId && e.version === session.version)) reject('Current session version is required');
  const history = sessionHistory(db, command.sessionId);
  const open = history.groups.find(g => !g.final);
  const reversing = command.operation === 'session.undo' || command.operation === 'session.redo';
  if (open && (reversing || command.action?.groupId !== open.groupId)) reject('Finish the pending action before another session action or completion');
  if (!reversing) {
    if (command.operation !== 'session.complete') {
      const existing = history.groups.find(g => g.groupId === (command.action?.groupId ?? command.commandId));
      if (existing && (existing.final || existing.revisions.length >= 256)) reject('Action group is closed or reached its phase limit');
      if (existing?.revisions.length === 255 && command.action?.final !== true) reject('The last permitted phase must finish the action');
    }
    return;
  }
  const undo = command.operation === 'session.undo';
  const selected = undo ? history.undoGroupId : history.redoGroupId;
  if (!selected || selected !== command.payload.groupId) reject('Only the eligible history cursor group can be reversed');
  const group = history.groups.find(g => g.groupId === selected)!;
  const events = entries(db);
  const sources = events.filter(e => group.revisions.includes(e.revision));
  const dependencies = new Map<string, RecordReference>();
  for (const source of sources) for (const dep of source.command.expectedRecordVersions) dependencies.set(key(dep), dep);
  const changes = new Map<string, { reference: RecordReference; before: HistoricalRecord | null; after: HistoricalRecord | null }>();
  for (const revision of group.revisions) {
    const rows = db.prepare('SELECT kind, recordId, beforeState, afterState FROM record_revisions WHERE revision = ?').all(revision) as
      (RecordReference & { beforeState: string; afterState: string })[];
    for (const row of rows) {
      const reference = { kind: row.kind, recordId: row.recordId };
      dependencies.set(key(reference), reference);
      const previous = changes.get(key(reference));
      changes.set(key(reference), { reference, before: previous ? previous.before : JSON.parse(row.beforeState), after: JSON.parse(row.afterState) });
    }
  }
  // Revision provenance catches external ABA changes even when their resulting document is identical.
  for (const dep of dependencies.values()) {
    const newer = db.prepare(`SELECT DISTINCT revision FROM record_revisions WHERE kind = ? AND recordId = ? AND revision > ?`)
      .pluck().all(dep.kind, dep.recordId, group.revisions[0]!) as number[];
    if (newer.some(revision => !belongs(events.find(e => e.revision === revision)!.command, command.sessionId!))) {
      reject('History conflicts with a newer external change; create a corrective action against current state');
    }
  }
  const comparable = (entry: HistoricalRecord | null) => entry ? JSON.stringify({
    documentVersion: entry.record.documentVersion, json: entry.record.json,
    links: [...entry.links].sort((a, b) => key(a).localeCompare(key(b))), assets: [...entry.assets].sort(),
  }) : 'null';
  for (const change of changes.values()) {
    if ((undo ? change.before : change.after) !== null) continue;
    const incoming = db.prepare('SELECT sourceKind AS kind, sourceId AS recordId FROM record_links WHERE targetKind = ? AND targetId = ?')
      .all(change.reference.kind, change.reference.recordId) as RecordReference[];
    for (const source of incoming) {
      const sourceChange = changes.get(key(source));
      const finalSource = sourceChange ? (undo ? sourceChange.before : sourceChange.after) : undefined;
      if (finalSource === undefined || finalSource?.links.some(link => key(link) === key(change.reference))) {
        reject('History conflicts with a newer dependent reference; create a corrective action against current state');
      }
    }
  }
  return [...changes.values()].map(({ reference, before, after }) => {
    const record = reader.get(reference);
    const current = record ? { record, links: reader.linksFrom(reference), assets: reader.assetsFor(reference) } : null;
    if (comparable(current) !== comparable(undo ? after : before)) reject('History dependencies no longer match; create a corrective action');
    const target = undo ? before : after;
    return { reference, value: target ? { documentVersion: target.record.documentVersion, json: target.record.json } : null,
      links: target?.links ?? [], assets: target?.assets ?? [] };
  });
}

export function guardActionSize(db: Database.Database, command: WorldCommand, changes: readonly RecordChange[]): void {
  if (!command.action || !('sessionId' in command)) return;
  const previous = db.prepare(`SELECT DISTINCT kind, recordId FROM record_revisions JOIN command_journal USING (revision)
    WHERE json_extract(command, '$.sessionId') = ? AND json_extract(command, '$.action.groupId') = ?`)
    .all(command.sessionId, command.action.groupId) as RecordReference[];
  if (new Set([...previous, ...changes.map(c => c.reference)].map(key)).size > 1024) reject('Action group exceeds the reversible record limit');
}
