import * as THREE from 'three';
import type { TracedRegion } from '@pipeline';

export interface LayerGeometryOptions {
  /**
   * When > 0, extrude the shapes into thin slabs of this world-space depth (acrylic-sheet
   * look). When 0/undefined, build flat ShapeGeometry (Phase-1 look).
   */
  extrudeDepth?: number;
}

/**
 * Build one geometry for a layer from its traced vector regions — real polygons, so edges
 * stay crisp at any zoom (no raster blur). Pixel coords → world: centred at the origin, y
 * flipped, scaled so the image spans `worldWidth`. Optionally extruded into a thin slab.
 */
export function makeLayerGeometry(
  regions: TracedRegion[],
  imageWidth: number,
  imageHeight: number,
  worldWidth: number,
  options: LayerGeometryOptions = {},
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

  const depth = options.extrudeDepth ?? 0;
  if (depth > 0) {
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false });
    // Straddle the plane's z so registration and the anamorphic scaling stay symmetric.
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  }
  return new THREE.ShapeGeometry(shapes);
}
