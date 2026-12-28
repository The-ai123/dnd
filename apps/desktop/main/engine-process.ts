import { WorkspaceHost } from './workspace';
import { LibraryHost } from './library';
import { libraryActionSchema } from '../../../packages/contracts/src/library';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ScenePublisher, SerialQueue } from '@dnd/engine';
import { type PrivateSnapshot, type IpcResponse } from '@dnd/contracts';
import { failure, validateWorldRequest } from './ipc-boundary';
import { CatalogRepository, proveSqliteBackup } from '@dnd/persistence';

const queue = new SerialQueue();
// Fresh host incarnation invalidates prior renderer messages; durable reopening is E08's responsibility.
const scenes = new ScenePublisher(Date.now());
let snapshot: PrivateSnapshot | undefined;
let catalog: CatalogRepository | undefined;
let workspace: WorkspaceHost;
let library: LibraryHost;
let frozen = false;
process.parentPort?.on('message', ({ data }: { data: { id: number; method: string; input?: unknown } }) => {
  void queue.run(async () => {
    try {
      let result: unknown;
      if (data.method === 'initialize') {
        if (catalog) throw new Error('Engine is already initialized');
        if (typeof data.input !== 'string') throw new Error('Missing application data directory');
        const storage = CatalogRepository.open(data.input);
        const probe = join(storage.folder, 'compatibility');
        let sqlite: string;
        try {
          await mkdir(probe, { recursive: true });
          sqlite = await proveSqliteBackup(join(probe, 'probe.sqlite'), join(probe, 'backup.sqlite'));
        } catch (error) {
          storage.close();
          throw error;
        }
        catalog = storage;
        workspace = new WorkspaceHost(catalog);
        library = new LibraryHost(catalog, () => workspace.active);
        frozen = workspace.active !== null;
        const worldInstanceId = randomUUID();
        const projection = scenes.publish(worldInstanceId, 0,
          { sessionId: randomUUID(), encounterId: randomUUID(), context: frozen ? 'frozen' : 'live' }, [
            { id: randomUUID(), publicName: 'Party adventurer', visible: true, party: true, hp: 18, maxHp: 24, x: 150, y: 150, privateNotes: 'Private character note' },
            { id: randomUUID(), name: 'Private creature identity', publicName: null, visible: true, party: false, hp: 9, maxHp: 12, x: 350, y: 240, privateNotes: 'Secret tactics' },
            { id: randomUUID(), publicName: 'Hidden creature', visible: false, party: false, hp: 30, maxHp: 30, x: 450, y: 350, privateNotes: 'Never transmitted to players' },
          ], 'Architecture test scene', 'Architecture test scene');
        snapshot = {
          ...projection,
          diagnostics: { engine: 'ready', sqlite, backupVerified: true, imageTilesVerified: false, catalogSchemaVersion: catalog.schemaVersion },
          privateNotes: 'Synthetic compatibility scene. Workspace navigation uses the private workspace bridge.',
        };
        result = snapshot;
      } else if (data.method === 'library') {
        result = library.run(libraryActionSchema.parse(data.input));
      } else if (data.method === 'workspace') {
        const before = JSON.stringify(workspace.active);
        result = workspace.run(data.input as Parameters<WorkspaceHost['run']>[0]);
        if (JSON.stringify(workspace.active) !== before) { frozen = true; library.invalidatePreviews(); }
        if (frozen && snapshot && snapshot.publicScene.identity.context !== 'frozen') {
          const publicScene = scenes.freeze();
          snapshot = { ...snapshot, publicScene,
            ...(snapshot.privateScene ? { privateScene: { ...snapshot.privateScene, identity: { ...publicScene.identity } } } : {}) };
        }
      } else {
        if (!snapshot) throw new Error('Engine is not ready');
        if (data.method !== 'request') throw new Error('Unknown engine method');
        const request = validateWorldRequest(data.input, snapshot.publicScene.identity.worldInstanceId);
        if ('ok' in request) result = request;
        else {
          let response: IpcResponse;
          if (request.operation === 'host.snapshot' || request.operation === 'world.snapshot') {
            response = { protocolVersion: 1, requestId: request.requestId, ok: true, result: request.actorWindowRole === 'storyteller'
              ? { type: 'private-snapshot', snapshot } : { type: 'public-snapshot', snapshot: scenes.snapshot() } };
          } else if (request.operation === 'scene.select') {
            if (frozen) { result = failure(request.requestId, 'INVALID_SELECTION', 'Presentation is frozen after workspace switch'); process.parentPort?.postMessage({ id: data.id, result }); return; }
            try {
              scenes.validateSelection(request.payload);
              response = { protocolVersion: 1, requestId: request.requestId, ok: true, result: { type: 'acknowledged' } };
            } catch { response = failure(request.requestId, 'INVALID_SELECTION', 'Selection does not belong to the current public scene'); }
          } else response = failure(request.requestId, 'UNSUPPORTED_OPERATION', 'Command handler is not installed');
          result = response;
        }
      }
      process.parentPort?.postMessage({ id: data.id, result });
    } catch (error) {
      process.parentPort?.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Engine operation failed' });
    }
  });
});
