import type Database from 'better-sqlite3';
import { idSchema, revisionSchema, worldCommandSchema, type IpcResponse, type WorldCommand } from '@dnd/contracts';
import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { commandFingerprint } from './commands';
import { sessionHistory } from './session-history';

export const recoveryMigration = (db: Database.Database): void => {
  db.exec(`
    CREATE TABLE recovery_events (
      operationId TEXT NOT NULL, sequence INTEGER NOT NULL CHECK(sequence >= 0),
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), PRIMARY KEY(operationId, sequence)
    ) STRICT;
    CREATE TRIGGER immutable_recovery_update BEFORE UPDATE ON recovery_events BEGIN SELECT RAISE(ABORT, 'Immutable recovery event'); END;
    CREATE TRIGGER immutable_recovery_delete BEFORE DELETE ON recovery_events BEGIN SELECT RAISE(ABORT, 'Immutable recovery event'); END;
  `);
};

export type RecoveryState = {
  formatVersion: 1; operationId: string; sequence: number;
  kind: 'action' | 'job' | 'import' | 'filesystem';
  status: 'ready' | 'choice' | 'command' | 'complete' | 'cancelled';
  phase: string; data: unknown;
  sessionId: string | null; groupId: string | null;
  command: WorldCommand | null; outcome: IpcResponse | null;
};
export type RecoveryProgress = Pick<RecoveryState, 'phase' | 'data'> & { status: 'ready' | 'choice' | 'complete' | 'cancelled' };

function json(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined || encoded.length > 4 * 1024 * 1024) throw new Error('Invalid or oversized recovery data');
  // Reject values that JSON silently discards or changes (including undefined/NaN).
  const check = (v: unknown): void => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v)) return;
    if (Array.isArray(v)) { for (const item of v) check(item); return; }
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { for (const item of Object.values(v)) check(item); return; }
    throw new Error('Recovery data must be JSON');
  };
  check(value); return encoded;
}
function phase(value: string): void {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)) throw new Error('Invalid recovery phase');
}

/** Authority-only, on the same serial queue as commands. No renderer paths or callbacks are persisted. */
export class WorldRecovery {
  constructor(private readonly db: Database.Database, private readonly worldInstanceId: string, private readonly folder: string) {}

  get(operationId: string): RecoveryState | undefined {
    const row = this.db.prepare('SELECT snapshot FROM recovery_events WHERE operationId = ? ORDER BY sequence DESC LIMIT 1')
      .pluck().get(idSchema.parse(operationId)) as string | undefined;
    return row === undefined ? undefined : JSON.parse(row) as RecoveryState;
  }

  history(operationId: string): RecoveryState[] {
    return (this.db.prepare('SELECT snapshot FROM recovery_events WHERE operationId = ? ORDER BY sequence').pluck()
      .all(idSchema.parse(operationId)) as string[]).map(row => JSON.parse(row) as RecoveryState);
  }

  list(): RecoveryState[] {
    return (this.db.prepare(`SELECT snapshot FROM recovery_events e WHERE sequence =
      (SELECT MAX(sequence) FROM recovery_events WHERE operationId = e.operationId) ORDER BY operationId`).pluck().all() as string[])
      .map(row => JSON.parse(row) as RecoveryState);
  }

  private append(state: RecoveryState): RecoveryState {
    revisionSchema.parse(state.sequence);
    this.db.prepare('INSERT INTO recovery_events VALUES (?, ?, ?)').run(state.operationId, state.sequence, json(state));
    return structuredClone(state);
  }

  private current(operationId: string, sequence: number): RecoveryState {
    if (this.db.inTransaction) throw new Error('Nested recovery mutation is forbidden');
    revisionSchema.parse(sequence);
    const state = this.get(operationId);
    if (!state || state.sequence !== sequence) throw new Error('Recovery version conflict');
    if (state.status === 'complete' || state.status === 'cancelled') throw new Error('Recovery operation is terminal');
    return state;
  }

  begin(input: Pick<RecoveryState, 'operationId' | 'kind' | 'phase' | 'data'> & { sessionId?: string; groupId?: string }): RecoveryState {
    if (this.db.inTransaction) throw new Error('Nested recovery mutation is forbidden');
    idSchema.parse(input.operationId); phase(input.phase); json(input.data);
    if (!['action', 'job', 'import', 'filesystem'].includes(input.kind)) throw new Error('Invalid recovery kind');
    const sessionId = input.sessionId === undefined ? null : idSchema.parse(input.sessionId);
    const groupId = input.groupId === undefined ? null : idSchema.parse(input.groupId);
    if ((input.kind === 'action') !== (sessionId !== null && groupId !== null) || (input.kind !== 'action' && (sessionId || groupId))) {
      throw new Error('Only action recovery requires a session and group');
    }
    if (sessionId) {
      const row = this.db.prepare("SELECT json FROM records WHERE kind = 'session' AND recordId = ?").pluck().get(sessionId) as string | undefined;
      if (!row || JSON.parse(row).status !== 'in-progress') throw new Error('Action recovery requires an in-progress session');
      const groups = sessionHistory(this.db, sessionId).groups;
      if (groups.some(g => g.groupId === groupId && g.final) || groups.some(g => !g.final && g.groupId !== groupId)) throw new Error('Recovery must adopt the current open group');
      if (this.list().some(s => s.sessionId === sessionId && s.status !== 'complete' && s.status !== 'cancelled')) throw new Error('Session already has a recovery action');
    }
    return this.append({ formatVersion: 1, ...input, sessionId, groupId, sequence: 0, status: 'ready', command: null, outcome: null });
  }

