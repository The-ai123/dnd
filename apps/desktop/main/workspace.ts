import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { editorDocumentSchema, recordKindSchema, campaignDocumentSchema, entityDocumentSchema, sessionDocumentSchema, tabKey, workspaceActionSchema, workspaceViewSchema, type WorkspaceView, type WorkspaceAction } from '@dnd/contracts';
import { sessionHandlers } from '@dnd/engine';
import { CatalogRepository, WorldRepository } from '@dnd/persistence';
import { WorkspaceStore } from '../../../packages/persistence/src/workspace';
const emptyLayout = () => ({ tabs: [{ type: 'home' as const }], focus: 'home' });
export class WorkspaceHost {
  private readonly store;
  constructor(private readonly catalog: CatalogRepository) { this.store = new WorkspaceStore(catalog.folder); }
  get active() { return this.store.read().active; }
  private openFolder(folder: string): WorldRepository {
    const manifest = JSON.parse(readFileSync(join(folder, 'manifests', 'world.json'), 'utf8'));
    return WorldRepository.open(folder, manifest.worldInstanceId);
  }
  private worldName(world: WorldRepository): string | undefined {
    const profile = world.get({ kind: 'document', recordId: world.worldInstanceId });
    if (!profile) return undefined;
    const document = editorDocumentSchema.safeParse(JSON.parse(profile.json));
    if (!document.success || document.data.schemaId !== 'world-profile.v1') return undefined;
    const data = document.data.data;
    return data && typeof data === 'object' && !Array.isArray(data) && typeof data.name === 'string' ? data.name : undefined;
  }
  run(input: WorkspaceAction): WorkspaceView {
    const action = workspaceActionSchema.parse(input);
    const state = this.store.read();
    if (action.operation === 'choose') state.active = null;
    if (action.operation === 'create-world') {
      const occupied = existsSync(action.folder) && readdirSync(action.folder).length > 0;
      let world: WorldRepository;
      if (occupied) {
        try { world = WorldRepository.open(action.folder, action.worldInstanceId); }
        catch { throw new Error('Choose an empty folder; existing worlds are never overwritten'); }
      } else world = WorldRepository.open(action.folder, action.worldInstanceId, true);
      try {
        const profile = { kind: 'document' as const, recordId: world.worldInstanceId };
        const existingProfile = world.get(profile);
        if (existingProfile) {
          const existing = editorDocumentSchema.parse(JSON.parse(existingProfile.json));
          if (existing.schemaId !== 'world-profile.v1' || existing.raw.name !== action.name || existing.raw.description !== action.description) {
            throw new Error('Creation retry differs from the saved world; open the existing world instead');
          }
        } else {
          const image = action.imagePath ? world.importAsset(action.imagePath).hash : undefined;
          const document = editorDocumentSchema.parse({ formatVersion: 1, schemaId: 'world-profile.v1', state: 'valid',
            raw: { name: action.name, description: action.description },
            data: { name: action.name, description: action.description, ...(image ? { image } : {}) },
            metadata: { timestamp: new Date().toISOString(), actor: 'storyteller', source: 'world.create', changedFields: ['name', 'description', ...(image ? ['image'] : [])] } });
          world.write({ ...profile, version: 0, documentVersion: 1, json: JSON.stringify(document) }, [], image ? [image] : []);
        }
        this.catalog.registerWorld(world, action.name); state.descriptions[world.worldInstanceId] = action.description; state.active = { worldInstanceId: world.worldInstanceId, campaignId: null }; }
      finally { world.close(); }
    }
    if (action.operation === 'open-folder' || action.operation === 'locate') {
      const world = this.openFolder(action.folder);
      try {
        if (action.operation === 'locate') {
          if (world.worldInstanceId !== action.worldInstanceId) throw new Error('Located folder belongs to another world');
          this.catalog.relocateWorld(world);
        } else this.catalog.registerWorld(world, this.catalog.listWorlds().find(w => w.worldInstanceId === world.worldInstanceId)?.name ?? this.worldName(world) ?? basename(world.folder));
        state.active = { worldInstanceId: world.worldInstanceId, campaignId: null };
      } finally { world.close(); }
    }
    if (action.operation === 'remove-recent') {
      this.catalog.removeRecent(action.worldInstanceId);
      if (state.active?.worldInstanceId === action.worldInstanceId) state.active = null;
    }
    if (action.operation === 'open-world' || action.operation === 'open-campaign' || action.operation === 'create-campaign') {
      const world = this.catalog.openWorld(action.worldInstanceId);
      try {
        if (action.operation === 'create-campaign') {
          const existing = world.get({ kind: 'campaign', recordId: action.campaignId });
          const image = existing ? JSON.parse(existing.json).image as string | undefined : action.imagePath ? world.importAsset(action.imagePath).hash : undefined;
          const handler = sessionHandlers({ authorize: () => false, now: () => new Date().toISOString() })['campaign.create']!;
          const result = world.execute({ protocolVersion: 1, requestId: randomUUID(), actorWindowRole: 'storyteller', operation: 'campaign.create', worldInstanceId: world.worldInstanceId,
            commandId: action.commandId, expectedRecordVersions: [{ kind: 'campaign', recordId: action.campaignId, version: null }],
            payload: { campaignId: action.campaignId, document: { schema: 'campaign.v1', ...(image ? { image } : {}), name: action.name, description: action.description, ruleset: 'SRD 5.2.1', party: [], elapsedSeconds: 0 } } }, handler);
          if (!result.response.ok) throw new Error(result.response.error.message);
        }
        if (action.operation !== 'open-world') campaignDocumentSchema.parse(JSON.parse(world.get({ kind: 'campaign', recordId: action.campaignId })?.json ?? 'null'));
        state.active = { worldInstanceId: world.worldInstanceId, campaignId: action.operation === 'open-world' ? null : action.campaignId };
      } finally { world.close(); }
    }
    if (action.operation === 'open-tab' || action.operation === 'close-tab') {
      if (state.active?.worldInstanceId !== action.worldInstanceId || state.active.campaignId !== action.campaignId) throw new Error('Workspace belongs to another campaign');
      const key = `${action.worldInstanceId}:${action.campaignId}`;
      const layout = state.layouts[key] ?? emptyLayout();
      if (action.operation === 'open-tab') {
        const tab = action.tab;
        if (!layout.tabs.some(t => tabKey(t) === tabKey(tab))) layout.tabs.push(tab);
        layout.focus = tabKey(tab);
      } else if (action.key !== 'home') {
        const index = layout.tabs.findIndex(t => tabKey(t) === action.key);
        if (index >= 0) { layout.tabs.splice(index, 1); if (layout.focus === action.key) layout.focus = tabKey(layout.tabs[Math.max(0, index - 1)]!); }
      }
      state.layouts[key] = layout;
    }
    if (state.active) state.opened[state.active.worldInstanceId] = new Date().toISOString();
    // Validate the destination before acknowledging or replacing the last working navigation.
    const view = this.view(state);
    this.store.write(state);
    return view;
  }
  private view(state: ReturnType<WorkspaceStore['read']>): WorkspaceView {
    const view: WorkspaceView = { worlds: [], active: state.active, campaigns: [], layout: emptyLayout(), records: [], home: { party: [], sessions: [], areas: [], activity: [] } };
    for (const entry of this.catalog.listWorlds()) {
      let available = false; let campaigns = state.campaigns[entry.worldInstanceId] ?? [];
      try { const w = this.catalog.openWorld(entry.worldInstanceId); try { campaigns = w.list('campaign').map(r => ({ id: r.recordId, name: campaignDocumentSchema.parse(JSON.parse(r.json)).name })); available = true; state.campaigns[entry.worldInstanceId] = campaigns; } finally { w.close(); } } catch { /* Keep unavailable recent entries recoverable. */ }
      view.worlds.push({ ...entry, available, campaigns, lastOpened: state.opened[entry.worldInstanceId] ?? null });
    }
    if (!state.active) return workspaceViewSchema.parse(view);
    let world: WorldRepository;
    try { world = this.catalog.openWorld(state.active.worldInstanceId); } catch { state.active = null; view.active = null; return workspaceViewSchema.parse(view); }
    try {
      view.campaigns = world.list('campaign').map(r => ({ id: r.recordId, name: campaignDocumentSchema.parse(JSON.parse(r.json)).name }));
      const campaignId = state.active.campaignId;
      if (!campaignId) return workspaceViewSchema.parse(view);
      const record = world.get({ kind: 'campaign', recordId: campaignId });
      if (!record) { state.active.campaignId = null; view.active = state.active; return workspaceViewSchema.parse(view); }
      const campaign = campaignDocumentSchema.parse(JSON.parse(record.json));
      view.layout = state.layouts[`${world.worldInstanceId}:${campaignId}`] ?? emptyLayout();
      const sessions = world.list('session').map(r => ({ id: r.recordId, ...sessionDocumentSchema.parse(JSON.parse(r.json)) }));
      view.home.sessions = sessions.filter(s => s.campaignId === campaignId).sort((a,b) => b.startedAt.localeCompare(a.startedAt)).map(({ id, title, status, startedAt }) => ({ id, title, status, startedAt }));
      view.home.party = campaign.party.flatMap(id => { const r = world.get({ kind: 'entity', recordId: id }); if (!r) return []; const d = entityDocumentSchema.parse(JSON.parse(r.json)); return [{ id, name: d.name, hp: d.hp, maxHp: d.maxHp }]; });
      view.home.areas = world.list('area-template').map(r => ({ id: r.recordId, name: JSON.parse(r.json).name ?? 'Area', kind: 'area-template' }));
      for (const tab of view.layout.tabs) if (tab.type === 'record') {
        const r = world.get(tab.reference);
        const owner = sessions.find(s => s.status === 'in-progress' && s.members.some(m => m.kind === tab.reference.kind && m.recordId === tab.reference.recordId));
        view.records.push({ key: tabKey(tab), name: r ? JSON.parse(r.json).name ?? JSON.parse(r.json).title ?? tab.reference.kind : 'Unavailable record', available: !!r, ownerSessionId: owner?.id ?? null });
      }
      view.home.activity = recordKindSchema.options.flatMap(kind => world.list(kind).flatMap(r =>
        world.history({ kind: r.kind, recordId: r.recordId }).map(h => {
          const after = JSON.parse(h.afterState);
          const value = after ? JSON.parse(after.record.json) : {};
          return { key: `${r.kind}:${r.recordId}`, name: value.name ?? value.title ?? value.data?.name ?? value.data?.title ?? r.kind,
            revision: h.revision, timestamp: value.metadata?.timestamp ?? (h.beforeState === 'null' ? value.startedAt ?? null : null),
            change: h.beforeState === 'null' ? 'Created' : 'Updated' };
        }))).sort((a,b) => b.revision-a.revision).slice(0,10);
      return workspaceViewSchema.parse(view);
    } finally { world.close(); }
  }
  close(): void { this.store.close(); }
}
