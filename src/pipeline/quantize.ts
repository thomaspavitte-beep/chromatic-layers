import { oklabToRgb, rgbToHex, rgbToOklab } from './color';
import type { PaletteColor, PixelBuffer, QuantizeOptions, QuantizeResult } from './types';

export const DEFAULT_K = 10;
export const MIN_K = 3;
export const MAX_K = 16;
const DEFAULT_MAX_ITERATIONS = 32;
const DEFAULT_EPSILON = 1e-4;
/** Cap on pixels used to fit the centres; the final assignment still covers every pixel. */
const MAX_TRAINING_SAMPLES = 65536;

/** Deterministic 32-bit PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a over the pixel bytes so the same image always seeds the same PRNG. */
function hashPixels(data: Uint8ClampedArray): number {
  let hash = 0x811c9dc5;
  // Stride keeps hashing cheap on large buffers while still covering the whole image.
  const stride = Math.max(1, Math.floor(data.length / 4096)) * 4 - 3;
  for (let i = 0; i < data.length; i += stride) {
    hash ^= data[i]!;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Convert RGBA bytes to a flat OKLab Float32Array [L,a,b, L,a,b, …]. */
function pixelsToOklab(buffer: PixelBuffer): Float32Array {
  const { data, width, height } = buffer;
  const count = width * height;
  const labs = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const lab = rgbToOklab({ r: data[o]!, g: data[o + 1]!, b: data[o + 2]! });
    labs[i * 3] = lab.L;
    labs[i * 3 + 1] = lab.a;
    labs[i * 3 + 2] = lab.b;
  }
  return labs;
}

function distSq(labs: Float32Array, i: number, centres: Float64Array, c: number): number {
  const dL = labs[i * 3]! - centres[c * 3]!;
  const da = labs[i * 3 + 1]! - centres[c * 3 + 1]!;
  const db = labs[i * 3 + 2]! - centres[c * 3 + 2]!;
  return dL * dL + da * da + db * db;
}

/** k-means++ initialisation over the training sample. */
function initCentres(
  labs: Float32Array,
  sample: Uint32Array,
  k: number,
  random: () => number,
): Float64Array {
  const centres = new Float64Array(k * 3);
  const first = sample[Math.floor(random() * sample.length)]!;
  centres[0] = labs[first * 3]!;
  centres[1] = labs[first * 3 + 1]!;
  centres[2] = labs[first * 3 + 2]!;

  const minDist = new Float64Array(sample.length).fill(Infinity);
  for (let c = 1; c < k; c++) {
    let total = 0;
    for (let s = 0; s < sample.length; s++) {
      const d = distSq(labs, sample[s]!, centres, c - 1);
      if (d < minDist[s]!) minDist[s] = d;
      total += minDist[s]!;
    }
    // Weighted pick proportional to squared distance (k-means++).
    let target = random() * total;
    let pick = sample.length - 1;
    for (let s = 0; s < sample.length; s++) {
      target -= minDist[s]!;
      if (target <= 0) {
        pick = s;
        break;
      }
    }
    const p = sample[pick]!;
    centres[c * 3] = labs[p * 3]!;
    centres[c * 3 + 1] = labs[p * 3 + 1]!;
    centres[c * 3 + 2] = labs[p * 3 + 2]!;
  }
  return centres;
}

function nearestCentre(labs: Float32Array, i: number, centres: Float64Array, k: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let c = 0; c < k; c++) {
    const d = distSq(labs, i, centres, c);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * Quantize an RGBA image to k colours with k-means in OKLab space.
 * Deterministic: the PRNG is seeded from the pixel bytes, so the same image and options
 * always produce the same palette and assignment. No dithering — hard nearest-colour
 * assignment keeps silhouettes crisp.
 */
export function quantize(
  buffer: PixelBuffer,
  options: QuantizeOptions = {},
  onProgress?: (fraction: number) => void,
): QuantizeResult {
  const k = Math.min(MAX_K, Math.max(MIN_K, options.k ?? DEFAULT_K));
  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const epsilon = options.convergenceEpsilon ?? DEFAULT_EPSILON;
  const count = buffer.width * buffer.height;
  if (count === 0) throw new Error('quantize: empty image');

  const labs = pixelsToOklab(buffer);
  const random = mulberry32(hashPixels(buffer.data));

  // Deterministic evenly-spaced training sample.
  const sampleCount = Math.min(count, MAX_TRAINING_SAMPLES);
  const sample = new Uint32Array(sampleCount);
  const step = count / sampleCount;
  for (let s = 0; s < sampleCount; s++) sample[s] = Math.floor(s * step);

  const centres = initCentres(labs, sample, k, random);
  const sums = new Float64Array(k * 3);
  const counts = new Uint32Array(k);

  for (let iter = 0; iter < maxIterations; iter++) {
    sums.fill(0);
    counts.fill(0);
    for (let s = 0; s < sampleCount; s++) {
      const i = sample[s]!;
      const c = nearestCentre(labs, i, centres, k);
      sums[c * 3] = sums[c * 3]! + labs[i * 3]!;
      sums[c * 3 + 1] = sums[c * 3 + 1]! + labs[i * 3 + 1]!;
      sums[c * 3 + 2] = sums[c * 3 + 2]! + labs[i * 3 + 2]!;
      counts[c] = counts[c]! + 1;
    }

    let maxShiftSq = 0;
    for (let c = 0; c < k; c++) {
      if (counts[c] === 0) {
        // Empty cluster: deterministically reseed to a random sample point.
        const p = sample[Math.floor(random() * sampleCount)]!;
        centres[c * 3] = labs[p * 3]!;
        centres[c * 3 + 1] = labs[p * 3 + 1]!;
        centres[c * 3 + 2] = labs[p * 3 + 2]!;
        maxShiftSq = Infinity;
        continue;
      }
      const n = counts[c]!;
      const L = sums[c * 3]! / n;
      const a = sums[c * 3 + 1]! / n;
      const b = sums[c * 3 + 2]! / n;
      const dL = L - centres[c * 3]!;
      const da = a - centres[c * 3 + 1]!;
      const db = b - centres[c * 3 + 2]!;
      const shift = dL * dL + da * da + db * db;
      if (shift > maxShiftSq) maxShiftSq = shift;
      centres[c * 3] = L;
      centres[c * 3 + 1] = a;
      centres[c * 3 + 2] = b;
    }

    onProgress?.((iter + 1) / maxIterations);
    if (maxShiftSq < epsilon * epsilon) break;
  }

  // Final assignment over every pixel.
  const assignment = new Uint8Array(count);
  const coverage = new Uint32Array(k);
  for (let i = 0; i < count; i++) {
    const c = nearestCentre(labs, i, centres, k);
    assignment[i] = c;
    coverage[c] = coverage[c]! + 1;
  }
  onProgress?.(1);

  const palette: PaletteColor[] = [];
  for (let c = 0; c < k; c++) {
    const oklab = { L: centres[c * 3]!, a: centres[c * 3 + 1]!, b: centres[c * 3 + 2]! };
    const rgb = oklabToRgb(oklab);
    palette.push({ oklab, rgb, hex: rgbToHex(rgb), coverage: coverage[c]! / count });
  }
  return { palette, assignment, width: buffer.width, height: buffer.height };
}
