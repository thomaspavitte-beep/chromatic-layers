# Chromatic Layers — Project Brief

## Concept

An interactive Three.js experience that takes any image, quantizes it to a limited palette (default 10 colors), separates it into one layer per color, and displays those layers as a stack of spaced, glass-like transparent planes in 3D space.

The core artistic idea: **the image is only fully coherent when viewed directly front-on.** As the camera orbits, the image dissolves into abstract floating shapes; as it returns to the sweet spot, the image resolves. The emotional centerpiece is the collapse/expand moment — layers blooming apart from a flat image into a sculptural stack.

Reference points: Michael Murphy's layered acrylic portraits, screen-print color separations, lithophanes. Conceptually this is a spatial extension of the Chromatrix series and will eventually live as an embedded demo on thomaspavitte.com V2.

## Tech Stack

- TypeScript + Vite
- Three.js (latest)
- Vanilla UI (no framework) — controls panel in plain DOM, styled minimally
- Web Component architecture preferred (`<chromatic-layers>`) with the same dual-consumer pattern as the barrier-grid project: screen (interactive) is primary; keep the pipeline pure/headless enough that an export consumer can be added later
- No backend. Everything client-side. Image processing in a Web Worker if needed for responsiveness.

## Pipeline Overview

1. **Input** — drag-and-drop or file picker. Downscale internally to a max working dimension (e.g. 1024px longest side) for quantization; keep aspect ratio.
2. **Quantization** — k-means (or median cut) in **OKLab space**, not RGB. Target: perceptually distinct flat regions, poster/screen-print aesthetic. **No dithering.** Clean crisp silhouettes are essential — each layer's shape is a sculptural object.
3. **Separation** — for each palette color, generate a texture: opaque where that color appears, fully transparent elsewhere. Slight optional morphological cleanup (remove sub-N-pixel islands) to avoid confetti noise.
4. **Scene build** — one plane per layer, evenly spaced along Z, alpha-mapped, glass-styled. Front-on camera reconstructs the original image.

## Phased Build

### Phase 1 — Core pipeline + flat proof
- Image load, OKLab k-means quantization (k = 10 default, adjustable 3–16)
- Generate per-color layer textures (canvas → THREE.CanvasTexture)
- Render stacked planes in Three.js with OrbitControls
- Correct transparency: `transparent: true`, `depthWrite: false`, explicit `renderOrder` back-to-front. (Consider `alphaHash` as an alternative if sorting artifacts appear — accept slight grain tradeoff.)
- Verify: front-on view reconstructs the image convincingly; orbiting shows clean separated layers.

### Phase 2 — Glass materiality
- Fake-glass look via cheap tricks, not real transmission (10 stacked transmissive planes is too expensive and sorts badly):
  - Subtle environment map reflection
  - Fresnel-driven edge glow / rim sheen (custom shader or onBeforeCompile)
  - Slightly extruded slab edges (thin BoxGeometry or edge geometry) with a brighter tint so layers read as acrylic sheets, not films
  - Very subtle transparency on the "colored" regions themselves (e.g. 92–96% opacity) so layers interact when overlapping
- A faint floor plane receiving overlapping **tinted shadows / projected color** from a directional light behind the stack — stained-glass bonus image. If real colored shadows are impractical, fake with a blurred, tinted, flattened projection of the layers onto the floor.

### Phase 3 — Interaction & choreography
- **Explode slider (0 → 1):** at 0 all layers collapse to a flat image; dragging blooms them apart along Z. Eased, springy. This is the hero interaction.
- **Intro animation:** load → brief hold flat → auto-bloom apart → settle into slow idle orbit.
- **Idle orbit:** slow automatic orbit that periodically swings through the front-on sweet spot (dissolve → resolve → dissolve rhythm). Pauses on user input, resumes after inactivity.
- **Layer isolate:** click/tap a layer (or its palette swatch) to fade all others to ~5% opacity. Click again or click empty space to restore.
- **Layer ordering control** — three modes, switchable live with animated reordering:
  1. Luminance (dark → light, screen-print build order) — default
  2. Coverage area (largest shapes at back)
  3. Luminance-mapped depth (pseudo-relief / lithophane mode — spacing proportional to lightness)
- **Palette panel:** swatches of the k extracted colors; hover highlights the layer, click isolates. Show coverage % per color.
- Controls: k slider, explode slider, spacing slider, ordering mode, background (dark / light / env), reset camera.

### Phase 4 — Polish & export
- Per-layer **SVG export** (trace each layer's regions — potrace-style or marching squares → simplified paths), sized consistently, for physical fabrication (UV print on acrylic + spacers). Include a combined ZIP download with one SVG per layer plus a palette/spec sheet (hex values, layer order, suggested spacing).
- PNG snapshot of current view.
- Loading states, drag-over affordance, mobile-friendly touch orbit.
- Sample images bundled so the experience works instantly without an upload.

## Technical Notes / Gotchas

- **Transparency sorting is the main risk.** Lock in the approach early (renderOrder + depthWrite:false vs alphaHash) in Phase 1 before investing in materials.
- Quantization in a Web Worker; show progress. K-means should be seeded deterministically per image so results are reproducible.
- Keep layer textures power-of-two-ish and mipmapped off (`NearestFilter` or `LinearFilter` without mips) to keep silhouettes crisp — test both; crispness wins.
- Alpha edges: consider 1px alpha feather on layer masks to avoid hard aliased silhouettes, but keep it subtle — poster look, not blur.
- Performance target: 60fps desktop, acceptable on mobile with k=10, ~1024px textures.

## Aesthetic Direction

- Poster/screen-print flatness in the layers themselves; the *dimensionality* comes from spacing, glass sheen, and light — not from gradients.
- Dark neutral environment by default so colored layers and tinted shadows carry the scene.
- Restraint in UI: the artwork is the interface. Controls minimal, tucked to one side, hide on idle.

## Success Criteria

1. Front-on view is convincingly "the image"; 30° off-axis is convincingly "a sculpture."
2. The explode/collapse interaction feels delightful enough to do repeatedly.
3. Any reasonably contrasty photo produces a good result with zero manual tuning.
4. SVG export produces fabrication-ready separations.
