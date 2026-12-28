import { DomainRejection, worldCommandSchema, type CommandHandler, type CommandReader, type CommandStore, type IpcResponse, type WorldCommand } from '@dnd/contracts';
import { SerialQueue } from './index';

/** Trusted handlers are installed by lifecycle/rules modules; renderers cannot submit record plans. */
export class CommandAuthority {
  private readonly queue = new SerialQueue();
  constructor(private readonly store: CommandStore,
    private readonly handlers: Partial<Record<WorldCommand['operation'], CommandHandler>>,
    private readonly publish: (revision: number) => void = () => {}) {}

  execute(input: unknown): Promise<IpcResponse> {
    return this.queue.run(() => {
      const parsed = worldCommandSchema.safeParse(input);
      if (!parsed.success) return { protocolVersion: 1, requestId: null, ok: false, error: { code: 'INVALID_REQUEST', message: 'Invalid command' } };
      const command = parsed.data;
      const failure = (code: 'WORLD_MISMATCH' | 'UNSUPPORTED_OPERATION' | 'INTERNAL_ERROR' | 'DOMAIN_REJECTED', message: string): IpcResponse =>
        ({ protocolVersion: 1, requestId: command.requestId, ok: false, error: { code, message } });
      if (command.worldInstanceId !== this.store.worldInstanceId) return failure('WORLD_MISMATCH', 'Command belongs to another world');
      const handler = this.handlers[command.operation];
      if (!handler) return failure('UNSUPPORTED_OPERATION', 'Command handler is not installed');
      let execution;
      try { execution = this.store.execute(command, handler); }
      catch (error) {
        if (error instanceof DomainRejection) return failure('DOMAIN_REJECTED', error.message.slice(0, 512));
        return failure('INTERNAL_ERROR', 'Command did not produce an acknowledged outcome; retry with the same command ID');
      }
      if (!execution.replayed && execution.response.ok && execution.response.result.type === 'committed') {
        // Publication cannot turn a successful commit into a failed acknowledgement. Resync queries recover missed notifications.
        try { this.publish(execution.response.result.revision); } catch { /* committed outcome remains authoritative */ }
      }
      return execution.response;
    });
  }

  /** Trusted host recovery/checkpoint work shares command ordering without holding a read transaction. */
  maintenance<T>(operation: () => T): Promise<T> {
    return this.queue.run(() => {
      const value = operation();
      if (value && typeof (value as { then?: unknown }).then === 'function') throw new Error('Maintenance must be synchronous');
      return value;
    });
  }
  query<T>(builder: (reader: CommandReader) => T) {
    return this.queue.run(() => this.store.project(builder));
  }
}
