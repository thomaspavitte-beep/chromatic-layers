import * as THREE from 'three';
import type { PaletteColor } from '@pipeline';

/** Longest side of the blurred composite baked for the floor pool. */
const COMPOSITE_MAX_DIMENSION = 256;

/**
 * Bake the flattened, blurred composite of the quantized image — the "stained-glass" colour
 * the floor pool shows. Downscaled and blurred so it reads as a soft cast, not a mirror.
 */
export function makeCompositeTexture(
  palette: PaletteColor[],
  assignment: Uint8Array,
  width: number,
  height: number,
): THREE.CanvasTexture {
  const scale = Math.min(1, COMPOSITE_MAX_DIMENSION / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));

  // Paint the small composite from the palette assignment (nearest-pixel sample).
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d');
  if (!sctx) throw new Error('makeCompositeTexture: 2d context unavailable');
  const image = sctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      const rgb = palette[assignment[sy * width + sx]!]!.rgb;
      const o = (y * w + x) * 4;
      image.data[o] = rgb.r;
      image.data[o + 1] = rgb.g;
      image.data[o + 2] = rgb.b;
      image.data[o + 3] = 255;
    }
  }
  sctx.putImageData(image, 0, 0);

  // Blur into the output canvas; ctx.filter is unsupported in some Safari builds, so fall
  // back to a downsample/upsample blur that works everywhere.
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const canFilter: boolean = typeof octx.filter === 'string';
  if (canFilter) {
    octx.filter = `blur(${Math.max(1, Math.round(Math.max(w, h) / 40))}px)`;
    octx.drawImage(small, 0, 0);
    octx.filter = 'none';
  } else {
    const tiny = document.createElement('canvas');
    tiny.width = Math.max(1, Math.round(w / 6));
    tiny.height = Math.max(1, Math.round(h / 6));
    const tctx = tiny.getContext('2d')!;
    tctx.imageSmoothingEnabled = true;
    tctx.drawImage(small, 0, 0, tiny.width, tiny.height);
    octx.imageSmoothingEnabled = true;
    octx.drawImage(tiny, 0, 0, w, h);
  }

  const texture = new THREE.CanvasTexture(out);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * A floor plane that catches a soft, tinted "stained-glass" projection of the stack — the
 * blurred composite image pooled beneath the piece, as if a light behind it cast the colours
 * forward. Faked (a real coloured shadow from 10 layers is impractical), kept subtle.
 */
export class FloorProjection {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = -1; // behind the slabs
    this.mesh.visible = false;
  }

  /**
   * Point the projection at a blurred composite texture. `worldWidth`/`worldHeight` are the
   * stack's on-screen size; the pool is widened and pushed forward so it fans out below the
   * bottom edge rather than sitting as a mirror directly under the image.
   */
  setProjection(texture: THREE.Texture, worldWidth: number, worldHeight: number): void {
    const old = this.mesh.material.map;
    if (old && old !== texture) old.dispose();
    this.mesh.material.map = texture;
    this.mesh.material.needsUpdate = true;

    const width = worldWidth * 1.15;
    const depth = worldHeight * 0.9;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(width, depth);
    // Lay it just below the image and slide it forward (+z) so it reads as a cast pool.
    this.mesh.position.set(0, -worldHeight / 2 - 0.05, depth / 2);
    this.mesh.visible = true;
  }

  setVisible(visible: boolean): void {
    this.mesh.visible = visible && this.mesh.material.map !== null;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}
