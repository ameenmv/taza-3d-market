<div align="center">

# TAZA 3D MARKET

**An interactive 3D flagship supermarket you can orbit, step inside, walk through, fill a 3D basket, and scan at checkout — engineered to run at 60 FPS even on integrated graphics.**

<p>
  <a href="https://taza-3d-market.vercel.app">
    <img src="https://img.shields.io/badge/LIVE_EXPERIENCE-taza--3d--market.vercel.app-8e1426?style=for-the-badge&logo=vercel&logoColor=f8f4ec" alt="Live Demo on Vercel" />
  </a>
  <a href="https://taza-3d-market.vercel.app/?gfx=high">
    <img src="https://img.shields.io/badge/ULTRA_MODE-?gfx=high-231f1c?style=for-the-badge&labelColor=110f0e&color=c8a45c" alt="Open Ultra GFX Mode" />
  </a>
</p>

<p>
  <a href="https://github.com/ameenmv/taza-3d-market/actions/workflows/ci.yml">
    <img src="https://github.com/ameenmv/taza-3d-market/actions/workflows/ci.yml/badge.svg" alt="CI Build" />
  </a>
  <img src="https://img.shields.io/badge/Three.js-0.188-110f0e?style=flat-square&logo=threedotjs&logoColor=d8b878" alt="Three.js 0.188" />
  <img src="https://img.shields.io/badge/N8AO-Ground--Truth_AO-110f0e?style=flat-square&color=2b2623" alt="N8AO" />
  <img src="https://img.shields.io/badge/GSAP-3.15-110f0e?style=flat-square&logo=greensock&logoColor=88ce02" alt="GSAP 3.15" />
  <img src="https://img.shields.io/badge/React-19_+_Zustand_5-110f0e?style=flat-square&logo=react&logoColor=61dafb" alt="React 19" />
  <img src="https://img.shields.io/badge/Blender-5.3_Meshopt_GLB-110f0e?style=flat-square&logo=blender&logoColor=f5792a" alt="Blender 5.3" />
  <img src="https://img.shields.io/badge/License-MIT-8e1426?style=flat-square" alt="MIT License" />
</p>

<br />

<a href="https://taza-3d-market.vercel.app">
  <img src="docs/media/hero-checkout.webp" alt="TAZA 3D Market — Checkout Theatre with Honed Nero Marquina Marble, Fluted Smoked Oak, Dark OLED POS, NFC Card Terminal, Red Barcode Laser & Sunlit Milanese Boulevard" width="100%" />
</a>

*Checkout Theatre — honed Nero Marquina marble deck, fluted smoked oak cabinetry, dark OLED POS display, glowing NFC "TAP TO PAY" terminal, multi-beam red barcode laser, and sunlit Milanese streetscape.*

</div>

---

## Visual Showcase

### Architecture, Materials & Lighting

<table>
  <tr>
    <td width="50%">
      <img src="docs/media/dollhouse-day.webp" alt="Exterior Dollhouse Maquette — Daylight" width="100%" />
      <sub><strong>Cutaway Dollhouse (Daylight)</strong> — 26m × 22m architectural maquette with heritage bordeaux awning, champagne-brass cornice, glowing promenade lamps &amp; clickable 3D pins.</sub>
    </td>
    <td width="50%">
      <img src="docs/media/dollhouse-night.webp" alt="Exterior Dollhouse Maquette — Night Market" width="100%" />
      <sub><strong>Night Market Mood</strong> — Procedural Rayleigh night sky dome with stars, illuminated bakery ovens reflecting across polished terrazzo, and warm planter uplights.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/media/dairy-chiller.webp" alt="Dairy Chiller — N8AO & Frosted Glass" width="100%" />
      <sub><strong>Dairy &amp; Eggs Chiller</strong> — Real-time N8AO contact shadows beneath every milk carton, procedural frosted condensation glass, 7 vertical cool-blue LED strips &amp; brass handle brackets.</sub>
    </td>
    <td width="50%">
      <img src="docs/media/beverages-aisle.webp" alt="Beverages Aisle — Planar Floor Reflections" width="100%" />
      <sub><strong>Beverages Aisle</strong> — Fluted smoked oak endcaps, selective HDR bloom on warm under-shelf LED strips, live roughness-masked planar terrazzo reflections &amp; satin bordeaux basket.</sub>
    </td>
  </tr>
