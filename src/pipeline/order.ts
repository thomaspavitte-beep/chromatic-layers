import type { LayerOrderMode, PaletteColor } from './types';

/**
 * Return palette indices in render order, back of the stack first.
 * 'luminance': dark → light, the screen-print build order (dark shapes sit at the back,
 * light shapes float in front). Stable for equal luminance (lower palette index first).
 */
export function layerOrder(palette: PaletteColor[], mode: LayerOrderMode = 'luminance'): number[] {
  const indices = palette.map((_, i) => i);
  switch (mode) {
    case 'luminance':
      return indices.sort((a, b) => palette[a]!.oklab.L - palette[b]!.oklab.L || a - b);
  }
}
