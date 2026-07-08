// The pipeline's only public surface. Consumers import from '@pipeline' and nowhere else.
export { rgbToOklab, oklabToRgb, oklabDistanceSq, rgbToHex } from './color';
export { quantize, DEFAULT_K, MIN_K, MAX_K } from './quantize';
export {
  separate,
  cleanupIslands,
  smoothAssignment,
  DEFAULT_MIN_ISLAND_PIXELS,
} from './separate';
export {
  traceLayer,
  traceLayers,
  simplifyRing,
  smoothRing,
  DEFAULT_SIMPLIFY_TOLERANCE,
  DEFAULT_SMOOTHING_ITERATIONS,
} from './trace';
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
  TracedRegion,
  TraceOptions,
  PipelineWorkerRequest,
  PipelineWorkerResponse,
} from './types';
