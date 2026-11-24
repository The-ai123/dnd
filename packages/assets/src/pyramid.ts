import sharp from 'sharp';
import { lstat, mkdir, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { availableParallelism, freemem } from 'node:os';
import { OriginalAssetStore } from './originals';

export type ImageJobCode = 'CANCELLED' | 'UNSUPPORTED' | 'RESOURCE_LIMIT' | 'DECODE_FAILED' | 'BUSY';
export class ImageJobError extends Error {
  constructor(readonly code: ImageJobCode, message: string) { super(message); }
}
export interface PyramidManifest {
  version: 1; width: number; height: number; tileSize: 256; maxLevel: number;
  format: 'png'; preview: 'preview.png';
}
export interface PyramidResult { hash: string; directory: string; manifest: PyramidManifest }
export interface PyramidJob {
  worldFolder: string; hash: string; signal?: AbortSignal;
  /** Engineering working-set allowance, not a product image-size limit. */
  memoryBytes?: number;
  /** Small preview bytes for authority-controlled loading UI; no original path is exposed. */
  onPreview?: (png: Uint8Array) => void;
}

const formats = new Set(['jpeg', 'png', 'webp', 'tiff']);
function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ImageJobError('CANCELLED', 'Image job cancelled; retry is safe.');
}

/** One conversion at a time in the dedicated asset process. Queued work is bounded too. */
export class PyramidJobs {
  private tail: Promise<unknown> = Promise.resolve();
  private queued = 0;
  constructor() {
    sharp.cache({ memory: 32, files: 16, items: 64 });
    sharp.concurrency(Math.min(2, availableParallelism()));
  }
  run(job: PyramidJob): Promise<PyramidResult> {
    if (this.queued >= 8) return Promise.reject(new ImageJobError('BUSY', 'Image queue is full; retry later.'));
    this.queued++;
    const result = this.tail.then(() => this.convert(job)).catch(error => {
      if (error instanceof ImageJobError) throw error;
      const message = String(error);
      throw new ImageJobError(/ENOSPC|ENOMEM|memory/i.test(message) ? 'RESOURCE_LIMIT' : 'DECODE_FAILED', message);
    });
    this.tail = result.catch(() => undefined).finally(() => { this.queued--; });
    return result;
  }
  private async convert(job: PyramidJob): Promise<PyramidResult> {
    cancelled(job.signal);
    const store = new OriginalAssetStore(job.worldFolder);
    // Authority grants an immutable original, never a renderer-supplied file path.
    store.verify(job.hash);
    const input = store.path(job.hash);
    const budget = job.memoryBytes ?? Math.min(512 * 1024 ** 2, Math.floor(freemem() / 4));
    if (!Number.isSafeInteger(budget) || budget < 16 * 1024 ** 2)
      throw new ImageJobError('RESOURCE_LIMIT', 'Insufficient image working memory; close other applications and retry.');
    // Keep libvips' default safety ceiling; budget additionally accounts for decoder buffers.
    const pixelLimit = Math.min(268402689, Math.floor(budget / 16));
    let metadata;
    try { metadata = await sharp(input, { limitInputPixels: pixelLimit, failOn: 'warning' }).metadata(); }
    catch (error) {
      const message = String(error);
      throw new ImageJobError(/pixel limit|memory/i.test(message) ? 'RESOURCE_LIMIT' : 'DECODE_FAILED', message);
    }
    if (!metadata.format || !formats.has(metadata.format) || (metadata.pages ?? 1) !== 1)
      throw new ImageJobError('UNSUPPORTED', 'Use a single-frame JPEG, PNG, WebP or TIFF image.');
    const swap = (metadata.orientation ?? 1) >= 5;
    const width = swap ? metadata.height! : metadata.width!;
    const height = swap ? metadata.width! : metadata.height!;
    if (!width || !height || width * height > pixelLimit)
      throw new ImageJobError('RESOURCE_LIMIT', 'Image exceeds the current decoder working-memory allowance.');
    const derived = join(job.worldFolder, 'derived');
    // OriginalAssetStore validates world/assets paths; derived must also be a real directory.
    await mkdir(derived, { recursive: true });
    if ((await lstat(derived)).isSymbolicLink()) throw new ImageJobError('DECODE_FAILED', 'Linked derived directory is not supported.');
    const disk = await statfs(derived);
    if (disk.bavail * disk.bsize < width * height * 8 + 1024 ** 2)
      throw new ImageJobError('RESOURCE_LIMIT', 'Insufficient free space for image tiles; free disk space and retry.');
    const id = randomUUID();
    const stage = join(derived, `.tiles-${id}.tmp`);
    const destination = join(derived, `${job.hash}-tiles-v1-${id}`);
    await mkdir(stage);
    try {
      cancelled(job.signal);
      // Native conversion stays awaited even after cancellation: no second decoder starts early.
      await sharp(input, { limitInputPixels: pixelLimit, failOn: 'warning' }).rotate()
        .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
        .png().toFile(join(stage, 'preview.png'));
      job.onPreview?.(await readFile(join(stage, 'preview.png')));
      cancelled(job.signal);
      await sharp(input, { limitInputPixels: pixelLimit, failOn: 'warning' }).rotate().png()
        .tile({ size: 256, overlap: 0, layout: 'dz', depth: 'onepixel' })
        .toFile(join(stage, 'image.dz'));
      cancelled(job.signal);
      const manifest: PyramidManifest = {
        version: 1, width, height, tileSize: 256, maxLevel: Math.ceil(Math.log2(Math.max(width, height))),
        format: 'png', preview: 'preview.png',
      };
      await writeFile(join(stage, 'manifest.json'), JSON.stringify(manifest), { flag: 'wx' });
      cancelled(job.signal);
      // Publication is the cancellation boundary; no asynchronous gap after the final check.
      renameSync(stage, destination);
      return { hash: job.hash, directory: destination, manifest };
    } catch (error) {
      if (error instanceof ImageJobError) throw error;
      const message = String(error);
      throw new ImageJobError(/ENOSPC|ENOMEM|memory/i.test(message) ? 'RESOURCE_LIMIT' : 'DECODE_FAILED', message);
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }
}

/** Packaged native probe exercises the same production conversion and reads a real tile. */
export async function verifyPyramid(result: PyramidResult): Promise<void> {
  const tile = await readFile(join(result.directory, 'image_files', String(result.manifest.maxLevel), '0_0.png'));
  const meta = await sharp(tile).metadata();
  if (!meta.width || meta.width > 256 || !meta.height || meta.height > 256) throw new Error('Invalid pyramid tile');
}
