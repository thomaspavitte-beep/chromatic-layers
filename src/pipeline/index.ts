// The pipeline's only public surface. Consumers import from '@pipeline' and nowhere else.
export { rgbToOklab, oklabToRgb, oklabDistanceSq, rgbToHex } from './color';
export { quantize, DEFAULT_K, MIN_K, MAX_K } from './quantize';
export { separate, cleanupIslands, DEFAULT_MIN_ISLAND_PIXELS } from './separate';
export { layerOrder } from './order';
export type {
  Oklab,
  Rgb,
  PaletteColor,
  PixelBuffer,
  QuantizeOptions,
  QuantizeResult,
  SeparateOptions,
  LayerMask,
  LayerOrderMode,
  PipelineWorkerRequest,
  PipelineWorkerResponse,
} from './types';
