import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative, sep, isAbsolute } from 'node:path';
import { OPEN5E_COMMIT, normalizeOpen5e, type NormalizeInput, type SourceFile } from './adapters/open5e/adapter.ts';
import { baselineReviewSchema } from './schemas.ts';

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function contained(root: string, path: string): string {
  const file = resolve(root, path), rel = relative(root, file);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`) || resolve(file) === root) throw new Error('Source path escapes snapshot');
  return file;
}
/** Local-only build input. No network APIs, Django imports or application startup side effects. */
export function loadPinnedInput(root: string): NormalizeInput {
  const snapshot = resolve(root, 'data/upstream/open5e', OPEN5E_COMMIT);
  const manifest = readJson(resolve(snapshot, 'manifest.json')) as {
    commit: string; files: { path: string; sha256: string; git_blob_sha1: string }[];
  };
  const origin = readJson(resolve(root, 'docs/content/origin-blobs.json')) as { commit: string; blobs: Record<string, string> };
  if (manifest.commit !== OPEN5E_COMMIT || origin.commit !== OPEN5E_COMMIT) throw new Error('Snapshot commit mismatch');
  const expected = new Set(manifest.files.map(file => file.path));
  if (expected.size !== manifest.files.length || JSON.stringify([...expected].sort()) !== JSON.stringify(Object.keys(origin.blobs).sort())) throw new Error('Snapshot manifest differs from origin receipt');
  const actual: string[] = [];
  function walk(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not allowed in pinned snapshot');
      if (entry.isDirectory()) walk(file); else actual.push(relative(snapshot, file).split(sep).join('/'));
    }
  }
  walk(snapshot);
  if (JSON.stringify(actual.filter(p => p !== 'manifest.json').sort()) !== JSON.stringify([...expected].sort())) throw new Error('Snapshot file set mismatch');
  const files: SourceFile[] = [];
  for (const entry of manifest.files) {
    const bytes = readFileSync(contained(snapshot, entry.path));
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (sha256(bytes) !== entry.sha256 || blob !== origin.blobs[entry.path] || blob !== entry.git_blob_sha1) throw new Error(`Snapshot hash mismatch: ${entry.path}`);
    if (entry.path.endsWith('.json')) {
      const records: unknown = JSON.parse(bytes.toString('utf8'));
      if (!Array.isArray(records)) throw new Error(`Fixture must be an array: ${entry.path}`);
      files.push({ path: entry.path, sha256: entry.sha256, records });
    }
  }
  const jsonl = (path: string): unknown[] => readFileSync(resolve(root, path), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
  const baselineReview = baselineReviewSchema.parse(readJson(resolve(root, 'docs/content/baseline-review.json')));
  if (baselineReview.status === 'reviewed') for (const evidence of baselineReview.evidence) {
    if (sha256(readFileSync(contained(resolve(root), evidence.path))) !== evidence.sha256) throw new Error(`Baseline review evidence hash mismatch: ${evidence.path}`);
  }
  return {
    files, corrections: readJson(resolve(root, 'data/corrections/srd-5.2.1/corrections.json')),
    correctionFileSha256: sha256(readFileSync(resolve(root, 'data/corrections/srd-5.2.1/corrections.json'))),
    coverage: jsonl('docs/content/coverage-catalog.jsonl'), policy: readJson(resolve(root, 'docs/content/coverage-policy.json')), baselineReview,
    printedHeadings: jsonl('docs/content/printed-heading-reconciliation.jsonl') as NormalizeInput['printedHeadings'],
  };
}
export const auditPinnedContent = (root: string) => normalizeOpen5e(loadPinnedInput(root));