</table>

### Interactive Flagship Systems

<table>
  <tr>
    <td width="50%">
      <img src="docs/media/inspect-modal.webp" alt="360° Product Inspect Turntable Modal" width="100%" />
      <sub><strong>360° Product Inspect Gallery</strong> — Dedicated 3-point studio turntable on a brass-trimmed obsidian plinth with nutrition macro bars, origin, and shallow-DOF focus pull.</sub>
    </td>
    <td width="50%">
      <img src="docs/media/cad-blueprint.webp" alt="Live Interactive 3D CAD Blueprint Mode" width="100%" />
      <sub><strong>Live 3D CAD Blueprint Mode (<code>[M]</code>)</strong> — Instant transformation into an interactive cobalt-cyan architectural plan (12 draw calls) with clickable department zones.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/media/arabic-rtl.webp" alt="Live Bilingual Arabic RTL 3D Signage" width="100%" />
      <sub><strong>Live Bilingual 3D Signage (<code>EN ↔ عربي</code>)</strong> — Real-time RTL/LTR toggle dynamically redrawing every 3D <code>CanvasTexture</code> (storefront, department banners, POS monitor &amp; receipt).</sub>
    </td>
    <td width="50%">
      <img src="docs/media/thermal-receipt.webp" alt="Serrated Thermal Receipt Finale" width="100%" />
      <sub><strong>Thermal Receipt Finale &amp; 2× PNG Export</strong> — Animated serrated receipt with live Code-128 barcode canvas and one-click 2× Retina PNG download over blurred Checkout bokeh.</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>More Views — Artisan Bakery &amp; Fresh Produce</strong></summary>
<br />
<img src="docs/media/artisan-bakery.webp" alt="Artisan Bakery with Warm 3000K Ovens & Pastries" width="100%" />
</details>

---

## Core Capabilities

- **Cinematic Post-Processing Pipeline (`GFX: Med` & `High`):** Linear-HDR `EffectComposer` combining **N8AO** ground-truth ambient occlusion, selective **UnrealBloom** (`luminanceThreshold > 1.12`), single-pass **ACESFilmic** output, and a custom **ARRI Alexa filmic grade** shader (S-curve micro-contrast, warm ivory / cool-slate split-tone, optical vignette, dynamic micro-chromatic aberration pulses, marginal bokeh DOF, and anti-banding film grain).
- **Real-Time Planar Clearcoat Terrazzo Reflections:** Custom oblique-clipped `HalfFloatType` planar reflector patched directly into the `MeshPhysicalMaterial` floor shader before tone mapping — modulated by Fresnel angle, normal-map bevel ripple, and terrazzo `roughnessMap` so polished stone slabs reflect shelves and LEDs while matte expansion joints stay dry.
- **Milanese / Erewhon Flagship Art Direction:** Fluted smoked oak paneling (albedo + cylindrical flute bumpMap), brushed dark architectural bronze, champagne-brass inlays, honed Nero Marquina marble checkout decks, frosted condensation chiller glass, procedural HDR Rayleigh sky dome, and an exterior sunlit European boulevard revealed upon entering the store.
- **Hybrid Navigation & Steadicam Cinematography:** Smooth anti-clip `CatmullRomCurve3` doorway dive, zero-clip BFS waypoint rail navigation across 8 departments, **Free-Roam First-Person + Click-to-Walk Mode (`[F]`)** with damped inertia and AABB aisle sliding, plus subtle organic Steadicam breathing sway.
- **1,200+ Instanced Products & 8×5 3D Basket Bin-Packing:** 40-SKU high-DPI `Canvas2D + ORM` packaging atlases paired with 9 Khronos-validated Meshopt Blender hero bundles (`~302 KB` total) and a deterministic 8×5 heightmap bin-packer that lands tossed items cleanly inside the camera-mounted 3D basket.
- **Chef's Auto-Shop Autopilot (`-15%`) & Procedural Web Audio Foley:** One-click recipe tour that glides aisle-to-aisle collecting ingredients straight to checkout, backed by a zero-dependency 10-SFX Web Audio synthesizer (sliding doors whoosh, HVAC ambience, grab pop, hollow basket thud, footsteps, conveyor hum, `2720 Hz` POS scanner beep, kraft bag crinkle, and thermal printer zip).

