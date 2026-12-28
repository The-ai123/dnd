import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundleManifestSchema, diffContentBundles } from './bundle.ts';
import { loadOfflineBundle } from './bundle-files.ts';

const [before, after, ...extra] = process.argv.slice(2);
if (!before || !after || extra.length) throw new Error('Usage: diff.ts <old-generation-directory> <new-generation-directory>');
const load = (path: string) => {
  const manifest = bundleManifestSchema.parse(JSON.parse(readFileSync(resolve(path, 'manifest.json'), 'utf8')));
  return loadOfflineBundle(path, manifest.bundleId, 'review');
};
console.log(JSON.stringify(diffContentBundles(load(before), load(after)), null, 2));
