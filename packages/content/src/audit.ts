import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPinnedContent } from './load.ts';
import { canonical, digest } from './adapters/open5e/adapter.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const result = auditPinnedContent(root);
const count = (values: string[]) => Object.fromEntries([...new Set(values)].sort().map(key => [key, values.filter(v => v === key).length]));
const evidence = {
  formatVersion: 1, adapterRevision: result.adapterRevision, revision: result.revision,
  recordCount: result.records.length, rejectedCount: result.rejected.length,
  normalizedSha256: digest(result.records), baselineComplete: result.baselineComplete,
  classTableRows: result.classTables.length, classTablesSha256: digest(result.classTables),
  categories: count(result.records.map(r => r.category)),
  dataStatus: count(result.records.map(r => r.coverage.data)),
  scope: count(result.records.map(r => r.coverage.scope)),
  dependencyStatus: count(result.records.flatMap(r => r.dependencies.map(d => d.status))),
  diagnosticCounts: count(result.diagnostics.map(d => d.code)),
  diagnostics: result.diagnostics,
};
const expected = `${JSON.stringify(evidence, null, 2)}\n`;
const path = resolve(root, 'docs/content/normalization-report.json');
if (process.argv.includes('--write')) writeFileSync(path, expected);
else if (readFileSync(path, 'utf8') !== expected) throw new Error('Normalization evidence differs; review before regenerating with --write');
console.log(canonical({ records: result.records.length, rejected: result.rejected.length, diagnostics: evidence.diagnosticCounts, baselineComplete: result.baselineComplete }));
