import type { z } from 'zod';
import type { recordReferenceSchema } from './domain';
import type { IpcResponse, WorldCommand } from './envelopes';

export type RecordReference = z.infer<typeof recordReferenceSchema>;
export type CommandRecord = RecordReference & { version: number; documentVersion: number; json: string };
export interface CommandReader {
  get(reference: RecordReference): CommandRecord | undefined;
  linksFrom(reference: RecordReference): RecordReference[];
  assetsFor(reference: RecordReference, version?: number): string[];
}
/** Authority-only plans, never a renderer command or an executable payload. */
export interface RecordChange {
  reference: RecordReference;
  value: { documentVersion: number; json: string } | null;
  links?: readonly RecordReference[];
  assets?: readonly string[];
}
export interface CommandPlan { changes: readonly RecordChange[] }
export type CommandHandler = (reader: CommandReader, command: WorldCommand) => CommandPlan;
export interface CommandExecution { response: IpcResponse; replayed: boolean }
export interface CommandStore {
  readonly worldInstanceId: string;
  execute(command: WorldCommand, handler: CommandHandler): CommandExecution;
  project<T>(builder: (reader: CommandReader) => T): { worldInstanceId: string; revision: number; value: T };
}