  advance(operationId: string, sequence: number, progress: RecoveryProgress): RecoveryState {
    const state = this.current(operationId, sequence); phase(progress.phase); json(progress.data);
    if (!['ready', 'choice', 'complete', 'cancelled'].includes(progress.status)) throw new Error('Invalid recovery status');
    if (state.status === 'command') throw new Error('Settle the durable command outcome before advancing');
    if (state.sessionId && (progress.status === 'complete' || progress.status === 'cancelled')) {
      const group = sessionHistory(this.db, state.sessionId).groups.find(g => g.groupId === state.groupId);
      if (group && !group.final) throw new Error('An acknowledged open action must continue, not be discarded');
    }
    return this.append({ ...state, phase: progress.phase, data: progress.data, status: progress.status, sequence: sequence + 1 });
  }

  /** Persist exact input, including generated outcomes, before attempting a world effect. */
  prepareCommand(operationId: string, sequence: number, input: WorldCommand): RecoveryState {
    const state = this.current(operationId, sequence);
    if (state.status !== 'ready') throw new Error('Recovery must be ready before preparing a command');
    const command = worldCommandSchema.parse(input);
    if (command.worldInstanceId !== this.worldInstanceId) throw new Error('Recovery world mismatch');
    if (state.kind === 'action' && ((!('sessionId' in command) || command.sessionId !== state.sessionId) || command.action?.groupId !== state.groupId)) throw new Error('Recovery action identity mismatch');
    if (this.db.prepare('SELECT 1 FROM command_outcomes WHERE commandId = ?').get(command.commandId) ||
      this.list().some(s => s.command?.commandId === command.commandId) ||
      this.db.prepare("SELECT 1 FROM recovery_events WHERE json_extract(snapshot, '$.command.commandId') = ? LIMIT 1").get(command.commandId)) {
      throw new Error('Recovery command ID is already used');
    }
    return this.append({ ...state, sequence: sequence + 1, status: 'command', command, outcome: null });
  }

  commandOutcome(state: RecoveryState): IpcResponse | null {
    if (!state.command) return null;
    const row = this.db.prepare('SELECT fingerprint, response FROM command_outcomes WHERE commandId = ?').get(state.command.commandId) as { fingerprint: string; response: string } | undefined;
    if (row && row.fingerprint !== commandFingerprint(state.command)) throw new Error('Recovery command identity conflict');
    return row === undefined ? null : JSON.parse(row.response) as IpcResponse;
  }

  /** The journal is the truth if a crash occurred between commit and recovery acknowledgement. */
  settleCommand(operationId: string, sequence: number): RecoveryState {
    const state = this.current(operationId, sequence);
    if (state.status !== 'command') throw new Error('No prepared command');
    const outcome = this.commandOutcome(state);
    if (!outcome) throw new Error('Command has no durable outcome; retry its exact saved input');
    return this.append({ ...state, sequence: sequence + 1, status: 'ready', command: null, outcome });
  }

  /** Explicitly abandon only a command with no acknowledged effects, on the authority queue. */
  discardUncommittedCommand(operationId: string, sequence: number): RecoveryState {
    const state = this.current(operationId, sequence);
    if (state.status !== 'command' || this.commandOutcome(state)) throw new Error('Only an uncommitted command can be discarded');
    return this.append({ ...state, sequence: sequence + 1, status: 'ready', command: null, outcome: null });
  }
  report() {
    const operations = this.list().filter(s => s.status !== 'complete' && s.status !== 'cancelled').map(state => ({ state,
      disposition: state.status === 'command' ? (this.commandOutcome(state) ? 'settle-outcome' : 'retry-command') :
        state.status === 'choice' ? 'await-choice' : 'resume-phase', outcome: this.commandOutcome(state) }));
    const openActions = (this.db.prepare("SELECT recordId FROM records WHERE kind = 'session'").pluck().all() as string[])
      .flatMap(sessionId => sessionHistory(this.db, sessionId).groups.filter(g => !g.final).map(group => ({ sessionId, group })));
    return { worldInstanceId: this.worldInstanceId, operations, openActions, temporaryFiles: this.temporaryFiles() };
  }

  /** Inspect only known disposable leaf names. Originals, arbitrary paths and directories are never removed. */
  temporaryFiles(): { area: 'assets' | 'manifests'; name: string; safe: boolean }[] {
    const result: { area: 'assets' | 'manifests'; name: string; safe: boolean }[] = [];
    for (const area of ['assets', 'manifests'] as const) {
      const directory = this.tempDirectory(area);
      const pattern = area === 'assets' ? /^\.ingest-([0-9a-f-]{36})\.tmp$/ : /^\.world-([0-9a-f-]{36})\.tmp$/;
      for (const name of readdirSync(directory)) {
        const match = pattern.exec(name);
        if (!match || !idSchema.safeParse(match[1]).success) continue;
        const entry = lstatSync(join(directory, name));
        result.push({ area, name, safe: entry.isFile() && entry.nlink === 1 });
      }
    }
    return result;
  }

  private tempDirectory(area: 'assets' | 'manifests'): string {
    const parts = area === 'assets' ? [this.folder, join(this.folder, 'assets'), join(this.folder, 'assets', 'sha256')] : [this.folder, join(this.folder, 'manifests')];
    for (const part of parts) if (!lstatSync(part).isDirectory()) throw new Error('Unsafe recovery directory');
    return parts[parts.length - 1]!;
  }

  removeTemporary(area: 'assets' | 'manifests', name: string): void {
    if (this.db.inTransaction) throw new Error('Temporary cleanup cannot run inside a transaction');
    const candidate = this.temporaryFiles().find(file => file.area === area && file.name === name);
    if (!candidate?.safe) throw new Error('Not an owned disposable temporary file');
    unlinkSync(join(this.tempDirectory(area), name));
  }
}
