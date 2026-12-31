# TAZA • Interactive 3D Flagship Market

An Awwwards-caliber interactive 3D flagship supermarket experience built with **Three.js 0.188**, **N8AO Ground-Truth Ambient Occlusion**, **Selective HDR Bloom & ARRI Filmic Color Grading**, **Real-Time Planar Clearcoat Terrazzo Reflections**, **GSAP 3.15**, **Headless Blender 5.3.1 (`bpy`) + `@gltf-transform` (Meshopt + WebP)**, **React 19**, **Zustand 5**, and a zero-dependency **Web Audio API** procedural supermarket foley engine.

## Quick Start

```bash
pnpm install
pnpm run dev        # Launches http://localhost:5271
```

## Rebuild All 9 Blender 5.3.1 Hero GLB Assets

```bash
pnpm run assets:build   # Blender 5.3.1 bpy -> @gltf-transform (Meshopt+WebP) -> Khronos validate
```

## Highlights

1. **Cinematic Post-Processing & Real-Time Planar Floor Reflections (`GFX: Med` & `High`):** Linear-HDR `EffectComposer` combining `N8AOPass` contact shadows, selective `UnrealBloomPass` (under-shelf LEDs, vertical dairy LEDs, ovens, laser, streetlamps), `ACESFilmicToneMapping`, custom ARRI filmic grade / optical vignette / micro-CA / marginal bokeh DOF, plus an oblique-clipped planar reflector blended by Fresnel and terrazzo roughness.
2. **Milanese / Erewhon Flagship Art Direction & Sunlit Streetscape:** Fluted smoked oak paneling, brushed dark architectural bronze, champagne-brass trim, honed Nero Marquina marble checkout decks, dark obsidian OLED POS monitor, glowing `"TAP TO PAY"` contactless NFC card readers, frosted condensation chiller glass, procedural HDR Rayleigh sky dome, and an exterior sunlit Milanese boulevard outside the storefront glass.
3. **Cutaway Dollhouse & Anti-Clip Door Dive:** Smooth `CatmullRomCurve3` fly-in through automatic sliding glass doors as the ceiling trusses, HVAC ducts, and LED strips seal seamlessly overhead.
4. **Live Interactive 3D CAD Blueprint Mode (`[M]`):** Transforms the store into a live interactive cobalt-cyan CAD plan (`EdgesGeometry`, `26m × 22m` rulers, live shopper beacon, clickable 3D department zones).
5. **Hybrid Guided Rail + Free-Roam Walk Mode (`[F]`):** Zero-clip waypoint BFS rail transitions OR damped-inertia WASD + drag-look + click-to-walk floor reticle with smooth AABB aisle sliding.
6. **1,200+ Instanced Products & 8×5 3D Basket Bin-Packing:** 40-SKU high-DPI `Canvas2D + ORM` atlases + 9 Meshopt Blender hero bundles (`~302 KB` total) with live parabolic toss arcs into the camera-mounted satin bordeaux shopping basket.
7. **360° 3D Product Inspect Turntable (`Right-Click` or `[i]`):** Spin any item on a honed-obsidian brass-trimmed gallery turntable with nutrition macro bars, origin, and shallow-DOF background focus pull.
8. **Live Bilingual 3D Signage (`EN ↔ عربي`) & Editorial HUD:** Smoked-obsidian glassmorphism with champagne-brass hairlines, `Cormorant Garamond` / `IBM Plex Mono` / `Cairo` typography, and live 3D `CanvasTexture` switching across signage, POS screen, and receipt.
9. **Chef's Auto-Shop Autopilot (`-15%`), Checkout Theatre & Retina Thermal Receipt PNG:** Moving GLSL conveyor belt, multi-beam red barcode laser scanner, `2720 Hz` POS beep, squashing kraft paper bags, and 1-click 2× Retina serrated thermal receipt PNG download.