---

## Performance & Rendering Budget

Profiled directly on real integrated hardware (**AMD Radeon Vega 11 Graphics**, `1440×900`, `GFX: Med` auto-detected default):

| Metric | Measured Result | Engineering Target |
| :--- | :---: | :---: |
| **Base Scene Draw Calls** *(Dollhouse / Aisles / Dairy / Checkout / CAD)* | `85` / `71` / `64` / `94` / `12` | `< 100` |
| **Full Post Pipeline** *(`RenderPass + N8AO + Bloom + Output + ARRI Grade`)* | **5.98 ms / frame** | `< 14 ms` |
| **Planar Terrazzo Reflector** *(`384px`, amortized every 2nd frame)* | **1.00 ms / frame** | `< 2.5 ms` |
| **Total GPU Frame Time (`GFX: Med` on Vega 11)** | **6.98 ms (~143 FPS ceiling)** | **Locked 60 FPS (`16.67 ms`)** |
| **Total 3D GLB Payload** *(9 Meshopt + WebP Blender bundles)* | **~302 KB** | `< 1 MB` |
| **Static Geometry Merging & Product Instancing** | `StaticBatcher` + `InstancedMesh` | Zero per-frame allocations |

---

## Rendering Architecture

```mermaid
flowchart LR
    subgraph UI["React 19 + Zustand 5 Editorial HUD (Zero 60fps Re-renders)"]
        HUD["Smoked-Obsidian HUD<br/>EN ↔ عربي RTL · Blueprint · Cart · Inspect · Receipt"]
        Store["useMarketStore<br/>Imperative Engine Callbacks"]
    end

    subgraph Engine["Vanilla Three.js r188 + GSAP 3.15 Engine"]
        World["StoreBuilder + StaticBatcher<br/>SkyAndStreetscape + LightingRig"]
        Items["ProductManager (InstancedMesh)<br/>BasketController (8×5 Bin-Packer)"]
        Reflect["PlanarFloorReflector<br/>Oblique HalfFloat Pass"]
    end

    subgraph Post["CinematicPipeline (Linear HDR HalfFloat Composer)"]
        RP["RenderPass"] --> AO["N8AOPass<br/>(Linear Space)"] --> BL["UnrealBloomPass<br/>(Threshold > 1.12)"] --> OP["OutputPass<br/>(ACES + sRGB)"] --> GR["ARRI Filmic Grade<br/>(Vignette · CA · DOF · Grain)"]
    end

    HUD <--> Store
    Store <--> Engine
    World --> Reflect
    Items --> Reflect
    Reflect --> RP
    World --> RP
    Items --> RP
```

---

## Controls & Query Flags

