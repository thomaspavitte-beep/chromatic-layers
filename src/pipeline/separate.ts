import { MAX_K } from './quantize';
import type { LayerMask, QuantizeResult, SeparateOptions } from './types';

export const DEFAULT_MIN_ISLAND_PIXELS = 24;

/**
 * Partition-preserving joint smoothing: replace each pixel's palette index with the
 * majority index in its (2·radius+1)² window. Adjacent regions share the same softened
 * border, so no gaps open between layers — unlike smoothing each layer independently.
 * Ties keep the current pixel's index (else lowest index wins). Mutates in place.
 */
export function smoothAssignment(
  assignment: Uint8Array,
  width: number,
  height: number,
  radius = 1,
): Uint8Array {
  if (radius <= 0) return assignment;
  const src = assignment.slice();
  const counts = new Uint32Array(MAX_K);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      counts.fill(0);
      for (let wy = y0; wy <= y1; wy++) {
        for (let wx = x0; wx <= x1; wx++) {
          const v = src[wy * width + wx]!;
          counts[v] = counts[v]! + 1;
        }
      }
      const current = src[y * width + x]!;
      let best = current;
      let bestCount = counts[current]!;
      for (let idx = 0; idx < MAX_K; idx++) {
        if (counts[idx]! > bestCount) {
          best = idx;
          bestCount = counts[idx]!;
        }
      }
      assignment[y * width + x] = best;
    }
  }
  return assignment;
}

/**
 * Remove tiny connected regions ("confetti") from the assignment in place.
 * Each sub-threshold 4-connected component is reassigned to the palette index that occurs
 * most often along its boundary, so layers keep clean sculptural silhouettes and the
 * assignment still partitions the image. Deterministic scan order; ties break to the
 * lowest palette index.
 */
export function cleanupIslands(
  assignment: Uint8Array,
  width: number,
  height: number,
  minIslandPixels: number = DEFAULT_MIN_ISLAND_PIXELS,
): Uint8Array {
  if (minIslandPixels <= 1) return assignment;
  const count = width * height;
  const visited = new Uint8Array(count);
  const component = new Uint32Array(count); // reusable BFS queue / member list
  const neighbourVotes = new Map<number, number>();

  for (let start = 0; start < count; start++) {
    if (visited[start]) continue;
    const colour = assignment[start]!;

    // BFS flood fill of the component containing `start`.
    let size = 0;
    let head = 0;
    component[size++] = start;
    visited[start] = 1;
    while (head < size) {
      const i = component[head++]!;
      const x = i % width;
      if (x > 0 && !visited[i - 1] && assignment[i - 1] === colour) {
        visited[i - 1] = 1;
        component[size++] = i - 1;
      }
      if (x < width - 1 && !visited[i + 1] && assignment[i + 1] === colour) {
        visited[i + 1] = 1;
        component[size++] = i + 1;
      }
      if (i >= width && !visited[i - width] && assignment[i - width] === colour) {
        visited[i - width] = 1;
        component[size++] = i - width;
      }
      if (i < count - width && !visited[i + width] && assignment[i + width] === colour) {
        visited[i + width] = 1;
        component[size++] = i + width;
      }
    }
    if (size >= minIslandPixels) continue;

    // Vote among boundary neighbours for the replacement colour.
    neighbourVotes.clear();
    for (let m = 0; m < size; m++) {
      const i = component[m]!;
      const x = i % width;
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        i >= width ? i - width : -1,
        i < count - width ? i + width : -1,
      ];
      for (const n of neighbours) {
        if (n < 0) continue;
        const other = assignment[n]!;
        if (other !== colour) neighbourVotes.set(other, (neighbourVotes.get(other) ?? 0) + 1);
      }
    }
    if (neighbourVotes.size === 0) continue; // whole image is one tiny component

    let replacement = colour;
    let bestVotes = -1;
    for (const [candidate, votes] of neighbourVotes) {
      if (votes > bestVotes || (votes === bestVotes && candidate < replacement)) {
        bestVotes = votes;
        replacement = candidate;
      }
    }
    for (let m = 0; m < size; m++) assignment[component[m]!] = replacement;
  }
  return assignment;
}

/**
 * Split a quantized assignment into one binary mask per palette colour.
 * The masks partition the image: every pixel is set in exactly one mask.
 */
export function separate(result: QuantizeResult, options: SeparateOptions = {}): LayerMask[] {
  const { width, height, palette } = result;
  const assignment = cleanupIslands(
    result.assignment,
    width,
    height,
    options.minIslandPixels ?? DEFAULT_MIN_ISLAND_PIXELS,
  );

  const masks: LayerMask[] = palette.map((_, paletteIndex) => ({
    paletteIndex,
    mask: new Uint8Array(width * height),
    width,
    height,
    pixelCount: 0,
  }));
  for (let i = 0; i < assignment.length; i++) {
    const layer = masks[assignment[i]!]!;
    layer.mask[i] = 1;
    layer.pixelCount++;
  }
  return masks;
}
