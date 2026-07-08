import { describe, expect, it } from 'vitest';
import { layerOrder } from '@pipeline';
import type { PaletteColor } from '@pipeline';

function paletteWithL(Ls: number[]): PaletteColor[] {
  return Ls.map((L) => ({
    oklab: { L, a: 0, b: 0 },
    rgb: { r: 0, g: 0, b: 0 },
    hex: '#000000',
    coverage: 1 / Ls.length,
  }));
}

describe('layerOrder (luminance)', () => {
  it('orders dark → light', () => {
    const order = layerOrder(paletteWithL([0.8, 0.1, 0.5]));
    expect(order).toEqual([1, 2, 0]);
  });

  it('is stable for equal luminance', () => {
    const order = layerOrder(paletteWithL([0.5, 0.5, 0.2]));
    expect(order).toEqual([2, 0, 1]);
  });

  it('does not mutate the palette', () => {
    const palette = paletteWithL([0.9, 0.3]);
    layerOrder(palette);
    expect(palette[0]!.oklab.L).toBe(0.9);
  });
});
