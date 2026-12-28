import { app, BrowserWindow, ipcMain, dialog, protocol } from 'electron';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import type { PyramidResult } from '@dnd/assets';
import { channels, privateSnapshotSchema, workspaceActionSchema, workspaceViewSchema, type IpcResponse } from '@dnd/contracts';
import type { WindowRole } from '@dnd/domain';
import { WorkerClient } from './worker-client';
import { handleIpcRequest } from './ipc-boundary';
import { libraryActionSchema, libraryViewSchema } from '../../../packages/contracts/src/library';

declare const STORYTELLER_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const PLAYER_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const STORYTELLER_WINDOW_VITE_NAME: string;
declare const PLAYER_WINDOW_VITE_NAME: string;

const roles = new Map<number, WindowRole>();
protocol.registerSchemesAsPrivileged([{ scheme: 'dnd-tile', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
let engine: WorkerClient;
let assets: WorkerClient;
let playerWindow: BrowserWindow | undefined;
let imageTilesVerified = false;
let workspaceContext: string | null = null;

async function createWindow(role: WindowRole): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    title: role === 'storyteller' ? 'Storyteller' : 'Player display',
    width: role === 'storyteller' ? 1280 : 960, height: 800, show: false,
    webPreferences: {
      preload: join(__dirname, `${role}.cjs`),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
    },
  });
  roles.set(window.webContents.id, role);
  const senderId = window.webContents.id;
  window.on('closed', () => { roles.delete(senderId); });
  if (role === 'storyteller') window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, { type: 'warning', buttons: ['Keep editing', 'Leave without unsaved edits'], defaultId: 0, cancelId: 0, message: 'Unsaved work remains', detail: 'Resolve pending saves or explicitly abandon the unsaved text before leaving.' });
    if (choice === 1) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const devUrl = role === 'storyteller' ? STORYTELLER_WINDOW_VITE_DEV_SERVER_URL : PLAYER_WINDOW_VITE_DEV_SERVER_URL;
  const name = role === 'storyteller' ? STORYTELLER_WINDOW_VITE_NAME : PLAYER_WINDOW_VITE_NAME;
  if (devUrl) await window.loadURL(devUrl);
  else await window.loadFile(join(__dirname, `../renderer/${name}/index.html`));
  window.show();
  return window;
}

async function openPlayer(): Promise<void> {
  if (playerWindow && !playerWindow.isDestroyed()) { playerWindow.focus(); return; }
  playerWindow = await createWindow('player');
  playerWindow.on('closed', () => { playerWindow = undefined; });
}

void app.whenReady().then(async () => {
  engine = new WorkerClient(join(__dirname, 'engine-process.cjs'), 'World authority');
  assets = new WorkerClient(join(__dirname, 'asset-process.cjs'), 'Asset jobs');
  const dataPath = process.env['DND_SMOKE_DATA'] ?? app.getPath('userData');
  await engine.call('initialize', dataPath);
  const fixture = await assets.call('probe', join(dataPath, 'compatibility', 'tiles')) as PyramidResult;
  imageTilesVerified = fixture.manifest.version === 1;
  // Synthetic public pixels only. E01 owns real scene grants and fog-composited tiles.
  protocol.handle('dnd-tile', async request => {
    const url = new URL(request.url);
    const parts = /^\/(\d+)\/(\d+)\/(\d+)$/.exec(url.pathname);
    if (request.method !== 'GET' || url.hostname !== 'compat' || url.search || !parts) return new Response(null, { status: 404 });
    const [level, x, y] = parts.slice(1).map(Number) as [number, number, number];
    const scale = 2 ** (fixture.manifest.maxLevel - level);
    if (!Number.isSafeInteger(level) || level < 0 || level > fixture.manifest.maxLevel
      || x >= Math.ceil(fixture.manifest.width / scale / 256) || y >= Math.ceil(fixture.manifest.height / scale / 256)) return new Response(null, { status: 404 });
    try {
      const bytes = await readFile(join(fixture.directory, 'image_files', String(level), `${x}_${y}.png`));
      return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    } catch { return new Response(null, { status: 404 }); }
  });
  for (const role of ['storyteller', 'player'] as const) {
    ipcMain.handle(role === 'storyteller' ? channels.storytellerRequest : channels.playerRequest, async (event, input: unknown) =>
      handleIpcRequest({ registeredRole: roles.get(event.sender.id), isMainFrame: event.senderFrame !== null && event.senderFrame === event.sender.mainFrame }, role, input, async request => {
        if (request.operation === 'host.open-player') {
          await openPlayer();
          return { protocolVersion: 1, requestId: request.requestId, ok: true, result: { type: 'acknowledged' } };
        }
        const response = await engine.call('request', request) as IpcResponse;
        if (response.ok && response.result.type === 'private-snapshot') {
          const snapshot = privateSnapshotSchema.parse(response.result.snapshot);
          return { ...response, result: { type: 'private-snapshot', snapshot: { ...snapshot, diagnostics: { ...snapshot.diagnostics, imageTilesVerified } } } };
        }
        return response;
      }));
  }
  ipcMain.handle('storyteller:library', async (event, input: unknown) => {
    if (roles.get(event.sender.id) !== 'storyteller' || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error('Unauthorized library sender');
    return libraryViewSchema.parse(await engine.call('library', libraryActionSchema.parse(input)));
  });
  ipcMain.handle('storyteller:workspace', async (event, input: unknown) => {
    if (roles.get(event.sender.id) !== 'storyteller' || event.senderFrame !== event.sender.mainFrame) throw new Error('Unauthorized workspace sender');
    const view = workspaceViewSchema.parse(await engine.call('workspace', workspaceActionSchema.parse(input)));
    const nextContext = view.active ? `${view.active.worldInstanceId}:${view.active.campaignId ?? ''}` : null;
    if (nextContext !== workspaceContext) playerWindow?.webContents.send('player:frozen');
    workspaceContext = nextContext;
    return view;
  });
  ipcMain.handle('storyteller:choose-image', async event => {
    if (roles.get(event.sender.id) !== 'storyteller' || event.senderFrame !== event.sender.mainFrame) throw new Error('Unauthorized image sender');
    const selected = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff'] }] });
    return selected.canceled ? null : selected.filePaths[0] ?? null;
  });
  ipcMain.handle('storyteller:choose-folder', async event => {
    if (roles.get(event.sender.id) !== 'storyteller' || event.senderFrame !== event.sender.mainFrame) throw new Error('Unauthorized folder sender');
    const selected = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    return selected.canceled ? null : selected.filePaths[0] ?? null;
  });
  await createWindow('storyteller');
  await openPlayer();
}).catch(error => {
  console.error('Startup failed:', error);
  if (process.env['DND_SMOKE_DATA']) { app.exit(1); return; }
  dialog.showErrorBox('Startup failed', error instanceof Error ? error.message : String(error));
  app.quit();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { engine?.close(); assets?.close(); });
