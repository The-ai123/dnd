import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPinnedBundle, loadOfflineBundle } from './bundle-files.ts';
import { digest } from './adapters/open5e/adapter.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const purpose = process.argv.includes('--review') ? 'review' : 'seed';
const built = buildPinnedBundle(root, purpose);
const bundle = loadOfflineBundle(resolve(root, 'packages/content/generated', purpose === 'review' ? 'review' : 'release', built.manifest.bundleId), built.manifest.bundleId, purpose);
const report = { formatVersion: 1, bundleId: bundle.manifest.bundleId, normalizationRevision: bundle.manifest.normalizationRevision,
  status: bundle.manifest.status, baselineComplete: bundle.manifest.baselineComplete,
  originalRows: bundle.manifest.originalRows, normalizedRows: bundle.records.length, files: built.files.size,
  bytes: [...built.files.values()].reduce((n, bytes) => n + bytes.byteLength, 0),
  categories: bundle.manifest.categories, dataStatus: bundle.manifest.dataStatus,
  categoryFixtures: Object.keys(bundle.manifest.categories).sort().map(category => {
    const record = bundle.records.find(r => r.category === category)!;
    return { category, id: record.id, model: record.source.model, key: record.source.pk, sha256: digest(record) };
  }),
};
const bytes = `${JSON.stringify(report, null, 2)}\n`, path = resolve(root, 'docs/content/s03-bundle-report.json');
if (process.argv.includes('--write')) writeFileSync(path, bytes);
else if (readFileSync(path, 'utf8') !== bytes) throw new Error('Bundle regression evidence differs; review before --write');
console.log(JSON.stringify({ bundleId: report.bundleId, records: report.normalizedRows, categories: Object.keys(report.categories).length, files: report.files, status: report.status }));
