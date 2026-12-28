import { test, expect, _electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { CatalogRepository } from '@dnd/persistence';
import { createEditorHandler } from '../../packages/engine/src/documents';
import { canonical } from '../../packages/engine/src/library';
import { campaignLibrarySchema, type LibraryDefinition } from '../../packages/contracts/src/library';
import { LibraryHost } from '../../apps/desktop/main/library';
import { WorkspaceHost } from '../../apps/desktop/main/workspace';
import { editorDocumentSchema } from '@dnd/contracts';

test('packaged private library copies, resolves updates and publishes with retained player isolation', async ({}, info) => {
  test.setTimeout(120_000);
  const data = info.outputPath('app-data'), worldInstanceId = randomUUID(), campaignId = randomUUID();
  const catalog = CatalogRepository.open(data), workspace = new WorkspaceHost(catalog), host = new LibraryHost(catalog, () => workspace.active);
  const source: LibraryDefinition = { id: 'fixture:c07', revision: '1', category: 'Entity Presets', name: 'C07 fixture', schemaId: 'library.v1',
    fields: { hp: 10 }, dependencies: [], assets: [], provenance: { source: 'Synthetic UI fixture' }, builtin: false };
  try {
    workspace.run({ operation: 'create-world', worldInstanceId, name: 'Library world', folder: info.outputPath('world') });
    workspace.run({ operation: 'create-campaign', worldInstanceId, campaignId, commandId: randomUUID(), name: 'Library campaign' });
    host.store.publish(source, null);
    const p = host.run({ operation: 'preview', kind: 'copy', source: { id: source.id, revision: source.revision } }).preview!;
    host.run({ operation: 'apply', token: p.token, commandId: randomUUID(), decisions: {} });
    const world = catalog.openWorld(worldInstanceId);
    try {
      const target = { kind: 'definition' as const, recordId: campaignId }, draftId = randomUUID();
      const state = campaignLibrarySchema.parse(editorDocumentSchema.parse(JSON.parse(world.get(target)!.json)).data);
      state.copies[source.id]!.current.fields.hp = 15;
      const result = world.execute({ protocolVersion: 1, requestId: randomUUID(), commandId: randomUUID(), actorWindowRole: 'storyteller', worldInstanceId,
        operation: 'editor.commit', expectedRecordVersions: [{ ...target, version: world.get(target)!.version }, { kind: 'draft', recordId: draftId, version: null }, { kind: 'campaign', recordId: campaignId, version: world.get({ kind: 'campaign', recordId: campaignId })!.version }],
        payload: { target, draftId, schemaId: 'campaign-library.v1', mode: 'apply', raw: { snapshot: canonical(state) }, links: [{ kind: 'campaign', recordId: campaignId }], assets: [] } },
      createEditorHandler({ schemas: { 'campaign-library.v1': raw => ({ ok: true, data: campaignLibrarySchema.parse(JSON.parse(raw.snapshot!)) }) },
        metadata: () => ({ timestamp: new Date().toISOString(), actor: 'test', source: 'fixture' }), authorize: () => {} }));
      expect(result.response.ok).toBe(true);
    } finally { world.close(); }
    host.store.publish({ ...source, revision: '2', fields: { hp: 20 } }, '1');
    host.store.publish({ ...source, id: 'fixture:copy', name: 'Copy fixture' }, null);
    workspace.run({ operation: 'open-tab', worldInstanceId, campaignId, tab: { type: 'tool', tool: 'Library' } });
  } finally { host.close(); workspace.close(); catalog.close(); }
  const app = await _electron.launch({ executablePath: resolve('out/Storyteller-win32-x64/storyteller.exe'), env: { ...process.env, DND_SMOKE_DATA: data } });
  try {
    await expect.poll(() => app.windows().length, { timeout: 30_000 }).toBe(2);
    const privateWindow = app.windows().find(w => w.url().includes('storyteller_window'))!;
    const player = app.windows().find(w => w.url().includes('player_window'))!;
    await expect(privateWindow.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    for (const name of ['Images', 'Entity Presets', 'Variant Profiles', 'Items', 'Spells', 'Character Options']) await expect(privateWindow.getByRole('button', { name, exact: true })).toBeVisible();
    await privateWindow.getByRole('button', { name: 'Entity Presets', exact: true }).click();
    const row = privateWindow.getByRole('row').filter({ hasText: 'C07 fixture' });
    await row.getByRole('button', { name: 'Preview Update', exact: true }).click();
    const preview = privateWindow.getByRole('region', { name: 'Library change preview' });
    await expect(preview.getByRole('button', { name: 'Apply Update', exact: true })).toBeDisabled();
    await preview.getByLabel('Resolve local conflict').selectOption('local');
    await preview.getByRole('button', { name: 'Apply Update', exact: true }).click();
    await expect(preview).toHaveCount(0);
    await row.getByRole('button', { name: 'Publish Back', exact: true }).click();
    await privateWindow.getByRole('button', { name: 'Publish New Version', exact: true }).click();
    await expect(privateWindow.getByRole('alert')).toHaveCount(0);
    const copy = privateWindow.getByRole('row').filter({ hasText: 'Copy fixture' });
    await copy.getByRole('button', { name: 'Copy to Campaign', exact: true }).click();
    await privateWindow.getByRole('region', { name: 'Library change preview' }).getByRole('button', { name: 'Copy to Campaign', exact: true }).click();
    await expect(copy).toContainText('Copied');
    await privateWindow.reload();
    await privateWindow.getByRole('button', { name: 'Entity Presets', exact: true }).click();
    await expect(copy).toContainText('Copied');
    expect(await player.evaluate(() => 'storyteller' in window)).toBe(false);
    expect(JSON.stringify(await player.evaluate(() => window.player.snapshot()))).not.toContain('fixture:c07');
    await privateWindow.screenshot({ path: info.outputPath('library.png') });
  } finally { await app.close(); }
});
