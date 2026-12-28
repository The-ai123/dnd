import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { OriginalAssetStore, PyramidJobs, verifyPyramid } from '@dnd/assets';
import { visibleTiles, TextureCache, TileViewport, type TileImage } from '../../packages/map-view/src/tiles';

const folders: string[] = [];
async function world() {
  const folder = await mkdtemp(join(tmpdir(), 'dnd-e02-')); folders.push(folder);
  await mkdir(join(folder, 'assets', 'sha256'), { recursive: true });
  return { folder, store: new OriginalAssetStore(folder) };
}
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });

describe('bounded production pyramids', () => {
  it('handles a large original using independently decoded 256-pixel tiles', async () => {
    const { folder, store } = await world(); const path = join(folder, 'large.png');
    await sharp({ create: { width: 8192, height: 4096, channels: 3, background: '#38495a' } }).png().toFile(path);
    const original = store.ingest(path);
    const result = await new PyramidJobs().run({ worldFolder: folder, hash: original.hash, memoryBytes: 512 * 1024 ** 2 });
    expect(result.manifest).toMatchObject({ width: 8192, height: 4096, maxLevel: 13 });
    const level = join(result.directory, 'image_files', '13');
    expect(await readdir(level)).toHaveLength(512);
    await verifyPyramid(result);
    expect(store.verify(original.hash)).toEqual(original);
    await expect(new PyramidJobs().run({ worldFolder: folder, hash: original.hash, memoryBytes: 16 * 1024 ** 2 }))
      .rejects.toMatchObject({ code: 'RESOURCE_LIMIT' });
  }, 30000);
  it.each(['png', 'jpeg', 'webp', 'tiff'] as const)('preserves %s originals and makes decodable edge/overview/preview tiles', async format => {
    const { folder, store } = await world();
    const path = join(folder, `source.${format}`);
    await sharp({ create: { width: 777, height: 513, channels: 4, background: '#7290aa' } }).toFormat(format).toFile(path);
    const before = await readFile(path);
    const original = store.ingest(path);
    const jobs = new PyramidJobs();
    const result = await jobs.run({ worldFolder: folder, hash: original.hash });
    expect(result.manifest).toMatchObject({ width: 777, height: 513, tileSize: 256, maxLevel: 10 });
    await verifyPyramid(result);
    const edge = await sharp(join(result.directory, 'image_files', '10', '3_2.png')).metadata();
    expect([edge.width, edge.height]).toEqual([9, 1]);
    const overview = await sharp(join(result.directory, 'image_files', '0', '0_0.png')).metadata();
    expect([overview.width, overview.height]).toEqual([1, 1]);
    const preview = await sharp(join(result.directory, 'preview.png')).metadata();
    expect(preview.width).toBe(256);
    expect(await readFile(store.path(original.hash))).toEqual(before);
    await rm(result.directory, { recursive: true });
    await verifyPyramid(await jobs.run({ worldFolder: folder, hash: original.hash }));
    expect(store.verify(original.hash)).toEqual(original);
  });
  it('normalizes EXIF orientation into pyramid dimensions', async () => {
    const { folder, store } = await world(); const path = join(folder, 'rotated.jpg');
    await sharp({ create: { width: 320, height: 120, channels: 3, background: 'red' } }).jpeg().withMetadata({ orientation: 6 }).toFile(path);
    const result = await new PyramidJobs().run({ worldFolder: folder, hash: store.ingest(path).hash });
    expect(result.manifest).toMatchObject({ width: 120, height: 320 });
  });
  it('rejects corrupt/unsupported/resource-limited inputs, cancels after preview, then recovers', async () => {
    const { folder, store } = await world(); const path = join(folder, 'input');
    const jobs = new PyramidJobs();
    await writeFile(path, 'not an image');
    await expect(jobs.run({ worldFolder: folder, hash: store.ingest(path).hash })).rejects.toMatchObject({ code: 'DECODE_FAILED' });
    await writeFile(path, '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100"/></svg>');
    await expect(jobs.run({ worldFolder: folder, hash: store.ingest(path).hash })).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    await sharp({ create: { width: 1024, height: 1024, channels: 3, background: 'blue' } }).png().toFile(path);
    const hash = store.ingest(path).hash;
    await expect(jobs.run({ worldFolder: folder, hash, memoryBytes: 1024 })).rejects.toMatchObject({ code: 'RESOURCE_LIMIT' });
    const controller = new AbortController(); let preview = 0;
    await expect(jobs.run({ worldFolder: folder, hash, signal: controller.signal, onPreview(bytes) { preview = bytes.length; controller.abort(); } }))
      .rejects.toMatchObject({ code: 'CANCELLED' });
    expect(preview).toBeGreaterThan(0);
    expect(await readdir(join(folder, 'derived'))).toEqual([]);
    await verifyPyramid(await jobs.run({ worldFolder: folder, hash }));
    expect(store.verify(hash).hash).toBe(hash);
  });
  it('bounds queued work and honors queued cancellation', async () => {
    const { folder, store } = await world(); const path = join(folder, 'source.png');
    await sharp({ create: { width: 10, height: 10, channels: 3, background: 'green' } }).png().toFile(path);
    const hash = store.ingest(path).hash; const controller = new AbortController(); controller.abort();
    const jobs = new PyramidJobs();
    const queued = Array.from({ length: 8 }, () => jobs.run({ worldFolder: folder, hash, signal: controller.signal }));
    await expect(jobs.run({ worldFolder: folder, hash })).rejects.toMatchObject({ code: 'BUSY' });
    expect((await Promise.allSettled(queued)).every(result => result.status === 'rejected')).toBe(true);
    await verifyPyramid(await jobs.run({ worldFolder: folder, hash }));
  });
});

