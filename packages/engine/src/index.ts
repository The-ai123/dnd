export { createEditorHandler, type EditorServices, type EditorValidation } from './documents';
export { CommandAuthority } from './commands';
export { sessionHandlers, inspectCanonical, resumeSession, type SessionStartAdmission } from './sessions';

import type { PrivateSnapshot } from '@dnd/contracts';
export { buildPublicScene, buildPrivateScene, validatePlayerSelection, ScenePublisher, projectCanonicalScene,
  type EngineEntity, type SceneScope, type SceneDisclosure } from './scenes';

/** Serializes authority, including future asynchronous repository operations. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(operation: () => T | Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.catch(() => undefined);
    return result;
  }
}

export type EngineSnapshot = PrivateSnapshot;
export * from './session-history';
export * from './rules';
