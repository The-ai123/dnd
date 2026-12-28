import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { OriginalAssetStore } from '@dnd/assets/originals';
import { editorDocumentSchema, type WorldCommand } from '@dnd/contracts';
import { createEditorHandler } from '../../../packages/engine/src/documents';
import { canonical, planLibraryChange, versionKey } from '../../../packages/engine/src/library';
import { campaignLibrarySchema, libraryActionSchema, libraryDefinitionSchema, libraryViewSchema,
  type CampaignLibrary, type LibraryAction, type LibraryDefinition, type LibraryPreview, type LibraryView } from '../../../packages/contracts/src/library';
import { LibraryStore } from '../../../packages/persistence/src/library';
import { CatalogRepository, WorldRepository } from '@dnd/persistence';

type Context = { worldInstanceId: string; campaignId: string | null } | null;
type Pending = { context: string; preview: LibraryPreview; version: number | null; campaignVersion: number;
  draftId: string; timestamp: string; state: CampaignLibrary; plan?: ReturnType<typeof planLibraryChange>;
  published?: LibraryDefinition; publishedCommitted?: boolean; expectedHead?: string | null; command?: WorldCommand; decisions?: string };
export class LibraryHost {
  readonly store: LibraryStore;
  private pending: Pending | undefined;
  constructor(private readonly catalog: CatalogRepository, private readonly active: () => Context,
    private readonly supports: (schemaId: string) => boolean = id => ['library.v1', 'content.v1'].includes(id)) {
    this.store = new LibraryStore(join(catalog.folder, 'global-library'));
  }
  private state(world: WorldRepository, campaignId: string): { state: CampaignLibrary; version: number | null } {
    const record = world.get({ kind: 'definition', recordId: campaignId });
    if (!record) return { state: { schema: 'campaign-library.v1', campaignId, copies: {}, retained: [] }, version: null };
    const doc = editorDocumentSchema.parse(JSON.parse(record.json));
    if (doc.schemaId !== 'campaign-library.v1') throw new Error('Incompatible campaign library');
    const state = campaignLibrarySchema.parse(doc.data);
    if (state.campaignId !== campaignId) throw new Error('Campaign ownership mismatch');
    return { state, version: record.version };
  }
  run(input: LibraryAction): LibraryView {
    const action = libraryActionSchema.parse(input), active = this.active();
    if (this.pending?.context !== canonical(active)) this.pending = undefined;
    if (!active?.campaignId) throw new Error('Choose a campaign to use the library');
    const context = canonical(active), campaignId = active.campaignId;
    const world = this.catalog.openWorld(active.worldInstanceId);
    try {
      const campaign = world.get({ kind: 'campaign', recordId: campaignId });
      if (!campaign) throw new Error('Campaign unavailable');
      let { state, version } = this.state(world, campaignId);
      if (action.operation === 'preview') {
        const common = { context, version, campaignVersion: campaign.version, state, draftId: randomUUID(), timestamp: new Date().toISOString() };
        if (action.kind === 'publish') {
          const copy = state.copies[action.source.id];
          if (!copy || copy.base.revision !== action.source.revision) throw new Error('Campaign copy changed; reload');
          const expectedHead = this.store.head(copy.base.id)?.revision ?? null;
          const published = libraryDefinitionSchema.parse({ ...copy.current, id: copy.base.builtin ? randomUUID() : copy.base.id,
            revision: randomUUID(), builtin: false, provenance: { ...copy.current.provenance, publishedFrom: copy.base } });
          const blockers = expectedHead !== null && expectedHead !== copy.base.revision && !copy.base.builtin ? ['Global source changed; update the campaign copy before publishing'] : [];
          this.pending = { ...common, published, expectedHead: copy.base.builtin ? null : expectedHead,
            preview: { token: randomUUID(), kind: 'publish', name: published.name, changes: [{ id: published.id, field: '/', before: copy.base, local: copy.current, incoming: published, conflict: false, localOnly: false }],
              dependencies: published.dependencies, assets: published.assets, blockers } };
        } else {
          const head = this.store.head(action.source.id);
          if (!head || head.revision !== action.source.revision) throw new Error('Source changed; reload the library');
          const plan = planLibraryChange(state, action.source, action.kind, ref => this.store.get(ref), this.supports);
          for (const hash of plan.preview.assets) { try { this.store.assets.verify(hash); } catch { plan.preview.blockers.push(`Unavailable original asset ${hash}`); } }
          this.pending = { ...common, plan, preview: { ...plan.preview, token: randomUUID() } };
        }
      }
      if (action.operation === 'apply') {
        const pending = this.pending;
        if (!pending || pending.preview.token !== action.token) throw new Error('Preview expired; preview again');
        if (pending.preview.blockers.length) throw new Error(pending.preview.blockers.join('; '));
        const decisions = canonical(action.decisions);
        if (pending.decisions && pending.decisions !== decisions) throw new Error('Retry decisions changed; preview again');
        if (pending.published && !pending.publishedCommitted) {
          if (Object.keys(action.decisions).length) throw new Error('Unexpected publish decisions');
          if (version !== pending.version) throw new Error('Campaign copy changed; preview again');
          const originals = new OriginalAssetStore(world.folder);
          const needed = new Map<string, LibraryDefinition>();
          const visit = (d: LibraryDefinition) => { const key = versionKey(d); if (needed.has(key)) return; needed.set(key, d);
            for (const dep of d.dependencies) { const exact = pending.state.retained.find(v => versionKey(v) === versionKey(dep)); if (!exact) throw new Error('Missing retained dependency'); visit(exact); } };
          visit(pending.published);
          for (const d of needed.values()) for (const hash of d.assets) this.store.assets.ingest(originals.path(hash));
          this.store.archive([...needed.values()].filter(d => versionKey(d) !== versionKey(pending.published!)));
          this.store.publish(pending.published, pending.expectedHead ?? null);
          pending.publishedCommitted = true;
          pending.decisions = decisions;
        } else if (!pending.published) {
          const plan = pending.plan!;
          if (!pending.command) {
            // Freeze source heads at preview; never silently adopt a later generation.
            const root = plan.incoming[0]!;
            if (this.store.head(root.id)?.revision !== root.revision) throw new Error('Global source changed; preview again');
            const next = plan.next(action.decisions);
            const hashes = [...new Set(next.retained.flatMap(d => d.assets).concat(Object.values(next.copies).flatMap(c => c.current.assets)))].sort();
            for (const hash of hashes) {
              if (world.originalAsset(hash)) new OriginalAssetStore(world.folder).verify(hash);
              else world.importAsset(this.store.assets.path(hash));
            }
            pending.command = {
              protocolVersion: 1, requestId: randomUUID(), commandId: action.commandId, actorWindowRole: 'storyteller', worldInstanceId: active.worldInstanceId,
              operation: 'editor.commit', expectedRecordVersions: [
                { kind: 'definition', recordId: campaignId, version: pending.version }, { kind: 'draft', recordId: pending.draftId, version: null },
                { kind: 'campaign', recordId: campaignId, version: pending.campaignVersion }],
              payload: { target: { kind: 'definition', recordId: campaignId }, draftId: pending.draftId, schemaId: 'campaign-library.v1',
                raw: { snapshot: canonical(next) }, mode: 'apply', assets: hashes, links: [{ kind: 'campaign', recordId: campaignId }] },
            };
            pending.decisions = decisions;
          }
          if (pending.command.commandId !== action.commandId) throw new Error('Retry requires the same command identity');
          const handler = createEditorHandler({ schemas: { 'campaign-library.v1': raw => ({ ok: true, data: campaignLibrarySchema.parse(JSON.parse(raw.snapshot!)) }) },
            metadata: () => ({ actor: 'storyteller', source: `library.${pending.preview.kind}`, timestamp: pending.timestamp }), authorize: () => {} });
          const result = world.execute(pending.command, handler);
          if (!result.response.ok) throw new Error(result.response.error.message);
          ({ state, version } = this.state(world, campaignId));
        }
      }
      const heads = this.store.list(), ids = new Set(heads.map(d => d.id));
      const entries = [...heads, ...Object.values(state.copies).filter(c => !ids.has(c.base.id)).map(c => c.base)].map(d => {
        const copy = state.copies[d.id];
        return { id: d.id, revision: d.revision, name: copy?.current.name ?? d.name, category: d.category, builtin: d.builtin,
          copied: !!copy, campaignRevision: copy?.base.revision ?? null, updateAvailable: !!copy && copy.base.revision !== d.revision, sourceAvailable: ids.has(d.id) };
      });
      return libraryViewSchema.parse({ entries, preview: action.operation === 'preview' ? this.pending?.preview ?? null : null, saved: true });
    } finally { world.close(); }
  }
  invalidatePreviews(): void { this.pending = undefined; }
  close(): void { this.store.close(); }
}
