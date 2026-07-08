import * as THREE from 'three';
import type { TracedRegion } from '@pipeline';

/**
 * Build one flat geometry for a layer from its traced vector regions — real polygons, so
 * edges stay crisp at any zoom (no raster blur). Pixel coords → world: centred at the
 * origin, y flipped, scaled so the image spans `worldWidth`.
 */
export function makeLayerGeometry(
  regions: TracedRegion[],
  imageWidth: number,
  imageHeight: number,
  worldWidth: number,
): THREE.BufferGeometry | null {
  if (regions.length === 0) return null;
  const scale = worldWidth / imageWidth;
  const cx = imageWidth / 2;
  const cy = imageHeight / 2;
  const toVectors = (ring: number[]): THREE.Vector2[] => {
    const vectors: THREE.Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2) {
      vectors.push(new THREE.Vector2((ring[i]! - cx) * scale, (cy - ring[i + 1]!) * scale));
    }
    return vectors;
  };

  const shapes: THREE.Shape[] = [];
  for (const region of regions) {
    const shape = new THREE.Shape(toVectors(region.outer));
    for (const hole of region.holes) {
      shape.holes.push(new THREE.Path(toVectors(hole)));
    }
    shapes.push(shape);
  }
  return new THREE.ShapeGeometry(shapes);
}
