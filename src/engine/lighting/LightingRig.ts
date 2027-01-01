import * as THREE from 'three';
import gsap from 'gsap';
import { CHECKOUT_CONFIG, SECTION_BY_ID, STORE, WALK_COLLIDERS, type SectionId } from '../../data/blueprint';
import type { LightingMood, QualityTier } from '../../store/useMarketStore';

export interface FloorTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  lightMap: THREE.CanvasTexture;
}

/**
 * Photorealistic Flagship Lighting Rig (v2 Overhaul)
 * - High-contrast architectural studio sun (key-to-fill ~4.5:1) with static-frozen PCF shadows
 * - 3 Permanent temperature-contrasted indoor zone lights (3000K Bakery/Produce, 5000K Aisles, 6200K Chillers)
 * - Procedural HDR PMREM environments + one-time static CubeCamera floor reflection bake
 * - 1024x1024 Polished Architectural Terrazzo / Micro-Concrete (Albedo + Roughness + Tangent Normal Map)
 */
export class LightingRig {
  public readonly dirLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly warmZoneLight: THREE.PointLight;
  public readonly coolZoneLight: THREE.PointLight;
  public readonly aisleFillLight: THREE.PointLight;
  public readonly checkoutLight: THREE.PointLight;
  public readonly accentLight: THREE.PointLight;

  public readonly envStudio: THREE.Texture;
  public readonly envInterior: THREE.Texture;
  public readonly envNight: THREE.Texture;
  private bakedFloorEnv: THREE.Texture | null = null;

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private currentMood: LightingMood = 'daylight';
  private isInterior = false;
  private bgColor = new THREE.Color(0xe6dfd5);

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    // 1. Primary sculptural architectural sun (static-frozen PCF shadow map: 0ms/frame steady state!)
    this.dirLight = new THREE.DirectionalLight(0xfff1dc, 2.4);
    this.dirLight.position.set(17, 25, 19);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.left = -20;
    this.dirLight.shadow.camera.right = 20;
    this.dirLight.shadow.camera.top = 19;
    this.dirLight.shadow.camera.bottom = -19;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 65;
    this.dirLight.shadow.bias = -0.00025;
    this.dirLight.shadow.normalBias = 0.025;
    this.dirLight.shadow.radius = 2.4;
    this.dirLight.shadow.autoUpdate = false;
    this.dirLight.shadow.needsUpdate = true;
    scene.add(this.dirLight);

    // 2. Crisp sky / warm-travertine Hemisphere bounce (high key-to-fill ratio for sculptural modeling!)
    this.hemiLight = new THREE.HemisphereLight(0xf2f6ff, 0x9c8e7c, 0.48);
    scene.add(this.hemiLight);

    // 3. Cool architectural rim / fill light opposing the sun
    this.fillLight = new THREE.DirectionalLight(0xd4e5ff, 0.34);
    this.fillLight.position.set(-16, 13, -14);
    scene.add(this.fillLight);

    // 4. Four permanent temperature-contrasted indoor zone lights (zero runtime shader recompile!)
    // Warm 3000K amber pool over Artisan Bakery & Fresh Produce wooden crates
    this.warmZoneLight = new THREE.PointLight(0xffb563, 4.5, 16, 1.65);
    this.warmZoneLight.position.set(-9.2, 3.3, -2.8);
    scene.add(this.warmZoneLight);

    // Crisp 6200K cool chiller glow over Dairy glass coolers & Meat/Deli stainless showcase
    this.coolZoneLight = new THREE.PointLight(0x9be0ff, 3.8, 16, 1.65);
    this.coolZoneLight.position.set(5.4, 3.3, -8.5);
    scene.add(this.coolZoneLight);

    // Balanced 4800K warm-neutral retail skylight fill down central aisles
    this.aisleFillLight = new THREE.PointLight(0xfff7ea, 3.2, 18, 1.6);
    this.aisleFillLight.position.set(1.8, 3.5, 0.4);
    scene.add(this.aisleFillLight);

    // Dedicated warm 2900K theatrical spotlight pool directly over Hero Checkout Lane #2 conveyor!
    this.checkoutLight = new THREE.PointLight(0xffd7a0, 0.0, 9.5, 1.75);
    this.checkoutLight.position.set(1.6, 2.82, 7.65);
    scene.add(this.checkoutLight);

