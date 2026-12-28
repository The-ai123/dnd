import { contextBridge, ipcRenderer } from 'electron';
import { libraryActionSchema, libraryViewSchema, type LibraryBridge, type LibraryAction } from '../../../packages/contracts/src/library';
import { workspaceActionSchema, workspaceViewSchema, channels, responseSchema, storytellerRequestSchema, type StorytellerBridge, type StorytellerRequest } from '@dnd/contracts';

async function request(input: StorytellerRequest) {
  const parsed = storytellerRequestSchema.parse(input);
  const response = responseSchema.parse(await ipcRenderer.invoke(channels.storytellerRequest, parsed));
  if (response.requestId !== null && response.requestId !== parsed.requestId) throw new Error('Mismatched IPC response');
  return response;
}

const bridge: StorytellerBridge & LibraryBridge = Object.freeze({
  request,
  library: async (input: LibraryAction) => libraryViewSchema.parse(await ipcRenderer.invoke('storyteller:library', libraryActionSchema.parse(input))),
  workspace: async (input: import('@dnd/contracts').WorkspaceAction) => workspaceViewSchema.parse(await ipcRenderer.invoke('storyteller:workspace', workspaceActionSchema.parse(input))),
  chooseImage: async () => { const path: unknown = await ipcRenderer.invoke('storyteller:choose-image'); if (path !== null && typeof path !== 'string') throw new Error('Invalid image response'); return path; },
  chooseFolder: async () => { const folder: unknown = await ipcRenderer.invoke('storyteller:choose-folder'); if (folder !== null && typeof folder !== 'string') throw new Error('Invalid folder response'); return folder; },
  snapshot: async () => {
    const response = await request({ protocolVersion: 1, requestId: crypto.randomUUID(), actorWindowRole: 'storyteller', operation: 'host.snapshot' });
    if (!response.ok) throw new Error(response.error.message);
    if (response.result.type !== 'private-snapshot') throw new Error('Invalid snapshot response');
    return response.result.snapshot;
  },
  openPlayer: async () => {
    const response = await request({ protocolVersion: 1, requestId: crypto.randomUUID(), actorWindowRole: 'storyteller', operation: 'host.open-player' });
    if (!response.ok) throw new Error(response.error.message);
  },
});
contextBridge.exposeInMainWorld('storyteller', bridge);
