// Thin Web Worker adapter around the pipeline: message plumbing and progress only.
import { quantize } from './quantize';
import { cleanupIslands, smoothAssignment } from './separate';
import { traceLayers } from './trace';
import type { PipelineWorkerRequest, PipelineWorkerResponse } from './types';

const scope = self as unknown as DedicatedWorkerGlobalScope;

function post(message: PipelineWorkerResponse, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

scope.onmessage = (event: MessageEvent<PipelineWorkerRequest>) => {
  const { id, pixels, width, height, k, minIslandPixels, smoothingIterations } = event.data;
  const buffer = { data: new Uint8ClampedArray(pixels), width, height };

  let lastReported = -1;
  const result = quantize(buffer, { k }, (fraction) => {
    // Throttle progress to whole-percent steps to keep messaging cheap.
    const percent = Math.floor(fraction * 100);
    if (percent > lastReported) {
      lastReported = percent;
      post({ id, type: 'progress', fraction });
    }
  });

  cleanupIslands(result.assignment, width, height, minIslandPixels);
  smoothAssignment(result.assignment, width, height);
  const regions = traceLayers(result.assignment, result.palette.length, width, height, {
    smoothingIterations,
  });
  const assignment = result.assignment.buffer as ArrayBuffer;
  post({ id, type: 'result', palette: result.palette, assignment, regions, width, height }, [
    assignment,
  ]);
};
