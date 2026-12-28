import { test, expect, _electron } from '@playwright/test';
import { resolve } from 'node:path';

test('packaged offline windows, native probes and public authority boundary', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const application = await _electron.launch({
    executablePath: resolve('out/Storyteller-win32-x64/storyteller.exe'),
    env: { ...process.env, DND_SMOKE_DATA: testInfo.outputPath('app-data') },
  });
  application.process().stderr?.on('data', (data: Buffer) => process.stderr.write(data));
  try {
    await expect.poll(() => application.windows().length, { timeout: 30_000 }).toBe(2);
    const windows = application.windows();
    const storyteller = windows.find(window => window.url().includes('storyteller_window'))!;
    const player = windows.find(window => window.url().includes('player_window'))!;
    await expect(storyteller.getByText('Backup verified', { exact: true })).toBeVisible();
    await expect(storyteller.getByText('Catalog schema 1 ready', { exact: true })).toBeVisible();
    await expect(storyteller.getByText('Tile generation verified', { exact: true })).toBeVisible();
    await expect(player.locator('[data-renderer="webgl-tiles"] canvas')).toBeVisible();
    await expect.poll(async () => Number(await player.locator('[data-tile-count]').getAttribute('data-tile-count'))).toBeGreaterThan(0);
    await expect(player.locator('[data-tile-error]')).toHaveCount(0);
    // Emulate two monitor scales; verify physical canvas resolution and loaded tile budget.
    const cdp = await player.context().newCDPSession(player);
    for (const deviceScaleFactor of [1, 2]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor, mobile: false });
      // CDP emulation does not consistently emit the native monitor-change resize event.
      await player.evaluate(() => window.dispatchEvent(new Event('resize')));
      await expect.poll(() => player.locator('canvas').evaluate(canvas => (canvas as HTMLCanvasElement).width / canvas.clientWidth)).toBe(deviceScaleFactor);
      await expect.poll(async () => Number(await player.locator('[data-tile-count]').getAttribute('data-tile-count'))).toBeGreaterThan(0);
      const bytes = Number(await player.locator('[data-tile-bytes]').getAttribute('data-tile-bytes'));
      expect(bytes).toBeLessThanOrEqual(32 * 1024 ** 2);
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride'); await cdp.detach();
    const blockedTile = await player.evaluate(async () => (await fetch('dnd-tile://compat/99/0/0')).status);
    expect(blockedTile).toBe(404);
    const nativeJobs = await application.evaluate(async ({ app, utilityProcess }, worldFolder) => {
      const child = utilityProcess.fork(`${app.getAppPath()}/.vite/build/asset-process.cjs`, [], { stdio: 'pipe' });
      type Reply = { id: number; result?: { hash: string; manifest: { version: number } }; error?: string; code?: string };
      function call(id: number, method: string, input: unknown): Promise<Reply> {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => { child.removeListener('message', listener); reject(new Error('Native job timed out')); }, 15000);
          const listener = (reply: Reply) => {
            if (reply.id !== id) return;
            clearTimeout(timer); child.removeListener('message', listener); resolve(reply);
          };
          child.on('message', listener); child.postMessage({ id, method, input });
        });
      }
      try {
        const probe = await call(1, 'probe', worldFolder);
        if (!probe.result) throw new Error(probe.error);
        const cancelled = call(2, 'pyramid', { worldFolder, hash: probe.result.hash });
        const cancelAck = call(3, 'cancel', 2);
        const cancellation = await cancelled; await cancelAck;
        const retried = await call(4, 'pyramid', { worldFolder, hash: probe.result.hash });
        return { cancellation: cancellation.code, retried: retried.result?.manifest.version };
      } finally { child.kill(); }
    }, testInfo.outputPath('native-image-jobs'));
    expect(nativeJobs).toEqual({ cancellation: 'CANCELLED', retried: 1 });
    await expect(player.getByRole('alert')).toHaveCount(0);
    const security = await player.evaluate(async () => {
      const scene = await window.player.snapshot();
      let staleRejected = false;
      try { await window.player.select({ identity: { ...scene.identity, sceneEpoch: 0 }, tokenId: scene.tokens[0]!.id }); }
      catch { staleRejected = true; }
      return { scene, staleRejected, hasNode: 'require' in window, hasPrivateBridge: 'storyteller' in window };
    });
    expect(security.hasNode).toBe(false);
    expect(security.hasPrivateBridge).toBe(false);
    expect(security.staleRejected).toBe(true);
    expect(JSON.stringify(security.scene)).not.toMatch(/Hidden creature|Private creature identity|Secret tactics|privateNotes|maxHp|catalogSchemaVersion/);
    expect(security.scene.tokens).toHaveLength(2);
    expect(security.scene.tokens.some(token => token.name === 'unknown')).toBe(true);
    const contracts = await storyteller.evaluate(async () => {
      const snapshot = await window.storyteller.snapshot();
      if (snapshot.privateScene?.tokens.length !== 3) throw new Error('Missing private scene');
      if (JSON.stringify(snapshot.privateScene.identity) !== JSON.stringify(snapshot.publicScene.identity)) throw new Error('Scene identities differ');
      const base = { protocolVersion: 1 as const, requestId: crypto.randomUUID(), actorWindowRole: 'storyteller' as const };
      const foreign = await window.storyteller.request({ ...base, operation: 'world.snapshot', worldInstanceId: crypto.randomUUID() });
      const current = await window.storyteller.request({ ...base, operation: 'world.snapshot', worldInstanceId: snapshot.publicScene.identity.worldInstanceId });
      const sessionId = crypto.randomUUID();
      const unavailable = await window.storyteller.request({ ...base, operation: 'session.complete', worldInstanceId: snapshot.publicScene.identity.worldInstanceId, commandId: crypto.randomUUID(), sessionId, expectedRecordVersions: [{ kind: 'session', recordId: sessionId, version: 0 }], payload: {} });
      let invalidRejected = false;
      try { await window.storyteller.request({ ...base, operation: 'host.open-player', extra: true } as Parameters<typeof window.storyteller.request>[0]); }
      catch { invalidRejected = true; }
      return { foreign, currentOk: current.ok, unavailable, invalidRejected };
    });
    expect(contracts.foreign).toMatchObject({ ok: false, error: { code: 'WORLD_MISMATCH' } });
    expect(contracts.currentOk).toBe(true);
    expect(contracts.unavailable).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_OPERATION' } });
    expect(contracts.invalidRejected).toBe(true);
    await player.evaluate(async () => {
      const scene = await window.player.snapshot();
      await window.player.select({ identity: scene.identity, tokenId: scene.tokens[0]!.id });
    });
    const processIds = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => window.webContents.getOSProcessId()));
    expect(new Set(processIds).size).toBe(2);
    const unregisteredRejected = await application.evaluate(async ({ app, BrowserWindow }) => {
      const unregistered = new BrowserWindow({ show: false, webPreferences: {
        preload: `${app.getAppPath()}/.vite/build/storyteller.cjs`,
        sandbox: true, contextIsolation: true, nodeIntegration: false,
      } });
      try {
        await unregistered.loadURL('data:text/html,<title>Unregistered sender test</title>');
        return await unregistered.webContents.executeJavaScript(`Promise.all([window.storyteller.request({ protocolVersion: 1, requestId: '11111111-1111-4111-8111-111111111111', actorWindowRole: 'storyteller', operation: 'host.snapshot' }).then(response => !response.ok && response.error.code === 'UNAUTHORIZED'), window.storyteller.workspace({ operation: 'load' }).then(() => false, () => true), window.storyteller.library({ operation: 'list' }).then(() => false, () => true)]).then(results => results.every(Boolean))`) as boolean;
      } finally { unregistered.destroy(); }
    });
    expect(unregisteredRejected).toBe(true);
    await player.locator('canvas').evaluate(canvas => canvas.setAttribute('data-retained', 'c05'));
    const workspace = await storyteller.evaluate(async folder => {
      const worldInstanceId = crypto.randomUUID(), campaignId = crypto.randomUUID();
      await window.storyteller.workspace({ operation: 'create-world', worldInstanceId, name: 'Smoke world', folder });
      await window.storyteller.workspace({ operation: 'create-campaign', worldInstanceId, campaignId, commandId: crypto.randomUUID(), name: 'Smoke campaign' });
      for (let i = 0; i < 2; i++) await window.storyteller.workspace({ operation: 'open-tab', worldInstanceId, campaignId, tab: { type: 'tool', tool: 'Play' } });
      return window.storyteller.workspace({ operation: 'load' });
    }, testInfo.outputPath('world'));
    expect(workspace.layout.tabs).toHaveLength(2);
    const frozen = await player.evaluate(async () => {
      const scene = await window.player.snapshot();
      try { await window.player.select({ identity: scene.identity, tokenId: scene.tokens[0]!.id }); return false; } catch { return true; }
    });
    expect(frozen).toBe(true);
    await expect(player.getByText('Frozen presentation', { exact: true })).toBeVisible();
    expect(await player.evaluate(async () => (await window.player.snapshot()).identity.context)).toBe('frozen');
    const frozenIdentities = await storyteller.evaluate(async () => {
      const current = await window.storyteller.snapshot();
      return { privateIdentity: current.privateScene?.identity, publicIdentity: current.publicScene.identity };
    });
    expect(frozenIdentities.privateIdentity).toEqual(frozenIdentities.publicIdentity);
    expect(frozenIdentities.publicIdentity.sceneEpoch).toBeGreaterThan(security.scene.identity.sceneEpoch);
    await expect(player.locator('canvas[data-retained=c05]')).toBeVisible();
    // Refresh renderer from durable authority, then exercise actual shell controls.
    await storyteller.reload();
    await expect(storyteller.getByRole('heading', { name: 'Play', exact: true })).toBeVisible();
    await storyteller.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(storyteller.getByRole('heading', { name: 'Smoke campaign', exact: true })).toBeVisible();
    await storyteller.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(storyteller.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    await storyteller.reload();
    await expect(storyteller.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    await expect(player.locator('[data-renderer="webgl-tiles"] canvas')).toBeVisible();
    await storyteller.getByRole('button', { name: 'Home', exact: true }).click();
    await storyteller.getByRole('button', { name: 'Play', exact: true }).last().click();
    await expect(storyteller.getByRole('navigation', { name: 'Workspace tabs' }).getByRole('button', { name: 'Play', exact: true })).toHaveCount(1);
    await storyteller.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(storyteller.getByRole('heading', { name: 'Smoke campaign', exact: true })).toBeVisible();
    await storyteller.screenshot({ path: testInfo.outputPath('storyteller.png') });
    await player.screenshot({ path: testInfo.outputPath('player.png') });
    await player.close();
    await storyteller.getByRole('button', { name: 'Open player display' }).click();
    await expect.poll(() => application.windows().length).toBe(2);
    const reopened = application.windows().find(window => window !== storyteller)!;
    await expect(reopened.locator('[data-renderer="webgl-tiles"] canvas')).toBeVisible();
    await expect(reopened.getByRole('alert')).toHaveCount(0);
  } finally { await application.close(); }
});
