import { Application, Container, Sprite, Texture } from 'pixi.js';
import 'pixi.js/unsafe-eval';
import { TileViewport, type TileCamera, type TileImage, type VisibleTile } from './tiles';

/** The host supplies only scene-authorized pixels. This API accepts no filesystem paths. */
export interface TileSource {
  image: TileImage;
  load(tile: VisibleTile, signal: AbortSignal): Promise<ImageBitmap>;
}
export async function mountTiledImage(container: HTMLElement, source: TileSource, onError: (error: unknown) => void,
  budget = 32 * 1024 ** 2, decorate?: (overlay: Container) => void): Promise<{ setCamera(camera: Pick<TileCamera, 'x' | 'y' | 'zoom'>): void; destroy(): void }> {
  const app = new Application();
  await app.init({ preference: 'webgl', background: '#172a30', resolution: window.devicePixelRatio || 1, autoDensity: true });
  app.stop(); container.appendChild(app.canvas);
  const layer = new Container(); app.stage.addChild(layer);
  const overlay = new Container(); app.stage.addChild(overlay); decorate?.(overlay);
  let camera = { x: 0, y: 0, zoom: 1 };
  let stopped = false;
  let frame = 0;
  const render = () => {
    if (stopped || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const child of layer.removeChildren()) child.destroy();
      for (const { tile, texture } of viewport.draw()) {
        const sprite = new Sprite(texture);
        sprite.position.set((tile.left - camera.x) * camera.zoom, (tile.top - camera.y) * camera.zoom);
        sprite.width = tile.width * camera.zoom; sprite.height = tile.height * camera.zoom;
        layer.addChild(sprite);
      }
      container.dataset['tileBytes'] = String(viewport.cache.bytes);
      container.dataset['tileCount'] = String(layer.children.length);
      overlay.position.set(-camera.x * camera.zoom, -camera.y * camera.zoom); overlay.scale.set(camera.zoom);
      app.render();
    });
  };
  const viewport = new TileViewport<Texture>(source.image, {
    async load(tile, signal) {
      const bitmap = await source.load(tile, signal);
      if (signal.aborted) { bitmap.close(); throw new Error('Tile cancelled'); }
      if (bitmap.width > source.image.tileSize || bitmap.height > source.image.tileSize) {
        bitmap.close(); throw new Error('Tile exceeds the declared texture size');
      }
      const texture = Texture.from(bitmap);
      // Retain the bitmap only while the corresponding GPU texture is owned.
      return texture;
    },
    destroy(texture) {
      const bitmap = texture.source.resource as ImageBitmap;
      texture.destroy(true); bitmap.close();
    },
  }, render, onError, budget);
  let dpiQuery: MediaQueryList | undefined;
  function update() {
    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth, height = container.clientHeight;
    app.renderer.resize(width, height, dpr);
    viewport.update({ ...camera, width, height, dpr });
    dpiQuery?.removeEventListener('change', update);
    dpiQuery = matchMedia(`(resolution: ${dpr}dppx)`); dpiQuery.addEventListener('change', update);
  }
  const resize = new ResizeObserver(update); resize.observe(container);
  window.addEventListener('resize', update);
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    const bounds = app.canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    const zoom = Math.max(0.001, Math.min(64, camera.zoom * Math.exp(-event.deltaY * 0.001)));
    camera = { x: camera.x + x / camera.zoom - x / zoom, y: camera.y + y / camera.zoom - y / zoom, zoom }; update();
  };
  let drag: { id: number; x: number; y: number } | undefined;
  const down = (event: PointerEvent) => { if (event.button !== 0) return; drag = { id: event.pointerId, x: event.clientX, y: event.clientY }; app.canvas.setPointerCapture(event.pointerId); };
  const move = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    camera.x -= (event.clientX - drag.x) / camera.zoom; camera.y -= (event.clientY - drag.y) / camera.zoom;
    drag.x = event.clientX; drag.y = event.clientY; update();
  };
  const up = () => { drag = undefined; };
  app.canvas.style.touchAction = 'none';
  app.canvas.addEventListener('wheel', wheel, { passive: false }); app.canvas.addEventListener('pointerdown', down);
  app.canvas.addEventListener('pointermove', move); app.canvas.addEventListener('pointerup', up); app.canvas.addEventListener('pointercancel', up);
  app.canvas.addEventListener('webglcontextrestored', render);
  container.dataset['renderer'] = 'webgl-tiles'; update();
  return {
    setCamera(value) { camera = { ...value }; update(); },
    destroy() {
      stopped = true; cancelAnimationFrame(frame); resize.disconnect(); window.removeEventListener('resize', update); dpiQuery?.removeEventListener('change', update);
      viewport.dispose(); app.destroy(true, { children: true });
      delete container.dataset['renderer']; delete container.dataset['tileBytes']; delete container.dataset['tileCount'];
    },
  };
}
