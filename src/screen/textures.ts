import * as THREE from 'three';
import type { PaletteColor } from '@pipeline';

/**
 * Paint one layer's pixels (flat colour where the assignment matches, transparent elsewhere)
 * onto a canvas and wrap it as a Three texture. Mipmaps stay off and filtering linear so
 * silhouettes read crisp at typical viewing distance (brief: crispness wins).
 */
export function makeLayerTexture(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteIndex: number,
  color: PaletteColor,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('makeLayerTexture: 2d context unavailable');

  const image = ctx.createImageData(width, height);
  const { r, g, b } = color.rgb;
  for (let i = 0; i < assignment.length; i++) {
    if (assignment[i] !== paletteIndex) continue;
    const o = i * 4;
    image.data[o] = r;
    image.data[o + 1] = g;
    image.data[o + 2] = b;
    image.data[o + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}
