import {
  DEFAULT_K,
  DEFAULT_SMOOTHING_ITERATIONS,
  cleanupIslands,
  layerOrder,
  quantize,
  smoothAssignment,
  traceLayers,
} from '@pipeline';
import type {
  PaletteColor,
  PipelineWorkerRequest,
  PipelineWorkerResponse,
  TracedRegion,
} from '@pipeline';
import { LayerStackScene, STACK_WIDTH } from './scene';
import { makeLayerGeometry } from './geometry';
import { makeCompositeTexture } from './floor';

/** Longest side of the internal working image (brief: downscale before quantization). */
const MAX_WORKING_DIMENSION = 1024;

export interface ChromaticLayersResult {
  palette: PaletteColor[];
  /** Palette indices back-of-stack → front (luminance dark → light). */
  order: number[];
  width: number;
  height: number;
}

/**
 * <chromatic-layers> — the screen consumer. Feed it an image; it quantizes in a worker and
 * renders the colour separation as a stack of transparent planes. Emits:
 *   'cl-progress'  detail { fraction }
 *   'cl-result'    detail ChromaticLayersResult
 *   'cl-error'     detail { message }
 */
export class ChromaticLayersElement extends HTMLElement {
  private canvas!: HTMLCanvasElement;
  private scene?: LayerStackScene;
  private worker?: Worker;
  private resizeObserver?: ResizeObserver;
  private requestId = 0;
  /** Kept so k can change without re-decoding the image. */
  private sourcePixels?: { data: Uint8ClampedArray; width: number; height: number };
  /** Last quantized result, so smoothing can re-trace without re-running k-means. */
  private lastQuantized?: {
    palette: PaletteColor[];
    assignment: Uint8Array;
    width: number;
    height: number;
  };
  /** Last traced regions, so toggling glass rebuilds geometry without re-tracing. */
  private lastRegions?: TracedRegion[][];
  /** Set on a fresh image load so the next stack rebuild plays the bloom intro. */
  private introPending = false;

  #k = DEFAULT_K;
  #spacing = 0.4;
  #alphaHash = false;
  #smoothing = DEFAULT_SMOOTHING_ITERATIONS;
  #glass = true;
  #explode = 1;

