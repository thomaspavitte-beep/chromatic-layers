import type { TracedRegion, TraceOptions } from './types';

export const DEFAULT_SIMPLIFY_TOLERANCE = 1;
export const DEFAULT_SMOOTHING_ITERATIONS = 1;
/** Rings enclosing less area than this are dropped as slivers. */
const MIN_RING_AREA = 2;
/** Light post-smoothing simplify pass; culls Chaikin subdivision points invisibly. */
const POST_SMOOTH_TOLERANCE = 0.3;

/**
 * Directions along pixel "cracks" (edges between lattice points), y-down screen coords:
 * 0 = +x, 1 = +y, 2 = −x, 3 = −y. With the edge construction below, boundary loops keep
 * the region on the RIGHT of travel; outer rings get positive shoelace area, holes negative.
 */
const DIR_DX = [1, 0, -1, 0] as const;
const DIR_DY = [0, 1, 0, -1] as const;

interface Ring {
  points: number[];
  area: number;
  /** A pixel centre guaranteed inside the region this ring bounds — used to nest holes. */
  anchorX: number;
  anchorY: number;
}

/** Shoelace signed area of an implicitly closed flat ring. */
function signedArea(points: number[]): number {
  let sum = 0;
  const n = points.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += points[i * 2]! * points[j * 2 + 1]! - points[j * 2]! * points[i * 2 + 1]!;
  }
  return sum / 2;
}

/** Ray-cast point-in-polygon; query points sit at *.5 so integer vertices never degenerate. */
function pointInRing(x: number, y: number, points: number[]): boolean {
  let inside = false;
  const n = points.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[i * 2]!;
    const yi = points[i * 2 + 1]!;
    const xj = points[j * 2]!;
    const yj = points[j * 2 + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Trace the boundary loops of one layer by crack-following: every edge between a matching
 * and non-matching pixel is a directed segment; loops are stitched with a rightmost-turn
 * rule, which keeps diagonally-touching regions as separate rings (4-connectivity, no
 * self-intersections). Returns regions with holes nested by containment.
 */
export function traceLayer(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteIndex: number,
): TracedRegion[] {
  const stride = width + 1;
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && assignment[y * width + x] === paletteIndex;

  // Directed crack edges keyed by startVertex*4+dir, mapping to the adjacent inside pixel.
  const edges = new Map<number, number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      const pixel = y * width + x;
      if (!inside(x, y - 1)) edges.set((y * stride + x) * 4 + 0, pixel); // top → +x
      if (!inside(x + 1, y)) edges.set((y * stride + x + 1) * 4 + 1, pixel); // right → +y
      if (!inside(x, y + 1)) edges.set(((y + 1) * stride + x + 1) * 4 + 2, pixel); // bottom → −x
      if (!inside(x - 1, y)) edges.set(((y + 1) * stride + x) * 4 + 3, pixel); // left → −y
    }
  }

  const step = (vertex: number, dir: number): number =>
    vertex + DIR_DY[dir]! * stride + DIR_DX[dir]!;

  const rings: Ring[] = [];
  for (const [startKey, anchorPixel] of edges) {
    const startVertex = startKey >> 2;
    const startDir = startKey & 3;
    edges.delete(startKey);

    const points: number[] = [startVertex % stride, Math.floor(startVertex / stride)];
    let dir = startDir;
    let vertex = step(startVertex, dir);
    while (vertex !== startVertex) {
      // Rightmost-turn priority: right, straight, left (never back).
      let chosen = -1;
      for (const candidate of [(dir + 1) & 3, dir, (dir + 3) & 3]) {
        if (edges.has(vertex * 4 + candidate)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen === -1) break; // degenerate; edge set is Eulerian so this shouldn't happen
      if (chosen !== dir) points.push(vertex % stride, Math.floor(vertex / stride));
      edges.delete(vertex * 4 + chosen);
      dir = chosen;
      vertex = step(vertex, dir);
    }

    const area = signedArea(points);
    if (Math.abs(area) < MIN_RING_AREA) continue;
    rings.push({
      points,
      area,
      anchorX: (anchorPixel % width) + 0.5,
      anchorY: Math.floor(anchorPixel / width) + 0.5,
    });
  }

  // Outer rings (area > 0) become regions; each hole nests into the smallest outer that
  // contains its anchor (a pixel centre inside the region the hole belongs to).
  const outers = rings.filter((r) => r.area > 0).sort((a, b) => a.area - b.area);
  const regions = outers.map((r): TracedRegion => ({ outer: r.points, holes: [] }));
  for (const hole of rings) {
    if (hole.area > 0) continue;
    const ownerIndex = outers.findIndex((o) => pointInRing(hole.anchorX, hole.anchorY, o.points));
    if (ownerIndex >= 0) regions[ownerIndex]!.holes.push(hole.points);
  }
  return regions;
}

/** Douglas-Peucker simplification for an implicitly closed ring. */
export function simplifyRing(points: number[], tolerance: number): number[] {
  const n = points.length / 2;
  if (n <= 4 || tolerance <= 0) return points.slice();

  // Split the ring at point 0 and its farthest point, simplify both open chains.
  let split = 1;
  let maxD = -1;
  for (let i = 1; i < n; i++) {
    const dx = points[i * 2]! - points[0]!;
    const dy = points[i * 2 + 1]! - points[1]!;
    const d = dx * dx + dy * dy;
    if (d > maxD) {
      maxD = d;
      split = i;
    }
  }

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[split] = 1;
  const stack: [number, number][] = [
    [0, split],
    [split, n], // wraps: index n means point 0
  ];
  const px = (i: number) => points[(i % n) * 2]!;
  const py = (i: number) => points[(i % n) * 2 + 1]!;
  const tolSq = tolerance * tolerance;
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    if (last - first < 2) continue;
    const ax = px(first);
    const ay = py(first);
    const bx = px(last);
    const by = py(last);
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby || 1;
    let worst = -1;
    let worstD = tolSq;
    for (let i = first + 1; i < last; i++) {
      const apx = px(i) - ax;
      const apy = py(i) - ay;
      const cross = apx * aby - apy * abx;
      const d = (cross * cross) / abLenSq;
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst % n] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }

  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i * 2]!, points[i * 2 + 1]!);
  }
  return out;
}