    // 5. Focused department accent / Checkout red barcode scanner flash light
    this.accentLight = new THREE.PointLight(0xfff4dd, 0.0, 11, 1.85);
    this.accentLight.position.set(-8.8, 3.1, 2.2);
    scene.add(this.accentLight);

    // High-contrast Procedural HDR PMREM Environments (0 KB download!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    this.envStudio = this.bakeEnv(pmrem, 'studio');
    this.envInterior = this.bakeEnv(pmrem, 'interior');
    this.envNight = this.bakeEnv(pmrem, 'night');
    pmrem.dispose();

    scene.environment = this.envStudio;
    scene.environmentIntensity = 0.72;
    scene.background = this.bgColor;
    scene.fog = new THREE.FogExp2(this.bgColor.getHex(), 0.008);
  }

  private bakeEnv(pmrem: THREE.PMREMGenerator, kind: 'studio' | 'interior' | 'night'): THREE.Texture {
    const envScene = new THREE.Scene();
    const makeCard = (
      w: number,
      h: number,
      col: THREE.Color,
      pos: [number, number, number],
      rot: [number, number, number]
    ) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
      );
      m.position.set(...pos);
      m.rotation.set(...rot);
      envScene.add(m);
    };

    if (kind === 'studio') {
      // Sculptural architectural studio dome with dark horizon bands so metallic/glass reflections pop!
      envScene.background = new THREE.Color(0x9fb0c4);
      makeCard(18, 12, new THREE.Color().setRGB(3.6, 3.45, 3.2), [8, 13, 10], [Math.PI / 2.6, -0.3, 0]);
      makeCard(14, 7, new THREE.Color().setRGB(2.6, 2.25, 1.85), [16, 6, 8], [0, -Math.PI / 2.3, 0]);
      makeCard(14, 7, new THREE.Color().setRGB(1.1, 1.6, 2.6), [-16, 7, -8], [0, Math.PI / 2.4, 0]);
      // Subtle dark studio ground bounce so undersides have realistic shadow richness
      makeCard(36, 36, new THREE.Color(0x465161), [0, -10, 0], [-Math.PI / 2, 0, 0]);
    } else if (kind === 'interior') {
      // Deep architectural slate ceiling punctuated by crisp HDR linear LED strips + warm/cool zones!
      envScene.background = new THREE.Color(0x28303e);
      // 6 Bright overhead 5000K linear LED specular reflections
      for (let x = -10; x <= 10; x += 4) {
        const isWarmSide = x < -4;
        const isCoolSide = x > 4;
        const c = isWarmSide
          ? new THREE.Color().setRGB(5.2, 4.1, 2.8)
          : isCoolSide
          ? new THREE.Color().setRGB(3.6, 4.7, 5.8)
          : new THREE.Color().setRGB(4.8, 4.85, 5.0);
        makeCard(0.55, 22, c, [x, 8.5, 0], [Math.PI / 2, 0, 0]);
      }
      // Warm Bakery/Produce side bounce wall (left)
      makeCard(22, 8, new THREE.Color().setRGB(1.65, 1.25, 0.85), [-14, 1.5, 0], [0, Math.PI / 2, 0]);
      // Cool Dairy chiller glow (right/back)
      makeCard(22, 8, new THREE.Color().setRGB(0.95, 1.45, 1.85), [14, 1.5, 0], [0, -Math.PI / 2, 0]);
      // Polished warm-grey terrazzo floor bounce
      makeCard(30, 30, new THREE.Color(0x7d8590), [0, -7, 0], [-Math.PI / 2, 0, 0]);
    } else {
      // Dramatic Night Market: deep midnight indigo sky + crisp moonlight + warm storefront glow!
      envScene.background = new THREE.Color(0x060b18);
      makeCard(12, 12, new THREE.Color().setRGB(0.75, 1.15, 2.4), [-12, 14, -8], [Math.PI / 3, 0.4, 0]);
      makeCard(18, 5, new THREE.Color().setRGB(3.6, 2.1, 1.0), [0, -2, 12], [0, Math.PI, 0]);
      makeCard(24, 24, new THREE.Color(0x0e1628), [0, -9, 0], [-Math.PI / 2, 0, 0]);
    }

    const rt = pmrem.fromScene(envScene, kind === 'interior' ? 0.02 : 0.035);
    envScene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        ((o as THREE.Mesh).material as THREE.Material).dispose();
      }
    });
    return rt.texture;
  }

  /**
   * One-time static CubeCamera PMREM bake right inside the store so the polished terrazzo floor
   * genuinely reflects overhead LEDs, crimson gondola portals, and warm/cool zones at 0ms/frame!
   */
  public bakeFloorReflection(floorMesh: THREE.Mesh, roofGroup: THREE.Group): void {
    const floorMat = floorMesh.material as THREE.MeshStandardMaterial;
    if (!floorMat) return;

    const prevRoofVis = roofGroup.visible;
    const prevFloorVis = floorMesh.visible;
    const prevEnv = this.scene.environment;
    const prevBg = this.scene.background;

    roofGroup.visible = true;
    floorMesh.visible = false;
    this.scene.environment = this.envInterior;
    this.scene.background = new THREE.Color(0x1f2632);

    // Temporarily lift indoor zone lights so the baked reflection captures lush warm/cool pools!
    const oldWarm = this.warmZoneLight.intensity;
    const oldCool = this.coolZoneLight.intensity;
    const oldAisle = this.aisleFillLight.intensity;
    this.warmZoneLight.intensity = 10.0;
    this.coolZoneLight.intensity = 8.0;
    this.aisleFillLight.intensity = 7.5;

    const cubeRT = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const cubeCam = new THREE.CubeCamera(0.25, 42, cubeRT);
    cubeCam.position.set(0.2, 1.45, -0.4);
    cubeCam.update(this.renderer, this.scene);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileCubemapShader();
    const bakedRT = pmrem.fromCubemap(cubeRT.texture);

    this.bakedFloorEnv?.dispose();
    this.bakedFloorEnv = bakedRT.texture;
    floorMat.envMap = this.bakedFloorEnv;
    floorMat.envMapIntensity = 1.15;
    floorMat.needsUpdate = true;

    cubeRT.dispose();
    pmrem.dispose();

    // Restore original state cleanly
    this.warmZoneLight.intensity = oldWarm;
    this.coolZoneLight.intensity = oldCool;
    this.aisleFillLight.intensity = oldAisle;
    roofGroup.visible = prevRoofVis;
    floorMesh.visible = prevFloorVis;
    this.scene.environment = prevEnv;
    this.scene.background = prevBg;
  }

  public requestShadowUpdate(): void {
    if (this.dirLight.castShadow) {
      this.dirLight.shadow.needsUpdate = true;
    }
  }

  public setQuality(tier: QualityTier): void {
    // Keep static-frozen shadows ON for all tiers (0ms/frame steady-state cost!)
    this.renderer.shadowMap.enabled = true;
    this.dirLight.castShadow = true;
    const sz = tier === 'high' ? 2048 : tier === 'medium' ? 1024 : 512;
    if (this.dirLight.shadow.mapSize.x !== sz) {
      this.dirLight.shadow.mapSize.set(sz, sz);
      this.dirLight.shadow.map?.dispose();
      this.dirLight.shadow.map = null;
    }
    this.dirLight.shadow.needsUpdate = true;
  }

  public setInteriorState(interior: boolean, duration = 0.85): void {
    this.isInterior = interior;
    this.applyMoodAndInterior(this.currentMood, interior, duration);
  }

  public setMood(mood: LightingMood, duration = 1.15): void {
    this.currentMood = mood;
    this.applyMoodAndInterior(mood, this.isInterior, duration);
  }

  private applyMoodAndInterior(mood: LightingMood, interior: boolean, duration: number): void {
    const presets: Record<
      LightingMood,
      {
        bg: number;
        dirCol: number;
        dirPos: [number, number, number];
        dirIntDoll: number;
        dirIntIn: number;
        hemiSky: number;
        hemiGnd: number;
        hemiIntDoll: number;
        hemiIntIn: number;
        fillInt: number;
        warmInt: number;
        coolInt: number;
        aisleInt: number;
        exp: number;
        envInt: number;
      }
    > = {
      daylight: {
        bg: interior ? 0xe7dfd4 : 0xe4ddd3,
        dirCol: 0xfff1dc,
        dirPos: [17, 25, 19],
        dirIntDoll: 2.4,
        dirIntIn: 0.72,
        hemiSky: interior ? 0xeef3fc : 0xf2f6ff,
        hemiGnd: interior ? 0x7c7063 : 0x9c8e7c,
        hemiIntDoll: 0.48,
        hemiIntIn: 0.48,
        fillInt: interior ? 0.22 : 0.34,
        warmInt: interior ? 10.2 : 4.5,
        coolInt: interior ? 7.2 : 3.2,
        aisleInt: interior ? 6.6 : 2.8,
        exp: interior ? 0.94 : 0.96,
        envInt: interior ? 0.80 : 0.74,
      },
      golden: {
        bg: interior ? 0xe2b999 : 0xe0b796,
        dirCol: 0xff9b42,
        dirPos: [-23, 12, 19],
        dirIntDoll: 2.65,
        dirIntIn: 0.90,
        hemiSky: 0xffd7b0,
        hemiGnd: 0x624638,
        hemiIntDoll: 0.44,
        hemiIntIn: 0.46,
        fillInt: 0.24,
        warmInt: interior ? 13.0 : 7.5,
        coolInt: interior ? 6.4 : 3.0,
        aisleInt: interior ? 6.4 : 3.2,
        exp: 0.94,
        envInt: 0.74,
      },
      night: {
        bg: 0x0b1428,
        dirCol: 0x6c9af5,
        dirPos: [-13, 21, 14],
        dirIntDoll: 0.62,
        dirIntIn: 0.50,
        hemiSky: interior ? 0xc2d8fa : 0x182848,
        hemiGnd: interior ? 0x2c3442 : 0x080e1a,
        hemiIntDoll: 0.36,
        hemiIntIn: 0.46,
        fillInt: interior ? 0.20 : 0.18,
        warmInt: interior ? 12.0 : 10.5,
        coolInt: interior ? 8.2 : 7.0,
        aisleInt: interior ? 7.4 : 6.5,
        exp: interior ? 0.94 : 0.95,
        envInt: interior ? 0.76 : 0.54,
      },
    };

    const p = presets[mood];
    const targetBg = new THREE.Color(p.bg);
    const targetDirCol = new THREE.Color(p.dirCol);
    const targetSky = new THREE.Color(p.hemiSky);
    const targetGnd = new THREE.Color(p.hemiGnd);

    this.scene.environment = interior
      ? this.envInterior
      : mood === 'night'
      ? this.envNight
      : this.envStudio;

    gsap.to(this.bgColor, {
      r: targetBg.r,
      g: targetBg.g,
      b: targetBg.b,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => {
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.copy(this.bgColor);
        }
      },
    });
    gsap.to(this.dirLight.color, { r: targetDirCol.r, g: targetDirCol.g, b: targetDirCol.b, duration });
    gsap.to(this.dirLight.position, {
      x: p.dirPos[0],
      y: p.dirPos[1],
      z: p.dirPos[2],
      duration,
      onUpdate: () => this.requestShadowUpdate(),
    });
    gsap.to(this.dirLight, {
      intensity: interior ? p.dirIntIn : p.dirIntDoll,
      duration,
    });
    gsap.to(this.hemiLight.color, { r: targetSky.r, g: targetSky.g, b: targetSky.b, duration });
    gsap.to(this.hemiLight.groundColor, { r: targetGnd.r, g: targetGnd.g, b: targetGnd.b, duration });
    gsap.to(this.hemiLight, { intensity: interior ? p.hemiIntIn : p.hemiIntDoll, duration });
    gsap.to(this.fillLight, { intensity: p.fillInt, duration });
    gsap.to(this.warmZoneLight, { intensity: p.warmInt, duration });
    gsap.to(this.coolZoneLight, { intensity: p.coolInt, duration });
    gsap.to(this.aisleFillLight, { intensity: p.aisleInt, duration });
    gsap.to(this.checkoutLight, { intensity: interior ? 8.5 : 2.2, duration });
    gsap.to(this.renderer, { toneMappingExposure: p.exp, duration });
    gsap.to(this.scene, { environmentIntensity: p.envInt, duration });
  }

  public setCheckoutFocus(active: boolean): void {
    gsap.to(this.checkoutLight, { intensity: active ? 13.5 : 8.5, duration: 0.85, ease: 'power2.out' });
  }

  public focusSectionLight(sectionId: SectionId): void {
    const sec = SECTION_BY_ID[sectionId];
    if (!sec) return;
    const c = new THREE.Color(sec.lightColor);
    gsap.to(this.accentLight.position, {
      x: sec.lightPos[0],
      y: sec.lightPos[1],
      z: sec.lightPos[2],
      duration: 0.75,
      ease: 'power2.out',
    });
    gsap.to(this.accentLight.color, { r: c.r, g: c.g, b: c.b, duration: 0.6 });
    gsap.to(this.accentLight, { intensity: sec.lightIntensity * 0.065, duration: 0.6 });
  }

  /** Flash crisp red scanner spill on the checkout item at exact beep frame */
  public flashScannerAt(pos: [number, number, number]): void {
    this.accentLight.position.set(pos[0], pos[1] + 0.35, pos[2]);
    this.accentLight.color.setHex(0xff1e2d);
    gsap.killTweensOf(this.accentLight, 'intensity');
    this.accentLight.intensity = 22;
    gsap.to(this.accentLight, { intensity: 2.0, duration: 0.18, ease: 'power2.out' });
  }

  /**
   * 1024x1024 Polished Architectural Venetian Terrazzo / Micro-Concrete Floor Textures:
   * - Organic warm-grey honed micro-concrete with multi-tone stone aggregate flecks
   * - Recessed beveled architectural expansion joints
   * - Paired Roughness map (0.14..0.24 glossy slab vs 0.86 matte seams)
   * - Real Sobel Tangent-Space Normal Map for grazing specular bevel highlights!
   */
  public static createFloorTileTextures(maxAnisotropy: number): FloorTextures {
    const size = 1024;
    const grid = 4; // 4x4 large architectural terrazzo slabs per repeat
    const cell = size / grid; // 256px per slab

    // Deterministic fast PRNG
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // 1. Albedo Canvas
    const aC = document.createElement('canvas');
    aC.width = size;
    aC.height = size;
    const aCtx = aC.getContext('2d')!;
    aCtx.fillStyle = '#8d96a3'; // Recessed slate-grey architectural expansion grout
    aCtx.fillRect(0, 0, size, size);

    // 2. Roughness Canvas (G channel: glossy polished terrazzo ~38..62, matte grout ~220)
    const rC = document.createElement('canvas');
    rC.width = size;
    rC.height = size;
    const rCtx = rC.getContext('2d')!;
    rCtx.fillStyle = 'rgb(220, 220, 220)';
    rCtx.fillRect(0, 0, size, size);

    // 3. Height Canvas (for real Sobel Tangent-Space Normal Map)
    const hC = document.createElement('canvas');
    hC.width = size;
    hC.height = size;
    const hCtx = hC.getContext('2d')!;
    hCtx.fillStyle = 'rgb(70, 70, 70)'; // Grout groove
    hCtx.fillRect(0, 0, size, size);

    const chipColors = [
      '#a89f91', // Warm travertine
      '#586374', // Basalt charcoal
      '#e4e8ee', // Pale quartz
      '#c7bdb0', // Sand pebble
      '#9d7b68', // Muted terracotta fleck
      '#788394', // Slate chip
    ];

    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        const px = gx * cell + 3;
        const py = gy * cell + 3;
        const pw = cell - 6;

        // Subtle warm-stone micro-concrete slab tone variation (NOT blinding sterile white!)
        const baseL = 208 + Math.floor(rand() * 11) - 5;
        aCtx.fillStyle = `rgb(${baseL + 2}, ${baseL + 1}, ${baseL - 1})`;
        aCtx.fillRect(px, py, pw, pw);

        // Organic trowel-cloud tonal swirls inside each slab
        for (let cl = 0; cl < 5; cl++) {
          const cx = px + rand() * pw;
          const cy = py + rand() * pw;
          const cr = 34 + rand() * 58;
          const g = aCtx.createRadialGradient(cx, cy, 4, cx, cy, cr);
          const bright = cl % 2 === 0;
          g.addColorStop(0, bright ? 'rgba(242,244,247,0.16)' : 'rgba(130,138,150,0.12)');
          g.addColorStop(1, 'rgba(200,205,212,0)');
          aCtx.fillStyle = g;
          aCtx.fillRect(px, py, pw, pw);
        }

        // Buffed glossy roughness base (0.15..0.22) + subtle sheen variation
        const rBase = 38 + Math.floor(rand() * 16);
        rCtx.fillStyle = `rgb(${rBase}, ${rBase}, ${rBase})`;
        rCtx.fillRect(px, py, pw, pw);

        // Subtle edge bevel in height map
        hCtx.fillStyle = 'rgb(190, 190, 190)';
        hCtx.fillRect(px, py, pw, pw);
        hCtx.fillStyle = 'rgb(236, 236, 236)';
        hCtx.fillRect(px + 2, py + 2, pw - 4, pw - 4);

        // Crisp polygonal Venetian terrazzo aggregate chips!
        const chipCount = 46;
        for (let ci = 0; ci < chipCount; ci++) {
          const cx = px + 6 + rand() * (pw - 12);
          const cy = py + 6 + rand() * (pw - 12);
          const rad = 2.0 + rand() * 5.2;
          const sides = 4 + Math.floor(rand() * 3);
          const col = chipColors[Math.floor(rand() * chipColors.length)];

          const drawPoly = (ctx: CanvasRenderingContext2D, fill: string) => {
            ctx.fillStyle = fill;
            ctx.beginPath();
            for (let s = 0; s < sides; s++) {
              const ang = (s / sides) * Math.PI * 2 + rand() * 0.45;
              const rr = rad * (0.65 + rand() * 0.45);
              const vx = cx + Math.cos(ang) * rr;
              const vy = cy + Math.sin(ang) * rr;
              if (s === 0) ctx.moveTo(vx, vy);
              else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            ctx.fill();
          };

          drawPoly(aCtx, col);
          const chipR = col === '#e4e8ee' ? 28 : 88;
          drawPoly(rCtx, `rgb(${chipR}, ${chipR}, ${chipR})`);
          hCtx.fillStyle = 'rgb(245, 245, 245)';
          hCtx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
        }

        // Subtle inner slab bevel hairline
        aCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        aCtx.lineWidth = 1;
        aCtx.strokeRect(px + 1, py + 1, pw - 2, pw - 2);
      }
    }

    // 4. Convert Height Canvas -> Real Tangent-Space Normal Map (Sobel 3x3)
    const nC = document.createElement('canvas');
    nC.width = size;
    nC.height = size;
    const nCtx = nC.getContext('2d')!;
    const hData = hCtx.getImageData(0, 0, size, size).data;
    const nImg = nCtx.createImageData(size, size);
    const nOut = nImg.data;
    const strength = 2.2;

    const sampleH = (x: number, y: number) => {
      const wx = (x + size) & (size - 1);
      const wy = (y + size) & (size - 1);
      return hData[(wy * size + wx) * 4] / 255.0;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tl = sampleH(x - 1, y - 1);
        const t = sampleH(x, y - 1);
        const tr = sampleH(x + 1, y - 1);
        const l = sampleH(x - 1, y);
        const r = sampleH(x + 1, y);
        const bl = sampleH(x - 1, y + 1);
        const b = sampleH(x, y + 1);
        const br = sampleH(x + 1, y + 1);

        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
        const dz = 1.0;
        const invLen = 1.0 / Math.hypot(dx, dy, dz);

        const idx = (y * size + x) * 4;
        nOut[idx + 0] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        nOut[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        nOut[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        nOut[idx + 3] = 255;
      }
    }
    nCtx.putImageData(nImg, 0, 0);

    const setupTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(7, 6);
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.min(8, maxAnisotropy);
      return tex;
    };

    // 5. Cycles-Style 1024x1024 Baked Architectural GI + Soft Contact Shadow Floor LightMap (uv1, 0ms/frame!)
    const lightMap = LightingRig.createStoreFloorLightMap();

    return {
      map: setupTex(aC, true),
      roughnessMap: setupTex(rC, false),
      normalMap: setupTex(nC, false),
      lightMap,
    };
  }

  /**
   * Cycles-style Baked Multi-Bounce Global Illumination + Soft Contact AO Floor LightMap (0.00 ms GPU cost!)
   * - Warm 3000K golden radiance pools around Artisan Bakery ovens & Fresh Produce islands
   * - Crisp 6200K icy cyan refrigerator light spilling across terrazzo in front of Dairy & Eggs
   * - Dedicated 2900K architectural pendant pools centered on all 5 Checkout Lanes
   * - Soft blurred contact occlusion shadows under every gondola, wall, counter, and produce island!
   */
  public static createStoreFloorLightMap(): THREE.CanvasTexture {
    const size = 1024;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    const toX = (wx: number) => ((wx + STORE.halfW) / STORE.width) * size;
    const toY = (wz: number) => ((wz + STORE.halfD) / STORE.depth) * size;

    // Neutral warm architectural ambient ceiling bounce base
    ctx.fillStyle = '#c4c0b8';
    ctx.fillRect(0, 0, size, size);

    // 1. Soft sunlit daylight entrance wash near south glass curtain wall (z = +8..+11)
    const sunWash = ctx.createLinearGradient(0, toY(6.2), 0, toY(11.0));
    sunWash.addColorStop(0, 'rgba(255, 246, 230, 0)');
    sunWash.addColorStop(1, 'rgba(255, 248, 235, 0.34)');
    ctx.fillStyle = sunWash;
    ctx.fillRect(0, toY(6.0), size, size - toY(6.0));

    // 2. Department temperature-contrasted GI bounce pools!
    const addPool = (wx: number, wz: number, radiusM: number, rgbaInner: string) => {
      const cx = toX(wx);
      const cy = toY(wz);
      const rPx = (radiusM / STORE.width) * size;
      const g = ctx.createRadialGradient(cx, cy, rPx * 0.08, cx, cy, rPx);
      g.addColorStop(0, rgbaInner);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.fill();
    };

    // Warm golden 3000K Bakery & Produce GI bleed
    addPool(-9.2, -7.8, 5.2, 'rgba(255, 198, 128, 0.42)');
    addPool(-8.8, 2.2, 5.0, 'rgba(255, 214, 152, 0.28)');
    // Warm Deli glow
    addPool(-0.2, -7.4, 4.4, 'rgba(255, 192, 145, 0.26)');
    // Crisp icy 6200K Dairy Chiller light spill onto terrazzo!
    addPool(8.8, -8.2, 4.8, 'rgba(182, 232, 255, 0.46)');
    // Warm overhead pendant pools on all 5 Checkout Lanes
    for (const lx of CHECKOUT_CONFIG.lanesX) {
      addPool(lx, CHECKOUT_CONFIG.laneZ, 2.5, 'rgba(255, 216, 160, 0.30)');
    }
    // Crisp overhead aisle LED tube corridor pools
    for (const ax of [-5.8, -2.0, 1.7, 5.5, 9.6]) {
      addPool(ax, -0.5, 3.8, 'rgba(248, 250, 255, 0.20)');
    }

    // 3. Perimeter wall-floor junction soft ambient occlusion (2-layer penumbra)
    ctx.save();
    ctx.strokeStyle = 'rgba(28, 22, 18, 0.38)';
    ctx.lineWidth = 34;
    ctx.filter = 'blur(14px)';
    ctx.strokeRect(0, 0, size, size);
    ctx.filter = 'blur(5px)';
    ctx.strokeStyle = 'rgba(18, 14, 11, 0.52)';
    ctx.lineWidth = 12;
    ctx.strokeRect(0, 0, size, size);
    ctx.restore();

    // 4. Multi-pass soft Contact AO directly under EVERY fixture collider (gondolas, checkouts, islands, chillers!)
    const drawColliderShadow = (blurPx: number, padM: number, alpha: number) => {
      ctx.save();
      ctx.filter = `blur(${blurPx}px)`;
      ctx.fillStyle = `rgba(18, 14, 11, ${alpha})`;
      for (const box of WALK_COLLIDERS) {
        const x0 = toX(box.minX - padM);
        const y0 = toY(box.minZ - padM);
        const w = toX(box.maxX + padM) - x0;
        const h = toY(box.maxZ + padM) - y0;
        ctx.fillRect(x0, y0, w, h);
      }
      ctx.restore();
    };
    drawColliderShadow(18, 0.24, 0.30); // Wide soft ambient bounce shadow
    drawColliderShadow(6, 0.05, 0.52);  // Tight crisp plinth contact crevice shadow!

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.channel = 1; // Maps to unrepeated uv1 (0..1 across full 26m x 22m store!)
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  public dispose(): void {
    this.envStudio.dispose();
    this.envInterior.dispose();
    this.envNight.dispose();
    this.bakedFloorEnv?.dispose();
  }
}
