import '../screen/chromatic-layers';
import type { ChromaticLayersResult } from '../screen/chromatic-layers';
import { DEFAULT_K } from '@pipeline';
import sampleUrl from '../../samples/girl-with-a-pearl-earring.jpg';

const stack = document.querySelector('chromatic-layers')!;
const explodeInput = document.querySelector<HTMLInputElement>('#explode')!;
const explodeOut = document.querySelector<HTMLOutputElement>('#explodeOut')!;
const kInput = document.querySelector<HTMLInputElement>('#k')!;
const kOut = document.querySelector<HTMLOutputElement>('#kOut')!;
const spacingInput = document.querySelector<HTMLInputElement>('#spacing')!;
const spacingOut = document.querySelector<HTMLOutputElement>('#spacingOut')!;
const smoothingInput = document.querySelector<HTMLInputElement>('#smoothing')!;
const smoothingOut = document.querySelector<HTMLOutputElement>('#smoothingOut')!;
const glassInput = document.querySelector<HTMLInputElement>('#glass')!;
const alphaHashInput = document.querySelector<HTMLInputElement>('#alphaHash')!;
const resetButton = document.querySelector<HTMLButtonElement>('#resetCam')!;
const fileInput = document.querySelector<HTMLInputElement>('#file')!;
const status = document.querySelector<HTMLDivElement>('#status')!;
const swatches = document.querySelector<HTMLDivElement>('#swatches')!;

explodeInput.value = String(stack.explode);
explodeOut.value = stack.explode.toFixed(2);
kInput.value = String(DEFAULT_K);
kOut.value = kInput.value;
spacingInput.value = String(stack.spacing);
spacingOut.value = spacingInput.value;
smoothingInput.value = String(stack.smoothing);
smoothingOut.value = smoothingInput.value;

explodeInput.addEventListener('input', () => {
  explodeOut.value = Number(explodeInput.value).toFixed(2);
  stack.explode = Number(explodeInput.value);
});
kInput.addEventListener('input', () => {
  kOut.value = kInput.value;
});
kInput.addEventListener('change', () => {
  stack.k = Number(kInput.value);
});
spacingInput.addEventListener('input', () => {
  spacingOut.value = spacingInput.value;
  stack.spacing = Number(spacingInput.value);
});
smoothingInput.addEventListener('input', () => {
  smoothingOut.value = smoothingInput.value;
  stack.smoothing = Number(smoothingInput.value);
});
glassInput.addEventListener('change', () => {
  stack.glass = glassInput.checked;
});
alphaHashInput.addEventListener('change', () => {
  stack.alphaHash = alphaHashInput.checked;
});
resetButton.addEventListener('click', () => stack.resetCamera());

// The "Open image…" control is a <label for="file"> so the picker opens natively,
// without a synthetic input.click() (blocked in some embedded webviews).
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) load(file);
});

// Paste (⌘V) an image as a third way in.
window.addEventListener('paste', (event) => {
  const items = (event as ClipboardEvent).clipboardData?.items ?? [];
  const image = [...items].find((item) => item.type.startsWith('image/'))?.getAsFile();
  if (image) load(image);
});

// Drag-and-drop with a full-window affordance.
let dragDepth = 0;
window.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth++;
  document.body.classList.add('dragging');
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    document.body.classList.remove('dragging');
  }
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  const file = event.dataTransfer?.files[0];
  if (file?.type.startsWith('image/')) load(file);
});

stack.addEventListener('cl-progress', (event) => {
  const { fraction } = (event as CustomEvent<{ fraction: number }>).detail;
  status.textContent = `Separating colours… ${Math.round(fraction * 100)}%`;
});
stack.addEventListener('cl-result', (event) => {
  const { palette, order } = (event as CustomEvent<ChromaticLayersResult>).detail;
  status.textContent = `${palette.length} layers`;
  swatches.replaceChildren(
    ...order.map((index) => {
      const swatch = document.createElement('i');
      const colour = palette[index]!;
      swatch.style.background = colour.hex;
      swatch.title = `${colour.hex} · ${(colour.coverage * 100).toFixed(1)}%`;
      return swatch;
    }),
  );
});
stack.addEventListener('cl-error', (event) => {
  status.textContent = `Error: ${(event as CustomEvent<{ message: string }>).detail.message}`;
});

function load(source: Blob | string): void {
  status.textContent = 'Loading image…';
  swatches.replaceChildren();
  void stack.loadImage(source);
}

load(sampleUrl);