const image: TileImage = { width: 16384, height: 8192, tileSize: 256, maxLevel: 14 };
const camera = { x: 1000, y: 700, zoom: 0.25, width: 1920, height: 1080, dpr: 1 };
describe('viewport planning and GPU ownership', () => {
  it('selects visible resolution at mixed DPI, clips, and coarsens to fit the cache', () => {
    const normal = visibleTiles(image, { ...camera, width: 960, height: 540 });
    const retina = visibleTiles(image, { ...camera, width: 960, height: 540, dpr: 2 });
    expect(normal[0]?.level).toBe(12); expect(retina[0]?.level).toBe(13);
    expect(visibleTiles(image, { ...camera, x: -20000 })).toEqual([]);
    expect(visibleTiles(image, { ...camera, width: 3840, height: 2160, dpr: 2 }, 8).length).toBeLessThanOrEqual(8);
    for (const tile of normal) {
      expect(tile.left + tile.width).toBeGreaterThan(camera.x);
      expect(tile.top + tile.height).toBeGreaterThan(camera.y);
    }
    expect(() => visibleTiles(image, { ...camera, zoom: NaN })).toThrow();
  });
  it('evicts least recently used textures, respects pinned tiles and destroys all resources', () => {
    const destroyed: string[] = [];
    const cache = new TextureCache<string>(8, value => destroyed.push(value));
    cache.put('a', 'A', 4); cache.put('b', 'B', 4); cache.get('a'); cache.put('c', 'C', 4);
    expect(destroyed).toEqual(['B']); expect(cache.bytes).toBe(8);
    expect(cache.put('d', 'D', 4, new Set(['a', 'c']))).toBe(false);
    expect(destroyed).toContain('D'); cache.clear(); expect(cache.bytes).toBe(0);
    expect(destroyed.sort()).toEqual(['A', 'B', 'C', 'D']);
  });
  it('bounds inflight work, releases stale results, retries failures and disposes late arrivals', async () => {
    const waiting: { resolve: (texture: string) => void; reject: (error: Error) => void; signal: AbortSignal }[] = [];
    const destroyed: string[] = []; const errors: unknown[] = [];
    const view = new TileViewport<string>(image, {
      load(_tile, signal) { return new Promise((resolve, reject) => waiting.push({ resolve, reject, signal })); },
      destroy(texture) { destroyed.push(texture); },
    }, () => undefined, error => errors.push(error), 4 * 256 ** 2 * 4, 2);
    view.update(camera); await Promise.resolve(); expect(waiting.length).toBe(2);
    view.update({ ...camera, x: 30000 });
    view.update({ ...camera, x: 12000 });
    expect(waiting[0]!.signal.aborted).toBe(true);
    waiting[0]!.resolve('stale'); waiting[1]!.resolve('stale2');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(destroyed).toEqual(['stale', 'stale2']); expect(waiting.length).toBe(4);
    waiting[2]!.reject(new Error('temporary')); waiting[3]!.resolve('current');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(errors).toHaveLength(1); expect(view.cache.bytes).toBeLessThanOrEqual(view.cache.budget);
    view.update({ ...camera, x: 12000 }); await Promise.resolve();
    const late = waiting[waiting.length - 1]!;
    view.dispose(); late.resolve('late');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(destroyed).toContain('current'); expect(destroyed).toContain('late'); expect(view.cache.bytes).toBe(0);
  });
});
