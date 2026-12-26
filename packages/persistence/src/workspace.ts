import { join } from 'node:path';
import { z } from 'zod';
import { idSchema, tabStateSchema } from '@dnd/contracts';
import { openWriter } from './database';
import { checkStorageEntry, localDirectory } from './layout';
const stateSchema = z.object({
  active: z.object({ worldInstanceId: idSchema, campaignId: idSchema.nullable() }).strict().nullable(),
  layouts: z.record(z.string(), tabStateSchema),
  opened: z.record(z.string(), z.string()),
  descriptions: z.record(z.string(), z.string()),
  campaigns: z.record(z.string(), z.array(z.object({ id: idSchema, name: z.string() }).strict())).default({}),
}).strict();
export type WorkspaceState = z.infer<typeof stateSchema>;
/** Local navigation preferences, deliberately outside the world's revision/history. */
export class WorkspaceStore {
  private readonly db;
  constructor(folder: string) {
    const file = join(localDirectory(folder, true), 'workspace.sqlite');
    for (const suffix of ['', '-wal', '-shm', '-journal']) checkStorageEntry(file + suffix);
    this.db = openWriter(file, 0x444e4455, [db => db.exec('CREATE TABLE preferences (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL CHECK(json_valid(json))) STRICT')], true);
  }
  read(): WorkspaceState {
    const row = this.db.prepare('SELECT json FROM preferences WHERE id=1').pluck().get();
    return row ? stateSchema.parse(JSON.parse(String(row))) : { active: null, layouts: {}, opened: {}, descriptions: {}, campaigns: {} };
  }
  write(state: WorkspaceState): void {
    this.db.prepare('INSERT INTO preferences VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(JSON.stringify(stateSchema.parse(state)));
  }
  close(): void { this.db.close(); }
}
