# Chromatic Layers

An interactive Three.js experience that takes any image, quantizes it to a limited palette in
**OKLab** space, separates it into one layer per colour, and renders those layers as a stack of
spaced, glass-like acrylic sheets in 3D.

**▶ [Live demo](https://thomaspavitte-beep.github.io/chromatic-layers/)**

The idea: **the image is only fully coherent viewed straight-on.** Head-on, the layers register
into the picture; as the camera orbits, it dissolves into floating abstract shapes; swing back and
it resolves again. The centrepiece is the collapse/expand moment — the flat image blooming apart
into a sculptural stack and back.

Reference points: Michael Murphy's layered acrylic portraits, screen-print colour separations,
lithophanes. It's a spatial sibling of the Chromatrix series.

## How it works

1. **Input** — drop an image (or paste, or pick a file). It's downscaled to a 1024px working size.
2. **Quantize** — seeded k-means in OKLab space (perceptually even, poster-flat, no dithering), so
   the same image always yields the same palette. Runs in a Web Worker.
3. **Separate** — each palette colour becomes a binary mask; tiny speckle islands are cleaned up so
   silhouettes stay crisp.
4. **Trace** — masks are traced to **vector outlines** (crack-following + Douglas-Peucker +
   Chaikin smoothing), so edges stay sharp at any zoom — no raster blur.
5. **Render** — each layer is a full-size clear **acrylic sheet** (identical for every layer, so
   the stack self-aligns like real fabricated panels) with the colour printed flat on its face.
   An anamorphic scale on each print keeps the image registered front-on at any separation.

## Getting started

```bash
npm install
npm run dev        # dev server on http://localhost:4631
npm test           # Vitest unit tests (pure pipeline)
npm run typecheck   # tsc --noEmit
npm run lint
npm run build      # type-check + production build
```

A sample image (Vermeer's *Girl with a Pearl Earring*, public domain) loads on start, so it works
with zero setup.

## Controls

- **Explode** — collapse the stack to a flat image (0) or bloom it fully apart (1); spring-eased.
- **Colours (k)** — palette size, 3–16.
- **Spacing** — how far apart the sheets separate when exploded.
- **Smoothing** — outline rounding, 0 (pixel-exact) → 3 (very soft).
- **Glass** — acrylic-sheet look (edges, reflection, floor pool) vs. flat colour shapes.
- Drag to orbit, scroll to zoom, **Reset view** to return front-on. Left idle, it slowly
  auto-orbits through the sweet spot.

## Architecture

A pure, headless pipeline with thin rendering consumers — the pipeline never touches the DOM,
canvas, or Three.js, so it's unit-tested in plain Node.

```
src/pipeline/   pure image → palette → masks → vector regions   (public surface: index.ts, @pipeline)
src/screen/     <chromatic-layers> web component: scene, geometry, glass materials, floor
src/demo/       dev harness page (drag-drop, sliders, palette)
tests/          Node-only Vitest against @pipeline
```

See [`CLAUDE.md`](CLAUDE.md) for conventions and [`BRIEF_1.md`](BRIEF_1.md) for the full project
brief and phased plan.

## Status

- **Phase 1 — core pipeline + flat proof** ✅ OKLab k-means, vector layers, anamorphic registration
- **Phase 2 — glass materiality** ✅ acrylic sheets, fresnel edges, environment reflection, floor pool
- **Phase 3 — interaction & choreography** 🚧 explode slider, intro bloom, idle orbit done; palette
  isolate and ordering modes to come
- **Phase 4 — polish & export** ⬜ per-layer SVG export for fabrication, PNG snapshot, samples

## Tech

TypeScript · Vite · Three.js · Vitest. No backend — everything runs client-side.
