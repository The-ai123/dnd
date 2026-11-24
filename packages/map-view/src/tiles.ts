export interface TileImage { width: number; height: number; tileSize: number; maxLevel: number }
/** Camera origin is in original image pixels; zoom is CSS pixels per image pixel. */
export interface TileCamera { x: number; y: number; zoom: number; width: number; height: number; dpr: number }
export interface VisibleTile { key: string; level: number; x: number; y: number; left: number; top: number; width: number; height: number }

export function visibleTiles(image: TileImage, camera: TileCamera, maxTiles = 64): VisibleTile[] {
  if (![image.width, image.height, image.tileSize, image.maxLevel, maxTiles].every(Number.isSafeInteger)
    || image.width <= 0 || image.height <= 0 || image.tileSize <= 0 || image.maxLevel < 0 || image.maxLevel > 30 || maxTiles < 1
    || image.maxLevel !== Math.ceil(Math.log2(Math.max(image.width, image.height))))
    throw new Error('Invalid tile image');
  if (!Object.values(camera).every(Number.isFinite) || camera.zoom <= 0 || camera.dpr <= 0 || camera.width < 0 || camera.height < 0)
    throw new Error('Invalid tile camera');
  let level = Math.max(0, Math.min(image.maxLevel, image.maxLevel + Math.floor(Math.log2(camera.zoom * camera.dpr))));
  for (;;) {
    const scale = 2 ** (image.maxLevel - level);
    const span = image.tileSize * scale;
    const left = Math.max(0, camera.x), top = Math.max(0, camera.y);
    const right = Math.min(image.width, camera.x + camera.width / camera.zoom);
    const bottom = Math.min(image.height, camera.y + camera.height / camera.zoom);
    if (left >= right || top >= bottom) return [];
    const x0 = Math.floor(left / span), y0 = Math.floor(top / span);
    const x1 = Math.ceil(right / span), y1 = Math.ceil(bottom / span);
    if ((x1 - x0) * (y1 - y0) > maxTiles && level > 0) { level--; continue; }
    const result: VisibleTile[] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) result.push({
      key: `${level}/${x}_${y}`, level, x, y, left: x * span, top: y * span,
      width: Math.min(span, image.width - x * span), height: Math.min(span, image.height - y * span),
    });
    return result;
  }
}

/** Explicit texture ownership. Cache keys belong to one granted image, never a whole world. */
export class TextureCache<T> {
  private entries = new Map<string, { value: T; bytes: number }>();
  bytes = 0;
  constructor(readonly budget: number, private readonly destroy: (value: T) => void) {
    if (!Number.isSafeInteger(budget) || budget <= 0) throw new Error('Invalid texture budget');
  }
  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key); this.entries.set(key, entry);
    return entry.value;
  }
  put(key: string, value: T, bytes: number, pinned = new Set<string>()): boolean {
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > this.budget) { this.destroy(value); return false; }
    this.remove(key);
    for (const [candidate] of this.entries) {
      if (this.bytes + bytes <= this.budget) break;
      if (!pinned.has(candidate)) this.remove(candidate);
    }
    if (this.bytes + bytes > this.budget) { this.destroy(value); return false; }
    this.entries.set(key, { value, bytes }); this.bytes += bytes;
    return true;
  }
  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (entry) { this.entries.delete(key); this.bytes -= entry.bytes; this.destroy(entry.value); }
  }
  clear(): void { for (const key of this.entries.keys()) this.remove(key); }
}

export interface TileLoader<T> { load(tile: VisibleTile, signal: AbortSignal): Promise<T>; destroy(texture: T): void }

/** Bounded uploads, stale-result disposal, recoverable failures and no idle animation loop. */
export class TileViewport<T> {
  readonly cache: TextureCache<T>;
  private wanted: VisibleTile[] = [];
  private pending = new Map<string, AbortController>();
  private failed = new Set<string>();
  private disposed = false;
  constructor(readonly image: TileImage, private readonly loader: TileLoader<T>,
    private readonly changed: () => void, private readonly error: (error: unknown) => void,
    budget = 32 * 1024 ** 2, private readonly concurrency = 2) {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Invalid upload concurrency');
    this.cache = new TextureCache(budget, value => loader.destroy(value));
    if (budget < image.tileSize ** 2 * 4) throw new Error('Texture budget cannot hold a tile');
  }
  update(camera: TileCamera): void {
    if (this.disposed) return;
    const capacity = Math.min(64, Math.floor(this.cache.budget / (this.image.tileSize ** 2 * 4)));
    const detail = visibleTiles(this.image, camera, Math.max(1, capacity - 1));
    // Keep one whole-image low-resolution tile beneath detail during loading and camera changes.
    const level = Math.min(this.image.maxLevel, Math.floor(Math.log2(this.image.tileSize)));
    const overview: VisibleTile = { key: `${level}/0_0`, level, x: 0, y: 0, left: 0, top: 0, width: this.image.width, height: this.image.height };
    this.wanted = detail.length ? [overview, ...(capacity > 1 ? detail.filter(tile => tile.key !== overview.key) : [])] : [];
    const keys = new Set(this.wanted.map(tile => tile.key));
    for (const [key, controller] of this.pending) if (!keys.has(key)) controller.abort();
    this.failed.clear(); this.changed(); this.pump();
  }
  draw(): { tile: VisibleTile; texture: T }[] {
    return this.wanted.flatMap(tile => { const texture = this.cache.get(tile.key); return texture === undefined ? [] : [{ tile, texture }]; });
  }
  private pump(): void {
    if (this.disposed) return;
    for (const tile of this.wanted) {
      if (this.pending.size >= this.concurrency) break;
      if (this.pending.has(tile.key) || this.failed.has(tile.key) || this.cache.get(tile.key) !== undefined) continue;
      const controller = new AbortController(); this.pending.set(tile.key, controller);
      void Promise.resolve().then(() => this.loader.load(tile, controller.signal)).then(texture => {
        if (this.disposed || controller.signal.aborted || !this.wanted.some(value => value.key === tile.key)) this.loader.destroy(texture);
        else {
          const kept = this.cache.put(tile.key, texture, this.image.tileSize ** 2 * 4, new Set(this.wanted.map(value => value.key)));
          if (!kept) throw new Error('Texture budget exhausted');
          this.changed();
        }
      }).catch(error => {
        if (!this.disposed && !controller.signal.aborted) { this.failed.add(tile.key); this.error(error); }
      }).finally(() => { this.pending.delete(tile.key); this.pump(); });
    }
  }
  dispose(): void {
    this.disposed = true;
    for (const controller of this.pending.values()) controller.abort();
    this.wanted = []; this.cache.clear();
  }
}
