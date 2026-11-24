import { utilityProcess, type UtilityProcess } from 'electron';

export class WorkerClient {
  private readonly child: UtilityProcess;
  private nextId = 0;
  private stopped = false;
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; cleanup: () => void }>();
  constructor(path: string, serviceName: string) {
    this.child = utilityProcess.fork(path, [], { serviceName, stdio: 'pipe' });
    this.child.stderr?.on('data', (data: Buffer) => console.error(`[${serviceName}] ${data.toString()}`));
    this.child.on('message', (message: { id: number; result?: unknown; error?: string; code?: string }) => {
      const request = this.pending.get(message.id);
      if (!request) return;
      request.cleanup();
      this.pending.delete(message.id);
      if (message.error) request.reject(Object.assign(new Error(message.error), { code: message.code }));
      else request.resolve(message.result);
    });
    this.child.on('exit', code => this.fail(new Error(`${serviceName} stopped (exit ${code})`)));
  }
  call(method: string, input?: unknown, signal?: AbortSignal): Promise<unknown> {
    if (this.stopped) return Promise.reject(new Error('Worker is unavailable'));
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('Job cancelled'), { code: 'CANCELLED' }));
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const cancel = () => this.child.postMessage({ id: ++this.nextId, method: 'cancel', input: id });
      // Image jobs are explicitly cancellable, rather than abandoned after 30 seconds.
      const timer = method === 'pyramid' ? undefined : setTimeout(() => {
        this.pending.delete(id);
        signal?.removeEventListener('abort', cancel);
        reject(new Error(`Worker timed out: ${method}`));
      }, 30_000);
      signal?.addEventListener('abort', cancel, { once: true });
      this.pending.set(id, { resolve, reject, cleanup() { clearTimeout(timer); signal?.removeEventListener('abort', cancel); } });
      this.child.postMessage({ id, method, input });
    });
  }
  private fail(error: Error): void {
    this.stopped = true;
    for (const request of this.pending.values()) { request.cleanup(); request.reject(error); }
    this.pending.clear();
  }
  close(): void { this.fail(new Error('Worker closed')); this.child.kill(); }
}