/** Chaikin corner cutting for an implicitly closed ring; each iteration doubles the points. */
export function smoothRing(points: number[], iterations: number): number[] {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const n = pts.length / 2;
    if (n < 3) break;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = pts[i * 2]!;
      const y0 = pts[i * 2 + 1]!;
      const x1 = pts[j * 2]!;
      const y1 = pts[j * 2 + 1]!;
      out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1);
      out.push(0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    pts = out;
  }
  return pts;
}

/**
 * Trace every layer of a quantized assignment into simplified, smoothed vector regions.
 * smoothingIterations 0 returns pixel-exact crack outlines (no simplify, no rounding).
 */
export function traceLayers(
  assignment: Uint8Array,
  k: number,
  width: number,
  height: number,
  options: TraceOptions = {},
): TracedRegion[][] {
  const tolerance = options.simplifyTolerance ?? DEFAULT_SIMPLIFY_TOLERANCE;
  const iterations = options.smoothingIterations ?? DEFAULT_SMOOTHING_ITERATIONS;

  const processRing = (ring: number[]): number[] => {
    if (iterations <= 0) return ring;
    let out = simplifyRing(ring, tolerance);
    out = smoothRing(out, iterations);
    return simplifyRing(out, POST_SMOOTH_TOLERANCE);
  };

  const layers: TracedRegion[][] = [];
  for (let paletteIndex = 0; paletteIndex < k; paletteIndex++) {
    const regions = traceLayer(assignment, width, height, paletteIndex);
    layers.push(
      regions
        .map((region) => ({
          outer: processRing(region.outer),
          holes: region.holes.map(processRing).filter((h) => h.length >= 6),
        }))
        .filter((region) => region.outer.length >= 6),
    );
  }
  return layers;
}
