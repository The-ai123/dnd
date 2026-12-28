import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPinnedBundle, loadOfflineBundle, writeBundleGeneration } from './bundle-files.ts';
import { canonical } from './adapters/open5e/adapter.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const args = new Set(process.argv.slice(2));
if ([...args].some(arg => !['--review', '--write', '--check'].includes(arg)) || args.has('--write') === args.has('--check')) throw new Error('Use exactly --write or --check, with optional --review');
const purpose = args.has('--review') ? 'review' : 'seed';
const bundle = buildPinnedBundle(root, purpose);
const parent = resolve(root, 'packages/content/generated', purpose === 'review' ? 'review' : 'release');
if (args.has('--write')) console.log(canonical({ ...writeBundleGeneration(parent, bundle), bundleId: bundle.manifest.bundleId, status: bundle.manifest.status }));
else {
  const loaded = loadOfflineBundle(resolve(parent, bundle.manifest.bundleId), bundle.manifest.bundleId, purpose);
  console.log(canonical({ bundleId: loaded.manifest.bundleId, records: loaded.records.length, status: loaded.manifest.status, verified: true }));
}
