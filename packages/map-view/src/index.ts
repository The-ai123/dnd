import { Graphics, Text } from 'pixi.js';
// Pixi's CSP adapter replaces generated eval functions with ordinary functions.
import 'pixi.js/unsafe-eval';
import type { PublicScene } from '@dnd/contracts';
import { mountTiledImage, type TileSource } from './tiled-image';
export { mountTiledImage, type TileSource } from './tiled-image';
export { visibleTiles, TextureCache, TileViewport, type TileImage, type TileCamera, type VisibleTile } from './tiles';

/** Only synthetic public pixels. E01 grants future role/scene-bound sources. */
const compatibilitySource: TileSource = {
  image: { width: 1024, height: 768, tileSize: 256, maxLevel: 10 },
  async load(tile, signal) {
    const response = await fetch(`dnd-tile://compat/${tile.level}/${tile.x}/${tile.y}`, { signal });
    if (!response.ok) throw new Error(`Tile unavailable (${response.status}); retry by moving the camera.`);
    return createImageBitmap(await response.blob());
  },
};

/** Public DTOs only: this adapter cannot inspect private engine records. */
export async function mountPublicScene(container: HTMLElement, scene: PublicScene, onSelect?: (id: string) => void): Promise<() => void> {
  const view = await mountTiledImage(container, compatibilitySource, error => {
    container.dataset['tileError'] = String(error);
  }, 32 * 1024 ** 2, overlay => {
  const grid = new Graphics();
  for (let x = 0; x < 1600; x += 50) grid.moveTo(x, 0).lineTo(x, 1200);
  for (let y = 0; y < 1200; y += 50) grid.moveTo(0, y).lineTo(1600, y);
  grid.stroke({ color: '#355059', width: 1 });
  overlay.addChild(grid);
  for (const token of scene.tokens) {
    const square = new Graphics().roundRect(token.x, token.y, 48, 48, 3)
      .fill(token.partyHp ? '#d7b879' : '#a1bcc0').stroke({ color: '#ffffff', width: 2 });
    square.eventMode = 'static';
    square.cursor = 'pointer';
    square.on('pointertap', () => onSelect?.(token.id));
    const name = new Text({ text: token.name, style: { fontFamily: 'Segoe UI', fontSize: 14, fill: '#eff4f4' } });
    name.position.set(token.x, token.y + 57);
    overlay.addChild(square, name);
  }
  });
  return () => { view.destroy(); delete container.dataset['tileError']; };
}