  connectedCallback(): void {
    if (!this.shadowRoot) {
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          :host { display: block; }
          canvas { display: block; width: 100%; height: 100%; }
        </style>
        <canvas></canvas>`;
    }
    this.canvas = this.shadowRoot!.querySelector('canvas')!;
    this.scene = new LayerStackScene(this.canvas, this.#spacing);
    this.scene.setAlphaHash(this.#alphaHash);
    this.scene.setGlass(this.#glass);
    this.scene.setExplode(this.#explode);

    this.resizeObserver = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = this;
      if (clientWidth && clientHeight) this.scene?.resize(clientWidth, clientHeight);
    });
    this.resizeObserver.observe(this);
  }

  disconnectedCallback(): void {
    this.resizeObserver?.disconnect();
    this.worker?.terminate();
    this.worker = undefined;
    this.scene?.dispose();
    this.scene = undefined;
  }

  get k(): number {
    return this.#k;
  }

  set k(value: number) {
    if (value === this.#k) return;
    this.#k = value;
    if (this.sourcePixels) this.process();
  }

  get spacing(): number {
    return this.#spacing;
  }

  set spacing(value: number) {
    this.#spacing = value;
    this.scene?.setSpacing(value);
  }

  get alphaHash(): boolean {
    return this.#alphaHash;
  }

  set alphaHash(value: boolean) {
    this.#alphaHash = value;
    this.scene?.setAlphaHash(value);
  }

  /** Chaikin iterations for the vector outlines (0 = pixel-exact, 3 = very soft). */
  get smoothing(): number {
    return this.#smoothing;
  }

  set smoothing(value: number) {
    if (value === this.#smoothing) return;
    this.#smoothing = value;
    // Re-trace only — quantization is the slow part and its result is cached.
    const cached = this.lastQuantized;
    if (!cached) return;
    const regions = traceLayers(cached.assignment, cached.palette.length, cached.width, cached.height, {
      smoothingIterations: value,
    });
    this.buildStack(cached.palette, regions, cached.width, cached.height);
  }

  /** Explode amount, 0 (flat image) → 1 (full separation). Springs to the target. */
  get explode(): number {
    return this.#explode;
  }

  set explode(value: number) {
    this.#explode = value;
    this.scene?.setExplode(value);
  }

  /** Acrylic-glass look (extruded slabs, fresnel rim, reflection, floor pool) vs. flat. */
  get glass(): boolean {
    return this.#glass;
  }

  set glass(value: boolean) {
    if (value === this.#glass) return;
    this.#glass = value;
    this.scene?.setGlass(value);
    // Rebuild geometry (extruded vs flat) from cached regions — no re-trace needed.
    const cached = this.lastQuantized;
    if (cached && this.lastRegions) {
      this.buildStack(cached.palette, this.lastRegions, cached.width, cached.height);
    }
  }

  resetCamera(): void {
    this.scene?.resetCamera();
  }

  /** Programmatic camera swing (radians); groundwork for the Phase 3 idle orbit. */
  orbit(azimuth: number, polar?: number): void {
    this.scene?.orbit(azimuth, polar);
  }

  /** Load an image from a Blob/File or URL, downscale, quantize, and rebuild the stack. */
  async loadImage(source: Blob | string): Promise<void> {
    try {
      const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
      const bitmap = await createImageBitmap(blob);
      this.sourcePixels = decodePixels(bitmap);
      bitmap.close();
      this.introPending = true; // fresh image → bloom intro on the resulting rebuild
      this.process();
    } catch (error) {
      this.emitError(error);
    }
  }

  private process(): void {
    if (!this.sourcePixels) return;
    const { data, width, height } = this.sourcePixels;
    const id = ++this.requestId;

    this.worker?.terminate();
    this.worker = undefined;
    try {
      this.worker = new Worker(new URL('../pipeline/worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      this.processOnMainThread(id);
      return;
    }
    // Module workers can also fail asynchronously (blocked in some embedded webviews);
    // fall back to the main thread so an image always appears.
    this.worker.onerror = () => {
      this.worker?.terminate();
      this.worker = undefined;
      if (id === this.requestId) this.processOnMainThread(id);
    };
    this.worker.onmessage = (event: MessageEvent<PipelineWorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return; // stale request
      if (message.type === 'progress') {
        this.dispatchEvent(
          new CustomEvent('cl-progress', { detail: { fraction: message.fraction } }),
        );
        return;
      }
      this.lastQuantized = {
        palette: message.palette,
        assignment: new Uint8Array(message.assignment),
        width,
        height,
      };
      this.buildStack(message.palette, message.regions, width, height);
    };

    // Copy so the retained source pixels survive the transfer.
    const pixels = data.slice().buffer;
    const request: PipelineWorkerRequest = {
      id,
      pixels,
      width,
      height,
      k: this.#k,
      smoothingIterations: this.#smoothing,
    };
    this.worker.postMessage(request, [pixels]);
  }

  /** Synchronous fallback when workers are unavailable; blocks briefly but always renders. */
  private processOnMainThread(id: number): void {
    if (!this.sourcePixels) return;
    const { data, width, height } = this.sourcePixels;
    try {
      const result = quantize({ data, width, height }, { k: this.#k }, (fraction) =>
        this.dispatchEvent(new CustomEvent('cl-progress', { detail: { fraction } })),
      );
      cleanupIslands(result.assignment, width, height);
      smoothAssignment(result.assignment, width, height);
      const regions = traceLayers(result.assignment, result.palette.length, width, height, {
        smoothingIterations: this.#smoothing,
      });
      if (id !== this.requestId) return;
      this.lastQuantized = { palette: result.palette, assignment: result.assignment, width, height };
      this.buildStack(result.palette, regions, width, height);
    } catch (error) {
      this.emitError(error);
    }
  }

  private buildStack(
    palette: PaletteColor[],
    regions: TracedRegion[][],
    width: number,
    height: number,
  ): void {
    if (!this.scene) return;
    this.lastRegions = regions;
    const order = layerOrder(palette).filter((paletteIndex) => regions[paletteIndex]!.length > 0);
    const layers = order.map((paletteIndex, stackPosition) => ({
      geometry: makeLayerGeometry(regions[paletteIndex]!, width, height, STACK_WIDTH)!,
      colorHex: palette[paletteIndex]!.hex,
      stackPosition,
    }));
    this.scene.setGlass(this.#glass);
    this.scene.setLayers(layers, width / height);
    if (this.#glass && this.lastQuantized) {
      const { assignment } = this.lastQuantized;
      this.scene.setFloorProjection(makeCompositeTexture(palette, assignment, width, height));
    }
    if (this.introPending) {
      this.scene.playIntro(); // fresh image: hold flat, then bloom apart
      this.introPending = false;
    }
    // Param-change rebuilds (k / smoothing / glass / spacing) preserve the current view.
    this.dispatchEvent(
      new CustomEvent<ChromaticLayersResult>('cl-result', {
        detail: { palette, order, width, height },
      }),
    );
  }

  private emitError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.dispatchEvent(new CustomEvent('cl-error', { detail: { message } }));
  }
}

/** Downscale to the working dimension and read back RGBA bytes. */
function decodePixels(bitmap: ImageBitmap): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const scale = Math.min(1, MAX_WORKING_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('decodePixels: 2d context unavailable');
  ctx.drawImage(bitmap, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  return { data: image.data, width, height };
}

customElements.define('chromatic-layers', ChromaticLayersElement);

declare global {
  interface HTMLElementTagNameMap {
    'chromatic-layers': ChromaticLayersElement;
  }
}
