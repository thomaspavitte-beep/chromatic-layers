import { describe, expect, it } from 'vitest';
import { quantize, oklabDistanceSq, rgbToOklab, MIN_K, MAX_K } from '@pipeline';
import type { PixelBuffer, Rgb } from '@pipeline';

/** Build a buffer where each pixel's colour is chosen by a callback. */
function makeBuffer(width: number, height: number, colorAt: (x: number, y: number) => Rgb): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { r, g, b } = colorAt(x, y);
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Vertical thirds: red / green / blue. */
const threeBands = makeBuffer(60, 30, (x) =>
  x < 20 ? { r: 220, g: 40, b: 30 } : x < 40 ? { r: 40, g: 200, b: 60 } : { r: 30, g: 60, b: 220 },
);

describe('quantize', () => {
  it('is deterministic for the same input', () => {
    const a = quantize(threeBands, { k: 5 });
    const b = quantize(threeBands, { k: 5 });
    expect(a.palette.map((p) => p.hex)).toEqual(b.palette.map((p) => p.hex));
    expect(a.assignment).toEqual(b.assignment);
  });

  it('respects and clamps k', () => {
    expect(quantize(threeBands, { k: 7 }).palette).toHaveLength(7);
    expect(quantize(threeBands, { k: 0 }).palette).toHaveLength(MIN_K);
    expect(quantize(threeBands, { k: 99 }).palette).toHaveLength(MAX_K);
  });

  it('recovers three distinct colours from a three-band image', () => {
    const { palette, assignment } = quantize(threeBands, { k: 3 });
    const hexes = new Set(palette.map((p) => p.hex));
    expect(hexes.size).toBe(3);
    // Each band maps to a single palette index, and bands differ.
    const idxAt = (x: number, y: number) => assignment[y * 60 + x]!;
    expect(idxAt(5, 10)).toBe(idxAt(15, 25));
    expect(idxAt(25, 10)).toBe(idxAt(35, 25));
    expect(idxAt(45, 10)).toBe(idxAt(55, 25));
    expect(new Set([idxAt(5, 0), idxAt(25, 0), idxAt(45, 0)]).size).toBe(3);
    // Recovered palette colours sit close to the true band colours in OKLab.
    for (const rgb of [
      { r: 220, g: 40, b: 30 },
      { r: 40, g: 200, b: 60 },
      { r: 30, g: 60, b: 220 },
    ]) {
      const target = rgbToOklab(rgb);
      const nearest = Math.min(...palette.map((p) => oklabDistanceSq(p.oklab, target)));
      expect(nearest).toBeLessThan(0.01);
    }
  });

  it('assigns every pixel to its nearest palette colour', () => {
    const { palette, assignment, width, height } = quantize(threeBands, { k: 4 });
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      const lab = rgbToOklab({
        r: threeBands.data[o]!,
        g: threeBands.data[o + 1]!,
        b: threeBands.data[o + 2]!,
      });
      const distances = palette.map((p) => oklabDistanceSq(p.oklab, lab));
      const assigned = distances[assignment[i]!]!;
      expect(assigned).toBeLessThanOrEqual(Math.min(...distances) + 1e-9);
    }
  });

  it('reports coverage fractions that sum to 1', () => {
    const { palette } = quantize(threeBands, { k: 3 });
    const total = palette.reduce((sum, p) => sum + p.coverage, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  it('reports progress ending at 1', () => {
    const fractions: number[] = [];
    quantize(threeBands, { k: 3 }, (f) => fractions.push(f));
    expect(fractions.length).toBeGreaterThan(0);
    expect(fractions[fractions.length - 1]).toBe(1);
  });
});