| Input / Flag | Action |
| :--- | :--- |
| **Left-Click Product** | Toss product along a parabolic arc into the 3D shopping basket |
| **Right-Click Product** *(or `[i]` in Cart)* | Open **360° Product Inspect** turntable modal with nutrition macros |
| **`[←]` / `[→]` or `1`–`8`** | Glide smoothly between all 8 supermarket departments |
| **`[F]`** | Toggle **Guided Rail** ↔ **Free-Roam Walk Mode** (`WASD` + drag-look + click floor) |
| **`[M]`** | Toggle **Live Interactive 3D CAD Blueprint Mode** |
| **`[C]`** | Launch **Checkout Theatre** (conveyor parade, red laser scan, kraft bags, receipt) |
| **`?gfx=high` / `medium` / `low`** | Override auto-detected GPU quality tier via URL query parameter |

---

## Quick Start

### Prerequisites
- **Node.js 22+** and **pnpm 10+**
- *(Optional)* **Blender 5.x** only if you want to regenerate the `.glb` bundles from source Python scripts

### Run Locally

```bash
git clone https://github.com/ameenmv/taza-3d-market.git
cd taza-3d-market
pnpm install
pnpm run dev
```

Open **`http://localhost:5271`** in your browser.

### Production Build

```bash
pnpm run build      # Strict TypeScript check (tsc --noEmit) + Vite production bundle
pnpm run preview    # Serve production dist/ locally on port 5271
```

### Rebuild Hero 3D Assets (Headless Blender Pipeline)

```bash
pnpm run assets:build
# 1. Blender headless Python (pipeline/blender/build_all.py) -> raw GLBs
# 2. @gltf-transform (pipeline/optimize-glb.mjs) -> Meshopt quantization + WebP compression
# 3. Khronos glTF Validator -> validates every public/assets/models/*.glb
```

---

## Project Structure

```text
taza-3d-market/
├── docs/media/                   # Optimized WebP renders showcased in README
├── pipeline/
│   ├── blender/build_all.py      # Headless Blender 5.3 bpy procedural hero asset factory
│   └── optimize-glb.mjs          # @gltf-transform Meshopt + WebP optimization pipeline
├── public/assets/models/         # 9 Khronos-validated Meshopt GLB bundles (~302 KB total)
├── src/
│   ├── data/
│   │   ├── blueprint.ts          # 26m × 22m store layout, BFS waypoint graph & AABB colliders
│   │   └── catalog.ts            # 40 retail SKUs (EN/AR), nutrition profiles & Chef Auto-Shop kits
│   ├── engine/
│   │   ├── SupermarketEngine.ts  # Decoupled 60fps Three.js + GSAP orchestrator & Steadicam motion
│   │   ├── InspectViewport.ts    # Dedicated 360° studio turntable renderer for Product Inspect
│   │   ├── assets/               # Meshopt GLB loader with Float32 & min.y=0 normalization
│   │   ├── audio/                # Zero-dependency Web Audio API 10-SFX procedural foley engine
│   │   ├── blueprint/            # Live 3D CAD Blueprint EdgesGeometry overlay & zone picker
│   │   ├── lighting/             # Dual PMREM studio/interior rig & frozen shadow manager
│   │   ├── packaging/            # 40-SKU high-DPI Canvas2D + ORM atlas & bilingual registry
│   │   ├── post/                 # CinematicPipeline (N8AO + Selective Bloom + ACES + ARRI Grade)
│   │   ├── products/             # 1,200+ InstancedMesh stocker & 8×5 3D basket bin-packer
│   │   ├── shaders/              # Fresnel frosted glass, scrolling conveyor & red laser grid GLSL
│   │   └── world/                # StoreBuilder, PlanarFloorReflector & SkyAndStreetscape
│   ├── store/useMarketStore.ts   # Zustand 5 UI state & imperative engine callback bridge
│   └── ui/                       # Editorial HUD styles, InspectModal, ReceiptOverlay & PNG export
├── vercel.json                   # Vercel Vite config, SPA rewrites & immutable CDN caching
└── vite.config.ts
```

---

## Contributing & License

Contributions, shader experiments, and performance benchmarks are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for local setup and WebGL engineering guardrails.

Released under the **[MIT License](LICENSE)** © 2026 [Ameen](https://github.com/ameenmv).
