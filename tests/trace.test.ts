import { describe, expect, it } from 'vitest';
import { simplifyRing, smoothRing, traceLayer, traceLayers } from '@pipeline';

/** Build an assignment grid from rows of palette indices. */
function grid(rows: number[][]): { assignment: Uint8Array; width: number; height: number } {
  return {
    assignment: Uint8Array.from(rows.flat()),
    width: rows[0]!.length,
    height: rows.length,
  };
}

function shoelace(points: number[]): number {
  let sum = 0;
  const n = points.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += points[i * 2]! * points[j * 2 + 1]! - points[j * 2]! * points[i * 2 + 1]!;
  }
  return sum / 2;
}

function cornerSet(points: number[]): Set<string> {
  const corners = new Set<string>();
  for (let i = 0; i < points.length; i += 2) corners.add(`${points[i]},${points[i + 1]}`);
  return corners;
}

describe('traceLayer', () => {
  it('traces a solid rectangle to one closed ring with the right corners and area', () => {
    const { assignment, width, height } = grid([
      [0, 0, 0, 0, 0, 0],
      [0, 1, 1, 1, 1, 0],
      [0, 1, 1, 1, 1, 0],
      [0, 1, 1, 1, 1, 0],
      [0, 0, 0, 0, 0, 0],
    ]);
    const regions = traceLayer(assignment, width, height, 1);
    expect(regions).toHaveLength(1);
    expect(regions[0]!.holes).toHaveLength(0);
    expect(shoelace(regions[0]!.outer)).toBe(12); // 4×3 pixels, positive = outer
    expect(cornerSet(regions[0]!.outer)).toEqual(new Set(['1,1', '5,1', '5,4', '1,4']));
  });

  it('traces a donut as one outer ring with one nested hole', () => {
    const { assignment, width, height } = grid([
      [1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 0, 0, 1],
      [1, 1, 0, 0, 1],
      [1, 1, 1, 1, 1],
    ]);
    const regions = traceLayer(assignment, width, height, 1);
    expect(regions).toHaveLength(1);
    expect(shoelace(regions[0]!.outer)).toBe(25);
    expect(regions[0]!.holes).toHaveLength(1);
    expect(shoelace(regions[0]!.holes[0]!)).toBe(-4); // negative = hole
  });

  it('traces two separate blobs as two regions', () => {
    const { assignment, width, height } = grid([
      [1, 1, 0, 0, 1, 1],
      [1, 1, 0, 0, 1, 1],
    ]);
    const regions = traceLayer(assignment, width, height, 1);
    expect(regions).toHaveLength(2);
    for (const region of regions) expect(shoelace(region.outer)).toBe(4);
  });

  it('keeps diagonally-touching blocks as separate rings (4-connectivity)', () => {
    const big = grid([
      [1, 1, 0, 0],
      [1, 1, 0, 0],
      [0, 0, 1, 1],
      [0, 0, 1, 1],
    ]);
    const regions = traceLayer(big.assignment, big.width, big.height, 1);
    expect(regions).toHaveLength(2);
    for (const region of regions) expect(shoelace(region.outer)).toBe(4);
  });
});

describe('simplifyRing', () => {
  it('removes collinear points and keeps the ring closed', () => {
    // Square with redundant midpoints on every edge.
    const ring = [0, 0, 2, 0, 4, 0, 4, 2, 4, 4, 2, 4, 0, 4, 0, 2];
    const simplified = simplifyRing(ring, 0.5);
    expect(simplified.length / 2).toBe(4);
    expect(Math.abs(shoelace(simplified))).toBe(16);
  });

  it('keeps significant corners beyond the tolerance', () => {
    // L-shape: the inner corner deviates far from the hypotenuse and must survive.
    const ring = [0, 0, 4, 0, 4, 2, 2, 2, 2, 4, 0, 4];
    const simplified = simplifyRing(ring, 0.5);
    expect(simplified.length / 2).toBe(6);
  });
});

describe('smoothRing', () => {
  it('doubles points per iteration and preserves closure and rough area', () => {
    const square = [0, 0, 4, 0, 4, 4, 0, 4];
    const once = smoothRing(square, 1);
    expect(once.length / 2).toBe(8);
    // Chaikin converges toward an inscribed rounded square: area shrinks but stays close.
    expect(shoelace(once)).toBeGreaterThan(12);
    expect(shoelace(once)).toBeLessThan(16);
    const twice = smoothRing(square, 2);
    expect(twice.length / 2).toBe(16);
  });
});

describe('traceLayers', () => {
  it('returns one entry per palette index, skipping empty layers', () => {
    const { assignment, width, height } = grid([
      [0, 0, 1, 1],
      [0, 0, 1, 1],
      [0, 0, 1, 1],
    ]);
    const layers = traceLayers(assignment, 3, width, height, { smoothingIterations: 0 });
    expect(layers).toHaveLength(3);
    expect(layers[0]!.length).toBe(1);
    expect(layers[1]!.length).toBe(1);
    expect(layers[2]!.length).toBe(0);
  });

  it('smoothingIterations 0 keeps pixel-exact outlines', () => {
    const { assignment, width, height } = grid([
      [1, 1, 0],
      [1, 0, 0],
    ]);
    const layers = traceLayers(assignment, 2, width, height, { smoothingIterations: 0 });
    const outer = layers[1]![0]!.outer;
    expect(Math.abs(shoelace(outer))).toBe(3);
    // Staircase corner survives untouched at smoothing 0.
    expect(cornerSet(outer).has('1,1')).toBe(true);
  });
});
