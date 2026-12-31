# Contributing to TAZA 3D Market

Thank you for your interest in improving **TAZA 3D Market**. This repository prioritizes **visual craft**, **strict 60 FPS GPU budgets on integrated graphics**, and **zero-error WebGL 2 reliability**.

## Local Development

```bash
pnpm install
pnpm run dev        # Starts Vite dev server at http://localhost:5271
pnpm run build      # Runs strict tsc --noEmit && vite build
```

You can test specific graphics tiers directly via query parameters:
- `http://localhost:5271/?gfx=high` — Full-resolution N8AO + 512px planar floor reflections
- `http://localhost:5271/?gfx=medium` — Half-resolution N8AO + 384px planar floor reflections (default on integrated GPUs)
- `http://localhost:5271/?gfx=low` — Direct renderer fallback for software/low-end GPUs

## Rebuilding Procedural Blender Hero Assets

If you modify [`pipeline/blender/build_all.py`](pipeline/blender/build_all.py) or [`pipeline/optimize-glb.mjs`](pipeline/optimize-glb.mjs), regenerate and Khronos-validate all 9 Meshopt `.glb` bundles:

```bash
pnpm run assets:build
```

## Engineering Guardrails

1. **Draw-Call Discipline:** Keep base scene draw calls under `100` via `StaticBatcher` geometry merging and `InstancedMesh` product stocking.
2. **Zero React in the 60 FPS Loop:** All camera choreography, shaders, raycasting, and physics live in decoupled Three.js modules under `src/engine/`.
3. **Linear-HDR Post-Processing:** Keep `N8AOPass` in linear space (`autosetGamma = false`, `gammaCorrection = false`) so `OutputPass` runs ACESFilmic tone mapping and sRGB conversion once.
4. **Single-Pass Glass Only:** Do not introduce `transmission > 0` on transparent meshes; use `createFresnelGlassMaterial`.
5. **Bilingual & Responsive Parity:** Every UI label and 3D `CanvasTexture` must support live `EN ↔ عربي` (`LTR ↔ RTL`) switching and zero horizontal overflow down to `390×844`.
