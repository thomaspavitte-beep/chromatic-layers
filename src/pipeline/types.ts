/** A colour in OKLab space. L in [0,1]; a/b roughly in [-0.4, 0.4]. */
export interface Oklab {
  L: number;
  a: number;
  b: number;
}

/** An sRGB colour with 8-bit channels. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** One extracted palette colour with everything a consumer needs to render or label it. */
export interface PaletteColor {
  oklab: Oklab;
  rgb: Rgb;
  hex: string;
  /** Fraction of image pixels assigned to this colour, in [0,1]. Sums to 1 across the palette. */
  coverage: number;
}

/** A raw RGBA pixel buffer. `data.length === width * height * 4`. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface QuantizeOptions {
  /** Number of palette colours. Default 10, sensible range 3–16. */
  k?: number;
  /** K-means iteration cap. */
  maxIterations?: number;
  /** Stop when no centre moves more than this (OKLab distance). */
  convergenceEpsilon?: number;
}

export interface QuantizeResult {
  palette: PaletteColor[];
  /** Per-pixel palette index, length width*height. */
  assignment: Uint8Array;
  width: number;
  height: number;
}

export interface SeparateOptions {
  /** Connected regions smaller than this many pixels are reassigned to a neighbouring layer. */
  minIslandPixels?: number;
}

/** One layer's binary mask: 1 where the layer's colour appears, 0 elsewhere. */
export interface LayerMask {
  paletteIndex: number;
  mask: Uint8Array;
  width: number;
  height: number;
  /** Number of set pixels. */
  pixelCount: number;
}

export type LayerOrderMode = 'luminance';

/**
 * One connected region of a layer as vector outlines in pixel coordinates.
 * Rings are flat [x0,y0, x1,y1, …] arrays, implicitly closed.
 */
export interface TracedRegion {
  outer: number[];
  holes: number[][];
}

export interface TraceOptions {
  /** Douglas-Peucker tolerance in pixels before smoothing. */
  simplifyTolerance?: number;
  /** Chaikin corner-cutting iterations (0 = raw pixel-exact outlines). */
  smoothingIterations?: number;
}

/** Request handled by the pipeline worker (`src/pipeline/worker.ts`). */
export interface PipelineWorkerRequest {
  id: number;
  /** RGBA bytes; transferred, not copied. */
  pixels: ArrayBuffer;
  width: number;
  height: number;
  k?: number;
  minIslandPixels?: number;
  smoothingIterations?: number;
}

export type PipelineWorkerResponse =
  | { id: number; type: 'progress'; fraction: number }
  | {
      id: number;
      type: 'result';
      palette: PaletteColor[];
      /** Cleaned per-pixel palette index; transferred back. */
      assignment: ArrayBuffer;
      /** Vector outlines per palette index. */
      regions: TracedRegion[][];
      width: number;
      height: number;
    };
