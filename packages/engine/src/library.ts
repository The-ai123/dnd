import { canonical, versionKey, libraryDefinitionSchema, type CampaignLibrary, type LibraryDefinition, type LibraryPreview, type SourceVersion } from '../../contracts/src/library';
export { canonical, versionKey } from '../../contracts/src/library';
const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b);
type Json = LibraryDefinition['fields'][string];
type Fields = Record<string, Json>;
const editable = (d: LibraryDefinition): Fields => ({ name: d.name, schemaId: d.schemaId, fields: d.fields, dependencies: d.dependencies, assets: d.assets });
const object = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const pathPart = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');
export const decisionKey = (id: string, field: string) => JSON.stringify([id, field]);
export interface LibraryPlan {
  preview: Omit<LibraryPreview, 'token'>;
  incoming: LibraryDefinition[];
  next(decisions: Record<string, 'local' | 'incoming'>): CampaignLibrary;
}
/** Pure three-way merge. Arrays (including pinned dependency/asset lists) are individual fields. */
export function planLibraryChange(state: CampaignLibrary, root: SourceVersion, kind: 'copy' | 'update',
  get: (ref: SourceVersion) => LibraryDefinition | undefined, supports: (schemaId: string) => boolean): LibraryPlan {
  const incoming: LibraryDefinition[] = [], seen = new Set<string>(), blockers: string[] = [];
  const visit = (ref: SourceVersion) => {
    const key = versionKey(ref); if (seen.has(key)) return; seen.add(key);
    const found = get(ref);
    if (!found) { blockers.push(`Missing dependency ${ref.id}@${ref.revision}`); return; }
    const d = libraryDefinitionSchema.parse(found);
    if (d.id !== ref.id || d.revision !== ref.revision) throw new Error('Source identity mismatch');
    if (!supports(d.schemaId)) blockers.push(`Unsupported definition schema ${d.schemaId}: ${d.name}`);
    incoming.push(d); for (const dep of d.dependencies) visit(dep);
  };
  visit(root);
  const rootCopy = state.copies[root.id];
  if (kind === 'copy' && rootCopy) blockers.push('Already copied; use Update Available');
  if (kind === 'update' && !rootCopy) blockers.push('Copy to Campaign first');
  // A campaign cannot simultaneously adopt two different incoming versions of one definition.
  if (new Set(incoming.map(d => d.id)).size !== incoming.length) blockers.push('Dependency closure requires incompatible versions of the same definition');
  const changes: LibraryPreview['changes'] = [];
  function merge(id: string, base: unknown, local: unknown, next: unknown, path: string, decisions?: Record<string, 'local' | 'incoming'>): unknown {
    if (equal(base, next)) {
      if (!decisions && !equal(base, local)) changes.push({ id, field: path || '/', before: (base ?? null) as Json, incoming: (next ?? null) as Json, local: (local ?? null) as Json, conflict: false, localOnly: true });
      return local;
    }
    if (object(base) && object(local) && object(next)) {
      const result: Fields = Object.create(null);
      for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(next)])) {
        const value = merge(id, base[key], local[key], next[key], path + '/' + pathPart(key), decisions);
        if (value !== undefined) result[key] = value as Json;
      }
      return result;
    }
    const conflict = !equal(local, base) && !equal(local, next);
    if (!decisions) changes.push({ id, field: path, before: (base ?? null) as Json, local: (local ?? null) as Json, incoming: (next ?? null) as Json, conflict, localOnly: false });
    if (conflict && decisions) {
      const choice = decisions[decisionKey(id, path)];
      if (!choice) throw new Error(`Resolve conflict for ${id} ${path}`);
      return choice === 'local' ? local : next;
    }
    return next;
  }
  for (const d of incoming) {
    const old = state.copies[d.id];
    if (old) merge(d.id, editable(old.base), editable(old.current), editable(d), '');
    else changes.push({ id: d.id, field: '/', before: null, local: null, incoming: editable(d), conflict: false, localOnly: false });
  }
  const preview = { kind, name: incoming.find(d => d.id === root.id)?.name ?? root.id, changes,
    dependencies: incoming.map(({ id, revision }) => ({ id, revision })), assets: [...new Set(incoming.flatMap(d => d.assets))].sort(), blockers };
  return { preview, incoming, next(decisions) {
    if (blockers.length) throw new Error(blockers.join('; '));
    const allowed = new Set(changes.filter(c => c.conflict).map(c => decisionKey(c.id, c.field)));
    if (Object.keys(decisions).some(k => !allowed.has(k))) throw new Error('Unexpected conflict decision');
    const copies = { ...state.copies }, retained = new Map(state.retained.map(d => [versionKey(d), d]));
    for (const d of incoming) {
      const old = copies[d.id];
      const current = libraryDefinitionSchema.parse(old ? { ...d, ...merge(d.id, editable(old.base), editable(old.current), editable(d), '', decisions) as Fields } : d);
      if (!supports(current.schemaId)) throw new Error('Selected local schema is unsupported');
      copies[d.id] = { base: d, current };
      const key = versionKey(d), previous = retained.get(key);
      if (previous && !equal(previous, d)) throw new Error('Retained immutable version collision');
      retained.set(key, d);
    }
    for (const copy of Object.values(copies)) for (const dep of copy.current.dependencies) {
      if (!retained.has(versionKey(dep))) throw new Error('Selected local dependency is unavailable');
    }
    return { ...state, copies, retained: [...retained.values()] };
  } };
}
