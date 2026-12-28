import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { OriginalAssetStore, PyramidJobs, ImageJobError, verifyPyramid, type PyramidJob } from '@dnd/assets';

const jobs = new PyramidJobs();
const running = new Map<number, AbortController>();

/** Trusted host-only worker interface, deliberately absent from renderer bridges. */
process.parentPort?.on('message', async ({ data }: { data: { id: number; method: string; input: unknown } }) => {
  try {
    if (data.method === 'cancel') {
      if (typeof data.input !== 'number') throw new Error('Missing job request ID');
      running.get(data.input)?.abort();
      process.parentPort?.postMessage({ id: data.id, result: true }); return;
    }
    const controller = new AbortController(); running.set(data.id, controller);
    try {
      if (data.method === 'probe') {
        if (typeof data.input !== 'string') throw new Error('Missing probe directory');
        const worldFolder = data.input;
        await mkdir(join(worldFolder, 'assets', 'sha256'), { recursive: true });
        const source = join(worldFolder, 'fixture.png');
        await sharp({ create: { width: 1024, height: 768, channels: 4, background: '#283b40' } }).png().toFile(source);
        const original = new OriginalAssetStore(worldFolder).ingest(source);
        await rm(source);
        const result = await jobs.run({ worldFolder, hash: original.hash, signal: controller.signal });
        await verifyPyramid(result);
        process.parentPort?.postMessage({ id: data.id, result });
      } else if (data.method === 'pyramid') {
        const input = data.input as Partial<PyramidJob> | null;
        if (!input || typeof input.worldFolder !== 'string' || typeof input.hash !== 'string') throw new Error('Invalid image job');
        const result = await jobs.run({ worldFolder: input.worldFolder, hash: input.hash, signal: controller.signal });
        process.parentPort?.postMessage({ id: data.id, result });
      } else throw new Error('Unknown asset operation');
    } finally { running.delete(data.id); }
  } catch (error) {
    process.parentPort?.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Asset job failed',
      code: error instanceof ImageJobError ? error.code : 'DECODE_FAILED' });
  }
});
