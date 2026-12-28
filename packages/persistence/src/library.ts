import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { canonical, versionKey, libraryDefinitionSchema, type LibraryDefinition, type SourceVersion } from '../../contracts/src/library';
import { OriginalAssetStore } from '@dnd/assets/originals';
import { openWriter } from './database';
import { checkStorageEntry, localDirectory } from './layout';

/** Independent global library database. Immutable revisions and originals are never pruned here. */
export class LibraryStore {
  private readonly db;
  readonly folder: string;
  readonly assets: OriginalAssetStore;
  constructor(folder: string) {
    this.folder = localDirectory(folder, true);
    for (const part of ['assets', 'assets/sha256']) { checkStorageEntry(join(this.folder, part), true); mkdirSync(join(this.folder, part), { recursive: true }); }
    this.assets = new OriginalAssetStore(this.folder);
    const file = join(this.folder, 'library.sqlite');
    for (const suffix of ['', '-wal', '-shm', '-journal']) checkStorageEntry(file + suffix);
    this.db = openWriter(file, 0x444e444c, [db => db.exec(`
      CREATE TABLE versions (id TEXT NOT NULL, revision TEXT NOT NULL, json TEXT NOT NULL CHECK(json_valid(json)), PRIMARY KEY(id, revision)) STRICT;
      CREATE TABLE heads (id TEXT PRIMARY KEY, revision TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(id,revision) REFERENCES versions(id,revision)) STRICT;
      CREATE TRIGGER immutable_versions_update BEFORE UPDATE ON versions BEGIN SELECT RAISE(ABORT, 'Immutable library history'); END;
      CREATE TRIGGER immutable_versions_delete BEFORE DELETE ON versions BEGIN SELECT RAISE(ABORT, 'Immutable library history'); END;
    `)], true);
  }
  get(ref: SourceVersion): LibraryDefinition | undefined {
    const json = this.db.prepare('SELECT json FROM versions WHERE id=? AND revision=?').pluck().get(ref.id, ref.revision);
    return json ? libraryDefinitionSchema.parse(JSON.parse(String(json))) : undefined;
  }
  head(id: string): LibraryDefinition | undefined {
    const row = this.db.prepare('SELECT revision FROM heads WHERE id=?').pluck().get(id);
    return row ? this.get({ id, revision: String(row) }) : undefined;
  }
  list(): LibraryDefinition[] {
    return this.db.prepare('SELECT v.json FROM heads h JOIN versions v USING(id,revision) WHERE h.hidden=0 ORDER BY id').pluck().all().map(json => libraryDefinitionSchema.parse(JSON.parse(String(json))));
  }
  /** Authority API; D01 supplies typed validators before authoring. Expected heads prevent lost updates. */
  publish(definition: LibraryDefinition, expected: string | null): void {
    this.retain([definition], new Map([[definition.id, expected]]));
  }
  archive(definitions: LibraryDefinition[]): void {
    const parsed = definitions.map(d => libraryDefinitionSchema.parse(d)), pending = new Map(parsed.map(d => [versionKey(d), d]));
    this.db.transaction(() => {
      for (const d of parsed) {
        const old = this.get(d);
        if (old && canonical(old) !== canonical(d)) throw new Error('Immutable definition version collision');
        for (const hash of d.assets) this.assets.verify(hash);
        for (const dep of d.dependencies) if (!pending.has(versionKey(dep)) && !this.get(dep)) throw new Error('Missing global dependency');
        this.db.prepare('INSERT INTO versions VALUES (?,?,?) ON CONFLICT DO NOTHING').run(d.id, d.revision, canonical(d));
      }
    })();
  }
  retain(definitions: LibraryDefinition[], expected: ReadonlyMap<string, string | null>): void {
    const parsed = definitions.map(d => libraryDefinitionSchema.parse(d));
    const pending = new Map(parsed.map(d => [versionKey(d), d]));
    if (pending.size !== parsed.length || new Set(parsed.map(d => d.id)).size !== parsed.length) throw new Error('Repeated library identity');
    this.db.transaction(() => {
      for (const d of parsed) {
        const old = this.get(d), head = this.head(d.id);
        if (old && canonical(old) !== canonical(d)) throw new Error('Immutable definition version collision');
        // Exact retry is idempotent, but may never roll back a newer head.
        if (head?.revision === d.revision && old) continue;
        if (old && head) throw new Error('A retained revision cannot replace a newer global head');
        if (!expected.has(d.id) || (head?.revision ?? null) !== expected.get(d.id)) throw new Error('Global source changed; preview again');
        if (head?.builtin && !d.builtin) throw new Error('Built-in originals are immutable; publish a new custom identity');
        if (head && head.builtin !== d.builtin) throw new Error('Definition ownership cannot change');
        for (const hash of d.assets) this.assets.verify(hash);
        for (const dep of d.dependencies) if (!pending.has(versionKey(dep)) && !this.get(dep)) throw new Error('Missing global dependency');
        this.db.prepare('INSERT INTO versions VALUES (?,?,?) ON CONFLICT DO NOTHING').run(d.id, d.revision, canonical(d));
        this.db.prepare('INSERT INTO heads(id,revision) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, hidden=0').run(d.id, d.revision);
      }
    })();
  }
  /** Ordinary deletion hides a head only; historical/campaign dependencies remain readable. */
  hide(id: string): { usages: SourceVersion[] } {
    const head = this.head(id); if (!head) throw new Error('Definition unavailable');
    if (head.builtin) throw new Error('Built-in originals are immutable');
    const usages = (this.db.prepare('SELECT json FROM versions').pluck().all() as string[]).map(json => libraryDefinitionSchema.parse(JSON.parse(json)))
      .filter(d => d.dependencies.some(dep => dep.id === id)).map(({ id, revision }) => ({ id, revision }));
    if (usages.length) return { usages };
    this.db.prepare('UPDATE heads SET hidden=1 WHERE id=?').run(id); return { usages };
  }
  close(): void { this.db.close(); }
}
