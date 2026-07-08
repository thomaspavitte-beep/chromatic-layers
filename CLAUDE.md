# CLAUDE.md — conventions for Chromatic Layers

Read `BRIEF_1.md` for scope and phases. This file governs *how* to build it. When code and this
file disagree, this file wins.

## Project shape

- One pure pipeline (`src/pipeline`), thin consumers (`src/screen` now; an export consumer
  later), one dev harness (`src/demo`). The pipeline's **only** public surface is
  `src/pipeline/index.ts`, imported as `@pipeline`.
- Consumers import from `@pipeline` and nowhere else. Never import a deep pipeline file from a
  consumer. Never let a consumer re-implement quantization, separation, or ordering math.
- The pipeline is headless: no DOM, no canvas, no Three.js, no `ImageData` (unavailable in
  Node). Pixel buffers travel as `Uint8ClampedArray` RGBA + width/height. Canvas and texture
  creation live in `src/screen`.
- `src/pipeline/worker.ts` is a thin Web Worker adapter around pipeline functions — no logic of
  its own beyond message plumbing and progress reporting.

## Golden rules

1. Quantization is deterministic: the same pixels and options always produce the same palette
   and assignment (PRNG seeded from the pixel data, k-means++ init, fixed iteration cap).
2. Layer masks partition the image: every pixel belongs to exactly one layer, before and after
   island cleanup.
3. Quantization happens in OKLab, never RGB. No dithering — silhouettes stay crisp.
4. Front-on reconstruction is sacred: the stacked planes at explode=0 must visually match the
   quantized image.

## Transparency strategy (locked in Phase 1)

`transparent: true` + `depthWrite: false` + explicit `renderOrder` back→front. The demo panel
has an `alphaHash` toggle for comparison; record the verdict here once judged with real images.

## Code style

- TypeScript strict; no `any` in the pipeline (consumers may use it sparingly at DOM
  boundaries).
- Pure functions in the pipeline: no globals, no module-level mutable state.
- Prefer small named functions over clever one-liners; the math must stay readable.
- No new runtime dependencies in `src/pipeline` without an explicit note in the commit body.

## Testing

- `tests/` holds pure unit tests (Vitest) against `@pipeline` only. No test may depend on a
  browser, canvas, or `OffscreenCanvas` (unavailable under plain Node/Vitest — such tests
  silently never run). Synthetic pixel buffers are built inline as `Uint8ClampedArray`.
- Every commit that touches `src/pipeline` runs `npm test` green before it lands.

## Git

- Conventional commits: `feat:`, `fix:`, `chore:`, `test:`, `refactor:`, `docs:`.
- Small, phase-scoped commits; one concern each, e.g. `feat(pipeline): oklab k-means [P1]`.

## Definition of done (per change)

- Types check, lint clean, tests green.
- No golden rule broken (or contract + tests updated together, flagged in the commit).
- Consumer changes contain no quantization/separation arithmetic.
